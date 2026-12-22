# System architecture

Bidz, CS425 team project

## Overview

Bidz is a second-hand marketplace for CS425 (Service-Oriented Computing). Members list items, other members make offers on them, and once a seller accepts an offer the two sides chat, meet, confirm the handoff and rate each other. Bidz never takes money. Instead, every offer costs the buyer one credit, which comes back if the offer is declined or withdrawn, so people only make offers they mean.

The system is a Next.js frontend, one API gateway and eight NestJS microservices. Each service has its own MongoDB database. This document covers the system as a whole. Each service has its own document that follows the ten points in section 4 of the project description.

### Team

The grading sheet is filled in per student. Fill in the names and IDs before submitting.

| Student | Student ID | Services | Real-time feature |
|---|---|---|---|
| | | Account, Listing | |
| | | Offers, Chatting | WebSockets (chat) |
| | | Balance, Deal | Webhooks (Deal to Offers) |
| | | Notification | Long polling (unread count) |
| | | Administration | SSE (live traffic) |

### System diagram

```mermaid
flowchart TB
  B["Browser<br/>CSR pages"] --> G["API gateway :8080"]
  N["Next.js server<br/>SSR, SSG, ISR pages"] --> G
  G --> A["Account :3001"] --- A1[("bidz-account")]
  G --> L["Listing :3002"] --- L1[("bidz-listing")]
  G --> O["Offers :3003"] --- O1[("bidz-offers")]
  G --> C["Balance :3004"] --- C1[("bidz-balance")]
  G --> D["Deal :3005"] --- D1[("bidz-deal")]
  G --> T["Notification :3006"] --- T1[("bidz-notification")]
  G --> M["Administration :3007"] --- M1[("bidz-admin")]
  G --> H["Chatting :3008"] --- H1[("bidz-chatting")]
```

The second diagram shows only the calls services make to each other on the backend.

```mermaid
flowchart LR
  G[API gateway] -->|critical requests| M[Administration]
  M -->|members, suspend| A[Account]
  M -->|listings, remove, restore| L[Listing]
  M -->|counts| O[Offers]
  M -->|counts| D[Deal]
  M -->|notify seller| T[Notification]
  L -->|asker's name| A
  A -->|welcome credits| C[Balance]
  O -->|is it active, count offer| L
  O -->|stake, refund| C
  O -->|create deal| D
  O -->|open conversation| H[Chatting]
  O -->|notify| T
  D ==>|signed webhook| O
  D -->|mark sold| L
  D -->|new rating| A
  D -->|bonus credits| C
  D -->|notify| T
```

Every request from outside goes through the gateway. All eight databases live in one MongoDB Atlas cluster, but every service connects to its own database name and never reads another service’s data directly. If Offers needs to know whether a listing is still for sale, it asks Listing over HTTP.

### Things every service does the same way

These rules are written up in `frontend/CONTRACT.md`. They are what lets each service be built, changed or replaced on its own.

Authentication. The Account service signs a JWT with `sub` (the user id) and `role` (`member` or `admin`). Every service has the same `JWT_SECRET`, so each one checks the token on its own with a `JwtAuthGuard` instead of calling Account on every request. The gateway checks it too, as an early filter.

Service-to-service calls. When one service calls another, it signs a short token with `role: "service"` that expires after one minute. Internal routes such as `POST /balance/internal/spend` sit behind a `ServiceGuard` that only lets that role (or an admin) through. The gateway also refuses any path containing `/internal`, `/webhooks/`, `/offer-placed` or `/mark-sold` from outside, so a member cannot give themselves credits by guessing a URL.

Validation. Every service registers a global `ValidationPipe` with `whitelist: true` (Administration sets it per route), so unknown fields are dropped and bad input gets a 400 with a message written for a person, for example “The amount must be greater than 0.”

Money and dates. Prices are integer cents (`priceCents`, `amountCents`). Credits are plain integers. Dates are ISO strings.

Errors. Each error uses the real status code and a `message`. The frontend shows that message as it is.

