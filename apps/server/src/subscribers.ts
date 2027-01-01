import { transaction, type Database } from './database.js';

const DEFAULT_PLAN = { slug: 'leetcode-75', name: 'LeetCode 75' };

// 244 random bits from PostgreSQL's secure source, new for every row.
const NEW_TOKEN = `replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '')`;

// The link in an email must keep working for 30 days after it is sent in the United States (CAN-SPAM) and for 60 days
// in Canada (CASL).
const TOKEN_EXPIRY = `localtimestamp + interval '90 days'`;

// Until the owner of an address confirms it, its record is not subscribed and its token is the confirmation link's, marked
// by this start. The mark tells it apart from every other record that is not subscribed, which no job here may delete.
const UNCONFIRMED_MARK = 'confirm-';
const UNCONFIRMED = `not is_subscribed and not is_anonymized and starts_with(unsubscribe_token, '${UNCONFIRMED_MARK}')`;
const CONFIRMATION_TOKEN = `'${UNCONFIRMED_MARK}' || ${NEW_TOKEN}`;
// Also how long an address gets no second confirmation email, however often it is signed up.
export const CONFIRMATION_HOURS = 24;
const CONFIRMATION_EXPIRY = `localtimestamp + interval '${CONFIRMATION_HOURS} hours'`;

/** A confirmation email that is due. */
export interface Unconfirmed {
	email: string;
	token: string;
}

export class Subscribers {
	constructor(private readonly database: Database) {}

	/**
	 * Stores a new address, not yet subscribed, and returns the confirmation to email to it. Nothing for an address that is
	 * subscribed, or whose last confirmation link still works, in whatever capitals.
	 */
	async signUp(address: string, timezone: string | null): Promise<Unconfirmed | undefined> {
		const email = address.trim().toLowerCase();
		const renewed = await this.database.query<Unconfirmed>(
			`update users set timezone = $2, unsubscribe_token = ${CONFIRMATION_TOKEN},
				unsubscribe_token_expires_at = ${CONFIRMATION_EXPIRY}, updated_at = localtimestamp
			where lower(email) = $1::text and ${UNCONFIRMED} and unsubscribe_token_expires_at <= localtimestamp
			returning email, unsubscribe_token as token`,
			[email, timezone],
		);
		if (renewed.rows[0]) return renewed.rows[0];

		// Skips a known address instead of failing on it: PostgreSQL writes the address of a refused row to its own log,
		// where it outlives an unsubscribe.
		const { rows } = await this.database.query<Unconfirmed>(
			`insert into users (email, timezone, is_subscribed, unsubscribe_token, unsubscribe_token_expires_at)
			select $1::text, $2, false, ${CONFIRMATION_TOKEN}, ${CONFIRMATION_EXPIRY}
			where not exists (select from users where lower(email) = $1::text)
			on conflict (email) do nothing returning email, unsubscribe_token as token`,
			[email, timezone],
		);
		return rows[0];
	}

	/** Subscribes the address a confirmation link was sent to, on the default plan. False when the link does not work. */
	async confirm(token: string): Promise<boolean> {
		return transaction(this.database, async (client) => {
			const { rows } = await client.query<{ id: number }>(
				`update users set is_subscribed = true, unsubscribe_token = ${NEW_TOKEN},
					unsubscribe_token_expires_at = ${TOKEN_EXPIRY}, updated_at = localtimestamp
				where unsubscribe_token = $1 and ${UNCONFIRMED} and unsubscribe_token_expires_at > localtimestamp
				returning id`,
				[token],
			);
			const user = rows[0];
			if (!user) return false;

			// The importer fills this plan in when it first imports it.
			await client.query('insert into leetcode.study_plans (slug, name) values ($1, $2) on conflict (slug) do nothing', [
				DEFAULT_PLAN.slug,
				DEFAULT_PLAN.name,
			]);
			for (const table of ['user_study_plans', 'user_subscriptions']) {
				await client.query(
					`insert into ${table} (user_id, study_plan_id) select $1, id from leetcode.study_plans where slug = $2`,
					[user.id, DEFAULT_PLAN.slug],
				);
			}
			return true;
		});
	}

	/** Forgets a sign-up whose confirmation email could not be sent, so that signing up again sends one. */
	async forgetUnconfirmed(token: string): Promise<void> {
		await this.database.query(`delete from users where unsubscribe_token = $1 and ${UNCONFIRMED}`, [token]);
	}

	/**
	 * Erases who someone is, for the GDPR, and stops their emails. The record itself stays for 30 days, so that reports
	 * can still count it. False when the token matches nobody or has expired.
	 */
	async unsubscribe(token: string): Promise<boolean> {
		const { rowCount } = await this.database.query(
			`with erased as (
				update users set email = 'anonymized-' || gen_random_uuid() || '@example.com', timezone = 'UTC', is_premium = false,
					is_subscribed = false, unsubscribed_at = localtimestamp, is_anonymized = true, anonymized_at = localtimestamp,
					unsubscribe_token = null, unsubscribe_token_expires_at = null
				where unsubscribe_token = $1 and unsubscribe_token_expires_at > localtimestamp
				returning id
			),
			plans as (delete from user_study_plans where user_id in (select id from erased)),
			subscriptions as (delete from user_subscriptions where user_id in (select id from erased))
			select id from erased`,
			[token],
		);
		return rowCount === 1;
	}

	/**
	 * Where to send someone's next email, and the token for its unsubscribe link, which works for another 90 days from
	 * now. Links already sent keep working. Nothing for someone who has unsubscribed.
	 */
	async recipient(id: number): Promise<{ email: string; token: string } | undefined> {
		const { rows } = await this.database.query<{ email: string; token: string }>(
			`update users set unsubscribe_token_expires_at = ${TOKEN_EXPIRY},
				unsubscribe_token = case when unsubscribe_token_expires_at > localtimestamp and unsubscribe_token is not null
					then unsubscribe_token else ${NEW_TOKEN} end
			where id = $1 and is_subscribed and not is_anonymized
			returning email, unsubscribe_token as token`,
			[id],
		);
		return rows[0];
	}

	async renewExpiredTokens(): Promise<number> {
		const { rowCount } = await this.database.query(
			`update users set unsubscribe_token = ${NEW_TOKEN}, unsubscribe_token_expires_at = ${TOKEN_EXPIRY}
			where unsubscribe_token_expires_at < localtimestamp and not is_anonymized
				and not starts_with(coalesce(unsubscribe_token, ''), '${UNCONFIRMED_MARK}')`,
		);
		return rowCount ?? 0;
	}

	async deleteUnconfirmed(): Promise<number> {
		const { rowCount } = await this.database.query(
			`delete from users where ${UNCONFIRMED} and unsubscribe_token_expires_at <= localtimestamp`,
		);
		return rowCount ?? 0;
	}

	/** The tables that point at a user delete their rows with it. */
	async deleteErased(): Promise<number> {
		const { rowCount } = await this.database.query(
			`delete from users where is_anonymized and anonymized_at < localtimestamp - interval '30 days'`,
		);
		return rowCount ?? 0;
	}
}
