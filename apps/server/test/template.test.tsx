import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { EmailTemplate } from '../src/email/EmailTemplate.js';
import { renderEmail } from '../src/email/render.js';
import type { Problem } from '../src/problems.js';

const PROBLEM = {
	title: 'Two Sum',
	link: 'https://leetcode.com/problems/two-sum',
	content: '<p>Find two numbers.</p>',
	difficulty: 'Easy',
	questionId: 1,
	topics: ['Array', 'Hash Table'],
} as Problem;

const email = ({ solution, unsubscribeUrl, ...problem }: Partial<Problem> & { unsubscribeUrl?: string } = {}) =>
	renderToStaticMarkup(<EmailTemplate problem={{ ...PROBLEM, ...problem }} solution={solution ?? undefined} unsubscribeUrl={unsubscribeUrl} />);

describe('EmailTemplate', () => {
	test('shows the title once as the only h1, with the difficulty and one clear link', () => {
		const html = email();

		assert.equal(html.match(/<h1/g)?.length, 1);
		assert.match(html, /<h1[^>]*>Two Sum<\/h1>/);
		assert.ok(html.includes('Easy, LeetCode problem 1'));
		assert.ok(html.includes('Solve on LeetCode'));
		assert.ok(html.includes('href="https://leetcode.com/problems/two-sum"'));
	});

	test('puts the solution before the problem', () => {
		const html = email({ solution: '<h2>Approach</h2>' });

		assert.match(html, /<h1[^>]*>How to solve Two Sum<\/h1>/);
		assert.ok(html.includes('Easy. Topics: Array, Hash Table'));
		assert.ok(html.indexOf('Approach') < html.lastIndexOf('Find two numbers.'));
	});

	for (const solution of [undefined, '']) test(`has no solution section when the solution is ${solution}`, () => {
		assert.ok(!email({ solution }).includes('How to solve'));
	});

	test('leaves out the details it was not given', () => {
		const html = email({ difficulty: null, questionId: null, topics: null, solution: '<p>x</p>' });

		assert.doesNotMatch(html, /null|undefined|Topics/);
	});

	test('marks the unsubscribe link', () => {
		assert.match(email({ unsubscribeUrl: 'https://x.test/?token=a%2Bb' }), /<a (?=[^>]*rel="unsubscribe")[^>]*href="https:\/\/x\.test\/\?token=a%2Bb"/);
	});

	test('never holds a stored solution unless asked to', async () => {
		const html = await renderEmail({ ...PROBLEM, solution: 'The paid answer' });

		assert.doesNotMatch(html, /The paid answer/);
		assert.equal(html.match(/<!DOCTYPE/gi)?.length, 1);
	});

	test('does not mark the link of a sample, which nobody can unsubscribe from', () => {
		assert.ok(!email().includes('rel="unsubscribe"'));
	});

	test('names neither the dead site address nor snoozing', () => {
		assert.doesNotMatch(email({ solution: '<p>x</p>' }), /dailycodingproblem\.dev|snooze/i);
	});
});
