# Notification service

Bidz, CS425 team project

Folder: `notification-service` · Port 3006 · Database `bidz-notification`

## Purpose

Notification stores the messages members see under the bell: a new offer on your listing, your offer was accepted or declined, the other side confirmed the deal, the deal is completed, an admin removed your listing. Each one carries a link inside the frontend, so clicking it takes you to the right page, for example the chat for an accepted offer.

Members can list their notifications, mark one or all as read, and see the unread number. Other services create notifications through an internal route.

## Architecture

```mermaid
flowchart LR
  F["Next.js header bell<br/>long poll"] --> G[API gateway] --> S[Notification service]
  O["Offers (teammate)"] -->|"POST /notifications"| S
  D["Deal (teammate)"] -->|"POST /notifications"| S
  M["Administration (teammate)"] -->|"POST /notifications"| S
  S --- DB[("bidz-notification<br/>notifications")]
```

## Endpoints

| Method | Path | Who can call it | Purpose |
|---|---|---|---|
| GET | `/notifications` | signed-in member | My notifications, newest first |
| GET | `/notifications/unread-count` | signed-in member | `{ count }` straight away |
| GET | `/notifications/unread-count/wait?known=N` | signed-in member | Long poll. Answers when the count is no longer N, or after 25 seconds |
| POST | `/notifications/:id/read` | the owner | Mark one as read (204) |
| POST | `/notifications/read-all` | signed-in member | Mark all as read (204) |
| POST | `/notifications` | service token | Create a notification for a member |

    GET /notifications
    Authorization: Bearer <token>
    [
      {
        "id": "6b28d3d7421aafc00dcb27a7",
        "userId": "6b28d3d7555bc0c6fd125db2",
        "title": "Offer accepted on Leica M3 with 50mm Summicron",
        "detail": "Your offer of $1,320 was accepted. Your conversation is open.",
        "createdAt": "2026-12-21T07:23:03.659Z",
        "read": false,
        "link": "/chatting?offerId=6b28d3d77ff5fe4ef3a3798c&listingId=6b28d3d7cad4b3e93432dca6"
      }
    ]
    GET /notifications/unread-count/wait?known=1

Held open until something changes, then:

    { "count": 2 }

Create (Offers, Deal or Administration with a service token):

    POST /notifications
    { "userId": "6b28d3d7555bc0c6fd125db2", "title": "Offer declined on Technics SL-1200 turntable", "detail": "Your credit was returned.", "link": "/balance" }

Marking someone else’s notification as read returns 404, the same as one that does not exist, so ids cannot be probed.

## Database

One collection, `notifications`, defined in `notification-service/src/notifications/notification.schema.ts`.

| Field | Type | Notes |
|---|---|---|
| `_id` | ObjectId | Sent as `id` |
| `userId` | string | required, indexed |
| `title` | string | required |
| `detail` | string | default `""` |
| `read` | boolean | default false |
| `link` | string | A frontend path, default `/` |
| `createdAt` | Date | |

## Real-time feature: long polling

Method: HTTP long polling.

Why this method. The bell only needs one number, and it changes a few times a day per member, not several times a second. Short polling every few seconds would send thousands of requests that all answer “still 2”. A WebSocket would work, but it is heavy for one number and needs sticky connections on the server. Long polling keeps plain HTTP requests (which pass through the gateway and Render’s proxy with no special setup) and still updates the bell the moment a notification is created.

How it works on the server, in `notification-service/src/notifications/notifications.service.ts`:

- The client sends the count it already knows, `known=N`.
- If the real count is already different, the service answers at once.
- Otherwise it parks the request: it stores a small callback in a `Map<userId, Set<callback>>` and starts a 25-second timer.
- `create`, `markRead` and `markAllRead` call `wake(userId)`, which runs every parked callback for that member. Each one answers with the new count.
- If nothing happens, the timer answers with the same count after 25 seconds, before proxies would cut an idle connection.

