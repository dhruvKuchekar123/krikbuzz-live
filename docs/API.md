# API contract

[Product](PRD.md) · [Database](DATABASE.md) · [Roadmap](ROADMAP.md)

Use one public HTTPS origin. Request and response bodies use JSON. Protected routes require Authorization with Bearer followed by the token. Use server-side role checks. Paths, required input fields, health response, replay envelope, Ask answer and WebSocket ball type and sequence come from the brief. Other response fields, status choices and optional routes below are our proposed conventions.

## Required HTTP routes

| Method and path | Access | Input | Success |
|---|---|---|---|
| GET /api/health | Public | None | 200 exactly {"status":"ok"} |
| POST /api/auth/signup | Public | email, password, name | 201 with token and user. Reject client-supplied roles. |
| POST /api/auth/login | Public | email, password | 200 with token and user |
| POST /api/auth/recovery-code | Signed in | password | 200 with a new recoveryCode. The previous code stops working. |
| POST /api/auth/reset-password | Public | email, recoveryCode, password | 200 with reset set to true. Consumes the code and revokes existing sessions. |
| GET /api/auth/me | Fan or admin | Bearer token | 200 with the current public user from the database |
| GET /api/matches | Public | None | 200 with matches array containing demo, current score, cycle, innings, lastSeq and openPrediction |
| GET /api/matches/:id | Public | None | Score, batting and bowling figures, chase, lastSeq, recentBalls and serverTime |
| GET /api/matches/:id/predictions/me | Fan or admin | Bearer token | Current cycle and the caller's predictions |
| GET /api/matches/:id/chat | Public | None | Latest 50 messages in the cycle, oldest first |
| GET /api/matches/:id/balls?since=100 | Public | Exclusive non-negative integer cursor | 200 with balls array containing every stored ball after 100 in ascending order. Empty array if caught up. |
| POST /api/matches/:id/predictions | Fan or admin | innings, over, bucket | 201 with prediction and pending status |
| GET /api/matches/:id/leaderboard | Public | None | 200 with cycle and leaderboard array of rank, userId, name, points and correctPicks |
| POST /api/matches/:id/chat | Fan or admin | text | 201 with approved message. Publish only after persistence. |
| POST /api/matches/:id/ask | Fan or admin | question | 200 with answer string, including an explicit refusal when unsupported |
| POST /api/matches/:id/simulate | Admin | Empty body allowed | 200 with matchId, running and lastSeq. Ensure exactly one active simulator. Repeated requests are safe. |

Replace :id with demo. Token responses contain a signed expiring JWT and public user fields id, email, name and role. Never return a password hash. Logout removes the local session. A rejected or expired token prompts login again.

### Step 1.5 implementation

Send JSON with exactly the signup or login fields above. The server lowercases and trims
email and trims names. Password whitespace is preserved. Signup always creates a fan.
The access token expires in 24 hours. Supply it as `Authorization: Bearer <token>`.
Only the database supplies the current role. Requests without a valid session receive
401 and authenticated fans receive 403 on simulate. Admin calls ensure the simulator is running and return the current sequence.

## Payload examples

Signup also returns a single-use recoveryCode. Save it privately when shown.
Existing fans can generate one from Recovery code after signing in. Only a digest
is stored. After a reset, sign in with the new password to issue a fresh code.
There is no email delivery. An account with neither password nor saved code
cannot be recovered through this flow.

| Action | JSON example |
|---|---|
| Prediction request | {"innings":1,"over":17,"bucket":"6-10"} |
| Chat request | {"text":"Great over!"} |
| Ask request | {"question":"Who is the top scorer?"} |
| Player runs | {"question":"How many runs did Ben Ashford score?"} |
| Wicket leader | {"question":"Who took the most wickets?"} |
| Answer based on example saved data | {"answer":"Top score is 65 runs by IND-03."} |
| Unsupported question | {"answer":"I can only answer questions from the stored match data."} |
| Conflict | {"error":{"code":"OVER_LOCKED","message":"This over has started."}} |

Use integer innings 1 or 2 and over 1 to 20. Accept only the exact string buckets 0-5, 6-10 and 11+. The server exposes the next eligible over explicitly. At 15.3 the current over is 16 and the next is 17. Close picks before the first delivery, including a wide. After an over ends keep that next pick open until its start. Offer innings two over one during the transition if available. No prediction for an unknown future cycle.

The three required prediction fields work without extra inputs. Our UI may also send cycle to reject a stale pick after a restart. Check the open window using server time and current state. Bind the authenticated identity on the server.

## Native WebSocket

Connect to /ws?matchId=demo&since=100 using WSS in production. Public read-only subscription. Use native JSON text frames without Socket.IO framing. Clients submit writes over authenticated HTTP.

