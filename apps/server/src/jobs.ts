import { Cron } from 'croner';
import type { DailyEmail } from './daily-email.js';
import type { Database } from './database.js';
import { log, reason } from './log.js';
import type { Subscribers } from './subscribers.js';

interface Job {
	/** Its name in the cron_jobs table. */
	name: string;
	run: (scheduled: boolean) => Promise<unknown>;
}

export type JobRunner = Pick<Jobs, 'runByHand'>;

export class Jobs {
	private readonly jobs: Record<string, Job>;

	constructor(
		private readonly database: Database,
		dailyEmail: DailyEmail,
		subscribers: Subscribers,
	) {
		this.jobs = {
			send_daily_coding_problems: {
				name: 'Send Daily Coding Problems',
				run: (scheduled) =>
					scheduled ? dailyEmail.run(() => this.isEnabled('Send Daily Coding Problems')) : dailyEmail.run(),
			},
			generate_unsubscribe_token: {
				name: 'Handle Expired Tokens',
				run: async () => log(`Renewed ${await subscribers.renewExpiredTokens()} expired unsubscribe links.`),
			},
			anonymize_user_data_cleanup: {
				name: 'Anonymize User Data Clean Up',
				run: async () => {
					log(`Deleted ${await subscribers.deleteErased()} records that were erased over 30 days ago.`);
					log(`Deleted ${await subscribers.deleteUnconfirmed()} sign-ups that were never confirmed.`);
				},
			},
		};
	}

	/** Works while the job is switched off. False when there is no such job. */
	async runByHand(name: string): Promise<boolean> {
		const key = name.toLowerCase().replaceAll(' ', '_');
		if (!Object.hasOwn(this.jobs, key)) return false;
		await this.jobs[key]!.run(false);
		return true;
	}

	/** Follows the schedules in the cron_jobs table, in UTC. Whether a job is switched on is read at each run. */
	async schedule(): Promise<Cron[]> {
		const { rows } = await this.database.query<{ name: string; schedule: string }>('select name, schedule from cron_jobs');
		return Object.values(this.jobs).map((job) => {
			const schedule = rows.find(({ name }) => name === job.name)?.schedule;
			if (!schedule) throw new Error(`The cron_jobs table has no schedule for "${job.name}"`);
			return new Cron(schedule, { timezone: 'UTC', protect: true }, (cron) => this.runScheduled(job, cron));
		});
	}

	private async runScheduled(job: Job, cron: Cron) {
		try {
			if (!(await this.isEnabled(job.name))) return;
			await job.run(true);
			// Only these two columns, because someone may have switched the job off meanwhile.
			await this.database.query(
				`update cron_jobs set last_run_at = localtimestamp, next_run_at = $2::timestamptz at time zone 'UTC' where name = $1`,
				[job.name, cron.nextRun()?.toISOString() ?? null],
			);
		} catch (error) {
			log(`The job "${job.name}" failed: ${reason(error)}`);
		}
	}

	private async isEnabled(name: string): Promise<boolean> {
		const { rowCount } = await this.database.query('select from cron_jobs where name = $1 and enabled', [name]);
		return Boolean(rowCount);
	}
}
