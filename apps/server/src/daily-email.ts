import { setTimeout as setTimer } from 'node:timers';
import type { Ask } from './ai.js';
import { oneMailingAtATime, type Database } from './database.js';
import { renderEmail } from './email/render.js';
import { log, reason } from './log.js';
import type { SendEmail } from './mailer.js';
import { HAS_TEXT, type Problems } from './problems.js';
import { Solutions } from './solutions.js';
import type { Subscribers } from './subscribers.js';

const HOUR = 60 * 60 * 1000;

// Hours after a mailing began. Resend delivers a repeat of an email it accepted as a second copy once 24 hours have
// passed, so the last round leaves time for a slow one. The rounds end there because an email that is refused for a
// lasting reason, such as an unverified sender, fails in the same way as one whose answer was lost.
const ASK_AGAIN_AFTER_HOURS = [1, 3, 7, 15];
const REPEATS_ARE_SAFE_FOR = 23 * HOUR;

// One subscriber whose email is tried again and again must not hold up the others.
const AT_ONCE = 5;

type Kind = 'PROBLEM_SENT' | 'SOLUTION_SENT';

interface Choice {
	userId: number;
	problemId: number;
	kind: Kind;
	firstAskedAt: number;
}

interface Parts {
	database: Database;
	problems: Problems;
	subscribers: Subscribers;
	ask: Ask;
	send: SendEmail;
	publicUrl: string;
	/** Runs something later. Tests replace it. */
	later?: (work: () => void, milliseconds: number) => void;
}

const isSafeToRepeat = ({ firstAskedAt }: Choice) => Date.now() - firstAskedAt < REPEATS_ARE_SAFE_FOR;

// The clock that starts the mailing also decides what "today" is. A database whose clock is a little behind would count
// yesterday's email as today's at midnight.
const now = () => new Date().toISOString();

export class DailyEmail {
	private readonly later: NonNullable<Parts['later']>;
	private readonly running = new Set<Promise<void>>();
	private stopping = false;
	/** The last email asked for and not confirmed, by subscriber. */
	private readonly open = new Map<number, Choice>();

	constructor(private readonly parts: Parts) {
		// A waiting round must not keep a server running that was asked to stop.
		this.later = parts.later ?? ((work, milliseconds) => void setTimer(work, milliseconds).unref());
	}

	/** Sends everyone who is due one their next email. Emails that fail are asked for again some hours later. */
	async run(mayAskAgain: () => Promise<boolean> = async () => true): Promise<void> {
		const startedAt = Date.now();
		const unconfirmed = new Map<number, Choice>();
		await oneMailingAtATime(this.parts.database, async () => {
			await this.finishPlans();
			const { rows } = await this.parts.database.query<{ id: number }>(
				'select id from users where is_subscribed and not is_anonymized order by id',
			);
			log(`The daily mailing starts for ${rows.length} subscribers.`);
			await this.each(rows, unconfirmed, ({ id }) => this.choose(id));
			log('The daily mailing is done.');
		});
		this.askAgainLater(startedAt, unconfirmed, mayAskAgain, 0);
	}

	/** Asks for no more emails, and resolves when those already asked for are answered and recorded. */
	async stop(): Promise<void> {
		this.stopping = true;
		await Promise.allSettled(this.running);
	}

	/** The email as a subscriber would get it. */
	async preview(slug: string, withSolution: boolean, token?: string): Promise<string | undefined> {
		const problem = await this.parts.problems.bySlug(slug);
		if (!problem) return undefined;
		const solution = withSolution ? await new Solutions(this.parts.problems, this.parts.ask).of(problem) : undefined;
		return renderEmail(problem, solution, token && this.unsubscribeUrl(token));
	}

	private async each<T>(items: T[], unconfirmed: Map<number, Choice>, choose: (item: T) => Promise<Choice | undefined>) {
		const solutions = new Solutions(this.parts.problems, this.parts.ask);
		const waiting = items.values();
		const work = async () => {
			for (const item of waiting) {
				if (this.stopping) return;
				let choice: Choice | undefined;
				try {
					choice = await choose(item);
					if (!choice) continue;
					// Before the request, so that one which never returns counts as unconfirmed too.
					unconfirmed.set(choice.userId, choice);
					this.open.set(choice.userId, choice);
					await this.deliver(choice, solutions);
					unconfirmed.delete(choice.userId);
					this.open.delete(choice.userId);
				} catch (error) {
					log(`The email of subscriber ${choice?.userId ?? 'unknown'} is not confirmed: ${reason(error)}`);
				}
			}
		};
		const all = Promise.all(Array.from({ length: AT_ONCE }, work)).then(() => undefined);
		this.running.add(all);
		await all.finally(() => this.running.delete(all));
	}

	private async deliver({ userId, problemId, kind }: Choice, solutions: Solutions) {
		const problem = await this.parts.problems.byId(problemId);
		if (!problem) return;
		const solution = kind === 'SOLUTION_SENT' ? await solutions.of(problem) : undefined;

		// Asked last, because writing a solution takes long enough for someone to unsubscribe.
		const recipient = await this.parts.subscribers.recipient(userId);
		if (!recipient) return;
		const unsubscribeUrl = this.unsubscribeUrl(recipient.token);
		await this.parts.send({
			to: recipient.email,
			subject: `Daily Coding Problem${solution ? ' Solution' : ''} - ${problem.title}`,
			html: await renderEmail(problem, solution, unsubscribeUrl),
			unsubscribeUrl,
		});
		await this.record(userId, problemId, kind);
	}

