# Radar deployment preparation

Target: Vercel frontend project `debrecen-radar` in `emmanuelkyeremehs-projects`; Oracle backend in `CodexProjects`, Frankfurt. Meridian is unchanged.

Oracle currently refuses Always Free launches: A1 returned out-of-host-capacity in all three availability domains at 1 CPU/6 GB; 2 CPU/12 GB also failed (one request was throttled, so no continuing launch loop). E2 micro returned capacity failure in AD-2 and tenancy-limit failures in AD-1/AD-3. No backend instance was created. No paid shape, paid load balancer, paid NAT gateway or account upgrade was requested.

Created only the project's VCN, public subnet, internet gateway and security list. Inbound 80/443 is public, SSH 22 is restricted to the administrative address used at preparation; port 3001 is not exposed. The API service binds loopback and runs as an unprivileged user behind Caddy. Use a domain pointing to the eventual server for HTTPS.

`backend-release/` contains the current backend source plus public timetable/catalogue/semantic and geometry data. It contains no local conversation history, quota signing secret, private key or `.env`. Install dependencies from its package-lock before startup. Mount/link `data` to `/var/lib/debrecen-radar/data`; link its `private` subdirectory to `/var/lib/debrecen-radar/private`. Keep those outside versioned release directories. A single API process is required for the local quota/rate store.

Use `cloud-init.yaml` for A1 or `cloud-init-amd.yaml` for E2 micro. The Node version and official release metadata are recorded in `node-release.json`; bootstrap verifies the archive SHA256 before extraction. `debrecen-radar.service`, `Caddyfile.example` and daily timetable-refresh units are prepared. Configure the real API host and frontend origin before starting the service; install the NVIDIA key directly into the protected server environment, not Vercel or Git. `backend.env.example` intentionally contains placeholders.

The bundled timetable currently ends 2026-12-31. The refresh timer is part of production setup, not optional long-term operation. Refreshing the timetable must succeed before restarting the app; monitor its status and verify coverage after deployment.

Vercel's default sign-in protection remains unless the user explicitly approves its removal. A protected frontend build can be staged before Oracle has capacity. It is not a functional full-app launch until the HTTPS API URL is configured and end-to-end checks pass.
