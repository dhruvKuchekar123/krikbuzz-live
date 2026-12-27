# Krikbuzz Live

A mobile-first cricket match centre with a continuously running demo match, live
scorecards, ball-by-ball commentary, predictions, fan chat and match questions.

**Live demo:** [Open Krikbuzz Live](https://krikbuzz-live-production-7ddbf1ef.up.railway.app/)

## Features

| Feature | How it works |
|---|---|
| Accounts | Signup, login, JWT sessions, fan and admin roles, and recovery codes |
| Live match | A simulator produces a delivery every 2.5 seconds and saves it in MongoDB |
| Realtime | WebSockets send sequenced balls. Reconnecting clients replay missed balls first |
| Scorecard | Runs, wickets, extras, legal overs, strike rotation and run rates |
| Predictions | Pick the next over's runs bucket before it starts. Scores update the leaderboard |
| Fan chat | Live match chat with rate limiting and moderation |
| AI | Gemini commentary templates, grounded match questions and three-highlight innings summaries |
| Extras | Offline scorecard, voice questions and wicket notifications on supported devices |

The match is simulated, not a real international match. AI commentary uses validated
templates with stored delivery facts. The live feed does not wait for model responses.

## Run locally

Use Node.js 22.12 or newer, npm and a MongoDB 8 replica set. Redis is optional for
the local single-hub setup.

```sh
npm ci
cp .env.example .env
```

On Windows PowerShell, use `Copy-Item .env.example .env` instead of `cp` if needed.
Set the following values in the root `.env` file.

| Variable | Purpose |
|---|---|
| `PORT` | HTTP port, defaults to 3000 |
| `MONGODB_URI` | MongoDB replica-set connection for the `krikbuzz` database |
| `JWT_SECRET` | Random server secret of at least 32 bytes |
| `GEMINI_API_KEY` | Server-side Gemini key for AI features |
| `REDIS_URL` | Optional Redis connection for shared WebSocket broadcasts |

```sh
npm run build
npm start
```

Open [localhost:3000](http://localhost:3000/). Create a fan account from the login
screen. Save the recovery code shown at signup privately. There are no default
test credentials. For local admin setup, see the authentication section in
[development notes](DEVELOPMENT-NOTES.md).

## Tests

```sh
npm test
node tools/check-service.js
```

The service check needs a running local server. To measure the public demo with
50 fans and 100 balls, run `node tools/check-live-balls.js --public`. This is a
live load test. See [walkthrough and recorded results](docs/WALKTHROUGH.md) for
observed timing, replay results and limitations. HTTP health alone does not
confirm database or AI availability.

## Documentation

- [Architecture](ARCHITECTURE.md)
- [API and WebSocket contract](docs/API.md)
- [Database design](docs/DATABASE.md)
- [Deployment notes](docs/HOSTING.md)
- [AI capacity measurements](docs/AI-CAPACITY.md)
- [Development notes](DEVELOPMENT-NOTES.md)

## AI usage log

Codex assisted with planning, implementation, tests and documentation. Gemini is
used by the app for commentary templates, question classification, moderation
and innings summaries. Match numbers are calculated from stored data by the server.
Review the code and run the checks before the interview.
