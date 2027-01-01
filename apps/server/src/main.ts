import { serve } from '@hono/node-server';
import { setTimeout as wait } from 'node:timers/promises';
import { createAsk } from './ai.js';
import { createApp } from './app.js';
import { ConfirmationEmails } from './confirmation-emails.js';
import { DailyEmail } from './daily-email.js';
import { openDatabase } from './database.js';
import { Jobs } from './jobs.js';
import { log } from './log.js';
import { createMailer } from './mailer.js';
import { Problems } from './problems.js';
import { readSettings } from './settings.js';
import { SignUpQueue } from './sign-up-queue.js';
import { Subscribers } from './subscribers.js';

const settings = readSettings(process.env);
const database = openDatabase(settings.database);
const problems = new Problems(database);
const subscribers = new Subscribers(database);
const send = createMailer(settings.mail);
const confirmations = new ConfirmationEmails(subscribers, send, settings.publicUrl);
const signUps = new SignUpQueue(async (email, timezone) => {
	const unconfirmed = await subscribers.signUp(email, timezone);
	if (unconfirmed) confirmations.send(unconfirmed);
});
const dailyEmail = new DailyEmail({
	database,
	problems,
	subscribers,
	ask: createAsk(settings.ai),
	send,
	publicUrl: settings.publicUrl,
});
const jobs = new Jobs(database, dailyEmail, subscribers);
const scheduled = await jobs.schedule();
const app = createApp({ ...settings, problems, subscribers, signUps, dailyEmail, jobs });
const server = serve({ fetch: app.fetch, port: settings.port, hostname: settings.host }, ({ port }) => log(`Listening on port ${port}.`));

// Docker stops a container 10 seconds after asking it to. That is enough to record the emails already asked for, which
// would otherwise be sent again. The subscribers not reached yet get theirs from the next mailing.
for (const signal of ['SIGTERM', 'SIGINT'] as const) {
	process.once(signal, async () => {
		log('Stopping.');
		scheduled.forEach((job) => job.stop());
		server.close();
		await Promise.race([Promise.all([signUps.drained().then(() => confirmations.drained()), dailyEmail.stop()]), wait(8000)]);
		process.exit(0);
	});
}
