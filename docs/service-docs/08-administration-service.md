# Administration service

Bidz, CS425 team project

Folder: `adminstration-service` (the folder name has a typo we kept so links and the Render blueprint stay valid) · Port 3007 · Database `bidz-admin`

## Purpose

Administration is the moderation side of Bidz. Any member can report a listing. Admins see the open reports, dismiss them or remove the listing, restore a listing removed by mistake, suspend and reinstate members, and look at statistics for the whole platform. It also serves two things that need no sign-in: public totals for the Community and Status pages, and a live stream of important requests for the admin’s Live Traffic tab.

The only data this service stores itself is the reports. Members, listings, offers and deals belong to their own services, and Administration asks for them over HTTP every time.

## Architecture

```mermaid
flowchart LR
  P["Next.js ISR /community<br/>and SSR /status"] -->|"GET /public/stats"| G[API gateway]
  U["Next.js /administration"] --> G
  G --> S[Administration service]
  G -.->|"critical requests<br/>POST /admin/traffic/ingest"| S
  S ==>|"SSE /admin/traffic/stream"| U
  S --- DB[("bidz-admin<br/>reports")]
  S -->|"GET /users/all, PATCH /users/:id/status"| A["Account (teammate)"]
  S -->|"GET /listings/all, GET and PATCH /listings/:id"| L["Listing (teammate)"]
  S -->|"GET /offers/all"| O["Offers (teammate)"]
  S -->|"GET /deals/all"| D["Deal (teammate)"]
  S -->|"POST /notifications"| N["Notification (teammate)"]
```

## Endpoints

| Method | Path | Who can call it | Purpose |
|---|---|---|---|
| GET | `/` | anyone | Status check, `{ service, status }` |
| POST | `/reports` | signed-in member | Report a listing |
| GET | `/admin/reports` | admin | Open reports, newest first |
| POST | `/admin/reports/:id/dismiss` | admin | Close a report without action |
| GET | `/admin/listings` | admin | Every listing in any status |
| POST | `/admin/listings/:id/remove` | admin | Remove, close its reports as `actioned`, tell the seller |
| POST | `/admin/listings/:id/restore` | admin | Put a removed listing back |
| GET | `/admin/users` | admin | Every member |
| POST | `/admin/users/:id/suspend` | admin | Suspend. An admin cannot be suspended (400) |
| POST | `/admin/users/:id/reinstate` | admin | Let a suspended member sign in again |
| GET | `/admin/stats` | admin | Counts across all services |
| GET | `/admin/traffic` | admin | The last 50 recorded requests |
| GET | `/admin/traffic/stream` | admin | SSE stream of requests as they happen |
| POST | `/admin/traffic/ingest` | service token | The gateway reports one critical request |
| GET | `/public/stats` | anyone | Members, active listings and completed deals |

Report a listing:

    POST /reports
    Authorization: Bearer <member token>
    { "listingId": "6b28d3d7cad4b3e93432dca7", "reason": "The photo does not match the description." }
    { "_id": "6b28d3d87e3b36d77bfe3a53", "listingId": "6b28d3d7cad4b3e93432dca7", "reporterId": "6b28d3d7555bc0c6fd125db2", "reason": "The photo does not match the description.", "status": "open", "createdAt": "2026-12-21T07:23:04.211Z" }

Reporting the same listing again while the first report is open gives `409 { "message": "You already reported this listing." }`. An unknown listing gives 404.

Statistics:

    GET /admin/stats
    Authorization: Bearer <admin token>
    { "users": 3, "suspendedUsers": 0, "activeListings": 4, "soldListings": 0, "removedListings": 0, "offers": 2, "pendingOffers": 1, "deals": 1, "completedDeals": 0, "openReports": 1 }

Remove a listing:

    POST /admin/listings/6b28d3d7cad4b3e93432dca7/remove

Returns the listing with `"status": "removed"`. Removing it again is a 409 (“This listing is already removed.”), and restoring a listing that is not removed is a 409 too.

Public totals:

    GET /public/stats
    { "members": 2, "activeListings": 4, "completedDeals": 0, "updatedAt": "2026-12-21T07:29:02.957Z" }

A member token on any `/admin/...` route gets `403 { "message": "Admins only." }`. If a service Administration depends on is down, the answer is 503 with a sentence that names that service.

## Database

One collection, `reports`, defined in `adminstration-service/src/reports/report.schema.ts`.

| Field | Type | Notes |
|---|---|---|
| `_id` | ObjectId | |
| `listingId` | string | required |
| `reporterId` | string | required, the member who reported |
| `reason` | string | required, trimmed |
| `status` | `open`, `dismissed` or `actioned` | default `open` |
| `createdAt` | Date | |