	private unsubscribeUrl(token: string) {
		return `${this.parts.publicUrl}/api/v1/subscriptions/unsubscribe?token=${encodeURIComponent(token)}`;
	}

	/**
	 * The email someone is due, if any: at most one a day. A premium subscriber gets the solution at the next day's mailing
	 * and then the next problem. 20 hours count as the next day, because two mailings are never exactly 24 hours apart.
	 * A solution that could not be written for 3 days waits until the plan's problems are sent, so it blocks nobody.
	 */
	private async choose(userId: number): Promise<Choice | undefined> {
		// An earlier mailing's email may have arrived although its answer was lost. Another one now would be a second today.
		const open = this.open.get(userId);
		if (open && isSafeToRepeat(open) && !(await this.isRecorded(open))) return open;

		const { rows } = await this.parts.database.query<{ problemId: number; kind: Kind }>(
			`select problem.problem_id as "problemId", case when seen.id is null then 'PROBLEM_SENT' else 'SOLUTION_SENT' end as kind
			from users u
			join user_study_plans plan on plan.user_id = u.id and plan.finished_at is null
			join leetcode.study_plan_problems problem on problem.study_plan_id = plan.study_plan_id
			join leetcode.problems on problems.id = problem.problem_id and ${HAS_TEXT}
			left join user_seen_problems seen on seen.user_id = u.id and seen.problem_id = problem.problem_id
			where u.id = $1
				and (seen.id is null
					or u.is_premium and seen.status = 'PROBLEM_SENT' and seen.problem_sent_at <= $2::timestamp - interval '20 hours')
				and not exists (
					select from user_seen_problems today
					where today.user_id = u.id and greatest(today.problem_sent_at, today.solution_sent_at) >= date_trunc('day', $2::timestamp))
			order by case when seen.problem_sent_at > $2::timestamp - interval '3 days' then 1 when seen.id is null then 2 else 3 end,
				plan.started_at, plan.study_plan_id, problem.problem_id
			limit 1`,
			[userId, now()],
		);
		return rows[0] && { userId, ...rows[0], firstAskedAt: Date.now() };
	}

	/** Marks the plans that have nothing left to send. A plan without problems is waiting for them, not finished. */
	private async finishPlans() {
		await this.parts.database.query(
			`update user_study_plans plan set finished_at = localtimestamp
			from users u
			where u.id = plan.user_id and plan.finished_at is null
				and exists (select from leetcode.study_plan_problems where study_plan_id = plan.study_plan_id)
				and not exists (
					select from leetcode.study_plan_problems problem
					left join user_seen_problems seen on seen.user_id = u.id and seen.problem_id = problem.problem_id
					where problem.study_plan_id = plan.study_plan_id
						and (seen.id is null or u.is_premium and seen.status = 'PROBLEM_SENT'))`,
		);
	}

	private async record(userId: number, problemId: number, kind: Kind) {
		await this.parts.database.query(
			kind === 'PROBLEM_SENT'
				? `insert into user_seen_problems (user_id, problem_id, problem_sent_at, status) values ($1, $2, $3, 'PROBLEM_SENT')`
				: `update user_seen_problems set solution_sent_at = $3, status = 'SOLUTION_SENT' where user_id = $1 and problem_id = $2`,
			[userId, problemId, now()],
		);
	}

	private askAgainLater(startedAt: number, unconfirmed: Map<number, Choice>, mayAskAgain: () => Promise<boolean>, round: number) {
		if (!unconfirmed.size) return;
		const hours = ASK_AGAIN_AFTER_HOURS[round];
		if (hours === undefined) {
			log(`${unconfirmed.size} daily emails are still not confirmed. The next mailing asks for them again.`);
			return;
		}
		log(`${unconfirmed.size} daily emails are not confirmed. Asking for them again ${hours} hours after the mailing began.`);
		this.later(async () => {
			try {
				if (await mayAskAgain()) await this.askAgain(unconfirmed);
			} catch (error) {
				log(`Asking again for daily emails failed: ${reason(error)}`);
			}
			this.askAgainLater(startedAt, unconfirmed, mayAskAgain, round + 1);
		}, Math.max(0, startedAt + hours * HOUR - Date.now()));
	}

	/**
	 * Asks for the emails chosen the first time. Choosing anew could pick another one, and the first, which may have
	 * arrived, would wait for the next mailing, when Resend may deliver it a second time.
	 */
	private async askAgain(unconfirmed: Map<number, Choice>) {
		await oneMailingAtATime(this.parts.database, () =>
			this.each([...unconfirmed.values()], unconfirmed, async (choice) => {
				if (await this.isRecorded(choice)) {
					unconfirmed.delete(choice.userId);
					return undefined;
				}
				// Checked for each email, because a round can start late and take hours.
				return isSafeToRepeat(choice) ? choice : undefined;
			}),
		);
	}

	/** Another mailing, started by hand, may have had it confirmed since. */
	private async isRecorded({ userId, problemId, kind }: Choice) {
		const { rowCount } = await this.parts.database.query(
			`select from user_seen_problems where user_id = $1 and problem_id = $2 and status in ($3, 'SOLUTION_SENT')`,
			[userId, problemId, kind],
		);
		return Boolean(rowCount);
	}
}