| Status | Meaning in Bidz |
|---|---|
| 400 | Bad input |
| 401 | Not signed in, or the token is no longer valid |
| 402 | Not enough credits |
| 403 | Signed in, but not allowed (wrong person or role) |
| 404 | Not found |
| 409 | A rule was broken, for example a second pending offer on the same listing |
| 502 / 503 | A service this one depends on did not answer |

### Real-time features

Four of the five lab methods are used, each by one feature.

| Method | Service | What it does |
|---|---|---|
| WebSockets (Socket.IO) | Chatting | New chat messages appear for both people straight away |
| Webhooks | Deal sends, Offers receives | When both sides confirm a deal, Deal posts a signed event to Offers, which marks the offer completed and refunds rival bidders |
| Long polling | Notification | The bell’s unread number changes the moment a new notification arrives |
| Server-Sent Events | Administration | The admin’s Live Traffic tab streams sign-ins, credit changes, refused requests and errors as they happen |
| HTTP short polling | Not used yet | |

### Who calls whom

| When | Caller | Calls |
|---|---|---|
| A member signs up | Account | Balance: grant 10 welcome credits |
| A member asks a question on a listing | Listing | Account: look up the asker’s name |
| A buyer places an offer | Offers | Listing: is it active and who sells it. Balance: spend 1 credit. Listing: count the offer. Notification: tell the seller |
| A buyer withdraws, or a seller declines | Offers | Balance: refund 1 credit. Notification: tell the buyer (decline only) |
| A seller accepts | Offers | Deal: create the deal. Chatting: open the conversation. Notification: tell the buyer |
| Both sides confirm a deal | Deal | Offers: signed webhook. Listing: mark sold. Balance: +2 credits each. Notification: tell both |
| One side confirms | Deal | Notification: remind the other side |
| A review is saved | Deal | Account: new average rating and review count |
| An admin removes or restores a listing | Administration | Listing: change status. Notification: tell the seller |
| An admin suspends or reinstates someone | Administration | Account: change status |
| An admin opens statistics | Administration | Account, Listing, Offers and Deal: fetch everything and count |
| Any request the admin should see | Gateway | Administration: report it for the Live Traffic stream |

Each call is written so that a failing helper never undoes the main action. If Notification is down when an offer is accepted, the offer is still accepted. The opposite case is handled too: if Deal cannot create the deal, Offers puts the offer back to pending so nothing is left half done.

## API gateway

Folder: `api-gateway` · Port 8080 · No database

The gateway is shared by the whole team, so it does not count toward anyone’s individual grade, but every request goes through it and every service file refers to it.

### What it does

The frontend and the Next.js server only know one address. The gateway looks at the first part of the path and forwards the request, unchanged, to the service that owns it. Before forwarding, it runs a short chain of middleware in `api-gateway/src/main.ts`, in this order:

1.  CORS. `FRONTEND_URL` can list several origins separated by commas (the local site and the Vercel site). A small middleware before it answers Chrome’s private-network-access preflight with `Access-Control-Allow-Private-Network: true`, which a public site needs before it may call an API running on a laptop.
2.  A request log line: method, path, status and time.
3.  The traffic reporter, which tells Administration about critical requests once they finish (see the Administration service document).
4.  A rate limit per client address, 600 requests a minute by default (`RATE_LIMIT_PER_MINUTE`). Over the limit gives 429.
5.  `blockInternal`, which answers 404 for any path containing `/internal`, `/webhooks/`, `/offer-placed` or `/mark-sold`. Those routes are for services talking to each other and must never be reachable from a browser.
6.  `requireToken`, which refuses a missing or invalid JWT with 401, except on public paths. The services check the token again themselves, so this is an early filter, not the only lock.
7.  The proxy for the matching service.

Each proxy also deletes any `access-control-*` headers that come back from a service, so the gateway alone decides CORS and a service’s own `localhost:3000` default can never override it.

WebSocket upgrades for the chat are handled separately: the HTTP server’s `upgrade` event is passed to the Chatting proxy, so Socket.IO works through the gateway too.

### Routing table

From `api-gateway/src/routes.ts`:

