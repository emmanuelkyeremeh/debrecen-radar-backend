import { readFile, mkdir, writeFile, rename } from 'node:fs/promises';
import { parseGtfs, STATIC_URL } from '../server/gtfs.js';
const local = process.argv[2];
const bytes = local ? await readFile(local) : await (async () => { const r = await fetch(STATIC_URL, { signal: AbortSignal.timeout(60000) }); if (!r.ok) throw new Error(`GTFS HTTP ${r.status}`); return new Uint8Array(await r.arrayBuffer()); })();
const feed = parseGtfs(bytes);
await mkdir('data', { recursive: true });
await writeFile('data/feed.json.tmp', JSON.stringify(feed));
await rename('data/feed.json.tmp', 'data/feed.json');
console.log(JSON.stringify({ ...feed.meta, stops: feed.stops.length, routes: feed.routes.length, trips: feed.trips.length, stopTimes: feed.trips.reduce((n,t) => n+t.stops.length,0) }, null, 2));
