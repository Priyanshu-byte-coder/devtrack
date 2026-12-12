/**
 * Fixed README snapshots and questions for the README retrieval benchmark
 * (#4209). Each README is written so its setup, test and configuration
 * sections start after the 2,000-character excerpt the tutor used to send.
 *
 * Per README: 4 questions answered near the start, 3 answered past the old
 * cutoff, and 3 the README does not answer (`evidence: null`).
 */

export interface RetrievalQuestion {
  question: string;
  /** Text the excerpt must contain to answer; null when the README can't. */
  evidence: string | null;
  kind: "early" | "late" | "undocumented";
}

export interface RetrievalCase {
  name: string;
  readme: string;
  questions: RetrievalQuestion[];
}

const STUDYLOG_README = `# StudyLog

StudyLog tracks study sessions for university students and turns them into weekly reports. You start a timer when you sit down to study, tag the session with a course, and StudyLog keeps a running total for every course, every week and every term. The weekly report shows where your time went, which courses fell behind the plan you set, and how your focus compares with the weeks before.

It started as a side project in a data structures course and grew into the tool our study group uses every day. It is deliberately small: one web app, one database, no tracking scripts and no accounts on third-party services.

## Features

- Start, pause and stop a study timer from any page, with a keyboard shortcut.
- Tag each session with a course and an optional topic, such as "Graphs" or "Lab 4".
- Set a weekly plan per course and see which courses are ahead of it or behind it.
- A weekly report every Monday: hours per course, longest focus block, and a streak of days studied.
- Export every session as CSV for your own analysis in a spreadsheet or notebook.
- A dark theme that follows the operating system setting.
- Works offline: sessions recorded without a connection sync when the browser is back online.

## Tech stack

StudyLog is a Next.js app written in TypeScript, styled with Tailwind CSS. Sessions are stored in PostgreSQL through Prisma, and the weekly report is built by a scheduled job that runs once a week. Authentication uses NextAuth with email magic links, so there are no passwords to store.

The offline mode keeps unsynced sessions in IndexedDB and replays them through the same API when the connection returns, so the server never has to know a session was recorded offline.

## Screenshots

The dashboard shows the running timer at the top, this week's hours per course as a bar chart beneath it, and the plan for each course on the right. The report page shows the last twelve weeks side by side so trends are easy to spot. Screenshots of both pages are in the docs folder of this repository, alongside a short screen recording of a full study session from start to report.

## Getting started

### Prerequisites

You need Node.js 20 or later, pnpm 9, and a PostgreSQL 15 database. Docker is optional but makes the database easier to run.

### Run locally

1. Clone the repository and install dependencies with \`pnpm install\`.
2. Copy \`.env.example\` to \`.env.local\` and fill in the values described under Configuration.
3. Start PostgreSQL with \`docker compose up -d db\`.
4. Apply the schema with \`pnpm prisma migrate dev\`.
5. Start the development server with \`pnpm dev\` and open http://localhost:3000.

## Configuration

StudyLog reads its settings from environment variables:

- \`DATABASE_URL\`: the PostgreSQL connection string.
- \`NEXTAUTH_SECRET\`: a random string used to sign session cookies.
- \`EMAIL_SERVER\`: the SMTP server that sends magic links.
- \`REPORT_DAY\`: the weekday the weekly report is built, \`monday\` by default.

## Running tests

Unit tests use Vitest and run with \`pnpm test\`. End-to-end tests use Playwright: install the browsers once with \`pnpm exec playwright install\`, then run \`pnpm test:e2e\`. The e2e suite starts its own database in Docker, so it does not touch your development data.

## Deployment

The app deploys to any host that runs Node.js. We use a single small virtual machine: build with \`pnpm build\`, run \`pnpm start\` behind a reverse proxy, and schedule \`pnpm report:weekly\` with cron. Database backups are taken nightly with pg_dump.

## Contributing

Open an issue before starting larger changes so we can agree on the approach. Keep pull requests small, add a test for every bug fix, and run \`pnpm lint\` before pushing.

## License

MIT. See the LICENSE file.
`;

