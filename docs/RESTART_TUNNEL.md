# Backend on your own computer, published through a tunnel

The website is on Vercel (folder `frontend`). The backend runs on your computer. A Cloudflare quick tunnel makes only the gateway (port 8080) public.
The tunnel address changes every time it restarts, so Vercel must be updated each time.

To let Claude do it, open Claude Code in the project folder and write: `Read docs/RESTART_TUNNEL.md and restart the tunnel.`

Never print `.env` values or tokens.

## 1. Start the backend
- Check `http://localhost:8080/health`. If it does not answer, run `node tools/bidz.mjs start` (or `scripts/start-all.ps1` on Windows).
- All eight services in `/health` must say `up`.

## 2. Allow the website (once)
- In `api-gateway/.env` set `FRONTEND_URL=http://localhost:3000,https://YOUR-SITE.vercel.app` and restart the gateway. The gateway accepts several addresses separated by commas.

## 3. Start the tunnel
- Program: `cloudflared`, from the latest release at github.com/cloudflare/cloudflared. On Windows save `cloudflared-windows-amd64.exe` as `scripts/bin/cloudflared.exe` (that folder is not in git).
- Stop an old tunnel first if one is running.
- Run `cloudflared tunnel --url http://localhost:8080 --no-autoupdate` in the background and find `https://<words>.trycloudflare.com` in its output. It takes 10 to 20 seconds.
- Test it: `curl <address>/health` must show `"status":"ok"`.

## 4. Point Vercel at the new address
In the `frontend` folder, set these eight production variables to the new address, with no slash at the end:
`NEXT_PUBLIC_ACCOUNT_URL`, `NEXT_PUBLIC_LISTINGS_URL`, `NEXT_PUBLIC_OFFERS_URL`, `NEXT_PUBLIC_DEAL_URL`,
`NEXT_PUBLIC_BALANCE_URL`, `NEXT_PUBLIC_NOTIFICATIONS_URL`, `NEXT_PUBLIC_CHATTING_URL`, `NEXT_PUBLIC_ADMIN_URL`

For each one: `printf '%s' "<address>" | vercel env add NEXT_PUBLIC_ACCOUNT_URL production --force`

The seven `NEXT_PUBLIC_MOCK_*` variables stay `false`. If Vercel says you are not logged in, run `vercel login` yourself.

## 5. Redeploy and test
- In `frontend`: `vercel deploy --prod --yes`. A redeploy is needed because Next.js puts these addresses into the site when it is built.
- Test: `curl -i -X POST <address>/auth/login -H "Origin: https://YOUR-SITE.vercel.app" -H "Content-Type: application/json" -d '{"email":"x@x.com","password":"wrongpass1"}'`
  Expect `401` and `Access-Control-Allow-Origin: https://YOUR-SITE.vercel.app`.

## Good to know
- The computer must stay on, awake and online, or the site stops working.
- On a new network, MongoDB Atlas must allow that address under Network Access.
- If a network blocks the tunnel, a phone hotspot usually works.
