import { unzipSync, strFromU8 } from 'fflate';
import { parse } from 'csv-parse/sync';
export const STATIC_URL = 'https://jbb.ghsq.de/gtfs/hu-dkv_debreceni_k%C3%B6zleked%C3%A9si_zrt..gtfs.zip';
export const RT_BASE = 'https://jbb.ghsq.de/gtfs/hu/debrecen/';
export const seconds = value => value.split(':').reduce((n, v) => n * 60 + Number(v), 0);
export const modeFor = type => (+type === 0 || (+type >= 900 && +type < 1000)) ? 'tram' : (+type === 11 || (+type >= 800 && +type < 900)) ? 'trolleybus' : 'bus';
export function parseGtfs(bytes) {
  const files = unzipSync(new Uint8Array(bytes));
  const rows = name => files[name + '.txt'] ? parse(strFromU8(files[name + '.txt']), { columns: true, skip_empty_lines: true, bom: true }) : [];
  const agency = rows('agency');
  const allowedAgencies = new Set(agency.filter(a => /DKV/i.test(a.agency_name)).map(a => a.agency_id));
  if (!allowedAgencies.size) throw new Error('No DKV agency found in this feed.');
  const routes = rows('routes').filter(r => allowedAgencies.has(r.agency_id) && ([0, 3, 11].includes(+r.route_type) || (+r.route_type >= 700 && +r.route_type < 1000))).map(r => ({ id: r.route_id, name: r.route_short_name || r.route_long_name, longName: r.route_long_name, mode: modeFor(r.route_type), color: r.route_color ? '#' + r.route_color : null }));
  const routeIds = new Set(routes.map(r => r.id));
  const trips = rows('trips').filter(t => routeIds.has(t.route_id)).map(t => ({ id: t.trip_id, routeId: t.route_id, serviceId: t.service_id, headsign: t.trip_headsign, directionId: t.direction_id === '' ? null : Number(t.direction_id), stops: [] }));
  const tripMap = new Map(trips.map(t => [t.id, t]));
  for (const s of rows('stop_times')) {
    const trip = tripMap.get(s.trip_id);
    if (trip && s.arrival_time && s.departure_time) trip.stops.push({ stopId: s.stop_id, arrival: seconds(s.arrival_time), departure: seconds(s.departure_time), sequence: +s.stop_sequence, pickup: s.pickup_type !== '1', dropoff: s.drop_off_type !== '1' });
  }
  const used = new Set();
  for (const trip of trips) { trip.stops.sort((a,b) => a.sequence-b.sequence); trip.stops.forEach(s => used.add(s.stopId)); }
  const stops = rows('stops').filter(s => used.has(s.stop_id)).map(s => ({ id: s.stop_id, name: s.stop_name, lat: +s.stop_lat, lon: +s.stop_lon }));
  const dates = rows('calendar_dates').map(c => ({ serviceId: c.service_id, date: c.date, type: +c.exception_type }));
  const calendar = rows('calendar');
  const allDates = [...dates.map(d => d.date), ...calendar.flatMap(c => [c.start_date, c.end_date])].sort();
  return { meta: { source: STATIC_URL, fetchedAt: new Date().toISOString(), startDate: allDates[0], endDate: allDates.at(-1), agency: agency.map(a => a.agency_name).join(', '), demo: false, shapes: false, reuse: 'Public reuse terms unconfirmed. Local development only until verified.' }, stops, routes, trips, dates, calendar };
}
export function activeServices(feed, date) {
  const compact = date.replaceAll('-', '');
  const day = ['sunday','monday','tuesday','wednesday','thursday','friday','saturday'][new Date(date + 'T12:00:00Z').getUTCDay()];
  const active = new Set((feed.calendar || []).filter(c => c.start_date <= compact && c.end_date >= compact && c[day] === '1').map(c => c.service_id));
  for (const c of feed.dates) if (c.date === compact) c.type === 1 ? active.add(c.serviceId) : active.delete(c.serviceId);
  return active;
}
