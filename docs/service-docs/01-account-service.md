# Account service

Bidz, CS425 team project

Folder: `account-service` · Port 3001 · Database `bidz-account`

## Purpose

Account owns the members. It handles sign-up and sign-in, keeps each member’s profile (name, handle, location, bio, rating), and signs the JWT that every other service accepts. If Account is down, nobody can sign in, but people who are already signed in keep working because the other services check the token themselves with the shared secret.

It also gives other services what they need about members: public names for the listing and offer screens, a full member list for the admin, a way for the admin to suspend someone, and a way for Deal to store a new rating after a review.

## Architecture

```mermaid
flowchart LR
  P["Next.js SSR page<br/>/members/[id]"] -->|"GET /users/public/:id"| G[API gateway]
  F[Next.js frontend] --> G --> S[Account service]
  L[Listing] -->|"GET /users?ids="| S
  D["Deal (teammate)"] -->|"PATCH /users/:id/rating"| S
  M["Administration (teammate)"] -->|"GET /users/all<br/>PATCH /users/:id/status"| S
  S --- DB[("bidz-account<br/>users")]
  S -->|"POST /balance/internal/grant"| C["Balance (teammate)"]
```

## Endpoints

| Method | Path | Who can call it | Purpose |
|---|---|---|---|
| POST | `/auth/register` | anyone | Create an account and get a token |
| POST | `/auth/login` | anyone | Sign in and get a token. A suspended member gets 403 |
| GET | `/users/me` | signed-in member | My own profile, email included |
| PATCH | `/users/me` | signed-in member | Change my bio (500 characters at most) |
| GET | `/users?ids=a,b,c` | signed-in member | Public data for several members at once, without email or role |
| GET | `/users/public/:id` | anyone | Public profile, used by the server-rendered member page |
| GET | `/users/all` | admin | Every member, newest first (Administration uses it) |
| PATCH | `/users/:id/status` | admin | Suspend or reinstate. An admin cannot be suspended (400) |
| PATCH | `/users/:id/rating` | service token | Store the average rating and review count (Deal uses it) |

Sign up:

    POST /auth/register
    Content-Type: application/json

    { "name": "Nadia Haddad", "email": "nadia@bidz.test", "password": "secret1", "location": "Zamalek, Cairo" }
    { "accessToken": "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9..." }

Using the same email twice gives `409 { "message": "An account with this email already exists." }`.

Sign in with a wrong password:

    POST /auth/login
    { "email": "nadia@bidz.test", "password": "wrong" }
    { "statusCode": 401, "message": "Wrong email or password." }

My profile:

    GET /users/me
    Authorization: Bearer <token>
    {
      "id": "6b28d3d7555bc0c6fd125db2",
      "name": "Nadia Haddad",
      "handle": "@nadia.haddad",
      "email": "nadia@bidz.test",
      "location": "Zamalek, Cairo",
      "bio": "",
      "joined": "2026",
      "rating": 0,
      "reviewCount": 0,
      "verified": false,
      "status": "active",
      "role": "member"
    }

Change the bio:

    PATCH /users/me
    { "bio": "Collecting ceramics and cameras." }

The answer is the whole updated user, in the same shape as above.

Look up members (used to show seller names on listing cards):

    GET /users?ids=6b28d3d7555bc0c6fd125db2,6b28d3d7555bc0c6fd125db3
    [
      { "id": "6b28d3d7555bc0c6fd125db2", "name": "Nadia Haddad", "handle": "@nadia.haddad", "location": "Zamalek, Cairo", "bio": "", "joined": "2026", "rating": 0, "reviewCount": 0, "verified": false, "status": "active" }
    ]

Suspend a member (admin token):

    PATCH /users/6b28d3d7555bc0c6fd125db2/status
    { "status": "suspended" }

Returns the updated user with `"status": "suspended"`. From then on, `POST /auth/login` for that member returns `403 { "message": "This account is suspended." }`.

## Database

One collection, `users`, defined in `account-service/src/users/user.schema.ts`.

