import assert from 'node:assert/strict';
import { mock } from 'node:test';
import { openDatabase } from '../src/database.js';

/** The throwaway database that "pnpm test" starts. */
export function testDatabase(port = Number(process.env.PGPORT)) {
	assert.ok(process.env.PGPORT, 'run these tests with "pnpm test"');
	return openDatabase({
		host: process.env.PGHOST,
		port,
		database: process.env.PGDATABASE,
		user: process.env.PGUSER,
	});
}

/** Collects what is logged instead of printing it. */
export function captureLog() {
	const lines: string[] = [];
	mock.method(console, 'log', (line: string) => lines.push(line));
	return lines;
}
