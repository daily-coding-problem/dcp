import assert from 'node:assert/strict';
import { after, afterEach, beforeEach, describe, mock, test } from 'node:test';
import { connect, createServer, type AddressInfo, type Socket } from 'node:net';
import { ConfirmationEmails } from '../src/confirmation-emails.js';
import { DailyEmail } from '../src/daily-email.js';
import { transaction } from '../src/database.js';
import { Jobs } from '../src/jobs.js';
import type { Email } from '../src/mailer.js';
import { Problems } from '../src/problems.js';
import { Subscribers } from '../src/subscribers.js';
import { captureLog, testDatabase } from './support.js';

// Far from UTC, so that a time read in the computer's own zone shows.
process.env.TZ = 'America/New_York';
const HOUR = 60 * 60 * 1000;
const database = testDatabase();
const subscribers = new Subscribers(database);
const problems = new Problems(database);
let lines: string[];
let start: number;

beforeEach(async () => {
	lines = captureLog();
	await database.query('truncate users, leetcode.problems, leetcode.study_plans restart identity cascade');
	mock.timers.enable({ apis: ['Date'], now: Date.now() });
	start = Date.now();
});
afterEach(() => {
	mock.timers.reset();
	mock.restoreAll();
	assert.doesNotMatch(lines.join('\n'), /@/, 'an address was logged');
});
after(() => database.end());

/** A daily email whose sending can be made to fail, and whose later rounds run when the test says so. */
function dailyEmail() {
	const asked: Email[] = [];
	const system = {
		asked,
		failing: false,
		sendingTakes: 0,
		aiFails: false,
		answersWritten: 0,
		rounds: [] as { work: () => void; at: number }[],
		subjects: () => asked.map(({ subject }) => subject),
		/** Moves the clock to the next round and waits until the round has ended. */
		async nextRound() {
			const round = system.rounds.shift()!;
			mock.timers.setTime(round.at);
			await round.work();
			return (round.at - start) / HOUR;
		},
	};
	const mailing = new DailyEmail({
		database,
		problems,
		subscribers,
		publicUrl: 'https://api.example.test',
		ask: async () => {
			if (system.aiFails) throw new Error('the AI answered with nothing');
			system.answersWritten += 1;
			return 'Use a **map**.';
		},
		send: async (email) => {
			asked.push(email);
			if (system.sendingTakes) await new Promise((resolve) => setTimeout(resolve, system.sendingTakes));
			if (system.failing) throw new Error('Resend answered 500');
		},
		later: (work, milliseconds) => void system.rounds.push({ work, at: Date.now() + milliseconds }),
	});
	return Object.assign(system, { mailing });
}

async function subscriber(count: number, { premium = false } = {}) {
	const unconfirmed = await subscribers.signUp(`reader${Math.random()}@example.test`, 'UTC');
	assert.ok(await subscribers.confirm(unconfirmed!.token));
	const { rows } = await database.query('update users set is_premium = $1 where id = (select max(id) from users) returning id', [premium]);
	for (let n = 1; n <= count; n += 1) {
		await database.query(
			`with p as (insert into leetcode.problems (question_id, title, slug, content, link, difficulty)
				values ($1::int, 'Problem ' || $1::int, 'p' || $1::int, '<p>x</p>', 'https://x.test', 'Easy') on conflict do nothing returning id)
			insert into leetcode.study_plan_problems select s.id, p.id, 'Test' from p, leetcode.study_plans s`,
			[n],
		);
	}
	return rows[0].id as number;
}
const timePasses = (time: string) =>
	database.query('update user_seen_problems set problem_sent_at = problem_sent_at - $1::interval, solution_sent_at = solution_sent_at - $1::interval', [time]);
const seen = async () => (await database.query('select status from user_seen_problems order by id')).rows.map(({ status }) => status);

