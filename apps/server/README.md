# Server

One TypeScript server for everything behind the website: sign-up, the daily email, solutions and unsubscribing. It does the work of the four services in [`services`](../../services) and is meant to replace them.

## Run it

From the top of the repository, with nothing real behind it:

```sh
docker compose -f compose.yaml -f compose.typescript.yaml up --build
```

The addresses are the same as in the [main README](../../README.md#run-it-on-your-computer). This system has a database of its own, so stop the other one first or choose other ports.

## Choose who writes the solutions

Premium subscribers get a solution a day after each problem. It is written once by an AI and then stored for everyone. `AI_PROVIDER` says which one:

| `AI_PROVIDER` | Needs | Model unless you set `AI_MODEL` |
| :--- | :--- | :--- |
| `openai` (the default) | `OPENAI_API_KEY` | `gpt-5.6-terra` |
| `anthropic` | `ANTHROPIC_API_KEY` | `claude-opus-5-6` |
| `google` | `GOOGLE_GENERATIVE_AI_API_KEY` | `gemini-4-argon` |
| `ollama` | `AI_MODEL`, and `OLLAMA_URL` if it is not `http://localhost:11434` | none |
| `fake` | nothing: always gives the same answer, for local use | none |

An answer that is empty, refused or cut off is not stored or sent. The next mailing asks again.

## Settings

The server checks these when it starts, and stops with the name of one that is missing.

| Setting | What it does |
| :--- | :--- |
| `ENVIRONMENT` | `production` mails the subscribers. Anything else sends every email to `DEFAULT_TO_MAIL_ID` instead |
| `DEFAULT_TO_MAIL_ID` | Required outside production |
| `PUBLIC_URL` | Where the server is reached from outside. Unsubscribe links start with it. Required in production |
| `RESEND_API_KEY` | Sends the emails. Always required |
| `DEFAULT_FROM_MAIL_ID` | The sender. Required in production |
| `DCP_SERVICE_TOKEN` | Lets a caller run jobs, change problems and see solutions. Without it nobody can |
| `CORS_ALLOWED_ORIGINS` | Websites whose pages may call the server, separated by commas. All, unless set |
| `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USERNAME`, `DB_PASSWORD` | The PostgreSQL database, with the tables of [`database/init.sql`](../../database/init.sql) |
| `DB_SSL` | `true` encrypts the database connection and checks its certificate. Set it for a database on another computer. The connection must be direct, not through a pooler in transaction mode, or two mailings can run at once |
| `PORT` | 8080 unless set |

## Jobs

Their schedules are in the `cron_jobs` table, in UTC, and are read when the server starts. Each runs only while its `enabled` is true, and all start switched off. To run one by hand:

```sh
curl -H "Authorization: Bearer $DCP_SERVICE_TOKEN" http://localhost:8080/api/v1/jobs/cron/run/send_daily_coding_problems
```

| Job | What it does |
| :--- | :--- |
| `send_daily_coding_problems` | Sends each subscriber at most one email a day. Asks again for unconfirmed ones 1, 3, 7 and 15 hours later, as long as the server keeps running. After a restart, run it by hand to reach those who are missing |
| `generate_unsubscribe_token` | Renews expired unsubscribe links |
| `anonymize_user_data_cleanup` | Deletes records that were erased over 30 days ago |

## Test it

```sh
flox activate -- bash scripts/in.sh apps/server pnpm install --frozen-lockfile
```

```sh
flox activate -- bash scripts/in.sh apps/server pnpm test
```

The tests start a throwaway PostgreSQL and call nothing outside. The tests of the whole system run against this server too:

```sh
docker compose -f compose.yaml -f compose.typescript.yaml run --build --rm behavior
```
