// What the tests share. They use only what outlives a rewrite of the server: the public API, the database,
// the inbox and the stand-ins.
import { execFileSync } from 'node:child_process';
import { after, afterEach, before } from 'node:test';
import { setTimeout as wait } from 'node:timers/promises';

const { API, INBOX, STANDINS, TOKEN } = process.env;
const run = `t${Date.now()}`;
let count = 0;
// Every subscriber the tests stored, so that nobody else's record is removed.
const created = new Set();

export const authorized = { authorization: `Bearer ${TOKEN}` };
export const newAddress = () => `reader-${++count}@${run}.test`;
export const remember = (id) => created.add(id) && id;

export const api = (path, { method = 'GET', headers, body } = {}) =>
	fetch(`${API}/api/v1${path}`, {
		method,
		headers: { ...(body && { 'content-type': 'application/json' }), ...headers },
		body: typeof body === 'string' ? body : body && JSON.stringify(body),
		signal: AbortSignal.timeout(90_000),
	});

/** Runs a query. Values are passed as psql variables, never as part of its text. */
export function sql(query, values = {}) {
	const variables = Object.entries(values).flatMap(([name, value]) => ['-v', `${name}=${value}`]);
	return execFileSync('psql', ['-qAt', '-v', 'ON_ERROR_STOP=1', ...variables], { input: query, encoding: 'utf8' }).trim();
}

export async function until(what, check, seconds = 10, pause = 250) {
	const deadline = Date.now() + seconds * 1000;
	for (;;) {
		const result = await Promise.resolve().then(check).catch(() => false);
		if (result) return result;
		if (Date.now() > deadline) throw new Error(`gave up after ${seconds} seconds waiting for ${what}`);
		await wait(pause);
	}
}

export async function runJob(name) {
	const response = await api(`/jobs/cron/run/${name}`, { headers: authorized });
	if (response.status !== 200) throw new Error(`${name} answered ${response.status}: ${await response.text()}`);
}
export const runDailyJob = () => runJob('send_daily_coding_problems');

export function newProblem({ solution = '' } = {}) {
	const slug = `${run}-${++count}`;
	const title = `Problem ${slug}`;
	const id = sql(
		`insert into leetcode.problems (question_id, title, slug, content, solution, difficulty, topics, companies, hints, link)
		values (:number, :'title', :'slug', '<p>Add two numbers.</p>', :'solution', 'Easy', '{Array}', '{}', '{}', 'https://example.test')
		returning id`,
		{ number: 900_000_000 + (Date.now() % 1_000_000) * 100 + count, title, slug, solution },
	);
	return { id, slug, title };
}

export function newPlan(...problems) {
	const slug = `${run}-plan-${++count}`;
	const id = sql(`insert into leetcode.study_plans (slug, name) values (:'slug', :'slug') returning id`, { slug });
	addToPlan(id, ...problems);
	return id;
}

export function addToPlan(plan, ...problems) {
	for (const problem of problems) {
		sql(`insert into leetcode.study_plan_problems values (:plan, :problem, 'Test')`, { plan, problem: problem.id });
	}
}

/** Records that a subscriber was sent a problem a day ago. */
export const sentYesterday = (subscriber, problem) =>
	sql(
		`insert into user_seen_problems (user_id, problem_id, problem_sent_at, status)
		values (:user, :problem, localtimestamp - interval '1 day', 'PROBLEM_SENT')`,
		{ user: subscriber.id, problem: problem.id },
	);

/** Stores someone who has confirmed, on the given plans. */
export function newSubscriber({ plans, premium = false, linkExpires = '90 days' }) {
	const email = newAddress();
	const token = `token-${email}`;
	const id = sql(
		`insert into users (email, timezone, is_premium, is_subscribed, unsubscribe_token, unsubscribe_token_expires_at)
		values (:'email', 'Europe/Paris', :premium, true, :'token', localtimestamp + :'linkExpires'::interval) returning id`,
		{ email, premium, token, linkExpires },
	);
	remember(id);
	for (const plan of plans) sql('insert into user_study_plans (user_id, study_plan_id) values (:id, :plan)', { id, plan });
	return { id, email, token };
}

/** Moves everything a subscriber was sent into the past, as if that much time went by. */
export const timePasses = (subscriber, time = '1 day') =>
	sql(
		`update user_seen_problems set problem_sent_at = problem_sent_at - :'time'::interval,
		solution_sent_at = solution_sent_at - :'time'::interval where user_id = :id`,
		{ id: subscriber.id, time },
	);