const QUEUEKIT_README = `QueueKit
========

QueueKit is a small Python library for running background jobs from a web application without a separate message broker. Jobs are stored in the same SQLite or PostgreSQL database the application already uses, picked up by worker processes, and retried with exponential backoff when they fail.

It was written for small teams that want reliable background work, such as sending email, resizing images or calling slow third-party APIs, without operating Redis or RabbitMQ next to their database.

Why QueueKit
------------

Most job queues assume a broker. That is the right choice at large scale, but for an app with a few thousand jobs a day the broker becomes one more service to deploy, monitor and back up. QueueKit keeps jobs in a table in your existing database, so a job and the data it changes can be written in the same transaction. If the transaction rolls back, the job is never queued, which removes a whole class of bugs where a job runs for a record that was never saved.

Workers claim jobs with a row-level lock, so several workers can run on several machines without picking up the same job twice. A job that runs past its visibility timeout is released and retried, which covers workers that crash halfway through.

Features
--------

- Define a job with a decorator on any function: \`@queue.job\`.
- Enqueue inside your own database transaction.
- Retries with exponential backoff and a configurable maximum number of attempts.
- Scheduled jobs: run a job at a given time or after a delay.
- Priorities: higher-priority jobs are claimed first.
- A small dashboard that lists queued, running and failed jobs.
- Works with Flask, Django and FastAPI, or with plain scripts.

Design notes
------------

QueueKit polls the jobs table instead of using database notifications, because polling behaves the same on SQLite and PostgreSQL. The default poll interval is one second, which keeps the load on the database low while still starting most jobs within a second of being queued. Workers back off when the queue is empty and speed up again as soon as a job appears.

Installation
------------

Install from PyPI with \`pip install queuekit\`. For PostgreSQL support, install the extra: \`pip install "queuekit[postgres]"\`.

Then create the jobs table with \`queuekit migrate --database-url sqlite:///app.db\`, or point the URL at your PostgreSQL database.

Starting a worker
-----------------

Run \`queuekit worker --app myapp.jobs --concurrency 4\` to start a worker with four threads. Use one worker process per CPU core in production. Stop a worker with Ctrl+C; it finishes the jobs it is running before it exits.

Running the tests
-----------------

The test suite uses pytest. Install the development dependencies with \`pip install -e ".[dev]"\` and run \`pytest\`. Tests that need PostgreSQL are skipped unless the environment variable \`QUEUEKIT_TEST_POSTGRES_URL\` is set.

Releasing
---------

Releases are published to PyPI by a GitHub Actions workflow when a tag that starts with v is pushed. Update the changelog before tagging.

License
-------

Apache 2.0.
`;

export const README_RETRIEVAL_CASES: RetrievalCase[] = [
  {
    name: "studylog (Next.js app)",
    readme: STUDYLOG_README,
    questions: [
      {
        question: "What does this project do?",
        evidence: "tracks study sessions",
        kind: "early",
      },
      {
        question: "Which database does it use?",
        evidence: "PostgreSQL",
        kind: "early",
      },
      {
        question: "What features does StudyLog have?",
        evidence: "Export every session as CSV",
        kind: "early",
      },
      {
        question: "How does offline mode work?",
        evidence: "IndexedDB",
        kind: "early",
      },
      {
        question: "How do I run this project locally?",
        evidence: "pnpm dev",
        kind: "late",
      },
      {
        question: "Which environment variables do I need to set?",
        evidence: "NEXTAUTH_SECRET",
        kind: "late",
      },
      {
        question: "How do I run the end-to-end tests?",
        evidence: "pnpm test:e2e",
        kind: "late",
      },
      {
        question: "Does it support Kubernetes autoscaling?",
        evidence: null,
        kind: "undocumented",
      },
      {
        question: "Which GraphQL schema does the API expose?",
        evidence: null,
        kind: "undocumented",
      },
      {
        question: "How is caching done with Redis?",
        evidence: null,
        kind: "undocumented",
      },
    ],
  },
  {
    name: "queuekit (Python library)",
    readme: QUEUEKIT_README,
    questions: [
      {
        question: "What is QueueKit for?",
        evidence: "background jobs",
        kind: "early",
      },
      {
        question: "Why doesn't it need a message broker?",
        evidence: "same transaction",
        kind: "early",
      },
      {
        question: "How do several workers avoid running the same job twice?",
        evidence: "row-level lock",
        kind: "early",
      },
      {
        question: "Which web frameworks does it work with?",
        evidence: "Flask, Django and FastAPI",
        kind: "early",
      },
      {
        question: "How do I install it with PostgreSQL support?",
        evidence: "queuekit[postgres]",
        kind: "late",
      },
      {
        question: "How do I start a worker?",
        evidence: "queuekit worker --app",
        kind: "late",
      },
      {
        question: "How do I run the tests against PostgreSQL?",
        evidence: "QUEUEKIT_TEST_POSTGRES_URL",
        kind: "late",
      },
      {
        question: "Does it have a TypeScript client?",
        evidence: null,
        kind: "undocumented",
      },
      {
        question: "What is the maximum job payload size in megabytes?",
        evidence: null,
        kind: "undocumented",
      },
      {
        question: "Can jobs be cancelled from the Slack bot?",
        evidence: null,
        kind: "undocumented",
      },
    ],
  },
];