| Path prefix | Service | Environment variable | Local default |
|---|---|---|---|
| `/auth`, `/users` | Account | `ACCOUNT_URL` | http://localhost:3001 |
| `/listings` | Listing | `LISTING_URL` | http://localhost:3002 |
| `/offers` | Offers | `OFFERS_URL` | http://localhost:3003 |
| `/balance` | Balance | `BALANCE_URL` | http://localhost:3004 |
| `/deals`, `/reviews` | Deal | `DEAL_URL` | http://localhost:3005 |
| `/notifications` | Notification | `NOTIFICATION_URL` | http://localhost:3006 |
| `/admin`, `/reports`, `/public` | Administration | `ADMIN_URL` | http://localhost:3007 |
| `/conversations`, `/socket.io` | Chatting | `CHATTING_URL` | http://localhost:3008 |

Public paths (no token needed): `/`, `/health`, `/auth/register`, `/auth/login`, `/listings/public/...`, `/users/public/...`, `/public/...` and `/socket.io/...` (the chat checks the token during its own handshake).

### Its own endpoints

| Method | Path | Purpose |
|---|---|---|
| GET | `/` | Name and routing table |
| GET | `/health` | Pings every service and reports `up` or `down` for each |

    { "status": "ok", "services": { "administration": "up", "account": "up", "offers": "up", "balance": "up", "listing": "up", "chatting": "up", "notification": "up", "deal": "up" } }

If any service is down, `status` becomes `degraded`. If a service does not answer a proxied request, the gateway replies `502 { "message": "The <name> service is not reachable right now." }`.

### Deployment

Online, the gateway runs on {{BACKEND_PLATFORM}} at {{GATEWAY_URL}}. In the Render blueprint it is the web service `bidz-cs425x7-gateway`, with `healthCheckPath: /health`. Express is told to trust Render’s proxy (`trust proxy 1`), otherwise every visitor would share one rate limit.

Environment variables: `PORT`, `JWT_SECRET`, `FRONTEND_URL`, `RATE_LIMIT_PER_MINUTE`, `ACCOUNT_URL`, `LISTING_URL`, `OFFERS_URL`, `BALANCE_URL`, `DEAL_URL`, `NOTIFICATION_URL`, `ADMIN_URL`, `CHATTING_URL`.

Screenshot: gateway health.

## Next.js frontend and rendering methods

Folder: `frontend` · Port 3000 · Next.js 14 (App Router), TypeScript, Tailwind

The frontend is one app for the whole team. Each service’s calls live in their own file under `frontend/src/api`, and each of those files has a `mock` side and a `real` side, switched by a `NEXT_PUBLIC_MOCK_<SERVICE>` flag. That let everyone build pages before their teammates’ services existed.

### Which rendering method each page uses

Next.js decides how to render a page from what the page file declares. A page marked `"use client"` is rendered in the browser (CSR). A server page with `export const revalidate = 60` is ISR. `export const dynamic = "force-dynamic"` makes it SSR, and `export const dynamic = "force-static"` makes it SSG. The `next build` output confirms it: SSG and ISR pages are listed as prerendered (○), SSR pages as rendered on demand (ƒ).