The live traffic is kept in memory (the last 50 events), not in MongoDB. It is a view of what is happening now, and keeping it after a restart would not help anyone.

## Real-time feature: Server-Sent Events

Method: SSE, with Nest’s `@Sse()` decorator.

Why this method. Live Traffic only flows one way, from the server to the admin’s screen, and it can be busy: every sign-in, credit change, refused request and server error. SSE is made for exactly that. It is a normal HTTP response that never ends, the server writes events into it, and it reconnects easily. WebSockets would add a two-way channel that is never used. Polling would either miss bursts or ask far too often.

Where the events come from:

1.  The API gateway sees every request in the system. Its `api-gateway/src/traffic-reporter.ts` decides whether a finished request is worth showing (errors, 401 and 403, 429, blocked internal paths, sign-ins, credit changes, offer and deal actions, reports, admin actions) and attaches a reason. Plain browsing is skipped so the screen is not flooded.
2.  It posts the event to `POST /admin/traffic/ingest` with a one-minute service token. This is fire-and-forget with a 3-second timeout, so it never slows the real request.
3.  Requests that hit Administration directly (not through the gateway) are recorded by `adminstration-service/src/traffic/traffic.middleware.ts`. It is a middleware rather than an interceptor on purpose: middleware runs before guards, so it also sees requests that a guard refuses.
4.  `TrafficService` (`adminstration-service/src/traffic/traffic.service.ts`) keeps the last 50 events and pushes each new one into an RxJS `Subject`.
5.  `GET /admin/traffic/stream` returns an `Observable<MessageEvent>`. A new subscriber first gets the recent events, so the page is not empty, then every new one. A `ping` event every 20 seconds keeps proxies from closing a quiet connection.

Event flow:

```mermaid
sequenceDiagram
  participant M as Member's browser
  participant G as API gateway
  participant S as Some service
  participant A as Administration
  participant X as Admin's browser
  X->>G: GET /admin/traffic/stream (Bearer admin token)
  G->>A: forwarded
  A-->>X: event: request (recent 50)
  M->>G: POST /balance/top-up
  G->>S: forwarded
  S-->>G: 200
  G-->>M: 200
  G->>A: POST /admin/traffic/ingest, reason "Credits changed"
  A-->>X: event: request (POST /balance/top-up, 200)
  Note over A,X: every 20 s, event: ping
```

On the frontend, `frontend/src/components/admin/TrafficPanel.tsx` reads the stream with `fetch` and a `ReadableStream` reader instead of `EventSource`, because `EventSource` cannot send the `Authorization` header and we did not want the admin token in the URL. It parses each `event:` / `data:` block, puts the newest request on top, and reconnects after a short pause if the stream drops.

How to test it:

1.  Sign in as an admin, open Administration, and click the Live Traffic tab. The dot next to “Live” turns green.

2.  In another browser, sign in as a member and add 5 credits on `/balance`. A row “POST /balance/top-up · balance · Credits changed · 200” appears at the top within a second.

3.  Try something that should be refused, such as opening `http://localhost:8080/balance/internal/grant` or calling `/listings/mine` without a token. Rows for “Blocked internal path” and “Access refused” appear.

4.  From the command line you can watch the raw stream:

```
curl -N -H "Authorization: Bearer $ADMIN" http://localhost:8080/admin/traffic/stream
```

## Next.js pages that use this service

| Page | Rendering | Why |
|---|---|---|
| `/administration` | CSR | Admin only, needs the token, and holds the SSE stream open |
| `/community` | ISR, 60 seconds | Public totals, same for everyone, fine if up to a minute old |
| `/status` | SSR | Must say whether the platform is up right now, so it checks on every request |
| `/moderation-rules` | SSG | Plain text that never changes, built once |

More detail is in the System architecture document (section “Next.js frontend and rendering methods”).

## NestJS building blocks

