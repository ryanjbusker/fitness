{
'use strict';
const $ = s => document.querySelector(s), view = $('#view'), nav = $('#nav'), sheet = $('#sheet'), toastEl = $('#toast');
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const store = { get(k) { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } }, set(k, v) { try { v === null ? localStorage.removeItem(k) : localStorage.setItem(k, JSON.stringify(v)); } catch {} } };
const uid = () => crypto.randomUUID ? crypto.randomUUID() : '10000000-1000-4000-8000-100000000000'.replace(/[018]/g, c => (+c ^ crypto.getRandomValues(new Uint8Array(1))[0] & 15 >> +c / 4).toString(16));

/* dates are YYYY-MM-DD strings, compared as day numbers */
const dn = d => Math.round(Date.parse(d + 'T00:00:00Z') / 864e5);
const ds = n => new Date(n * 864e5).toISOString().slice(0, 10);
const fmt = (d, o = { month: 'short', day: 'numeric' }) => new Intl.DateTimeFormat('en-US', { ...o, timeZone: 'UTC' }).format(new Date(d + 'T12:00:00Z'));
const monday = n => n - ((n + 3) % 7);
const one = n => (Math.round(n * 10) / 10).toFixed(1);
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

const I = {
  today: '<path d="M8 4h8a8 8 0 0 1 0 16H8A8 8 0 0 1 8 4z"/><path d="M8.500 9h7a3 3 0 0 1 0 6h-7a3 3 0 0 1 0-6z"/>',
  weight: '<path d="M3 6l6 5 4-2 8 8"/><path d="M21 11v6h-6"/>',
  gym: '<path d="M6 6v12M3 9v6M18 6v12M21 9v6M6 12h12"/>',
  food: '<path d="M12 7c-2-3-8-2-8 4 0 5 3 10 6 10 1 0 1-.6 2-.6s1 .6 2 .6c3 0 6-5 6-10 0-6-6-7-8-4z"/><path d="M12 7c0-2 1-4 3-5"/>',
  body: '<path d="M3 12h4l2-6 4 13 3-9 1.5 2H21"/>',
  goals: '<path d="M5 21V4M5 5h13l-3 4 3 4H5"/>',
  gear: '<path d="M4 7h10M18 7h2M4 17h2M10 17h10"/><circle cx="16" cy="7" r="2"/><circle cx="8" cy="17" r="2"/>',
  left: '<path d="M15 5l-7 7 7 7"/>', right: '<path d="M9 5l7 7-7 7"/>',
  check: '<path d="M5 12l5 5 9-10"/>', x: '<path d="M6 6l12 12M18 6L6 18"/>',
};
const icon = n => `<svg class="i" viewBox="0 0 24 24" aria-hidden="true">${I[n]}</svg>`;

/* background: the bend of a running track, turf inside */
$('.track').innerHTML = [330, 400, 470, 540, 610, 680].map(r => `<path d="M${-180} ${650 - r}a${r} ${r} 0 0 1 0 ${2 * r}"/>`).join('') + '<path class="turf" d="M-180 390a260 260 0 0 1 0 520"/>';

let S, tab = 'today', range = store.get('range') || 90;
const GYM = /strength|hiit|indoor_cardio|elliptical|stair|indoor_rowing|indoor_cycling|treadmill|pilates|yoga/;

/* ---- figures ---- */
function calc() {
  const p = S.profile, t = dn(S.today), W = S.weights.map(w => ({ ...w, n: dn(w.date), lb: +w.lb }));
  const avgAt = n => { const a = W.filter(w => w.n <= n && w.n > n - 7); return a.length ? a.reduce((s, w) => s + w.lb, 0) / a.length : null; };
  const last = W.at(-1), current = last ? avgAt(last.n) : p.startLb;
  const a = dn(p.startDate), b = dn(p.endDate), frac = clamp((t - a + 1) / (b - a + 1), 0, 1);
  const gymDays = new Set([...S.sessions.map(s => s.date), ...S.activities.filter(x => GYM.test(x.type)).map(x => x.date)]);
  const inYear = d => dn(d) >= a && dn(d) <= b;
  const gymCount = [...gymDays].filter(inYear).length, weeks = (b - a + 1) / 7;
  const planCount = S.checkins.filter(c => c.food !== 'off' && inYear(c.date)).length;
  const gymGoal = Math.round(weeks * p.gymMin), planGoal = Math.round(weeks * p.planDays);
  const wk = monday(t), inWeek = s => [...gymDays].filter(d => monday(dn(d)) === s).length;
  // A week stays won even if the goal is raised later. Every 4 won weeks bank a pass (2 at most), and a pass covers a missed week.
  const won = new Set(S.points.filter(x => x.kind === 'week').map(x => dn(x.date))), hit = s => won.has(s) || inWeek(s) >= p.gymMin;
  let streak = 0, run = 0, passes = 0, covered = false;
  for (let s = monday(a); s <= wk; s += 7) {
    covered = false;
    if (hit(s)) { streak++; if (++run % 4 === 0) passes = Math.min(2, passes + 1); }
    else if (s === wk || s < a) continue;   // this week isn't over, and a part week at the start is free
    else if (passes) { passes--; covered = true; } else streak = run = 0;
    if (s < wk) var lastCovered = covered;
  }
  const earned = S.points.reduce((t, x) => t + x.pts, 0), balance = earned - S.redemptions.reduce((t, x) => t + x.cost, 0);
  const total = p.startLb - p.goalLb, planned = n => p.startLb - total * clamp((n - a) / (b - a), 0, 1);
  return { p, t, a, b, W, avgAt, last, current, frac, gymDays, gymCount, gymGoal, planCount, planGoal, wk, week: inWeek(wk), inWeek, hit, streak, passes, lastCovered, toPass: 4 - run % 4, earned, balance, total, planned, lost: p.startLb - current };
}

/* ---- the year as one lap. Same t gives the same place in every lane ---- */
function lapSVG(c) {
  const L = 176, cx = 180, cy = 116;
  const at = (f, r) => {
    const mid = 84, arc = Math.PI * mid, tot = 2 * L + 2 * arc; let d = clamp(f, 0, 1) * tot;
    if (d <= L) return [cx - L / 2 + d, cy + r]; d -= L;
    if (d <= arc) { const g = Math.PI / 2 - d / mid; return [cx + L / 2 + r * Math.cos(g), cy + r * Math.sin(g)]; } d -= arc;
    if (d <= L) return [cx + L / 2 - d, cy - r]; d -= L;
    const g = -Math.PI / 2 - d / mid; return [cx - L / 2 + r * Math.cos(g), cy + r * Math.sin(g)];
  };
  const path = (f, r) => { const n = Math.max(1, Math.ceil(f * 120)); return Array.from({ length: n + 1 }, (_, i) => at(f * i / n, r).map(v => v.toFixed(1))).map((q, i) => (i ? 'L' : 'M') + q).join(''); };
  const lanes = [[100, 'gym', c.gymCount / c.gymGoal], [84, 'weight', c.lost / c.total], [68, 'plan', c.planCount / c.planGoal]];
  const [x1, y1] = at(c.frac, 59), [x2, y2] = at(c.frac, 109);
  const toGo = c.current - c.p.goalLb;
  return `<svg class="lap" viewBox="-18 0 396 232" role="img" aria-label="Your year as one lap. Gym ${Math.round(lanes[0][2] * 100)}%, weight ${Math.round(lanes[1][2] * 100)}%, food ${Math.round(lanes[2][2] * 100)}%. The year is ${Math.round(c.frac * 100)}% done.">
  ${lanes.map(([r, k, f]) => `<path class="base" d="${path(1, r)}Z"/>${f > 0 ? `<path class="fill" style="stroke:var(--${k})" d="${path(Math.max(.004, clamp(f, 0, 1)), r)}"/>` : ''}`).join('')}
  <line class="pace" x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}"/>
  <text x="180" y="122" font-size="50" font-weight="800">${one(c.current)}</text>
  <text class="sub" x="180" y="146">${toGo > 0 ? `${one(toGo)} lb to go` : 'Goal weight reached'}</text></svg>`;
}
const pace = (d, w) => d === 0 ? 'On pace' : `${plural(Math.abs(d), w)} ${d > 0 ? 'ahead' : 'behind'}`;

/* ---- screens ---- */
const head = (title, sub) => `<header><div><h1>${title}</h1>${sub ? `<p>${sub}</p>` : ''}</div><button class="icon" data-do="settings" aria-label="Settings">${icon('gear')}</button></header>`;
const M = CATALOG.muscles, IMG = n => window.BODY_IMG?.[n] || n;
const MEALS = ['Breakfast', 'Lunch', 'Dinner', 'Snacks'];
const plan = () => S.plan || CATALOG.split;
/* workouts go in order, not by weekday: the one after your last logged workout is next, however long ago that was */
const nextUp = () => {
  const P = plan(), order = P.map((_, i) => i).filter(i => !P[i].rest); if (!order.length) return 0;
  const last = [...S.sessions].reverse().find(s => order.some(i => P[i].name === s.name));
  return last ? order[(order.findIndex(i => P[i].name === last.name) + 1) % order.length] : order[0];
};
const lastGym = c => { const d = [...c.gymDays].map(dn).filter(n => n <= c.t); return d.length ? c.t - Math.max(...d) : 0; };
const short = d => ({ ...d, ex: d.ex.slice(0, 3) });
const liftMap = new Map(Object.entries(CATALOG.lifts).map(([k, v]) => [k.toLowerCase(), v]));
const works = ex => { const k = ex.toLowerCase(), v = liftMap.get(k) || (g => g ? [g[1], g[2]] : ['', ''])(CATALOG.guess.find(g => g[0].test(k))); return v.map(x => x.split(' ').filter(Boolean)); };
/* sets per muscle: a helping muscle counts half */
const tally = list => { const m = {}; for (const [ex, n] of list) { const [a, b] = works(ex); a.forEach(x => m[x] = (m[x] || 0) + n); b.forEach(x => m[x] = (m[x] || 0) + n / 2); } return m; };
const weekSets = c => tally(S.sessions.filter(s => monday(dn(s.date)) === c.wk).flatMap(s => s.sets.map(x => [x.ex, 1])));
const planLevels = d => { const m = {}; for (const [ex] of d.ex) { const [a, b] = works(ex); b.forEach(x => m[x] ??= .45); a.forEach(x => m[x] = 1); } return m; };
const weekLevels = t => Object.fromEntries(Object.entries(t).map(([k, v]) => [k, Math.ceil(clamp(.25 + v / 12, 0, 1) * 5) / 5]));
const LOWER = /quad|hamstring|gluteal|calves|adductors|tibialis/;
let figId = 0;
/* the grey body, with the lit copy showing through only where a muscle is worked */
function fig(side, lv, box, tap) {
  const by = {}, x = side === 'back' ? 724 : 0;
  for (const [k, v] of Object.entries(lv)) if (v > 0 && MUSCLES[side][k]) (by[v] ||= []).push(MUSCLES[side][k]);
  const names = Object.keys(lv).filter(k => lv[k] > 0).map(k => M[k]).join(', ');
  return `<svg class="fig" viewBox="${box}" role="img" aria-label="${side === 'back' ? 'Back' : 'Front'} of the body. Lit: ${names || 'nothing'}"><image href="${IMG(`body-${side}.webp`)}" width="724" height="1448"/>${Object.entries(by).map(([o, d]) => { const id = 'f' + ++figId; return `<clipPath id="${id}"><path transform="translate(${-x})" d="${d.join('')}"/></clipPath><image href="${IMG(`body-${side}-lit.webp`)}" width="724" height="1448" clip-path="url(#${id})" opacity="${o}"/>`; }).join('')}${tap ? `<g transform="translate(${-x})" fill="transparent">${Object.entries(MUSCLES[side]).map(([k, d]) => `<path data-do="muscle" data-v="${k}" d="${d}"/>`).join('')}</g>` : ''}</svg>`;
}
const UP = '150 225 424 500', LOW = '150 640 424 500', FULL = '20 70 684 1290';
function dayFig(d) {
  const lv = planLevels(d), ks = Object.keys(lv).filter(k => lv[k] === 1), low = ks.filter(k => LOWER.test(k)).length > ks.length / 2;
  const back = ks.filter(k => !MUSCLES.front[k]).length > ks.filter(k => MUSCLES.front[k]).length;
  return fig(back ? 'back' : 'front', lv, low ? LOW : UP);
}
const mins = d => { const n = d.ex.reduce((a, e) => a + e[1], 0) * 3; return `${Math.max(10, Math.round(n / 5) * 5)} min`; };
const mains = d => { const t = tally(d.ex.map(e => [e[0], e[1]])); return Object.keys(t).sort((a, b) => t[b] - t[a]).slice(0, 4).map(k => M[k]).join(', '); };

