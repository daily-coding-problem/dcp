// Intent: the home page's sample problem frame shows a problem from the server instead of a not-found page.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import http from 'node:http';
import { after, before, beforeEach, mock, test } from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import * as site from '../test-support/site.mjs';

const ROUTE = '/api/sample-problem';
const sampleProblem = site.load(`pages${ROUTE}.ts`);
const SampleSection = site.load('sections/sample/SampleSection.tsx');

const visit = () => site.call(sampleProblem, { method: 'GET' });

// What the server really answered for a made-up wording of Two Sum
const EMAIL = readFileSync(new URL('../test-support/readings/sample-email-two-sum.html', import.meta.url), 'utf8');

let answer;
let asked;
const server = http.createServer((req, res) => {
	asked.push(`${req.method} ${req.url}`);
	res.writeHead(answer.status, { 'Content-Type': 'text/plain;charset=UTF-8' });
	res.end(answer.text);
});

let now = Date.now();

before(async () => {
	await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
	process.env.API_SERVICE = `http://127.0.0.1:${server.address().port}`;
	mock.method(Date, 'now', () => now);
});
after(() => server.close());
beforeEach(() => {
	// The route keeps a sample between tests, so each test starts a day later
	now += 24 * 60 * 60 * 1000;
	asked = [];
	answer = { status: 200, text: EMAIL };
});

test('the frame on the home page asks the site for the sample', () => {
	const [, address] = /<iframe[^>]* src="([^"]*)"/.exec(renderToStaticMarkup(createElement(SampleSection)));

	assert.equal(address, ROUTE);
});

test('a visitor gets the problem the server rendered, as a page', async () => {
	const result = await visit();

	assert.deepEqual(asked, ['GET /api/v1/mail/problem/random']);
	assert.equal(result.status, 200);
	assert.equal(result.headers['Content-Type'], 'text/html; charset=utf-8');
	assert.match(result.body, /<h1[^>]*>Two Sum<\/h1>/);
});

test('the link to LeetCode, which refuses to be framed, opens outside the frame', async () => {
	const { body } = await visit();

	const link = /<a [^>]*href="https:\/\/leetcode\.com\/problems\/two-sum"[^>]*>/.exec(body)[0];
	assert.match(link, / target="_blank"/);
});

for (const [name, fail] of [
	['answers with an error', () => answer = { status: 500, text: 'An error occurred: I/O error on GET request for "http://localhost:8080"' }],
	['cannot be reached', (t) => {
		const address = process.env.API_SERVICE;
		process.env.API_SERVICE = 'http://127.0.0.1:1';
		t.after(() => process.env.API_SERVICE = address);
	}],
	['has no address', (t) => {
		const address = process.env.API_SERVICE;
		delete process.env.API_SERVICE;
		t.after(() => process.env.API_SERVICE = address);
	}],
]) {
	test(`a server that ${name} leaves a plain message in the frame`, async (t) => {
		fail(t);

		const result = await visit();

		assert.equal(result.status, 502);
		assert.equal(result.headers['Content-Type'], 'text/html; charset=utf-8');
		assert.match(result.body, /<p>We could not load a sample problem\. Please try again later\.<\/p>/);
		assert.doesNotMatch(result.body, /error|localhost|127\.0\.0\.1/i);
	});
}

test('the sample is back for the next visitor once the server is', async () => {
	answer = { status: 500, text: '' };
	assert.equal((await visit()).status, 502);
	answer = { status: 200, text: EMAIL };

	assert.equal((await visit()).status, 200);
});

test('visitors within five minutes share one sample, however many they are', async () => {
	const crowd = await Promise.all(Array.from({ length: 120 }, visit));
	now += 299_000;
	await visit();

	assert.deepEqual(crowd.map(({ status }) => status), Array(120).fill(200));
	assert.equal(asked.length, 1);

	now += 1_000;
	await visit();
	assert.equal(asked.length, 2);
});