| Page | File | Method | Service data | Why this method |
|---|---|---|---|---|
| `/featured` | `frontend/src/app/featured/page.tsx` | ISR, 60 s | Listing `GET /listings/public/active` | Same for every visitor and fine if a minute old, so one build a minute instead of a call per visit |
| `/community` | `frontend/src/app/community/page.tsx` | ISR, 60 s | Administration `GET /public/stats` | Public totals that do not need to be exact to the second |
| `/members/[id]` | `frontend/src/app/members/[id]/page.tsx` | SSR | Account `GET /users/public/:id`, Listing `GET /listings/public/active?sellerId=` | Depends on the id in the URL, and the rating and items for sale change all the time, so a stored copy could show a sold item |
| `/status` | `frontend/src/app/status/page.tsx` | SSR | Administration `GET /public/stats` | A status page that was built a minute ago could say “online” when the platform just went down |
| `/categories` | `frontend/src/app/categories/page.tsx` | SSG | none (constants) | The categories and conditions are fixed by the Listing contract |
| `/moderation-rules` | `frontend/src/app/moderation-rules/page.tsx` | SSG | none | Plain text that never changes |
| `/` (home) | `frontend/src/app/page.tsx` | CSR | Listing, Offers | Personal feed and offers, needs the token in `localStorage` |
| `/browse` | `frontend/src/app/browse/page.tsx` | CSR | Listing | Filters and search update as you type (with a short debounce) |
| `/listings/[id]` | `frontend/src/app/listings/[id]/page.tsx` | CSR | Listing, Account, Offers, Administration (report) | Offer form, questions and report button for the signed-in member |
| `/create` | `frontend/src/app/create/page.tsx` | CSR | Listing | A form |
| `/listings` | `frontend/src/app/listings/page.tsx` | CSR | Listing | The seller’s own listings with edit and remove |
| `/offers` | `frontend/src/app/offers/page.tsx` | CSR | Offers | Private, buttons update in place |
| `/deals` | `frontend/src/app/deals/page.tsx` | CSR | Deal | Private, confirm and rate |
| `/balance` | `frontend/src/app/balance/page.tsx` | CSR | Balance | Private |
| `/notifications` | `frontend/src/app/notifications/page.tsx` | CSR | Notification | Private |
| `/chatting`, `/chatting/[conversationId]` | `frontend/src/app/chatting` | CSR | Chatting | Holds a WebSocket open |
| `/auth` | `frontend/src/app/auth/page.tsx` | CSR | Account | Sign-in form, stores the token |
| `/account`, `/account/[userId]` | `frontend/src/app/account` | CSR | Account, Deal (reviews) | Private profile and bio editing |
| `/administration` | `frontend/src/app/administration/page.tsx` | CSR | Administration | Admin only, holds the SSE stream open |

The four server-rendered pages (ISR and SSR) cannot use the member’s token, because it lives in the browser’s `localStorage`. That is why Listing, Account and Administration each have a small public endpoint for them. The helper that calls those endpoints is `frontend/src/lib/publicMarket.ts` and `frontend/src/lib/publicStats.ts`: passing `keepSeconds = 60` sets `next: { revalidate: 60 }` on the fetch (ISR), and `null` sets `cache: "no-store"` (SSR). If the service is down, they return `null` and the page shows a short message instead of crashing.

Each server page prints the time it was made at the bottom, which is the easiest way to see the difference: reload `/status` and the time changes every time, reload `/featured` and it stays the same for up to a minute.

### Environment variables

From `frontend/.env.example`:

- `NEXT_PUBLIC_MOCK_ACCOUNT`, `NEXT_PUBLIC_MOCK_LISTINGS`, `NEXT_PUBLIC_MOCK_OFFERS`, `NEXT_PUBLIC_MOCK_BALANCE`, `NEXT_PUBLIC_MOCK_DEAL`, `NEXT_PUBLIC_MOCK_NOTIFICATIONS`, `NEXT_PUBLIC_MOCK_ADMIN`: `false` means use the real service.
- `NEXT_PUBLIC_ACCOUNT_URL`, `NEXT_PUBLIC_LISTINGS_URL`, `NEXT_PUBLIC_OFFERS_URL`, `NEXT_PUBLIC_BALANCE_URL`, `NEXT_PUBLIC_DEAL_URL`, `NEXT_PUBLIC_NOTIFICATIONS_URL`, `NEXT_PUBLIC_ADMIN_URL`, `NEXT_PUBLIC_CHATTING_URL`: in production all of them point at the gateway.

Screenshots of every page are in the System architecture document (section “Running and testing”).

## Deployment

### Where Bidz is online

| Part | Platform | URL |
|---|---|---|
| Frontend | Vercel (root folder `frontend`) | {{SITE_URL}} |
| API gateway and the eight services | {{BACKEND_PLATFORM}} | {{GATEWAY_URL}} |
| Databases | MongoDB Atlas | one cluster, one database per service |

The services keep long-lived connections open: the chat’s WebSockets, the admin’s SSE stream and the notification long poll. Serverless functions are cut off after a short time, so the backend runs on long-running servers and only the frontend is on Vercel.

Every service is reached through the gateway’s routing table, so the public address list is short:

