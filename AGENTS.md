# Agent notes

The whole Daily Coding Problem system. [README.md](README.md) lists the folders and how to start it. Each folder's own README covers its settings.

## Checks

There are no hosted workflows. Do not add `.github/workflows`. Before each push, after committing:

1. `bellows verify --repository daily-coding-problem/dcp --base origin/main --profile local` runs every part's own tests in the Flox environment in `.flox/`.
2. `docker compose up --build -d` and then `docker compose run --build --rm journey` runs the 15-step test of the whole system.
3. `docker compose run --build --rm behavior` tests the rules one by one. Bellows runs neither this nor the journey.
4. For a change to `apps/server` or `local`, run 2 and 3 with `docker compose -f compose.yaml -f compose.typescript.yaml` as well.

To run one part's checks alone, use its commands from `.bellows.yml`, for example `flox activate -- bash scripts/in.sh services/email pnpm test`.

## Rules

- Never point a check or the local system at a live database or a real Resend, OpenAI or ZeroBounce account. No check calls them.
- Never commit a real key or an `.env` file. The passwords in `compose.yaml` are made up.
- `services/mail` in `compose.yaml` and `api` in `compose.typescript.yaml` must keep `ENVIRONMENT: production`: in any other environment they send every email to one fixed address.
- Tests in `local/behavior` use only the public API, the database, the inbox and the stand-ins, so that they can check a rewritten service. Do not call a service's private routes from them.
- A `knownBug` is a rule the Java services break and `apps/server` keeps. Change each to `test` when the Java services are removed.
- `database/init.sql` describes the tables. The local system and every check that uses PostgreSQL load it, so do not add a copy. The importer's tests use SQLite and list the columns they need in `tools/importer/tests/conftest.py`: change those with it.