Event flow:

```mermaid
sequenceDiagram
  participant B as Buyer's browser
  participant N as Notification service
  participant O as Offers service
  B->>N: GET /unread-count/wait?known=1
  Note over N: count is 1, request parked
  O->>N: POST /notifications (offer declined)
  N->>N: save, wake(buyer)
  N-->>B: { count: 2 }
  B->>B: bell shows 2, refresh credits
  B->>N: GET /unread-count/wait?known=2
  Note over N: parked again
```

On the client, `frontend/src/state/AppContext.tsx` runs the loop. Each answer triggers the next request straight away. When the count changed, it also reloads the credit balance, because news usually means credits moved. If the request fails (service down, session expired), it waits five seconds before trying again so it does not hammer a broken service.

How to test it:

1.  Sign in as a buyer and leave any page open. Note the number on the bell.
2.  In another browser, sign in as the seller and decline the buyer’s pending offer.
3.  The buyer’s bell goes up by one within a moment, without a refresh, and the credit badge goes back up by one.
4.  In dev tools, Network tab, you can see the `wait?known=...` request stay “pending” until step 2, then finish, and a new one start.

From the command line:

    curl -H "Authorization: Bearer $BUYER" "http://localhost:3006/notifications/unread-count/wait?known=1"
    # hangs here until something changes or 25 seconds pass

The end-to-end script checks that the long poll returns on a change rather than after the full 25 seconds.

## Next.js pages that use this service

| Page | Rendering | Why |
|---|---|---|
| `/notifications` | CSR | Private list with “mark as read” actions |
| Header bell (every page) | CSR | The long-poll loop lives in the client app context |

## NestJS building blocks

| Building block | Where | What it does |
|---|---|---|
| Module | `notification-service/src/app.module.ts`, `notification-service/src/notifications/notifications.module.ts`, `notification-service/src/auth/auth.module.ts` | |
| Controller | `notification-service/src/notifications/notifications.controller.ts` | |
| Service | `notification-service/src/notifications/notifications.service.ts` | Storage and the long-poll waiting list |
| DTO | `notification-service/src/notifications/dto/create-notification.dto.ts` | |
| Pipe | Global `ValidationPipe` in `notification-service/src/main.ts` | |
| Guard | `notification-service/src/auth/jwt-auth.guard.ts`, `notification-service/src/auth/service.guard.ts` | |
| Interceptor | none yet | |

## Integration

Notification never calls anyone. Offers, Deal and Administration call `POST /notifications`. Every caller wraps that call so that a failed notification never breaks the real action.

| Sent by | When | Link |
|---|---|---|
| Offers | New offer (to the seller) | `/offers?tab=received` |
| Offers | Offer accepted (to the buyer) | `/chatting?offerId=...&listingId=...` |
| Offers | Offer declined, or item sold to someone else (to the buyer) | `/balance` |
| Deal | Other side confirmed, deal completed | `/deals` |
| Administration | Listing removed (to the seller) | `/listings` |

The parked requests live in memory, so they belong to one running instance. That is fine on Render’s single free instance. With several instances, the wake-up would have to go through something shared such as Redis pub/sub.

## Deployment

Online, the service runs on {{BACKEND_PLATFORM}}, and the public reaches it only through the gateway at {{GATEWAY_URL}} under `/notifications`. The frontend that calls it is on Vercel at {{SITE_URL}}. Locally it listens on port 3006. The Render blueprint (`render.yaml`) defines it as `bidz-cs425x7-notification`. See the System architecture document (section “Deployment”).

Environment variables: `PORT`, `MONGODB_URI`, `JWT_SECRET`, `FRONTEND_URL`.

## Running and testing

See the System architecture document (section “Running and testing”). Screenshots: notifications page, bell before and after the seller declined an offer in another browser.

## Screenshots

![Notifications page](screenshots/notifications.png)

![Before](screenshots/bell-before.png)

![After](screenshots/bell-after.png)
