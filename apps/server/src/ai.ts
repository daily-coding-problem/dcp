import { createAnthropic } from '@ai-sdk/anthropic';
import { createGoogle } from '@ai-sdk/google';
import { createOpenAI } from '@ai-sdk/openai';
import { createOpenAICompatible } from '@ai-sdk/openai-compatible';
import { generateText, type LanguageModel } from 'ai';
import type { Settings } from './settings.js';

/** Answers a prompt with complete Markdown, or fails. */
export type Ask = (instructions: string, prompt: string) => Promise<string>;

// Enough for a long solution and for the thinking that some models count against the same limit.
const MAX_OUTPUT_TOKENS = 16_000;

const FAKE_ANSWER = `Keep each number you have seen in a map.

\`\`\`python
def two_sum(nums, target):
    seen = {}
    for i, n in enumerate(nums):
        if target - n in seen:
            return [seen[target - n], i]
        seen[n] = i
\`\`\`
`;

export function createAsk(settings: Settings['ai']): Ask {
	if (settings.provider === 'fake') return async () => FAKE_ANSWER;
	const model = chooseModel(settings);

	return async (instructions, prompt) => {
		const { text, finishReason } = await generateText({
			model,
			instructions,
			prompt,
			maxOutputTokens: MAX_OUTPUT_TOKENS,
			timeout: 5 * 60_000,
		});
		// Anything else is a part of an answer, or a refusal to give one.
		if (finishReason !== 'stop') throw new Error(`the AI stopped early: ${finishReason}`);
		if (!text.trim()) throw new Error('the AI answered with nothing');
		return text;
	};
}

function chooseModel({ provider, model, key: apiKey, ollamaUrl }: Settings['ai']): LanguageModel {
	switch (provider) {
		case 'anthropic':
			return createAnthropic({ apiKey })(model ?? 'claude-opus-5-6');
		case 'google':
			return createGoogle({ apiKey })(model ?? 'gemini-4-argon');
		case 'ollama':
			return createOpenAICompatible({ name: 'ollama', baseURL: `${ollamaUrl}/v1` })(model!);
		default:
			return createOpenAI({ apiKey }).chat(model ?? 'gpt-5.6-terra');
	}
}
