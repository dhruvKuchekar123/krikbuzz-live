# Krikbuzz Live architecture

## Components

```text
React client
  | HTTP requests                 | WebSocket subscription
  v                               v
Express API and simulator     WebSocket workers (1 or 2)
  |           |                    ^
  |           +---- Redis Pub/Sub -+  (two-worker deployment)
  v
MongoDB replica set
  ^
  | stored facts and results
AI background work <----> Gemini
```

The API also serves the built client. In the single-worker local setup, the
WebSocket hub runs in the API process. The production container runs two socket
workers and local Redis. One simulator owns the match clock.

## Delivery flow

1. The simulator generates a delivery every 2.5 seconds.
2. The scoring engine calculates the new score and legal-ball count.
3. MongoDB commits the delivery and updated match state together.
4. The hub broadcasts the committed ball. AI commentary is handled separately
   so model latency cannot hold up the score.
5. Clients apply increasing sequence numbers. On reconnect they send their
   last applied sequence, receive missed balls in order, then resume live updates.

## Data model

| Data | Purpose |
|---|---|
| Users | Accounts, roles and session-related data |
| Matches and innings | Current score, teams, cycle and innings state |
| Balls and overs | Sequenced deliveries and over totals |
| Predictions | One pick per fan and over, with settlement points |
| Chat | Approved messages for the match |
| AI results | Commentary and innings summaries |

See [database design](docs/DATABASE.md) for the detailed model and indexes.

## Decisions and trade-offs

- MongoDB transactions keep score and ball history consistent. They require a
  replica set, including for local development.
- Redis distributes events between socket workers. MongoDB remains the source
  of truth for replay.
- AI uses stored match facts. Server code calculates statistics and rejects
  unsupported questions. Commentary can reuse validated templates when outcomes
  repeat, reducing model calls.
- Two workers in one container help distribute connections but share a machine
  and failure domain. More hosts would need a shared Redis service and a single
  simulator owner.
- The live load test measures observed latency, including clock uncertainty.
  A passing run does not guarantee the same timing on every network.

See [API contract](docs/API.md) and [walkthrough](docs/WALKTHROUGH.md) for
examples and recorded test results.
