export const AI_PROVIDERS = ['openai', 'anthropic', 'google', 'ollama', 'fake'] as const;
export type AiProvider = (typeof AI_PROVIDERS)[number];

const AI_KEYS: Partial<Record<AiProvider, string>> = {
	openai: 'OPENAI_API_KEY',
	anthropic: 'ANTHROPIC_API_KEY',
	google: 'GOOGLE_GENERATIVE_AI_API_KEY',
};

const readOrigins = (list = '*') => (list === '*' ? list : list.split(',').map((origin) => origin.trim()));

export type Settings = ReturnType<typeof readSettings>;

/** Reads every setting once, at the start, so that a missing one stops the server and not the night's mailing. */
export function readSettings(env: NodeJS.ProcessEnv) {
	const value = (name: string) => env[name]?.trim() || undefined;
	const required = (name: string, why: string) => {
		const found = value(name);
		if (!found) throw new Error(`Set ${name}: ${why}`);
		return found;
	};

	const production = value('ENVIRONMENT') === 'production';
	const provider = (value('AI_PROVIDER') ?? 'openai') as AiProvider;
	if (!AI_PROVIDERS.includes(provider)) throw new Error(`AI_PROVIDER must be one of ${AI_PROVIDERS.join(', ')}`);
	const keyName = AI_KEYS[provider];

	return {
		port: Number(value('PORT') ?? 8080),
		host: value('HOST'),
		database: {
			host: value('DB_HOST') ?? 'localhost',
			port: Number(value('DB_PORT') ?? 9998),
			database: value('DB_NAME') ?? 'postgres',
			user: value('DB_USERNAME'),
			password: value('DB_PASSWORD'),
			ssl: value('DB_SSL') === 'true',
		},
		// Without a token nobody can prove they are the operator, so every private route is refused.
		serviceToken: value('DCP_SERVICE_TOKEN'),
		allowedOrigins: readOrigins(value('CORS_ALLOWED_ORIGINS')),
		publicUrl: (production ? required('PUBLIC_URL', 'the links in the emails start with it') : value('PUBLIC_URL') ?? 'http://localhost:8080').replace(/\/$/, ''),
		mail: {
			resendKey: required('RESEND_API_KEY', 'the emails are sent with it'),
			// Resend's shared test sender delivers only to the Resend account's own address.
			from: production ? required('DEFAULT_FROM_MAIL_ID', 'the emails are sent from it') : value('DEFAULT_FROM_MAIL_ID') ?? 'onboarding@resend.dev',
			/** Outside production every email goes here and none to a subscriber. */
			insteadOfSubscribers: production ? undefined : required('DEFAULT_TO_MAIL_ID', 'outside production every email goes to it'),
		},
		ai: {
			provider,
			model: provider === 'ollama' ? required('AI_MODEL', 'the name of a model that Ollama has') : value('AI_MODEL'),
			key: keyName && required(keyName, `AI_PROVIDER is ${provider}`),
			ollamaUrl: value('OLLAMA_URL') ?? 'http://localhost:11434',
		},
	};
}
