import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import {
	addToPlan, clearPlannedAnswers, failure, knownBug, lastEmailTo, newPlan, newProblem, newSubscriber, OPENAI, planAnswers,
	problemEmail, requestsTo, RESEND, runDailyJob, sentRecords, sentYesterday, solutionEmail, sql, subjectsTo, timePasses, useSystem,
} from './support.mjs';

useSystem();
const finished = (subscriber, plan) =>
	sql('select finished_at is not null from user_study_plans where user_id = :user and study_plan_id = :plan', { user: subscriber.id, plan }) === 't';

describe('Who gets which problem', () => {
	test('a plan is sent one problem a day, each once, and then stops', async () => {
		const problems = [newProblem(), newProblem(), newProblem()];
		const plan = newPlan(...problems);
		const reader = newSubscriber({ plans: [plan] });
		for (const day of [1, 2, 3]) {
			await runDailyJob();
			assert.equal((await subjectsTo(reader)).length, day);
			timePasses(reader);
		}
		assert.deepEqual((await subjectsTo(reader)).sort(), problems.map(problemEmail).sort());

		await runDailyJob();
		assert.equal((await subjectsTo(reader)).length, 3);
		assert.ok(finished(reader, plan));
	});

	test('subscribers at different places in a plan each get their own next problem', async () => {
		const [first, second] = [newProblem(), newProblem()];
		const plan = newPlan(first, second);
		const [early, late] = [newSubscriber({ plans: [plan] }), newSubscriber({ plans: [plan] })];
		sentYesterday(late, first);
		await runDailyJob();
		assert.equal((await subjectsTo(early)).length, 1);
		assert.deepEqual(await subjectsTo(late), [problemEmail(second)]);
	});

	test('a problem that is in two plans is sent once', async () => {
		const shared = newProblem();
		const reader = newSubscriber({ plans: [newPlan(shared), newPlan(shared)] });
		await runDailyJob();
		timePasses(reader);
		await runDailyJob();
		assert.deepEqual(await subjectsTo(reader), [problemEmail(shared)]);
	});

	test('a plan whose problems are not imported yet waits and is not marked finished', async () => {
		const plan = newPlan();
		const reader = newSubscriber({ plans: [plan] });
		await runDailyJob();
		assert.deepEqual(await subjectsTo(reader), []);
		assert.equal(finished(reader, plan), false);

		const problem = newProblem();
		addToPlan(plan, problem);
		await runDailyJob();
		assert.deepEqual(await subjectsTo(reader), [problemEmail(problem)]);
	});

	test('two runs at the same moment send one copy and keep one record', async () => {
		const problem = newProblem();
		const reader = newSubscriber({ plans: [newPlan(problem)] });
		await Promise.all([runDailyJob(), runDailyJob()]);
		assert.deepEqual(await subjectsTo(reader), [problemEmail(problem)]);
		assert.deepEqual(sentRecords(reader), [`${problem.title} PROBLEM_SENT`]);
	});

	// More than the services read at once (100), and enough to pass Resend's limit of 10 requests a second.
	test('a mailing to 105 subscribers reaches each once, from our address, at no more than 10 a second', async () => {
		const problem = newProblem();
		const plan = newPlan(problem);
		const readers = Array.from({ length: 105 }, () => newSubscriber({ plans: [plan] }));
		await runDailyJob();
		const requests = (await requestsTo(RESEND, problem.title)).map(({ body, at }) => ({ ...JSON.parse(body), at }));
		assert.deepEqual(requests.map(({ to }) => String(to)).sort(), readers.map(({ email }) => email).sort());
		assert.deepEqual([...new Set(requests.map(({ from }) => from))], ['Daily Coding Problem <daily@dcp.test>']);
		const times = requests.map(({ at }) => at).sort((a, b) => a - b);
		assert.ok(times.slice(10).every((time, i) => time - times[i] >= 1000), 'more than 10 in a second');
	});

	knownBug('a second run on the same day does not send a second problem', 'every run sends the next problem', async () => {
		const reader = newSubscriber({ plans: [newPlan(newProblem(), newProblem())] });
		await runDailyJob();
		await runDailyJob();
		assert.equal((await subjectsTo(reader)).length, 1);
	});
});

