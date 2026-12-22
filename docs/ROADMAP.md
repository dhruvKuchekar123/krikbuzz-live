# Four-day execution roadmap

[Requirements](PRD.md) · [Architecture](ARCHITECTURE.md) · [Database](DATABASE.md) · [Contract](API.md)

**22 to 25 December 2026 · IST · Solo · Mandatory work first**

These are planning estimates of active effort, not a promise of elapsed time or uninterrupted Codex access. Day 1 is a partial evening. If time slips, use 26 December for unfinished mandatory gates. Keep 27 December for release and submission. No code, setup or deployment is part of this planning phase.

## Working agreement

Execute one numbered step at a time after development is requested. Explain the purpose in Hinglish, run the necessary commands, show the result, fix failures, explain the changed files and record test evidence. Use English for repository files and commit messages. Commit coherent, verified milestones. Keep credentials out of Git. User assistance may be needed for accounts, verification and secrets. No purchases.

## Day 1 | Tuesday 22 December | Foundation and risk checks | 4 to 5 hours

| Step | Work in order | Done when |
|---|---|---|
| 1.1 | Check Node, npm, Git, working directory and available accounts. Separate app dependencies from the portable RE tools. | Versions and project location are confirmed. |
| 1.2 | Start free hosting, Atlas and model access checks immediately. Time-box the first hosting attempt to 45 minutes and switch to the backup if blocked. | Record account requirements, region, available memory, free limits and any blocker. |
| 1.3 | Initialize Git, client and server. Add secret exclusions, environment example, test runner and a minimal health route. | A clean install starts the app locally and health returns exactly the required JSON. |
| 1.4 | Deploy the smallest possible app early. Check HTTPS, a native WSS connection and a database transaction. Begin an idle test while other work continues. | Public origin and database work. If access is blocked, keep building locally and track deployment as a release blocker. |
| 1.5 | Implement normalized users, unique email, bcrypt, JWT, signup, login, fan middleware and a controlled admin seed. | Test success, duplicate signup, incorrect password, role injection, 401 and 403. |
| 1.6 | Set up an AI feasibility test on candidate hardware. Measure a sample over and sustained generation for ten minutes. | Record rate, quality, failures and memory. Require more than 24 valid lines per minute with spare capacity. If the test cannot run, make it the first outstanding risk on Day 2. |

**Exit check:** M1 server behavior verified, public health link targeted, deployment and AI risks recorded. Explain how a fan is prevented from becoming an admin.

## Day 2 | Wednesday 23 December | Simulator and live delivery | 8 to 10 hours

| Step | Work in order | Done when |
|---|---|---|
| 2.1 | Build a scoring function driven by fixed test deliveries before adding randomness. | Tests cover wides, no-balls, strike, sixth ball, rate, wickets, chase, ties and early finishes. |
| 2.2 | Save match, innings, over and ball records. Add continuous demo ticks and safe admin simulation. | Observe both innings, two cycles, zero-viewer progress and a restart without sequence reset. |
| 2.3 | Build match list, snapshot and exclusive since replay. | Stored totals match replay. Test since zero, a middle value, latest and invalid values. |
| 2.4 | Add native WebSocket rooms, heartbeat, replay buffering, backpressure and reconnect. | Disconnect at 100, recover 101 through 105 and inject 106 during replay. Assert exact order and no duplicates. |
| 2.5 | Build a mobile match shell, scoreboard, current over, commentary placeholders and reconnect banner. | Two browser tabs agree. Refresh, airplane mode and reconnect restore the correct score. |
| 2.6 | Deploy and run an early 50-client test on our own public origin. Start the background commentary worker if the model passed. | Preserve timing and sequence evidence. Investigate any missing or late delivery before continuing polish. |

**Exit check:** M2 and M3 working on the public link. Explain legal balls versus sequence numbers and why live events wait during replay.

## Day 3 | Thursday 24 December | Predictions, leaderboard and chat | 8 to 10 hours

