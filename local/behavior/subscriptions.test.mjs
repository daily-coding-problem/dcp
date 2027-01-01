import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import {
	api, confirm, confirmationPath, failure, followUnsubscribeLink, lastEmailTo, newAddress, newPlan, newProblem, newSubscriber, planAnswers,
	remember, RESEND, runDailyJob, runJob, sentRecords, sentYesterday, sql, subjectsTo, timePasses, unsubscribeToken, until, useSystem,
} from './support.mjs';

useSystem();
const signUp = (body) => api('/subscriptions/subscribe', { method: 'POST', body });
const stored = async (email) =>
	remember(await until(`${email} to be stored`, () => sql(`select id from users where email = :'email'`, { email })));
const unsubscribe = (token) => api(`/subscriptions/unsubscribe?token=${encodeURIComponent(token)}`, { method: 'POST' });
const user = ({ id }) => JSON.parse(sql('select row_to_json(u) from users u where id = :id', { id }) || 'null');
const daysLeft = ({ id }) =>
	Number(sql('select extract(epoch from unsubscribe_token_expires_at - localtimestamp) / 86400 from users where id = :id', { id }));

// Intent: the daily problem goes to an address only after its owner confirms it from an email.
describe('Signing up', () => {
	test('a new address gets a confirmation and no problem until it is confirmed', async () => {
		const email = newAddress();
		assert.equal((await signUp({ email, timezone: 'Europe/Paris' })).status, 202);
		const id = await stored(email);
		const path = await confirmationPath(email);
		const page = await (await fetch(process.env.API + path)).text();
		assert.match(page, /<form method="post">/);
		await runDailyJob();
		assert.equal(user({ id }).is_subscribed, false, 'opening the link must not confirm');
		assert.deepEqual(await subjectsTo({ email }), ['Confirm your email address for Daily Coding Problem']);

		assert.equal((await confirm(email)).status, 200);
		assert.equal(user({ id }).is_subscribed, true);
		assert.equal((await confirm(email)).status, 400);
	});

	test('a confirmed address is free, on the LeetCode 75 plan', async () => {
		const email = newAddress();
		assert.equal((await signUp({ email, timezone: 'Europe/Paris', isPremium: true, premium: true })).status, 202);
		const id = await stored(email);
		assert.equal((await confirm(email)).status, 200);
		const reader = user({ id });
		assert.equal(reader.is_subscribed, true);
		assert.equal(reader.is_premium, false);
		assert.equal(reader.timezone, 'Europe/Paris');
		assert.equal(sql(`select string_agg(p.slug, ',') from user_study_plans u join leetcode.study_plans p on p.id = u.study_plan_id
			where user_id = :id`, { id: reader.id }), 'leetcode-75');
	});

	test('new, unconfirmed and confirmed addresses are answered alike, and repeating sends no more email', async () => {
		const [waiting, fresh, marker] = [newAddress(), newAddress(), newAddress()];
		await signUp({ email: waiting, timezone: 'UTC' });
		await confirmationPath(waiting);
		const reader = newSubscriber({ plans: [] });
		const answers = [];
		for (const email of [fresh, waiting, waiting, waiting, reader.email]) {
			const response = await signUp({ email, timezone: 'UTC' });
			answers.push([response.status, await response.text()]);
		}
		assert.deepEqual(new Set(answers.map(String)).size, 1);
		await signUp({ email: marker, timezone: 'UTC' });
		await confirmationPath(marker); // sign-ups are taken in order, so any email for the others was asked for first
		assert.equal((await subjectsTo({ email: waiting })).length, 1);
		assert.deepEqual(await subjectsTo(reader), []);
		await stored(fresh);
	});

	test('a sign-up never confirmed is deleted by the clean-up job once its link has ended', async () => {
		const [email, current] = [newAddress(), newAddress()];
		await signUp({ email, timezone: 'UTC' });
		await signUp({ email: current, timezone: 'UTC' });
		const [id, kept] = [await stored(email), await stored(current)];
		const path = await confirmationPath(email);
		const hoursLeft = 'select extract(epoch from unsubscribe_token_expires_at - localtimestamp) / 3600 from users where id = :id';
		assert.ok(Math.abs(sql(hoursLeft, { id }) - 24) < 0.1);
		sql(`update users set unsubscribe_token_expires_at = localtimestamp - interval '1 minute' where id = :id`, { id });
		assert.equal((await fetch(process.env.API + path, { method: 'POST' })).status, 400);
		await runJob('anonymize_user_data_cleanup');
		assert.equal(user({ id }), null);
		assert.ok(user({ id: kept }));
	});

	test('a known address is answered like a new one and nothing about it changes', async () => {
		const reader = newSubscriber({ plans: [newPlan(newProblem())], premium: true });
		await runDailyJob();
		const before = user(reader);
		const other = newAddress();
		const [known, unknown] = [await signUp({ email: reader.email, timezone: 'Asia/Tokyo' }), await signUp({ email: other, timezone: 'UTC' })];
		assert.equal(known.status, unknown.status);
		assert.equal(await known.text(), await unknown.text());
		await stored(other); // sign-ups are stored in order, so the first is done too
		assert.deepEqual(user(reader), before);
		assert.equal(sentRecords(reader).length, 1);
	});

	test('someone who unsubscribed can sign up again as new', async () => {
		const email = newAddress();
		await signUp({ email, timezone: 'UTC' });
		const first = { id: await stored(email) };
		assert.equal((await confirm(email)).status, 200);
		assert.equal((await unsubscribe(user(first).unsubscribe_token)).status, 200);
		await signUp({ email, timezone: 'UTC' });
		assert.notEqual(await stored(email), first.id);
	});

	test('a request without an address is refused', async () => {
		assert.equal((await signUp({ timezone: 'UTC' })).status, 400);
		assert.equal((await signUp({ email: ' ', timezone: 'UTC' })).status, 400);
	});

	test('a request that cannot be read is refused without repeating the address', async () => {
		const email = newAddress();
		const response = await signUp(`{"email": "${email}", "timezone": `);
		assert.equal(response.status, 400);
		assert.ok(!(await response.text()).includes(email));
	});

	test('the same address in other capitals is one subscriber', async () => {
		const [email, marker] = [newAddress(), newAddress()];
		await signUp({ email, timezone: 'UTC' });
		await signUp({ email: email.toUpperCase(), timezone: 'UTC' });
		await signUp({ email: marker, timezone: 'UTC' });
		await stored(marker);
		assert.equal(sql(`select count(*) from users where lower(email) = :'email'`, { email }), '1');
	});
});

