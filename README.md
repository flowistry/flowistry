# Flowistry

Flowistry is an AI software factory: repositories are connected to projects, work is tracked as
tickets on boards, and pipelines execute tasks with AI agents and tools on remote runners. It is
built from a small set of containers that can be split across a control-plane host and dedicated
worker hosts.

See [Developing Flowistry inside Flowistry](docs/code-reviews.md) for ticket branches,
automatic checks and the Code reviews workflow.

## Images

Images are published to GitHub Container Registry for `linux/amd64` and `linux/arm64` when a
`v*` tag is pushed:

| Image | Purpose |
| --- | --- |
| `ghcr.io/flowistry/flowistry-db` | PostgreSQL 16 with Flowistry initialization scripts |
| `ghcr.io/flowistry/flowistry-server` | REST API, auth, orchestrator, event log, repository cache |
| `ghcr.io/flowistry/flowistry-web` | Web dashboard and `/api/` reverse proxy |
| `ghcr.io/flowistry/flowistry-agent-manager` | Enrolls a worker host and manages runner containers |
| `ghcr.io/flowistry/flowistry-runner` | One-job execution environment started by the Agent Manager |

Pin a release tag in production (for example `:0.1.0`) instead of `:latest`.

The runner image is normally not started by hand. The Agent Manager pulls `RUNNER_IMAGE` and
creates one disposable runner container per job.

## Machine layout

You can run everything on one Docker host for evaluation, or separate the control plane and
workers:

- **Flowistry host (control plane):** `flowistry-db`, `flowistry-server`, `flowistry-web`.
- **Worker host(s):** `flowistry-agent-manager` plus the runner containers it creates.
- **Clients:** a browser pointed at the web dashboard, and optionally the `flowistry` CLI.

### Flowistry host requirements

- Linux host (`amd64` or `arm64`) with Docker Engine and Docker Compose v2, or Podman with
  Compose.
- About 2 GB RAM minimum and 10 GB+ disk recommended (PostgreSQL, uploaded files, bare git
  mirrors for connected repositories).
- Outbound HTTPS to LLM providers and Git hosts you connect.
- Inbound HTTPS to the web container through a reverse proxy (Caddy, Nginx, Traefik, etc.).
- Persistent volumes for the database, server secrets/master key, and repository cache.

### Worker host requirements

- Linux host (`amd64` or `arm64`) with Docker Engine, or Podman exposing its remote socket.
- Outbound HTTPS to the Flowistry server URL. No inbound ports are required.
- Access to the host container runtime socket (`/var/run/docker.sock` for Docker) and a
  persistent state directory bind-mounted at the same path inside the manager container:
  `/var/lib/flowistry/agent-manager`.
- Enough CPU, RAM, and disk for `MAX_RUNNERS × RUNNER_MEMORY` plus some headroom. The manager
  refuses to start runners when free memory or disk is too low.
- An Agent Pool and its enrollment token from **Flowistry → Settings → Agent Pools**.

> Mounting `/var/run/docker.sock` gives the Agent Manager root-equivalent control over the host
> container runtime. Run it on a dedicated worker host, not on a machine with unrelated
> sensitive containers or credentials.

## Quick start: published images

Create `.env` next to your `compose.yaml` (or export the variables in your shell):

```dotenv
POSTGRES_PASSWORD=change-me-strong-db-password
ADMIN_EMAIL=admin@example.com
ADMIN_PASSWORD=change-me-long-admin-password
TRUSTED_PROXIES=
```

Save this as `compose.yaml`:

