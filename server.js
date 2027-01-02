import express from 'express';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { q, migrate, getSetting, setSetting } from './db.js';
import * as garmin from './garmin.js';
import * as reminders from './reminders.js';

const app = express();
const PROD = Boolean(process.env.RENDER);
const TZ = process.env.TZ_NAME || 'America/Chicago';
const PASSWORD = process.env.APP_PASSWORD || '';
const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(new Date());
const sha = s => crypto.createHash('sha256').update(String(s)).digest();
const same = (a, b) => crypto.timingSafeEqual(sha(a), sha(b));
class Bad extends Error { status = 400; }
const need = (ok, msg) => { if (!ok) throw new Bad(msg); };

app.set('trust proxy', 1);
app.disable('x-powered-by');
app.use((req, res, next) => {
  res.set({
    'Content-Security-Policy': "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
    'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'X-Robots-Tag': 'noindex, nofollow',
  });
  next();
});
app.get('/healthz', (req, res) => res.send('ok'));
app.use(express.static(fileURLToPath(new URL('public', import.meta.url))));
app.use(express.json({ limit: '100kb' }));

/* ---- sign in ---- */
let secret;
const sign = exp => crypto.createHmac('sha256', secret).update(`${exp}.${PASSWORD}`).digest('base64url');
const signedIn = req => {
  const c = /(?:^|;\s*)lap=(\d+)\.([\w-]+)/.exec(req.headers.cookie || '');
  return Boolean(PASSWORD && c && Number(c[1]) > Date.now() && same(c[2], sign(c[1])));
};
const cookie = (res, value, maxAge) =>
  res.cookie('lap', value, { httpOnly: true, secure: PROD, sameSite: 'strict', maxAge, path: '/' });
const tries = new Map();
function limit(req) {
  const now = Date.now(), t = tries.get(req.ip);
  if (tries.size > 5000) tries.clear();
  if (!t || t.reset < now) { tries.set(req.ip, { n: 1, reset: now + 15 * 60_000 }); return; }
  if (++t.n > 10) { const e = new Bad('Too many tries. Wait 15 minutes and try again.'); e.status = 429; throw e; }
}
app.post('/api/login', (req, res) => {
  need(PASSWORD, 'No password is set yet. Add APP_PASSWORD in Render, under Environment.');
  limit(req);
  if (!same(req.body?.password ?? '', PASSWORD)) return res.status(401).json({ error: 'That password is not right.' });
  tries.delete(req.ip);
  const age = 90 * 864e5, exp = Date.now() + age;
  cookie(res, `${exp}.${sign(exp)}`, age);
  res.json({ ok: true });
});
app.post('/api/logout', (req, res) => { cookie(res, '', 0); res.json({ ok: true }); });

/* ---- validation ---- */
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const date = v => { need(DATE.test(v) && !isNaN(Date.parse(v)) && new Date(v).toISOString().startsWith(v), 'That date is not valid.'); return v; };
const num = (v, lo, hi, what) => { const n = typeof v === 'number' ? v : parseFloat(String(v ?? '').replace(',', '.')); need(n >= lo && n <= hi, `${what} should be between ${lo} and ${hi}.`); return n; };
const text = (v, max, what) => { const s = String(v ?? '').trim(); need(s && s.length <= max, `${what} is missing or too long.`); return s; };
const uuid = v => { need(/^[0-9a-f-]{36}$/i.test(v), 'That item does not exist.'); return v; };

async function saveWeight({ date: d, lb, bodyFat }, source) {
  await q(`insert into weights (date,lb,body_fat,source) values ($1,$2,$3,$4)
    on conflict (date) do update set lb=excluded.lb, body_fat=coalesce(excluded.body_fat,weights.body_fat), source=excluded.source, updated_at=now()`,
    [d, lb, bodyFat, source]);
}

/* ---- the scale, through an iPhone Shortcut ---- */
app.post('/api/ingest/weight', async (req, res) => {
  const given = (req.headers.authorization || '').replace(/^Bearer\s+/i, '');
  if (!same(given, await getSetting('ingest_token'))) { limit(req); return res.status(401).json({ error: 'The scale key is wrong. Copy it again from Settings.' }); }
  const b = req.body || {};
  const kg = /kg/i.test(`${b.unit ?? ''} ${b.weight ?? ''}`);
  const lb = num(parseFloat(String(b.weight ?? '').replace(',', '.')) * (kg ? 2.2046226 : 1), 60, 800, 'Weight in pounds');
  let bf = parseFloat(b.bodyFat); if (bf > 0 && bf < 1) bf *= 100;
  await saveWeight({ date: b.date ? date(String(b.date).slice(0, 10)) : today(), lb, bodyFat: bf >= 2 && bf <= 75 ? bf : null }, 'scale');
  res.json({ ok: true, savedPounds: Math.round(lb * 10) / 10 });
});