describe('Emails that are not confirmed', () => {
	test('are asked for again 1, 3, 7 and 15 hours after the mailing began, and then left to the next one', async () => {
		const system = dailyEmail();
		await subscriber(2);
		system.failing = true;
		await system.mailing.run();
		const hours = [];
		while (system.rounds.length) hours.push(await system.nextRound());
		assert.deepEqual(hours, [1, 3, 7, 15]);
		assert.equal(system.asked.length, 5);
		assert.equal(new Set(system.asked.map((email) => JSON.stringify(email))).size, 1, 'a repeat must be the same email');
		assert.deepEqual(await seen(), []);
	});

	test('are recorded when a later round succeeds, and no round follows', async () => {
		const system = dailyEmail();
		await subscriber(2);
		system.failing = true;
		await system.mailing.run();
		system.failing = false;
		await system.nextRound();
		assert.deepEqual(await seen(), ['PROBLEM_SENT']);
		assert.equal(system.rounds.length, 0);
	});

	test('are not asked for again once another mailing had them confirmed', async () => {
		const system = dailyEmail();
		await subscriber(2);
		system.failing = true;
		await system.mailing.run();
		system.failing = false;
		await system.mailing.run();
		await system.nextRound();
		assert.equal(system.asked.length, 2);
		assert.equal(system.rounds.length, 0);
	});

	test('are not asked for while the job is switched off, or 23 hours after the first time', async () => {
		const system = dailyEmail();
		await subscriber(1);
		system.failing = true;
		let enabled = false;
		await system.mailing.run(async () => enabled);
		await system.nextRound();
		assert.equal(system.asked.length, 1);
		enabled = true;
		system.rounds[0]!.at = start + 23 * HOUR; // the computer slept
		await system.nextRound();
		assert.equal(system.asked.length, 1);
	});

	test('are chosen again by another mailing, even when a solution has become due meanwhile', async () => {
		const system = dailyEmail();
		await subscriber(2, { premium: true });
		const at = async (time: string) => {
			mock.timers.setTime(Date.parse(time));
			await system.mailing.run();
		};
		await at('2030-01-01T06:00:00Z');
		system.failing = true;
		await at('2030-01-02T01:00:00Z');
		system.failing = false;
		await at('2030-01-02T03:00:00Z');
		await system.nextRound();
		const second = 'Daily Coding Problem - Problem 2';
		assert.deepEqual(system.subjects(), ['Daily Coding Problem - Problem 1', second, second]);
	});

	test('stop for someone who unsubscribes in between', async () => {
		const system = dailyEmail();
		await subscriber(1);
		system.failing = true;
		await system.mailing.run();
		const token = new URL(system.asked[0]!.unsubscribeUrl!).searchParams.get('token')!;
		assert.ok(await subscribers.unsubscribe(token));
		await system.nextRound();
		assert.equal(system.asked.length, 1);
	});
});

describe('A solution', () => {
	test('that cannot be written is tried again for days, and then no longer holds up the problems', async () => {
		const system = dailyEmail();
		await subscriber(2, { premium: true });
		await system.mailing.run();
		system.aiFails = true;
		for (const day of [1, 2]) {
			mock.timers.tick(24 * HOUR);
			await system.mailing.run();
			assert.deepEqual(system.subjects(), ['Daily Coding Problem - Problem 1'], `day ${day}`);
		}
		mock.timers.tick(24 * HOUR);
		await system.mailing.run();
		assert.equal(system.subjects().at(-1), 'Daily Coding Problem - Problem 2');

		system.aiFails = false;
		for (const next of ['Problem 2', 'Problem 1']) {
			mock.timers.tick(24 * HOUR);
			await system.mailing.run();
			assert.equal(system.subjects().at(-1), `Daily Coding Problem Solution - ${next}`);
		}
	});

	test('is written once for everyone who is due it', async () => {
		const system = dailyEmail();
		await subscriber(1, { premium: true });
		await subscriber(0, { premium: true });
		await system.mailing.run();
		await timePasses('1 day');
		await system.mailing.run();
		assert.equal(system.asked.length, 4);
		assert.equal(system.answersWritten, 1);
		assert.match(system.asked[3]!.html, /<strong>map<\/strong>/);
	});
});

