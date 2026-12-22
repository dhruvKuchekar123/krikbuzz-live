# System architecture

[Product](PRD.md) · [Storage](DATABASE.md) · [HTTP and WebSocket](API.md)

## One deployable application

| Part | Responsibility |
|---|---|
| React, Vite, Tailwind, JavaScript | Render confirmed state, submit actions, track the last applied sequence and reconnect. |
| Node.js, Express and native ws | Serve the built UI, REST and WebSocket from the same HTTPS origin. Authenticate, validate, authorize and broadcast. |
| Simulator and scoring service | Run one timer per match, calculate outcomes and serialize match changes. |
| MongoDB replica set with Mongoose | Persist facts, enforce unique indexes and commit related writes together. Confirm transaction support before building on it. |
| Background AI worker | Read pending deliveries, call the model with timeouts, validate and publish one line. Keep model inference outside the WebSocket process. |

Run a single Node instance with one simulator owner. Disable parallel replicas and overlapping deploys. Use a database version check as a second guard. React never starts the timer. Keep model keys, signing keys and database credentials on the server. Restrict browser origins and never expose the model port publicly.

## What happens every 2.5 seconds

1. Take the next scheduled tick even with zero viewers. Use a monotonic schedule, track deadline misses and prevent overlapping writes. An admin request cannot create another timer.
2. Read the active innings. Choose a legal event for the current game state. Assign the next permanent match sequence. Apply batting, bowling, extras and strike rules once.
3. Commit the ball, next score, over state, AI pending status and any end-of-over or result marker in one transaction. Roll back together on failure. Never publish a failed write.
4. Immediately send a small ball message with the confirmed score to this match's subscribers. Encode once per ball. Do not wait for AI, chat or leaderboard work. Disconnect a slow socket with a bounded queue so it can replay safely.
5. Workers settle completed overs and add commentary. Publish their updates separately. On restart, find unfinished jobs in storage and resume. Close sockets on lost broadcast continuity so clients reconnect from their own cursors.

## Cricket rules and examples

- A delivery consumes one sequence number. A legal delivery also advances the legal-ball count. Wide and no-ball are mutually exclusive. Track batter runs separately from extras. For the first release simulate standard scoring shots, dots, ordinary legal wickets, one-run wides and no-balls with bat runs. Support a free hit after a no-ball and carry it through illegal deliveries. Avoid generating unsupported dismissal combinations.
- Rotate strike for odd completed runs, excluding automatic penalty runs. Switch ends after six legal balls. Replace a dismissed striker if play continues. Use a new bowler each over, no consecutive overs, at most four overs per bowler.
- Display overs as the quotient and remainder of legal balls divided by six. Run rate equals six times runs divided by legal balls. At zero legal balls show a dash. Round only for display.
- At 145/4 after 93 legal balls display 15.3 and 9.35. Chasing 187 requires 42 off 27 balls at 9.33 per over. Stop displaying required rate once the game ends.
- End an innings at 120 legal balls, ten wickets or a successful chase, including a winning extra. Target equals first innings total plus one. Resolve a tie without a super over. Preserve the final ball and result before advancing.
- Reference over: 1, Wd, 0, 1, 6, Wd, 4, 1. Expect eight sequence increments, six legal balls and 15 runs. The displayed delivery number may repeat.

## Recovery without a race

1. A fresh page requests one consistent snapshot with its sequence and recent balls. Connect using that sequence. For a returning page with existing state use the last contiguous sequence actually applied.
2. Register the connection in buffering mode first. Capture the latest committed sequence H. Read every ball in the interval (since, H] in ascending order using the compound index. Stream batches internally without truncating results.
3. Send replay first. Discard buffered duplicates through H, drain later balls in order and switch to live mode without yielding between the final empty check and switch.
4. Ignore an already applied sequence. If 105 arrives after 103, keep the cursor at 103 and request recovery. Never acknowledge 105 first. Retry with short exponential backoff and jitter.
5. Only balls advance this cursor. Merge commentary by sequence. Refresh recent commentary, chat, leaderboard and prediction status after reconnect. Heartbeats reveal dead connections.

Example: the client has 100, storage has 105 and 106 appears during recovery. The client must see 101 through 106 exactly once. Also test crossing an innings and a cycle boundary.

## Prediction timing

Use one ordered match write queue for prediction acceptance and simulator ticks. Recheck the actual server deadline, current cycle, innings and open over inside the guarded write. Reserve the over before generating its first outcome. A stale client clock or concurrent tabs cannot override the lock. Sum all team runs including extras. Settle each pick only while pending. Rank from settled records to avoid duplicate increments.

## AI boundaries

- Commentary receives only current delivery facts, including batter, bowler, runs, extras and dismissal. No invented shot directions, player milestones or future events. Validate against those facts. Enforce one short line. Persist failures for retry. If a factual temporary label is visible, mark it pending and exclude it from AI success counts.
- Ask uses the LLM to choose an allowed intent and player from a fixed list. Reject unknown intents, ambiguous names and outside knowledge. Use fixed database queries and server-rendered answers at a known sequence. No model-written database commands or generated numeric facts. Include tied top scorers. Recompute after new deliveries.
- Chat checks identity, length and a rolling per-user rate limit before AI. Treat input as untrusted content. Combine simple abuse checks with model classification. Never save or broadcast an unapproved message. On moderation outage return 503.
- Benchmark sustained throughput above 24 commentary lines per minute with concurrent chat and questions. A growing backlog fails the test. Reserve separate capacity for moderation. At 2.5 seconds per ball a full day needs 34,560 lines.

## Deployment decision

Try [Oracle Always Free](https://docs.oracle.com/en-us/iaas/Content/FreeTier/freetier_topic-Always_Free_Resources.htm) with a private Ollama process and a small Qwen model if capacity, account approval and CPU tests pass. Prefer a nearby region. Use a TLS reverse proxy with WebSocket upgrades. Alternative: [Northflank Sandbox](https://northflank.com/pricing) with a verified external AI quota. Both may require payment verification. Stop before payment or paid conversion. Test public TLS, WebSocket and idle behavior immediately. No host or model is provisioned or guaranteed by this plan.

Use [Atlas Free](https://www.mongodb.com/docs/atlas/reference/free-shared-limitations/) with a shared connection pool and track storage and transfer. Check actual bytes per ball including indexes. Never silently delete replay history to fit a quota.

## What breaks at 100,000 fans?

A 1 KB event sent to 100,000 fans every 2.5 seconds averages roughly 40 MB/s before overhead, with a burst on each delivery. Likely pressures include outbound bandwidth, socket memory and reconnect reads. Measure before claiming capacity. Scale later with multiple hubs, one simulator owner, Redis pub/sub for fan-out, cached snapshots and database replay for missed events. Pub/sub alone does not recover missed balls.