/* ---- everything below needs a sign-in ---- */
app.use('/api', (req, res, next) => signedIn(req) ? next() : res.status(401).json({ error: 'Sign in to continue.' }));

app.get('/api/state', async (req, res) => {
  const [weights, sessions, checkins, activities, daily, goals, profile, last, ingestToken, foods, plan, targets, points, rewards, redemptions, reminder, subs] = await Promise.all([
    q('select date, lb, body_fat as "bodyFat", source from weights order by date'),
    q('select * from sessions order by date, id'),
    q('select * from checkins order by date'),
    q('select id::text, date, name, type, duration_s as "durationS", distance_m as "distanceM", calories, avg_hr as "avgHr" from activities order by date'),
    q('select date, steps, resting_hr as "restingHr", sleep_s as "sleepS", stress, battery_high as "batteryHigh", battery_low as "batteryLow", burned, active_min as "activeMin" from daily order by date desc limit 120'),
    q('select id, title, target, current, unit from goals order by created_at'),
    getSetting('profile'), getSetting('garmin_last'), getSetting('ingest_token'),
    q('select id, date, meal, name, serving, qty, kcal, protein, carbs, fat from foods where date > $1 order by created_at', [garmin.shift(today(), -90)]),
    getSetting('plan'), getSetting('food_targets'),
    q('select date, kind, pts from points order by date'), getSetting('rewards'), q('select * from redemptions order by date, id'),
    getSetting('reminders'), q('select count(*)::int as n from push_subs'),
  ]);
  res.set('Cache-Control', 'no-store').json({ today: today(), weights, sessions, checkins, activities, daily, goals,
    foods, points, redemptions, rewards: rewards ?? null,
    reminders: { ...reminders.DEFAULTS, ...reminder, key: reminders.publicKey(), phones: subs[0].n }, plan: plan ?? null, targets: targets ?? null, profile: profile ?? null, garmin: { configured: garmin.configured(), last: last ?? null }, ingestToken });
});
app.put('/api/profile', async (req, res) => {
  const b = req.body || {};
  const p = {
    startDate: date(b.startDate), endDate: date(b.endDate),
    startLb: num(b.startLb, 60, 800, 'Starting weight'), goalLb: num(b.goalLb, 60, 800, 'Goal weight'),
    gymMin: Math.round(num(b.gymMin, 1, 7, 'Gym days')), planDays: Math.round(num(b.planDays, 1, 7, 'On-plan days')),
  };
  need(p.goalLb < p.startLb, 'Your goal weight should be lower than your starting weight.');
  need(p.endDate > p.startDate, 'The goal date should be after the start date.');
  await setSetting('profile', p); res.json({ ok: true });
});
app.put('/api/weights/:date', async (req, res) => {
  const bf = req.body.bodyFat;
  await saveWeight({ date: date(req.params.date), lb: num(req.body.lb, 60, 800, 'Weight'),
    bodyFat: bf === null || bf === undefined || bf === '' ? null : num(bf, 2, 75, 'Body fat') }, 'typed');
  res.json({ ok: true });
});
app.delete('/api/weights/:date', async (req, res) => { await q('delete from weights where date=$1', [date(req.params.date)]); res.json({ ok: true }); });
app.put('/api/checkins/:date', async (req, res) => {
  need(['on', 'mostly', 'off'].includes(req.body.food), 'Pick on plan, mostly or off plan.');
  await q('insert into checkins values ($1,$2,$3) on conflict (date) do update set food=excluded.food, protein=excluded.protein',
    [date(req.params.date), req.body.food, req.body.protein === true]);
  res.json({ ok: true });
});
app.put('/api/sessions/:id', async (req, res) => {
  const sets = req.body.sets;
  need(Array.isArray(sets) && sets.length && sets.length <= 200, 'Log at least one set first.');
  const clean = sets.map(s => ({ ex: text(s.ex, 60, 'Exercise name'), lb: num(s.lb, 0, 2000, 'Weight lifted'), reps: Math.round(num(s.reps, 1, 500, 'Reps')) }));
  await q('insert into sessions values ($1,$2,$3,$4) on conflict (id) do update set date=excluded.date,name=excluded.name,sets=excluded.sets',
    [uuid(req.params.id), date(req.body.date), text(req.body.name, 40, 'Workout name'), JSON.stringify(clean)]);
  res.json({ ok: true });
});
app.delete('/api/sessions/:id', async (req, res) => { await q('delete from sessions where id=$1', [uuid(req.params.id)]); res.json({ ok: true }); });
app.put('/api/goals/:id', async (req, res) => {
  await q(`insert into goals (id,title,target,current,unit) values ($1,$2,$3,$4,$5)
    on conflict (id) do update set title=excluded.title,target=excluded.target,current=excluded.current,unit=excluded.unit`,
    [uuid(req.params.id), text(req.body.title, 80, 'Goal'), num(req.body.target, 0.01, 1e7, 'Target'), num(req.body.current ?? 0, 0, 1e7, 'Progress'), String(req.body.unit ?? '').trim().slice(0, 20)]);
  res.json({ ok: true });
});
app.delete('/api/goals/:id', async (req, res) => { await q('delete from goals where id=$1', [uuid(req.params.id)]); res.json({ ok: true }); });
/* ---- points, rewards and reminders ---- */
const WORTH = { gym: 20, food: 5, protein: 5, week: 30 };
app.post('/api/awards', async (req, res) => {
  const items = req.body.items; need(Array.isArray(items) && items.length <= 2000, 'Those points did not look right.');
  let added = 0;
  // Once earned, points stay, even if an entry is edited later.
  for (const i of items) {
    need(Object.hasOwn(WORTH, i.kind) && date(i.date) <= today(), 'Those points did not look right.');
    if ((await q('insert into points values ($1,$2,$3) on conflict do nothing returning pts', [i.date, i.kind, WORTH[i.kind]])).length) added += WORTH[i.kind];
  }
  res.json({ added });
});
app.put('/api/rewards', async (req, res) => {
  const l = req.body.rewards; need(Array.isArray(l) && l.length <= 20, 'Keep it to 20 rewards.');
  await setSetting('rewards', l.map(r => ({ id: uuid(r.id), title: text(r.title, 60, 'Reward'), cost: Math.round(num(r.cost, 10, 100000, 'Points')) }))); res.json({ ok: true });
});
app.put('/api/redemptions/:id', async (req, res) => {
  const cost = Math.round(num(req.body.cost, 10, 100000, 'Points'));
  const done = await q(`insert into redemptions select $1,$2,$3::int,$4 where
    (select coalesce(sum(pts),0) from points) - (select coalesce(sum(cost),0) from redemptions) >= $3::int on conflict do nothing returning id`,
    [uuid(req.params.id), text(req.body.title, 60, 'Reward'), cost, today()]);
  need(done.length, "You don't have enough points for that yet."); res.json({ ok: true });
});
app.delete('/api/redemptions/:id', async (req, res) => { await q('delete from redemptions where id=$1', [uuid(req.params.id)]); res.json({ ok: true }); });
app.put('/api/reminders', async (req, res) => {
  const b = req.body; need(/^([01]\d|2[0-3]):[0-5]\d$/.test(b.time), 'Pick a time.');
  need(Array.isArray(b.days) && b.days.every(d => Number.isInteger(d) && d >= 0 && d < 7), 'Pick your days.');
  need(!b.on || b.days.length, 'Pick at least one day.');
  await setSetting('reminders', { on: b.on === true, time: b.time, days: [...new Set(b.days)].sort(), food: b.food === true }); res.json({ ok: true });
});
app.post('/api/push', async (req, res) => {
  const s = req.body; let host; try { const u = new URL(s.endpoint); host = u.protocol === 'https:' && u.hostname; } catch {}
  need(host && /(^|\.)(push\.apple\.com|googleapis\.com|push\.services\.mozilla\.com|notify\.windows\.com)$/.test(host) && s.keys?.p256dh && s.keys?.auth, 'This phone could not be set up for reminders.');
  await q('insert into push_subs values ($1,$2) on conflict (endpoint) do update set sub=excluded.sub', [s.endpoint, JSON.stringify({ endpoint: s.endpoint, keys: { p256dh: String(s.keys.p256dh), auth: String(s.keys.auth) } })]);
  res.json({ ok: true });
});
app.post('/api/push/test', async (req, res) => {
  need(await reminders.send({ title: 'Reminders are on', body: 'This is what a nudge will look like.', url: '/' }), 'No phone received it. Turn reminders off and on again.'); res.json({ ok: true });
});

