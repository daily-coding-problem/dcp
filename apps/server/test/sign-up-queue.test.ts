import assert from 'node:assert/strict';
import { afterEach, mock, test } from 'node:test';
import { SignUpQueue } from '../src/sign-up-queue.js';
import { captureLog } from './support.js';

afterEach(() => mock.restoreAll());

test('sign-ups are stored in order, and one that fails does not stop the next', async () => {
	const lines = captureLog();
	const stored: string[] = [];
	const queue = new SignUpQueue(async (email) => {
		if (email === 'bad@example.test') throw new Error('refused');
		stored.push(email);
	});
	for (const email of ['a@example.test', 'bad@example.test', 'b@example.test']) queue.add(email, null);
	await queue.drained();
	assert.deepEqual(stored, ['a@example.test', 'b@example.test']);
	assert.match(lines.join(), /refused/);
	assert.doesNotMatch(lines.join(), /@/);
});

test('when 1000 wait, more are dropped without naming them', async () => {
	const lines = captureLog();
	let stored = 0;
	const queue = new SignUpQueue(async () => void (stored += 1));
	for (let i = 0; i < 1001; i += 1) queue.add(`${i}@example.test`, null);
	await queue.drained();
	assert.equal(stored, 1000);
	assert.equal(lines.length, 1);
	assert.doesNotMatch(lines.join(), /@/);
	queue.add('later@example.test', null);
	await queue.drained();
	assert.equal(stored, 1001);
});
