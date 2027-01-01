// Reads the owner's own data through Garmin's official Personal API (pull only).
import { q, getSetting, setSetting } from './db.js';

const BASE = process.env.GARMIN_BASE_URL || 'https://personal.connectapi.garmin.com';
let token = null, running = null;

export const configured = () => Boolean(process.env.GARMIN_API_KEY);

async function accessToken() {
  if (token && token.exp > Date.now() + 60_000) return token.value;
  const r = await fetch(`${BASE}/personalapitoken-service/personal-api/personal-api-key/token`, {
    method: 'POST', headers: { Authorization: `ApiKey ${process.env.GARMIN_API_KEY}` }, signal: AbortSignal.timeout(20_000),
  });
  if (r.status === 401) throw new Error('Garmin refused the API key. It may have expired. Create a new one and update GARMIN_API_KEY in Render.');
  if (!r.ok) throw new Error(`Garmin sign-in failed (${r.status}). Try again later.`);
  const value = (await r.text()).trim();   // the body is the bare token
  let exp = Date.now() + 23 * 3600_000;
  try { exp = JSON.parse(Buffer.from(value.split('.')[1], 'base64url')).exp * 1000 || exp; } catch {}
  token = { value, exp };
  return value;
}
async function get(path) {
  const r = await fetch(BASE + path, { headers: { Authorization: `Bearer ${await accessToken()}` }, signal: AbortSignal.timeout(20_000) });
  if (r.status === 401) token = null;
  if (r.status === 429) throw new Error('Garmin asked us to slow down. Try again in an hour.');
  if (!r.ok) throw new Error(`Garmin returned an error (${r.status}).`);
  return r.status === 204 ? null : r.json();
}
export const shift = (date, days) => {
  const d = new Date(date + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + days); return d.toISOString().slice(0, 10);
};
const int = v => Number.isFinite(v) ? Math.round(v) : null;

async function run(today) {
  // The first sync with the lifestyle fields reaches back 90 days; later ones re-read the last week.
  const prev = await getSetting('garmin_last'), from = shift(today, prev?.v === 2 ? -7 : -89);
  const parts = {
    activities: async () => {
      for (let start = 0; ; start += 50) {
        const page = await get(`/activitylist-service/activities/search/activities?startDate=${from}&endDate=${today}&start=${start}&limit=50`) || [];
        for (const a of page) if (a.activityId && a.startTimeLocal)
          await q(`insert into activities values ($1,$2,$3,$4,$5,$6,$7,$8)
            on conflict (id) do update set date=excluded.date,name=excluded.name,type=excluded.type,duration_s=excluded.duration_s,
            distance_m=excluded.distance_m,calories=excluded.calories,avg_hr=excluded.avg_hr`,
            [a.activityId, a.startTimeLocal.slice(0, 10), a.activityName ?? null, a.activityType?.typeKey ?? 'other',
              int(a.duration), int(a.distance), int(a.calories), int(a.averageHR)]);
        if (page.length < 50 || start >= 950) break;
      }
    },
    'daily stats': async () => {
      for (const d of (await get(`/usersummary-service/v2/dailysummaries?startDate=${from}&endDate=${today}`))?.data || [])
        if (d.calendarDate) await q(`insert into daily (date,steps,resting_hr,stress,battery_high,battery_low,burned,active_min) values ($1,$2,$3,$4,$5,$6,$7,$8)
          on conflict (date) do update set steps=coalesce(excluded.steps,daily.steps),resting_hr=coalesce(excluded.resting_hr,daily.resting_hr),
          stress=coalesce(excluded.stress,daily.stress),battery_high=coalesce(excluded.battery_high,daily.battery_high),
          battery_low=coalesce(excluded.battery_low,daily.battery_low),burned=coalesce(excluded.burned,daily.burned),active_min=coalesce(excluded.active_min,daily.active_min)`,
          [d.calendarDate, int(d.movement?.steps?.value), int(d.heartRate?.restingValue), d.stress?.avgLevel > 0 ? int(d.stress.avgLevel) : null,
            int(d.bodyBattery?.maxValue), int(d.bodyBattery?.minValue), int(d.calories?.burnedTotal),
            d.intensityMinutes ? int((d.intensityMinutes.moderate || 0) + 2 * (d.intensityMinutes.vigorous || 0)) : null]);
    },
    sleep: async () => {
      for (let a = from; a <= today; a = shift(a, 30))   // Garmin allows 31 days at a time
        for (const s of await get(`/sleep-service/sleep/dailySleepSummariesByDate?startDate=${a}&endDate=${[shift(a, 29), today].sort()[0]}`) || [])
          if (s.calendarDate && s.sleepTimeSeconds) await q(`insert into daily (date,sleep_s) values ($1,$2)
          on conflict (date) do update set sleep_s=excluded.sleep_s`, [s.calendarDate, int(s.sleepTimeSeconds)]);
    },
    weight: async () => {
      // Garmin stores grams. Never overwrite a reading from the scale or one typed in.
      for (const w of await get(`/weight-service/weight/all/${from}/${today}`) || [])
        if (w.calendarDate && w.weight > 20000) await q(`insert into weights (date,lb,body_fat,source) values ($1,$2,$3,'garmin')
          on conflict (date) do update set lb=excluded.lb,body_fat=excluded.body_fat where weights.source='garmin'`,
          [w.calendarDate, w.weight / 453.59237, w.bodyFat || null]);
    },
  };
  await accessToken();
  const failed = [];
  for (const [name, fn] of Object.entries(parts)) {
    try { await fn(); } catch (e) { console.error(`Garmin ${name}:`, e.message); failed.push(name); }
  }
  if (failed.length === Object.keys(parts).length) throw new Error('Garmin is not answering right now. Try again later.');
  const last = { at: new Date().toISOString(), failed, v: failed.length ? prev?.v : 2 };
  await setSetting('garmin_last', last);
  return last;
}
export function sync(today) {
  return running ??= run(today).finally(() => { running = null; });
}
