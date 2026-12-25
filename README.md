# Dishpatch

**From kitchen to doorstep, handled.**

Dishpatch is a SaaS delivery and order management platform for restaurants, from single cafés to multi-branch chains and large food-service operators. It brings order intake, kitchen coordination and last-mile delivery into one system, and supplies a managed fleet of couriers so restaurants don't need to run their own delivery team.

## Features

- **Unified order management:** orders from websites, apps, phone and partner channels on one live dashboard.
- **Managed courier workforce:** Dishpatch recruits, vets, trains and schedules couriers.
- **Intelligent dispatch:** automatic courier assignment based on proximity, workload, order readiness and traffic.
- **Live tracking:** real-time delivery maps and automated customer email notifications with ETAs.
- **Menu and availability control:** menus, pricing, prep times and service hours, with item availability changes applied immediately.
- **Analytics:** order volume, delivery times, peak hours, ratings and revenue.
- **Multi-location:** one account for one kitchen or hundreds of branches, with role-based access.
- **Transparent billing:** restaurants pay a monthly plan; customers pay for delivery by distance, and the food's price goes to the restaurant's own Stripe account.

## Tech stack

| Layer              | Technology                                                                                                          |
| ------------------ | ------------------------------------------------------------------------------------------------------------------- |
| Frontend           | Next.js (App Router), TypeScript, Tailwind CSS, shadcn/ui, Redux Toolkit + RTK Query                                |
| Backend            | Node.js, TypeScript, Express, microservices behind an API gateway                                                   |
| Data               | PostgreSQL on Neon (one database per service), Prisma ORM                                                           |
| Messaging          | RabbitMQ on CloudAMQP (topic exchange for domain events, outbox pattern, DLQs)                                      |
| Caching & realtime | Redis, hosted free plan (cache, rate limiting, locks, GEO for courier positions, Socket.IO adapter)                 |
| Maps               | Public OpenStreetMap services: Leaflet + OSM tiles, Nominatim (geocoding), OSRM (routing/ETAs); nothing self-hosted |
| Email              | Brevo (transactional email; no SMS for now)                                                                         |
| Payments           | Stripe                                                                                                              |
| Tooling            | pnpm workspaces, Turborepo, Docker Compose                                                                          |
| CI/CD              | GitHub Actions → GitHub Container Registry → Render                                                                 |

## Architecture

### System overview

```mermaid
flowchart TB
  subgraph clients["Clients"]
    direction TB
    merchantUI["Merchant<br/>dashboard"]
    opsUI["Ops<br/>console"]
    courierUI["Courier<br/>pages"]
    trackUI["Customer<br/>tracking page"]
    partner["Partner channels<br/>API key / webhooks"]
    merchantUI ~~~ trackUI
    opsUI ~~~ partner
    courierUI ~~~ partner
  end

  gateway["<b>api-gateway</b><br/>JWT · RBAC · rate limiting<br/>WebSocket proxy"]

  subgraph services["Services (gateway-only access)"]

    direction TB
    identity["<b>identity-service</b><br/>users · auth<br/>roles · API keys"]
    merchant["<b>merchant-service</b><br/>organization<br/>catalog · billing"]
    order["<b>order-service</b><br/>intake<br/>order lifecycle"]
    logistics["<b>logistics-service</b><br/>workforce<br/>dispatch · tracking"]
    insights["<b>insights-service</b><br/>notifications<br/>analytics"]
    identity ~~~ logistics
    merchant ~~~ insights
    order ~~~ insights
  end

  subgraph data["Data and messaging"]

    direction TB
    pg[("PostgreSQL on Neon<br/>DB per service")]
    redis[("Redis (hosted)<br/>cache · locks<br/>GEO · pub/sub")]
    mq[["RabbitMQ<br/>(CloudAMQP)<br/>dishpatch.events"]]
  end

  subgraph external["External services"]

    direction TB
    stripe["Stripe<br/>payments<br/>(merchant-service)"]
    brevo["Brevo<br/>email<br/>(insights-service)"]
    osm["OpenStreetMap<br/>tiles · Nominatim<br/>OSRM"]
  end

  clients -->|"HTTPS / WebSocket"| gateway
  gateway -->|"internal HTTP"| services
  services --> data
  data ~~~ external
  services -->|"API calls"| external
```

