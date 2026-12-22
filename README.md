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

See the [deployment notes](docs/HOSTING.md), [roadmap](docs/ROADMAP.md) and [API contract](docs/API.md).