export const sentRecords = (subscriber) =>
	sql(
		`select p.title || ' ' || s.status from user_seen_problems s join leetcode.problems p on p.id = s.problem_id
		where s.user_id = :id order by s.id`,
		{ id: subscriber.id },
	).split('\n').filter(Boolean);

/** The subjects of every email to an address, oldest first. */
export async function subjectsTo({ email }) {
	return (await messagesTo(email)).map((message) => message.Subject);
}

async function messagesTo(email) {
	const response = await fetch(`${INBOX}/api/v1/search?limit=200&query=${encodeURIComponent(`to:"${email}"`)}`);
	if (!response.ok) throw new Error(`the inbox answered ${response.status}`);
	return (await response.json()).messages.reverse();
}

export async function lastEmailTo({ email }) {
	const message = (await messagesTo(email)).at(-1);
	if (!message) throw new Error(`no email to ${email}`);
	return (await (await fetch(`${INBOX}/api/v1/message/${message.ID}`)).json()).HTML;
}

const confirmLink = (html) => new URL(/href="([^"]*subscriptions\/confirm[^"]*)"/.exec(html)[1].replaceAll('&amp;', '&'));

/** Waits for the confirmation email, and answers with its link's path under the API. */
export async function confirmationPath(email) {
	const html = await until(`a confirmation email to ${email}`, () => lastEmailTo({ email }));
	const { pathname, search } = confirmLink(html);
	return pathname + search;
}

/** Presses the button behind the confirmation email's link. */
export const confirm = async (email) => fetch(API + (await confirmationPath(email)), { method: 'POST' });

const unsubscribeLink = (html) => new URL(/href="([^"]*unsubscribe[^"]*)"/.exec(html)[1].replaceAll('&amp;', '&'));
export const unsubscribeToken = (html) => unsubscribeLink(html).searchParams.get('token');

/** Presses the button behind an email's link. The link is for a browser outside Docker, so its path is asked of the API. */
export function followUnsubscribeLink(html) {
	const { pathname, search } = unsubscribeLink(html);
	return fetch(API + pathname + search, { method: 'POST' });
}

export const problemEmail = (problem) => `Daily Coding Problem - ${problem.title}`;
export const solutionEmail = (problem) => `Daily Coding Problem Solution - ${problem.title}`;

export const RESEND = 'api.resend.com';
export const OPENAI = 'api.openai.com';
export const failure = { status: 500, body: { statusCode: 500, name: 'internal_server_error', message: 'Planned failure' } };

/** Plans what a stand-in answers to requests that hold a text. "lost" does the work but never answers. */
export async function planAnswers(host, contains, answers) {
	const response = await fetch(`${STANDINS}/plans`, { method: 'POST', body: JSON.stringify({ host, contains, answers }) });
	if (!response.ok) throw new Error(`the stand-in answered ${response.status}`);
}
export const clearPlannedAnswers = () => fetch(`${STANDINS}/plans`, { method: 'DELETE' });

export async function requestsTo(host, contains) {
	const requests = await (await fetch(`${STANDINS}/requests`)).json();
	return requests.filter((request) => request.host === host && request.body.includes(contains));
}

/** Waits for the system, then removes what each test stored. Call once in every test file. */
export function useSystem() {
	const removeSubscribers = () => {
		sql(`delete from users where id = any(:'ids') or lower(email) like :'mine'`, { ids: `{${[...created]}}`, mine: `%@${run}.test` });
		created.clear();
	};
	before(async () => {
		await until('the API', async () => (await api('/problems')).ok, 120);
		// The daily job reports success even when what it sends through is still starting, so ask for an email that needs all.
		const problem = newProblem();
		const probe = newSubscriber({ plans: [newPlan(problem)], premium: true });
		sentYesterday(probe, problem);
		await until('the first solution email', async () => (await runDailyJob(), (await subjectsTo(probe)).length), 120, 1000);
		removeSubscribers();
	});
	afterEach(async () => {
		await clearPlannedAnswers();
		removeSubscribers();
	});
	after(() => {
		sql(
			`delete from leetcode.study_plan_problems where study_plan_id in (select id from leetcode.study_plans where slug like :'mine');
			delete from leetcode.study_plans where slug like :'mine';
			delete from leetcode.problems where slug like :'mine';`,
			{ mine: `${run}-%` },
		);
	});
}
