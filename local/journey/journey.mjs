// Follows one new subscriber through the running system: sign up, confirm, get the daily email, unsubscribe.
import { execFileSync } from 'node:child_process';
import { randomInt } from 'node:crypto';
import { setTimeout as wait } from 'node:timers/promises';

const { WEB, API, INBOX, TOKEN } = process.env;
const DAILY_JOB = `${API}/api/v1/jobs/cron/run/send_daily_coding_problems`;
const authorized = { authorization: `Bearer ${TOKEN}` };
const email = `journey-${Date.now()}@example.test`;
// Each run is a new visitor, so the website's daily sign-up limit does not stop repeated runs.
const visitor = { 'x-forwarded-for': `10.${randomInt(256)}.${randomInt(256)}.${randomInt(256)}` };

const get = (url, headers = {}) => fetch(url, { headers, signal: AbortSignal.timeout(30_000) });
const post = (url, body, headers = {}) =>
	fetch(url, {
		method: 'POST',
		headers: { 'content-type': 'application/json', ...headers },
		body: JSON.stringify(body),
		signal: AbortSignal.timeout(30_000),
	});
// The query gets its value as a psql variable, never as part of its text.
const sql = (query, value) =>
	execFileSync('psql', ['-At', '-v', 'ON_ERROR_STOP=1', '-v', `value=${value}`], { input: query, encoding: 'utf8' }).trim();

async function until(what, check, seconds, pause = 250) {
	const deadline = Date.now() + seconds * 1000;
	for (;;) {
		const result = await Promise.resolve().then(check).catch(() => false);
		if (result) return result;
		if (Date.now() > deadline) throw new Error(`gave up after ${seconds} seconds waiting for ${what}`);
		await wait(pause);
	}
}

let step = 0;
/** Prints the step and stops the journey when it fails: later steps depend on earlier ones. */
function expect(what, passed) {
	step += 1;
	console.log(`${passed ? 'pass' : 'FAIL'}  ${step}. ${what}`);
	if (!passed) throw new Error(`step ${step} failed: ${what}`);
}

const received = async () => {
	const { messages } = await (await get(`${INBOX}/api/v1/search?query=${encodeURIComponent(`to:"${email}"`)}`)).json();
	return messages;
};

try {
	await until('the API', async () => (await get(`${API}/api/v1/problems`)).ok, 120);
	// Asked directly, because the website can answer with a sample it saved before the server restarted.
	await until('a sample email', async () => (await get(`${API}/api/v1/mail/problem/random`)).ok, 90, 1000);
	await until('the website', async () => (await get(`${WEB}/api/sample-problem`)).ok, 120, 1000);

	expect('the website opens', (await get(WEB)).ok);
	expect('the website shows a sample email', (await (await get(`${WEB}/api/sample-problem`)).text()).includes('<h1'));
	expect('a bad address is refused', (await post(`${WEB}/api/verify-email`, { email: 'bad@example.test' }, visitor)).status === 400);
	expect('a good address is accepted', (await post(`${WEB}/api/verify-email`, { email }, visitor)).ok);
	expect('the sign-up is accepted', (await post(`${WEB}/api/subscribe`, { email, timeZone: 'UTC' }, visitor)).ok);
	const id = await until('the subscriber', () => sql(`select id from users where email = :'value'`, email), 10);
	expect('the subscriber is stored', /^\d+$/.test(id));
	const confirmation = await until('the confirmation email', async () => (await received()).length && received(), 10);
	const asked = await (await get(`${INBOX}/api/v1/message/${confirmation[0].ID}`)).json();
	const confirmLink = /href="([^"]*subscriptions\/confirm\?token=[^"]+)"/.exec(asked.HTML)?.[1].replaceAll('&amp;', '&');
	expect('the email has a confirmation link', Boolean(confirmLink));
	// The link is for a browser on this computer, so inside Docker its path is asked of the API directly.
	const toConfirm = new URL(confirmLink);
	expect('confirming works', (await fetch(API + toConfirm.pathname + toConfirm.search, { method: 'POST' })).ok);

	expect('the daily job is refused without the token', (await get(DAILY_JOB)).status === 403);
	expect('the daily job runs', (await get(DAILY_JOB, authorized)).ok);
	const daily = await until('the daily email', async () => {
		const found = (await received()).filter(({ Subject }) => Subject.startsWith('Daily Coding Problem - '));
		return found.length && found;
	}, 10);
	expect('one daily email arrives', daily.length === 1);
	const { HTML } = await (await get(`${INBOX}/api/v1/message/${daily[0].ID}`)).json();
	const link = /href="([^"]*unsubscribe\?token=[^"]+)"/.exec(HTML)?.[1].replaceAll('&amp;', '&');
	expect('the email has an unsubscribe link', Boolean(link));
	expect(
		'the link lasts more than 60 days',
		sql(`select unsubscribe_token_expires_at > localtimestamp + interval '60 days' from users where id = :'value'`, id) === 't',
	);

	const { pathname, search } = new URL(link);
	expect('unsubscribing works', (await fetch(API + pathname + search, { method: 'POST' })).ok);
	expect('the address is erased', sql(`select email from users where id = :'value'`, id).startsWith('anonymized-'));
	const second = await get(DAILY_JOB, authorized);
	expect('no email comes after unsubscribing', second.ok && (await received()).length === 2);

	// The first solution is saved. Clearing it makes the server ask for one on every run.
	sql(`update leetcode.problems set solution = '' where slug = :'value'`, 'two-sum');
	const solution = await post(`${API}/api/v1/mail/problem/two-sum`, { premium: true, unsubscribeToken: 'x' }, authorized);
	const solved = await solution.text();
	expect('a solution email has highlighted code', solved.includes('two_sum') && /<span style="[^"]*color/.test(solved));
	console.log(`\nAll ${step} steps passed.`);
} catch (error) {
	console.error(`\n${error.message}`);
	process.exitCode = 1;
}
