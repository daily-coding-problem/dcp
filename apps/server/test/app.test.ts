import assert from 'node:assert/strict';
import { afterEach, mock, test } from 'node:test';
import { createApp } from '../src/app.js';
import type { Problem, Problems } from '../src/problems.js';
import { captureLog } from './support.js';

afterEach(() => mock.restoreAll());

const problem = { id: 1, title: 'Two Sum', slug: 'two-sum', solution: 'The paid answer' } as Problem;
const authorization = 'Bearer secret';

function app({
	serviceToken = 'secret',
	preview = async (): Promise<string | undefined> => '<h1>Two Sum</h1>',
	confirm = async (token: string) => token === 'good',
} = {}) {
	const signUps: string[] = [];
	const found = async () => problem;
	const problems = { all: async () => [problem], bySlug: found, random: found, create: found, update: found, plans: async () => [] };
	const server = createApp({
		serviceToken,
		allowedOrigins: '*',
		problems: problems as unknown as Problems,
		subscribers: { confirm, unsubscribe: async (token) => token === 'good' },
		signUps: { add: (email) => void signUps.push(email) },
		dailyEmail: { preview },
		jobs: { runByHand: async (name) => name === 'known' },
	});
	const call = (path: string, init: RequestInit = {}) => server.request(`/api/v1${path}`, init);
	return { call, signUps };
}

const privateRoutes: [string, string][] = [
	['POST', '/problems'], ['PUT', '/problems/two-sum'], ['POST', '/study-plans'], ['GET', '/jobs/cron/run/known'],
	['POST', '/mail/problem/two-sum'], ['GET', '/anything-else'], ['DELETE', '/problems/two-sum'],
];

test('only the operator may use a private route', async () => {
	const { call } = app();
	for (const [method, path] of privateRoutes) {
		for (const header of [undefined, 'Bearer wrong', 'Bearer ', 'secret', 'Basic secret']) {
			const response = await call(path, { method, headers: header ? { authorization: header } : {} });
			assert.equal(response.status, 403, `${method} ${path} with ${header}`);
		}
		const headers = { authorization, 'content-type': 'application/json' };
		const allowed = await call(path, { method, headers, body: method === 'GET' ? null : '{}' });
		assert.notEqual(allowed.status, 403, `${method} ${path}`);
	}
	assert.equal((await call('/jobs/cron/run/known', { headers: { authorization: 'bearer secret' } })).status, 200);
	assert.equal((await call('/jobs/cron/run/unknown', { headers: { authorization } })).status, 400);
});

test('without a configured token nobody is the operator', async () => {
	const { call } = app({ serviceToken: '' });
	for (const header of ['Bearer undefined', 'Bearer ', 'Bearer secret']) {
		assert.equal((await call('/jobs/cron/run/known', { headers: { authorization: header } })).status, 403);
	}
});

test('a solution is shown to the operator and to nobody else', async () => {
	const { call } = app();
	for (const path of ['/problems', '/problems/random', '/problems/two-sum']) {
		const visitor = await (await call(path)).text();
		assert.match(visitor, /Two Sum/);
		assert.doesNotMatch(visitor, /The paid answer/);
		assert.match(await (await call(path, { headers: { authorization } })).text(), /The paid answer/);
	}
});

test('a sign-up is answered at once, and an unusable one is refused without repeating it', async () => {
	const { call, signUps } = app();
	const post = (body: string) => call('/subscriptions/subscribe', { method: 'POST', body });
	assert.equal((await post('{"email":"a@example.test"}')).status, 202);
	for (const body of ['', 'null', '[]', '{"email":" "}', '{"email":5}', '{"email":"a@example.test"']) {
		const response = await post(body);
		assert.equal(response.status, 400, body);
		assert.equal(await response.text(), 'Invalid subscription request.');
	}
	assert.deepEqual(signUps, ['a@example.test']);
});

test('opening the unsubscribe link asks first, and the button unsubscribes', async () => {
	const { call } = app();
	const page = await (await call('/subscriptions/unsubscribe?token=good')).text();
	assert.match(page, /<form method="post">/);
	assert.doesNotMatch(page, /good/);
	assert.equal((await call('/subscriptions/unsubscribe?token=good', { method: 'POST' })).status, 200);
	assert.equal((await call('/subscriptions/unsubscribe?token=bad', { method: 'POST' })).status, 400);
	assert.equal((await call('/subscriptions/unsubscribe', { method: 'POST' })).status, 400);
});

// Intent: mail scanners open links, so only the page's button confirms a sign-up.
test('opening the confirmation link asks first, and the button confirms', async () => {
	const confirmed: string[] = [];
	const { call } = app({ confirm: async (token) => Boolean(confirmed.push(token)) && token === 'good' });
	const page = await (await call('/subscriptions/confirm?token=good')).text();
	assert.match(page, /<form method="post">/);
	assert.doesNotMatch(page, /good/);
	assert.deepEqual(confirmed, []);
	assert.equal((await call('/subscriptions/confirm?token=good', { method: 'POST' })).status, 200);
	assert.equal((await call('/subscriptions/confirm?token=bad', { method: 'POST' })).status, 400);
	assert.equal((await call('/subscriptions/confirm', { method: 'POST' })).status, 400);
	assert.deepEqual(confirmed, ['good', 'bad']);
});

test('many requests for a sample draw one email, and a failed one is not kept', async () => {
	captureLog();
	let drawn = 0;
	const { call } = app({
		preview: async () => {
			drawn += 1;
			if (drawn === 1) throw new Error('not yet');
			return '<h1>Two Sum</h1>';
		},
	});
	assert.equal((await call('/mail/problem/random')).status, 500);
	const answers = await Promise.all(Array.from({ length: 20 }, () => call('/mail/problem/random')));
	assert.ok(answers.every(({ status }) => status === 200));
	assert.equal(drawn, 2);
	// A problem's text comes from outside, so its scripts must not run on the server's address.
	assert.match(answers[0]!.headers.get('content-security-policy') ?? '', /^sandbox/);
});
