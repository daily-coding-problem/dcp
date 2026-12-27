import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readSettings } from '../src/settings.js';

const production = {
	ENVIRONMENT: 'production',
	PUBLIC_URL: 'https://api.example.test/',
	RESEND_API_KEY: 'key',
	DEFAULT_FROM_MAIL_ID: 'daily@example.test',
	OPENAI_API_KEY: 'key',
};

test('production mails the subscribers themselves', () => {
	const settings = readSettings(production);
	assert.equal(settings.mail.insteadOfSubscribers, undefined);
	assert.equal(settings.publicUrl, 'https://api.example.test');
});

test('allowed origins may be separated by a comma and a space, and a star allows all', () => {
	const origins = (list: string) => readSettings({ ...production, CORS_ALLOWED_ORIGINS: list }).allowedOrigins;
	assert.deepEqual(origins('https://a.test, https://b.test'), ['https://a.test', 'https://b.test']);
	assert.equal(origins('*'), '*');
});

for (const name of ['PUBLIC_URL', 'RESEND_API_KEY', 'DEFAULT_FROM_MAIL_ID', 'OPENAI_API_KEY']) {
	test(`production does not start without ${name}`, () => {
		assert.throws(() => readSettings({ ...production, [name]: ' ' }), new RegExp(name));
	});
}

test('outside production the server does not start until it knows where to send every email', () => {
	const development = { RESEND_API_KEY: 'key', AI_PROVIDER: 'fake' };
	assert.throws(() => readSettings(development), /DEFAULT_TO_MAIL_ID/);
	assert.equal(readSettings({ ...development, DEFAULT_TO_MAIL_ID: 'me@example.test' }).mail.insteadOfSubscribers, 'me@example.test');
});

test('each AI provider needs its own setting, and an unknown one is refused', () => {
	const use = (AI_PROVIDER: string) => () => readSettings({ ...production, OPENAI_API_KEY: '', AI_PROVIDER });
	assert.throws(use('anthropic'), /ANTHROPIC_API_KEY/);
	assert.throws(use('google'), /GOOGLE_GENERATIVE_AI_API_KEY/);
	assert.throws(use('ollama'), /AI_MODEL/);
	assert.throws(use('other'), /AI_PROVIDER/);
	assert.equal(use('fake')().ai.provider, 'fake');
});
