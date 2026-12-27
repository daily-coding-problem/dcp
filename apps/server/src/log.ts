import pg from 'pg';

export const log = (message: string) => console.log(`${new Date().toISOString()} ${message}`);

/** What went wrong, without what PostgreSQL adds about the row, which can quote a subscriber's address. */
export function reason(error: unknown): string {
	if (error instanceof pg.DatabaseError) return `database error ${error.code}`;
	if (!(error instanceof Error)) return 'unknown error';
	const cause = error.cause as { code?: string } | undefined;
	return cause?.code ? `${error.message} (${cause.code})` : error.message;
}