```yaml
services:
  db:
    image: ghcr.io/flowistry/flowistry-db:latest
    restart: unless-stopped
    environment:
      POSTGRES_USER: flowistry
      POSTGRES_PASSWORD: ${POSTGRES_PASSWORD}
      POSTGRES_DB: flowistry
    volumes:
      - db-data:/var/lib/postgresql/data
    healthcheck:
      test: ["CMD-SHELL", "pg_isready -U flowistry -d flowistry"]
      interval: 5s
      timeout: 3s
      retries: 10

  server:
    image: ghcr.io/flowistry/flowistry-server:latest
    restart: unless-stopped
    environment:
      PORT: 8080
      DATABASE_URL: postgres://flowistry:${POSTGRES_PASSWORD}@db:5432/flowistry
      ADMIN_EMAIL: ${ADMIN_EMAIL}
      ADMIN_PASSWORD: ${ADMIN_PASSWORD}
      SESSION_TTL_DAYS: 30
      TRUSTED_PROXIES: ${TRUSTED_PROXIES}
      FLOWISTRY_SECRETS_KEY_FILE: /var/lib/flowistry/secrets/master.key
      REPOSITORY_CACHE_DIR: /var/lib/flowistry/repositories
      REPOSITORY_SYNC_INTERVAL_SECONDS: 60
    volumes:
      - server-secrets:/var/lib/flowistry/secrets
      - repository-cache:/var/lib/flowistry/repositories
    depends_on:
      db:
        condition: service_healthy

  web:
    image: ghcr.io/flowistry/flowistry-web:latest
    restart: unless-stopped
    ports:
      - "8081:80"
    depends_on:
      - server

volumes:
  db-data:
  server-secrets:
  repository-cache:
```

Start it:

```sh
docker compose up -d
```

Open `http://<flowistry-host>:8081` and log in with `ADMIN_EMAIL` / `ADMIN_PASSWORD`. The web
container serves the dashboard and proxies `/api/` to the Compose service named `server:8080`;
keep the service name `server` or provide a custom `nginx.conf`.

For HTTPS, put a reverse proxy in front of port `8081`. If that proxy is on another container or
host, set `TRUSTED_PROXIES` to its comma-separated IPs/CIDRs so rate limiting sees real client
IPs.

### First-run setup

1. Log in with `ADMIN_EMAIL` / `ADMIN_PASSWORD` (used to create the first admin when the
   database has no users).
2. Configure LLM providers in **Settings** if you want agents to call models.
3. Create an **Agent Pool** in **Settings → Agent Pools** and copy its enrollment token (shown
   once). Assign the pool to your project in project settings.
4. On a worker host, start the Agent Manager with that token (see below).
5. The manager appears in **Settings → Agent Managers**, downloads the runner image, and starts
   warm runners. Create a ticket or run a pipeline.

## Worker host: Agent Manager

### Docker

```sh
sudo mkdir -p /var/lib/flowistry/agent-manager

docker run -d \
  --name flowistry-agent-manager \
  --restart unless-stopped \
  -e FLOWISTRY_SERVER_URL=https://flowistry.example.com \
  -e AGENT_ENROLLMENT_TOKEN=flowistry_pool_... \
  -e AGENT_NAME=worker-01 \
  -e AGENT_POOL=default \
  -e MAX_RUNNERS=4 \
  -e MIN_IDLE_RUNNERS=1 \
  -v /var/run/docker.sock:/var/run/docker.sock \
  -v /var/lib/flowistry/agent-manager:/var/lib/flowistry/agent-manager \
  ghcr.io/flowistry/flowistry-agent-manager:latest
```

Check the logs:

```sh
docker logs -f flowistry-agent-manager
```

The manager image defaults `RUNNER_IMAGE` to the matching runner release. You can override it to
pin a specific runner:

```sh
-e RUNNER_IMAGE=ghcr.io/flowistry/flowistry-runner:0.1.0
```

### Docker Compose

```yaml
services:
  agent-manager:
    image: ghcr.io/flowistry/flowistry-agent-manager:latest
    restart: unless-stopped
    environment:
      FLOWISTRY_SERVER_URL: https://flowistry.example.com
      AGENT_ENROLLMENT_TOKEN: ${AGENT_ENROLLMENT_TOKEN}
      AGENT_NAME: worker-01
      AGENT_POOL: default
      MAX_RUNNERS: "4"
      MIN_IDLE_RUNNERS: "1"
    volumes:
      - /var/run/docker.sock:/var/run/docker.sock
      - /var/lib/flowistry/agent-manager:/var/lib/flowistry/agent-manager
```

Run with `AGENT_ENROLLMENT_TOKEN=flowistry_pool_... docker compose up -d agent-manager`.