| Building block | Where | What it does |
|---|---|---|
| Module | `adminstration-service/src/app.module.ts` and one module per feature: `reports` (`adminstration-service/src/reports/reports.module.ts`), `admin-listings` (`adminstration-service/src/admin-listings/admin-listings.module.ts`), `admin-users` (`adminstration-service/src/admin-users/admin-users.module.ts`), `stats` (`adminstration-service/src/stats/stats.module.ts`), `public-stats` (`adminstration-service/src/public-stats/public-stats.module.ts`), `traffic` (`adminstration-service/src/traffic/traffic.module.ts`), `clients` (`adminstration-service/src/clients/clients.module.ts`), `auth` (`adminstration-service/src/auth/auth.module.ts`) | `ClientsModule` picks a real HTTP client or an in-memory fake for each other service, based on `FAKE_*` flags |
| Controller | `adminstration-service/src/app.controller.ts`, `adminstration-service/src/reports/reports.controller.ts`, `adminstration-service/src/admin-listings/admin-listings.controller.ts`, `adminstration-service/src/admin-users/admin-users.controller.ts`, `adminstration-service/src/stats/stats.controller.ts`, `adminstration-service/src/public-stats/public-stats.controller.ts`, `adminstration-service/src/traffic/traffic.controller.ts`, `adminstration-service/src/traffic/traffic-ingest.controller.ts` | |
| Service | `reports.service.ts`, `admin-listings.service.ts`, `admin-users.service.ts`, `stats.service.ts`, `public-stats.service.ts`, `traffic.service.ts`, plus the clients in `adminstration-service/src/clients` | `PublicStatsService` keeps its answer for 30 seconds and signs its own short admin token, since a visitor has none |
| DTO | `adminstration-service/src/reports/dto/create-report.dto.ts`, `adminstration-service/src/traffic/dto/ingest-traffic.dto.ts` | The report DTO trims both fields with `@Transform` before validating |
| Pipe | `adminstration-service/src/reports/pipes/parse-report-id.pipe.ts`, and `ValidationPipe` set on the report body and the ingest route | `ParseReportIdPipe` answers 404 for an id that is not a valid ObjectId |
| Guard | `adminstration-service/src/auth/jwt-auth.guard.ts`, `adminstration-service/src/auth/admin.guard.ts`, `adminstration-service/src/auth/service.guard.ts` | |
| Interceptor | `adminstration-service/src/common/response-time.interceptor.ts`, registered globally as `APP_INTERCEPTOR` | Adds `X-Response-Time: 12ms` to every answer, including errors. It skips SSE responses, whose headers are already sent |
| Middleware | `adminstration-service/src/traffic/traffic.middleware.ts` | Logs each request and records direct traffic |

## Integration

Administration integrates with five teammate services, more than any other except Offers. When it acts on behalf of an admin it forwards the admin’s own token, so the other service applies its own admin checks. The list of calls each teammate had to add for this is in `WHAT-ADMIN-NEEDS-FROM-OTHER-SERVICES.md`.

| Feature | Calls |
|---|---|
| Report a listing | Listing `GET /listings/:id` (does it exist) |
| Manage listings | Listing `GET /listings/all`, `PATCH /listings/:id { status }`. Notification to the seller on removal |
| Manage users | Account `GET /users/all`, `PATCH /users/:id/status` |
| Statistics | Account, Listing, Offers (`GET /offers/all`) and Deal (`GET /deals/all`), counted here |
| Live traffic | Receives events from the API gateway |

While teammates were still building their services, each client had a fake version with the same data as the frontend mock. Setting `FAKE_ACCOUNTS=false` and so on switches to the real service with no code change. The tests still use the fakes, so they run without MongoDB.

## Deployment

Online, the service runs on {{BACKEND_PLATFORM}}, and the public reaches it only through the gateway at {{GATEWAY_URL}} under `/admin, /reports, /public`. The frontend that calls it is on Vercel at {{SITE_URL}}. Locally it listens on port 3007. The Render blueprint (`render.yaml`) defines it as `bidz-cs425x7-administration`. See the System architecture document (section “Deployment”).

Environment variables: `PORT`, `MONGODB_URI`, `JWT_SECRET`, `FRONTEND_URL`, `ACCOUNT_SERVICE_URL`, `LISTING_SERVICE_URL`, `OFFERS_SERVICE_URL`, `DEAL_SERVICE_URL`, `NOTIFICATION_SERVICE_URL`, `FAKE_ACCOUNTS`, `FAKE_LISTINGS`, `FAKE_OFFERS`, `FAKE_DEALS`, `FAKE_NOTIFICATIONS`.

## Running and testing

See the System architecture document (section “Running and testing”). Screenshots: manage listings with an open report, statistics, live traffic over SSE, community (ISR), status (SSR), moderation rules (SSG).

`npm run test:e2e` in the service folder runs its own end-to-end tests (reports, listings, users, stats, public stats, traffic and the response-time header) against the fake clients. They need Node 24.9 or newer.

## Screenshots

![Manage listings with an open report](screenshots/admin-listings.png)

![Statistics](screenshots/admin-stats.png)

![Live traffic over SSE](screenshots/admin-traffic.png)

![Community (ISR)](screenshots/community.png)

![Status (SSR)](screenshots/status.png)

![Moderation rules (SSG)](screenshots/moderation-rules.png)
