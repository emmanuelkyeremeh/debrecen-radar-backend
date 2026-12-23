# Debrecen Radar backend

Private backend repository for Debrecen Radar. The matching repository is
`emmanuelkyeremeh/debrecen-radar-frontend`.

Run `npm ci`, then `npm run dev` from this repository root.
The API runs on http://127.0.0.1:3001. Run npm run feed:refresh for the current DKV timetable; without it the clearly labeled synthetic demo works. Copy .env.example to .env for local server configuration. No credentials are required for core routing.

The `backend/` directory preserves the working app layout; `shared/` contains
pure geometry helpers mirrored in both repositories. frontend/src/ contains the small frontend modules exercised by the cross-layer regression tests, not a second frontend app.
Do not commit .env files, feed downloads, caches or node_modules. See PROJECT.md
for data provenance and the original combined-workspace development notes.

`optional-3d-checkpoint` marks the pre-3D-only rollback version in both repositories.