/* ---- training plan and food ---- */
app.put('/api/plan', async (req, res) => {
  const p = req.body.days;
  need(Array.isArray(p) && p.length === 7, 'The plan needs all seven days.');
  const clean = p.map(d => {
    need(Array.isArray(d.ex) && d.ex.length <= 20, 'That is too many lifts for one day.');
    return { name: text(d.name, 40, 'Day name'), rest: d.rest === true, ex: d.ex.map(e => [text(e[0], 60, 'Lift name'), Math.round(num(e[1], 1, 12, 'Sets')), String(e[2] ?? '').trim().slice(0, 12)]) };
  });
  await setSetting('plan', clean); res.json({ ok: true });
});
app.put('/api/targets', async (req, res) => {
  const kcal = Math.round(num(req.body.kcal, 1, 10000, 'Calories'));
  need(kcal >= 1500, 'The lowest target here is 1,500 calories. Going lower is something to plan with a doctor or dietitian.');
  await setSetting('food_targets', { kcal, protein: Math.round(num(req.body.protein, 20, 400, 'Protein')) }); res.json({ ok: true });
});
const MEALS = ['Breakfast', 'Lunch', 'Dinner', 'Snacks'];
app.put('/api/foods/:id', async (req, res) => {
  const b = req.body; need(MEALS.includes(b.meal), 'Pick a meal.');
  await q(`insert into foods (id,date,meal,name,serving,qty,kcal,protein,carbs,fat) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
    on conflict (id) do update set date=excluded.date,meal=excluded.meal,name=excluded.name,serving=excluded.serving,qty=excluded.qty,
    kcal=excluded.kcal,protein=excluded.protein,carbs=excluded.carbs,fat=excluded.fat`,
    [uuid(req.params.id), date(b.date), b.meal, text(b.name, 120, 'Food name'), String(b.serving ?? '').trim().slice(0, 40), num(b.qty, 0.05, 50, 'Servings'),
      num(b.kcal, 0, 5000, 'Calories'), num(b.protein || 0, 0, 500, 'Protein'), num(b.carbs || 0, 0, 1000, 'Carbs'), num(b.fat || 0, 0, 500, 'Fat')]);
  res.json({ ok: true });
});
app.delete('/api/foods/:id', async (req, res) => { await q('delete from foods where id=$1', [uuid(req.params.id)]); res.json({ ok: true }); });
const found = new Map(); let calls = [];
app.get('/api/foodsearch', async (req, res) => {
  const term = text(req.query.q, 60, 'Search').toLowerCase();
  if (found.has(term)) return res.json(found.get(term));
  calls = calls.filter(t => t > Date.now() - 60_000);
  if (calls.length >= 9) return res.status(429).json({ error: 'Too many searches in a row. Wait a minute.' });   // Open Food Facts allows 10 a minute
  calls.push(Date.now());
  let hits;
  try {
    const r = await fetch(`${process.env.OFF_BASE_URL || 'https://search.openfoodfacts.org'}/search?` + new URLSearchParams({ q: term, page_size: 24, fields: 'product_name,brands,nutriments,serving_size,serving_quantity' }),
      { headers: { 'User-Agent': 'Lap2027/1.0 (https://github.com/ryanjbusker/fitness)' }, signal: AbortSignal.timeout(10_000) });
    if (!r.ok) throw new Error(r.status);
    hits = (await r.json()).hits || [];
  } catch (e) { console.error('Food search:', e.message); return res.status(502).json({ error: 'The packaged food list is not answering. Enter it by hand for now.' }); }
  const out = [];
  for (const h of hits) {
    const n = h.nutriments || {}, k = n['energy-kcal_100g'];
    if (!h.product_name || !(k >= 0 && k <= 900)) continue;
    const sq = Number(h.serving_quantity), g = sq > 0 && sq < 1500 ? sq : 100, per = v => Math.round((v || 0) * g / 10) / 10;
    const brand = String([h.brands].flat()[0] || '').replace(/^\w\w:/, '').replace(/-/g, ' ');
    out.push([(brand && !h.product_name.toLowerCase().includes(brand.toLowerCase()) ? `${h.product_name}, ${brand}` : h.product_name).slice(0, 110),
      (sq > 0 && g === sq ? String(h.serving_size || `${g} g`) : '100 g').slice(0, 40), Math.round(per(k)), per(n.proteins_100g), per(n.carbohydrates_100g), per(n.fat_100g)]);
  }
  if (found.size > 300) found.clear();
  found.set(term, out); res.json(out);
});
app.post('/api/garmin/sync', async (req, res) => {
  need(garmin.configured(), 'Add GARMIN_API_KEY in Render first, under Environment.');
  try { res.json(await garmin.sync(today())); } catch (e) { res.status(502).json({ error: e.message }); }
});

app.use('/api', (req, res) => res.status(404).json({ error: 'Not found.' }));
app.use((err, req, res, next) => {
  const status = err.status || 500;
  if (status >= 500) console.error(err);
  res.status(status).json({ error: status >= 500 ? 'Something broke on the server. Try again.' : err instanceof Bad ? err.message : 'That request was not valid.' });
});

await migrate();
secret = await getSetting('session_secret');
await reminders.setup();
reminders.start(TZ);
const server = app.listen(process.env.PORT || 3000, () => console.log('Listening on', server.address().port));
export { server };
