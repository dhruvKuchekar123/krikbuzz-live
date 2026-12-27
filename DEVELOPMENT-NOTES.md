# Krikbuzz Live

Open the [match centre](https://krikbuzz-live-production-7ddbf1ef.up.railway.app/) to follow the demo.
The React client reads the current score, subscribes to sequenced WebSocket deliveries,
and reconnects from its last contiguous sequence. The server commits the score and ball
in one MongoDB 8 transaction before publishing the delivery.

Fans can sign in, predict the next over, view the leaderboard, chat and ask about stored
match statistics. Set GEMINI_API_KEY on the server to enable Gemini moderation, question
classification and commentary. The commentary worker validates and caches an AI phrase
per outcome and fills in the actual striker for each delivery. The scorer never waits for Gemini.

Run `node tools/check-release.js --live-ai` with GEMINI_API_KEY and MONGOD_PATH set
for a disposable replica-set test. Run `node tools/check-live-balls.js --public`
to measure reconnect order and 50 concurrent fans across 100 public deliveries.

## Run locally

Use Node.js 22.12 or newer and npm. Run from the repository root.

```sh
npm ci
npm test
npm run build
npm start
```

Open [the match centre](http://localhost:3000/) or [the health endpoint](http://localhost:3000/api/health).
Stop the server with Ctrl+C. Rebuild after changing the client and restart after changing the server.

Express serves the React build and API on the same port. Set PORT in the environment
or in a root .env file to override 3000. The health route can run without credentials.
Copy .env.example to .env before starting the full app. Set MONGODB_URI to a MongoDB 8
replica set with read/write access to the krikbuzz database, JWT_SECRET to a random
secret of at least 32 bytes and GEMINI_API_KEY to your server-side Gemini key.
Keep real credentials out of .env.example and client code.

## Checks

See the [demo guide and measured results](docs/WALKTHROUGH.md).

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

## Day 2 Step 2.1 scoring

Run `node --test server/scoring.test.js` for scoring alone or `npm test` for the full suite.
The engine in [server/scoring.js](server/scoring.js) is independent of HTTP, timers and storage.

~~~js
import { createMatch, scoreDelivery, scorecard } from './server/scoring.js'

const first = scoreDelivery(createMatch(), { type: 'noBall', runs: 1 })
const next = scoreDelivery(first.state, { type: 'shot', runs: 4 })
console.log(scorecard(next.state)) // 6/0 after 0.1 overs
~~~

- Each call returns a new state, the delivery frame and the affected over. Save the returned
  over even when the new state already points to the next over. Only legal balls advance overs.
- Supported inputs are shot or noBall with bat runs 0, 1, 2, 3, 4 or 6, wide with no other
  fields, or wicket with dismissal bowled, caught or lbw. Wides and no-balls add one extra.
  A no-ball carries a free hit until the next legal delivery. The demo excludes run-outs,
  byes, leg-byes, multi-run wides and super overs. Unsupported inputs throw.
- The player IDs use team codes and batting positions. Positions 7 through 11 rotate as bowlers.
  Overs start at 1. A delivery label of 0.6 ends the first over when legal, with 1.0 on the scorecard.
  Run rate is null until the first legal ball. Display it as a dash.
- Keep the first innings snapshot at inningsBreak, then call startChase(state) to swap teams
  and continue the sequence. Use chaseInfo(state) for runs needed, balls left and required rate.
  On finished, preserve the result before creating a new cycle with the previous lastSeq.

Local verification passed all 19 scoring tests and 25 total tests. The reference over yielded
15 runs from eight deliveries and six legal balls. A fixed two-innings test checked 320 deliveries
against player, extras, bowler and over totals.

## Day 2 Step 2.2 simulator

With MONGODB_URI configured, npm start automatically advances demo every 2.5 seconds.
Each transaction stores the immutable delivery, current match snapshot, innings and over.
The persisted deadline and transaction write conflicts serialize ticks across overlapping
processes. On restart the next delivery resumes from the saved score. The clock resumes
at normal pace after downtime. Admin POST /api/matches/demo/simulate returns running status.

Run node tools/check-simulator.js with MONGODB_URI to exercise two accelerated cycles
and concurrent ticks in an isolated temporary match. On an idle demo database, run
node tools/check-simulator-restart.js to exercise two real backend processes in sequence.
This second check appends demo deliveries and preserves them. The verification observed
sequence 1 through 9, a restart after 5 and a maximum active interval of 2,510 ms.

See the [AI capacity tests](docs/AI-CAPACITY.md), [deployment notes](docs/HOSTING.md),
[roadmap](docs/ROADMAP.md) and [API contract](docs/API.md).

## Testing the two WebSocket instances

The production Dockerfile starts a loopback-only Redis server with persistence disabled and two WebSocket workers.
One API process owns the simulator and the MongoDB write path. Workers subscribe before accepting connections.
Only the socket handoff uses process IPC. All live match frames use Redis Pub/Sub. On Redis disconnect,
affected clients reconnect and recover committed balls from MongoDB.

For local development, set REDIS_URL to an isolated Redis endpoint to enable the same two-worker path.
Without REDIS_URL the local server uses a single in-process hub. Never share the test channel with production.
To exercise the two workers, set TEST_REDIS_URL to a dedicated local Redis, set MONGOD_PATH to MongoDB 8,
and run `node tools/check-release.js`. The check uses a disposable MongoDB replica set and tests 50 fans,
100 balls, cross-worker reconnect and chat delivery. Run `node tools/check-live-balls.js --public`
to measure the deployed website with clock uncertainty included.