| Service | Reached at |
|---|---|
| Account | `{{GATEWAY_URL}}/auth/...`, `{{GATEWAY_URL}}/users/...` |
| Listing | `{{GATEWAY_URL}}/listings/...` |
| Offers | `{{GATEWAY_URL}}/offers/...` |
| Balance | `{{GATEWAY_URL}}/balance/...` |
| Deal | `{{GATEWAY_URL}}/deals/...`, `{{GATEWAY_URL}}/reviews` |
| Notification | `{{GATEWAY_URL}}/notifications/...` |
| Administration | `{{GATEWAY_URL}}/admin/...`, `{{GATEWAY_URL}}/reports`, `{{GATEWAY_URL}}/public/stats` |
| Chatting | `{{GATEWAY_URL}}/conversations/...`, `{{GATEWAY_URL}}/socket.io` (WebSocket) |
| Health of all eight | `{{GATEWAY_URL}}/health` |

For CORS, the gateway’s `FRONTEND_URL` can hold several addresses separated by commas (the local site and the Vercel site). The gateway strips any CORS headers the services add themselves, so it is the only place that decides which sites may call the API.

The backend can run in two ways. `render.yaml` puts all nine processes on Render. The other way is to run them on one computer and publish only the gateway through a Cloudflare quick tunnel, as described in `docs/RESTART_TUNNEL.md`.

### How the blueprint is set up

- Region `frankfurt`, plan `free`, runtime Node 24.12.0 (`NODE_VERSION`).
- Each service has `rootDir` set to its folder, builds with `npm install --include=dev && npm run build`, and starts with `npm run start:prod`.
- One environment group, `bidz-secrets`, holds the three secrets. Render asks for them once when the blueprint is first applied (`sync: false`), so they never sit in the repository.
- The non-secret addresses between services are written in the blueprint itself.
- Each service picks its own database name in code (`bidz-account`, `bidz-listing` and so on), so a single `MONGODB_URI` is enough for all of them.

### Environment variable names

Values are not listed here on purpose.

| Service | Variables |
|---|---|
| All backend services | `MONGODB_URI`, `JWT_SECRET`, `FRONTEND_URL`, `NODE_VERSION`, `PORT` (set by Render) |
| API gateway | `ACCOUNT_URL`, `LISTING_URL`, `OFFERS_URL`, `BALANCE_URL`, `DEAL_URL`, `NOTIFICATION_URL`, `ADMIN_URL`, `CHATTING_URL`, `RATE_LIMIT_PER_MINUTE` (no `MONGODB_URI`) |
| Account | `BALANCE_SERVICE_URL` |
| Listing | `ACCOUNT_SERVICE_URL` |
| Offers | `WEBHOOK_SECRET`, `LISTING_SERVICE_URL`, `BALANCE_SERVICE_URL`, `NOTIFICATION_SERVICE_URL`, `DEAL_SERVICE_URL`, `CHATTING_SERVICE_URL` |
| Balance | none extra |
| Deal | `WEBHOOK_SECRET`, `OFFERS_SERVICE_URL`, `BALANCE_SERVICE_URL`, `NOTIFICATION_SERVICE_URL`, `ACCOUNT_SERVICE_URL`, `LISTING_SERVICE_URL` |
| Notification | none extra |
| Administration | `ACCOUNT_SERVICE_URL`, `LISTING_SERVICE_URL`, `OFFERS_SERVICE_URL`, `DEAL_SERVICE_URL`, `NOTIFICATION_SERVICE_URL`, `FAKE_ACCOUNTS`, `FAKE_LISTINGS`, `FAKE_OFFERS`, `FAKE_DEALS`, `FAKE_NOTIFICATIONS` (all `"false"` in production) |
| Chatting | none extra |
| Frontend (Vercel) | `NEXT_PUBLIC_MOCK_ACCOUNT`, `NEXT_PUBLIC_MOCK_LISTINGS`, `NEXT_PUBLIC_MOCK_OFFERS`, `NEXT_PUBLIC_MOCK_BALANCE`, `NEXT_PUBLIC_MOCK_DEAL`, `NEXT_PUBLIC_MOCK_NOTIFICATIONS`, `NEXT_PUBLIC_MOCK_ADMIN` (all `false`), and `NEXT_PUBLIC_ACCOUNT_URL`, `NEXT_PUBLIC_LISTINGS_URL`, `NEXT_PUBLIC_OFFERS_URL`, `NEXT_PUBLIC_BALANCE_URL`, `NEXT_PUBLIC_DEAL_URL`, `NEXT_PUBLIC_NOTIFICATIONS_URL`, `NEXT_PUBLIC_ADMIN_URL`, `NEXT_PUBLIC_CHATTING_URL` (all set to the gateway address) |

