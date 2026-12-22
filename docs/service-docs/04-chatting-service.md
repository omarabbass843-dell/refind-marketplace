# Chatting service

Bidz, CS425 team project

Folder: `chatting-service` · Port 3008 · Database `bidz-chatting`

## Purpose

Once a seller accepts an offer, the buyer and the seller need to agree on a time and place to meet. Chatting gives them a private conversation for that offer. There is exactly one conversation per accepted offer, and only those two people can read or write in it.

Messages are delivered live over WebSockets, so the other person sees a new message without refreshing.

## Architecture

```mermaid
flowchart LR
  F["Next.js ChattingPanel"] -->|"REST: /conversations"| G[API gateway]
  F -->|"WebSocket: /socket.io"| G
  G --> S["Chatting service<br/>REST controller + Socket.IO gateway"]
  O["Offers (teammate)"] -->|"POST /conversations/internal"| S
  S --- DB[("bidz-chatting<br/>conversations, messages")]
```

## Endpoints

| Method | Path | Who can call it | Purpose |
|---|---|---|---|
| GET | `/conversations?offerId=&listingId=` | signed-in member | My conversations, most recently active first. Both filters are optional |
| GET | `/conversations/:id` | buyer or seller of it | One conversation |
| GET | `/conversations/:id/messages` | buyer or seller of it | Full history, oldest first |
| POST | `/conversations/:id/messages` | buyer or seller of it | Send a message over HTTP (also pushed live) |
| POST | `/conversations/internal` | service token | Open the conversation for an accepted offer (Offers calls it) |

Socket.IO events (path `/socket.io`):

| Direction | Event | Payload |
|---|---|---|
| client to server, on connect | handshake `auth` | `{ token: "<JWT>" }` |
| client to server | `message:send` | `{ conversationId, text }`, acknowledged with `{ ok: true }` or `{ ok: false, message }` |
| server to client | `message:new` | The saved message |
| server to client | `error` | `{ message: "Sign in again." }`, then the socket is closed |

List my conversations:

    GET /conversations
    Authorization: Bearer <token>
    [
      {
        "id": "6b28d3d76b3e6a60ff016356",
        "offerId": "6b28d3d77ff5fe4ef3a3798c",
        "listingId": "6b28d3d7cad4b3e93432dca6",
        "buyerId": "6b28d3d7555bc0c6fd125db2",
        "sellerId": "6b28d3d7555bc0c6fd125db3",
        "lastMessage": "Tuesday at 5 is fine. See you at Korba Square.",
        "updatedAt": "2026-12-21T07:23:04.191Z",
        "createdAt": "2026-12-21T07:23:03.662Z"
      }
    ]

Send a message:

    POST /conversations/6b28d3d76b3e6a60ff016356/messages
    { "text": "Hi Karim, does Tuesday at 5 work for you?" }
    {
      "id": "6b28d3d86b3e6a60ff016357",
      "conversationId": "6b28d3d76b3e6a60ff016356",
      "senderId": "6b28d3d7555bc0c6fd125db2",
      "text": "Hi Karim, does Tuesday at 5 work for you?",
      "createdAt": "2026-12-21T07:23:04.177Z"
    }

Someone who is not in the conversation gets `403 { "message": "This is not your conversation." }`. An empty message gets 400 “Write a message first.”, and anything over 2000 characters is refused.

Open a conversation (Offers, with a service token):

    POST /conversations/internal
    { "offerId": "6b28...798c", "listingId": "6b28...dca6", "buyerId": "6b28...5db2", "sellerId": "6b28...5db3" }

It returns the conversation. Calling it again for the same offer returns the same conversation instead of making a second one.

## Database

Two collections, defined in `chatting-service/src/chat/chat.schema.ts`.

`conversations`

| Field | Type | Notes |
|---|---|---|
| `_id` | ObjectId | Sent as `id` |
| `offerId` | string | required, unique. This is what makes it one conversation per offer |
| `listingId` | string | required |
| `buyerId` | string | required, indexed |
| `sellerId` | string | required, indexed |
| `lastMessage` | string | First 80 characters of the latest message, for the list |
| `updatedAt` | Date | Time of the latest message, used for sorting |
| `createdAt` | Date | |

`messages`

| Field | Type | Notes |
|---|---|---|
| `_id` | ObjectId | Sent as `id` |
| `conversationId` | string | required, indexed |
| `senderId` | string | required |
| `text` | string | required, trimmed |
| `createdAt` | Date | |

## Real-time feature: WebSockets

Method: WebSockets, using Socket.IO through `@nestjs/websockets`.

