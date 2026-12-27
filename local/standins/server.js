// Answers in place of Resend, OpenAI and ZeroBounce. Emails go on to the local inbox.
const fs = require('fs');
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
	'api.resend.com': async (url, body) => {
		const email = JSON.parse(body);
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
	},
};

https
	.createServer({ pfx: fs.readFileSync('/certs/server.p12'), passphrase: 'local-only' }, async (request, response) => {
		const answer = (status, body) => {
			response.writeHead(status, { 'content-type': 'application/json' });
			response.end(JSON.stringify(body));
		};
		const host = (request.headers.host ?? '').split(':')[0];
		const url = new URL(request.url, `https://${host}`);
		try {
			let body = '';
			for await (const chunk of request) body += chunk;
			console.log(request.method, host + url.pathname);
			if (!standins[host]) return answer(404, { message: `no stand-in for ${host}` });
			answer(200, await standins[host](url, body));
		} catch (error) {
			console.error(host, error);
			answer(500, { message: error.message });
		}
	})
	.listen(443);
