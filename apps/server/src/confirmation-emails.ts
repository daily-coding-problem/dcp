import { renderConfirmation } from './email/render.js';
import { log, reason } from './log.js';
import type { SendEmail } from './mailer.js';
import { CONFIRMATION_HOURS, type Subscribers, type Unconfirmed } from './subscribers.js';

/** Sends confirmation emails without making the next sign-up wait for Resend. */
export class ConfirmationEmails {
	private readonly sending = new Set<Promise<void>>();

	constructor(
		private readonly subscribers: Pick<Subscribers, 'forgetUnconfirmed'>,
		private readonly sendEmail: SendEmail,
		private readonly publicUrl: string,
	) {}

	send(unconfirmed: Unconfirmed): void {
		const sent = this.deliver(unconfirmed).finally(() => this.sending.delete(sent));
		this.sending.add(sent);
	}

	/** Resolves when every email asked for so far is sent or given up. */
	async drained(): Promise<void> {
		await Promise.all(this.sending);
	}

	private async deliver({ email, token }: Unconfirmed) {
		try {
			const url = `${this.publicUrl}/api/v1/subscriptions/confirm?token=${encodeURIComponent(token)}`;
			await this.sendEmail({
				to: email,
				subject: 'Confirm your email address for Daily Coding Problem',
				html: await renderConfirmation(url, CONFIRMATION_HOURS),
			});
		} catch (error) {
			log(`A confirmation email could not be sent: ${reason(error)}`);
			await this.subscribers
				.forgetUnconfirmed(token)
				.catch((failure) => log(`Its sign-up could not be forgotten: ${reason(failure)}`));
		}
	}
}
