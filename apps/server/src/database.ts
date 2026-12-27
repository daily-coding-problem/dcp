import pg from 'pg';
import { log, reason } from './log.js';

export type Database = pg.Pool;

export function openDatabase(connection: pg.PoolConfig): Database {
	// The tables' times have no zone of their own, so every connection must agree on one.
	const database = new pg.Pool({ ...connection, options: '-c TimeZone=UTC' });
	database.on('error', (error) => log(`An idle database connection was lost: ${reason(error)}`));
	return database;
}

export async function transaction<T>(database: Database, work: (client: pg.PoolClient) => Promise<T>): Promise<T> {
	const client = await database.connect();
	// The pool listens only to idle connections, and an error nobody listens to ends the whole server.
	const lost = (error: Error) => log(`A database connection was lost: ${reason(error)}`);
	client.on('error', lost);
	try {
		await client.query('begin');
		const result = await work(client);
		await client.query('commit');
		client.off('error', lost);
		client.release();
		return result;
	} catch (error) {
		// Closing the connection also undoes what was not committed.
		client.release(true);
		throw error;
	}
}

// Any number does, as long as every copy of the server uses the same one.
const MAILING = 75_150;

/** Waits until no other mailing runs, in this server or another copy of it, then runs one. */
export async function oneMailingAtATime(database: Database, mailing: () => Promise<void>): Promise<void> {
	// Not one of the pool's connections: enough waiting mailings would hold them all, and the running one needs some.
	const client = new pg.Client(database.options);
	client.on('error', (error) => log(`The mailing's lock was lost: ${reason(error)}`));
	await client.connect();
	try {
		await client.query('select pg_advisory_lock($1)', [MAILING]);
		await mailing();
	} finally {
		// Closing the connection gives up the lock.
		await client.end();
	}
}
