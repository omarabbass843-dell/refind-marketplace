# Deal service

Bidz, CS425 team project

Folder: `deal-service` · Port 3005 · Database `bidz-deal`

## Purpose

A deal is what an accepted offer turns into. Bidz does not handle payment or delivery, so the only proof that the item changed hands is that both people say so. Each side confirms their part on the Deals page. When both have confirmed, the deal is completed: the listing is marked sold, the offer is marked completed, and each side earns two credits.

After that, and only after that, each side can rate the other once from 1 to 5. Waiting for completion stops people from rating strangers they never traded with.

## Architecture

```mermaid
flowchart LR
  F[Next.js frontend] --> G[API gateway] --> S[Deal service]
  M["Administration (teammate)"] -->|"GET /deals/all"| S
  S --- DB[("bidz-deal<br/>deals, reviews")]
  O["Offers (teammate)"] -->|"POST /deals/internal"| S
  S ==>|signed webhook| O
  S -->|"POST /listings/:id/mark-sold"| L["Listing (teammate)"]
  S -->|"POST /balance/internal/earn"| B[Balance]
  S -->|"PATCH /users/:id/rating"| A["Account (teammate)"]
  S -->|"POST /notifications"| N["Notification (teammate)"]
```

## Endpoints

| Method | Path | Who can call it | Purpose |
|---|---|---|---|
| GET | `/deals` | signed-in member | Deals where I am the buyer or the seller, newest first |
| POST | `/deals/:id/confirm` | the buyer or seller | Confirm my side |
| POST | `/deals/:id/reviews` | the buyer or seller, after completion | Rate the other side |
| GET | `/reviews?revieweeId=` | signed-in member | Reviews a member received, newest first |
| GET | `/deals/all` | admin | Every deal (Administration statistics) |
| POST | `/deals/internal` | service token | Create a deal for an accepted offer (Offers calls it) |

    GET /deals
    Authorization: Bearer <token>
    [
      {
        "id": "6b28d3d727a85cd508fa4cdd",
        "offerId": "6b28d3d77ff5fe4ef3a3798c",
        "listingId": "6b28d3d7cad4b3e93432dca6",
        "buyerId": "6b28d3d7555bc0c6fd125db2",
        "sellerId": "6b28d3d7555bc0c6fd125db3",
        "amountCents": 132000,
        "status": "accepted",
        "buyerConfirmed": false,
        "sellerConfirmed": false,
        "buyerRated": false,
        "sellerRated": false,
        "createdAt": "2026-12-21T07:23:03.650Z",
        "completedAt": null
      }
    ]
    POST /deals/6b28d3d727a85cd508fa4cdd/confirm

After the buyer confirms, the answer has `"buyerConfirmed": true` and the seller gets a notification asking them to confirm too. After the second confirmation it has `"status": "completed"` and a `completedAt` time. Confirming a completed deal again gives `409 { "message": "This deal is already completed." }`.

    POST /deals/6b28d3d727a85cd508fa4cdd/reviews
    { "rating": 5, "comment": "Punctual and clear communication." }

Returns the deal with `buyerRated` or `sellerRated` set. Rating before completion is a 409 (“You can rate the other side after the deal is completed.”), rating twice is a 409, and a rating of 6 is a 400.

    GET /reviews?revieweeId=6b28d3d7555bc0c6fd125db3
    [
      { "id": "6b28d4ac9f1e2b7c3d5a8e10", "dealId": "6b28d3d727a85cd508fa4cdd", "reviewerId": "6b28d3d7555bc0c6fd125db2", "revieweeId": "6b28d3d7555bc0c6fd125db3", "rating": 5, "comment": "Punctual and clear communication.", "listingTitle": "Leica M3 with 50mm Summicron", "createdAt": "2026-12-21T07:40:12.004Z" }
    ]

## Database

Defined in `deal-service/src/deals/deal.schema.ts`.

`deals`

| Field | Type | Notes |
|---|---|---|
| `_id` | ObjectId | Sent as `id` |
| `offerId` | string | required, unique, so one offer can never make two deals |
| `listingId`, `buyerId`, `sellerId` | string | `buyerId` and `sellerId` are indexed |
| `amountCents` | number | |
| `listingTitle` | string | For notifications and reviews |
| `status` | `accepted` or `completed` | default `accepted` |
| `buyerConfirmed`, `sellerConfirmed` | boolean | default false |
| `buyerRated`, `sellerRated` | boolean | default false |
| `completedAt` | Date or null | |
| `createdAt` | Date | |

`reviews`

| Field | Type | Notes |
|---|---|---|
| `dealId` | string | indexed |
| `reviewerId` | string | |
| `revieweeId` | string | indexed |
| `rating` | number | 1 to 5 |
| `comment` | string | “No comment.” when left empty |
| `listingTitle` | string | |
| `createdAt` | Date | |

## Real-time feature: webhooks

Method: webhooks, server to server.