`JWT_SECRET` must be the same in every service and the gateway. `WEBHOOK_SECRET` is shared only by Offers and Deal.

### Deploying the blueprint from scratch

1.  MongoDB Atlas: create a free cluster and a database user, allow access from anywhere (`0.0.0.0/0`, Render’s free plan has no fixed IP), and copy the connection string.
2.  Render: New, then Blueprint, then pick this repository. Fill in `MONGODB_URI`, `JWT_SECRET` (any random string of 32 characters or more) and `WEBHOOK_SECRET`. Render creates the nine services.
3.  Vercel: import the repository with the root directory set to `frontend`. Add the `NEXT_PUBLIC_*` variables, then deploy.
4.  Set `FRONTEND_URL` in `render.yaml` to the Vercel address (it is used for CORS) and push.
5.  Open `/health` on the gateway and check that all eight services say `up`.
6.  To get an admin account, sign up normally, then in Atlas set `role` to `"admin"` on that user in `bidz-account.users`, and sign in again.

## Running and testing locally

### What you need

- Node.js 22 or newer (Render uses 24, and the Administration tests need 24.9 or newer).
- MongoDB. Either a local server on `mongodb://localhost:27017`, a Docker container (`docker run -d -p 27017:27017 mongo:7`), or a MongoDB Atlas connection string.

### Setting up each service

Every service folder has a `.env.example`. Copy it to `.env` in the same folder and fill it in:

- `MONGODB_URI`: `mongodb://localhost:27017` works for all of them, since each service picks its own database name.
- `JWT_SECRET`: the same value in every service and in the gateway.
- `WEBHOOK_SECRET`: the same value in Offers and Deal.
- In Administration, set every `FAKE_*` flag to `false` to use the real services.

For the frontend, copy `frontend/.env.example` to `frontend/.env.local`, set every `NEXT_PUBLIC_MOCK_*` to `false`, and point every `NEXT_PUBLIC_*_URL` at the gateway, `http://localhost:8080`.

Then install once in each folder:

    for d in api-gateway *-service frontend; do (cd $d && npm install); done

### Starting everything

On Windows, from the project root:

    powershell -ExecutionPolicy Bypass -File scripts/start-all.ps1

It starts the eight services, the gateway and the frontend in hidden windows and writes their logs to `%TEMP%`. `scripts/stop-all.ps1` stops them again.

On any system, `node tools/bidz.mjs install`, `env`, `build` and `start` do the same with one command each.

| Part | Port |
|---|---|
| Frontend | 3000 |
| Account | 3001 |
| Listing | 3002 |
| Offers | 3003 |
| Balance | 3004 |
| Deal | 3005 |
| Notification | 3006 |
| Administration | 3007 |
| Chatting | 3008 |
| API gateway | 8080 |

After about 30 seconds, open http://localhost:8080/health. Every service should say `up`. Then open http://localhost:3000.

To make yourself an admin, sign up, then run this once and sign in again:

    mongosh bidz-account --eval 'db.users.updateOne({ email: "you@example.com" }, { $set: { role: "admin" } })'

### Testing

#### The end-to-end script

`scripts/e2e-services.js` walks through the whole marketplace against the running services: two members sign up, one lists an item, the other places offers, the seller accepts, they chat over a real Socket.IO connection, both confirm the deal, and they rate each other. Along the way it checks the error cases: offering on your own listing, a second pending offer, running out of credits, strangers reading a chat, rating before completion, an unsigned webhook, internal routes called by a member, and so on.

    node scripts/e2e-services.js                              # each service directly
    GATEWAY=http://localhost:8080 node scripts/e2e-services.js  # everything through the gateway