test('fifteen mailings started at once finish, and send one email', { timeout: 30_000 }, async () => {
	const system = dailyEmail();
	await subscriber(3);
	system.sendingTakes = 100;
	await Promise.all(Array.from({ length: 15 }, () => system.mailing.run()));
	assert.equal(system.asked.length, 1);
});

test('stopping sends no more, and records every email already asked for', async () => {
	const system = dailyEmail();
	for (let i = 0; i < 12; i += 1) await subscriber(i ? 0 : 1);
	system.sendingTakes = 200;
	const mailing = system.mailing.run();
	while (!system.asked.length) await new Promise((resolve) => setTimeout(resolve, 5));
	await system.mailing.stop();
	assert.ok(system.asked.length < 12);
	assert.equal((await seen()).length, system.asked.length);
	await mailing;
});

test('a problem without its text is passed over until the text is there', async () => {
	const system = dailyEmail();
	await subscriber(2);
	await database.query(`update leetcode.problems set content = null where slug = 'p1'`);
	await system.mailing.run();
	assert.deepEqual(system.subjects(), ['Daily Coding Problem - Problem 2']);
	await timePasses('1 day');
	await system.mailing.run();
	assert.equal(system.asked.length, 1);
	await database.query(`update leetcode.problems set content = '<p>x</p>' where slug = 'p1'`);
	await system.mailing.run();
	assert.equal(system.subjects().at(-1), 'Daily Coding Problem - Problem 1');
});

test('a day begins at midnight UTC by the server\'s clock, and a solution waits 20 hours', async () => {
	const system = dailyEmail();
	await subscriber(2, { premium: true });
	const at = async (time: string) => {
		mock.timers.setTime(Date.parse(time));
		await system.mailing.run();
		return system.subjects().length;
	};
	assert.equal(await at('2030-01-01T06:00:00Z'), 1);
	assert.equal(await at('2030-01-01T23:59:59Z'), 1);
	assert.equal(await at('2030-01-02T00:00:00Z'), 2);
	assert.equal(system.subjects()[1], 'Daily Coding Problem - Problem 2', 'the solution is not due after 18 hours');
	assert.equal(await at('2030-01-03T00:00:00Z'), 3);
	assert.match(system.subjects()[2]!, /Solution/);
});

test('a connection lost during a sign-up fails that sign-up and nothing else', async () => {
	const sockets: Socket[] = [];
	const proxy = createServer((socket) => {
		const onward = connect(Number(process.env.PGPORT), process.env.PGHOST!);
		for (const each of [socket, onward]) sockets.push(each.on('error', () => undefined));
		socket.pipe(onward).pipe(socket);
	});
	await new Promise<void>((resolve) => proxy.listen(0, '127.0.0.1', resolve));
	const through = testDatabase((proxy.address() as AddressInfo).port);
	const failed = assert.rejects(transaction(through, (client) => client.query('select pg_sleep(5)')));
	await new Promise((resolve) => setTimeout(resolve, 300));
	sockets.forEach((socket) => socket.resetAndDestroy());
	await failed;
	await new Promise((resolve) => setTimeout(resolve, 100));
	proxy.close();
	await through.end();
});