| Service             | Responsibility                                                                                                                 |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| `api-gateway`       | Entry point: auth check, RBAC, rate limiting, routing, WebSocket proxy                                                         |
| `identity-service`  | Users, auth (JWT + refresh tokens), roles, API keys                                                                            |
| `merchant-service`  | Organizations, branches, service hours and delivery zones; menus and availability; subscriptions, invoices and Stripe payments |
| `order-service`     | Multi-channel order intake and order lifecycle                                                                                 |
| `logistics-service` | Courier onboarding and shifts; dispatch and ETAs; live courier tracking                                                        |
| `insights-service`  | Email (Brevo) and in-app notifications; reporting and analytics                                                                |

Services own their own data and talk to each other through internal HTTP for queries and RabbitMQ events for everything else. Services that combine several areas keep each one as a separate module with its own database schema, so a module can be split into its own service later if needed.

### Event flow

Services react to each other through domain events on RabbitMQ. `insights-service` listens to everything to send emails and build reports.

```mermaid
flowchart TB
  identity["identity-service"]
  merchant["merchant-service"]
  order["order-service"]
  logistics["logistics-service"]
  insights["insights-service"]

  merchant -->|"branch.created<br/>branch.updated"| logistics
  order -->|"order.*<br/>accepted · ready_for_pickup<br/>cancelled"| logistics
  logistics -->|"delivery.*<br/>assigned · picked_up<br/>completed · failed"| order
  logistics -->|"delivery.completed<br/>(billing usage)"| merchant
  identity & merchant & order & logistics -.->|"all domain events"| insights
```

### Order to doorstep

```mermaid
sequenceDiagram
  autonumber
  actor Cu as Customer
  participant R as Restaurant
  participant OS as order
  participant MS as merchant
  participant LS as logistics
  actor C as Courier
  participant IS as insights

  Cu->>OS: Place order
  OS->>MS: Price cart
  MS-->>OS: Priced cart
  OS-)R: New order
  R->>OS: Accept
  OS-)LS: order.accepted
  OS-)IS: order.accepted
  IS-)Cu: Email + tracking link
  Note over LS: Match courier<br/>(GEO, score, lock)
  LS-)C: Offer
  C->>LS: Accept
  LS-)OS: delivery.assigned
  R->>OS: Mark ready
  C->>LS: Picked up
  LS-)OS: delivery.picked_up
  LS-)IS: delivery.picked_up
  IS-)Cu: On-the-way email
  loop every 3-5 s
    C->>LS: Location
    LS-)Cu: Position + ETA
  end
  C->>LS: Delivered + proof
  LS-)OS: delivery.completed
  LS-)MS: delivery.completed
  LS-)IS: delivery.completed
  IS-)Cu: Delivered email
```

## Repository layout

```
dishpatch/
├── frontend/                 # Next.js web app (merchant, ops, courier pages, customer tracking)
├── storefront/               # Next.js customer site: home, discover, ordering pages, customer accounts
├── packages/
│   └── ui/                   # shared web UI for frontend + storefront: primitives, form fields, theme
├── backend/
│   ├── services/             # api-gateway + one folder per microservice (each with its own Prisma schema)
│   ├── packages/             # shared libraries (not deployed on their own)
│   │   ├── contracts/        #   event envelope + event definitions, shared header names
│   │   ├── common/           #   config, logging, errors, Express app bootstrap, graceful shutdown
│   │   ├── messaging/        #   RabbitMQ bus (confirms, retry, dead-letter), outbox relay, idempotency
│   │   ├── cache/            #   Redis client, read-through cache, locks, rate limiting
│   │   └── tsconfig/ eslint-config/
├── infra/                    # docker-compose for local Postgres, Redis and RabbitMQ
├── scripts/                  # setup-env
└── .github/                  # CI and deploy workflows
```

