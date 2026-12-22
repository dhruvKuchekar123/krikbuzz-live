# Day 1 Step 1.6 | Commentary capacity

## Workload and limits

At one delivery every 2.5 seconds the demo needs 24 lines per minute, or 34,560 per day.
The test offers 30 per minute for 10 minutes, 25% above target. Every request has a
15-second timeout and no retries. The test stops sending on HTTP 401, 403 or 429.

On December 23, 2026 IST, the Krikbuzz Live [AI Studio dashboard](https://aistudio.google.com/rate-limit)
showed a free Gemini 3.1 Flash Lite limit of 15 requests per minute, 250,000 input tokens per
minute and 500 requests per day. [Google documents project-level limits](https://ai.google.dev/gemini-api/docs/rate-limits).
These can change. No paid plan is required to run the local benchmark.

| Strategy | Commentary calls per day | Feasible with 500 daily calls? |
|---|---:|---|
| One per ball | 34,560 | No |
| Three per call | 11,520 | No |
| Six per call | 5,760 | No |
| Seventy per call | 494 | Only on paper. The first ball waits 172.5 seconds before dispatch and just six requests remain for other work. |

## Method

Each synthetic delivery uses one of eight outcomes and a fictional name when applicable.
The sustained test restricts each output to two supplied factual sentences per ball.
It measures model selection, HTTP reliability, and throughput. It cannot establish
unrestricted writing accuracy, fan traffic capacity, or a full day of uptime.
Free writing is evaluated separately with one request per delivery.

The Gemini test issues three deliveries every six seconds and sends one question classification
and one chat classification concurrently every minute. Total demand is 12 requests per minute.
The local test issues individual deliveries every two seconds. There are no sockets or user
database calls in these tests. Percentiles use nearest rank over successful requests.
The age estimate adds 4, 2 and 0 seconds of collection time to each three-ball response.
The PC downloaded the local runtime during the Gemini test, so client timeouts cannot
be attributed solely to Google.

## Gemini 3.1 Flash Lite results

| Metric | Observed |
|---|---|
| Calls | 120 in 600 seconds, no quota response |
| Commentary | 91 of 100 calls succeeded, 8 timeouts, 1 HTTP 503 |
| Valid lines | 273 of 300, 27.3 per minute, 20 distinct sentences |
| Per-minute valid completions | 30, 27, 24, 24, 30, 27, 27, 27, 27, 30 |
| Successful call p50 / p95 / max | 1.647 / 5.467 / 12.158 seconds |
| Estimated delivery age p95 | 7.467 seconds |
| Question classification | 9 of 10 correct, 1 timeout |
| Chat classification | 10 of 10 correct on two repeated examples |
| Peak Node client RSS | 62 MiB. Provider memory is unknown. |

The free tier fails continuous coverage even if all timeouts could be recovered.
At the tested batch size, 500 requests cover 1,500 deliveries or 62.5 minutes at demo pace,
assuming zero failures and no other use.

## Local SmolLM2 135M Instruct Q4_K_M results

The i5-1240P Windows test used four CPU threads, one model slot and a 1,024-token
context on llama.cpp. All 300 individual calls succeeded in 600 seconds, with
exactly 30 valid lines in every minute, no retries and 34 distinct sentences.
The median was 194 ms, p95 was 288 ms and the maximum was 402 ms.
The inference process peaked at 211,292,160 bytes (about 202 MiB working set).
The separate Node test client peaked at 60 MiB RSS. The runtime stopped after the test.
This passes the local speed target for constrained choices only.

## Separate writing checks

With no supplied wording, Gemini returned four accurate sentences for a six-delivery
sample. One request returned HTTP 503 and one timed out. Repeating the sample yielded
five accurate sentences and one timeout. The local model returned
three unusable JSON responses and three sentences containing unsupported information.
For example, it converted a four into a career statistic. Do not publish unrestricted
generation from either model without validation.

For a second local approach, the model selected words under a grammar derived from
each ball. For example, for a single it chose the verb and a phrase for one run.
The grammar fixed the player and allowed only phrases consistent with the outcome.
All 64 test outputs matched the allowed wording, including 50 distinct lines across
four names and eight outcomes. The p95 was 237 ms. This separate sample ran on
the same loopback server during the sustained test, as did the six local writing calls.
Examples include "Rao adds a single.", "Rao is bowled." and "Wide ball. One run added."
The examples are synthetic and independent, not a legal sequence of match events.

## Decision

Test a small CPU inference process beside the deployed backend, using constrained generation
and no public inference endpoint. Keep commentary off the scoring path. Queue by match and
sequence, validate the result, retry failed jobs and deduplicate before broadcast.
The short grammar experiment covers eight fixture types. Extend it to every simulator
outcome before relying on it, including runs off a no-ball. A fallback status should
remain visible while generation is pending.

Keep the limited Gemini allowance available for infrequent Ask and moderation requests.
Even one request per minute for each would require 2,880 calls per day.
Apply admission limits and do not publish unmoderated messages on failure.
The local CPU measurements do not establish Railway throughput, credit usage or uptime.
The deployed app has not been changed by this test.

## Reproduction

From the repository root on Windows with Node 22 and PowerShell 7, use the following commands.
The Gemini path uses the existing Windows encrypted credential in the user's .krikbuzz folder.
Check the selected project's free status and remaining allowance before running.
The full Gemini test consumes up to 120 requests and the writing sample consumes six.

~~~powershell
./tools/Test-Capacity.ps1
node tools/capacity-report.mjs
./tools/Test-Capacity.ps1 -Sample -WriteLines
./tools/Test-Capacity.ps1 -Local
node tools/capacity-report.mjs --local
./tools/Test-Capacity.ps1 -Local -Sample -WriteLines
~~~

The local test uses [llama.cpp b13623](https://github.com/ggml-org/llama.cpp/releases/tag/b13623)
for Windows CPU x64 under `$HOME/.krikbuzz/capacity/bin` and
[SmolLM2 135M Instruct Q4_K_M](https://huggingface.co/bartowski/SmolLM2-135M-Instruct-GGUF)
as `$HOME/.krikbuzz/capacity/smol.gguf`. Verify the release digest and model checksum before use.
The wrapper starts the runtime on loopback port 18764 and shuts it down when done.
While the local benchmark is running, a second terminal can run
`node tools/check-wording.mjs` for the additional 64 controlled outputs.
Raw reports are overwritten by mode in the same external capacity directory.
Do not run two local wrappers on the same port at once.
