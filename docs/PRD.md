# Krikbuzz Live | Product requirements

**Planning baseline v1 · 22 December 2026 · Solo MERN build**

[Architecture](ARCHITECTURE.md) · [Database](DATABASE.md) · [API contract](API.md) · [Four-day roadmap](ROADMAP.md)

## Product goal

A fan opening the public link on a phone should see the current score immediately, understand the last delivery, predict the next over and recover every missed delivery after losing connectivity. The match runs without a human scorer or an open browser. Label it **Simulated live match**.

The brief calls the round five days but gives 21 to 27 December. Use the stated submission cutoff of **27 December 2026, 11:59 PM IST** for planning and confirm it on the competition portal. Build on 22 to 25 December. Keep 26 and 27 December for fixes, rehearsal and submission. The project and 20-minute walkthrough carry equal weight.

## First visit and return visit

1. Open the match without login. Show the last confirmed score, innings, overs, current run rate, batters, bowler, recent deliveries and newest commentary first. In a chase show target, runs required, balls remaining and required rate.
2. Tap a prediction bucket. Ask for login only when needed. Return to the match, recheck the open over and require explicit submission. Never move a late pick to another over.
3. View the saved choice, lock state, actual over total and points earned. Open the leaderboard to see rank.
4. Read chat or ask a suggested question. Signed-in fans can post and ask. Show a clear reason for rejection or an unavailable service.
5. Lose connection. Keep the last score visible with a stale label, disable time-sensitive actions and show Live only after ordered recovery.

## Mandatory acceptance criteria

| ID | Deliverable | Pass condition on the public link |
|---|---|---|
| M1 | Signup, login and server roles | Valid credentials return a token and public user. Invalid login fails. Signup cannot grant admin. Missing token gets 401 and a fan gets 403 on simulate. |
| M2 | Persistent scoreboard and simulator | Match demo progresses every 2.5 seconds with a maximum 3-second delivery gap during normal operation. Every delivery is stored. Wides and no-balls add runs without consuming legal balls. Restart resumes state and the next match continues the sequence. |
| M3 | Native WebSocket | All 50 connected test clients receive every live ball within 1 second. A disconnected client receives every missed ball once in ascending sequence before newer live balls. |
| M4 | Predictions | Only the upcoming over is open. One pick per fan per over. The first delivery locks it even on a wide. Correct, adjacent and distant buckets earn 10, 3 and 0. Leaderboard updates without refresh. |
| M5 | Fan chat | Persist and broadcast approved messages only to the match. Sixth attempt in a rolling 10-second window returns 429. Abuse returns 422 and never reaches viewers. |
| M6 | Commentary and Ask | Every ball gets one validated LLM line based on that delivery alone. A slow model cannot delay a ball. Supported questions use saved facts. Unsupported questions receive a refusal. |
| M7 | Mobile usability | At 320, 390, 768 and 1440 px, key actions are reachable without page overflow. Verify loading, empty, error, reconnect, keyboard and screen-reader flows. |

## Proposed product decisions

- Use a simulated India vs Australia T20 with fictional match statistics, two 20-over innings and a fixed 11-player roster per side. Keep demo as the public ID across cycles. Start another cycle on the next tick. Keep the result in history.
- Show Live, Scorecard, Chat, Rank and Ask in mobile navigation. Keep Predict inside Live. Use a compact sticky score when scrolling. Desktop uses a main feed with prediction, rank and chat beside it.
- Use dark navy, high-contrast text, emerald actions and text labels for boundary, wicket and extras. Reserve 44 px touch targets. Keep visible focus, accessible form labels and reduced motion. Announce short score changes politely. Do not read the whole feed on each tick or move keyboard focus.
- Show a retry action for failed loads, an explicit first-message state and a pending commentary state. Preserve scroll position while reading older balls. Offer a jump back to live.
- Rank per cycle across both innings. An unfinished over is void with no points if the innings ends early. The brief does not specify this rule. Display it before submission.
- Guests can read public match data and approved chat. Fans and admins can predict, post and ask. Only admins can ensure the simulator is running. No public role selector.

## Release gates

Collect dated evidence for every row above. Test the deployed origin with fresh accounts. Record failures and fixes. A local pass, a temporary text fallback, a sleeping host or a simulated load result is insufficient evidence. No payment or paid upgrade is authorized.

Defer Redis scaling, innings highlights, wicket notifications, offline PWA, voice, real sports feeds and extra admin screens until all mandatory gates pass.