### Podman

Enable the Podman socket on the worker host, then start the manager with the remote CLI wrapper
included in the image:

```sh
sudo systemctl enable --now podman.socket

podman run -d \
  --name flowistry-agent-manager \
  --restart unless-stopped \
  -e FLOWISTRY_SERVER_URL=https://flowistry.example.com \
  -e AGENT_ENROLLMENT_TOKEN=flowistry_pool_... \
  -e CONTAINER_CLI=podman-remote \
  -e CONTAINER_HOST=unix:///run/podman/podman.sock \
  -v /run/podman/podman.sock:/run/podman/podman.sock \
  -v /var/lib/flowistry/agent-manager:/var/lib/flowistry/agent-manager \
  ghcr.io/flowistry/flowistry-agent-manager:latest
```

For rootless Podman use the user socket (for example
`unix:///run/user/1000/podman/podman.sock`) and a state directory writable by that user.

### Worker environment variables

| Variable | Default | Description |
| --- | --- | --- |
| `FLOWISTRY_SERVER_URL` | required | Flowistry URL reachable from the manager. |
| `RUNNER_SERVER_URL` | `FLOWISTRY_SERVER_URL` | Flowistry URL passed to runners; set it when manager and runner containers use different networks. |
| `AGENT_ENROLLMENT_TOKEN` | — | Pool enrollment token for first registration. The issued credential is stored in the state volume. |
| `AGENT_MANAGER_TOKEN` | — | Pre-provisioned manager token instead of enrollment. |
| `AGENT_NAME` | hostname | Manager name shown in Flowistry. |
| `AGENT_POOL` | `default` | Agent Pool name to join. |
| `MAX_RUNNERS` | `2` | Maximum runner containers on this host. |
| `MIN_IDLE_RUNNERS` | `1` | Warm idle runners kept ready. |
| `RUNNER_IMAGE` | matching release | Runner image pulled and started by the manager. |
| `RUNNER_PULL` | `true` | Pull `RUNNER_IMAGE` on manager startup. |
| `RUNNER_CPUS` | `2` | CPU limit per runner. |
| `RUNNER_MEMORY` | `4g` | Memory limit per runner. |
| `RUNNER_NETWORK` | runtime default | Network for runner containers, e.g. `host` or a Compose network name. |
| `ALLOW_DIND` | `false` | Allow jobs that need a Docker-in-Docker sidecar. |
| `DIND_IMAGE` | `docker:dind` | Sidecar image when DinD is allowed. |
| `DIND_ARGS` | — | Extra `dockerd` args for the DinD sidecar. |
| `DIND_NETWORK` | `RUNNER_NETWORK` | Network for the DinD sidecar. |
| `CONTAINER_CLI` | `docker` | `docker`, `podman`, or `podman-remote`. |
| `CONTAINER_HOST` | — | Docker/Podman connection endpoint for the CLI. |
| `STATE_DIR` | `/var/lib/flowistry/agent-manager` | State, credential, workspaces, and handoff directory. |
| `WORKSPACES_HOST_DIR` | same as inside | Host path for workspace bind mounts if state is mounted elsewhere. |
| `HANDOFF_HOST_DIR` | same as inside | Host path for handoff sockets if state is mounted elsewhere. |
| `DIND_SOCKET_HOST_DIR` | same as inside | Host path for DinD sockets if state is mounted elsewhere. |
| `HEARTBEAT_INTERVAL_SECONDS` | `15` | Manager heartbeat cadence. |

Keep `/var/lib/flowistry/agent-manager` mounted at the same path inside and outside the manager
container. The manager passes subdirectories of that path to the host container runtime when it
creates runners.

If runner containers need to reach a Flowistry server on a private network or the same host, use an
address reachable from containers or set `RUNNER_NETWORK` appropriately. When a runner requests
Docker-in-Docker, the manager also needs `ALLOW_DIND=true`; the host runtime must support
privileged sidecar containers.

### Server environment variables

