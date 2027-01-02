// Gym and food nudges, sent to the phone through web push.
import * as webpush from 'web-push';
import { q, getSetting, setSetting } from './db.js';
import { shift } from './garmin.js';

const GYM = /strength|hiit|indoor_cardio|elliptical|stair|indoor_rowing|indoor_cycling|treadmill|pilates|yoga/;
// The starting split lives in a browser file, so give it a stand-in window to fill.
const box = globalThis.window = {};
await import('./public/catalog.js');
delete globalThis.window;
const SPLIT = box.CATALOG.split;

export const DEFAULTS = { on: false, time: '17:00', days: [0, 1, 2, 3, 4], food: false };
let keys;
export async function setup() {
  keys = await getSetting('push_keys');
  if (!keys) { keys = webpush.generateVAPIDKeys(); await setSetting('push_keys', keys); }
  webpush.setVapidDetails(process.env.RENDER_EXTERNAL_URL || 'https://github.com/ryanjbusker/fitness', keys.publicKey, keys.privateKey);
}
export const publicKey = () => keys.publicKey;

let deliver = (sub, body) => webpush.sendNotification(sub, body, { TTL: 3600, urgency: 'high', timeout: 15_000 });
export const setDeliver = fn => { deliver = fn; };
export async function send(message) {
  let sent = 0;
  for (const { endpoint, sub } of await q('select endpoint, sub from push_subs')) {
    try { await deliver(sub, JSON.stringify(message)); sent++; } catch (e) {
      if (e.statusCode === 404 || e.statusCode === 410) await q('delete from push_subs where endpoint=$1', [endpoint]);   // the phone turned it off
      else console.error('Reminder not delivered:', e.statusCode || e.message);
    }
  }
  return sent;
}

const clock = (now, tz) => {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }).formatToParts(now).map(x => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, min: +p.hour * 60 + +p.minute };
};
const weekday = d => (new Date(d + 'T12:00:00Z').getUTCDay() + 6) % 7;   // Monday is 0
const once = async (key, date) => (await q(`insert into settings values ($1,$2) on conflict (key) do update set value=excluded.value
  where settings.value <> excluded.value returning key`, [key, JSON.stringify(date)])).length > 0;

export async function check(now, tz) {
  const r = { ...DEFAULTS, ...await getSetting('reminders') }, { date, min } = clock(now, tz), out = [];
  const inWindow = t => { const [h, m] = t.split(':').map(Number), d = min - (h * 60 + m); return d >= 0 && d < 30; };
  if (r.on && r.days.includes(weekday(date)) && inWindow(r.time)) {
    const profile = await getSetting('profile'), mon = shift(date, -weekday(date));
    const sessions = await q('select date, name from sessions order by date desc, id desc');
    const acts = (await q('select date, type from activities where date >= $1', [shift(date, -60)])).filter(a => GYM.test(a.type));
    const days = [...new Set([...sessions, ...acts].map(x => x.date))].filter(d => d <= date).sort(), week = days.filter(d => d >= mon).length;
    if (!days.includes(date) && week < (profile?.gymMin ?? 4) && await once('sent_gym', date)) {
      const P = (await getSetting('plan') || SPLIT).filter(d => !d.rest), last = sessions.find(s => P.some(d => d.name === s.name));
      const next = P[last ? (P.findIndex(d => d.name === last.name) + 1) % P.length : 0], left = (profile?.gymMin ?? 4) - week;
      const away = days.length ? Math.round((Date.parse(date) - Date.parse(days.at(-1))) / 864e5) : 0;
      out.push({ title: next ? `${next.name} is up next` : 'Time to train', url: '/#gym',
        body: away >= 4 ? 'Been a few days? The first 3 lifts count as a full gym day.' : left === 1 ? 'One more gym day and your week is done.' : `${left} to go this week. Short on time? The first 3 lifts count.` });
    }
  }
  if (r.food && inWindow('20:00') && !(await q('select 1 from checkins where date=$1 union all select 1 from foods where date=$1', [date])).length && await once('sent_food', date))
    out.push({ title: 'How did food go today?', body: 'One tap to check in. Any answer earns points.', url: '/#food' });
  for (const m of out) await send(m);
  return out;
}
export const start = tz => setInterval(() => check(new Date(), tz).catch(e => console.error('Reminders:', e.message)), 60_000).unref();