// Intent: the daily problem goes to an address only after its owner confirms it from an email.
describe('A sign-up', () => {
	const address = 'Ada.Madeup@example.test';
	const stored = async () => (await database.query('select * from users order by id')).rows;
	/** Moves every confirmation link's end into the past, as if that much time went by. */
	const linksAge = (time: string) =>
		database.query('update users set unsubscribe_token_expires_at = unsubscribe_token_expires_at - $1::interval', [time]);

	test('is not mailed until it is confirmed, and its link works once', async () => {
		const system = dailyEmail();
		const unconfirmed = (await subscribers.signUp(address, 'UTC'))!;
		assert.equal(unconfirmed.email, 'ada.madeup@example.test');
		await system.mailing.run();
		assert.equal(system.asked.length, 0);
		assert.equal((await stored())[0].is_subscribed, false);

		assert.equal(await subscribers.confirm(unconfirmed.token), true);
		assert.equal((await stored())[0].is_subscribed, true);
		assert.equal(await subscribers.confirm(unconfirmed.token), false);
		const plans = await database.query('select s.slug from user_study_plans p join leetcode.study_plans s on s.id = p.study_plan_id');
		assert.deepEqual(plans.rows, [{ slug: 'leetcode-75' }]);
	});

	test('is sent one confirmation a day, however often it is repeated, and none once confirmed', async () => {
		const first = (await subscribers.signUp(address, 'UTC'))!;
		for (let i = 0; i < 5; i += 1) assert.equal(await subscribers.signUp(address.toUpperCase(), 'UTC'), undefined);
		await linksAge('23 hours');
		assert.equal(await subscribers.signUp(address, 'UTC'), undefined);

		await linksAge('1 hour');
		assert.equal(await subscribers.confirm(first.token), false, 'the link works for 24 hours');
		const second = (await subscribers.signUp(address, 'Asia/Tokyo'))!;
		assert.notEqual(second.token, first.token);
		assert.equal((await stored()).length, 1);
		assert.equal((await stored())[0].timezone, 'Asia/Tokyo');

		assert.equal(await subscribers.confirm(second.token), true);
		await linksAge('100 days');
		assert.equal(await subscribers.signUp(address, 'UTC'), undefined);
	});

	test('keeps its link through the token job, and only it is deleted once the link has ended', async () => {
		await subscriber(0);
		await database.query(`update users set unsubscribe_token_expires_at = localtimestamp - interval '2 days'`);
		// Stored before sign-ups were confirmed: not subscribed, and never asked to confirm.
		await database.query(`insert into users (email, is_subscribed, unsubscribe_token, unsubscribe_token_expires_at)
			values ('old@example.test', false, null, null), ('older@example.test', false, 'abc', localtimestamp - interval '1 year')`);
		await subscribers.signUp('waiting@example.test', 'UTC');
		await subscribers.signUp('forgotten@example.test', 'UTC');
		await database.query(`update users set unsubscribe_token_expires_at = localtimestamp - interval '1 minute' where email = 'forgotten@example.test'`);
		const links = async () => (await database.query(`select unsubscribe_token from users where email = 'forgotten@example.test'`)).rows;
		const before = await links();
		await new Jobs(database, dailyEmail().mailing, subscribers).runByHand('generate_unsubscribe_token');
		assert.deepEqual(await links(), before);

		await new Jobs(database, dailyEmail().mailing, subscribers).runByHand('anonymize_user_data_cleanup');
		const left = (await stored()).map(({ email }) => email);
		assert.equal(left.length, 4);
		assert.ok(!left.includes('forgotten@example.test'));
	});

	test('is sent a link that confirms it, without an unsubscribe link', async () => {
		const asked: Email[] = [];
		const confirmations = new ConfirmationEmails(subscribers, async (email) => void asked.push(email), 'https://api.example.test');
		confirmations.send((await subscribers.signUp(address, 'UTC'))!);
		await confirmations.drained();
		assert.equal(asked[0]!.to, 'ada.madeup@example.test');
		assert.equal(asked[0]!.unsubscribeUrl, undefined);
		const link = new URL(/href="(https:\/\/api\.example\.test\/api\/v1\/subscriptions\/confirm\?token=[^"]+)"/.exec(asked[0]!.html)![1]!);
		assert.equal(await subscribers.confirm(link.searchParams.get('token')!), true);
	});

	test('whose email could not be sent is forgotten, so that signing up again sends one', async () => {
		const confirmations = new ConfirmationEmails(
			subscribers,
			async () => {
				throw new Error('Resend answered 500');
			},
			'https://api.example.test',
		);
		confirmations.send((await subscribers.signUp(address, 'UTC'))!);
		await confirmations.drained();
		assert.deepEqual(await stored(), []);
		assert.ok(await subscribers.signUp(address, 'UTC'));
	});
});