Each backend service follows the same layout:

```
src/
├── main.ts          # wiring: config, DB, Redis, RabbitMQ, outbox relay, HTTP server
├── app.ts           # Express app: mounts each module
├── config.ts        # environment variables, validated at startup
├── service.ts       # the service's name (safe to import anywhere, e.g. in tests)
├── consumers/       # RabbitMQ event consumers
├── infra/           # Prisma client, outbox helpers, external clients (e.g. geocoder)
└── modules/         # one folder per business module
prisma/              # schema.prisma + migrations
```

Modules are organized **by feature, with the layer in the file name**. A small module is flat; a large one splits into sub-feature folders (never `routes/` or `services/` folders). For example, merchant-service's organization module:

```
modules/organization/
├── organizations/
│   ├── organizations.routes.ts
│   └── organizations.service.ts
├── branches/
│   ├── branches.routes.ts
│   └── branches.service.ts
├── team/
│   ├── members.routes.ts
│   ├── members.service.ts
│   ├── invitations.routes.ts
│   ├── invitations.service.ts
│   └── invitation-email.ts
├── admin.routes.ts       # platform admins
├── internal.routes.ts    # service-to-service (never forwarded by the gateway)
├── mappers.ts            # database rows → API types
├── shared.ts             # helpers shared by the sub-features
├── deps.ts               # what the module needs (DB, events, mailer, …)
└── index.ts              # creates the services and mounts the routes
```