| Variable | Default | Description |
| --- | --- | --- |
| `DATABASE_URL` | `postgres://flowistry:flowistry@localhost:5432/flowistry` | PostgreSQL connection string. |
| `PORT` | `8080` | Server HTTP port. |
| `HOST` | `0.0.0.0` | Server listen address. |
| `ADMIN_EMAIL` | `admin@flowistry.local` | Bootstrap admin email, used when the users table is empty. |
| `ADMIN_PASSWORD` | `admin` | Bootstrap admin password; change it immediately. |
| `SESSION_TTL_DAYS` | `30` | Web session lifetime in days. |
| `TRUSTED_PROXIES` | empty | Comma-separated reverse proxy IPs/CIDRs allowed to supply forwarded client IPs. |
| `FLOWISTRY_SECRETS_KEY` | — | Base64-encoded 32-byte secret-store master key. Overrides the key file. |
| `FLOWISTRY_SECRETS_KEY_FILE` | `.flowistry/master.key` | Path to persist/load the generated master key. |
| `REPOSITORY_CACHE_DIR` | `~/.local/share/flowistry/repositories` | Bare git mirror cache for connected repositories. |
| `REPOSITORY_SYNC_INTERVAL_SECONDS` | `60` | Background repository refresh cadence; `0` disables the timer. |

Back up the `server-secrets` volume (or `FLOWISTRY_SECRETS_KEY`) together with the database. Losing
the master key makes stored secrets unreadable. Generate a key with `openssl rand -base64 32`
if you prefer `FLOWISTRY_SECRETS_KEY`.

Database variables (`POSTGRES_USER`, `POSTGRES_PASSWORD`, `POSTGRES_DB`) only initialize a fresh
`db-data` volume; `DATABASE_URL` must use the same credentials.

### Web container

`flowistry-web` listens on port `80` inside the container and serves the SPA. It proxies `/api/`
to `http://server:8080` and supports the web dashboard's SSE streams. Publish port `8081:80` (or
put a reverse proxy in front of it); no environment variables are required.

## Run from source

For development, clone the repository and use the source Compose file:

```sh
pnpm install
docker compose up -d --build   # db + server + web (and optional agents profile)
```

- Dashboard: `http://localhost:8081`
- Server API: `http://localhost:8080` (`GET /health`)
- Bootstrap admin defaults: `admin@flowistry.local` / `admin` (override with `ADMIN_EMAIL` and
  `ADMIN_PASSWORD`).

The source `docker-compose.yml` includes an optional local Agent Manager profile:

```sh
docker build -f runner/Dockerfile -t flowistry/runner:1.0 .
AGENT_ENROLLMENT_TOKEN=flowistry_pool_... \
  docker compose --profile agents up -d agent-manager
```

Local development scripts:

```sh
pnpm build
pnpm typecheck
pnpm dev:server
pnpm dev:web
pnpm dev:runtime
pnpm dev:agent-manager
```

### Repository layout

| Path | Package | Role |
| --- | --- | --- |
| `packages/core` | `@flowistry/core` | Shared schemas, types, API client |
| `packages/server` | `@flowistry/server` | REST API, auth, persistence, orchestrator |
| `packages/runtime` | `@flowistry/runtime` | Agent runtime and job execution |
| `packages/web` | `@flowistry/web` | React dashboard |
| `packages/cli` | `@flowistry/cli` | `flowistry` CLI |
| `packages/agent-manager` | `@flowistry/agent-manager` | Worker enrollment and runner lifecycle |
| `runner` | runner image | Standard one-job execution image |
| `db` | database image | PostgreSQL initialization |

## Publishing images

`.github/workflows/publish-images.yml` builds and pushes all five images to GHCR on `v*` tags
(`linux/amd64` and `linux/arm64`). The workflow uses the repository owner in lowercase as the
image namespace and needs the `packages: write` permission provided by `GITHUB_TOKEN`. Make the
packages public in GitHub package settings if users should pull them without authenticating.

If a package is private, log in before pulling:

```sh
echo "$GHCR_TOKEN" | docker login ghcr.io -u <github-user> --password-stdin
```

CI checks pull requests, pushes to `main` and `dev`, and `v*` tags. It runs type checking,
the build, runtime tests and the code review integration suite with PostgreSQL 16.