| Field | Type | Notes |
|---|---|---|
| `_id` | ObjectId | Sent to clients as `id` |
| `name` | string | required |
| `handle` | string | Made from the name at sign-up, for example `@nadia.haddad` |
| `email` | string | required, unique, stored in lower case |
| `passwordHash` | string | scrypt hash with a random salt. Never leaves the service |
| `location` | string | required |
| `bio` | string | default `""` |
| `joined` | string | Year of sign-up |
| `rating` | number | Average of received reviews, default 0. Written by Deal |
| `reviewCount` | number | default 0. Written by Deal |
| `verified` | boolean | default false |
| `status` | `active` or `suspended` | default `active` |
| `role` | `member` or `admin` | default `member` |
| `createdAt`, `updatedAt` | Date | Added by Mongoose timestamps |

## Real-time feature

Account has no real-time feature of its own. Its data shows up live elsewhere, for example a new rating is visible on the server-rendered member page on the very next request, because that page is SSR.

## Next.js pages that use this service

| Page | Rendering | Why |
|---|---|---|
| `/auth` | CSR | A form that only makes sense in the browser. The token is stored in `localStorage` |
| `/account` and `/account/[userId]` | CSR | Needs the signed-in user’s token, which only the browser has |
| `/members/[id]` | SSR | Public profile that changes often (rating, items for sale), so it is built fresh on every request from `GET /users/public/:id` |

More detail is in the System architecture document (section “Next.js frontend and rendering methods”).

## NestJS building blocks

| Building block | Where | What it does |
|---|---|---|
| Module | `account-service/src/app.module.ts`, `account-service/src/auth/auth.module.ts`, `account-service/src/users/users.module.ts` | `AppModule` connects Mongoose to `bidz-account`. `AuthModule` sets up `JwtModule` with the shared secret. `UsersModule` registers the `User` model |
| Controller | `account-service/src/auth/auth.controller.ts`, `account-service/src/users/users.controller.ts`, `account-service/src/users/public-users.controller.ts` | Routes listed above |
| Service | `account-service/src/auth/auth.service.ts`, `account-service/src/users/users.service.ts`, `account-service/src/auth/service-client.ts` | Sign-up and sign-in rules, profile reads and writes, and the HTTP client for calling Balance |
| DTO | `account-service/src/auth/dto/register.dto.ts`, `account-service/src/auth/dto/login.dto.ts`, `account-service/src/users/dto/update-me.dto.ts`, `account-service/src/users/dto/set-status.dto.ts`, `account-service/src/users/dto/set-rating.dto.ts` | Shape and rules of each request body, with `class-validator` messages |
| Pipe | `account-service/src/main.ts` | Global `ValidationPipe({ whitelist: true, stopAtFirstError: true })` checks every DTO |
| Guard | `account-service/src/auth/jwt-auth.guard.ts`, `account-service/src/auth/admin.guard.ts`, `account-service/src/auth/service.guard.ts` | Valid token, admin role, service role |
| Interceptor | none yet | |

## Integration

Account calls one teammate service and is called by four.

- On sign-up it calls Balance, `POST /balance/internal/grant` with `{ userId, amount: 10, label: "Welcome member allocation" }`, using a one-minute service token. If Balance is down, sign-up still succeeds and a warning is logged, because a missing welcome bonus is better than a failed sign-up.
- Listing calls `GET /users?ids=` to put the asker’s name on a new question.
- Deal calls `PATCH /users/:id/rating` after each review.
- Administration calls `GET /users/all` and `PATCH /users/:id/status`.
- The Next.js server calls `GET /users/public/:id` for the member page.

## Deployment

Online, the service runs on {{BACKEND_PLATFORM}}, and the public reaches it only through the gateway at {{GATEWAY_URL}} under `/auth, /users`. The frontend that calls it is on Vercel at {{SITE_URL}}. Locally it listens on port 3001. The Render blueprint (`render.yaml`) defines it as `bidz-cs425x7-account`. See the System architecture document (section “Deployment”).

Environment variables: `PORT`, `MONGODB_URI`, `JWT_SECRET`, `FRONTEND_URL`, `BALANCE_SERVICE_URL`.

## Running and testing

See the System architecture document (section “Running and testing”). Screenshots: sign in, account page, member page (SSR).

The end-to-end script checks that a new member gets 10 credits from Balance, that a member cannot call the rating endpoint (403), and that the rating is updated after a review.

## Screenshots

![Sign in](screenshots/sign-in.png)

![Account page](screenshots/account.png)

![Member page (SSR)](screenshots/member.png)
