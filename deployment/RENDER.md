# Manual Render Free deployment

Connect this private GitHub repository and select branch `deploy/vercel-oracle-20261230`.

| Setting | Value |
| --- | --- |
| Service type | Web Service |
| Runtime | Node |
| Region | Frankfurt, if available |
| Root directory | Leave empty (repository root) |
| Build command | `npm ci && npm run feed:refresh` |
| Start command | `npm start` |
| Instance type | Free |
| Health check path | `/health` |
| Instances | One |

Set these environment variables in Render, never in the frontend or Git:

```text
NODE_VERSION=24.24.0
HOST=0.0.0.0
FRONTEND_ORIGINS=https://debrecen-radar.vercel.app
AI_PROVIDER=nvidia
AI_ARCHITECTURE=agent
NVIDIA_MODEL=nvidia/nemotron-3.5-super-vl-120b-a12b
NVIDIA_REQUESTS_PER_MINUTE=32
AI_DAILY_REQUEST_LIMIT=100
ENABLE_LIVE_FEED=true
DEMO_MODE=false
METRICS_LOG_INTERVAL_SECONDS=60
```

Add your `NVIDIA_API_KEY` as a secret. Optionally add a random `METRICS_TOKEN` of at least 24 characters to enable authenticated GET `/internal/resources`. Do not expose it in browser code. Render supplies `PORT`; do not hardcode it. The npm start script already sets a 256 MiB V8 old-space cap; this is not a total-RAM cap.

Add exact comma-separated frontend origins if using another domain or localhost, with no trailing slash. Wildcards are not supported. Do not copy backend credentials to Vercel.

## Trial limitations

Free Render local files disappear on restart, redeployment and sleep. This version still uses local files for conversation state, anonymous quota counters and signing state. These records are not durable on Free. This is a trial deployment, not durable production storage. An external transactional store integration remains necessary; do not assume setting a directory variable creates persistence. Do not use multiple backend replicas. Avoid running local and deployed assistants concurrently against the same provider key: separate machines do not share the rate-limit ledger.

The feed is downloaded during the build and is not committed. Inspect build output for coverage dates and stop counts. After deployment, GET `/api/network` must show `meta.demo` false and coverage containing the requested trip date. Refresh/redeploy when the timetable changes. `DEMO_MODE=false` does not disable the server's fallback to demo data if a feed fails to load: verify the metadata and logs.

GET `/health` only checks process responsiveness; it does not prove timetable coverage, AI readiness or durable storage. A five-minute external GET can prevent idle sleep under current Render behavior, but cannot prevent restarts, exhausted allowances or out-of-memory crashes.

Free currently provides 512 MB and 0.1 CPU. Local profiles are not proof it will fit under load. Watch actual CPU, memory, incomplete-search flags and response quality. Streaming `/api/chat` uses NDJSON and must not be buffered. Provider quotas are separate from Render limits.

## Connect Vercel after backend deploy

Set `VITE_API_BASE_URL=https://YOUR-SERVICE.onrender.com` on the frontend Vercel project, then redeploy the frontend. The value is compiled at build time. Keep `FRONTEND_ORIGINS` aligned with the actual frontend URL.
