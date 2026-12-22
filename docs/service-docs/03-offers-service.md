# Offers service

Bidz, CS425 team project

Folder: `offers-service` · Port 3003 · Database `bidz-offers`

## Purpose

Offers is where buying starts. A buyer places an offer on an active listing, and the seller accepts or declines it. The buyer can withdraw while it is still pending. Each offer stakes one credit, which is the whole point of the credit system: it costs a little to make an offer, so sellers do not get flooded with offers nobody means.

Accepting an offer is the busiest moment in the system. Offers asks Deal to create the deal, asks Chatting to open a conversation, and tells the buyer through Notification.

## Architecture

```mermaid
flowchart LR
  F[Next.js frontend] --> G[API gateway] --> S[Offers service]
  M["Administration (teammate)"] -->|"GET /offers/all"| S
  S --- DB[("bidz-offers<br/>offers")]
  S -->|"GET /listings/:id<br/>POST /listings/:id/offer-placed"| L["Listing (teammate)"]
  S -->|"POST /balance/internal/spend and refund"| B["Balance (teammate)"]
  S -->|"POST /deals/internal"| D["Deal (teammate)"]
  D ==>|"signed webhook<br/>POST /offers/webhooks/deal-completed"| S
  S -->|"POST /conversations/internal"| C[Chatting]
  S -->|"POST /notifications"| N["Notification (teammate)"]
```

## Endpoints

| Method | Path | Who can call it | Purpose |
|---|---|---|---|
| POST | `/offers` | signed-in member | Place an offer. Costs 1 credit |
| GET | `/offers/sent` | signed-in member | Offers I made, newest first |
| GET | `/offers/received` | signed-in member | Offers on my listings, newest first |
| POST | `/offers/:id/accept` | the seller | Accept. Creates the deal and opens the chat |
| POST | `/offers/:id/reject` | the seller | Decline. Refunds the buyer’s credit |
| POST | `/offers/:id/withdraw` | the buyer | Withdraw. Refunds the credit |
| GET | `/offers/all` | admin | Every offer (Administration statistics) |
| POST | `/offers/webhooks/deal-completed` | Deal only, HMAC signed | Mark the offer completed |

The rules, in the order the code checks them:

1.  The listing must be active, otherwise 404.
2.  You cannot offer on your own listing (400).
3.  The amount must be a whole number of cents above 0 (400).
4.  One pending offer per buyer per listing (409).
5.  The buyer needs at least one credit (402).
6.  An empty message gets a default text, and an empty meetup note becomes the listing’s location.
7.  Only the seller can accept or decline, and only the buyer can withdraw (403). All three need the offer to be pending (409).
8.  Only one accepted offer per listing at a time (409).

Place an offer:

    POST /offers
    Authorization: Bearer <buyer token>
    Content-Type: application/json

    { "listingId": "6b28d3d7cad4b3e93432dca6", "amountCents": 132000, "message": "Can meet Tuesday afternoon.", "meetupNote": "Korba Square" }
    {
      "id": "6b28d3d77ff5fe4ef3a3798c",
      "listingId": "6b28d3d7cad4b3e93432dca6",
      "buyerId": "6b28d3d7555bc0c6fd125db2",
      "sellerId": "6b28d3d7555bc0c6fd125db3",
      "amountCents": 132000,
      "creditCost": 1,
      "message": "Can meet Tuesday afternoon.",
      "meetupNote": "Korba Square",
      "status": "pending",
      "createdAt": "2026-12-21T07:23:03.589Z"
    }

Some refusals, exactly as the service sends them:

    { "statusCode": 400, "message": "You cannot make an offer on your own listing." }
    { "statusCode": 409, "message": "You already have a pending offer on this listing." }
    { "statusCode": 402, "message": "You need at least 1 credit to place an offer. Add balance first." }

Accept (seller):

    POST /offers/6b28d3d77ff5fe4ef3a3798c/accept
    Authorization: Bearer <seller token>

The answer is the same offer with `"status": "accepted"`. Decline and withdraw return the offer with `"rejected"` and `"withdrawn"`.

## Database

One collection, `offers`, defined in `offers-service/src/offers/offer.schema.ts`.

| Field | Type | Notes |
|---|---|---|
| `_id` | ObjectId | Sent as `id` |
| `listingId` | string | required, indexed |
| `buyerId` | string | required, indexed |
| `sellerId` | string | required, indexed. Copied from the listing when the offer is placed |
| `amountCents` | number | required |
| `creditCost` | number | default 1 |
| `message` | string | |
| `meetupNote` | string | |
| `listingTitle` | string | Kept so notifications can name the item without asking Listing again |
| `status` | `pending`, `accepted`, `rejected`, `withdrawn` or `completed` | default `pending` |
| `createdAt`, `updatedAt` | Date | Mongoose timestamps |

