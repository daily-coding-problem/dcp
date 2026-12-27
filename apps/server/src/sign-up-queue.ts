import { log, reason } from './log.js';

// Sign-ups can arrive faster than they are stored.
const CAPACITY = 1000;

/**
 * Stores sign-ups one after another, after the visitor has been answered. Storing a new address takes longer than
 * skipping a known one, so a visitor who waited for it could tell the two apart by the clock.
 */
export class SignUpQueue {
	private waiting = 0;
	private last: Promise<void> = Promise.resolve();

	constructor(private readonly store: (email: string, timezone: string | null) => Promise<void>) {}

	add(email: string, timezone: string | null): void {
		if (this.waiting >= CAPACITY) {
			log('A sign-up was dropped: too many are waiting.');
			return;
		}
		this.waiting += 1;
		this.last = this.last.then(async () => {
			try {
				await this.store(email, timezone);
			} catch (error) {
				log(`A sign-up could not be stored: ${reason(error)}`);
			} finally {
				this.waiting -= 1;
			}
		});
	}

	/** Resolves when everything added so far has been stored. */
	drained(): Promise<void> {
		return this.last;
	}
}
