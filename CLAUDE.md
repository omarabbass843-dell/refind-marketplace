# Bidz: rules for working on this repository

- `frontend/CONTRACT.md` is the agreement between the frontend and the services. Keep paths, field names, status codes and `message` texts as written there. When a change is really needed, change the contract, the service, `frontend/src/api/<service>.ts` and the service's document together.
- A service never reads another service's database. It asks over HTTP.
- Pages and components never call `fetch` for service data. They use `frontend/src/api`, `frontend/src/lib` or `request()`.
- Money is integer cents. Credits are whole numbers. Dates are ISO strings.
- The folder name `adminstration-service` is misspelled on purpose. Scripts and `render.yaml` use it.
- Never print or commit values from `.env`, `.env.local` or `.env.setup`.
- After a change, build the folder you touched and run `node scripts/e2e-services.js` with everything started.
