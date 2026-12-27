# Krikbuzz Live demo guide

Open the [match centre](https://krikbuzz-live-production-7ddbf1ef.up.railway.app/)
and the [current snapshot](https://krikbuzz-live-production-7ddbf1ef.up.railway.app/api/matches/demo).
Keep a second browser profile open to show fan chat. Use a fresh fan account.

## 20-minute walkthrough

| Minutes | Demonstrate | Code to open |
|---|---|---|
| 0 to 3 | Sign up, sign out and log in. Signup rejects a supplied role. A fan receives 403 on simulate. The server verifies the JWT and loads the current role. | [Authentication](../server/auth.js) |
| 3 to 6 | Compare runs, wickets and legal balls with the scorecard. A wide adds an extra. A no-ball adds an extra and a free hit. Neither advances the over. | [Scoring](../server/scoring.js), [simulator](../server/simulator.js) |
| 6 to 9 | Record lastSeq, disconnect for 11 seconds, reconnect and compare recovered sequences with the balls endpoint using the recorded cursor. | [Hub](../server/sockets.js), [client](../client/useMatch.js) |
| 9 to 12 | Pick early in an over. Show the saved pick, lock and leaderboard after the predicted over. An exact pick earns 10 points, a neighboring bucket earns 3 and a distant bucket earns 0. | [Predictions](../server/predictions.js) |
| 12 to 16 | Post a cricket comment, check the other profile and ask who the top scorer is. Ask who will win tomorrow to demonstrate refusal. Inspect the commentary in a live ball frame and explain how a missing template is handled. | [Chat](../server/chat.js), [questions](../server/ai-ask.js), [commentary](../server/ai-commentary.js) |
| 16 to 20 | Explain the public load results, first scaling bottleneck and limits of the free deployment. | [Load test](../tools/check-live-balls.js) |

## How recovery and accuracy work

- The simulator commits the match, ball, innings and over in one transaction. The unique match and sequence index protects history. A cached snapshot must match the persisted sequence and version. A conflicting prediction causes a fresh read. The hub publishes after commit.
- A joining socket enters a buffer before the database head is read. The hub streams the exclusive interval from the last received sequence through that head, sends synced, then flushes newer buffered balls. The browser ignores duplicates and reconnects on a gap. Chat and commentary never move the ball cursor.
- A unique index enforces one prediction per fan, cycle, innings and over. The first delivery locks the over, including a wide. An unfinished over is void. Rankings reset each cycle.
- Exact supported questions go straight to the stored figures. For conversational requests such as "Can you tell me the top scorer?", Gemini checks the allowed intent. Server code computes every statistic. Unsupported questions receive a refusal. Moderation blocks before persistence. When the provider is unavailable the service can return 503 for model-dependent requests.
- The commentary worker validates Gemini phrases against allowed fragments for each delivery outcome. At startup it loads saved templates into memory. On a cache hit, the simulator fills in the current player's name and stores and broadcasts the line with the ball. It never waits for Gemini. On a miss, the UI shows a factual "Ball update" while the worker generates or retrieves the template and sends "AI commentary" for that sequence. Failed attempts stay queued. Repeated outcomes can reuse wording.

## Checks on 27 December 2026

### Submission check for f1e704f

The [public test](https://github.com/dhruvKuchekar123/krikbuzz-live/actions/runs/52135069578) received all 5,000 deliveries across two hubs, 25 fans each. All 100 sequences from 67997 through 68096 had consistent Gemini template commentary on arrival. The strict latency test failed. Of 5,000 deliveries, 4,990 were confirmed below one second, one exceeded the limit and nine had clock uncertainty spanning the threshold. The p95 upper bound was 417 ms and the maximum upper bound was 1,534 ms. The reconnect probe replayed 67993 through 67995 in order before live sequence 67996.

- The public prediction for cycle 284, innings 2, over 18 earned three points for a 6-10 pick against 16 runs. Duplicate and late picks were rejected. Chat and leaderboard updates arrived over WebSocket.
- The score reconstruction covered 150 deliveries. The separate history check found commentary on all 101 returned balls. Three completed innings had three Gemini highlights each.
- The production service worker served eight cached assets in an offline simulation. Notification display was mocked. Microphone recognition and device push delivery need a supported device with permission.

### Earlier checks

| Check | Observed result |
|---|---|
| Public history | 301 consecutive deliveries checked against the preceding score, including extras, wickets, legal balls, overs and run rate. Maximum creation gap 2,505 ms. All 301 had commentary. |
| Public prediction | Cycle 219, innings 2, over 9. The 6-10 pick earned 10 points for 9 runs. A duplicate returned 409. The live leaderboard updated. |
| Chat and Ask | Approved chat arrived by WebSocket. Six concurrent abusive requests produced five 422 responses and one 429. A future outcome was refused. |
| Player questions | In cycle 243, English and Hinglish questions both returned Sipho Nkosi with 19 runs off 8 balls and Andre Venter with 4 wickets. The batting figures and replay confirmed the answers. Use a player from the current scorecard during the demo. Ambiguous names prompt clarification. |
| Team rotation | Australia finished at 153/10 on sequence 53481. England vs New Zealand started on 53482. The open browser switched fixtures without a manual refresh. |
| Browser | Edge at 320, 390, 768 and 1440 pixels opened all six tabs without horizontal overflow. Escape closed the login dialog. Offline reload showed 167/0 and reconnect updated to 169/1. |
| Authentication | Public signup and login passed. An invalid token received 401 on simulate on retry after one timeout. A signed-in fan received 403. Admin acceptance and role revocation were checked locally. |
| Ask | Direct and conversational top-scorer questions returned Owen Hartley with 87 runs. The live replay confirmed the score. The Hinglish wicket query returned Will Archer with one wicket. A question about tomorrow's winner was refused. |
| Automated checks | 45 tests passed in the default run. The skipped prediction integration test passed separately on a disposable MongoDB 8 replica set. Production build and public WebSocket handshake, ping and close passed. |

### Redis WebSocket results

The [public retest of 4d088ad](https://github.com/dhruvKuchekar123/krikbuzz-live/actions/runs/52118768707)
passed the strict 1,000 ms check. Both instances served 25 fans each. All 50 fans received
sequences 64821 through 64920 in order. All 5,000 upper bounds were below one second,
with p95 at 424 ms and maximum at 791 ms. The separate reconnect probe switched from
instance 2 to 1, received 64817 through 64819 in order, then received 64820 live.
The PC probe switched from 1 to 2 and replayed 64826 through 64829 before live 64830.

The closing ball and prediction settlement now share a single database bulk write inside
the transaction. Heartbeats are spread over ten seconds. Maximum time before fan-out was
190 ms in the retest. The earlier run had no per-delivery transport traces, so these
measurements cannot establish the exact reason for the two previous late arrivals.
The server now logs slow socket writes and the test reports slow deliveries by worker.

#### Earlier Redis measurements

In the [two-process integration test](https://github.com/dhruvKuchekar123/krikbuzz-live/actions/runs/52094342485),
25 fans connected to each instance. All 5,000 deliveries arrived in order. The maximum delay
was 49 ms on the Linux runner and 27 ms in the Windows loopback test. An additional client
switched from instance 1 to 2 and received three missed balls before 97 live deliveries.

The [first public Redis run](https://github.com/dhruvKuchekar123/krikbuzz-live/actions/runs/52095014436)
delivered all 5,000 balls across both workers. The upper bound was 502 ms at p95 and 1,049 ms
at maximum. One measurement was uncertain, so the strict timing assertion failed. The replay probe
switched from instance 2 to 1, recovered sequences 59870 through 59872 and then received 59873 live.

The [second public Redis run](https://github.com/dhruvKuchekar123/krikbuzz-live/actions/runs/52116919313)
again delivered 100 consecutive balls to all 50 fans, 25 per worker. The reconnect probe recovered
64437 through 64439 on worker 1 after leaving worker 2, followed by 64440 live. Of 5,000 deliveries,
4,998 arrived under one second and two were confirmed late. The p95 upper bound was 543 ms and
the maximum was 1,387 ms. Time to fan-out peaked at 376 ms. The precise cause of the delay
after fan-out remains unresolved. This earlier run failed the strict timing check.

### Earlier single-process WebSocket results

The test measures creation to receipt, including database time. The client bounds clock offset using server timestamps before and after the run. A pass requires every upper bound below one second. A separate connection tests replay. The 50 measured sockets do not automatically reconnect during the timed window.

| Network | Complete fans | Deliveries received | Confirmed below 1 s | p95 upper bound | Maximum upper bound |
|---|---:|---:|---:|---:|---:|
| [GitHub runner](https://github.com/dhruvKuchekar123/krikbuzz-live/actions/runs/52059529082) | 50/50 | 5,000 | 5,000 | 469 ms | 675 ms |
| Windows PC | 35/50 | 4,193 | 3,409 | 2,131 ms | 13,179 ms |

Both replay probes recovered three consecutive balls before the next live ball.
On the PC, 807 deliveries were missing, 583 arrived at least one second late and 201 were uncertain.
The 15 affected connections closed abnormally before the server's 30-second heartbeat timeout.
Time before broadcast peaked at 240 ms in both runs. The precise source of the transport failures remains unresolved.

## Bonus demo

### Innings summaries

After a completed innings, look below the delivery feed in Live or open Analysis. Use the selector to revisit the previous match. The final score, target or result, and a three-item scorecard recap appear immediately. Gemini edits the recap by choosing a lead and three distinct highlights from verified facts. The server fills in all names and numbers, rejects invalid selections and stores the edit on the completed innings. If generation fails, the card stays labelled "Scorecard recap" and the worker retries once. Each edit is shared across fans without delaying the simulator.

- On a supported browser, sign in, open Ask and choose Ask by voice. Allow microphone access, say "Who is the top scorer?", review the transcript and submit. Read answer aloud uses browser speech synthesis. Speech recognition uses English (India) and may depend on an external browser speech service. Typed questions remain available.
- Visit once online and wait for "Scorecard available offline". Install from the browser menu if desired. Disconnect and reload the root page. The app shows the last saved public scorecard with its sync time. Reconnect to resume updates. The service worker only caches versioned app files. Local storage holds the last public match snapshot separately from the existing session.
- Select Enable wicket alerts, grant notification permission and wait for a simulated wicket. Alerts are device-specific and remain enabled after logout. Select Wicket alerts on to unsubscribe. Browser push availability depends on the device, permissions and network.
- The server stores a generated Web Push signing identity in MongoDB and exposes only the public key to authenticated users. A committed wicket starts asynchronous encrypted delivery with a 60-second TTL. Expired subscriptions are removed. The release check exercises encryption and subscription handling without contacting a real push service.

## At 100,000 fans

The browser currently refreshes player figures from the snapshot endpoint on each live ball.
At 100,000 fans and one ball every 2.5 seconds that can average 40,000 snapshot requests per second in bursts.
First send player deltas over the existing socket and cache snapshots for initial joins.
The Docker deployment runs a single simulator and two independent WebSocket processes.
The HTTP process transfers upgraded sockets round-robin. Redis Pub/Sub distributes committed balls
and updates to both hubs. Disconnects trigger ordered replay from MongoDB using the last sequence.
Both hubs share one host, so a host failure affects both. For multiple hosts, move Redis to a private
shared service and route upgrades across hosts. Keep one simulator writer and load-test replay separately.

## Before judging

Check that the snapshot sequence advances and the live page receives a new delivery.
Health alone only verifies HTTP availability. Railway outbound addresses can rotate after deployment.
If matches return 503, compare the current service egress with the temporary Atlas entry and its expiry.
Check the expiry of the entry matching the active Railway replica. Older entries may have different expiry dates. Check free hosting and AI quotas before the demo.
