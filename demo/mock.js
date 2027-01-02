// Sample data for the preview. Nothing here reaches the real app.
{
  const day = 864e5, D0 = Date.UTC(2027, 0, 1) / day, T = Date.UTC(2027, 5, 17) / day, iso = n => new Date(n * day).toISOString().slice(0, 10);
  const clampd = v => Math.max(5, Math.min(100, v));
  let seed = 7; const rnd = () => (seed = seed * 16807 % 2147483647) / 2147483647;
  const id = () => '10000000-1000-4000-8000-' + String(Math.floor(rnd() * 1e12)).padStart(12, '0');
  const S = { today: iso(T), ingestToken: 'sample-key', weights: [], sessions: [], checkins: [], activities: [], daily: [], foods: [], points: [], rewards: null, redemptions: [], reminders: { on: false, time: '17:00', days: [0, 1, 2, 3, 4], food: false, key: '', phones: 0 }, plan: null, targets: { kcal: 2250, protein: 165 },
    profile: { startDate: '2027-01-01', endDate: '2027-12-31', startLb: 212, goalLb: 185, gymMin: 4, planDays: 5 },
    garmin: { configured: true, last: { at: new Date().toISOString(), failed: [] } },
    goals: [{ id: id(), title: 'Bench press', target: 225, current: 195, unit: 'lb' }, { id: id(), title: 'Run a half marathon', target: 13.1, current: 8, unit: 'mi' }] };
  const START = { 'Bench press': 155, 'Barbell row': 125, 'Dumbbell shoulder press': 40, 'Lat pulldown': 120, 'Squat': 185, 'Romanian deadlift': 155, 'Leg press': 270, 'Incline dumbbell press': 50, 'Seated cable row': 120, 'Overhead press': 95, 'Deadlift': 225 };
  let k = 0;
  for (let n = D0; n <= T; n++) {
    const i = n - D0, dow = (n + 3) % 7;
    if (rnd() < .8 || n === T) S.weights.push({ date: iso(n), lb: +(212 - 14.5 * Math.pow(i / 167, .85) + Math.sin(i / 11) * 1 + (rnd() - .5) * 2.6).toFixed(1), bodyFat: +(27 - i * .024).toFixed(1), source: 'scale' });
    const p = window.CATALOG.split[dow];
    if (!p.rest && (rnd() < .86 || n > T - 20 && dow < 4) && n !== T) {
      const up = Math.floor(i / 21) * 5;
      S.sessions.push({ id: id(), date: iso(n), name: p.name, sets: p.ex.flatMap(([ex, sets, reps]) => Array.from({ length: sets }, (_, j) => { const b = START[ex] || 35, r = parseInt(reps); return { ex, lb: b + (b < 60 ? Math.floor(up / 10) * 5 : up), reps: r + (rnd() < .5 ? 1 : 0) - (j > 2 ? 1 : 0) }; })) });
    }
    if (n > T - 90) {
      const gymBefore = S.sessions.at(-1)?.date === iso(n - 1);
      S.daily.unshift({ date: iso(n), steps: Math.round((dow < 5 ? 8600 : 6400) + (rnd() - .5) * 5000), restingHr: Math.round(60 - i * .03 + (rnd() - .5) * 4), sleepS: Math.round(24600 + (gymBefore ? 1500 : 0) + (rnd() - .5) * 6400), stress: Math.round(36 - i * .04 + (rnd() - .5) * 14), batteryHigh: Math.round(clampd(72 + (rnd() - .5) * 34)), batteryLow: 18, burned: Math.round(2750 + (rnd() - .5) * 400), activeMin: 30 });
    }
    if (n > T - 21) [['Breakfast', 12, 1], ['Breakfast', 10, 1], ['Breakfast', 30, 1], ['Lunch', 0, 1.5], ['Lunch', 18, 1], ['Lunch', 34, 1], ['Dinner', n % 2 ? 5 : 3, 1.5], ['Dinner', 25, 1], ['Dinner', 37, 1], ['Snacks', 16, 1], ['Snacks', 39, 1], ['Breakfast', 20, 1], ['Lunch', 31, 1], ['Dinner', 22, 1], ['Snacks', 38, 1], ['Snacks', 28, 1]].forEach(([meal, f, qty]) => { if (n === T && (meal === 'Dinner' || meal === 'Snacks') || rnd() < .08) return; const [name, serving, kcal, protein, carbs, fat] = window.CATALOG.foods[f]; S.foods.push({ id: id(), date: iso(n), meal, name, serving, qty, kcal, protein, carbs, fat }); });
    if (dow === 2) S.activities.push({ id: String(n), date: iso(n), name: 'Easy run', type: 'running', durationS: 1900 + i * 6, distanceM: 4600 + i * 22, avgHr: 148 });
    if (n < T) S.checkins.push({ date: iso(n), food: ['on', 'on', 'on', 'mostly', 'off', 'off'][Math.floor(rnd() * 6)], protein: rnd() < .6 });
  }
  S.redemptions.push({ id: id(), title: 'New gym shoes', cost: 500, date: '2027-02-06' }, { id: id(), title: 'A massage', cost: 1500, date: '2027-04-24' }, { id: id(), title: 'Concert tickets', cost: 1000, date: '2027-06-05' });
  const put = (list, key, v) => { const i = S[list].findIndex(x => x[key] === v[key]); i < 0 ? S[list].push(v) : S[list][i] = { ...S[list][i], ...v }; if (v.date) S[list].sort((a, b) => a.date < b.date ? -1 : 1); };
  window.API = async (m, path, b) => {
    const [, kind, key] = path.split('/');
    if (kind === 'state') return structuredClone(S);
    if (kind === 'logout') throw new Error('This is the preview, so there is nothing to sign out of.');
    if (kind === 'awards') { const W = { gym: 20, food: 5, protein: 5, week: 30 }; let added = 0; for (const i of b.items) { S.points.push({ ...i, pts: W[i.kind] }); added += W[i.kind]; } return { added }; }
    if (kind === 'rewards') { S.rewards = structuredClone(b.rewards); return {}; }
    if (kind === 'push' || kind === 'reminders') throw new Error('Reminders work in the real app, not in this preview.');
    if (kind === 'redemptions' && m === 'PUT') { S.redemptions.push({ id: key, ...b, date: S.today }); return {}; }
    if (kind === 'plan') { S.plan = structuredClone(b.days); return {}; }
    if (kind === 'targets') { if (!(parseFloat(b.kcal) >= 1500)) throw new Error('The lowest target here is 1,500 calories. Going lower is something to plan with a doctor or dietitian.'); S.targets = { kcal: parseFloat(b.kcal), protein: parseFloat(b.protein) }; return {}; }
    if (kind.startsWith('foodsearch')) throw new Error('Packaged food search works in the real app, not in this preview.');
    if (kind === 'garmin') return { failed: [] };
    if (kind === 'profile') { const p = { ...b }; for (const f of ['startLb', 'goalLb', 'gymMin', 'planDays']) p[f] = parseFloat(b[f]); if (!(p.goalLb < p.startLb)) throw new Error('Your goal weight should be lower than your starting weight.'); S.profile = p; return {}; }
    const k2 = { weights: 'date', checkins: 'date', sessions: 'id', goals: 'id', foods: 'id', redemptions: 'id' }[kind];
    if (m === 'DELETE') S[kind] = S[kind].filter(x => x[k2] !== key);
    else { const v = { ...b, [k2]: key }; for (const f of ['lb', 'current', 'target', 'qty', 'kcal']) if (f in v) { v[f] = parseFloat(v[f]); if (!Number.isFinite(v[f])) throw new Error('Enter a number.'); } if (kind === 'weights') v.bodyFat = parseFloat(v.bodyFat) || null; put(kind, k2, v); }
    return {};
  };
}