describe('Unsubscribing', () => {
	test('opening the link changes nothing, because mail scanners open every link', async () => {
		const reader = newSubscriber({ plans: [] });
		const page = await api(`/subscriptions/unsubscribe?token=${reader.token}`);
		assert.equal(page.status, 200);
		assert.match(await page.text(), /<form method="post">/);
		assert.equal(user(reader).email, reader.email);
	});

	test('the emailed link erases who they are and stops the emails', async () => {
		const plan = newPlan(newProblem(), newProblem());
		const reader = newSubscriber({ plans: [plan], premium: true });
		sql('insert into user_subscriptions (user_id, study_plan_id) values (:id, :plan)', { id: reader.id, plan });
		await runDailyJob();
		assert.equal((await followUnsubscribeLink(await lastEmailTo(reader))).status, 200);

		const erased = user(reader);
		assert.match(erased.email, /^anonymized-/);
		assert.deepEqual(
			[erased.timezone, erased.is_premium, erased.is_subscribed, erased.is_anonymized, erased.unsubscribe_token],
			['UTC', false, false, true, null],
		);
		assert.ok(erased.anonymized_at, 'the clean-up job goes by this time');
		for (const table of ['user_study_plans', 'user_subscriptions']) {
			assert.equal(sql(`select count(*) from ${table} where user_id = :id`, { id: reader.id }), '0', table);
		}

		timePasses(reader);
		await runDailyJob();
		assert.equal((await subjectsTo(reader)).length, 1);
		assert.deepEqual(await subjectsTo(erased), []);
	});

	test('someone who unsubscribes while a mailing runs stays erased', async () => {
		const plan = newPlan(newProblem());
		const [reader, slow] = [newSubscriber({ plans: [plan] }), newSubscriber({ plans: [plan] })];
		await planAnswers(RESEND, slow.email, Array(50).fill(failure)); // tried again for two seconds, which keeps the run going
		let running = true;
		const job = runDailyJob().finally(() => (running = false));
		await until('the email', async () => (await subjectsTo(reader)).length);
		assert.equal((await followUnsubscribeLink(await lastEmailTo(reader))).status, 200);
		assert.ok(running, 'the mailing ended too early for this test to show anything');
		await job;
		assert.match(user(reader).email, /^anonymized-/);
		assert.equal(user(reader).unsubscribe_token, null);
	});

	test('a wrong, used or expired link is refused and changes nobody', async () => {
		const expired = newSubscriber({ plans: [], linkExpires: '-1 minute' });
		const used = newSubscriber({ plans: [] });
		assert.equal((await unsubscribe(used.token)).status, 200);
		for (const token of ['nobody', '', used.token, expired.token]) assert.equal((await unsubscribe(token)).status, 400, token);
		assert.equal(user(expired).email, expired.email);
	});
});

