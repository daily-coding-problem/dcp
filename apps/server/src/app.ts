import { timingSafeEqual, createHash } from 'node:crypto';
import { Hono, type Context } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { cors } from 'hono/cors';
import { secureHeaders } from 'hono/secure-headers';
import pg from 'pg';
import type { DailyEmail } from './daily-email.js';
import type { JobRunner } from './jobs.js';
import { CONFIRMED_PAGE, CONFIRM_PAGE, LINK_EXPIRED_PAGE } from './confirm-page.js';
import { log, reason } from './log.js';
import type { Problem, Problems, StudyPlan } from './problems.js';
import type { SignUpQueue } from './sign-up-queue.js';
import type { Subscribers } from './subscribers.js';
import { UNSUBSCRIBE_PAGE } from './unsubscribe-page.js';

// Drawing a sample costs more than answering with the last one, and anyone may ask for it.
const SAMPLE_HELD_FOR = 10_000;
// A problem's text comes from outside, so a script in it must not run on this address.
const SANDBOX = { 'content-security-policy': 'sandbox allow-popups allow-popups-to-escape-sandbox' };

interface Parts {
	serviceToken: string | undefined;
	allowedOrigins: string | string[];
	problems: Problems;
	subscribers: Pick<Subscribers, 'confirm' | 'unsubscribe'>;
	signUps: Pick<SignUpQueue, 'add'>;
	dailyEmail: Pick<DailyEmail, 'preview'>;
	jobs: JobRunner;
}

export function createApp({ serviceToken, allowedOrigins, problems, subscribers, signUps, dailyEmail, jobs }: Parts) {
	const app = new Hono();
	const isOperator = (c: Context) => carriesToken(c.req.header('authorization'), serviceToken);
	// The solutions are what premium subscribers pay for.
	const shown = (c: Context, problem: Problem) => (isOperator(c) ? problem : { ...problem, solution: undefined });

	app.onError((error, c) => {
		if (error instanceof pg.DatabaseError && error.code?.startsWith('23')) return c.text('That conflicts with what is stored.', 409);
		log(`${c.req.method} ${c.req.path} failed: ${reason(error)}`);
		return c.text('Something went wrong.', 500);
	});
	app.use(secureHeaders());
	app.use(cors({ origin: allowedOrigins, allowMethods: ['GET', 'POST'] }));
	app.use(bodyLimit({ maxSize: 1024 * 1024 }));

	// What visitors may do. Everything after requireToken, and every route added there later, needs the token.
	app.get('/api/v1/problems', async (c) => c.json((await problems.all()).map((problem) => shown(c, problem))));
	app.get('/api/v1/problems/random', async (c) => {
		const problem = await problems.random();
		return problem ? c.json(shown(c, problem)) : c.text('There are no problems yet.', 404);
	});
	app.get('/api/v1/problems/:slug', async (c) => {
		const problem = await problems.bySlug(c.req.param('slug'));
		return problem ? c.json(shown(c, problem)) : c.text('Problem not found.', 404);
	});
	app.get('/api/v1/study-plans', async (c) => c.json(await problems.plans()));
	app.get('/api/v1/study-plans/:slug', async (c) => {
		const plan = await problems.planBySlug(c.req.param('slug'));
		return plan ? c.json(plan) : c.text('Study plan not found.', 404);
	});

	app.post('/api/v1/subscriptions/subscribe', async (c) => {
		const { email, timezone } = (await readJson<{ email: unknown; timezone: unknown }>(c)) ?? {};
		if (typeof email !== 'string' || !email.trim()) return c.text('Invalid subscription request.', 400);
		// Every outcome answers alike, and as fast: any difference tells a stranger whether an address is on the list.
		signUps.add(email, typeof timezone === 'string' ? timezone : null);
		return c.text('Subscription request received.', 202);
	});
	app.get('/api/v1/subscriptions/confirm', (c) => c.html(CONFIRM_PAGE));
	app.post('/api/v1/subscriptions/confirm', async (c) => {
		const token = c.req.query('token');
		return token && (await subscribers.confirm(token)) ? c.html(CONFIRMED_PAGE) : c.html(LINK_EXPIRED_PAGE, 400);
	});
	app.get('/api/v1/subscriptions/unsubscribe', (c) => c.html(UNSUBSCRIBE_PAGE));
	app.post('/api/v1/subscriptions/unsubscribe', async (c) => {
		const token = c.req.query('token');
		if (!token || !(await subscribers.unsubscribe(token))) return c.text('Invalid or expired unsubscribe token.', 400);
		return c.text('Successfully unsubscribed.');
	});

	let sample: { html: Promise<string | undefined>; ends: number } | undefined;
	app.get('/api/v1/mail/problem/random', async (c) => {
		if (!sample || sample.ends <= Date.now()) {
			const html = problems.random().then((problem) => problem && dailyEmail.preview(problem.slug, false));
			sample = { html, ends: Date.now() + SAMPLE_HELD_FOR };
		}
		const current = sample;
		try {
			const html = await current.html;
			return html ? c.html(html, 200, SANDBOX) : c.text('There are no problems yet.', 404);
		} catch (error) {
			if (sample === current) sample = undefined;
			throw error;
		}
	});

	app.use(async (c, next) => (isOperator(c) ? next() : c.text('Forbidden', 403)));

	app.post('/api/v1/problems', async (c) => {
		const problem = await readJson<Problem>(c);
		return problem ? c.json(await problems.create(problem), 201) : c.text('Invalid problem.', 400);
	});
	app.put('/api/v1/problems/:slug', async (c) => {
		const problem = await readJson<Problem>(c);
		if (!problem) return c.text('Invalid problem.', 400);
		const updated = await problems.update(c.req.param('slug'), problem);
		return updated ? c.json(updated) : c.text('Problem not found.', 404);
	});
	app.post('/api/v1/study-plans', async (c) => {
		const plan = await readJson<StudyPlan>(c);
		return plan ? c.json(await problems.createPlan(plan)) : c.text('Invalid study plan.', 400);
	});
	app.get('/api/v1/jobs/cron/run/:name', async (c) => {
		const name = c.req.param('name');
		return (await jobs.runByHand(name)) ? c.text(`Job ${name} executed successfully.`) : c.text('Invalid job name.', 400);
	});
	// The email as a subscriber would get it, to look at.
	app.post('/api/v1/mail/problem/:slug', async (c) => {
		const { premium, unsubscribeToken } = (await readJson<{ premium: boolean; unsubscribeToken: string }>(c)) ?? {};
		const html = await dailyEmail.preview(c.req.param('slug'), premium === true, unsubscribeToken);
		return html ? c.html(html, 200, SANDBOX) : c.text('Problem not found.', 404);
	});

	return app;
}

async function readJson<T>(c: Context): Promise<Partial<T> | undefined> {
	const body: unknown = await c.req.json().catch(() => undefined);
	return body && typeof body === 'object' && !Array.isArray(body) ? (body as Partial<T>) : undefined;
}

function carriesToken(header: string | undefined, token: string | undefined): boolean {
	const presented = /^Bearer (.+)$/i.exec(header ?? '')?.[1];
	if (!presented || !token) return false;
	// Equal lengths and constant time, so the time it takes says nothing about how much of a guess was right.
	const digest = (text: string) => createHash('sha256').update(text).digest();
	return timingSafeEqual(digest(presented), digest(token));
}
