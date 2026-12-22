# Refind

A second-hand marketplace built as microservices: a Next.js frontend, one API gateway and eight NestJS services, each with its own MongoDB database.

```
Browser / Next.js server  ->  API gateway :8080  ->  account 3001 · listing 3002 · offers 3003 · balance 3004
                                                     deal 3005 · notification 3006 · administration 3007 · chatting 3008
```

## Run it

You need Node.js 24.9 or newer and a MongoDB (local, Docker or Atlas).

```
node tools/bidz.mjs install
node tools/bidz.mjs env       # put MONGODB_URI=... in .env.setup first if you use Atlas
node tools/bidz.mjs build
node tools/bidz.mjs start     # http://localhost:3000, stop with: node tools/bidz.mjs stop
```

Check it with `node scripts/e2e-services.js`, and through the gateway with `GATEWAY=http://localhost:8080 node scripts/e2e-services.js`.

## Read more

- `frontend/CONTRACT.md`: what every service must accept and return
- `docs/service-docs/`: one document per service and one for the whole system
- `docs/DEPLOYMENT.md`: putting it online
