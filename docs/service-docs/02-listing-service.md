# Listing service

Bidz, CS425 team project

Folder: `listing-service` · Port 3002 · Database `bidz-listing`

## Purpose

Listing owns the items for sale. Sellers create, edit, mark as sold and remove their listings. Everyone else browses, searches and filters them, opens the details, and asks the seller questions that the seller answers on the same page.

A listing is never deleted from the database. “Remove” sets its status to `removed`, which hides it from browsing and returns 404 to members, while an admin can still see it and restore it. That keeps the history intact for offers and deals that point at it.

## Architecture

```mermaid
flowchart LR
  P["Next.js ISR /featured<br/>and SSR /members/[id]"] -->|"GET /listings/public/active"| G[API gateway]
  F[Next.js frontend] --> G --> S[Listing service]
  O["Offers (teammate)"] -->|"GET /listings/:id<br/>POST /listings/:id/offer-placed"| S
  D["Deal (teammate)"] -->|"POST /listings/:id/mark-sold"| S
  M["Administration (teammate)"] -->|"GET /listings/all<br/>PATCH /listings/:id"| S
  S --- DB[("bidz-listing<br/>listings")]
  S -->|"GET /users?ids= (asker's name)"| A[Account]
```

## Endpoints

| Method | Path | Who can call it | Purpose |
|---|---|---|---|
| GET | `/listings?q&category&condition&location&maxPriceCents&sort` | signed-in member | Browse, search and filter. Only `active` listings |
| GET | `/listings/mine` | signed-in member | My listings, except removed ones |
| GET | `/listings/:id` | signed-in member | Details. A removed listing is 404 unless you are an admin |
| POST | `/listings` | signed-in member | Create a listing. The seller id comes from the token |
| PATCH | `/listings/:id` | the seller, or an admin | Edit any field, mark as sold (`{ "status": "sold" }`) |
| DELETE | `/listings/:id` | the seller, or an admin | Soft remove (status becomes `removed`) |
| POST | `/listings/:id/questions` | signed-in member | Ask the seller a question |
| PATCH | `/listings/:id/questions/:questionId` | the seller | Answer a question |
| GET | `/listings/public/active?sellerId=` | anyone | Up to 24 active listings, featured first. Used by the server-rendered pages |
| GET | `/listings/all` | admin | Every listing in any status (Administration uses it) |
| POST | `/listings/:id/offer-placed` | service token | Add one to `offerCount` (Offers calls it) |
| POST | `/listings/:id/mark-sold` | service token | Set status to `sold` (Deal calls it) |

`sort` accepts `featured` (the default: featured first, then newest), `price-asc`, `price-desc` and `offers` (most offers first). `q` is matched against title, summary and category without caring about case. `location` matches when the listing’s location contains the text, so `Maadi` finds “Maadi, Cairo”.

Create a listing:

    POST /listings
    Authorization: Bearer <token>
    Content-Type: application/json

    {
      "title": "Technics SL-1200 turntable",
      "category": "Audio & Hi-Fi",
      "condition": "Like New",
      "priceCents": 68000,
      "location": "Heliopolis, Cairo",
      "summary": "New belt and cartridge.",
      "history": "Serviced in 2025",
      "images": []
    }
    {
      "id": "6b28d3d7cad4b3e93432dca8",
      "title": "Technics SL-1200 turntable",
      "category": "Audio & Hi-Fi",
      "condition": "Like New",
      "priceCents": 68000,
      "currency": "USD",
      "location": "Heliopolis, Cairo",
      "sellerId": "6b28d3d7555bc0c6fd125db3",
      "featured": false,
      "offerCount": 0,
      "images": [],
      "summary": "New belt and cartridge.",
      "specs": { "History": "Serviced in 2025" },
      "qa": [],
      "status": "active",
      "createdAt": "2026-12-21T07:23:03.532Z"
    }

A price of 0 gives `400 { "message": ["Price must be greater than 0."] }`, and a category that is not on the list gives “Pick one of the listed categories.”

Search:

    GET /listings?q=leica&maxPriceCents=150000&sort=price-asc

The answer is an array of listings in the shape above.

Mark as sold (seller):

    PATCH /listings/6b28d3d7cad4b3e93432dca8
    { "status": "sold" }

Someone other than the seller gets `403 { "message": "Only the seller can change this listing." }`.

Ask and answer a question:

    POST /listings/6b28d3d7cad4b3e93432dca6/questions
    { "question": "Any haze in the lens?" }
    PATCH /listings/6b28d3d7cad4b3e93432dca6/questions/6b28d3d8a1e5c2f0b1d4e9a1
    { "answer": "Clean glass, no haze." }

Both return the whole listing, with the question in `qa`:

    "qa": [{ "id": "6b28d3d8a1e5c2f0b1d4e9a1", "author": "Nadia Haddad", "question": "Any haze in the lens?", "answer": "Clean glass, no haze." }]

## Database

One collection, `listings`, defined in `listing-service/src/listings/listing.schema.ts`. Questions are stored inside the listing as an array of subdocuments, because they are always read together with it.

