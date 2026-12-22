# Bidz: architecture, services and how to run

## Overview

```
Browser (Next.js, :3000) ──HTTP / WebSocket / SSE──► API Gateway (:8080) ──► services
```

The frontend only knows the gateway. The gateway forwards by URL prefix, checks the JWT early,
blocks internal paths, limits requests per minute and reports `/health`.

| Service | Port | Database | Purpose | Calls (backend to backend) |
|---|---|---|---|---|
| API gateway | 8080 | none | single entry point | all services |
| Account (also the Authentication service) | 3001 | `bidz-account` | sign up, sign in, members, JWT | Balance (welcome credits) |
| Listing | 3002 | `bidz-listing` | create, browse, manage listings, Q&A | Account (author name) |
| Offers | 3003 | `bidz-offers` | place, withdraw, accept, decline | Listing, Balance, Notification, Deal, Chatting |
| Balance | 3004 | `bidz-balance` | credits, ledger | none |
| Deal | 3005 | `bidz-deal` | confirm deals, reviews | Offers (webhook), Listing, Balance, Notification, Account |
| Notification | 3006 | `bidz-notification` | in-app notifications | none |
| Administration | 3007 | `bidz-admin` | reports, moderation, statistics | Account, Listing, Offers, Deal, Notification |
| Chatting | 3008 | `bidz-chatting` | conversations and messages | none |

Build order (each service only depends on the ones above it): Balance and Notification, then Account and
Listing, then Offers, then Deal, then Chatting and Administration, then the gateway.

## Service-to-service security

Calls between services use a short-lived JWT with `role = service`, signed with the shared `JWT_SECRET`
(`src/auth/service-client.ts`). Internal endpoints (`/balance/internal/*`, `/deals/internal`,
`/conversations/internal`, `/notifications` POST, `/users/:id/rating`, `/listings/:id/offer-placed`, `/listings/:id/mark-sold`) accept
only role `service` or `admin` (`ServiceGuard`). The gateway also hides `/internal`, `/webhooks/`,
`/offer-placed` and `/mark-sold` from the outside.

## Real-time features (one method per service)

| Method | Where | Event flow | How to test |
|---|---|---|---|
| WebSockets | Chatting (`chat.gateway.ts`) | client connects with `auth.token`; `message:send` is saved, `message:new` is pushed to both members | `node scripts/e2e-services.js` or open `/chatting` in two browsers |
| Long polling | Notification (`GET /notifications/unread-count/wait?known=N`) | the request waits until the unread number differs from N, or 25 seconds | the bell in the header updates at once when an offer is accepted |
| Webhook | Deal to Offers (`POST /offers/webhooks/deal-completed`) | when both sides confirm, Deal sends a body signed with HMAC-SHA256 in `x-signature`; Offers verifies it and sets the offer to `completed` | confirm a deal as both sides, then check the offer status |
| SSE | Administration (`GET /admin/traffic/stream`) | live request traffic | open Administration, Traffic panel |

## Next.js rendering methods

| Page | Method | Why |
|---|---|---|
| `/browse`, `/listings`, `/listings/[id]`, `/create`, `/offers`, `/deals`, `/balance`, `/chatting`, `/auth`, `/account` | CSR | need the signed-in member's token, which only the browser has |
| `/featured` | ISR (`revalidate = 60`) | same list for everyone, fresh enough once a minute |
| `/members/[id]` | SSR (`force-dynamic`) | depends on the id and on a rating that changes |
| `/categories`, `/moderation-rules` | SSG (`force-static`) | text that never changes between visitors |
| `/community` | ISR | public statistics |
| `/status` | SSR | must show the situation right now |

## Run it locally

1. Each service folder: `npm install`, copy `.env.example` to `.env` and fill the values (same `JWT_SECRET` everywhere,
   a different database name per service).
2. `frontend/.env.local`: all `NEXT_PUBLIC_MOCK_*=false` and all `NEXT_PUBLIC_*_URL=http://localhost:8080`.
3. `powershell -ExecutionPolicy Bypass -File scripts/start-all.ps1`, then open http://localhost:3000.
4. Check everything: `node scripts/e2e-services.js` (direct) or `GATEWAY=http://localhost:8080 node scripts/e2e-services.js`.
5. To make an admin, set `role` to `admin` on a user in the `bidz-account` database, then sign in again.
