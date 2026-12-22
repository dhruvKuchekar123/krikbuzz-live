# Database design

[Architecture](ARCHITECTURE.md) · [API contract](API.md)

## Identity rules

The public match ID stays demo. Each new simulated game increments cycle. Each cycle has innings 1 and 2. Prediction over numbers start at 1. The delivery shown as 3.5 belongs to over 4. A wide and the next legal delivery can both display 3.5.

Only seq identifies a delivery within a match. It starts at 1 and continues across innings, cycles and restarts. Store integer counts, UTC timestamps and stable player IDs. Keep overs and rates as derived display values.

## Collections and indexes

| Collection | Important fields | Constraints and read paths |
|---|---|---|
| users | _id, emailNormalized, name, passwordHash, role, createdAt | Unique emailNormalized. Default fan. Only a controlled seed can create an admin. |
| matches | _id, cycle, innings, lastSeq, stateVersion, phase, nextBallAt, openPrediction, score, currentPlayers, teams, roster, updatedAt | Public string _id. One small current snapshot. Guard updates by stateVersion and lastSeq. |
| innings | matchId, cycle, innings, battingTeam, bowlingTeam, target, runs, wickets, legalBalls, batting, bowling, partnership, freeHit, status, result, lastSeq | Unique matchId + cycle + innings. Bounded player summaries and final score. |
| balls | matchId, seq, cycle, innings, over, deliveryLabel, legal, strikerId, nonStrikerId, bowlerId, batRuns, extras, totalRuns, dismissal, scoreAfter, createdAt, commentary | Unique matchId + seq. Index matchId + cycle + innings + over + seq for over totals. Index pending commentary by status and nextAttemptAt. |
| overs | matchId, cycle, innings, over, status, startedAt, firstSeq, lastSeq, legalBalls, runs, winningBucket, settlementStatus | Unique matchId + cycle + innings + over. Index settlementStatus for restart recovery. |
| predictions | userId, matchId, cycle, innings, over, bucket, status, points, createdAt, settledAt | Unique matchId + cycle + innings + over + userId. Index matchId + cycle + status + userId for rankings. |
| messages | _id, matchId, cycle, userId, displayName, text, createdAt | Index matchId + cycle + createdAt + _id for stable history. Approved text only. |
| chatLimits | userId, recentAttempts, expiresAt | Unique userId. Atomically remove attempts outside the rolling window and reserve a slot. TTL cleans up old records only. |

## Data integrity

- A ball is the source of truth for the match event. Once committed its cricket facts do not change. The nested commentary record has status, text, attempts, nextAttemptAt and leaseUntil. Claim work with an expiring lease and allow one successful final write.
- Store only compact scoreAfter values for replay. Keep the full ball history outside the match document. A restart normally loads the last snapshot. Verify snapshots against replay in tests.
- The simulator commits the ball, score snapshot, innings and over together. Only successful writes consume a sequence. On uncertain commit, check the unique sequence before retrying.
- Predictions move from pending to scored or void. Adjacent means one position away in the ordered list 0-5, 6-10, 11+. Award 10, 3 or 0. A void pick has no effect on rank. Include extras in over totals. A sixth legal ball that ends a match still completes the over.
- A worker retries incomplete settlements. Update pending rows only. Publish leaderboard changes after settlement. Order by total points descending, correct picks descending and stable user ID ascending. Reset visible rankings each cycle. Do not erase past picks.
- Use the current cycle for chat history and the current match for chat broadcasts. Expire only temporary rate-limit records. Use a shared connection pool. Keep passwords, tokens and raw moderation prompts out of logs.

## Acceptance examples

| Test | Expected result |
|---|---|
| Two concurrent signup requests for one normalized email | One user, one conflict |
| Two tabs submit different picks for the same over | One stored prediction, one conflict |
| Prediction and first wide arrive together | Only a pick accepted before the server lock succeeds |
| Over totals 5, 6, 10 and 11 | Buckets 0-5, 6-10, 6-10 and 11+ respectively |
| The same settlement runs twice | Identical total and one scored record per pick |
| Demo restarts after sequence 480 | Next delivery is 481, cycle advances and predictions can be made again |
| AI finishes after a new innings begins | Update the original ball by matchId and seq |
| A write fails before commit | No phantom WebSocket ball and no skipped sequence |
