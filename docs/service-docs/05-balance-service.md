# Balance service

Bidz, CS425 team project

Folder: `balance-service` · Port 3004 · Database `bidz-balance`

## Purpose

Balance keeps each member’s credits and a history of every change. Members only ever do two things here directly: look at their balance and history, and add a pack of 5, 10 or 25 credits (simulated, there is no payment). Everything else is done by other services: Account grants the welcome credits, Offers spends and refunds the offer stake, and Deal pays the completion bonus.

The one rule that matters most is that credits never go below zero, even when two offers are placed at the same moment.

## Architecture

```mermaid
flowchart LR
  F[Next.js frontend] --> G[API gateway] --> S[Balance service]
  A["Account (teammate)"] -->|"internal/grant (10 on sign-up)"| S
  O["Offers (teammate)"] -->|"internal/spend, internal/refund"| S
  D[Deal] -->|"internal/earn (+2 each side)"| S
  S --- DB[("bidz-balance<br/>wallets, ledgerentries")]
```

## Endpoints

| Method | Path | Who can call it | Purpose |
|---|---|---|---|
| GET | `/balance/me` | signed-in member | My credits |
| GET | `/balance/ledger` | signed-in member | My history, newest first |
| POST | `/balance/top-up` | signed-in member | Add 5, 10 or 25 credits |
| POST | `/balance/internal/grant` | service token | Add credits (welcome bonus) |
| POST | `/balance/internal/spend` | service token | Take credits. 402 if there are not enough |
| POST | `/balance/internal/refund` | service token | Give back a stake |
| POST | `/balance/internal/earn` | service token | Deal completion bonus |

    GET /balance/me
    Authorization: Bearer <token>
    { "credits": 8 }
    GET /balance/ledger
    [
      { "id": "6b28d3d71ad304c3fca8567e", "type": "spend", "delta": -1, "label": "Offer stake: Technics SL-1200 turntable", "createdAt": "2026-12-21T07:23:03.626Z" },
      { "id": "6b28d3d71ad304c3fca8567d", "type": "spend", "delta": -1, "label": "Offer stake: Leica M3 with 50mm Summicron", "createdAt": "2026-12-21T07:23:03.584Z" },
      { "id": "6b28d3d71ad304c3fca8567a", "type": "grant", "delta": 10, "label": "Welcome member allocation", "createdAt": "2026-12-21T07:23:03.352Z" }
    ]
    POST /balance/top-up
    { "amount": 5 }
    { "credits": 13 }

Any other amount gives `400 { "message": ["Choose a pack of 5, 10 or 25 credits."] }`.

Internal spend (Offers, service token):

    POST /balance/internal/spend
    { "userId": "6b28d3d7555bc0c6fd125db2", "amount": 1, "label": "Offer stake: Leica M3 with 50mm Summicron" }

Returns `{ "credits": 9 }`, or `402 { "message": "You do not have enough credits. Add balance first." }`. A member token on any `internal` route gets 403, and through the gateway it gets 404 because the gateway hides those paths.

## Database

Defined in `balance-service/src/balance/balance.schema.ts`.

`wallets`, one document per member

| Field | Type | Notes |
|---|---|---|
| `userId` | string | required, unique |
| `credits` | number | default 0, minimum 0 |

`ledgerentries`, one document per change

| Field | Type | Notes |
|---|---|---|
| `userId` | string | required, indexed |
| `type` | `grant`, `spend`, `refund` or `earn` | |
| `delta` | number | Positive for gains, negative for spends |
| `label` | string | What the member sees in the history |
| `createdAt` | Date | |

Spending uses a single `findOneAndUpdate({ userId, credits: { $gte: amount } }, { $inc: { credits: -amount } })`. The check and the change happen in one database step, so two offers placed at the same time cannot both spend the last credit. Gains use an upsert, so a wallet is created the first time someone receives credits.

## Real-time feature

Balance has no real-time feature of its own. The credit count in the header is refreshed when the notification long poll (see the Notification service document) reports news, because a new notification usually means credits moved.

## Next.js pages that use this service

| Page | Rendering | Why |
|---|---|---|
| `/balance` | CSR | Private numbers, and the top-up buttons update the page in place |
| Header credit badge | CSR | Part of the client layout |

## NestJS building blocks

| Building block | Where | What it does |
|---|---|---|
| Module | `balance-service/src/app.module.ts`, `balance-service/src/balance/balance.module.ts`, `balance-service/src/auth/auth.module.ts` | |
| Controller | `balance-service/src/balance/balance.controller.ts` | |
| Service | `balance-service/src/balance/balance.service.ts` | The atomic spend and the ledger |
| DTO | `balance-service/src/balance/dto/top-up.dto.ts`, `balance-service/src/balance/dto/internal-change.dto.ts` | |
| Pipe | Global `ValidationPipe` in `balance-service/src/main.ts` | |
| Guard | `balance-service/src/auth/jwt-auth.guard.ts`, `balance-service/src/auth/service.guard.ts` | Every `internal/*` route needs a service token |
| Interceptor | none yet | |

## Integration

Balance never calls anyone. It is called by Account (grant on sign-up), Offers (spend on place, refund on decline, withdraw, or when another buyer wins the item) and Deal (earn when a deal completes).

## Deployment

Online, the service runs on {{BACKEND_PLATFORM}}, and the public reaches it only through the gateway at {{GATEWAY_URL}} under `/balance`. The frontend that calls it is on Vercel at {{SITE_URL}}. Locally it listens on port 3004. The Render blueprint (`render.yaml`) defines it as `bidz-cs425x7-balance`. See the System architecture document (section “Deployment”).

Environment variables: `PORT`, `MONGODB_URI`, `JWT_SECRET`, `FRONTEND_URL`.

## Running and testing

See the System architecture document (section “Running and testing”). Screenshot: balance page.

The end-to-end script checks the 10 welcome credits, refuses a top-up of 7, refuses an internal grant from a member, and follows the balance through stake, refund and bonus.

## Screenshots

![Balance page](screenshots/balance.png)
