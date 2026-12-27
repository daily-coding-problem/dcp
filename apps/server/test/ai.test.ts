import assert from 'node:assert/strict';
import { afterEach, mock, test } from 'node:test';
import { createAsk } from '../src/ai.js';
import type { AiProvider } from '../src/settings.js';

afterEach(() => mock.restoreAll());

const openAiAnswer = (text: string, reason = 'stop') => ({
	id: 'x', object: 'chat.completion', created: 1, model: 'x',
	choices: [{ index: 0, finish_reason: reason, message: { role: 'assistant', content: text } }],
	usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 },
});

function answerWith(body: unknown) {
	const requests: { url: string; headers: Headers; body: string }[] = [];
	mock.method(globalThis, 'fetch', async (url: string | URL, init: RequestInit) => {
		requests.push({ url: String(url), headers: new Headers(init.headers), body: String(init.body) });
		return Response.json(body);
	});
	return requests;
}

const ask = (provider: AiProvider, model?: string) =>
	createAsk({ provider, model, key: 'the-key', ollamaUrl: 'http://ollama.test:11434' })('Be clear.', 'Two Sum');

const providers: { provider: AiProvider; model?: string; url: RegExp; key?: string; names: string; body: unknown }[] = [
	{ provider: 'openai', url: /^https:\/\/api\.openai\.com\/v1\/chat\/completions$/, key: 'authorization', names: 'gpt-5.6-terra', body: openAiAnswer('Use a map.') },
	{
		provider: 'anthropic', url: /^https:\/\/api\.anthropic\.com\/v1\/messages$/, key: 'x-api-key', names: 'claude-opus-5-6',
		body: { type: 'message', id: 'x', role: 'assistant', model: 'x', content: [{ type: 'text', text: 'Use a map.' }], stop_reason: 'end_turn', stop_sequence: null, usage: { input_tokens: 1, output_tokens: 1 } },
	},
	{
		provider: 'google', url: /^https:\/\/generativelanguage\.googleapis\.com\/.*gemini-4-argon:generateContent$/, key: 'x-goog-api-key', names: 'Two Sum',
		body: { candidates: [{ content: { role: 'model', parts: [{ text: 'Use a map.' }] }, finishReason: 'STOP' }], usageMetadata: { promptTokenCount: 1, candidatesTokenCount: 1, totalTokenCount: 2 } },
	},
	{ provider: 'ollama', model: 'llama-test', url: /^http:\/\/ollama\.test:11434\/v1\/chat\/completions$/, names: 'llama-test', body: openAiAnswer('Use a map.') },
];

for (const { provider, model, url, key, names, body } of providers) {
	test(`${provider} is asked at its own address, with the instructions and the problem`, async () => {
		const requests = answerWith(body);
		assert.equal(await ask(provider, model), 'Use a map.');
		assert.equal(requests.length, 1);
		assert.match(requests[0]!.url, url);
		for (const part of [names, 'Be clear.', 'Two Sum']) assert.ok(requests[0]!.body.includes(part), part);
		if (key) assert.match(requests[0]!.headers.get(key) ?? '', /the-key/);
		else assert.ok(!JSON.stringify([...requests[0]!.headers]).includes('the-key'));
	});
}

test('a chosen model replaces the default', async () => {
	const requests = answerWith(openAiAnswer('Use a map.'));
	await ask('openai', 'gpt-test');
	assert.match(requests[0]!.body, /"gpt-test"/);
});

test('an answer that is cut off, refused or empty fails', async () => {
	for (const body of [openAiAnswer('Use a', 'length'), openAiAnswer('I cannot', 'content_filter'), openAiAnswer('  ')]) {
		answerWith(body);
		await assert.rejects(ask('openai'), /the AI/);
		mock.restoreAll();
	}
});

test('the fake provider answers without a request', async () => {
	const requests = answerWith({});
	assert.match(await ask('fake'), /```python/);
	assert.equal(requests.length, 0);
});
