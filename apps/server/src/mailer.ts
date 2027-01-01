import { createHash } from 'node:crypto';
import { setTimeout as wait } from 'node:timers/promises';
import type { Settings } from './settings.js';

const TRIES = 3;
const BETWEEN_TRIES = 1000;
// Resend's default limit is 10 requests a second. Half of that leaves room for whatever else uses the account.
const BETWEEN_REQUESTS = 200;

export interface Email {
	to: string;
	subject: string;
	html: string;
	/** Missing from an email to someone who is not subscribed. */
	unsubscribeUrl?: string;
}

export type SendEmail = (email: Email) => Promise<void>;

/** Returns a function that sends one email, and fails unless Resend confirms it. */
export function createMailer(settings: Settings['mail'], request: typeof fetch = fetch): SendEmail {
	let nextRequestAt = 0;

	async function waitForTurn() {
		const at = Math.max(Date.now(), nextRequestAt);
		nextRequestAt = at + BETWEEN_REQUESTS;
		await wait(at - Date.now());
	}

	async function post(body: string, key: string) {
		await waitForTurn();
		const response = await request('https://api.resend.com/emails', {
			method: 'POST',
			headers: { authorization: `Bearer ${settings.resendKey}`, 'content-type': 'application/json', 'idempotency-key': key },
			body,
			signal: AbortSignal.timeout(30_000),
		});
		// Its text stays out of the error, which is logged: Resend quotes the address in some refusals.
		await response.body?.cancel();
		if (!response.ok) throw new Error(`Resend answered ${response.status}`);
	}

	return async ({ to, subject, html, unsubscribeUrl }) => {
		const email = { from: settings.from, to: settings.insteadOfSubscribers ?? to, subject, html };
		const body = JSON.stringify({ ...email, headers: unsubscribeHeaders(unsubscribeUrl) });
		// Resend delivers one email per key for 24 hours and answers a repeat like the first. The key comes from the email
		// itself, so it is also the same when a later run asks for the same email again.
		const key = createHash('sha256').update(body).digest('hex');

		for (let attempt = 1; ; attempt += 1) {
			try {
				return await post(body, key);
			} catch (error) {
				if (attempt === TRIES) throw error;
				await wait(BETWEEN_TRIES);
			}
		}
	};
}

/** Lets a mail app show its own unsubscribe button (RFC 8058). Mail apps accept only https here. */
function unsubscribeHeaders(url = ''): Record<string, string> {
	if (!url.startsWith('https://')) return {};
	return { 'List-Unsubscribe': `<${url}>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' };
}