On {{TEST_DATE}} it was run against this code with MongoDB. Direct calls passed {{E2E_DIRECT}} checks, and through the gateway it passed {{E2E_GATEWAY}} (the extra eight check the gateway’s own rules, such as blocked internal paths and the public health page). The last lines look like this:

    PASS WEBHOOK: offer became completed
    PASS listing is marked SOLD after both confirm
    PASS rival pending offer closed + refunded (9 -> 10)
    PASS bonus +2 each (buyer 14->16)
    ...
    PASS GATEWAY: /health public

    {{E2E_GATEWAY_LAST_LINE}}

#### Service tests

- Administration: `npm run test:e2e` in `adminstration-service`. These use fake clients and a fake report model, so they run without MongoDB or the other services.
<!-- RACE-SAFE: if the race-safe upgrade was applied, add: "- Offers and Chatting: `npm run test:e2e` in each folder. They need a MongoDB on localhost:27017 and use a throwaway database." -->

#### Testing by hand

A short tour that touches every service:

1.  Sign up as a seller, then sign up again in a private window as a buyer. Both start with 10 credits (Account and Balance).
2.  As the seller, create a listing on Create Listing (Listing).
3.  As the buyer, find it on Market, open it, ask a question, then place an offer. Credits drop to 9 (Offers and Balance). The seller’s bell goes up without a refresh (Notification, long polling).
4.  As the seller, answer the question, then accept the offer on Offers, Received.
5.  Both open Chatting and send a few messages. They appear on the other screen straight away (Chatting, WebSockets).
6.  Both confirm on Deals. The deal completes, the listing shows as sold, and each side gets +2 credits (Deal, webhook to Offers).
7.  Both rate each other. The rating shows on `/members/<id>` (Deal to Account, SSR page).
8.  Sign in as an admin, open Administration, Live Traffic, and repeat any step above in another window. Each action appears as it happens (Administration, SSE).

### Screenshots

All taken from the local run described above, with real data in MongoDB and every call going through the gateway.

| Screen | Service | Rendering |
|---|---|---|
| Sign in | Account | CSR |
| Market | Listing | CSR |
| Listing details | Listing, Offers | CSR |
| Create listing | Listing | CSR |
| My listings | Listing | CSR |
| Offers sent | Offers | CSR |
| Offers received | Offers | CSR |
| Balance and history | Balance | CSR |
| Notifications | Notification | CSR |
| Chat, message arriving live | Chatting | CSR, WebSockets |
| Deals | Deal | CSR |
| Account | Account | CSR |
| Administration, reports and listings | Administration | CSR |
| Administration, statistics | Administration | CSR |
| Administration, live traffic | Administration | CSR, SSE |
| Bell before and after a decline in another browser | Notification | Long polling |
| Featured | Listing | ISR |
| Categories | Listing | SSG |
| Member profile | Account, Listing | SSR |
| Community | Administration | ISR |
| Platform status | Administration | SSR |
| Moderation rules | none | SSG |
| Gateway health | API gateway | |

### Screenshot gallery

![Sign in](screenshots/sign-in.png)

![Market](screenshots/market.png)

![Listing details](screenshots/listing-details.png)

![Create listing](screenshots/create-listing.png)

![My listings](screenshots/my-listings.png)

![Offers sent](screenshots/offers-sent.png)

![Offers received](screenshots/offers-received.png)

![Balance and history](screenshots/balance.png)

![Notifications](screenshots/notifications.png)

![Chat, message arriving live](screenshots/chat-live.png)

![Deals](screenshots/deals.png)

![Account](screenshots/account.png)

![Administration, reports and listings](screenshots/admin-listings.png)

![Administration, statistics](screenshots/admin-stats.png)

![Administration, live traffic](screenshots/admin-traffic.png)

![Bell before](screenshots/bell-before.png)

![After](screenshots/bell-after.png)

![Featured](screenshots/featured.png)

![Categories](screenshots/categories.png)

![Member profile](screenshots/member.png)

![Community](screenshots/community.png)

![Platform status](screenshots/status.png)

![Moderation rules](screenshots/moderation-rules.png)

![Gateway health](screenshots/gateway-health.png)
