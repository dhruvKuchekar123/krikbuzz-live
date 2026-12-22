# Krikbuzz Live

Step 1.4 provides a [hosted status page](https://krikbuzz-live-production-7ddbf1ef.up.railway.app/),
HTTP health, a WebSocket transport check and a MongoDB startup check.
Match simulation and ball replay are pending.

## Run locally

Use Node.js 22.12 or newer and npm. Run from the repository root.

```sh
npm ci
npm test
npm run build
npm start
```

Open [the status page](http://localhost:3000/) or [the health endpoint](http://localhost:3000/api/health).
Stop the server with Ctrl+C. Rebuild after changing the client and restart after changing the server.

Express serves the React build and API on the same port. Set PORT in the environment
or in an optional root .env file to override 3000. Health and socket checks work without credentials.
Set MONGODB_URI only on the server to enable the Atlas startup check on the krikbuzz database.
Keep real credentials out of .env.example and client code.

## Checks

The Node test runner starts an isolated HTTP server on a temporary port.
It checks the exact health response and the JSON error for unknown API routes.
Health confirms that the HTTP server responds. It does not test MongoDB or Gemini.

Verified locally on Windows with Node 22.17.0 and npm 11.12.0. A clean install from
the cached lockfile packages succeeded, both HTTP tests passed, and Vite built the
client. The server on a custom port returned HTTP 200 for the page, JavaScript,
CSS and health route with the exact health body `{"status":"ok"}`.

Run the transport checks against a running local server or the hosted service.

```sh
node tools/check-service.js
node tools/check-service.js https://krikbuzz-live-production-7ddbf1ef.up.railway.app
```

## Step 1.5 authentication

Set MONGODB_URI and a random JWT_SECRET of at least 32 bytes in the server environment
or ignored root .env. Use separate secrets for local and production. Restart after changes.
The API waits for the unique normalized email index before accepting signups. Passwords
use bcrypt cost 12. Send the JWT as a bearer token to GET /api/auth/me.

To create a new admin, supply ADMIN_NAME, ADMIN_EMAIL and ADMIN_PASSWORD through a trusted
local environment with MONGODB_URI, then run `npm run seed:admin`. Clear the admin variables
afterwards. This command only inserts new accounts. There is no default admin password.

Run `npm test` without network access. With MONGODB_URI in the shell, run
`node tools/check-auth.js` to test a local server against Atlas. Add `--live` only when
the local URI points to the same Krikbuzz database as the deployed service. The checks
create a temporary fan and admin with random credentials and remove them in cleanup.

See the [AI capacity tests](docs/AI-CAPACITY.md), [deployment notes](docs/HOSTING.md),
[roadmap](docs/ROADMAP.md) and [API contract](docs/API.md).