Example delivery frame, also the shape used in the balls array:

    {"type":"ball","matchId":"demo","seq":101,"cycle":1,"innings":1,"over":16,"deliveryLabel":"15.3","legal":true,"strikerId":"IND-03","bowlerId":"AUS-02","batRuns":4,"extras":{"type":null,"runs":0},"totalRuns":4,"wicket":false,"scoreAfter":{"runs":145,"wickets":4,"legalBalls":93,"overs":"15.3","runRate":9.35},"commentary":null}

- With since, send every missing ball in increasing order before live balls. Explicit zero means full history. Without since, subscribe from the current point. The UI always provides the snapshot cursor.
- The HTTP balls route defaults to zero. Never silently trim the replay. Reject malformed or negative cursors. If a cursor exceeds the latest stored sequence, request a fresh snapshot.
- Only ball frames advance the replay cursor. A commentary frame carries matchId, ballSeq and text. A chat frame carries matchId, cycle and message. A leaderboard frame carries matchId, cycle and leaderboard. The HTTP snapshot supplies phase, cycle, innings and openPrediction. A synced frame reports the last replayed sequence. Live ball frames also carry fanoutAt in epoch milliseconds.
- Reject unknown matches before upgrade. Use heartbeats, bounded queues and backoff. Keep private account and prediction details out of public frames.

Step 2.4 runs one simulator and one WebSocket hub in the same process. Each successful
database transaction publishes its committed frame. During connection setup the server
registers the socket before reading the stored lastSeq. It replays through that sequence,
sends synced with lastSeq, then drains buffered newer frames before switching to live.
Only store a client cursor after applying a contiguous ball. On close 1013, reconnect
with that cursor. On close 1008 for a future cursor, fetch a fresh snapshot.
Heartbeats run every 30 seconds. The replay buffer holds up to 256 concurrent live
frames per socket and live sends check a 256 KiB socket backlog.

Run node --test server/sockets.test.js for a deterministic replay race and 50-client
fan-out checks. With a reachable replica set in MONGODB_URI and an idle demo database,
node tools/check-live-balls.js runs the normal local backend on port 38148. It checks
reconnect frames against HTTP replay, then times 100 consecutive live deliveries for
50 sockets. This command advances the stored demo. Both clocks share the same host.
Verification on a local MongoDB 8 replica set measured 5,000 deliveries, p95 30 ms,
maximum 35 ms, and zero late, missing, duplicate or out-of-order balls. A preceding
run timed out. Atlas connectivity timed out during this step. Public WSS latency
is scheduled for the Step 2.6 deployment test.

## Supporting routes for the UI

| Route | Purpose |
|---|---|
| GET /api/matches/:id | Consistent snapshot, player stats, recent balls, lastSeq, target and server time for first load |
| GET /api/matches/:id/chat | Latest approved messages in chronological order |
| GET /api/matches/:id/predictions/me | Private current picks, outcomes and awarded points after refresh |

## Errors and limits

Step 2.3 exposes the public match list, snapshot and replay routes. The snapshot
includes up to twelve recent deliveries across innings and cycle boundaries, oldest
first. Read its lastSeq and request /api/matches/demo/balls?since=N with that value
to resume. Replay captures the latest committed sequence at request start and
streams the full interval in ascending order as one JSON object. A future cursor
returns HTTP 409 with CURSOR_AHEAD and lastSeq. openPrediction contains cycle,
innings and over when a pick is available. Otherwise it is null.

Run node tools/check-match-reads.js with the existing MONGODB_URI to compare the
actual HTTP responses with Atlas and recalculate the current innings score from
stored deliveries. It also creates and cleans up a temporary 150-delivery match.

| HTTP status | Meaning |
|---|---|
| 400 | Invalid field, role input, empty message, invalid bucket or invalid cursor |
| 401 | Invalid login, missing token or expired token |
| 403 | Authenticated fan attempts an admin action |
| 404 | Match not found |
| 409 | Duplicate email, duplicate pick, closed window or stale cycle |
| 422 | Abusive chat message blocked before storage or broadcast |
| 429 | More than five chat attempts per user in any rolling ten seconds. Include Retry-After. |
| 503 | Required AI or database service unavailable. Never fabricate an answer or publish unchecked chat. |

Proposed validation limits: trimmed name 1 to 60 characters, valid normalized email, password at least eight characters and at most 72 UTF-8 bytes for bcrypt, chat 1 to 300 characters and question 1 to 500 characters. Treat user content as plain text. Test all required routes against the deployed origin.

## Completed innings

`GET /api/matches/:id/summaries` returns `{ "summaries": [...] }` for completed innings in the current and previous demo cycles, newest first. Each entry includes cycle, innings, battingTeam, lastSeq, summary, exactly three highlights and source (scorecard or Gemini model ID). WebSocket updates use `{ "type": "summary", "matchId": "demo", "recap": {...} }`. Replace the matching lastSeq on edits. These messages do not advance the ball cursor.

## Redis fan-out

The opening WebSocket message includes an additive `instance` field. The Docker deployment reports
`"1"` or `"2"` for the process owning that socket. Local development without Redis reports `"single"`.
Always resume with the last received ball sequence. The next socket may land on a different instance.