Why this method. A chat is two-way and both sides talk often. With polling, each open chat would ask the server every few seconds even when nobody types, and messages would still arrive late. A WebSocket stays open, so the server can push a message the instant it is saved and the client can send without opening a new HTTP request each time. SSE would only cover the server-to-client half, and webhooks are for servers, not browsers.

Event flow:

```mermaid
sequenceDiagram
  participant N as Nadia's browser
  participant G as API gateway
  participant C as Chatting service
  participant D as bidz-chatting
  participant K as Karim's browser
  N->>G: WebSocket upgrade /socket.io, auth.token
  G->>C: forwarded upgrade
  C->>C: verify JWT, join room user:Nadia
  K->>C: (same, joins user:Karim)
  N->>C: emit message:send { conversationId, text }
  C->>D: check Nadia is buyer or seller, save message
  C-->>N: emit message:new to room user:Nadia
  C-->>K: emit message:new to room user:Karim
  C-->>N: ack { ok: true }
```

A few details that matter in practice:

- Each socket joins a room named after the user, not the conversation. One connection then covers every conversation that person has, and the conversation list on the left updates too.
- The gateway forwards WebSocket upgrades. In `api-gateway/src/main.ts` the server’s `upgrade` event is handed to the Chatting proxy, and `/socket.io/` is on the gateway’s public list because the token is checked by the chat itself during the handshake.
- If the socket is down, `frontend/src/chatting/ChattingPanel.tsx` sends over `POST /conversations/:id/messages` instead and shows “Offline (using HTTP)”. The REST route still calls `gateway.broadcast`, so the other person gets it live anyway.
<!-- RACE-SAFE: if the race-safe upgrade was applied, add: "- After a reconnect the panel reloads the history, so nothing sent while it was offline is lost, and unsent text is kept if a send fails." -->

How to test it:

1.  Sign in as the seller in one browser and as the buyer in a private window.
2.  As the buyer, place an offer. As the seller, accept it on `/offers?tab=received`.
3.  Both open Chatting. The header of the panel shows a green “Live”.
4.  Type in one window and press Enter. The message appears in the other window within a moment, with no refresh.
5.  To see the raw events, open the browser dev tools, Network tab, filter by “WS”, and click the `socket.io` connection.

The end-to-end script does the same without a browser: it connects two Socket.IO clients, sends from one and checks that the other receives `message:new`, and checks that a socket with a bad token gets disconnected.

## Next.js pages that use this service

| Page | Rendering | Why |
|---|---|---|
| `/chatting` and `/chatting/[conversationId]` | CSR | A live, private screen that keeps a socket open. None of it can be rendered on the server |

## NestJS building blocks

| Building block | Where | What it does |
|---|---|---|
| Module | `chatting-service/src/app.module.ts`, `chatting-service/src/chat/chat.module.ts`, `chatting-service/src/auth/auth.module.ts` | Mongoose connection, both models, the controller and the WebSocket gateway |
| Controller | `chatting-service/src/chat/chat.controller.ts` | REST routes |
| WebSocket gateway | `chatting-service/src/chat/chat.gateway.ts` | Token check on connect, `message:send` handler, `broadcast` |
| Service | `chatting-service/src/chat/chat.service.ts` | Membership checks, saving, and one conversation per offer (it returns the existing one on a repeat call) |
| DTO | `chatting-service/src/chat/dto/send-message.dto.ts`, `chatting-service/src/chat/dto/open-conversation.dto.ts` | |
| Pipe | Global `ValidationPipe` in `chatting-service/src/main.ts` | |
| Guard | `chatting-service/src/auth/jwt-auth.guard.ts`, `chatting-service/src/auth/service.guard.ts` | Token, service role for the internal route |
| Interceptor | none yet | |

## Integration

Offers calls `POST /conversations/internal` right after a deal is created. That call is fire-and-forget, so a slow chat service never blocks an accept. The frontend handles the gap: the notification link is `/chatting?offerId=...&listingId=...`, and the panel looks the conversation up by those two ids.

## Deployment

Online, the service runs on {{BACKEND_PLATFORM}}, and the public reaches it only through the gateway at {{GATEWAY_URL}} under `/conversations and /socket.io`. The frontend that calls it is on Vercel at {{SITE_URL}}. Locally it listens on port 3008. The Render blueprint (`render.yaml`) defines it as `bidz-cs425x7-chatting`. See the System architecture document (section “Deployment”).

Environment variables: `PORT`, `MONGODB_URI`, `JWT_SECRET`, `FRONTEND_URL`.

## Running and testing

See the System architecture document (section “Running and testing”). Screenshot: a message arriving live on the seller’s screen. The bottom message was typed in the buyer’s window and appeared in the seller’s without a refresh.

## Screenshots

![A message arriving live on the seller’s screen](screenshots/chat-live.png)
