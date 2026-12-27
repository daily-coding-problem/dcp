import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { styleContent, summarize } from '../src/email/content.js';

const text = (html: string) => html.replace(/<[^>]+>/g, '');

describe('styleContent', () => {
	test('colours the syntax of a labelled code block without changing the code', () => {
		const html = styleContent(
			'<pre><code class="language-python">def f(a):\n    return a &lt; 1 and &quot;&amp;lt;&quot;\n</code></pre>'
		);

		assert.match(html, /<span style="color:#[0-9A-F]{6}">def<\/span>/);
		assert.equal(text(html), 'def f(a):\n    return a &lt; 1 and "&amp;lt;"');
	});

	for (const label of ['py', 'C++', 'js', 'java', 'golang', 'cs', 'ts']) test(`knows the language label ${label}`, () => {
		const html = styleContent(`<pre><code class="language-${label}">x = 1</code></pre>`);

		assert.ok(html.includes('<span style="color:'));
	});

	for (const label of ['class="language-made-up"', 'class="language-extend"', '']) test(`leaves code labelled ${label} plain`, () => {
		const html = styleContent(`<pre><code ${label}>if x:\n    y</code></pre>`);

		assert.ok(!html.includes('<span'));
		assert.equal(text(html), 'if x:\n    y');
	});

	test('highlights a code block inside a list', () => {
		const html = styleContent('<ol><li>First<pre><code class="language-python">return 1</code></pre></li></ol>');

		assert.ok(html.includes('>return</span>'));
	});

	test('removes spacing paragraphs but keeps a paragraph that holds only a picture', () => {
		const html = styleContent('<p>One</p><p>&nbsp;</p><p> </p><p><img src="https://example.com/a.png"></p>');

		assert.equal(html.match(/<p /g)?.length, 2);
		assert.ok(html.includes('max-width:100%'));
	});

	test('turns the example and constraint labels into headings of the asked level', () => {
		const html = styleContent(
			'<p><strong class="example">Example 1:</strong></p><p><strong>Constraints:</strong></p><p><strong>Input:</strong> x</p>',
			3
		);

		assert.match(html, /<h3 [^>]*>Example 1<\/h3>/);
		assert.match(html, /<h3 [^>]*>Constraints<\/h3>/);
		assert.match(html, /<strong>Input:<\/strong> x/);
	});

	test("starts the content's own headings at the asked level and keeps their order", () => {
		const html = styleContent('<h3>Approach</h3><h4>Step</h4>', 2);

		assert.match(html, /<h2 [^>]*>Approach<\/h2>/);
		assert.match(html, /<h3 [^>]*>Step<\/h3>/);
	});

	test('gives a sentence outside any paragraph its own, and adds none for the space between elements', () => {
		const html = styleContent(
			'<ul><li>x</li></ul>\n<p>&nbsp;</p><strong>Follow-up:</strong> Can <code>O(n)</code> do?'
		);

		assert.equal(html.match(/<p /g)?.length, 1);
		assert.match(html, /<p [^>]*><strong>Follow-up:<\/strong> Can <code [^>]*>O\(n\)<\/code> do\?<\/p>$/);
	});

	test('keeps a picture that shares a paragraph with its label', () => {
		const html = styleContent('<p><strong>Example 1:</strong><br /><img src="https://x.test/a.png" /></p>');

		assert.ok(html.includes('src="https://x.test/a.png"'));
		assert.ok(html.includes('Example 1:'));
	});

	test('keeps a picture inside the column at its own proportions, whatever size it asks for', () => {
		const html = styleContent('<img width="750" height="300" style="width: 750px; height: 300px; max-width: 800px" />');

		assert.match(html, /style="width: 750px;[^"]*;max-width:100%;height:auto"/);
		// Outlook reads only the attributes
		assert.ok(html.includes('width="560"'));
		assert.ok(!html.includes('height="300"'));
	});

	for (const example of [
		'<pre><strong>Input:</strong> <code>a = 1</code>\n<strong>Output:</strong> <code>2</code></pre>',
		'<pre><code>n &lt;= 10<sup>5</sup></code></pre>',
		'<pre>Input: 1</pre>',
	]) test(`shows an example with its markup in a light box: ${example}`, () => {
		const html = styleContent(example);

		assert.match(html, /<td style="[^"]*background-color:#F6F5FA/);
		assert.doesNotMatch(html, /color:#FFFFFF/);
		assert.equal(text(html), text(example));
		assert.equal((html.match(/<(strong|sup|code)/g) || []).length, (example.match(/<(strong|sup|code)/g) || []).length);
	});

	test('puts code in a dark box', () => {
		assert.match(styleContent('<pre><code>x</code></pre>'), /<td style="[^"]*background-color:#17121F/);
	});

	test('puts an example block in a light box', () => {
		assert.match(styleContent('<div class="example-block"><p>x</p></div>'), /<td style="[^"]*background-color:#F6F5FA/);
	});

	test('keeps characters outside ASCII readable', () => {
		assert.equal(text(styleContent('<p>naïve ≤ 日本</p>')), 'naïve ≤ 日本');
	});
});

describe('summarize', () => {
	test('adds no ellipsis after a finished sentence', () => {
		const sentence = `${'word '.repeat(22)}end.`;

		assert.equal(summarize(`<p>${sentence}</p><p>Supercalifragilistic</p>`), sentence);
	});

	test('gives the first words on one line, cut between words', () => {
		const summary = summarize(`<p>Return the\n<code>sum</code>.</p><p>${'word '.repeat(60)}</p>`);

		assert.match(summary, /^Return the sum\. word/);
		assert.ok(summary.length <= 121);
		assert.match(summary, /word…$/);
	});
});
