# Deploying Bidz online

| Part | Platform | Why |
|---|---|---|
| Frontend (Next.js) | Vercel | built for Next.js, supports SSR, SSG and ISR |
| 8 services + API gateway | Render (Blueprint `render.yaml`) | they need long-running servers: WebSockets (chat), SSE (admin traffic) and long polling (notifications) do not fit Vercel's short serverless functions |
| Databases | MongoDB Atlas | already used |

## 1. MongoDB Atlas
Network Access -> Add IP Address -> **Allow access from anywhere (0.0.0.0/0)**. Render's addresses change, so a fixed list does not work.
(The database user and password stay protected by the connection string.)

## 2. Backend on Render
1. Render dashboard -> **New -> Blueprint** -> connect the GitHub repo -> choose the branch with `render.yaml`.
2. Render shows the nine services. It asks for three secrets, once, because they are shared:
   - `MONGODB_URI`: the same Atlas connection string you use locally (each service picks its own database in code)
   - `JWT_SECRET`: the same value as in your local `.env` files (any 32+ character text; all services must match)
   - `WEBHOOK_SECRET`: any long random text
3. Click Apply. The first build takes several minutes.
4. If Render says a service name is taken, change the prefix `bidz-cs425x7` in `render.yaml` (find and replace) and apply again.
5. Check: open `https://bidz-cs425x7-gateway.onrender.com/health`. It should list all services as `up`.

Free plan: a service sleeps after ~15 minutes without requests, and the first request wakes it in ~30-60 seconds.
Open the site and `/health` a minute before a demo. The free allowance (750 instance-hours a month per workspace)
does not cover nine services running all month, so for the project discussion use a paid plan for that day, or wake them first.

## 3. Frontend on Vercel
1. Vercel -> **Add New -> Project** -> import the repo -> **Root Directory: `frontend`**.
2. Environment Variables (all of them, Production):
   - `NEXT_PUBLIC_MOCK_ACCOUNT`, `_LISTINGS`, `_OFFERS`, `_BALANCE`, `_DEAL`, `_NOTIFICATIONS`, `_ADMIN` = `false`
   - `NEXT_PUBLIC_ACCOUNT_URL`, `_LISTINGS_URL`, `_OFFERS_URL`, `_BALANCE_URL`, `_DEAL_URL`, `_NOTIFICATIONS_URL`, `_ADMIN_URL`, `_CHATTING_URL`
     = `https://bidz-cs425x7-gateway.onrender.com` (all eight are the gateway)
3. Deploy. Copy the address Vercel gives you (for example `https://your-site.vercel.app`).
4. Back in `render.yaml` set `FRONTEND_URL` to that address (find and replace `https://bidz-cs425x7.vercel.app`), push, and let Render redeploy.
   Without this the browser blocks the calls (CORS).

## 4. Check it works
1. Open the Vercel address and sign up (new account gets 10 credits).
2. `/featured` (ISR), `/categories` (SSG), `/members/<id>` (SSR) load.
3. Two accounts: place an offer, accept, chat, confirm the deal.
4. Make yourself admin: in Atlas, `bidz-account` -> `users` -> set `role` to `admin`, then sign in again.

## Environment variable names (no secrets)
- Every service: `PORT` (set by Render), `FRONTEND_URL`, `MONGODB_URI`, `JWT_SECRET`, `NODE_VERSION`
- Offers and Deal: `WEBHOOK_SECRET`
- Service addresses: see each `.env.example`, and `render.yaml` for the deployed values