describe('Solutions', () => {
	test('a premium subscriber gets the solution a day after the problem, then the next problem', async () => {
		const problem = newProblem({ solution: '<p>The stored answer</p>' });
		const plan = newPlan(problem);
		const reader = newSubscriber({ plans: [plan], premium: true });
		await runDailyJob();
		assert.doesNotMatch(await lastEmailTo(reader), /The stored answer/);

		timePasses(reader);
		const next = newProblem();
		addToPlan(plan, next);
		await runDailyJob();
		assert.deepEqual(await subjectsTo(reader), [problemEmail(problem), solutionEmail(problem)]);
		assert.match(await lastEmailTo(reader), /The stored answer/);

		timePasses(reader);
		await runDailyJob();
		assert.deepEqual(await subjectsTo(reader), [problemEmail(problem), solutionEmail(problem), problemEmail(next)]);
	});

	test('a free subscriber never gets a solution, even one that is already written', async () => {
		const problem = newProblem({ solution: '<p>The stored answer</p>' });
		const reader = newSubscriber({ plans: [newPlan(problem)] });
		await runDailyJob();
		assert.doesNotMatch(await lastEmailTo(reader), /The stored answer/);
		timePasses(reader);
		await runDailyJob();
		assert.deepEqual(await subjectsTo(reader), [problemEmail(problem)]);
	});

	test('a solution is written once and then reused', async () => {
		const problem = newProblem();
		const plan = newPlan(problem);
		for (const turn of ['first', 'second']) {
			const reader = newSubscriber({ plans: [plan], premium: true });
			sentYesterday(reader, problem);
			await runDailyJob();
			assert.deepEqual(await subjectsTo(reader), [solutionEmail(problem)], turn);
			assert.match(await lastEmailTo(reader), /two_sum/);
		}
		assert.equal((await requestsTo(OPENAI, problem.title)).length, 1);
	});

	const dueForSolution = (options) => {
		const problem = newProblem(options);
		const reader = newSubscriber({ plans: [newPlan(problem)], premium: true });
		sentYesterday(reader, problem);
		return { problem, reader };
	};
	const reply = (content, finish_reason = 'stop') => ({
		status: 200,
		body: { id: 'x', object: 'chat.completion', created: 1, model: 'x', choices: [{ index: 0, finish_reason, message: { role: 'assistant', content } }] },
	});

	test('when the solution cannot be written nothing is sent, and the next run sends it', async () => {
		const { problem, reader } = dueForSolution();
		await planAnswers(OPENAI, problem.title, Array(20).fill(failure));
		await runDailyJob();
		assert.deepEqual(await subjectsTo(reader), []);

		await clearPlannedAnswers();
		await runDailyJob();
		assert.deepEqual(await subjectsTo(reader), [solutionEmail(problem)]);
	});

	knownBug('an empty answer is not sent as a solution', 'an email saying "Failed to generate solution." is sent and recorded', async () => {
		const { problem, reader } = dueForSolution();
		await planAnswers(OPENAI, problem.title, Array(20).fill(reply('')));
		await runDailyJob();
		assert.deepEqual(await subjectsTo(reader), []);
	});

	knownBug('a solution written without any formatting is still in the email', 'the solution email leaves with no solution in it', async () => {
		const { problem, reader } = dueForSolution();
		await planAnswers(OPENAI, problem.title, [reply('Keep a running total and return it.')]);
		await runDailyJob();
		assert.ok((await lastEmailTo(reader)).includes('Keep a running total'), 'the solution is missing');
	});

	knownBug('a solution cut off part-way is not saved for everyone', 'the part is saved and sent to every premium subscriber', async () => {
		const { problem } = dueForSolution();
		await planAnswers(OPENAI, problem.title, Array(20).fill(reply('Use a **map**. First, take each', 'length')));
		await runDailyJob();
		assert.equal(sql('select solution from leetcode.problems where id = :id', { id: problem.id }), '');
	});

	knownBug('the last solution still arrives when a run comes just short of a day later', 'the plan is marked finished and the solution never comes', async () => {
		const problem = newProblem();
		const reader = newSubscriber({ plans: [newPlan(problem)], premium: true });
		await runDailyJob();
		timePasses(reader, '23 hours 59 minutes');
		await runDailyJob();
		timePasses(reader);
		await runDailyJob();
		assert.deepEqual(await subjectsTo(reader), [problemEmail(problem), solutionEmail(problem)]);
	});
});