describe('Links that last', () => {
	// The United States asks for 30 days after an email is sent, and Canada for 60.
	test('every email gives its link more than 60 more days, and links already sent keep working', async () => {
		const problem = newProblem();
		const plan = newPlan(problem);
		const [forProblem, forSolution] = [false, true].map((premium) => newSubscriber({ plans: [plan], premium, linkExpires: '1 day' }));
		sentYesterday(forSolution, problem);
		await runDailyJob();
		for (const reader of [forProblem, forSolution]) {
			assert.ok(daysLeft(reader) > 60);
			assert.equal(unsubscribeToken(await lastEmailTo(reader)), reader.token);
		}
	});

	test('an email to someone whose link had expired carries a new one that works', async () => {
		const reader = newSubscriber({ plans: [newPlan(newProblem())], linkExpires: '-1 day' });
		await runDailyJob();
		const token = unsubscribeToken(await lastEmailTo(reader));
		assert.notEqual(token, reader.token);
		assert.equal((await unsubscribe(token)).status, 200);
	});

	test('the token job replaces every expired link, however many, and no others', async () => {
		const many = Array.from({ length: 205 }, () => newSubscriber({ plans: [], linkExpires: '-1 day' }));
		const current = newSubscriber({ plans: [], linkExpires: '5 days' });
		await runJob('generate_unsubscribe_token');
		const ids = `{${many.map(({ id }) => id)}}`;
		const renewed = sql(`select count(distinct unsubscribe_token) from users where id = any(:'ids')
			and unsubscribe_token <> 'token-' || email and unsubscribe_token_expires_at > localtimestamp + interval '60 days'`, { ids });
		assert.equal(renewed, '205');
		assert.equal(user(current).unsubscribe_token, current.token);
	});
});

test('the clean-up job deletes records erased more than 30 days ago and no others', async () => {
	const [old, recent, active] = [newSubscriber({ plans: [newPlan(newProblem())] }), newSubscriber({ plans: [] }), newSubscriber({ plans: [] })];
	await runDailyJob();
	for (const [reader, age] of [[old, '31 days'], [recent, '29 days']]) {
		assert.equal((await unsubscribe(user(reader).unsubscribe_token)).status, 200);
		sql(`update users set anonymized_at = localtimestamp - :'age'::interval where id = :id`, { id: reader.id, age });
	}
	await runJob('anonymize_user_data_cleanup');
	assert.equal(user(old), null);
	assert.deepEqual(sentRecords(old), []);
	assert.ok(user(recent));
	assert.equal(user(active).email, active.email);
});
