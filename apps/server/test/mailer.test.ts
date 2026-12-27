import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { createMailer } from '../src/mailer.js';

const settings = { resendKey: 'key', from: 'daily@example.test', insteadOfSubscribers: undefined };
const email = { to: 'reader@example.test', subject: 'Two Sum', html: '<p>x</p>', unsubscribeUrl: 'https://api.example.test/unsubscribe?token=t' };

function resend(...answers: (() => Response)[]) {
	const requests: { key: string | null; body: Record<string, unknown>; at: number }[] = [];
	const request = (async (_url: string, init: RequestInit) => {
		requests.push({ key: new Headers(init.headers).get('idempotency-key'), body: JSON.parse(String(init.body)), at: Date.now() });
		return (answers.shift() ?? (() => Response.json({ id: 'x' })))();
	}) as typeof fetch;
	return { requests, request };
}

describe('Sending', { concurrency: true }, () => {
	test('a mail app gets a one-click unsubscribe address, but only an https one', async () => {
		const { requests, request } = resend();
		const send = createMailer(settings, request);
		await send(email);
		await send({ ...email, unsubscribeUrl: 'http://localhost:8080/unsubscribe?token=t' });
		assert.deepEqual(requests.map(({ body }) => body.headers), [
			{ 'List-Unsubscribe': `<${email.unsubscribeUrl}>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' },
			{},
		]);
	});

	test('a failed request is repeated with the same key, and another email has another key', async () => {
		const { requests, request } = resend(() => new Response('', { status: 500 }), () => { throw new Error('lost'); });
		const send = createMailer(settings, request);
		await send(email);
		await send({ ...email, to: 'other@example.test' });
		const [first, second, third, other] = requests.map(({ key }) => key);
		assert.ok(first);
		assert.deepEqual([second, third], [first, first]);
		assert.notEqual(other, first);
	});

	test('after three refusals it fails, without the address in the error', async () => {
		const refusal = () => new Response('reader@example.test is not allowed', { status: 403 });
		const { requests, request } = resend(refusal, refusal, refusal);
		await assert.rejects(createMailer(settings, request)(email), { message: 'Resend answered 403' });
		assert.equal(requests.length, 3);
	});

	test('outside production every email goes to the one fixed address', async () => {
		const { requests, request } = resend();
		await createMailer({ ...settings, insteadOfSubscribers: 'me@example.test' }, request)(email);
		assert.equal(requests[0]!.body.to, 'me@example.test');
	});

	test('emails asked for at once leave one after another', async () => {
		const { requests, request } = resend();
		const send = createMailer(settings, request);
		await Promise.all(Array.from({ length: 5 }, (_, i) => send({ ...email, to: `${i}@example.test` })));
		assert.ok(requests.at(-1)!.at - requests[0]!.at >= 750);
	});
});