| Step | Work in order | Done when |
|---|---|---|
| 3.1 | Finish signup, login, logout and return-to-match UI. Preserve a selected bucket only if its window is still open. | Guest reads work and private actions require login. |
| 3.2 | Add prediction windows, database uniqueness and server-side locking. | Two concurrent submissions save one pick. Late, stale and first-wide attempts fail. |
| 3.3 | Settle overs and broadcast rankings. Show previous pick, result and points. | Test boundaries 5, 6, 10 and 11, all nine bucket pairs, void over, restart and double settlement. |
| 3.4 | Implement persistent match chat, rolling limit, AI moderation, history and UI feedback. | Five clean attempts pass, sixth gets 429, another user remains unaffected, abuse gets 422 and never appears in another tab. Verify recovery after ten seconds. |
| 3.5 | Finish per-ball commentary, retry pending records and update by sequence. | Delay the AI response deliberately. Balls still arrive on time, then each missing line attaches to its original ball exactly once. |
| 3.6 | Deploy and retest with two signed-in users. | Predictions persist after reload. Chat and rank update live. Collect moderation and AI latency results. |

**Exit check:** M4, M5 and commentary verified. Explain why frontend button disabling cannot enforce a prediction lock.

## Day 4 | Friday 25 December | Ask, quality and release candidate | 8 to 10 hours

| Step | Work in order | Done when |
|---|---|---|
| 4.1 | Add supported Ask intents for score, top scorer, wickets, boundaries, rates, target, partnership and last over. | Compare every answer with saved facts from the same sequence. Test ties, no data, invalid names, future predictions and misleading instructions. |
| 4.2 | Complete mobile tabs, desktop layout, feedback states, keyboard navigation, reduced motion and screen-reader checks. | Test 320, 390, 768 and 1440 px. No hidden controls, lost focus or repeated feed announcements. |
| 4.3 | Run unit, database, API contract and WebSocket tests. | Every required route in API.md has a positive test and relevant negative tests. |
| 4.4 | Deploy the release candidate. Repeat public load tests while users chat, predict and ask. | Meet the measurements below. Verify the simulator continues through a quiet period with all viewers disconnected. |
| 4.5 | Write setup instructions, environment names, data flow, test evidence, known limits and recovery notes. | A clean checkout can run from the README. No keys or personal credentials are committed. |
| 4.6 | Run a timed walkthrough. Freeze optional features. | Demonstrate all seven mandatory rows on the live URL and explain the three core design questions without reading a script. |

## Public test evidence

- Connect 50 clients to the same demo match. After all are synchronized, collect at least 100 consecutive live deliveries. Expect 5,000 unique client-delivery pairs. Record missing, duplicate and out-of-order counts, maximum delay and the 95th percentile. Pass only if every connected client receives every live ball in under 1,000 ms.
- Measure from simulator event creation to client receipt with a calibrated clock offset. Record network location and uncertainty. If uncertainty overlaps the threshold, repeat before claiming a pass. Measure replay separately from live latency.
- Restart the server mid-match and reconnect several clients during active play. Compare each result with HTTP history. Verify over transitions, the innings break, a cycle reset and delayed commentary.
- Close every client for at least 20 minutes. On return, check stored timestamps, sequence progress and maximum gap. At 2.5 seconds about 480 deliveries are expected in 20 minutes. A fresh score alone cannot prove continuous operation.
- Compare delivery count and validated AI commentary count after the queue drains. Include mixed-language abuse, valid cricket criticism, unsupported Q&A and model timeouts. Record unverified items as open.

## Buffer and submission

**26 December:** Fix failed mandatory tests first. Repeat the public checks, review commit history and rehearse with a fresh account. Add no bonus unless the mandatory release remains stable.

**27 December:** Check the competition portal, live URL, repository access and submission fields. Aim to submit by 6 PM IST, assuming the stated 11:59 PM cutoff is confirmed. Keep the deployment running for judging.

## 20-minute walkthrough

| Time | Show and explain |
|---|---|
| 0 to 3 min | Open the public match, show auth and demonstrate fan rejection on the admin route. |
| 3 to 8 min | Follow one ball through storage and WebSocket delivery. Disconnect and recover missed sequences. |
| 8 to 12 min | Show the prediction lock, scoring, two-user leaderboard and moderated chat. |
| 12 to 16 min | Show a valid answer, refusal and delayed AI commentary without pausing the score. |
| 16 to 20 min | Present measured load results, current limits and the first bottlenecks at 100,000 viewers. |
