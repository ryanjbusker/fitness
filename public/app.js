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
  goals: '<path d="M5 21V4M5 5h13l-3 4 3 4H5"/>',
  gear: '<path d="M4 7h10M18 7h2M4 17h2M10 17h10"/><circle cx="16" cy="7" r="2"/><circle cx="8" cy="17" r="2"/>',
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
  let streak = inWeek(wk) >= p.gymMin ? 1 : 0;
  for (let s = wk - 7; inWeek(s) >= p.gymMin; s -= 7) streak++;
  const total = p.startLb - p.goalLb, planned = n => p.startLb - total * clamp((n - a) / (b - a), 0, 1);
  return { p, t, a, b, W, avgAt, last, current, frac, gymDays, gymCount, gymGoal, planCount, planGoal, wk, week: inWeek(wk), streak, total, planned, lost: p.startLb - current };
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
    <section class="glass"><div class="row"><h2>${more <= 0 ? 'Gym week done' : `${plural(more, 'gym day')} to go`}</h2><span class="soft nw">${c.streak ? plural(c.streak, 'week') + ' in a row' : ''}</span></div>
      <div class="week">${'MTWTFSS'.split('').map((l, i) => { const n = c.wk + i, hit = c.gymDays.has(ds(n)); return `<div class="day ${hit ? 'hit' : ''} ${n === c.t ? 'now' : ''}"><i>${hit ? icon('check') : ''}</i><span aria-label="${fmt(ds(n), { weekday: 'long' })}${hit ? ', gym' : ''}">${l}</span></div>`; }).join('')}</div>
      ${more > daysLeft && c.wk >= c.a ? `<p class="soft">Not enough days left to reach ${c.p.gymMin}. Getting one in still counts toward the year.</p>` : ''}
      <button class="go" data-do="workout">${store.get('draft') ? 'Continue workout' : 'Start a workout'}</button></section>
    <section class="glass"><h2>How was food today?</h2>
      <div class="seg">${[['on', 'On plan'], ['mostly', 'Mostly'], ['off', 'Off plan']].map(([k, l]) => `<button data-do="food" data-v="${k}" aria-pressed="${ci?.food === k}">${l}</button>`).join('')}</div>
      <button class="check" data-do="protein" aria-pressed="${!!ci?.protein}"><span>${icon('check')}</span>Hit my protein</button></section>
    <section class="glass"><div class="row"><h2>From your watch</h2>${S.garmin.configured ? '<button class="text" data-do="sync">Sync now</button>' : ''}</div>
      ${d ? `<div class="stats"><div><div class="num">${d.sleepS ? `${Math.floor(d.sleepS / 3600)}h ${Math.round(d.sleepS % 3600 / 60)}m` : 'None'}</div><span class="soft">Sleep</span></div><div><div class="num">${d.restingHr ?? 'None'}</div><span class="soft">Resting HR</span></div><div><div class="num">${d.steps?.toLocaleString('en-US') ?? 'None'}</div><span class="soft">Steps</span></div></div><p class="soft small">${d.date === S.today ? 'Today' : fmt(d.date)}</p>`
        : `<p class="soft">${S.garmin.configured ? 'Nothing synced yet. Tap Sync now.' : 'Connect your Forerunner in Settings to see sleep, heart rate and steps.'}</p>`}</section>`;
  },
  weight() {
    const c = calc(), bf = S.weights.filter(w => w.bodyFat).at(-1), prev = c.last && c.avgAt(c.last.n - 7), ch = prev ? c.current - prev : null;
    return head('Weight') + `
    <section class="glass wide"><div class="row"><div><div class="big">${one(c.current)}<small> lb</small></div><p class="soft">${c.last ? '7-day average' : 'Starting weight'}${ch === null ? '' : `, ${Math.abs(ch) < .05 ? 'no change' : `${ch < 0 ? 'down' : 'up'} ${one(Math.abs(ch))} lb`} on last week`}</p></div><button class="go" data-do="weigh">Add</button></div>
      <div class="seg">${[[30, 'Month'], [90, '3 months'], [999, 'Year']].map(([v, l]) => `<button data-do="range" data-v="${v}" aria-pressed="${range == v}">${l}</button>`).join('')}</div>
      <div class="chart" id="chart"></div>
      <div class="key"><span><svg width="18" height="8"><path d="M0 4h18" stroke="var(--weight)" stroke-width="3"/></svg>7-day average</span><span><svg width="10" height="10"><circle cx="5" cy="5" r="3.5" fill="var(--weight)" opacity=".4"/></svg>Weigh-in</span><span><svg width="18" height="8"><path d="M0 4h18" stroke="var(--soft)" stroke-width="2" stroke-dasharray="4 4"/></svg>Pace to goal</span></div></section>
    <section class="glass"><h2>Recent weigh-ins</h2>${bf ? `<p class="soft">Body fat ${one(+bf.bodyFat)}% on ${fmt(bf.date)}</p>` : ''}
      <div class="list">${S.weights.slice(-8).reverse().map(w => `<button class="item" data-do="weigh" data-v="${w.date}"><span>${fmt(w.date, { weekday: 'short', month: 'short', day: 'numeric' })}</span><span class="num">${one(+w.lb)} lb</span></button>`).join('') || '<p class="soft">Step on the scale or tap Add to log your first one.</p>'}</div></section>`;
  },
  gym() {
    const c = calc(), ex = exercises(), ws = [...S.sessions].reverse();
    const acts = S.activities.slice(-6).reverse();
    return head('Gym') + `
    <section class="glass"><h2>${c.week} of ${c.p.gymMin} this week</h2><div class="bar"><i style="width:${clamp(c.week / c.p.gymMin, 0, 1) * 100}%"></i></div>
      <button class="go" data-do="workout">${store.get('draft') ? 'Continue workout' : 'Start a workout'}</button></section>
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
    return head('Goals') + `
    <section class="glass"><div class="row"><h2>${one(c.p.startLb)} to ${one(c.p.goalLb)} lb</h2><button class="text" data-do="profile">Edit</button></div>
      <p class="soft">About ${one(rate)} lb a week until ${fmt(c.p.endDate, { month: 'long', day: 'numeric' })}. Filled months are ones you reached.</p><div class="months">${out.join('')}</div></section>
    <section class="glass"><div class="row"><h2>Your other goals</h2><button data-do="goal">Add</button></div>
      <div class="list">${S.goals.map(g => { const f = clamp(g.current / g.target, 0, 1); return `<button class="item" data-do="goal" data-v="${g.id}"><span style="flex:1;display:grid;gap:8px"><span class="row"><span>${esc(g.title)}</span><span class="soft">${+g.current} of ${+g.target} ${esc(g.unit)}</span></span><span class="bar"><i style="width:${f * 100}%;background:var(--${f >= 1 ? 'plan' : 'gym'})"></i></span></span></button>`; }).join('') || '<p class="soft">A bench press number, a race, books read. Add anything you can count.</p>'}</div></section>`;
  },
};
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
  nav.innerHTML = [['today', 'Today'], ['weight', 'Weight'], ['gym', 'Gym'], ['goals', 'Goals']].map(([k, l]) => `<button data-do="tab" data-v="${k}" ${tab === k ? 'aria-current="page"' : ''}>${icon(k)}${l}</button>`).join('');
  view.innerHTML = screens[tab](); drawChart();
}
let tt; const toast = m => { toastEl.textContent = m; try { toastEl.hidePopover(); } catch {} try { toastEl.showPopover(); } catch {} toastEl.classList.add('on'); clearTimeout(tt); tt = setTimeout(() => toastEl.classList.remove('on'), 3200); };
const load = async () => { S = await API('GET', '/state'); render(); };
async function save(method, path, body, msg) { await API(method, path, body); await load(); if (msg) toast(msg); }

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
  <h3>Goals</h3><div class="wrap"><button data-do="profile">Edit goals</button><button class="bad" data-do="logout">Sign out</button></div></div>`);
}
const LIFTS = ['Bench press', 'Incline dumbbell press', 'Overhead press', 'Squat', 'Leg press', 'Romanian deadlift', 'Deadlift', 'Barbell row', 'Lat pulldown', 'Seated cable row', 'Biceps curl', 'Triceps pushdown', 'Lateral raise', 'Leg curl', 'Leg extension', 'Calf raise', 'Chest fly', 'Face pull'];
let D; const keep = () => store.set('draft', D);
const lastFor = ex => { for (const s of [...S.sessions].reverse()) if (s.id !== D?.id) { const a = s.sets.filter(x => x.ex.toLowerCase() === ex.toLowerCase()); if (a.length) return { date: s.date, sets: a }; } return null; };
const group = sets => sets.reduce((m, s) => { const g = m.at(-1)?.ex === s.ex ? m.at(-1) : (m.push({ ex: s.ex, sets: [] }), m.at(-1)); g.sets.push({ lb: s.lb, reps: s.reps }); return m; }, []);
function workout() {
  D = store.get('draft');
  if (!D) {
    const names = [...new Set([...S.sessions].reverse().map(s => s.name))].slice(0, 6);
    return open(`<div>${top('Which workout?')}${names.length ? `<p class="soft">Pick one to load the same lifts as last time.</p><div class="wrap">${names.map(n => `<button data-do="begin" data-v="${esc(n)}">${esc(n)}</button>`).join('')}</div>` : ''}
    <form data-form="begin">${field(names.length ? 'Or name a new one' : 'Name it', 'name', '', 'placeholder="Push day" maxlength="40" required autocomplete="off"')}<button class="go">Start</button></form></div>`);
  }
  const saved = S.sessions.some(s => s.id === D.id);
  open(`<form data-form="workout">${top(esc(D.name))}${field('Date', 'date', D.date, 'type="date" required')}
  ${D.ex.map((e, i) => { const L = lastFor(e.ex); return `<div class="ex"><div class="row"><h3>${esc(e.ex)}</h3><button type="button" class="text small" data-do="dropex" data-i="${i}">Remove</button></div>
    ${L ? `<p class="soft">Last time: ${L.sets.map(s => `${s.lb} x ${s.reps}`).join(', ')}</p>` : ''}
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
  tab: b => { tab = b.dataset.v; render(); scrollTo(0, 0); },
  close, settings, workout,
  range: b => { range = +b.dataset.v; store.set('range', range); render(); },
  food: b => { const c = S.checkins.find(x => x.date === S.today); return save('PUT', '/checkins/' + S.today, { food: b.dataset.v, protein: !!c?.protein }); },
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
function begin(name) {
  const prev = [...S.sessions].reverse().find(s => s.name === name);
  D = { id: uid(), name, date: S.today, ex: prev ? group(prev.sets).map(g => ({ ex: g.ex, sets: g.sets.map(() => ({ lb: '', reps: '' })) })) : [] };
  keep(); workout();
}
const forms = {
  login: async v => { await API('POST', '/login', v); await start(); },
  profile: async v => { await save('PUT', '/profile', v, 'Goals saved'); close(); scrollTo(0, 0); },
  weigh: async v => { await save('PUT', '/weights/' + v.date, { lb: v.lb, bodyFat: v.bodyFat }, 'Weigh-in saved'); close(); },
  goal: async (v, f) => { await save('PUT', '/goals/' + f.dataset.id, v, 'Goal saved'); close(); },
  begin: v => begin(v.name.trim()),
  workout: async v => {
    const sets = D.ex.flatMap(e => e.sets.filter(s => parseInt(s.reps) > 0).map(s => ({ ex: e.ex, lb: parseFloat(String(s.lb).replace(',', '.')) || 0, reps: parseInt(s.reps) })));
    if (!sets.length) throw new Error('Fill in the reps for at least one set.');
    const before = new Map(exercises().map(e => [e.name, Math.max(...e.pts)]));
    await API('PUT', '/sessions/' + D.id, { name: D.name, date: v.date, sets }); store.set('draft', null); close(); await load();
    const pr = exercises().find(e => before.has(e.name) && e.pts.at(-1) > before.get(e.name) + .01);
    toast(pr ? `New best on ${pr.name}` : 'Workout saved');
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
  else if (t.name === 'date' && t.form?.dataset.form === 'workout') { D.date = t.value; keep(); }
  else if (t.form?.dataset.form === 'profile') rateNote(t.form);
});
document.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.id === 'newex') { e.preventDefault(); addLift(); } });
addEventListener('resize', () => S?.profile && drawChart());
const fail = x => x.status === 401 ? (close(), signIn()) : toast(x.message);
function signIn() { nav.hidden = true; view.innerHTML = `<header><div><h1>Lap 2027</h1><p>Your year, one lap at a time.</p></div></header><section class="glass"><form data-form="login" style="display:grid;gap:14px"><label>Password<input type="password" name="password" autocomplete="current-password" required></label><p class="err" role="alert"></p><button class="go">Sign in</button></form></section>`; }
async function start() {
  try { await load(); } catch (x) { if (x.status === 401) return signIn(); view.innerHTML = `<section class="glass"><h2>Couldn't load</h2><p>${esc(x.message)}</p><button data-do="retry">Try again</button></section>`; return; }
  const g = S.garmin; if (g.configured && (!g.last || Date.now() - Date.parse(g.last.at) > 30 * 6e4)) API('POST', '/garmin/sync').then(() => { if (!sheet.open) load(); }).catch(x => toast(x.message));
}
acts.retry = start;
document.addEventListener('visibilitychange', () => { if (!document.hidden && S?.profile && !sheet.open) start(); });
start();
}