Rule 4 is checked with `exists` just before saving. Acceptance moves `pending` to `accepted` in one `findOneAndUpdate`, so the same offer cannot be accepted twice.

<!-- RACE-SAFE: if the race-safe upgrade was applied, replace the paragraph above with: "Two partial unique indexes back up rules 4 and 8 inside MongoDB itself, so two clicks arriving in the same millisecond cannot both get through: `one_pending_offer_per_buyer` on { listingId, buyerId } where status = pending, and `one_accepted_offer_per_listing` on { listingId } where status = accepted." -->

## Receiving the deal-completed webhook

The webhook belongs to the real-time feature described in the Deal service document. The Offers side works like this:

1.  `main.ts` creates the app with `rawBody: true`, so the exact bytes of the request are kept.
2.  `WebhookSignatureGuard` (`offers-service/src/offers/webhook-signature.guard.ts`) computes HMAC-SHA256 of the raw body with `WEBHOOK_SECRET` and compares it to the `x-signature` header with `timingSafeEqual`. A missing or wrong signature is a 401.
3.  `markCompleted` sets the offer to `completed`. Calling it twice gives the same answer, so a retried webhook is harmless.
4.  It then closes every other pending offer on the same listing as `rejected`, refunds each of those buyers through Balance, and notifies them that the item was sold. Without this step their credits would stay locked on an item they can never buy.

The gateway refuses `/webhooks/` paths from outside, so the only way in is from Deal on the backend.

## Next.js pages that use this service

| Page | Rendering | Why |
|---|---|---|
| `/offers` (Sent and Received tabs) | CSR | Private to the signed-in member, and the buttons change state in place |
| `/listings/[id]` (offer form) | CSR | The offer modal opens on the listing page |
| `/` (home, “your offers” strip) | CSR | Needs the member’s token |

## NestJS building blocks

| Building block | Where | What it does |
|---|---|---|
| Module | `offers-service/src/app.module.ts`, `offers-service/src/offers/offers.module.ts`, `offers-service/src/auth/auth.module.ts` | Mongoose connection, the `Offer` model, the webhook guard as a provider |
| Controller | `offers-service/src/offers/offers.controller.ts` | All routes above |
| Service | `offers-service/src/offers/offers.service.ts`, `offers-service/src/auth/service-client.ts` | The eight rules, the calls to five other services, and the rollback when Deal fails |
| DTO | `offers-service/src/offers/dto/place-offer.dto.ts`, `offers-service/src/offers/dto/deal-completed.dto.ts` | Offer body, webhook body |
| Pipe | Global `ValidationPipe` in `offers-service/src/main.ts` | |
| Guard | `offers-service/src/auth/jwt-auth.guard.ts`, `offers-service/src/auth/admin.guard.ts`, `offers-service/src/offers/webhook-signature.guard.ts` | Token, admin role, HMAC signature |
| Interceptor | none yet | |

## Integration

Offers talks to more teammates than any other service.

| Step | Call | If it fails |
|---|---|---|
| Place | Listing `GET /listings/:id` | 404 or 502, nothing saved |
| Place | Balance `POST /balance/internal/spend` | 402 is passed on to the buyer, nothing saved |
| Place | Listing `POST /listings/:id/offer-placed` | Ignored, the offer stands |
| Place | Notification `POST /notifications` to the seller | Logged, the offer stands |
| Accept | Deal `POST /deals/internal` | The offer goes back to `pending` and the seller sees a 502 |
| Accept | Chatting `POST /conversations/internal` | Logged. The chat page can still find the conversation later |
| Accept, decline | Notification to the buyer | Logged |
| Decline, withdraw | Balance `POST /balance/internal/refund` | 502 |

If saving the offer fails after the credit was spent, the credit is refunded straight away, so a buyer never loses a credit to a server error.

## Deployment

Online, the service runs on {{BACKEND_PLATFORM}}, and the public reaches it only through the gateway at {{GATEWAY_URL}} under `/offers`. The frontend that calls it is on Vercel at {{SITE_URL}}. Locally it listens on port 3003. The Render blueprint (`render.yaml`) defines it as `bidz-cs425x7-offers`. See the System architecture document (section “Deployment”).

Environment variables: `PORT`, `MONGODB_URI`, `JWT_SECRET`, `FRONTEND_URL`, `WEBHOOK_SECRET`, `LISTING_SERVICE_URL`, `BALANCE_SERVICE_URL`, `NOTIFICATION_SERVICE_URL`, `DEAL_SERVICE_URL`, `CHATTING_SERVICE_URL`.

## Running and testing

See the System architecture document (section “Running and testing”). Screenshots: offers sent, offers received.

The end-to-end script covers every rule above, including offering on your own listing (400), a repeated pending offer (409), running out of credits (402), withdraw and decline refunds, and the webhook without a signature (401).

## Screenshots

![Offers sent](screenshots/offers-sent.png)

![Offers received](screenshots/offers-received.png)
