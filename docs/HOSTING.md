# Railway hosting setup

Recorded on 22 December 2026 for Day 1, Step 1.2.

| Setting | Verified value |
|---|---|
| Project | [Krikbuzz Live](https://railway.com/project/fa0ed087-0d86-45d3-8c65-25c40e183026) |
| Environment | production |
| Service | krikbuzz-live |
| Region | Singapore, one replica |
| Domain | krikbuzz-live-production-7ddbf1ef.up.railway.app |
| Deployment health check | GET /api/health |
| Account | Trial, 30 days or USD 5 in remaining credits at setup, whichever runs out first |

## Current state

Railway issued the domain. TLS verification succeeded. The health endpoint returned HTTP 404 before any application deployment. The empty service showed offline. There is no connected repository, app deployment or production database credential yet.

## First deployment checklist

1. Keep the workspace on a zero-charge plan. Check trial restrictions and remaining credits before deploying. Never enable paid usage or automatic top-ups.
2. Initialize the application and Git repository. Exclude local credentials, environment files and test secrets. Connect only the intended repository or use a scoped CLI deployment.
3. Serve the React build, Express routes and native WebSocket upgrades on the same listener using 0.0.0.0 and the platform PORT. Keep one simulator owner.
4. Verify Atlas connectivity from the deployed service before sending production data. Local IP access does not authorize Railway. Check outbound restrictions and IP stability. Avoid a global IP allowlist. Use a dedicated limited database user and production-only secrets.
5. Require HTTP 200 and exactly {"status":"ok"} from [health](https://krikbuzz-live-production-7ddbf1ef.up.railway.app/api/health). Test WSS on /ws?matchId=demo and reconnect with a known cursor.
6. Run the idle and 50-client tests in [the roadmap](ROADMAP.md). Confirm that credits and service uptime cover judging before submitting the address.

References: [Railway trial](https://docs.railway.com/pricing/free-trial), [WebSocket support](https://docs.railway.com/networking/public-networking/specs-and-limits), [outbound IPs](https://docs.railway.com/networking/static-outbound-ips).
