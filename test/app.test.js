// Needs DATABASE_URL pointing at an empty, throwaway database.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { randomUUID } from 'node:crypto';
let base, cookie, srv, fake, pool, today;
const call = async (m, p, b, h = {}) => { const r = await fetch(base + p, { method: m, headers: { 'Content-Type': 'application/json', cookie, ...h }, body: b && JSON.stringify(b) }); return { s: r.status, b: await r.json().catch(() => null), r }; };
before(async () => {
  today = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago' }).format(new Date());
  fake = http.createServer((q, r) => {
    const j = o => { r.setHeader('Content-Type', 'application/json'); r.end(JSON.stringify(o)); };
    if (q.url.startsWith('/search?')) return j({ hits: [{ product_name: 'Yogurt', brands: ['xx:Acme'], serving_quantity: 150, serving_size: '1 cup (150 g)', nutriments: { 'energy-kcal_100g': 60, proteins_100g: 10, carbohydrates_100g: 4, fat_100g: 0 } }, { product_name: 'Broken', nutriments: {} }] });
    if (q.url.endsWith('/token')) return q.headers.authorization === 'ApiKey k' ? r.end('bare-token') : (r.statusCode = 401, r.end());
    if (q.headers.authorization !== 'Bearer bare-token') { r.statusCode = 401; return r.end(); }
    if (q.url.includes('search/activities')) return j([{ activityId: 21234567890, activityName: 'Strength', startTimeLocal: today + ' 07:10:00', activityType: { typeKey: 'strength_training' }, duration: 3300.4, distance: 0, calories: 310, averageHR: 118 }]);
    if (q.url.includes('dailysummaries')) return j({ data: [{ calendarDate: today, movement: { steps: { value: 8000 } }, heartRate: { restingValue: 55 }, stress: { avgLevel: 31 }, bodyBattery: { maxValue: 88, minValue: 20 }, calories: { burnedTotal: 2700 }, intensityMinutes: { moderate: 10, vigorous: 15 } }] });
    if (q.url.includes('sleep')) { r.statusCode = 500; return r.end(); }
    if (q.url.includes('weight')) return j([{ calendarDate: today, weight: 90718.5, bodyFat: 22.1 }]);
  });
  await new Promise(k => fake.listen(0, k));
  Object.assign(process.env, { APP_PASSWORD: 'test-only', GARMIN_API_KEY: 'k', GARMIN_BASE_URL: 'http://localhost:' + fake.address().port, OFF_BASE_URL: 'http://localhost:' + fake.address().port, PORT: '0' });
  srv = (await import('../server.js')).server; pool = (await import('../db.js')).pool;
  if (!srv.listening) await new Promise(k => srv.once('listening', k));
  base = 'http://localhost:' + srv.address().port;
});
after(async () => { srv.close(); fake.close(); await pool.end(); });
test('data is private until signed in', async () => {
  for (const [m, p] of [['GET', '/api/state'], ['PUT', '/api/profile'], ['DELETE', '/api/weights/' + today], ['POST', '/api/garmin/sync']]) assert.equal((await call(m, p)).s, 401);
  assert.equal((await call('GET', '/api/state', null, { cookie: 'lap=9999999999999.forged' })).s, 401);
  assert.equal((await call('POST', '/api/login', { password: 'nope' })).s, 401);
  const r = await call('POST', '/api/login', { password: 'test-only' }); assert.equal(r.s, 200); cookie = r.r.headers.get('set-cookie').split(';')[0];
});
test('profile', async () => {
  const p = { startDate: '2027-01-01', endDate: '2027-12-31', startLb: '200', goalLb: '180', gymMin: '4', planDays: '5' };
  assert.equal((await call('PUT', '/api/profile', { ...p, goalLb: 210 })).s, 400);
  assert.equal((await call('PUT', '/api/profile', p)).s, 200);
  assert.equal((await call('GET', '/api/state')).b.profile.goalLb, 180);
});
test('garmin sync survives one part failing and keeps big ids', async () => {
  const r = await call('POST', '/api/garmin/sync'); assert.deepEqual(r.b.failed, ['sleep']);
  const s = (await call('GET', '/api/state')).b;
  assert.equal(s.activities[0].id, '21234567890'); assert.equal(s.activities[0].date, today);
  assert.equal(s.daily[0].steps, 8000); assert.equal(s.daily[0].restingHr, 55); assert.equal(s.daily[0].batteryHigh, 88); assert.equal(s.daily[0].burned, 2700); assert.equal(s.daily[0].activeMin, 40); assert.equal(s.weights[0].lb, 200);
});
test('scale intake', async () => {
  const t = (await call('GET', '/api/state')).b.ingestToken;
  assert.equal((await call('POST', '/api/ingest/weight', { weight: 190 }, { authorization: 'Bearer wrong' })).s, 401);
  const send = b => call('POST', '/api/ingest/weight', b, { authorization: 'Bearer ' + t, cookie: '' });
  assert.equal((await send({ weight: '90 kg' })).b.savedPounds, 198.4);
  assert.equal((await send({ weight: '199.6 lb', bodyFat: .221 })).b.savedPounds, 199.6);
  assert.equal((await send({ weight: '' })).s, 400);
  await call('POST', '/api/garmin/sync');
  const w = (await call('GET', '/api/state')).b.weights; assert.equal(w.length, 1); assert.equal(w[0].lb, 199.6); assert.equal(w[0].source, 'scale'); assert.equal(w[0].bodyFat, 22.1);
});
test('workouts, food, goals, weights: save, edit, delete', async () => {
  const id = randomUUID(), g = randomUUID();
  assert.equal((await call('PUT', '/api/sessions/' + id, { date: today, name: 'Push', sets: [] })).s, 400);
  for (const reps of [8, 9]) assert.equal((await call('PUT', '/api/sessions/' + id, { date: today, name: 'Push', sets: [{ ex: 'Bench', lb: 135, reps }] })).s, 200);
  for (const food of ['on', 'off']) assert.equal((await call('PUT', '/api/checkins/' + today, { food, protein: true })).s, 200);
  assert.equal((await call('PUT', '/api/goals/' + g, { title: 'Bench', target: '225', current: '135', unit: 'lb' })).s, 200);
  assert.equal((await call('PUT', '/api/weights/2027-01-02', { lb: '198.2', bodyFat: '' })).s, 200);
  assert.equal((await call('PUT', '/api/weights/2027-02-30', { lb: 198 })).s, 400);
  const s = (await call('GET', '/api/state')).b;
  assert.equal(s.sessions.length, 1); assert.equal(s.sessions[0].sets[0].reps, 9); assert.equal(s.checkins[0].food, 'off'); assert.equal(s.goals[0].target, 225);
  for (const p of ['sessions/' + id, 'goals/' + g, 'weights/2027-01-02']) assert.equal((await call('DELETE', '/api/' + p)).s, 200);
  assert.equal((await call('GET', '/api/state')).b.sessions.length, 0);
});
test('food, targets and plan', async () => {
  const id = randomUUID(), f = { date: today, meal: 'Lunch', name: 'Rice', serving: '1 cup', qty: '1.5', kcal: '205', protein: 4, carbs: 45, fat: '' };
  assert.equal((await call('PUT', '/api/foods/' + id, { ...f, meal: 'Brunch' })).s, 400);
  assert.equal((await call('PUT', '/api/foods/' + id, f)).s, 200);
  assert.equal((await call('PUT', '/api/targets', { kcal: 900, protein: 150 })).s, 400);
  assert.equal((await call('PUT', '/api/targets', { kcal: '2200', protein: '150' })).s, 200);
  const days = Array.from({ length: 7 }, (_, i) => ({ name: 'D' + i, rest: i > 4, ex: i > 4 ? [] : [['Squat', '4', '6-8']] }));
  assert.equal((await call('PUT', '/api/plan', { days: days.slice(1) })).s, 400);
  assert.equal((await call('PUT', '/api/plan', { days })).s, 200);
  const s = (await call('GET', '/api/state')).b;
  assert.equal(s.foods[0].qty, 1.5); assert.equal(s.targets.kcal, 2200); assert.equal(s.plan[0].ex[0][1], 4);
  assert.deepEqual((await call('GET', '/api/foodsearch?q=yogurt')).b, [['Yogurt, Acme', '1 cup (150 g)', 90, 15, 6, 0]]);
  assert.equal((await call('GET', '/api/foodsearch?q=yogurt', null, { cookie: '' })).s, 401);
  assert.equal((await call('DELETE', '/api/foods/' + id)).s, 200);
});
test('points stay, and rewards cannot be overspent', async () => {
  const post = items => call('POST', '/api/awards', { items });
  assert.equal((await post([{ date: today, kind: 'gym' }, { date: today, kind: 'food' }])).b.added, 25);
  assert.equal((await post([{ date: today, kind: 'gym' }])).b.added, 0);
  assert.equal((await post([{ date: '2099-01-01', kind: 'gym' }])).s, 400); assert.equal((await post([{ date: today, kind: 'constructor' }])).s, 400);
  const id = randomUUID();
  assert.equal((await call('PUT', '/api/rewards', { rewards: [{ id, title: 'Shoes', cost: '20' }] })).s, 200);
  assert.equal((await call('PUT', '/api/redemptions/' + randomUUID(), { title: 'Big', cost: 30 })).s, 400);
  assert.equal((await call('PUT', '/api/redemptions/' + id, { title: 'Shoes', cost: 20 })).s, 200);
  assert.equal((await call('PUT', '/api/redemptions/' + randomUUID(), { title: 'Shoes', cost: 20 })).s, 400);
  assert.equal((await call('GET', '/api/state')).b.redemptions.length, 1);
});
test('reminders: right time, once, quiet when done', async () => {
  const R = await import('../reminders.js'), got = [], tz = 'America/Chicago', at = s => R.check(new Date(s), tz);
  const sub = { endpoint: 'https://web.push.apple.com/abc', keys: { p256dh: 'x', auth: 'y' } };
  assert.equal((await call('POST', '/api/push', { ...sub, endpoint: 'https://localhost/x' })).s, 400);
  assert.equal((await call('POST', '/api/push', sub)).s, 200);
  assert.equal((await call('PUT', '/api/reminders', { on: true, time: '25:00', days: [0] })).s, 400);
  assert.equal((await call('PUT', '/api/reminders', { on: true, time: '17:00', days: [0, 1, 2, 3, 4], food: true })).s, 200);
  R.setDeliver(async (s, b) => got.push(JSON.parse(b)));
  await pool.query("delete from settings where key='plan'");
  await pool.query("insert into sessions values (gen_random_uuid(),'2027-07-05','Upper A','[]')");          // a Monday, in daylight time
  assert.equal((await at('2027-07-06T21:59:00Z')).length, 0);                                             // 4:59 pm
  assert.equal((await at('2027-07-06T22:03:00Z'))[0].title, 'Lower A is up next'); assert.equal((await at('2027-07-06T22:04:00Z')).length, 0);
  await pool.query("insert into sessions values (gen_random_uuid(),'2027-07-07','Lower A','[]')");
  assert.equal((await at('2027-07-07T22:03:00Z')).length, 0);                                             // trained already
  assert.equal((await at('2027-07-10T22:03:00Z')).length, 0);                                             // Saturday is off
  await pool.query("insert into sessions values (gen_random_uuid(),'2027-07-08','Upper B','[]'),(gen_random_uuid(),'2027-07-06','Easy','[]')");
  assert.equal((await at('2027-07-09T22:03:00Z')).length, 0);                                             // 4 of 4 this week
  assert.match((await at('2027-07-16T22:03:00Z'))[0].body, /few days/);
  assert.equal((await at('2027-07-17T01:05:00Z'))[0].title, 'How did food go today?');
  assert.equal(got.length, 3);
  R.setDeliver(async () => { throw Object.assign(new Error('gone'), { statusCode: 410 }); });
  assert.equal((await call('POST', '/api/push/test')).s, 400); assert.equal((await call('GET', '/api/state')).b.reminders.phones, 0);
});
test('guessing the password gets slowed down', async () => { let s; for (let i = 0; i < 12; i++) s = (await call('POST', '/api/login', { password: 'x' + i })).s; assert.equal(s, 429); });