Why this method. When a deal completes, the Offers service has to find out right away so it can mark the offer completed and give the losing bidders their credits back. The browser is not involved at all, so WebSockets, SSE or polling from a page would be the wrong tool. Offers could poll Deal every few seconds asking “anything finished?”, but that wastes requests nearly all the time and still leaves a delay. A webhook turns it around: Deal tells Offers the moment it happens, with one HTTP POST.

Since anyone who finds the URL could post to it, the webhook is signed:

1.  Deal builds the body `{"offerId":"..."}`.
2.  It computes `HMAC-SHA256(body, WEBHOOK_SECRET)` and sends it in the `x-signature` header. Only Deal and Offers know `WEBHOOK_SECRET`.
3.  Offers recomputes the HMAC over the raw bytes it received and compares the two with a constant-time comparison. A missing or wrong signature gets 401.
4.  The gateway also hides `/webhooks/` from the outside, so this endpoint can only be reached between services.

Event flow:

```mermaid
sequenceDiagram
  participant S as Seller
  participant B as Buyer
  participant D as Deal service
  participant O as Offers service
  participant L as Listing
  participant C as Balance
  participant N as Notification
  B->>D: POST /deals/:id/confirm
  D->>N: notify seller "please confirm"
  S->>D: POST /deals/:id/confirm
  D->>D: both confirmed, status completed, completedAt set
  D->>O: POST /offers/webhooks/deal-completed, x-signature
  O->>O: verify HMAC, offer becomes completed
  O->>C: refund every other pending bidder
  O->>N: tell them the item was sold
  D->>L: mark listing sold
  D->>C: +2 credits to buyer and seller
  D->>N: "Deal completed" to both
```

The handler on the Offers side is idempotent: if the webhook arrives twice, the second call finds the offer already completed and returns it unchanged. Every follow-up call in `finish()` is wrapped in `safely()`, so if Listing or Notification is briefly down the deal stays completed and only a warning is logged.

How to test it:

1.  Run everything locally (see the System architecture document (section “Running and testing”)). Use two members and have a second buyer place a competing offer on the same listing.

2.  Accept the first offer, then confirm the deal from both accounts on `/deals`.

3.  In the Offers service log you will see the webhook request. On `/offers` the accepted offer now shows “completed”, and the competing buyer’s offer shows “rejected” with their credit back on `/balance`.

4.  To see the signature check, send the webhook yourself without a signature:

```
curl -i -X POST http://localhost:3003/offers/webhooks/deal-completed \
        -H "Content-Type: application/json" -d '{"offerId":"anything"}'
```

  The answer is `401 Invalid webhook signature.`

The end-to-end script checks all of this: offer completed through the webhook, listing sold, rival offer closed and refunded, +2 bonus on both sides, and the unsigned webhook refused.

## Next.js pages that use this service

| Page | Rendering | Why |
|---|---|---|
| `/deals` | CSR | Private, with confirm and rate buttons that update in place |

## NestJS building blocks

| Building block | Where | What it does |
|---|---|---|
| Module | `deal-service/src/app.module.ts`, `deal-service/src/deals/deals.module.ts`, `deal-service/src/auth/auth.module.ts` | |
| Controller | `deal-service/src/deals/deals.controller.ts` | Two controllers in one file: `DealsController` and `ReviewsController` |
| Service | `deal-service/src/deals/deals.service.ts` | Confirm, complete, sign and send the webhook, rate, recompute the average |
| DTO | `deal-service/src/deals/dto/create-deal.dto.ts`, `deal-service/src/deals/dto/create-review.dto.ts` | |
| Pipe | Global `ValidationPipe` in `deal-service/src/main.ts` | |
| Guard | `deal-service/src/auth/jwt-auth.guard.ts`, `deal-service/src/auth/admin.guard.ts`, `deal-service/src/auth/service.guard.ts` | |
| Interceptor | none yet | |

## Integration

Deal is created by Offers and then calls five services when a deal completes or is rated: Offers (webhook), Listing (`mark-sold`), Balance (`internal/earn`), Account (`PATCH /users/:id/rating` with the new average rounded to two decimals) and Notification.

## Deployment

Online, the service runs on {{BACKEND_PLATFORM}}, and the public reaches it only through the gateway at {{GATEWAY_URL}} under `/deals, /reviews`. The frontend that calls it is on Vercel at {{SITE_URL}}. Locally it listens on port 3005. The Render blueprint (`render.yaml`) defines it as `bidz-cs425x7-deal`. See the System architecture document (section “Deployment”).

Environment variables: `PORT`, `MONGODB_URI`, `JWT_SECRET`, `FRONTEND_URL`, `WEBHOOK_SECRET`, `OFFERS_SERVICE_URL`, `BALANCE_SERVICE_URL`, `NOTIFICATION_SERVICE_URL`, `ACCOUNT_SERVICE_URL`, `LISTING_SERVICE_URL`.

## Running and testing

See the System architecture document (section “Running and testing”). Screenshot: deals page.

## Screenshots

![Deals page](screenshots/deals.png)
