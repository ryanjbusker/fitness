// Sample data for the preview. Nothing here reaches the real app.
{
  const day = 864e5, D0 = Date.UTC(2027, 0, 1) / day, T = Date.UTC(2027, 5, 17) / day, iso = n => new Date(n * day).toISOString().slice(0, 10);
  let seed = 7; const rnd = () => (seed = seed * 16807 % 2147483647) / 2147483647;
  const id = () => '10000000-1000-4000-8000-' + String(Math.floor(rnd() * 1e12)).padStart(12, '0');
  const S = { today: iso(T), ingestToken: 'sample-key', weights: [], sessions: [], checkins: [], activities: [], daily: [],
    profile: { startDate: '2027-01-01', endDate: '2027-12-31', startLb: 212, goalLb: 185, gymMin: 4, planDays: 5 },
    garmin: { configured: true, last: { at: new Date().toISOString(), failed: [] } },
    goals: [{ id: id(), title: 'Bench press', target: 225, current: 195, unit: 'lb' }, { id: id(), title: 'Run a half marathon', target: 13.1, current: 8, unit: 'mi' }] };
  const plans = { Push: [['Bench press', 155, 8], ['Overhead press', 95, 8], ['Triceps pushdown', 50, 12]], Pull: [['Lat pulldown', 120, 10], ['Barbell row', 125, 8], ['Biceps curl', 30, 10]], Legs: [['Squat', 185, 6], ['Romanian deadlift', 155, 8], ['Leg press', 270, 10]] };
  let k = 0;
  for (let n = D0; n <= T; n++) {
    const i = n - D0, dow = (n + 3) % 7;
    if (rnd() < .8 || n === T) S.weights.push({ date: iso(n), lb: +(212 - 14.5 * Math.pow(i / 167, .85) + Math.sin(i / 11) * 1 + (rnd() - .5) * 2.6).toFixed(1), bodyFat: +(27 - i * .024).toFixed(1), source: 'scale' });
    if ([0, 1, 3, 5].includes(dow) && (rnd() < .93 || n > T - 30) || dow === 6 && rnd() < .2) {
      const name = Object.keys(plans)[k++ % 3], up = Math.floor(i / 21) * 5;
      S.sessions.push({ id: id(), date: iso(n), name, sets: plans[name].flatMap(([ex, lb, r]) => [0, 1, 2].map(j => ({ ex, lb: lb + (lb < 60 ? Math.floor(up / 2 / 5) * 5 : up), reps: r - (j === 2 ? 1 : 0) + (rnd() < .3 ? 1 : 0) }))) });
    }
    if (dow === 2) S.activities.push({ id: String(n), date: iso(n), name: 'Easy run', type: 'running', durationS: 1900 + i * 6, distanceM: 4600 + i * 22, avgHr: 148 });
    if (n < T) S.checkins.push({ date: iso(n), food: ['on', 'on', 'on', 'mostly', 'off', 'off'][Math.floor(rnd() * 6)], protein: rnd() < .6 });
  }
  S.daily.push({ date: S.today, steps: 7412, restingHr: 56, sleepS: 26340 });
  const put = (list, key, v) => { const i = S[list].findIndex(x => x[key] === v[key]); i < 0 ? S[list].push(v) : S[list][i] = { ...S[list][i], ...v }; if (v.date) S[list].sort((a, b) => a.date < b.date ? -1 : 1); };
  window.API = async (m, path, b) => {
    const [, kind, key] = path.split('/');
    if (kind === 'state') return structuredClone(S);
    if (kind === 'logout') throw new Error('This is the preview, so there is nothing to sign out of.');
    if (kind === 'garmin') return { failed: [] };
    if (kind === 'profile') { const p = { ...b }; for (const f of ['startLb', 'goalLb', 'gymMin', 'planDays']) p[f] = parseFloat(b[f]); if (!(p.goalLb < p.startLb)) throw new Error('Your goal weight should be lower than your starting weight.'); S.profile = p; return {}; }
    const k2 = { weights: 'date', checkins: 'date', sessions: 'id', goals: 'id' }[kind];
    if (m === 'DELETE') S[kind] = S[kind].filter(x => x[k2] !== key);
    else { const v = { ...b, [k2]: key }; for (const f of ['lb', 'current', 'target']) if (f in v) { v[f] = parseFloat(v[f]); if (!Number.isFinite(v[f])) throw new Error('Enter a number.'); } if (kind === 'weights') v.bodyFat = parseFloat(v.bodyFat) || null; put(kind, k2, v); }
    return {};
  };
}
