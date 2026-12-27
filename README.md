<img src=".github/assets/preview.png" width="100%" alt="Daily Coding Problem, as a crossword. 1 Down: what you practice. 2 Across: one to solve today. 3 Across: how often. One square is left to fill in.">

# Daily Coding Problem

Sign up with an email address and get one coding interview problem a day. This repository holds the whole system: the website, the services that write and send the emails, the database and the tool that imports problems.

## Run it on your computer

You need [Docker](https://docs.docker.com/get-docker/) with about 4 GB of memory to spare. No accounts or keys are needed.

```sh
git clone https://github.com/daily-coding-problem/dcp.git
cd dcp
docker compose up --build
```

The first build downloads its tools and takes several minutes. Then open:

| Address | What you see |
| :--- | :--- |
| [localhost:3000](http://localhost:3000) | The website |
| [localhost:8025](http://localhost:8025) | The inbox, with every email the system sent |
| [localhost:8080](http://localhost:8080/api/v1/problems) | The API |

If one of those ports is taken, choose another with `WEB_PORT`, `INBOX_PORT`, `API_PORT` or `DB_PORT`, for example `WEB_PORT=3001 docker compose up`.

Nothing leaves your computer. Small stand-ins in [`local/standins`](local/standins/server.js) answer in place of Resend, OpenAI and ZeroBounce, so no real email is sent and nothing is charged. To see a refused sign-up, use an address that starts with `bad`.

Sign up on the website, then send the day's emails:

```sh
curl -H "Authorization: Bearer local-only-token" http://localhost:8080/api/v1/jobs/cron/run/send_daily_coding_problems
```

`docker compose down` stops everything. `docker compose down -v` also deletes the local data.

Logging in does not work locally yet, because Supabase has no stand-in.

## Test it

One command follows a new subscriber through the running system in 15 steps, from sign-up to the daily email to unsubscribing. It starts whatever is not running:

```sh
docker compose run --build --rm journey
```

A second command tests the rules one by one: who gets which problem, solutions, failed sends, unsubscribing and access.

```sh
docker compose run --build --rm behavior
```

A test marked `KNOWN BUG` describes a rule the Java services break, and does not fail the run. The tests run the three jobs many times on your local system, so anyone you signed up there can receive their whole study plan, and local records erased over 30 days ago are deleted. The tests remove only what they add.

After changing a service, run `docker compose up --build -d` first so the tests use your change.

A [new TypeScript server](apps/server) is ready to replace the four services, but the commands above still start the services. To use the new server instead, add the same two files to any of them:

```sh
docker compose -f compose.yaml -f compose.typescript.yaml up --build
```

It keeps the rules the Java services break, so against it a `KNOWN BUG` test must pass.

Each part also has its own tests. The maintainers run all of them with [Bellows](https://github.com/cinderwood-labs/bellows), a local check runner, and [Flox](https://flox.dev), which provides the tools. Commit first, then run:

```sh
bellows verify --repository daily-coding-problem/dcp --base origin/main --profile local
```

## What is where

| Folder | What it does |
| :--- | :--- |
| [`apps/web`](apps/web) | The website: curriculum, sample problem and sign-up (Next.js) |
| [`apps/server`](apps/server) | The new server that does the work of the four services below (TypeScript) |
| [`services/api`](services/api) | Subscribers, problems, study plans and the daily job (Spring Boot) |
| [`services/mail`](services/mail) | Chooses what an email says and sends it (Spring Boot) |
| [`services/email`](services/email) | Turns a problem into a finished HTML email (Express, React) |
| [`services/chatgpt`](services/chatgpt) | Asks OpenAI for solutions (Spring Boot) |
| [`database`](database) | The tables and their access rules (PostgreSQL) |
| [`tools/importer`](tools/importer) | Brings in problems and study plans from LeetCode (Python) |
| [`local`](local) | What only the local system needs: stand-ins, sample study plan and the tests of the whole system |

## License

This project is licensed under the [PolyForm Shield License 1.0.0](https://polyformproject.org/licenses/shield/1.0.0/). See [LICENSE](LICENSE) for details.