describe('Jobs', () => {
	const jobRow = async (name: string) => (await database.query('select * from cron_jobs where name = $1', [name])).rows[0];

	test('run on the schedule in the table only while switched on, and note when they ran', async () => {
		mock.timers.reset();
		const name = 'Handle Expired Tokens';
		const { schedule } = await jobRow(name);
		await database.query(`update cron_jobs set enabled = false, last_run_at = null, schedule = '* * * * * ?' where name = $1`, [name]);
		const id = await subscriber(0);
		await database.query(`update users set unsubscribe_token = 'old', unsubscribe_token_expires_at = localtimestamp - interval '1 day' where id = $1`, [id]);
		const token = async () => (await database.query('select unsubscribe_token from users where id = $1', [id])).rows[0].unsubscribe_token;
		const pause = () => new Promise((resolve) => setTimeout(resolve, 1500));
		const scheduled = await new Jobs(database, dailyEmail().mailing, subscribers).schedule();
		try {
			await pause();
			assert.equal(await token(), 'old');
			assert.equal((await jobRow(name)).last_run_at, null);

			await database.query('update cron_jobs set enabled = true where name = $1', [name]);
			await pause();
			assert.notEqual(await token(), 'old');
			const row = await jobRow(name);
			assert.ok(row.last_run_at && row.next_run_at > row.last_run_at);
			const inUtc = `select from cron_jobs where name = $1 and last_run_at > (now() at time zone 'UTC') - interval '1 minute' and last_run_at <= now() at time zone 'UTC'`;
			assert.equal((await database.query(inUtc, [name])).rowCount, 1);
		} finally {
			scheduled.forEach((job) => job.stop());
			await pause();
			await database.query('update cron_jobs set enabled = false, schedule = $2 where name = $1', [name, schedule]);
		}
	});

	test('follow UTC, and a scheduled mailing asks again only while its job is on', async () => {
		mock.timers.reset();
		const name = 'Send Daily Coding Problems';
		let mayAskAgain: (() => Promise<boolean>) | undefined;
		const mailing = { run: async (allowed: () => Promise<boolean>) => void (mayAskAgain = allowed) } as unknown as DailyEmail;
		const scheduled = await new Jobs(database, mailing, subscribers).schedule();
		assert.equal(scheduled[0]!.nextRun()!.toISOString().slice(11), '00:00:00.000Z');
		await database.query('update cron_jobs set enabled = true where name = $1', [name]);
		await scheduled[0]!.trigger();
		assert.equal(await mayAskAgain!(), true);
		await database.query('update cron_jobs set enabled = false where name = $1', [name]);
		assert.equal(await mayAskAgain!(), false);
		scheduled.forEach((job) => job.stop());
	});

	test('are found by name in any capitals, with spaces or underscores', async () => {
		const jobs = new Jobs(database, dailyEmail().mailing, subscribers);
		assert.equal(await jobs.runByHand('Generate Unsubscribe_Token'), true);
		for (const name of ['nothing', 'constructor', '']) assert.equal(await jobs.runByHand(name), false);
	});
});

test('a database error is logged without the row it is about', async () => {
	const { reason } = await import('../src/log.js');
	await subscribers.signUp('secret@example.test', 'UTC');
	const error = await database.query(`insert into users (email) values ('secret@example.test')`).catch((e: unknown) => e);
	assert.match(String((error as { detail: string }).detail), /secret@/);
	assert.equal(reason(error), 'database error 23505');
});
