# Docker Development Setup

`docker-compose.yml` runs the Next.js dev server in a container (the `development` stage of the `Dockerfile`, Node 22 on Alpine, pnpm 11.13.1), so you don't need Node.js or pnpm on your machine. For a production container, see [Docker in the self-hosting guide](./self-hosting.md#1-docker-recommended).

Just want to look around? `pnpm dev:demo` needs no accounts or Docker at all; see [DEVELOPMENT.md](../DEVELOPMENT.md).

## Prerequisites

- Docker Desktop (Windows/macOS) or Docker Engine (Linux)
- Docker Compose v2+

Verify installation:

```bash
docker --version
docker compose version
```

## Configure Environment Variables

Copy the example environment file to `.env`:

```bash
cp .env.example .env
```

Fill in the required values as described in [DEVELOPMENT.md](../DEVELOPMENT.md#4-configure-environment).

Use `.env`, not `.env.local`. Compose reads `.env` to fill in the variables listed in `docker-compose.yml` (Supabase, NextAuth, GitHub OAuth, `ENCRYPTION_KEY`, `GITHUB_TOKEN`, `GITHUB_WEBHOOK_SECRET`, Upstash and `ANTHROPIC_API_KEY`). Any of those missing from `.env` is passed to the container as an empty string, and Next.js does not replace an empty variable with a value from `.env.local`. Other variables, such as `CRON_SECRET` or `GROQ_API_KEY`, reach the app because the project folder, including `.env`, is mounted into the container.

## Start the Application

Build and start the development container:

```bash
docker compose up --build
```

The application will be available at:

```text
http://localhost:3000
```

## Stop the Application

```bash
docker compose down
```

## Hot Reload Support

The project folder is mounted into the container at `/app`, so changes on your machine trigger Next.js hot reload without rebuilding the image. `node_modules` and `.next` stay in their own container volumes, so the host's copies (if any) are not used.

## Rebuild After Dependency Changes

If you change `package.json` or `pnpm-lock.yaml`, rebuild and replace the `node_modules` volume:

```bash
docker compose down
docker compose up --build --renew-anon-volumes
```

## Troubleshooting

Remove containers and volumes, then rebuild from scratch:

```bash
docker compose down -v
docker compose up --build
```

View container logs:

```bash
docker compose logs -f
```

Sign-in fails with `error=github`: check that `NEXTAUTH_URL` in `.env` is `http://localhost:3000` and that your GitHub OAuth App's callback URL is `http://localhost:3000/api/auth/callback/github`.
