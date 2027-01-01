import express from 'express';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { q, migrate, getSetting, setSetting } from './db.js';
import * as garmin from './garmin.js';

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
  const [weights, sessions, checkins, activities, daily, goals, profile, last, ingestToken] = await Promise.all([
    q('select date, lb, body_fat as "bodyFat", source from weights order by date'),
    q('select * from sessions order by date, id'),
    q('select * from checkins order by date'),
    q('select id::text, date, name, type, duration_s as "durationS", distance_m as "distanceM", calories, avg_hr as "avgHr" from activities order by date'),
    q('select date, steps, resting_hr as "restingHr", sleep_s as "sleepS" from daily order by date desc limit 60'),
    q('select id, title, target, current, unit from goals order by created_at'),
    getSetting('profile'), getSetting('garmin_last'), getSetting('ingest_token'),
  ]);
  res.set('Cache-Control', 'no-store').json({ today: today(), weights, sessions, checkins, activities, daily, goals,
    profile: profile ?? null, garmin: { configured: garmin.configured(), last: last ?? null }, ingestToken });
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
const server = app.listen(process.env.PORT || 3000, () => console.log('Listening on', server.address().port));
export { server };
