import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import {
	clearPlannedAnswers, failure, newPlan, newProblem, newSubscriber, planAnswers, problemEmail, requestsTo, RESEND, runDailyJob,
	sentRecords, subjectsTo, useSystem,
} from './support.mjs';

useSystem();
const always = (answer) => Array(50).fill(answer);

describe('When sending fails', () => {
	test('a refused email is not recorded, others still get theirs, and the next run sends the same one', async () => {
		const problems = [newProblem(), newProblem()];
		const plan = newPlan(...problems);
		const [unlucky, lucky] = [newSubscriber({ plans: [plan] }), newSubscriber({ plans: [plan] })];
		await planAnswers(RESEND, unlucky.email, always(failure));
		await runDailyJob();
		assert.deepEqual(await subjectsTo(unlucky), []);
		assert.deepEqual(sentRecords(unlucky), []);
		assert.equal((await subjectsTo(lucky)).length, 1);

		const refused = JSON.parse((await requestsTo(RESEND, unlucky.email))[0].body).subject;
		await clearPlannedAnswers();
		await runDailyJob();
		assert.deepEqual(await subjectsTo(unlucky), [refused]);
		assert.equal(sentRecords(unlucky).length, 1);
	});

	test('an email that is accepted on a later try is delivered once and recorded', async () => {
		const problem = newProblem();
		const reader = newSubscriber({ plans: [newPlan(problem)] });
		await planAnswers(RESEND, reader.email, [failure]);
		await runDailyJob();
		assert.deepEqual(await subjectsTo(reader), [problemEmail(problem)]);
		assert.deepEqual(sentRecords(reader), [`${problem.title} PROBLEM_SENT`]);
		assert.equal((await requestsTo(RESEND, reader.email)).length, 2);
	});

	test('an email whose answer is lost once is delivered once and recorded', async () => {
		const problem = newProblem();
		const reader = newSubscriber({ plans: [newPlan(problem)] });
		await planAnswers(RESEND, reader.email, ['lost']);
		await runDailyJob();
		assert.deepEqual(await subjectsTo(reader), [problemEmail(problem)]);
		assert.deepEqual(sentRecords(reader), [`${problem.title} PROBLEM_SENT`]);
	});

	test('an email whose answers are all lost is asked for again by the next run, without a second copy', async () => {
		const problem = newProblem();
		const reader = newSubscriber({ plans: [newPlan(problem)] });
		await planAnswers(RESEND, reader.email, always('lost'));
		await runDailyJob();
		assert.deepEqual(await subjectsTo(reader), [problemEmail(problem)]);
		assert.deepEqual(sentRecords(reader), []);

		await clearPlannedAnswers();
		await runDailyJob();
		assert.deepEqual(await subjectsTo(reader), [problemEmail(problem)]);
		assert.deepEqual(sentRecords(reader), [`${problem.title} PROBLEM_SENT`]);
		const keys = new Set((await requestsTo(RESEND, reader.email)).map((request) => request.key));
		assert.equal(keys.size, 1);
		assert.ok(!keys.has(undefined));
	});
});