| Field | Type | Notes |
|---|---|---|
| `_id` | ObjectId | Sent as `id` |
| `title` | string | required |
| `category` | string | One of `Cameras & Optics`, `Furniture & Objects`, `Audio & Hi-Fi`, `Books & Print`, `Ceramics`, `Watches & Tools` |
| `condition` | string | One of `New / Unused`, `Like New`, `Very Good`, `Good`, `Fair` |
| `priceCents` | number | required, integer cents |
| `currency` | string | default `USD` |
| `location` | string | required |
| `sellerId` | string | required, indexed. Account user id |
| `featured` | boolean | default false |
| `offerCount` | number | default 0. Increased by Offers |
| `images` | string[] | URLs, 10 at most |
| `summary` | string | default `""` |
| `specs` | object | Free key/value pairs. `History` is filled from the `history` field at creation |
| `qa` | array of `{ _id, author, question, answer }` | Questions and answers |
| `status` | `active`, `sold` or `removed` | default `active` |
| `createdAt`, `updatedAt` | Date | Mongoose timestamps |

## Real-time feature

Listing has no real-time feature of its own. Two of the rendering methods lean on it instead: `/featured` is regenerated in the background every 60 seconds (ISR), so new listings appear there within a minute without anyone rebuilding the site.

## Next.js pages that use this service

| Page | Rendering | Why |
|---|---|---|
| `/` (home) and `/browse` | CSR | Search and filters change on every keystroke, and the calls need the member’s token |
| `/listings/[id]` | CSR | Shows the offer button and the question form for the signed-in member |
| `/create` | CSR | A form |
| `/listings` (my listings) | CSR | Private to the seller |
| `/featured` | ISR, 60 seconds | Same for every visitor and does not need to be exact to the second |
| `/categories` | SSG | The category and condition lists are fixed, so the page is built once at build time |
| `/members/[id]` | SSR | Shows the member’s active listings, fetched fresh on every request |

More detail is in the System architecture document (section “Next.js frontend and rendering methods”).

## NestJS building blocks

| Building block | Where | What it does |
|---|---|---|
| Module | `listing-service/src/app.module.ts`, `listing-service/src/listings/listings.module.ts`, `listing-service/src/auth/auth.module.ts` | Mongoose connection to `bidz-listing`, the `Listing` model, JWT setup |
| Controller | `listing-service/src/listings/listings.controller.ts`, `listing-service/src/listings/public-listings.controller.ts` | Member routes and the public route for server pages |
| Service | `listing-service/src/listings/listings.service.ts` | Search query building, ownership checks, soft remove, Q&A, and the call to Account for the asker’s name |
| DTO | `listing-service/src/listings/dto/create-listing.dto.ts`, `listing-service/src/listings/dto/update-listing.dto.ts`, `listing-service/src/listings/dto/search-listings.dto.ts`, `listing-service/src/listings/dto/question.dto.ts` | Body and query rules. `SearchListingsDto` turns `maxPriceCents` from text into a number |
| Pipe | `listing-service/src/common/parse-object-id.pipe.ts`, global `ValidationPipe` in `listing-service/src/main.ts` | `ParseObjectIdPipe` answers 404 for an id that cannot exist, instead of letting Mongo throw a cast error |
| Guard | `listing-service/src/auth/jwt-auth.guard.ts`, `listing-service/src/auth/admin.guard.ts`, `listing-service/src/auth/service.guard.ts` | Token, admin role, service role |
| Interceptor | none yet | |

## Integration

- Listing calls Account (`GET /users?ids=`) to get the display name of whoever asks a question, because the token only carries the user id. If Account does not answer, the question is saved with the author “Member”.
- Offers calls `GET /listings/:id` before saving a new offer, to check that the listing is active and to learn the seller, and then `POST /listings/:id/offer-placed` to count it.
- Deal calls `POST /listings/:id/mark-sold` when both sides confirm.
- Administration calls `GET /listings/all` and `PATCH /listings/:id` with `{ "status": "removed" }` or `{ "status": "active" }`.

## Deployment

Online, the service runs on {{BACKEND_PLATFORM}}, and the public reaches it only through the gateway at {{GATEWAY_URL}} under `/listings`. The frontend that calls it is on Vercel at {{SITE_URL}}. Locally it listens on port 3002. The Render blueprint (`render.yaml`) defines it as `bidz-cs425x7-listing`. See the System architecture document (section “Deployment”).

Environment variables: `PORT`, `MONGODB_URI`, `JWT_SECRET`, `FRONTEND_URL`, `ACCOUNT_SERVICE_URL`.

## Running and testing

See the System architecture document (section “Running and testing”). Screenshots: browse, listing details, create listing, my listings, featured (ISR), categories (SSG).

The end-to-end script creates a listing, checks that a sold listing disappears from browsing, and checks that the offer count goes up when an offer is placed.

## Screenshots

![Browse](screenshots/market.png)

![Listing details](screenshots/listing-details.png)

![Create listing](screenshots/create-listing.png)

![My listings](screenshots/my-listings.png)

![Featured (ISR)](screenshots/featured.png)

![Categories (SSG)](screenshots/categories.png)