/* food */
const sum = (l, k) => l.reduce((a, f) => a + +f[k] * +f.qty, 0);
const n0 = v => Math.round(v).toLocaleString('en-US');
const eaten = d => S.foods.filter(f => f.date === d);
function macro(label, v, goal, unit, color) { return `<div class="macro"><div class="row"><span>${label}</span><span class="soft"><b class="num">${n0(v)}</b>${goal ? ` of ${n0(goal)}` : ''} ${unit}</span></div>${goal ? `<div class="bar"><i style="width:${clamp(v / goal, 0, 1) * 100}%;background:var(--${color})"></i></div>` : ''}</div>`; }
const foodSeg = d => { const ci = S.checkins.find(x => x.date === d); return `<div class="seg">${[['on', 'On plan'], ['mostly', 'Mostly'], ['off', 'Off plan']].map(([k, l]) => `<button data-do="food" data-d="${d}" data-v="${k}" aria-pressed="${ci?.food === k}">${l}</button>`).join('')}</div>`; };

/* lifestyle */
const mean = a => a.length ? a.reduce((x, y) => x + y, 0) / a.length : null;
const hm = s => `${Math.floor(Math.round(s / 60) / 60)}h ${Math.round(s / 60) % 60}m`;
const METRICS = [
  ['sleepS', 'Sleep', hm, 'bar', 25200, 1, 'The dashed line is 7 hours, the least the CDC advises for adults.'],
  ['restingHr', 'Resting heart rate', v => `${Math.round(v)} bpm`, 'line', 0, -1, 'It often drifts down as you get fitter.'],
  ['steps', 'Steps', n0, 'bar', 0, 1, ''],
  ['stress', 'Stress', v => String(Math.round(v)), 'line', 0, -1, "Garmin's 0 to 100 score. Lower is calmer."],
  ['batteryHigh', 'Body Battery peak', v => String(Math.round(v)), 'line', 0, 1, 'How charged you were at your best each day, out of 100.'],
];
function metricCard(c, [k, name, f, kind, goal, good, note]) {
  const m = new Map(S.daily.map(d => [dn(d.date), d[k]])), val = (a, b) => { const o = []; for (let n = a; n <= b; n++) if (m.get(n) != null) o.push(+m.get(n)); return o; };
  const now = mean(val(c.t - 6, c.t)), was = mean(val(c.t - 13, c.t - 7)), all = val(c.t - 29, c.t);
  if (!all.length) return '';
  const d = now !== null && was !== null ? now - was : null, flat = d === null || Math.abs(d) < Math.abs(was) * .02;
  const hi = Math.max(...all, goal), lo = kind === 'bar' ? 0 : Math.min(...all) - (hi - Math.min(...all)) * .25 - 1, W = 320, H = 84;
  const X = i => 4 + i * (W - 8) / 29, Y = v => H - 3 - (v - lo) / (hi - lo || 1) * (H - 12);
  let g = '', run = '';
  for (let i = 0; i < 30; i++) { const v = m.get(c.t - 29 + i); if (v == null) { run += ' '; continue; } if (kind === 'bar') g += `<rect x="${X(i) - 3.5}" y="${Y(v)}" width="7" height="${Math.max(1, H - 3 - Y(v))}" rx="3" fill="var(--gym)" opacity="${i > 22 ? 1 : .45}"/>`; else run += `${!run || run.endsWith(' ') ? 'M' : 'L'}${X(i).toFixed(1)} ${Y(v).toFixed(1)}`; }
  if (run.trim()) g += `<path d="${run}" fill="none" stroke="var(--gym)" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round"/>`;
  if (goal) g += `<path d="M0 ${Y(goal)}H${W}" stroke="var(--ink)" stroke-width="1.5" stroke-dasharray="4 5" opacity=".6"/>`;
  return `<section class="glass"><div class="row"><h2>${name}</h2><span class="soft small">Last 30 days</span></div><div><span class="num big2">${now === null ? 'No data' : f(now)}</span> <span class="soft">7-day average${flat ? d === null ? '' : ', steady' : `, ${d > 0 ? 'up' : 'down'} ${k === 'sleepS' ? Math.round(Math.abs(d) / 60) + ' min' : n0(Math.abs(d))}${good * d > 0 ? ', good sign' : ''}`}</span></div>
  <div class="mini" data-k="${k}"><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${name}, last 30 days">${g}</svg><p class="soft small tipline">Touch the chart to see a day</p></div>${note ? `<p class="soft small">${note}</p>` : ''}</section>`;
}
function patterns(c) {
  const D = new Map(S.daily.map(d => [d.date, d])), ci = new Map(S.checkins.map(x => [x.date, x])), next = d => ds(dn(d) + 1), out = [], MIN = 8;
  const split = (rows, f) => [rows.filter(f), rows.filter(r => !f(r))];
  const sl = S.daily.filter(d => d.sleepS && dn(d.date) < c.t + 1);
  // a night's sleep is filed under the morning after
  let [a, b] = split(sl, d => c.gymDays.has(ds(dn(d.date) - 1)));
  if (a.length >= MIN && b.length >= MIN) { const x = (mean(a.map(d => d.sleepS)) - mean(b.map(d => d.sleepS))) / 60; out.push(Math.abs(x) < 8 ? 'You sleep about the same after gym days and days off.' : `You sleep about ${Math.round(Math.abs(x))} minutes ${x > 0 ? 'more' : 'less'} the night after a gym day.`); }
  [a, b] = split(sl.filter(d => ci.has(d.date)), d => d.sleepS >= 25200);
  if (a.length >= MIN && b.length >= MIN) { const p = l => Math.round(l.filter(d => ci.get(d.date).food !== 'off').length / l.length * 100); out.push(Math.abs(p(a) - p(b)) < 8 ? 'Food goes about the same whether or not you sleep 7 hours.' : `Food went to plan on ${p(a)}% of days after 7 or more hours of sleep, and ${p(b)}% after less.`); }
  const wk = S.daily.filter(d => d.steps); [a, b] = split(wk, d => (dn(d.date) + 3) % 7 < 5);
  if (a.length >= MIN && b.length >= MIN) { const x = mean(a.map(d => d.steps)), y = mean(b.map(d => d.steps)); if (Math.abs(x - y) > 700) out.push(`You walk about ${n0(Math.abs(x - y))} more steps on ${x > y ? 'weekdays' : 'weekends'}.`); }
  return out;
}
/* rewards */
const STARTERS = [['00000000-0000-4000-8000-000000000001', 'A new audiobook or game', 250], ['00000000-0000-4000-8000-000000000002', 'New gym shoes', 500], ['00000000-0000-4000-8000-000000000003', 'A massage', 1500]].map(([id, title, cost]) => ({ id, title, cost }));
const rewards = () => [...(S.rewards || STARTERS)].sort((a, b) => a.cost - b.cost);
const aim = c => rewards().find(x => x.cost > c.balance) || rewards().at(-1);
function due(c) {
  const have = new Set(S.points.map(x => x.date + x.kind)), out = [], add = (date, kind) => { const n = dn(date); if (n <= c.t && n >= (kind === 'week' ? monday(c.a) : c.a) && !have.has(date + kind)) { have.add(date + kind); out.push({ date, kind }); } };
  c.gymDays.forEach(d => add(d, 'gym'));
  S.checkins.forEach(x => { add(x.date, 'food'); if (x.protein) add(x.date, 'protein'); });
  const by = new Map(); S.foods.forEach(f => by.set(f.date, (by.get(f.date) || 0) + f.protein * f.qty));
  by.forEach((v, d) => { add(d, 'food'); if (S.targets && v >= S.targets.protein) add(d, 'protein'); });
  for (let w = monday(c.a); w <= c.wk; w += 7) if (c.inWeek(w) >= c.p.gymMin) add(ds(w), 'week');
  return out;
}
function aimBar(c) {
  const g = aim(c); if (!g) return '<p class="soft">Add a reward to work toward.</p>';
  const ready = c.balance >= g.cost;
  return `<div class="macro"><div class="row"><span>${esc(g.title)}</span><span class="soft nw">${ready ? 'Ready to claim' : `${n0(g.cost - c.balance)} to go`}</span></div><div class="bar tall"><i style="width:${clamp(c.balance / g.cost, 0, 1) * 100}%;background:var(--weight)"></i></div></div>`;
}
const streakText = c => `${c.streak ? `${plural(c.streak, 'week')} in a row. ` : ''}${c.lastCovered ? 'A free pass covered last week. ' : ''}${c.passes ? `${plural(c.passes, 'free pass').replace('passs', 'passes')} banked for a week you have to miss.` : `${plural(c.toPass, 'more week')} at your goal banks a free pass.`}`;
let pick = null, view2 = 'plan', foodDay = null, hpane = store.get('hpane') || 'weight', muscleSel = null;
const screens = {
  today() {
    const c = calc(), dayNo = c.t - c.a + 1, left = c.b - c.t, ci = S.checkins.find(x => x.date === S.today), d = S.daily[0];
    const gd = c.gymCount - Math.floor(c.gymGoal * c.frac), pd = c.planCount - Math.floor(c.planGoal * c.frac), wd = c.planned(c.t) - c.current;
    const more = c.p.gymMin - c.week, daysLeft = 7 - (c.t - c.wk);
    return head(fmt(S.today, { weekday: 'long' }), `${fmt(S.today, { month: 'long', day: 'numeric' })}, ${dayNo < 1 ? 'before the start line' : left < 0 ? 'the lap is done' : plural(left, 'day') + ' left in your lap'}`) + `
    <section class="glass hero">${lapSVG(c)}
      <div class="lanes">
        <div><i class="dot" style="background:var(--gym)"></i><span>Gym, ${c.gymCount} of ${c.gymGoal} days</span><span class="soft">${pace(gd, 'day')}</span></div>
        <div><i class="dot" style="background:var(--weight)"></i><span>Weight, ${one(Math.max(0, c.lost))} of ${one(c.total)} lb</span><span class="soft">${Math.abs(wd) < .3 ? 'On pace' : `${one(Math.abs(wd))} lb ${wd > 0 ? 'ahead' : 'behind'}`}</span></div>
        <div><i class="dot" style="background:var(--plan)"></i><span>Food, ${c.planCount} of ${c.planGoal} days</span><span class="soft">${pace(pd, 'day')}</span></div>
      </div><p class="soft small" style="padding:0 6px">The line across the lanes is today. Past it means you're ahead.</p></section>
    <section class="glass"><div class="row"><h2>${more <= 0 ? 'Gym week done' : `${plural(more, 'gym day')} to go`}</h2><span class="soft nw">${c.week} of ${c.p.gymMin}</span></div>
      <div class="week">${'MTWTFSS'.split('').map((l, i) => { const n = c.wk + i, hit = c.gymDays.has(ds(n)); return `<div class="day ${hit ? 'hit' : ''} ${n === c.t ? 'now' : ''}"><i>${hit ? icon('check') : ''}</i><span aria-label="${fmt(ds(n), { weekday: 'long' })}${hit ? ', gym' : ''}">${l}</span></div>`; }).join('')}</div>
      ${more > daysLeft && c.wk >= c.a ? `<p class="soft">Not enough days left to reach ${c.p.gymMin}. Getting one in still counts toward the year.</p>` : ''}
      </section>
    ${(n => { const p = plan()[n], done = c.gymDays.has(S.today), ago = lastGym(c), draft = store.get('draft'); return `<section class="glass night todayplan"><div><p class="soft">${done ? 'Done for today. Next time' : 'Up next'}</p><h2>${esc(p.name)}</h2><p class="soft">${!done && ago >= 4 ? `It's been ${ago} days. The short version is a fine way back.` : `${mains(p)}<br>${plural(p.ex.length, 'lift')}, about ${mins(p)}`}</p>${draft ? '<button class="go" data-do="workout">Continue workout</button>' : `<button class="${done ? '' : 'go'}" data-do="startday" data-v="${n}">Start</button>${done || p.ex.length < 4 ? '' : `<button data-do="startday" data-short="1" data-v="${n}">Short, ${mins(short(p))}</button>`}`}</div>${dayFig(p)}</section>`; })(nextUp())}
    <section class="glass"><div class="row"><h2><span class="num">${n0(c.balance)}</span> points</h2><button data-do="rewards">Rewards</button></div>${aimBar(c)}<p class="soft">${streakText(c)}</p>${S.reminders.on || store.get('noremind') ? '' : '<div class="two"><button data-do="remind">Turn on reminders</button><button class="text" data-do="noremind">No thanks</button></div>'}</section>
    <section class="glass"><div class="row"><h2>Food today</h2><button data-do="addfood" data-v="">Add food</button></div>
      ${S.targets ? macro('Calories', sum(eaten(S.today), 'kcal'), S.targets.kcal, '', 'gym') + macro('Protein', sum(eaten(S.today), 'protein'), S.targets.protein, 'g', 'plan') : ''}
      <p>How did it go?</p>${foodSeg(S.today)}
      <button class="check" data-do="protein" aria-pressed="${!!ci?.protein}"><span>${icon('check')}</span>Hit my protein</button></section>
    <section class="glass"><div class="row"><h2>From your watch</h2>${S.garmin.configured ? '<button class="text" data-do="sync">Sync now</button>' : ''}</div>
      ${d ? `<div class="stats"><div><div class="num">${d.sleepS ? `${Math.floor(d.sleepS / 3600)}h ${Math.round(d.sleepS % 3600 / 60)}m` : 'None'}</div><span class="soft">Sleep</span></div><div><div class="num">${d.restingHr ?? 'None'}</div><span class="soft">Resting HR</span></div><div><div class="num">${d.steps?.toLocaleString('en-US') ?? 'None'}</div><span class="soft">Steps</span></div></div><p class="soft small">${d.date === S.today ? 'Today' : fmt(d.date)}</p><button data-do="lifestyle">See your trends</button>`
        : `<p class="soft">${S.garmin.configured ? 'Nothing synced yet. Tap Sync now.' : 'Connect your Forerunner in Settings to see sleep, heart rate and steps.'}</p>`}</section>`;
  },
  health() {
    const c = calc(), seg = `<div class="glass wide" style="padding:6px;border-radius:21px"><div class="seg" style="background:none;padding:0">${[['weight', 'Weight'], ['life', 'Lifestyle']].map(([k, l]) => `<button data-do="hpane" data-v="${k}" aria-pressed="${hpane === k}">${l}</button>`).join('')}</div></div>`;
    if (hpane === 'weight') return screens.weight().replace('</header>', '</header>' + seg);
    const cards = METRICS.map(m => metricCard(c, m)).join(''), ps = patterns(c);
    return head('Health') + seg + (cards ? `<section class="glass night wide"><h2>Patterns in your days</h2>${ps.length ? `<div class="list">${ps.map(p => `<p>${p}</p>`).join('')}</div><p class="soft small">These compare averages from your own data. They show what goes together, not what causes what.</p>` : '<p class="soft">Once you have a few weeks of sleep, gym and food logged, this shows how they line up for you.</p>'}</section>${cards}`
      : `<section class="glass"><h2>Your watch fills this in</h2><p class="soft">${S.garmin.configured ? 'Your Garmin key is added. Sync to bring in up to 90 days of sleep, heart rate, steps, stress and Body Battery.' : 'Add your Garmin key and this shows sleep, resting heart rate, steps, stress and Body Battery over time.'}</p><button class="go" data-do="${S.garmin.configured ? 'sync' : 'settings'}">${S.garmin.configured ? 'Sync now' : 'Connect Garmin'}</button></section>`);
  },
  food() {
    const d = foodDay || S.today, l = eaten(d), T = S.targets, k = sum(l, 'kcal'), pr = sum(l, 'protein'), t = dn(S.today), prev = ds(dn(d) - 1);
    const wk = Array.from({ length: 7 }, (_, i) => ds(t - 6 + i)).map(x => ({ x, l: eaten(x) })), on = wk.filter(w => w.l.length), max = Math.max(T?.protein || 0, ...wk.map(w => sum(w.l, 'protein')), 1);
    const diff = T ? T.kcal - k : 0;
    return head('Food') + `
    <section class="glass"><div class="row"><button class="icon" data-do="foodday" data-v="${prev}" aria-label="Day before">${icon('left')}</button><h2>${d === S.today ? 'Today' : fmt(d, { weekday: 'short', month: 'short', day: 'numeric' })}</h2><button class="icon" data-do="foodday" data-v="${ds(dn(d) + 1)}" aria-label="Day after" ${d === S.today ? 'disabled' : ''}>${icon('right')}</button></div>
      <div><span class="big num">${n0(T ? Math.abs(diff) : k)}</span> <span class="soft">${T ? `calories ${diff >= 0 ? 'left' : 'over'}` : 'calories'}</span></div>
      ${macro('Calories', k, T?.kcal, '', 'gym')}${macro('Protein', pr, T?.protein, 'g', 'plan')}
      <div class="two">${macro('Carbs', sum(l, 'carbs'), 0, 'g')}${macro('Fat', sum(l, 'fat'), 0, 'g')}</div>
      <button data-do="targets">${T ? 'Edit targets' : 'Set calorie and protein targets'}</button></section>
    ${MEALS.map(m => { const f = l.filter(x => x.meal === m), y = eaten(prev).filter(x => x.meal === m); return `<section class="glass meal"><div class="row"><h2>${m}</h2><div class="row"><span class="soft num">${f.length ? n0(sum(f, 'kcal')) : ''}</span><button data-do="addfood" data-v="${m}" aria-label="Add to ${m}">Add</button></div></div>${f.length ? `<div class="list">${f.map(x => `<button class="item" data-do="editfood" data-v="${x.id}"><span>${esc(x.name)}<br><span class="soft small">${+x.qty === 1 ? '' : `${+x.qty} x `}${esc(x.serving)}, ${n0(x.protein * x.qty)} g protein</span></span><span class="num">${n0(x.kcal * x.qty)}</span></button>`).join('')}</div>` : y.length ? `<button data-do="repeat" data-v="${m}">Same as the day before (${n0(sum(y, 'kcal'))})</button>` : ''}</section>`; }).join('')}
    <section class="glass"><h2>How did it go?</h2>${foodSeg(d)}</section>
    <section class="glass"><h2>Protein this week</h2><div class="cols">${wk.map(w => { const v = sum(w.l, 'protein'); return `<div><span class="soft small num">${v ? n0(v) : ''}</span><i class="${T && v >= T.protein ? 'hit' : ''}" style="height:${v / max * 90}px"></i><span class="small">${fmt(w.x, { weekday: 'narrow' })}</span></div>`; }).join('')}</div>
      <p class="soft">${on.length ? `Averaging ${n0(mean(on.map(w => sum(w.l, 'protein'))))} g protein and ${n0(mean(on.map(w => sum(w.l, 'kcal'))))} calories on the ${plural(on.length, 'day')} you logged.` : 'Log a meal and your week fills in here.'}</p></section>`;
  },
  weight() {
    const c = calc(), bf = S.weights.filter(w => w.bodyFat).at(-1), prev = c.last && c.avgAt(c.last.n - 7), ch = prev ? c.current - prev : null;
    return head('Health') + `
    <section class="glass wide"><div class="row"><div><div class="big">${one(c.current)}<small> lb</small></div><p class="soft">${c.last ? '7-day average' : 'Starting weight'}${ch === null ? '' : `, ${Math.abs(ch) < .05 ? 'no change' : `${ch < 0 ? 'down' : 'up'} ${one(Math.abs(ch))} lb`} on last week`}</p></div><button class="go" data-do="weigh">Add</button></div>
      <div class="seg">${[[30, 'Month'], [90, '3 months'], [999, 'Year']].map(([v, l]) => `<button data-do="range" data-v="${v}" aria-pressed="${range == v}">${l}</button>`).join('')}</div>
      <div class="chart" id="chart"></div>
      <div class="key"><span><svg width="18" height="8"><path d="M0 4h18" stroke="var(--weight)" stroke-width="3"/></svg>7-day average</span><span><svg width="10" height="10"><circle cx="5" cy="5" r="3.5" fill="var(--weight)" opacity=".4"/></svg>Weigh-in</span><span><svg width="18" height="8"><path d="M0 4h18" stroke="var(--soft)" stroke-width="2" stroke-dasharray="4 4"/></svg>Pace to goal</span></div></section>
    <section class="glass"><h2>Recent weigh-ins</h2>${bf ? `<p class="soft">Body fat ${one(+bf.bodyFat)}% on ${fmt(bf.date)}</p>` : ''}
      <div class="list">${S.weights.slice(-8).reverse().map(w => `<button class="item" data-do="weigh" data-v="${w.date}"><span>${fmt(w.date, { weekday: 'short', month: 'short', day: 'numeric' })}</span><span class="num">${one(+w.lb)} lb</span></button>`).join('') || '<p class="soft">Step on the scale or tap Add to log your first one.</p>'}</div></section>`;
  },
  gym() {
    const c = calc(), ex = exercises(), ws = [...S.sessions].reverse(), P = plan(), nx = nextUp(), sel = pick ?? nx, d = P[sel], doneNames = new Set(S.sessions.filter(s => monday(dn(s.date)) === c.wk).map(s => s.name)), t = weekSets(c), lv = view2 === 'plan' ? planLevels(d) : weekLevels(t);
    const order = Object.keys(t).sort((a, b) => t[b] - t[a]), lifts = S.sessions.filter(s => monday(dn(s.date)) === c.wk).length;
    const acts = S.activities.slice(-6).reverse();
    return head('Train', `${c.week} of ${c.p.gymMin} gym days this week`) + `
    <section class="glass night wide flush"><div class="pad"><h2>Your split</h2><p class="soft">Do them in order, on any days. Miss one and it waits for you.</p></div><div class="split" id="split">${P.map((x, i) => `<button class="dcard" data-do="pickday" data-v="${i}" aria-pressed="${i === sel}"><span class="row"><span>${x.rest ? 'Rest day' : i === nx ? '<em>Up next</em>' : doneNames.has(x.name) ? 'Done this week' : `Workout ${P.slice(0, i + 1).filter(y => !y.rest).length}`}</span>${!x.rest && doneNames.has(x.name) ? icon('check') : ''}</span><b>${esc(x.name)}</b><span class="soft small ln">${x.rest ? 'Recover' : mains(x)}</span><span class="soft small">${x.rest ? 'Walk or stretch' : mins(x)}</span>${dayFig(x)}</button>`).join('')}</div></section>
    <section class="glass night wide"><div class="row wrapr"><h2>${view2 === 'plan' ? esc(d.name) : 'This week so far'}</h2><div class="seg tight">${[['plan', 'Planned'], ['week', 'This week']].map(([k, l]) => `<button data-do="bodyview" data-v="${k}" aria-pressed="${view2 === k}">${l}</button>`).join('')}</div></div>
      <div class="bodies">${fig('front', lv, FULL, 1)}${fig('back', lv, FULL, 1)}</div>
      <p class="mus" id="mus" role="status">${musText(muscleSel, t, d)}</p>
      ${view2 === 'plan' ? `${d.rest ? '<p class="soft">A rest day. Walk, stretch and sleep.</p>' : `<div class="list">${d.ex.map(e => { const L = lastFor(e[0]); return `<div><span>${esc(e[0])}<br><span class="soft small">${L ? `Last time ${Math.max(...L.sets.map(s => s.lb))} lb x ${L.sets.reduce((a, s) => s.lb > a.lb ? s : a).reps}` : 'Not logged yet'}</span></span><span class="soft nw">${e[1]} x ${esc(e[2])}</span></div>`; }).join('')}</div>`}
      <div class="two">${d.rest ? '' : `<button class="go" data-do="startday" data-v="${sel}">${store.get('draft') ? 'Continue workout' : 'Start'}</button>`}<button data-do="editday" data-v="${sel}">Edit workout</button></div>${!d.rest && !store.get('draft') && d.ex.length > 3 ? `<button data-do="startday" data-short="1" data-v="${sel}">Short version: first 3 lifts, ${mins(short(d))}</button>` : ''}${S.plan ? '<button class="text" data-do="resetplan">Switch to the upper, lower, upper, lower, upper split</button>' : ''}`
      : order.length ? `<div class="mbars">${order.map(k => `<div><span>${M[k]}</span><div class="bar"><i style="width:${clamp(t[k] / 20, .03, 1) * 100}%"></i></div><span class="num soft">${+t[k].toFixed(1)}</span></div>`).join('')}</div><p class="soft small">Sets from ${plural(lifts, 'logged workout')}. Helping muscles count as half a set. Around 10 or more hard sets a week per muscle is a common target for growth.</p>` : '<p class="soft">Log a workout and the muscles you trained light up here.</p>'}</section>
    <section class="glass"><h2>Strength</h2>${ex.length ? `<p class="soft">Estimated one-rep max, from your best set each day</p><div class="list">${ex.slice(0, 8).map(e => { const diff = e.pts.at(-1) - e.pts[0]; return `<div><span style="flex:1">${esc(e.name)}<br><span class="soft small">${diff > 0 ? `Up ${Math.round(diff)} lb` : e.pts.length < 2 ? 'First time logged' : diff < 0 ? `Down ${Math.round(-diff)} lb` : 'Holding steady'}</span></span>${spark(e.pts)}<b class="num" style="width:66px;text-align:right">${Math.round(e.pts.at(-1))} lb</b></div>`; }).join('')}</div>` : '<p class="soft">Log a workout and each lift shows its progress here.</p>'}</section>
    <section class="glass"><h2>Workouts</h2><div class="list">${ws.slice(0, 8).map(s => `<button class="item" data-do="session" data-v="${s.id}"><span>${esc(s.name)}<br><span class="soft small">${plural(s.sets.length, 'set')}, ${Math.round(s.sets.reduce((a, x) => a + x.lb * x.reps, 0)).toLocaleString('en-US')} lb lifted</span></span><span class="soft">${fmt(s.date)}</span></button>`).join('') || '<p class="soft">Nothing logged yet.</p>'}</div></section>
    ${acts.length ? `<section class="glass"><h2>From your watch</h2><div class="list">${acts.map(a => `<div><span>${esc(a.name || a.type.replace(/_/g, ' '))}<br><span class="soft small">${Math.round((a.durationS || 0) / 60)} min${a.distanceM > 400 ? `, ${one(a.distanceM / 1609.344)} mi` : ''}${a.avgHr ? `, ${a.avgHr} bpm` : ''}</span></span><span class="soft">${fmt(a.date)}</span></div>`).join('')}</div></section>` : ''}`;
  },
  goals() {
    const c = calc(), out = []; let n = c.a;
    while (n <= c.b && out.length < 24) {
      const d = new Date(n * 864e5), end = Math.min(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0) / 864e5, c.b);
      const target = c.planned(end), actual = end <= c.t ? c.avgAt(end) : n <= c.t && c.last ? c.current : null;
      out.push(`<div class="${actual !== null && actual <= target + .05 ? 'hit' : ''} ${n <= c.t && end >= c.t ? 'now' : ''}">${fmt(ds(n), { month: 'short' })}<b class="num">${Math.round(target)}</b></div>`); n = end + 1;
    }
    const rate = c.total / ((c.b - c.a) / 7);
    const rw = rewards();
    return head('Goals') + `
    <section class="glass" id="rewards"><div class="row"><div><span class="big num">${n0(c.balance)}</span> <span class="soft">points to spend</span></div><button data-do="reward">Add</button></div>
      <div class="list">${rw.map(g => `<div><button class="item rw" data-do="reward" data-v="${g.id}"><span>${esc(g.title)}<br><span class="soft small">${n0(g.cost)} points</span></span></button>${c.balance >= g.cost ? `<button class="go" data-do="claim" data-v="${g.id}">Claim</button>` : `<span class="soft nw">${n0(g.cost - c.balance)} to go</span>`}</div>`).join('') || '<p class="soft">Add something you would work for.</p>'}</div>
      <div class="earn">${[['Gym day', 20], ['Weekly gym goal', 30], ['Food logged', 5], ['Protein goal', 5]].map(([l, v]) => `<div><b class="num">${v}</b><span>${l}</span></div>`).join('')}</div>
      <p class="soft small">Short workouts earn the same as full ones, and logging an off-plan day still counts. Points you've earned never drop.</p></section>
    <section class="glass"><h2>${c.streak ? `${plural(c.streak, 'week')} in a row` : 'Start your streak'}</h2><div class="passes">${[0, 1].map(i => `<span class="${i < c.passes ? 'on' : ''}">${i < c.passes ? 'Free pass' : 'Empty'}</span>`).join('')}</div><p class="soft">${streakText(c).replace(/^\d+ weeks? in a row\. /, '')} You can hold two.</p></section>
    ${S.redemptions.length ? `<section class="glass"><h2>Rewards you've claimed</h2><div class="list">${[...S.redemptions].reverse().slice(0, 8).map(x => `<div><span>${esc(x.title)}<br><span class="soft small">${fmt(x.date)}, ${n0(x.cost)} points</span></span><button class="text small" data-do="unclaim" data-v="${x.id}">Undo</button></div>`).join('')}</div></section>` : ''}
    <section class="glass"><div class="row"><h2>${one(c.p.startLb)} to ${one(c.p.goalLb)} lb</h2><button class="text" data-do="profile">Edit</button></div>
      <p class="soft">About ${one(rate)} lb a week until ${fmt(c.p.endDate, { month: 'long', day: 'numeric' })}. Filled months are ones you reached.</p><div class="months">${out.join('')}</div></section>
    <section class="glass"><div class="row"><h2>Your other goals</h2><button data-do="goal">Add</button></div>
      <div class="list">${S.goals.map(g => { const f = clamp(g.current / g.target, 0, 1); return `<button class="item" data-do="goal" data-v="${g.id}"><span style="flex:1;display:grid;gap:8px"><span class="row"><span>${esc(g.title)}</span><span class="soft">${+g.current} of ${+g.target} ${esc(g.unit)}</span></span><span class="bar"><i style="width:${f * 100}%;background:var(--${f >= 1 ? 'plan' : 'gym'})"></i></span></span></button>`; }).join('') || '<p class="soft">A bench press number, a race, books read. Add anything you can count.</p>'}</div></section>`;
  },
};
function musText(k, t, d) {
  if (!k) return 'Tap a muscle to see its work.';
  const l = d.ex.filter(e => works(e[0]).flat().includes(k)).map(e => esc(e[0]));
  return `<b>${M[k]}</b>: ${plural(+((t[k] || 0).toFixed(1)), 'set')} this week. ${l.length ? `${esc(d.name)} hits it with ${l.join(', ')}.` : `Not in ${esc(d.name)}.`}`;
}
function exercises() {
  const m = new Map();
  for (const s of S.sessions) {
    const best = new Map();
    for (const x of s.sets) if (x.lb > 0) best.set(x.ex, Math.max(best.get(x.ex) || 0, x.lb * (1 + (x.reps > 1 ? x.reps : 0) / 30)));
    for (const [k, v] of best) (m.get(k) || m.set(k, []).get(k)).push(v);
  }
  return [...m].map(([name, pts]) => ({ name, pts })).sort((a, b) => b.pts.length - a.pts.length);
}
function spark(p) {
  if (p.length < 2) return '<span></span>';
  const a = Math.min(...p), b = Math.max(...p), X = i => 4 + i / (p.length - 1) * 72, Y = v => 26 - (v - a) / (b - a || 1) * 20;
  return `<svg width="80" height="32" aria-hidden="true"><path d="${p.map((v, i) => (i ? 'L' : 'M') + X(i).toFixed(1) + ' ' + Y(v).toFixed(1)).join('')}" fill="none" stroke="var(--gym)" stroke-width="2.2" stroke-linejoin="round"/><circle cx="${X(p.length - 1)}" cy="${Y(p.at(-1))}" r="4" fill="var(--gym)"/></svg>`;
}

function drawChart() {
  const el = $('#chart'); if (!el) return;
  const c = calc(), w = el.clientWidth, h = 230, l = 34, r = 8, tp = 12, bt = 26;
  const x0 = range == 999 ? c.a : Math.max(c.t - range, Math.min(c.a, c.W[0]?.n ?? c.a)), x1 = range == 999 ? c.b : Math.max(c.t, x0 + 7);
  const pts = c.W.filter(p => p.n >= x0 && p.n <= x1).map(p => ({ ...p, avg: c.avgAt(p.n) }));
  const pl = [Math.max(x0, c.a), Math.min(x1, c.b)].map(n => [n, c.planned(n)]);
  const vals = [...pts.map(p => p.lb), ...pl.map(p => p[1])];
  let lo = Math.floor(Math.min(...vals) - 1), hi = Math.ceil(Math.max(...vals) + 1);
  const step = [1, 2, 5, 10, 20, 50].find(s => (hi - lo) / s <= 5) || 100; lo = Math.floor(lo / step) * step; hi = Math.ceil(hi / step) * step;
  const X = n => l + (n - x0) / (x1 - x0) * (w - l - r), Y = v => tp + (hi - v) / (hi - lo) * (h - tp - bt);
  let g = ''; for (let v = lo; v <= hi; v += step) g += `<path d="M${l} ${Y(v)}H${w - r}" stroke="var(--rule)"/><text x="${l - 7}" y="${Y(v) + 4}" text-anchor="end">${v}</text>`;
  const ticks = 3; for (let i = 0; i <= ticks; i++) { const n = Math.round(x0 + (x1 - x0) * i / ticks); g += `<text x="${X(n)}" y="${h - 5}" text-anchor="${i === 0 ? 'start' : i === ticks ? 'end' : 'middle'}">${fmt(ds(n))}</text>`; }
  el.innerHTML = `<svg viewBox="0 0 ${w} ${h}" role="img" aria-label="Weight over time. Recent values are listed below.">${g}
    <path d="M${pl.map(p => X(p[0]) + ' ' + Y(p[1])).join('L')}" fill="none" stroke="var(--soft)" stroke-width="2" stroke-dasharray="4 5"/>
    ${pts.map(p => `<circle cx="${X(p.n)}" cy="${Y(p.lb)}" r="${pts.length > 100 ? 2 : 3.2}" fill="var(--weight)" opacity=".35"/>`).join('')}
    ${pts.length ? `<path d="M${pts.map(p => X(p.n).toFixed(1) + ' ' + Y(p.avg).toFixed(1)).join('L')}" fill="none" stroke="var(--weight)" stroke-width="3" stroke-linejoin="round" stroke-linecap="round"/>` : ''}
    <g id="cross" opacity="0"><path stroke="var(--ink)" stroke-width="1.5"/><circle r="5.5" fill="var(--weight)" stroke="var(--act-ink)" stroke-width="2"/></g></svg><div class="tip"></div>`;
  const tip = el.querySelector('.tip'), cross = el.querySelector('#cross');
  const move = e => {
    if (!pts.length) return; const mx = e.clientX - el.getBoundingClientRect().left;
    const p = pts.reduce((a, b) => Math.abs(X(b.n) - mx) < Math.abs(X(a.n) - mx) ? b : a), x = X(p.n);
    cross.setAttribute('opacity', 1); cross.children[0].setAttribute('d', `M${x} ${tp}V${h - bt}`); cross.children[1].setAttribute('cx', x); cross.children[1].setAttribute('cy', Y(p.avg));
    tip.textContent = `${fmt(p.date)}: ${one(p.lb)} lb, average ${one(p.avg)}`; tip.style.opacity = 1; tip.style.left = clamp(x - tip.offsetWidth / 2, 0, w - tip.offsetWidth) + 'px';
  };
  el.onpointermove = el.onpointerdown = move; el.onpointerleave = () => { tip.style.opacity = 0; cross.setAttribute('opacity', 0); };
}

function render() {
  if (!S.profile) { nav.hidden = true; view.innerHTML = `<header><div><h1>Set up your lap</h1><p>Two numbers and a weekly target. You can change them later.</p></div></header><section class="glass">${profileForm()}</section>`; return; }
  nav.hidden = false;
  nav.innerHTML = [['today', 'Today'], ['gym', 'Train'], ['food', 'Food'], ['health', 'Health'], ['goals', 'Goals']].map(([k, l]) => `<button data-do="tab" data-v="${k}" ${tab === k ? 'aria-current="page"' : ''}>${icon(k === 'health' ? 'body' : k)}${l}</button>`).join('');
  const sx = $('#split')?.scrollLeft; figId = 0;
  view.innerHTML = screens[tab](); drawChart(); drawMini();
  const sp = $('#split'); if (sp) sp.scrollLeft = sx ?? Math.max(0, sp.querySelector('[aria-pressed=true]').offsetLeft - 18);
}
function drawMini() {
  const t = dn(S.today);
  for (const el of document.querySelectorAll('.mini')) {
    const k = el.dataset.k, f = METRICS.find(m => m[0] === k)[2], m = new Map(S.daily.map(d => [dn(d.date), d[k]])), tip = el.querySelector('.tipline'), svg = el.querySelector('svg');
    svg.onpointermove = svg.onpointerdown = e => { const r = svg.getBoundingClientRect(), n = t - 29 + clamp(Math.round((e.clientX - r.left) / r.width * 29), 0, 29), v = m.get(n); tip.textContent = `${fmt(ds(n), { weekday: 'short', month: 'short', day: 'numeric' })}: ${v == null ? 'no data' : f(+v)}`; };
  }
}
let tt; const toast = m => { toastEl.textContent = m; try { toastEl.hidePopover(); } catch {} try { toastEl.showPopover(); } catch {} toastEl.classList.add('on'); clearTimeout(tt); tt = setTimeout(() => toastEl.classList.remove('on'), 3200); };
let gained = 0;
const load = async () => {
  S = await API('GET', '/state'); gained = 0;
  if (S.profile) { const items = due(calc()); if (items.length) { gained = (await API('POST', '/awards', { items })).added; S = await API('GET', '/state'); } }
  render();
};
async function save(method, path, body, msg) { await API(method, path, body); await load(); if (msg) toast(msg + (gained ? `, ${gained} points earned` : '')); }

/* ---- sheets ---- */
const open = html => { sheet.innerHTML = html; if (!sheet.open) sheet.showModal(); sheet.scrollTop = 0; };
const close = () => { if (sheet.open) sheet.close(); };
const top = t => `<div class="row"><h2>${t}</h2><button type="button" class="icon" data-do="close" aria-label="Close">${icon('x')}</button></div>`;
const field = (l, n, v, x = '') => `<label>${l}<input name="${n}" value="${esc(v)}" ${x}></label>`;
const dec = 'type="text" inputmode="decimal" autocomplete="off" required';
function profileForm() {
  const p = S.profile || { startLb: S.weights[0]?.lb ?? '', goalLb: '', gymMin: 4, planDays: 5, startDate: '2027-01-01', endDate: '2027-12-31' };
  const opts = v => [1, 2, 3, 4, 5, 6, 7].map(n => `<option ${n === +v ? 'selected' : ''}>${n}</option>`).join('');
  return `<form data-form="profile"><div class="two">${field('Starting weight (lb)', 'startLb', p.startLb, dec)}${field('Goal weight (lb)', 'goalLb', p.goalLb, dec)}</div>
  <div class="two"><label>Gym days a week<select name="gymMin">${opts(p.gymMin)}</select></label><label>Food days a week<select name="planDays">${opts(p.planDays)}</select></label></div>
  <p class="soft">Set gym days to the number you can hit in a busy week. Extra days put you ahead. Food days are days you eat on plan or mostly on plan.</p>
  <div class="two">${field('Start', 'startDate', p.startDate, 'type="date" required')}${field('Finish', 'endDate', p.endDate, 'type="date" required')}</div>
  <p class="soft" id="rate"></p><p class="err" role="alert"></p><button class="go">Save goals</button></form>`;
}
function rateNote(f) {
  const v = Object.fromEntries(new FormData(f)), wk = (dn(v.endDate) - dn(v.startDate)) / 7, r = (parseFloat(v.startLb) - parseFloat(v.goalLb)) / wk, el = f.querySelector('#rate');
  el.textContent = !(r > 0) || !isFinite(r) ? '' : `That's about ${one(r)} lb a week.` + (r > 2 ? ' The CDC suggests 1 to 2 lb a week for loss that lasts, so consider a later date or a closer goal, and check with a doctor for anything faster.' : '');
}
function settings() {
  const g = S.garmin, url = location.origin + '/api/ingest/weight';
  open(`<div>${top('Settings')}
  <h3>Garmin Forerunner</h3>${g.configured ? `<p class="soft">${g.last ? `Last synced ${new Date(g.last.at).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}.${g.last.failed?.length ? ` Couldn't read ${esc(g.last.failed.join(', '))}.` : ''}` : 'Connected, not synced yet.'} It also syncs when you open the app.</p><button data-do="sync">Sync now</button>`
    : `<ol><li>On a computer, sign in to Garmin Connect on the web. Open Settings, then Personal API Key at the bottom, and create a key. One year lasts longest.</li><li>In Render, open this service, then Environment. Set <code>GARMIN_API_KEY</code> to the key and save.</li></ol>`}
  <h3>Starfit scale</h3><p class="soft">Your iPhone passes each weigh-in along.</p>
  <ol><li>In Starfit, turn on sharing with Apple Health.</li><li>In Shortcuts, tap Automation, then New. Choose App, pick Starfit, Is Closed, and Run Immediately.</li><li>Add Find Health Samples. Type is Weight, sort by Start Date with latest first, limit 1.</li><li>Add Get Contents of URL with this address:<br><code>${esc(url)}</code><br>Method is POST. Add a header named <code>Authorization</code> with the key below.</li><li>Set Request Body to JSON. Add a text field <code>weight</code> set to the health sample's Value, and a text field <code>unit</code> set to <code>lb</code> (or <code>kg</code> if that's what Health shows).</li></ol>
  <div class="wrap"><button data-do="copy" data-v="${esc(url)}">Copy address</button><button data-do="copy" data-v="Bearer ${esc(S.ingestToken)}">Copy scale key</button></div>
  <h3>Reminders</h3><p class="soft">${S.reminders.on ? `Gym nudge at ${new Date('2027-01-01T' + S.reminders.time).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}.` : 'Off.'}</p><button data-do="remind">${S.reminders.on || S.reminders.food ? 'Change reminders' : 'Turn on reminders'}</button>
  <h3>Goals</h3><div class="wrap"><button data-do="profile">Edit goals</button><button class="bad" data-do="logout">Sign out</button></div></div>`);
}
const LIFTS = Object.keys(CATALOG.lifts);
let D; const keep = () => store.set('draft', D);
const lastFor = ex => { for (const s of [...S.sessions].reverse()) if (s.id !== D?.id) { const a = s.sets.filter(x => x.ex.toLowerCase() === ex.toLowerCase()); if (a.length) return { date: s.date, sets: a }; } return null; };
const group = sets => sets.reduce((m, s) => { const g = m.at(-1)?.ex === s.ex ? m.at(-1) : (m.push({ ex: s.ex, sets: [] }), m.at(-1)); g.sets.push({ lb: s.lb, reps: s.reps }); return m; }, []);
function workout() {
  D = store.get('draft');
  if (!D) {
    const names = [...new Set([...plan().filter(d => !d.rest).map(d => d.name), ...[...S.sessions].reverse().map(s => s.name)])].slice(0, 9);
    return open(`<div>${top('Which workout?')}${names.length ? `<p class="soft">Pick one to load its lifts.</p><div class="wrap">${names.map(n => `<button data-do="begin" data-v="${esc(n)}">${esc(n)}</button>`).join('')}</div>` : ''}
    <form data-form="begin">${field(names.length ? 'Or name a new one' : 'Name it', 'name', '', 'placeholder="Push day" maxlength="40" required autocomplete="off"')}<button class="go">Start</button></form></div>`);
  }
  const saved = S.sessions.some(s => s.id === D.id);
  open(`<form data-form="workout">${top(esc(D.name))}${field('Date', 'date', D.date, 'type="date" required')}
  ${D.ex.map((e, i) => { const L = lastFor(e.ex); return `<div class="ex"><div class="row"><h3>${esc(e.ex)}</h3><button type="button" class="text small" data-do="dropex" data-i="${i}">Remove</button></div>
    ${e.goal ? `<p class="soft">Aim for ${esc(e.goal)} reps</p>` : ''}${L ? `<p class="soft">Last time: ${L.sets.map(s => `${s.lb} x ${s.reps}`).join(', ')}</p>` : ''}
    <div class="set soft small"><span></span><span>Pounds</span><span>Reps</span></div>
    ${e.sets.map((s, j) => `<div class="set"><span class="soft">${j + 1}</span><input aria-label="${esc(e.ex)} set ${j + 1} pounds" inputmode="decimal" autocomplete="off" data-i="${i}" data-j="${j}" data-k="lb" value="${esc(s.lb)}" placeholder="${esc(L?.sets[j]?.lb ?? L?.sets.at(-1).lb ?? '0')}"><input aria-label="${esc(e.ex)} set ${j + 1} reps" inputmode="numeric" autocomplete="off" data-i="${i}" data-j="${j}" data-k="reps" value="${esc(s.reps)}" placeholder="${esc(L?.sets[j]?.reps ?? L?.sets.at(-1).reps ?? '0')}"><button type="button" class="icon" data-do="dropset" data-i="${i}" data-j="${j}" aria-label="Remove set ${j + 1}">${icon('x')}</button></div>`).join('')}
    <button type="button" data-do="addset" data-i="${i}">Add set</button></div>`; }).join('')}
  <div class="row"><label style="flex:1">Add a lift<input id="newex" list="lifts" maxlength="60" autocomplete="off" placeholder="Bench press"></label><button type="button" data-do="addex" style="align-self:end">Add</button></div>
  <datalist id="lifts">${[...new Set([...exercises().map(e => e.name), ...LIFTS])].map(x => `<option value="${esc(x)}">`).join('')}</datalist>
  <p class="soft small">Sets with no reps are left out. Your workout is kept on this phone until you save it.</p><p class="err" role="alert"></p>
  <button class="go">Save workout</button><button type="button" class="text bad" data-do="${saved ? 'delsession' : 'discard'}">${saved ? 'Delete workout' : 'Discard workout'}</button></form>`);
}
function redraw() { keep(); const y = sheet.scrollTop; workout(); sheet.scrollTop = y; }
function addLift() { const v = $('#newex').value.trim(); if (!v) return $('#newex').focus(); D.ex.push({ ex: v, sets: [{ lb: '', reps: '' }] }); redraw(); }

/* ---- actions ---- */
const acts = {
  tab: b => { tab = b.dataset.v; pick = foodDay = muscleSel = null; view2 = 'plan'; render(); scrollTo(0, 0); },
  rewards: () => { tab = 'goals'; render(); scrollTo(0, 0); },
  reward: b => { const g = rewards().find(x => x.id === b.dataset.v); open(`<form data-form="reward" data-id="${g?.id ?? uid()}">${top(g ? 'Edit reward' : 'Add a reward')}${field('Reward', 'title', g?.title ?? '', 'maxlength="60" required placeholder="Concert tickets" autocomplete="off"')}${field('Points', 'cost', g?.cost ?? '', 'type="text" inputmode="numeric" required autocomplete="off"')}<p class="soft">A solid week earns about 150 to 180 points, so 500 is around three weeks.</p><p class="err" role="alert"></p><button class="go">Save reward</button>${g ? `<button type="button" class="text bad" data-do="delreward" data-v="${g.id}">Delete reward</button>` : ''}</form>`); },
  delreward: async b => { await save('PUT', '/rewards', { rewards: rewards().filter(x => x.id !== b.dataset.v) }, 'Reward deleted'); close(); },
  claim: async b => { const g = rewards().find(x => x.id === b.dataset.v); await API('PUT', '/redemptions/' + uid(), { title: g.title, cost: g.cost }); await load(); open(`<div class="party">${top('You earned it')}<div class="big">${esc(g.title)}</div><p>${n0(g.cost)} points spent, all from showing up. Go enjoy it.</p><button class="go" data-do="close">Done</button></div>`); },
  unclaim: b => save('DELETE', '/redemptions/' + b.dataset.v, null, 'Points returned'),
  remind: remindForm,
  noremind: () => { store.set('noremind', 1); render(); toast('You can turn them on later in Settings'); },
  toggle: b => b.setAttribute('aria-pressed', b.getAttribute('aria-pressed') !== 'true'),
  testpush: async () => { await API('POST', '/push/test'); toast('Sent. It should arrive in a few seconds.'); },
  lifestyle: () => { tab = 'health'; hpane = 'life'; render(); scrollTo(0, 0); },
  hpane: b => { hpane = b.dataset.v; store.set('hpane', hpane); render(); },
  pickday: b => { pick = +b.dataset.v; view2 = 'plan'; render(); },
  bodyview: b => { view2 = b.dataset.v; render(); },
  muscle: b => { muscleSel = b.dataset.v; const c = calc(); $('#mus').innerHTML = musText(muscleSel, weekSets(c), plan()[pick ?? nextUp()]); },
  startday: b => store.get('draft') ? workout() : begin(plan()[b.dataset.v].name, !!b.dataset.short),
  resetplan: async b => { if (!b.dataset.sure) { b.dataset.sure = 1; b.textContent = 'This replaces your edits. Tap again to switch'; return; } pick = null; await save('PUT', '/plan', { days: CATALOG.split.map(d => ({ ...d, rest: !!d.rest })) }, 'Split updated'); },
  editday: b => { const i = +b.dataset.v, d = plan()[i]; E = { i, name: d.name, rest: !!d.rest, ex: d.ex.map(e => [...e]) }; editDay(); },
  eadd: () => { const v = $('#newlift').value.trim(); if (!v) return $('#newlift').focus(); E.ex.push([v, 3, '8-12']); editDay(); },
  edrop: b => { E.ex.splice(b.dataset.i, 1); editDay(); },
  eup: b => { const i = +b.dataset.i; [E.ex[i - 1], E.ex[i]] = [E.ex[i], E.ex[i - 1]]; editDay(); },
  erest: () => { E.rest = !E.rest; editDay(); },
  foodday: b => { foodDay = b.dataset.v === S.today ? null : b.dataset.v; render(); },
  targets: () => {
    const burn = S.daily.slice(0, 15).filter(d => d.burned && d.date !== S.today).map(d => d.burned), avg = burn.length >= 5 ? mean(burn) : null, T = S.targets, c = calc();
    const sk = avg ? Math.max(1500, Math.round((avg - 500) / 50) * 50) : '', sp = Math.round(c.p.goalLb * .7 / 5) * 5;
    open(`<form data-form="targets">${top('Daily targets')}<div class="two">${field('Calories', 'kcal', T?.kcal ?? sk, dec)}${field('Protein (g)', 'protein', T?.protein ?? sp, dec)}</div>
    <p class="soft">${avg ? `Your watch shows about ${n0(avg)} calories burned a day. ${sk > 1500 ? `Eating around ${n0(sk)} is 500 under that, or roughly 1 lb a week.` : ''} ` : 'Once your watch has synced a few days, this suggests a calorie target from what you burn. '}About ${sp} g of protein, 0.7 g per pound of goal weight, is a common aim when lifting and losing weight.</p><p class="soft small">These are estimates, and watches can be off. If you have a health condition or take medicine that affects food, check with your doctor.</p><p class="err" role="alert"></p><button class="go">Save targets</button></form>`);
  },
  addfood: b => { F = { meal: b.dataset.v || mealNow(), list: [] }; foodSheet(); },
  pickfood: b => foodForm({ meal: F.meal, qty: 1, ...F.list[b.dataset.v] }),
  customfood: () => foodForm({ meal: F.meal, qty: 1, name: $('#fq')?.value.trim() || '', serving: '1 serving', kcal: '', protein: '', carbs: '', fat: '' }),
  webfood: async b => { const t = $('#fq').value.trim(); if (t.length < 2) return $('#fq').focus(); b.textContent = 'Searching'; try { const r = await API('GET', '/foodsearch?q=' + encodeURIComponent(t)); F.web = r.map(asFood); F.webFor = t; listFoods(); if (!r.length) toast('Nothing found. Try a brand name, or enter it by hand.'); } finally { b.textContent = 'Search packaged foods'; } },
  editfood: b => foodForm(S.foods.find(f => f.id === b.dataset.v)),
  delfood: async b => { await save('DELETE', '/foods/' + b.dataset.v, null, 'Removed'); close(); },
  repeat: async b => { const d = foodDay || S.today, l = eaten(ds(dn(d) - 1)).filter(f => f.meal === b.dataset.v); for (const f of l) await API('PUT', '/foods/' + uid(), { ...f, date: d }); await load(); toast(`${b.dataset.v} added`); },
  close, settings, workout,
  range: b => { range = +b.dataset.v; store.set('range', range); render(); },
  food: b => { const day = b.dataset.d || S.today, c = S.checkins.find(x => x.date === day); return save('PUT', '/checkins/' + day, { food: b.dataset.v, protein: !!c?.protein }); },
  protein: () => { const c = S.checkins.find(x => x.date === S.today); if (!c) return toast('Pick how food went first'); return save('PUT', '/checkins/' + S.today, { food: c.food, protein: !c.protein }); },
  sync: async () => { toast('Syncing with Garmin'); const r = await API('POST', '/garmin/sync'); await load(); if (sheet.open) settings(); toast(r.failed?.length ? `Synced, but couldn't read ${r.failed.join(', ')}` : 'Synced'); },
  copy: async b => { try { await navigator.clipboard.writeText(b.dataset.v); toast('Copied'); } catch { toast("Couldn't copy. Select it by hand."); } },
  logout: async () => { await API('POST', '/logout'); close(); signIn(); },
  profile: () => { open(`<div>${top('Edit goals')}${profileForm()}</div>`); rateNote(sheet.querySelector('form')); },
  weigh: b => { const w = S.weights.find(x => x.date === b.dataset.v); open(`<form data-form="weigh">${top(w ? 'Edit weigh-in' : 'Add weigh-in')}<div class="two">${field('Weight (lb)', 'lb', w ? one(+w.lb) : '', dec)}${field('Body fat % (optional)', 'bodyFat', w?.bodyFat ?? '', 'inputmode="decimal" autocomplete="off"')}</div>${field('Date', 'date', w?.date ?? S.today, `type="date" required max="${S.today}"`)}<p class="err" role="alert"></p><button class="go">Save weigh-in</button>${w ? `<button type="button" class="text bad" data-do="delweigh" data-v="${w.date}">Delete weigh-in</button>` : ''}</form>`); },
  delweigh: async b => { await save('DELETE', '/weights/' + b.dataset.v, null, 'Weigh-in deleted'); close(); },
  goal: b => { const g = S.goals.find(x => x.id === b.dataset.v); open(`<form data-form="goal" data-id="${g?.id ?? uid()}">${top(g ? 'Update goal' : 'Add a goal')}${field('Goal', 'title', g?.title ?? '', 'maxlength="80" required placeholder="Bench 225" autocomplete="off"')}<div class="two">${field('Where you are', 'current', g ? +g.current : 0, dec)}${field('Target', 'target', g ? +g.target : '', dec)}</div>${field('Unit (optional)', 'unit', g?.unit ?? '', 'maxlength="20" placeholder="lb" autocomplete="off"')}<p class="err" role="alert"></p><button class="go">Save goal</button>${g ? `<button type="button" class="text bad" data-do="delgoal" data-v="${g.id}">Delete goal</button>` : ''}</form>`); },
  delgoal: async b => { await save('DELETE', '/goals/' + b.dataset.v, null, 'Goal deleted'); close(); },
  begin: b => begin(b.dataset.v),
  session: b => { const s = S.sessions.find(x => x.id === b.dataset.v), d = store.get('draft'); if (d && d.id !== s.id) { toast('Finish or discard your open workout first'); return workout(); } D = { id: s.id, name: s.name, date: s.date, ex: group(s.sets) }; keep(); workout(); },
  addset: b => { const e = D.ex[b.dataset.i], l = e.sets.at(-1); e.sets.push({ lb: l?.lb ?? '', reps: '' }); redraw(); },
  dropset: b => { const e = D.ex[b.dataset.i]; e.sets.splice(b.dataset.j, 1); if (!e.sets.length) D.ex.splice(b.dataset.i, 1); redraw(); },
  dropex: b => { D.ex.splice(b.dataset.i, 1); redraw(); },
  addex: addLift,
  discard: b => { if (b.dataset.sure) { store.set('draft', null); close(); render(); } else { b.dataset.sure = 1; b.textContent = 'Tap again to discard'; } },
  delsession: async b => { if (!b.dataset.sure) { b.dataset.sure = 1; b.textContent = 'Tap again to delete'; return; } await API('DELETE', '/sessions/' + D.id); store.set('draft', null); close(); await load(); toast('Workout deleted'); },
};
function begin(name, brief) {
  const full = plan().find(d => d.name === name && !d.rest), day = brief && full ? short(full) : full, prev = [...S.sessions].reverse().find(s => s.name === name);
  D = { id: uid(), name, date: S.today, ex: day ? day.ex.map(e => ({ ex: e[0], goal: e[2], sets: Array.from({ length: e[1] }, () => ({ lb: '', reps: '' })) })) : prev ? group(prev.sets).map(g => ({ ex: g.ex, sets: g.sets.map(() => ({ lb: '', reps: '' })) })) : [] };
  keep(); workout();
}
let E, F;
function celebrate(sets, pr) {
  const c = calc(), t = tally(sets.map(x => [x.ex, 1])), mx = Math.max(...Object.values(t), 1), lv = Object.fromEntries(Object.entries(t).map(([k, v]) => [k, Math.max(.4, Math.ceil(v / mx * 5) / 5)]));
  const left = c.p.gymMin - c.week;
  open(`<div class="party">${top('Workout done')}<div class="bodies glow">${fig('front', lv, FULL)}${fig('back', lv, FULL)}</div>
  ${gained ? `<div><span class="big num">+${gained}</span> <span class="soft">points</span></div>` : ''}${pr ? `<h3>New best on ${esc(pr.name)}: ${Math.round(pr.pts.at(-1))} lb estimated max</h3>` : ''}
  <p>${left > 0 ? `${plural(left, 'gym day')} to go this week.` : left === 0 ? "That's your weekly goal. Anything more is a bonus." : `${plural(-left, 'day')} past your weekly goal.`} ${n0(sets.reduce((a, x) => a + x.lb * x.reps, 0))} lb lifted across ${plural(sets.length, 'set')}.</p>${aimBar(c)}<button class="go" data-do="close">Done</button></div>`);
}
/* reminders */
const WD = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
function remindForm() {
  const m = S.reminders, can = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
  open(`<form data-form="remind">${top('Reminders')}${can ? '' : `<p>Reminders need the app on your Home Screen. In Safari, tap Share, then Add to Home Screen. Open it from there and come back to this page.</p>`}
  <p class="soft">A nudge on the days you choose. It stays quiet once you've trained that day or finished your week.</p>
  <button type="button" class="check" data-do="toggle" id="r-on" aria-pressed="${m.on}"><span>${icon('check')}</span>Gym reminder</button>
  ${field('Time', 'time', m.time, 'type="time" required')}<div class="wk7">${WD.map((d, i) => `<button type="button" data-do="toggle" data-day="${i}" aria-pressed="${m.days.includes(i)}">${d}</button>`).join('')}</div>
  <button type="button" class="check" data-do="toggle" id="r-food" aria-pressed="${m.food}"><span>${icon('check')}</span>Food check-in at 8 pm, if you haven't logged</button>
  <p class="err" role="alert"></p><button class="go" ${can ? '' : 'disabled'}>Save reminders</button>${m.phones && can ? '<button type="button" data-do="testpush">Send me a test</button>' : ''}</form>`);
}
async function subscribe() {
  if (await Notification.requestPermission() !== 'granted') throw new Error('Notifications are blocked. On iPhone, open Settings, Notifications, Lap 2027, and allow them.');
  await navigator.serviceWorker.register('sw.js'); const reg = await navigator.serviceWorker.ready;
  const raw = atob(S.reminders.key.replace(/-/g, '+').replace(/_/g, '/')), key = Uint8Array.from(raw, x => x.charCodeAt(0));
  const sub = await reg.pushManager.getSubscription() || await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
  await API('POST', '/push', sub.toJSON());
}
const mealNow = () => { const h = new Date().getHours(); return h < 11 ? 'Breakfast' : h < 15 ? 'Lunch' : h < 17 ? 'Snacks' : h < 21 ? 'Dinner' : 'Snacks'; };
const asFood = ([name, serving, kcal, protein, carbs, fat]) => ({ name, serving, kcal, protein, carbs, fat });
function foodSheet() {
  open(`<div>${top('Add to ' + F.meal.toLowerCase())}<label>Find a food<input id="fq" autocomplete="off" placeholder="Chicken, yogurt, a brand name" enterkeyhint="search"></label><div class="two"><button data-do="webfood">Search packaged foods</button><button data-do="customfood">Enter by hand</button></div><div class="list" id="flist"></div><p class="soft small">Packaged foods come from Open Food Facts, which people edit, so check the label if a number looks off.</p></div>`); listFoods();
}
function listFoods() {
  const t = $('#fq').value.trim().toLowerCase(), seen = new Set(), has = f => t.split(/\s+/).every(w => f.name.toLowerCase().includes(w));
  const mine = [...S.foods].reverse().filter(f => !seen.has(f.name) && seen.add(f.name)), base = CATALOG.foods.map(asFood).filter(f => !seen.has(f.name));
  const web = F.web && F.webFor.toLowerCase() === t ? F.web : [];
  F.list = [...mine.filter(has).slice(0, 8), ...web, ...base.filter(has)].slice(0, 40).map(({ name, serving, kcal, protein, carbs, fat }) => ({ name, serving, kcal, protein, carbs, fat }));
  $('#flist').innerHTML = F.list.map((f, i) => `<button class="item" data-do="pickfood" data-v="${i}"><span>${esc(f.name)}<br><span class="soft small">${esc(f.serving)}, ${n0(f.protein)} g protein</span></span><span class="num">${n0(f.kcal)}</span></button>`).join('') || '<p class="soft">Not in the quick list. Search packaged foods or enter it by hand.</p>';
}
function foodForm(f) {
  const nd = 'inputmode="decimal" autocomplete="off"';
  open(`<form data-form="foods" data-id="${f.id || uid()}">${top(f.id ? 'Edit food' : 'Add food')}${field('Food', 'name', f.name, 'maxlength="120" required autocomplete="off"')}<div class="two">${field('Serving', 'serving', f.serving, 'maxlength="40" autocomplete="off"')}${field('How many', 'qty', +f.qty, dec)}</div><div class="two"><label>Meal<select name="meal">${MEALS.map(m => `<option ${m === f.meal ? 'selected' : ''}>${m}</option>`).join('')}</select></label>${field('Calories each', 'kcal', f.kcal, dec)}</div><div class="three">${field('Protein (g)', 'protein', f.protein, nd)}${field('Carbs (g)', 'carbs', f.carbs, nd)}${field('Fat (g)', 'fat', f.fat, nd)}</div><p class="soft" id="ftot"></p><p class="err" role="alert"></p><button class="go">Save food</button>${f.id ? `<button type="button" class="text bad" data-do="delfood" data-v="${f.id}">Remove</button>` : ''}</form>`); foodTotal(sheet.querySelector('form'));
}
const foodTotal = f => { const v = Object.fromEntries(new FormData(f)), q = parseFloat(v.qty) || 0; f.querySelector('#ftot').textContent = `Total: ${n0(q * (parseFloat(v.kcal) || 0))} calories, ${n0(q * (parseFloat(v.protein) || 0))} g protein`; };
function editDay() {
  const y = sheet.scrollTop;
  open(`<form data-form="day">${top('Edit ' + esc(E.name || 'workout'))}${field('Name', 'name', E.name, 'maxlength="40" required autocomplete="off"')}<button type="button" class="check" data-do="erest" aria-pressed="${E.rest}"><span>${icon('check')}</span>Rest day</button>
  ${E.rest ? '' : `${E.ex.map((e, i) => `<div class="ex"><div class="row"><h3>${esc(e[0])}</h3><div class="row" style="gap:0">${i ? `<button type="button" class="text small" data-do="eup" data-i="${i}">Move up</button>` : ''}<button type="button" class="text small" data-do="edrop" data-i="${i}">Remove</button></div></div><div class="two"><label>Sets<input inputmode="numeric" data-p="1" data-i="${i}" value="${e[1]}"></label><label>Reps<input data-p="2" data-i="${i}" maxlength="12" value="${esc(e[2])}"></label></div></div>`).join('')}
  <div class="row"><label style="flex:1">Add a lift<input id="newlift" list="lifts" maxlength="60" autocomplete="off" placeholder="Bench press"></label><button type="button" data-do="eadd" style="align-self:end">Add</button></div><datalist id="lifts">${LIFTS.map(x => `<option value="${esc(x)}">`).join('')}</datalist>`}
  <p class="err" role="alert"></p><button class="go">Save workout</button></form>`); sheet.scrollTop = y;
}
const forms = {
  reward: async (v, f) => { const cost = parseFloat(v.cost), x = { id: f.dataset.id, title: v.title, cost }; await save('PUT', '/rewards', { rewards: [...rewards().filter(y => y.id !== x.id), x] }, 'Reward saved'); close(); },
  remind: async (v, f) => {
    const on = f.querySelector('#r-on').ariaPressed === 'true', food = f.querySelector('#r-food').ariaPressed === 'true', days = [...f.querySelectorAll('[data-day][aria-pressed=true]')].map(b => +b.dataset.day);
    if (on || food) await subscribe();
    await save('PUT', '/reminders', { on, food, time: v.time.slice(0, 5), days }, on || food ? 'Reminders on' : 'Reminders off'); remindForm();
  },
  targets: async v => { await save('PUT', '/targets', v, 'Targets saved'); close(); },
  foods: async (v, f) => { const old = S.foods.find(x => x.id === f.dataset.id); await save('PUT', '/foods/' + f.dataset.id, { ...v, date: old?.date ?? foodDay ?? S.today }, old ? 'Food updated' : 'Food added'); close(); },
  day: async () => { if (!E.rest && !E.ex.length) throw new Error('Add at least one lift, or mark it as a rest day.'); const days = plan().map((d, i) => i === E.i ? { name: E.name, rest: E.rest, ex: E.ex } : d); await save('PUT', '/plan', { days }, `${E.name} saved`); close(); },
  login: async v => { await API('POST', '/login', v); await start(); },
  profile: async v => { await save('PUT', '/profile', v, 'Goals saved'); close(); scrollTo(0, 0); },
  weigh: async v => { await save('PUT', '/weights/' + v.date, { lb: v.lb, bodyFat: v.bodyFat }, 'Weigh-in saved'); close(); },
  goal: async (v, f) => { await save('PUT', '/goals/' + f.dataset.id, v, 'Goal saved'); close(); },
  begin: v => begin(v.name.trim()),
  workout: async v => {
    const sets = D.ex.flatMap(e => e.sets.filter(s => parseInt(s.reps) > 0).map(s => ({ ex: e.ex, lb: parseFloat(String(s.lb).replace(',', '.')) || 0, reps: parseInt(s.reps) })));
    if (!sets.length) throw new Error('Fill in the reps for at least one set.');
    const isNew = !S.sessions.some(s => s.id === D.id), before = new Map(exercises().map(e => [e.name, Math.max(...e.pts)]));
    await API('PUT', '/sessions/' + D.id, { name: D.name, date: v.date, sets }); store.set('draft', null); close(); await load();
    const pr = exercises().find(e => before.has(e.name) && e.pts.at(-1) > before.get(e.name) + .01);
    if (isNew) celebrate(sets, pr); else toast('Workout saved');
  },
};
document.addEventListener('click', async e => {
  const b = e.target.closest('[data-do]'); if (!b) { if (e.target === sheet && e.clientY < sheet.getBoundingClientRect().top) close(); return; }
  try { b.disabled = true; await acts[b.dataset.do](b); } catch (x) { fail(x); } finally { b.disabled = false; }
});
document.addEventListener('submit', async e => {
  e.preventDefault(); const f = e.target, err = f.querySelector('.err'), go = f.querySelector('.go');
  if (err) err.textContent = ''; go.disabled = true;
  try { await forms[f.dataset.form](Object.fromEntries(new FormData(f)), f); } catch (x) { if (err && f.isConnected && !(x.status === 401 && f.dataset.form !== 'login')) err.textContent = x.message; else fail(x); } finally { go.disabled = false; }
});
document.addEventListener('input', e => {
  const t = e.target; if (t.dataset.k) { D.ex[t.dataset.i].sets[t.dataset.j][t.dataset.k] = t.value; keep(); }
  else if (t.id === 'fq') listFoods();
  else if (t.dataset.p) E.ex[t.dataset.i][t.dataset.p] = t.value;
  else if (t.form?.dataset.form === 'day' && t.name === 'name') E.name = t.value;
  else if (t.form?.dataset.form === 'foods') foodTotal(t.form);
  else if (t.name === 'date' && t.form?.dataset.form === 'workout') { D.date = t.value; keep(); }
  else if (t.form?.dataset.form === 'profile') rateNote(t.form);
});
document.addEventListener('keydown', e => { if (e.key !== 'Enter') return; const a = { newex: addLift, newlift: acts.eadd, fq: () => sheet.querySelector('[data-do=webfood]').click() }[e.target.id]; if (a) { e.preventDefault(); a(); } });
addEventListener('resize', () => S?.profile && drawChart());
const fail = x => x.status === 401 ? (close(), signIn()) : toast(x.message);
function signIn() { nav.hidden = true; view.innerHTML = `<header><div><h1>Lap 2027</h1><p>Your year, one lap at a time.</p></div></header><section class="glass"><form data-form="login" style="display:grid;gap:14px"><label>Password<input type="password" name="password" autocomplete="current-password" required></label><p class="err" role="alert"></p><button class="go">Sign in</button></form></section>`; }
async function start() {
  try { await load(); } catch (x) { if (x.status === 401) return signIn(); view.innerHTML = `<section class="glass"><h2>Couldn't load</h2><p>${esc(x.message)}</p><button data-do="retry">Try again</button></section>`; return; }
  const g = S.garmin; if (g.configured && (!g.last || Date.now() - Date.parse(g.last.at) > 30 * 6e4)) API('POST', '/garmin/sync').then(() => { if (!sheet.open) load(); }).catch(x => toast(x.message));
}
acts.retry = start;
const go = () => { const h = location.hash.slice(1); if (screens[h]) { tab = h; history.replaceState(null, '', location.pathname); if (S?.profile) render(); } };
addEventListener('hashchange', go); go();
document.addEventListener('visibilitychange', () => { if (!document.hidden && S?.profile && !sheet.open) start(); });
start();
}
