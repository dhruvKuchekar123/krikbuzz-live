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

Step 1.4 deployed commit 6239121 via Railway CLI to the existing production service.
The private GitHub remote and Railway CLI uploads are independent. A Git push alone does not deploy.
Use railway up --detach --service krikbuzz-live from the linked project after verifying the current service and trial balance.

- Deployment 45214917-e261-4d84-b4ea-988c1e29b0bf reached SUCCESS.
- Public GET /api/health returned HTTP 200 and exactly {"status":"ok"}.
- Two WSS connections to /ws?matchId=demo passed with since=0 and since=100, a connected frame, ping/pong and normal close. No ball replay or load claim is implied.
- Railway logs confirmed an Atlas ping, committed insert/read/delete transaction and cleanup in deployment_checks. HTTP health does not indicate database readiness.
- Local Mongoose CRUD and transaction checks passed. The separate mongosh 2.5.5 diagnostic passed all nine checks on retry after an initial TLS alert. The public status page returned HTTP 200.
- The existing krikbuzz_app account is restricted to readWrite on krikbuzz and shared with the local setup. Move production to separate credentials before handling real fan data.
- PC and observed Railway outbound IPv4 entries expire after one week. Check access before judging and after redeploys. The service retries database startup and reports the observed IP in private logs on the first three failures. Verify any new address before allowing it. Never enable global access.
- The idle simulator and 50-client delivery tests require Day 2 functionality.

## Original deployment checklist

1. Keep the workspace on a zero-charge plan. Check trial restrictions and remaining credits before deploying. Never enable paid usage or automatic top-ups.
2. Initialize the application and Git repository. Exclude local credentials, environment files and test secrets. Connect only the intended repository or use a scoped CLI deployment.
3. Serve the React build, Express routes and native WebSocket upgrades on the same listener using 0.0.0.0 and the platform PORT. Keep one simulator owner.
4. Verify Atlas connectivity from the deployed service before sending production data. Local IP access does not authorize Railway. Check outbound restrictions and IP stability. Avoid a global IP allowlist. Use a dedicated limited database user and production-only secrets.
5. Require HTTP 200 and exactly {"status":"ok"} from [health](https://krikbuzz-live-production-7ddbf1ef.up.railway.app/api/health). Test WSS on /ws?matchId=demo and reconnect with a known cursor.
6. Run the idle and 50-client tests in [the roadmap](ROADMAP.md). Confirm that credits and service uptime cover judging before submitting the address.

References: [Railway trial](https://docs.railway.com/pricing/free-trial), [WebSocket support](https://docs.railway.com/networking/public-networking/specs-and-limits), [outbound IPs](https://docs.railway.com/networking/static-outbound-ips).
