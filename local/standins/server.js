// Answers in place of Resend, OpenAI and ZeroBounce. Emails go on to the local inbox.
const fs = require('fs');
const http = require('http');
const https = require('https');

const SOLUTION = `Keep each number you have seen in a map.

\`\`\`python
def two_sum(nums, target):
    seen = {}
    for i, n in enumerate(nums):
        if target - n in seen:
            return [seen[target - n], i]
        seen[n] = i
\`\`\`
`;

const address = (value) => {
	const named = /^(.*)<(.+)>$/.exec(value);
	return named ? { Name: named[1].trim(), Email: named[2] } : { Email: value };
};

// As Resend does, a repeat of an accepted email is answered like the first and not delivered again, and its key is
// refused for a different email.
const accepted = new Map();

async function deliver(email) {
	const response = await fetch('http://inbox:8025/api/v1/send', {
		method: 'POST',
		headers: { 'content-type': 'application/json' },
		body: JSON.stringify({
			From: address(email.from),
			To: [email.to].flat().map(address),
			Subject: email.subject,
			HTML: email.html,
			Headers: email.headers,
		}),
	});
	if (!response.ok) throw new Error(`the inbox answered ${response.status}: ${await response.text()}`);
	return { id: 'stand-in' };
}

const standins = {
	// An address that starts with "bad" is refused. Any other is accepted.
	'api.zerobounce.net': (url) => {
		const email = url.searchParams.get('email') ?? '';
		return { address: email, status: email.startsWith('bad') ? 'invalid' : 'valid', sub_status: '' };
	},
	'api.openai.com': () => ({
		id: 'stand-in',
		object: 'chat.completion',
		created: 1,
		model: 'stand-in',
		choices: [{ index: 0, finish_reason: 'stop', message: { role: 'assistant', content: SOLUTION } }],
		usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 },
	}),
	'api.resend.com': (url, body, headers) => {
		const key = headers['idempotency-key'];
		if (!key) return deliver(JSON.parse(body));
		if (!accepted.has(key)) {
			accepted.set(key, { body, delivery: deliver(JSON.parse(body)) });
			accepted.get(key).delivery.catch(() => accepted.delete(key));
		}
		const first = accepted.get(key);
		if (first.body !== body) throw Object.assign(new Error('This key was used for a different email.'), { status: 409 });
		return first.delivery;
	},
};

// A test plans answers for requests whose body holds a given text. They are used up in order, then the usual
// answers return. "lost" does the work and hangs up without answering.
let planned = [];
let requests = [];

const nextPlanned = (host, body) =>
	planned.find((plan) => plan.host === host && body.includes(plan.contains) && plan.answers.length)?.answers.shift();

async function read(request) {
	let body = '';
	for await (const chunk of request) body += chunk;
	return body;
}

https
	.createServer({ pfx: fs.readFileSync('/certs/server.p12'), passphrase: 'local-only' }, async (request, response) => {
		const answer = (status, body) => {
			response.writeHead(status, { 'content-type': 'application/json' });
			response.end(JSON.stringify(body));
		};
		const host = (request.headers.host ?? '').split(':')[0];
		const url = new URL(request.url, `https://${host}`);
		try {
			const body = await read(request);
			console.log(request.method, host + url.pathname);
			if (!standins[host]) return answer(404, { message: `no stand-in for ${host}` });
			requests = [...requests.slice(-999), { host, body, key: request.headers['idempotency-key'], at: Date.now() }];
			const plan = nextPlanned(host, body);
			if (plan && plan !== 'lost') return answer(plan.status, plan.body);
			const result = await standins[host](url, body, request.headers);
			if (plan === 'lost') return request.socket.destroy();
			answer(200, result);
		} catch (error) {
			console.error(host, error);
			answer(error.status ?? 500, { message: error.message });
		}
	})
	.listen(443);

// For the tests only: POST /plans adds one, DELETE /plans clears them, GET /requests lists what was asked.
http
	.createServer(async (request, response) => {
		const route = `${request.method} ${request.url}`;
		if (route === 'POST /plans') planned.push(JSON.parse(await read(request)));
		else if (route === 'DELETE /plans') planned = [];
		else if (route !== 'GET /requests') response.statusCode = 404;
		response.end(JSON.stringify(requests));
	})
	.listen(8000);