- **`*.routes.ts`** is HTTP only: who may call (`requireOrgRole`, `requireScope`), input validation (schemas from `@dishpatch/contracts`), calling the service, and the status code. No database access and no business rules.
- **`*.service.ts`** holds the use cases: business rules (e.g. "managers invite staff to their own branch only", "keep at least one owner"), transactions, outbox events, emails and cache invalidation. Services take plain inputs (the caller's `Tenant`, parsed bodies), not Express requests, so event consumers and tests can call them directly. They use Prisma directly (no repository layer) and throw the shared errors (`NotFoundError`, `ForbiddenError`, …), which the error handler turns into status codes.

## Getting started

### Prerequisites

- Node.js 24 (see `.nvmrc`)
- pnpm 10, via Corepack: `corepack enable`
- Docker (for local Postgres, Redis and RabbitMQ)

### Run locally

```bash
pnpm install        # install all workspaces
pnpm infra:up       # start Postgres, Redis and RabbitMQ (creates one database per service)
pnpm setup:env      # copy each app's .env.example to .env
pnpm db:migrate     # apply migrations for every service
pnpm dev            # start the gateway, all services, the frontend (:3000) and the storefront (:3001)
```

| App                                                | Local URL                     |
| -------------------------------------------------- | ----------------------------- |
| Frontend (landing page)                            | http://localhost:3000         |
| Sign up / merchant dashboard                       | http://localhost:3000/sign-up |
| Frontend system status                             | http://localhost:3000/status  |
| API gateway                                        | http://localhost:4000         |
| identity / merchant / order / logistics / insights | http://localhost:4001 … 4005  |
| RabbitMQ management (guest / guest)                | http://localhost:15672        |

`/status` shows whether the frontend can reach the gateway. Backend services only accept requests that come through the gateway (or carry the internal token).

Locally no email is sent: verification, password-reset, invitation and customer emails (with their links) are written to the identity, merchant and insights service logs. To use the ops console, create a staff account (it asks for the password, typing hidden; in CI or a container set `ADMIN_PASSWORD` instead):

```bash
pnpm --filter @dishpatch/identity-service create-admin admin@example.com --name "Your Name"
# --role ops_dispatcher for the ops console without admin pages
```

Or give an existing account a role: `pnpm --filter @dishpatch/identity-service grant-role you@example.com platform_admin` (`none` removes it).

### How access works

- **Sign-in:** identity-service issues a 15-minute access token (JWT) and a refresh token in an httpOnly cookie. Refresh tokens rotate on every use; reusing an old one ends the session. Signing out ends the session at once: the gateway checks a Redis denylist.
- **Same-origin API:** the browser calls `/api/*` on the frontend, which forwards to the gateway. This keeps the refresh cookie first-party, which browsers that block third-party cookies require.
- **Gateway:** verifies the token or API key, resolves the caller's role in the organization named by the `x-organization-id` header, and passes the caller to services as a signed header. It rejects requests for organizations the caller doesn't belong to, and never forwards `/internal` routes.
- **Services:** check roles and branch scope again on every route. Owners see every branch; branch managers and staff see only their own.
- **API keys:** owners can create keys for their own systems (`x-api-key` header), limited to scopes (`branches:read`, `orders:read`, `orders:write`).

### Check the event pipeline

In development every service has a `POST /dev/ping` route that publishes a `system.ping` event through the outbox. `insights-service` consumes every event and logs it:

```bash
curl -X POST http://localhost:4000/api/order/dev/ping \
  -H 'content-type: application/json' -d '{"message":"hello"}'
# insights-service logs: Event received {"type":"system.ping","producer":"order-service",...}
```

### Common commands

| Command                                                                  | What it does                                                                                                                                                                                              |
| ------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pnpm dev`                                                               | Run everything in watch mode                                                                                                                                                                              |
| `pnpm build`                                                             | Build all packages, services and the frontend                                                                                                                                                             |
| `pnpm lint` / `pnpm typecheck` / `pnpm format`                           | Code checks and formatting                                                                                                                                                                                |
| `pnpm test`                                                              | Unit tests. Integration tests (RabbitMQ, Redis, Postgres) run when `DATABASE_URL`, `REDIS_URL` and `RABBITMQ_URL` are set, as in CI. Database tests create their own `dishpatch_test_<service>` databases |
| `pnpm --filter @dishpatch/<name>-service db:migrate:dev --name <change>` | Create a migration after editing a service's `schema.prisma`                                                                                                                                              |
| `pnpm infra:down`                                                        | Stop the local infrastructure                                                                                                                                                                             |

To run integration tests locally against `pnpm infra:up`:

```bash
DATABASE_URL=postgresql://dishpatch:dishpatch@localhost:5432/dishpatch \
REDIS_URL=redis://localhost:6379 RABBITMQ_URL=amqp://guest:guest@localhost:5672 pnpm test
```

### Environment variables

Every backend service needs `INTERNAL_API_TOKEN` (the same value everywhere, including the gateway), `DATABASE_URL`, `DIRECT_URL`, `REDIS_URL` and `RABBITMQ_URL`. See each app's `.env.example` for the rest. The values that must match across apps:

| Variable                | Set on                              | Notes                                                                                                                  |
| ----------------------- | ----------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| `INTERNAL_API_TOKEN`    | gateway and every service           | Also signs the caller header the gateway sends to services                                                             |
| `JWT_SECRET`            | gateway, identity-service           | Signs access tokens; at least 32 characters                                                                            |
| `API_PROXY_SECRET`      | gateway, frontend, storefront       | Lets the gateway rate-limit by visitor IP behind the apps' `/api` proxies                                              |
| `APP_URL`               | identity, merchant, insights        | The frontend's URL, for links in emails (insights: tracking links)                                                     |
| `BREVO_API_KEY`         | identity, merchant, insights        | Sends email; when empty, emails are logged instead                                                                     |
| `API_URL`               | frontend, storefront                | The gateway's URL, read at runtime (so one image works in every environment)                                           |
| `STOREFRONT_URL`        | frontend                            | The storefront's URL, for the menu's "ordering link" (read at runtime)                                                 |
| `DASHBOARD_URL`         | storefront                          | The dashboard's URL, for its link and live tracking links (read at runtime)                                            |
| `STRIPE_SECRET_KEY`     | merchant-service                    | Charges restaurants' invoices (`sk_test_…` outside production). When empty, invoices are issued but nothing is charged |
| `STRIPE_WEBHOOK_SECRET` | merchant-service                    | Checks that webhook calls come from Stripe                                                                             |
| `STRIPE_SECRET_KEY`     | order-service                       | Same key as merchant-service: customers pay online. When empty, they pay the restaurant directly                       |
| `STOREFRONT_URL`        | order-service                       | The storefront's URL, where customers come back after paying                                                           |
| `CLOUDINARY_URL`        | merchant-service, logistics-service | Menu images; courier documents (private uploads). Uploads are off when unset                                           |

For delivery reports on customer emails, set `BREVO_WEBHOOK_SECRET` on insights-service and add a transactional webhook in Brevo that points to `<gateway>/api/insights/public/webhooks/brevo/<that secret>`.

Reports start from the events insights-service receives. To include orders from before it did, run `pnpm --filter @dishpatch/insights-service analytics:import` once with every service running (in the container: `node dist/import-history.js`), with `ORDER_SERVICE_URL`, `MERCHANT_SERVICE_URL` and `LOGISTICS_SERVICE_URL` set on insights-service. It is safe to repeat.

Customers pay on the restaurant's own Stripe account (Stripe Connect, direct charges): the restaurant connects it under Billing, and Stripe passes only the delivery fee (`DELIVERY_FEE` in contracts) to the platform's account as an application fee. Enable Connect on the platform's Stripe account, and set the same `STRIPE_SECRET_KEY` on merchant-service (connecting) and order-service (charging). Restaurants that haven't connected are paid directly by their customers, without a delivery fee.

Customers' order payments are confirmed by asking Stripe when they come back and every minute after that. To hear sooner, add a second webhook that points to `<gateway>/api/order/public/webhooks/stripe` for events on connected accounts, with `checkout.session.completed` and `checkout.session.expired`, and set its signing secret as `STRIPE_WEBHOOK_SECRET` on order-service.

For billing, add a webhook in Stripe that points to `<gateway>/api/merchant/public/webhooks/stripe` with the events `checkout.session.completed`, `payment_intent.succeeded` and `payment_intent.payment_failed`, and set its signing secret as `STRIPE_WEBHOOK_SECRET`. Locally, `stripe listen --forward-to localhost:4000/api/merchant/public/webhooks/stripe` prints one.

In production also set `COOKIE_SECURE=true` (the default when `NODE_ENV=production`) and `GEOCODER_USER_AGENT` on merchant-service to identify your deployment to OpenStreetMap's Nominatim, as its usage policy asks. The frontend never calls Nominatim directly: address search and reverse lookups go through merchant-service (`/api/merchant/geocoding/search?q=` and `/reverse?lat=&lng=`), which keeps to 1 request per second across all users, caches answers in Redis and limits each user to 30 lookups a minute. Search runs on Enter, not as you type, as Nominatim's policy requires. Map tiles come straight from `tile.openstreetmap.org` with the attribution shown.

`pnpm setup:env` creates missing `.env` files and appends variables added to `.env.example` since, without changing existing values.

## CI/CD and deployment

```mermaid
flowchart TB
  push["Push to main"] --> gha["GitHub Actions<br/>CI · detect changed services"]
  gha -->|"build + push<br/>(sha, latest)"| ghcr[("GitHub Container Registry<br/>dishpatch-*")]
  gha -->|"deploy hook<br/>+ image URL"| render
  ghcr -->|"pull image"| render

  subgraph render["Render (free web services)"]
    direction TB
    subgraph public["Entry points"]
      direction LR
      fe["frontend"]
      gw["api-gateway"]
    end
    subgraph private["Backend services"]
      direction TB
      s1["identity"]
      s2["merchant"]
      s3["order"]
      s4["logistics"]
      s5["insights"]
      s1 ~~~ s4
      s2 ~~~ s5
      s3 ~~~ s5
    end
    fe ~~~ s2
  end

  subgraph hosted["Hosted data and messaging (free plans)"]
    direction TB
    neon[("Neon<br/>Postgres")]
    redis[("Hosted<br/>Redis")]
    amqp[["CloudAMQP<br/>RabbitMQ"]]
  end

  render <--> hosted
  render --> ext["Stripe · Brevo · public OSM"]
```

Workflows live in `.github/workflows/`:

| Workflow     | Trigger                              | What it does                                                                                                                                                                                                                                                           |
| ------------ | ------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ci.yml`     | Pull requests (and called by deploy) | Installs with pnpm, generates Prisma clients, runs lint, typecheck, tests and build through Turborepo, with Postgres, Redis and RabbitMQ as job services. Skips itself until the pnpm workspace exists.                                                                |
| `deploy.yml` | Push to `main`, or manual run        | Runs CI, then finds which services changed (`.github/scripts/changed-services.sh`), builds a Docker image for each, pushes it to GHCR as `ghcr.io/<owner>/dishpatch-<service>:<sha>` and `:latest`, and triggers that service's Render deploy hook with the new image. |

Change detection: a change inside `backend/services/<name>/`, `frontend/` or `storefront/` rebuilds only that app, and a change to `packages/ui/` rebuilds the two web apps. A change to `backend/packages/`, the lockfile or root workspace config rebuilds everything. A manual run can deploy `all` or a comma-separated list of services.

Every service is a Docker image built from the repo root (so it can include shared packages), with a `Dockerfile` in its own folder. A new service with a Dockerfile is picked up automatically.

### Render setup (once per service)

1. Create a **free web service** from an **existing image** (`ghcr.io/<owner>/dishpatch-<service>:latest`). Every service is a web service; backend services reject requests that don't carry the internal service token, so only the gateway and other services can use them.
2. If the GHCR packages are private, add a registry credential in Render (GitHub username + a personal access token with `read:packages`).
3. Set the service's environment variables in Render (see each `.env.example`; set `NODE_ENV=production`). No pre-deploy command is needed: migrations run when the container starts.
4. Copy the service's **deploy hook URL** into a GitHub repository secret named `RENDER_DEPLOY_HOOK_<SERVICE>`: the service name in upper case with `-` replaced by `_`, so the full set is `RENDER_DEPLOY_HOOK_API_GATEWAY`, `RENDER_DEPLOY_HOOK_IDENTITY_SERVICE`, `RENDER_DEPLOY_HOOK_MERCHANT_SERVICE`, `RENDER_DEPLOY_HOOK_ORDER_SERVICE`, `RENDER_DEPLOY_HOOK_LOGISTICS_SERVICE`, `RENDER_DEPLOY_HOOK_INSIGHTS_SERVICE` and `RENDER_DEPLOY_HOOK_FRONTEND`. If the secret is missing, the image is still pushed but that service isn't deployed.

Only the application images run on Render. Data and messaging are hosted elsewhere on free plans:

| Resource   | Host                                        | Environment variables                                                                                |
| ---------- | ------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| PostgreSQL | Neon: one project, one database per service | `DATABASE_URL` (pooled connection, for the app) and `DIRECT_URL` (direct connection, for migrations) |
| Redis      | Hosted Redis (free plan)                    | `REDIS_URL` (TLS, `rediss://`)                                                                       |
| RabbitMQ   | CloudAMQP (free plan)                       | `RABBITMQ_URL` (AMQPS)                                                                               |

## Roadmap

Built in dependency-ordered phases; each phase ends in a working slice of the platform:

0. Foundations: monorepo, infra, shared packages, CI
1. Identity, tenancy and access control
2. Menu and availability
3. Unified order management
4. Managed courier workforce
5. Intelligent dispatch
6. Live tracking and customer communication
7. Billing
8. Analytics and reporting
9. Demand forecasting and shift planning
10. Production readiness and scale
