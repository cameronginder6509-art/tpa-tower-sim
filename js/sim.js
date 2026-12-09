'use strict';
/* ===== Simulation engine: aircraft, pilots, rules ===== */
const SIM = {
  t: 0, acs: [], rate: 1, paused: false, cfg: null, wx: null, ops: null, R: null,
  score: 0, stats: { arr: 0, dep: 0, vfr: 0, tg: 0, viol: 0, ga: 0 },
  coord: [], radio: [], radioBusy: 0, nextId: 1, usedCs: new Set(), next: {}, lastDep: {}, onLog: null, zulu0: 0, t1: 0, t4: 0, nmac: {},
};
/* Traffic levels. arr/dep are IFR movements per hour; vfrIn/vfrDep are mean seconds between VFR
   arrivals/departures; ga = max VFR aircraft working the airport; amb = max overflights; q = departure queue */
const RATES = {
  light: { arr: 9, dep: 8, vfrIn: 780, vfrDep: 900, ga: 2, amb: 2, q: 2 },
  normal: { arr: 18, dep: 16, vfrIn: 480, vfrDep: 560, ga: 4, amb: 3, q: 4 },
  heavy: { arr: 30, dep: 27, vfrIn: 300, vfrDep: 360, ga: 6, amb: 5, q: 6 },
};
/* Approach speed profiles on final (KIAS by distance from the threshold) */
const APPR = {
  std: { far: 180, mid: 170, near: 15 },     // 180 to 7 NM, 170 to 5 NM, Vapp+15 to 3.5 NM, then Vapp
  red: { far: 160, mid: 160, near: 10 },
  min: { far: 0, mid: 0, near: 0 },          // minimum (final) approach speed all the way in
};
D.PAT_SIDE = { '01L': 'L', '19R': 'R', '01R': 'R', '19L': 'L', '10': 'R', '28': 'L' };

SIM.zulu = () => new Date(SIM.zulu0 + SIM.t * 1000);
SIM.log = (kind, text, ac) => { if (SIM.onLog) SIM.onLog(kind, text, ac); };
SIM.violation = (pts, text, ac) => { SIM.score -= pts; SIM.stats.viol++; SIM.log('viol', `${text}  [-${pts}]`, ac); if (ac) ac.f.violT = SIM.t; };
SIM.credit = pts => { SIM.score += pts; };

/* ---------- setup ---------- */
SIM.init = cfg => {
  Object.assign(SIM, { cfg, t: 0, acs: [], score: 0, coord: [], radio: [], radioBusy: 0, nextId: 1, usedCs: new Set(), next: {}, lastDep: {}, nmac: {}, t1: 0, t4: 0 });
  SIM.stats = { arr: 0, dep: 0, vfr: 0, tg: 0, viol: 0, ga: 0 };
  SIM.zulu0 = Date.now();
  SIM.R = { ...(RATES[cfg.density] || RATES.normal) };
  // traffic mix: mixed / IFR only / VFR only
  cfg.mix = cfg.mix || (cfg.vfr === false ? 'ifr' : 'mixed');
  cfg.ifr = cfg.mix !== 'vfr'; cfg.vfr = cfg.mix !== 'ifr';
  if (cfg.mix === 'vfr') { SIM.R.vfrIn *= 0.55; SIM.R.vfrDep *= 0.55; SIM.R.ga += 3; }
  SIM.setSpeeds(cfg);
  const rw = cfg.realWx;
  if (rw) {
    // real METAR: wind is true in the METAR, tower issues magnetic
    const mag = rw.dir == null ? null : Math.round(D.toMag(rw.dir) / 10) * 10 || 360;
    SIM.wx = { dir: mag ?? 360, spd: rw.spd, gust: rw.gust, vrb: rw.dir == null, altim: rw.altim, temp: rw.temp, dew: rw.dew, raw: rw.raw, real: true,
      atis: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'[new Date().getUTCHours() % 26] };
  } else {
    const dir = cfg.flow === 'S' ? U.randi(160, 220) : U.randi(330, 400) % 360;
    SIM.wx = { dir: Math.round(dir / 10) * 10 || 360, spd: U.randi(4, 13), altim: (29.95 + Math.random() * 0.15).toFixed(2), atis: U.pick('ABCDEFGHJKLMNPQRSTUVWXYZ'.split('')), temp: U.randi(18, 29) };
    SIM.wx.dew = SIM.wx.temp - U.randi(3, 9);
  }
  if (cfg.flow === 'AUTO') cfg.flow = (SIM.wx.spd >= 5 && !SIM.wx.vrb && SIM.wx.dir > 100 && SIM.wx.dir < 280) ? 'S' : 'N';
  const north = cfg.flow === 'N';
  SIM.ops = north ? { arr: '01L', arrT: '01R', dep: '01R', depT: '01R', vfr: '01R', name: 'NORTH' } : { arr: '19L', arrT: '19L', dep: '19R', depT: '19L', vfr: '19L', name: 'SOUTH' };
  SIM.seed();
};
/* Speed settings (session screen + in-game SPEEDS window) */
SIM.setSpeeds = o => {
  const c = SIM.cfg;
  for (const k of ['pace', 'appr', 'taxiK', 'rtTO']) if (o[k] != null) c[k] = o[k];
  c.pace = c.pace ?? '0.6'; c.appr = c.appr || 'std'; c.taxiK = c.taxiK ?? '1'; c.rtTO = c.rtTO ?? true;
  SIM.pace = +c.pace;
};
/* Takeoffs run in real time even when the sim pace is slowed down (option) */
SIM.rtK = ac => {
  const p = SIM.pace || 1;
  if (p >= 1 || !SIM.cfg.rtTO) return 1;
  const ph = ac.phase;
  if (ph === 'lineup' || ph === 'roll' || ph === 'tgroll') return 1 / p;
  if ((ph === 'dep' || ph === 'pattern') && ac.depT != null && ac.alt < D.ELEV + 1500 && SIM.t - ac.depT < 60) return 1 / p;
  return 1;
};
SIM.metar = () => {
  const z = SIM.zulu(), w = SIM.wx;
  if (w.raw) return w.raw.replace(/^METAR /, '');
  return `KTPA ${U.pad(z.getUTCDate(), 2)}${U.pad(z.getUTCHours(), 2)}53Z ${U.pad(w.dir, 3)}${U.pad(w.spd, 2)}KT 10SM FEW035 SCT250 ${w.temp}/${w.dew} A${w.altim.replace('.', '')}`;
};
SIM.windPhr = () => {
  const w = SIM.wx, s = Math.max(0, w.spd + U.randi(-2, 2));
  if (w.vrb && s >= 3) return PH.P(`wind variable at ${s}`, `wind variable at ${PH.digits(String(s))}`);
  const p = PH.wind(w.dir + U.randi(-1, 1) * 10, s);
  if (w.gust && s >= 3) { const g = w.gust + U.randi(-2, 2); p.t += ` gust ${g}`; p.s += ` gust ${PH.digits(String(g))}`; }
  return p;
};
SIM.stripActive = s => s !== '1028' || SIM.cfg.r1028;
SIM.rwyInUse = strip => strip === '1R19L' ? (SIM.ops.name === 'NORTH' ? '01R' : '19L') : strip === '1L19R' ? (SIM.ops.name === 'NORTH' ? '01L' : '19R') : (SIM.wx.dir >= 180 && SIM.wx.dir < 360 ? '28' : '10');

/* ---------- identities ---------- */
SIM.squawk = () => { let s; do { s = Array.from({ length: 4 }, () => U.randi(0, 7)).join(''); } while (/^(1200|7[567]00|0000)$/.test(s)); return s; };
SIM.pilot = () => ({ name: U.pick(D.FIRST) + ' ' + U.pick(D.LAST), cid: U.randi(810000, 1790000), home: U.pick(D.HOMES) });
SIM.mkCallsign = al => {
  let cs, num;
  do { num = String(U.chance(0.35) ? U.randi(1000, 4999) : U.randi(100, 2999)); cs = al.icao + num; } while (SIM.usedCs.has(cs));
  SIM.usedCs.add(cs); return { cs, num };
};
SIM.mkReg = () => {
  const L = 'ABCDEFGHJKLMNPRSTUVWXYZ'; let r;
  do { r = 'N' + U.randi(1, 9) + U.randi(0, 9) + U.randi(0, 9) + (U.chance(0.5) ? U.randi(0, 9) : '') + L[U.randi(0, L.length - 1)] + (U.chance(0.4) ? L[U.randi(0, L.length - 1)] : ''); }
  while (SIM.usedCs.has(r) || r.length > 6);
  SIM.usedCs.add(r); return r;
};
SIM.csPhr = (ac, short) => {
  if (ac.ga) { const r = ac.reg.slice(1), part = short ? r.slice(-3) : r; return PH.P(ac.tel + ' ' + part, ac.tel + ' ' + PH.digits(part)); }
  return PH.P(ac.tel + ' ' + ac.num, ac.tel + ' ' + PH.group(ac.num));
};
SIM.typePhr = ac => PH.P(ac.ti.name, ac.ti.sp);

SIM.newAc = o => {
  const ti = D.TYPES[o.type];
  const ac = Object.assign({
    id: SIM.nextId++, ti, x: 0, y: 0, alt: D.ELEV, gs: 0, hdg: 0, tAlt: D.ELEV, tSpd: 0, air: false,
    nav: { mode: 'none' }, phase: 'none', onFreq: false, estab: false, clr: null, path: [], xOK: {}, f: {}, hist: [], disp: null,
    sq: SIM.squawk(), pilot: SIM.pilot(), rmk: U.pick(['/v/', '/V/ TCAS', '/v/', 'TCAS', '/v/ SIMBRIEF', '/T/ NEW PILOT']), eq: 'L', onRunway: null,
    born: SIM.t, awaiting: null, scratch: '', cruise: 0,
  }, o);
  SIM.acs.push(ac); return ac;
};
SIM.mkGA = (type, extra) => {
  const reg = SIM.mkReg();
  return Object.assign({ cs: reg, reg, ga: true, tel: D.GA_TEL[type] || 'November', type, rules: 'VFR', eq: 'G', dep: 'KTPA', dest: 'KTPA', route: 'VFR', cruise: 1600, rmk: '/v/' }, extra);
};

/* ---------- geometry ---------- */
SIM.along = (ac, rwy) => { const r = D.RWY[rwy]; return (ac.x - r.thr.x) * r.dir.x + (ac.y - r.thr.y) * r.dir.y; };
SIM.crossPt = (p, r) => (p.x - r.thr.x) * r.dir.y - (p.y - r.thr.y) * r.dir.x;   // + = right of runway direction
SIM.fwd = (ac, dt) => { const v = ac.gs * U.KT * dt; ac.x += Math.sin(U.rad(ac.hdg)) * v; ac.y += Math.cos(U.rad(ac.hdg)) * v; };
SIM.moveToward = (ac, p, dt) => {
  const d = U.dist(ac.x, ac.y, p.x, p.y), step = ac.gs * U.KT * dt;
  if (d > 1) ac.hdg = U.brg(ac.x, ac.y, p.x, p.y);
  if (step >= d) { ac.x = p.x; ac.y = p.y; return true; }
  ac.x += (p.x - ac.x) / d * step; ac.y += (p.y - ac.y) / d * step; return false;
};
SIM.distNm = ac => U.dist(ac.x, ac.y, 0, 0) / U.NM;
SIM.defSide = rwy => D.PAT_SIDE[rwy] || 'L';
SIM.patternWps = (ac, rwyId, side, entry) => {
  const r = D.RWY[rwyId], d = r.dir, s = side === 'R' ? { x: d.y, y: -d.x } : { x: -d.y, y: d.x };
  const off = ac.ti.patOff * U.NM, L = r.len, T = r.thr;
  const pt = (a, o, leg) => ({ x: T.x + d.x * a + s.x * o, y: T.y + d.y * a + s.y * o, leg });
  const DWE = pt(-5000, off, 'dwe');
  if (entry === 'closed') return [pt(L + 1500, 0, 'upw'), pt(L + 1500, off, 'xw'), pt(L / 2, off, 'mid'), DWE];
  if (entry === 'dw') return [pt(L / 2 + 1.0 * U.NM, off + 1.0 * U.NM, 'e45'), pt(L / 2, off, 'mid'), DWE];
  if (entry === 'base') return [pt(-6000, off + 1.0 * U.NM, 'bentry'), pt(-5500, off * 0.6, 'base')];
  return [pt(-3.5 * U.NM, 0, 'si')];
};

/* ---------- runway occupancy ---------- */
SIM.occupants = (strip, except) => SIM.acs.filter(o => o !== except && !o.dead && o.onRunway && (o.onRunway === strip ||
  D.INTERSECT.some(i => ((i.a === strip && o.onRunway === i.b) || (i.b === strip && o.onRunway === i.a)) && U.dist(o.x, o.y, i.pt.x, i.pt.y) < 300)));
SIM.arrivalInside = (strip, nm, except) => SIM.acs.find(o => o !== except && o.air && o.nav.mode === 'final' && D.RWY[o.nav.rwy].strip === strip && o.clr && o.clr !== 'low' &&
  SIM.along(o, o.nav.rwy) > -nm * U.NM && SIM.along(o, o.nav.rwy) < 0);

/* ---------- spawning ---------- */
/* CWT in-trail minima on final (JO 7110.126), simplified: leader -> follower, NM */
SIM.cwtReq = (lead, fol) => {
  const L = lead.cwt, F = fol.cwt;
  if (L === 'A') return F <= 'B' ? 4 : F <= 'F' ? 6 : 8;
  if (L === 'B' || L === 'C') return F <= 'C' ? 3 : F <= 'F' ? 5 : 6;
  if (L === 'D') return F >= 'G' ? 4 : 3;
  return 3;
};
SIM.arrSpacingOK = (rwy, distNm, ti) => {
  const strip = D.RWY[rwy].strip;
  for (const a of SIM.acs) {
    if (!a.air || a.nav.mode !== 'final' || D.RWY[a.nav.rwy].strip !== strip) continue;
    const ad = -SIM.along(a, a.nav.rwy) / U.NM;
    const req = Math.max(5.5, SIM.cwtReq(a.ti, ti) + 3);   // Final (F) delivers the CWT minimum plus a buffer for compression
    if (Math.abs(ad - distNm) < req) return false;
  }
  return true;
};
/* Approach (F) speed control before and after handoff: hold spacing to ~4 NM final */
SIM.approachSpacing = ac => {
  if (ac.kind !== 'arr' || ac.nav.mode !== 'final') return;
  const al = SIM.along(ac, ac.nav.rwy);
  if (al > -4 * U.NM) { ac.spdCap = null; return; }
  const strip = D.RWY[ac.nav.rwy].strip;
  let lead = null, best = Infinity;
  for (const o of SIM.acs) {
    if (o === ac || !o.air || o.nav.mode !== 'final' || D.RWY[o.nav.rwy].strip !== strip) continue;
    const g = SIM.along(o, o.nav.rwy) - al;
    if (g > 0 && g < best) { best = g; lead = o; }
  }
  if (!lead) { ac.spdCap = null; return; }
  const gap = best / U.NM, req = Math.max(4, SIM.cwtReq(lead.ti, ac.ti) + 1.5);
  if (gap < req) ac.spdCap = Math.max(ac.ti.vapp + 5, Math.min(lead.gs - 10, 170));
  else if (gap < req + 1) ac.spdCap = Math.max(ac.ti.vapp + 5, lead.gs);
  else ac.spdCap = null;
};
SIM.spawnArrival = (distNm, opts = {}) => {
  const al = U.wpick(D.AIRLINES), type = U.pick(al.fleet), ti = D.TYPES[type];
  const rwy = ti.cat === 'J' ? SIM.ops.arr : SIM.ops.arrT;
  if (!opts.force && !SIM.arrSpacingOK(rwy, distNm, ti)) return null;
  const { cs, num } = SIM.mkCallsign(al), r = D.RWY[rwy], along = -distNm * U.NM;
  const orig = al.cargo ? al.dests[0] : (U.chance(0.7) ? U.pick(al.dests) : U.pick(D.ARR_ORIGINS));
  const ac = SIM.newAc({
    cs, tel: al.tel, num, ga: false, al: al.icao, type, rules: 'IFR', dep: orig, dest: 'KTPA', route: D.ARR_ROUTE(orig), cruise: U.pick([300, 320, 340, 360, 380]) * 100,
    x: r.thr.x + r.dir.x * along, y: r.thr.y + r.dir.y * along, alt: Math.min(3000, D.ELEV + 50 + distNm * U.NM * 0.0524), hdg: r.trueHdg, air: true,
    gs: 160, phase: 'final', arrRwy: rwy, kind: 'arr', gate: U.pick(D.GATES[al.gates]), appr: U.chance(0.55) ? 'visual' : 'ILS', checkInNm: opts.checkIn ?? U.rand(7.5, 11),
  });
  ac.tAlt = 3000; ac.nav = { mode: 'final', rwy };
  SIM.finalVertical(ac, 0); ac.gs = ac.tSpd;                       // start at the profile speed for that distance
  ac.scratch = (ac.appr === 'ILS' ? 'I' : 'V') + (rwy.endsWith('L') ? 'L' : 'R');
  SIM.deconflictAmbient();                                       // Approach moves any overflight out of its way
  return ac;
};
SIM.routeLen = path => { let l = 0; for (let i = 1; i < path.length; i++) l += U.dist(path[i - 1].x, path[i - 1].y, path[i].x, path[i].y) + (path[i].cross ? 4000 : 0); return l; };
SIM.bestHold = (gate, rwy) => { let best = null, bl = Infinity; for (const h of D.DEP_HOLDS[rwy]) { const l = SIM.routeLen([D.NODES[gate], ...D.route(gate, h)]); if (l < bl) { bl = l; best = h; } } return best; };
SIM.depAssign = (ti, rules, rwy, brg) => {
  const west = brg >= 180, north = SIM.ops.name === 'NORTH';
  if (rwy === '28') return ti.cat !== 'J' && brg >= 270 ? { hdg: 310, alt: 1600, sec: 'P' } : { hdg: 270, alt: 3000, sec: 'P' };
  if (rwy === '10') return ti.cat !== 'J' && brg < 90 ? { hdg: 60, alt: 1600, sec: 'L' } : { hdg: 90, alt: 3000, sec: 'L' };
  if (rules === 'VFR') return west ? { hdg: 310, alt: 1600, sec: 'P' } : { hdg: 60, alt: 1600, sec: 'L' };
  if (ti.cat === 'J') return { hdg: rwy === '19R' ? 205 : rwy === '19L' ? 215 : 5, alt: 6000, sec: brg < 180 ? 'B' : 'D' };
  if (north) return west ? { hdg: 340, alt: 3000, sec: 'P' } : { hdg: 25, alt: 3000, sec: 'L' };
  return west && brg > 260 ? { hdg: 310, alt: 1600, sec: 'P' } : { hdg: 185, alt: 3000, sec: 'G' };
};
SIM.placeAtHold = (ac) => {
  const n = D.NODES[ac.holdNode], r = D.RWY[ac.depRwy];
  ac.x = n.x; ac.y = n.y; ac.hdg = U.brg(n.x, n.y, r.thr.x, r.thr.y); ac.phase = 'hold'; ac.holdT = SIM.t; ac.f.callAt = SIM.t + U.rand(2, 6);
  ac.path = []; ac.lastNode = ac.holdNode; ac.resv = null; ac.resvEdge = null; ac.waitOn = null;
};
/* Free spot at the hold-short line? (spawning a departure already holding) */
SIM.holdFree = node => !SIM.acs.some(o => !o.dead && !o.air && U.dist(o.x, o.y, D.NODES[node].x, D.NODES[node].y) < 500);
SIM.gateFree = (gate, except) => { const g = D.NODES[gate]; return !SIM.acs.some(o => o !== except && !o.dead && !o.air && ((o.gate === gate && (o.phase === 'push' || o.taxiFor === 'in')) || U.dist(o.x, o.y, g.x, g.y) < 300)); };
SIM.pickGate = list => { const free = list.filter(g => SIM.gateFree(g)); return free.length ? U.pick(free) : null; };
SIM.spawnDeparture = (opts = {}) => {
  const al = U.wpick(D.AIRLINES), type = U.pick(al.fleet), ti = D.TYPES[type];
  const rwy = ti.cat === 'J' ? SIM.ops.dep : SIM.ops.depT;
  const gate = opts.atHold ? U.pick(D.GATES[al.gates]) : SIM.pickGate(D.GATES[al.gates]);
  if (!gate) return null;
  const holdNode = SIM.bestHold(gate, rwy);
  if (opts.atHold && !SIM.holdFree(holdNode)) return null;
  const { cs, num } = SIM.mkCallsign(al), dest = U.pick(al.dests);
  const brg = D.DEST_BRG[dest] ?? 0, asg = SIM.depAssign(ti, 'IFR', rwy, brg);
  const ac = SIM.newAc({
    cs, tel: al.tel, num, ga: false, al: al.icao, type, rules: 'IFR', dep: 'KTPA', dest, route: D.depRoute(brg, ti.cat, dest), cruise: U.pick([280, 330, 350, 370, 390]) * 100,
    kind: 'dep', depRwy: rwy, depHdg: asg.hdg, depAlt: asg.alt, depSec: asg.sec, holdNode, gate, scratch: U.pad(asg.hdg, 3),
  });
  if (opts.atHold) SIM.placeAtHold(ac);
  else SIM.startPush(ac, gate);
  return ac;
};
/* Pushback from the gate, engine start, then taxi with Ground */
SIM.startPush = (ac, gate) => {
  const n = D.NODES[gate]; ac.path = D.route(gate, ac.holdNode); ac.taxiFor = 'dep'; ac.lastNode = gate;
  const t = ac.path[0] || n, d = U.dist(n.x, n.y, t.x, t.y) || 1;
  ac.x = n.x; ac.y = n.y; ac.hdg = U.brg(t.x, t.y, n.x, n.y);          // nose in to the gate
  ac.pushTo = { x: n.x + (t.x - n.x) / d * Math.min(220, d * 0.7), y: n.y + (t.y - n.y) / d * Math.min(220, d * 0.7) };
  ac.pushTurn = U.chance(0.5) ? 1 : -1; ac.pushHdg0 = ac.hdg;
  ac.phase = 'push'; ac.pushT = SIM.t + U.rand(0, 25);
};
SIM.push = (ac, dt) => {
  if (SIM.t < ac.pushT) { ac.gs = 0; return; }
  if (ac.pushTo && !ac.pushing) {
    // Ground won't approve a pushback into taxiing traffic
    const tn = ac.path[0] || ac;
    const traffic = SIM.acs.some(o => o !== ac && !o.dead && !o.air && o.gs > 1 && (U.dist(o.x, o.y, tn.x, tn.y) < 900 || U.dist(o.x, o.y, ac.pushTo.x, ac.pushTo.y) < 600));
    if (traffic) { ac.pushT = SIM.t + 6; return; }
    ac.pushing = true;
  }
  if (ac.pushTo) {
    const d = U.dist(ac.x, ac.y, ac.pushTo.x, ac.pushTo.y), step = 3 * U.KT * dt;
    ac.gs = 3;
    if (d <= step) { ac.x = ac.pushTo.x; ac.y = ac.pushTo.y; ac.pushTo = null; ac.startT = SIM.t + U.rand(25, 50); ac.gs = 0; return; }
    ac.x += (ac.pushTo.x - ac.x) / d * step; ac.y += (ac.pushTo.y - ac.y) / d * step;
    ac.hdg = U.n360(ac.hdg + ac.pushTurn * 90 * step / 220);            // tail swings as it pushes
    return;
  }
  ac.gs = 0;
  if (SIM.t >= ac.startT) {                                            // engines started: Ground issues the taxi route
    const p = SIM.routeAvoid(ac.gate, ac.holdNode, ac);
    if (p.length) ac.path = p;
    ac.phase = 'taxi';
  }
};
SIM.gaType = () => U.pick(['C172', 'C172', 'C172', 'PA28', 'PA28', 'SR22', 'C182', 'BE36', 'DA40', 'PA34']);
SIM.vfrDepRwy = () => (SIM.cfg.r1028 && U.chance(0.45)) ? SIM.rwyInUse('1028') : SIM.ops.vfr;
SIM.gaCount = () => SIM.acs.filter(a => a.ga && !a.dead && a.kind !== 'amb').length;
SIM.spawnVfrDep = (opts = {}) => {
  if (SIM.gaCount() >= SIM.R.ga) return null;
  const type = SIM.gaType(), ti = D.TYPES[type], rwy = SIM.vfrDepRwy(), pattern = U.chance(0.4);
  const brg = U.randi(0, 359), asg = SIM.depAssign(ti, 'VFR', rwy, brg), gate = opts.atHold ? U.pick(D.GATES.FBO) : SIM.pickGate(D.GATES.FBO);
  if (!gate) return null;
  const holdNode = SIM.bestHold(gate, rwy);
  if (opts.atHold && !SIM.holdFree(holdNode)) return null;
  const ac = SIM.newAc(SIM.mkGA(type, {
    kind: 'vfrdep', depRwy: rwy, depHdg: pattern ? Math.round(D.RWY[rwy].magHdg) : asg.hdg, depAlt: pattern ? D.ELEV + ti.patAlt : asg.alt, depSec: asg.sec,
    holdNode, gate, wantsPattern: pattern, circuits: pattern ? U.randi(2, 4) : 0, vfrDir: brg, scratch: pattern ? 'LCL' : 'VFR',
    route: pattern ? 'VFR LOCAL' : 'VFR ' + PH.dirWord(brg).replace('bound', '').toUpperCase(), cruise: pattern ? 1000 : U.pick([2500, 3500, 4500]),
  }));
  if (opts.atHold) SIM.placeAtHold(ac);
  else { const n = D.NODES[gate]; ac.x = n.x; ac.y = n.y; ac.lastNode = gate; ac.path = SIM.routeAvoid(gate, ac.holdNode, ac); ac.phase = 'taxi'; ac.taxiFor = 'dep'; }
  return ac;
};
/* Will a new track at (x,y) on hdg/gs/alt pass close to anyone in the next few minutes? */
SIM.trackConflict = (x, y, hdg, gs, alt, minNm = 4, minFt = 1000, except = null, only = null) => {
  const vx = Math.sin(U.rad(hdg)) * gs, vy = Math.cos(U.rad(hdg)) * gs;
  for (const o of SIM.acs) {
    if (o.dead || !o.air || o === except || (only && o.kind !== only)) continue;
    const oh = o.nav.mode === 'final' ? D.RWY[o.nav.rwy].trueHdg : o.hdg;
    const ox = Math.sin(U.rad(oh)) * o.gs, oy = Math.cos(U.rad(oh)) * o.gs;
    for (let tm = 0; tm <= 480; tm += 20) {                  // seconds ahead
      const ax = x + vx * U.KT * tm, ay = y + vy * U.KT * tm, bx = o.x + ox * U.KT * tm, by = o.y + oy * U.KT * tm;
      const oa = o.nav.mode === 'final' ? Math.max(D.ELEV, o.alt - 0.0524 * o.gs * U.KT * tm) : o.alt;
      const vert = Math.min(Math.abs(alt - oa), o.nav.mode === 'final' ? 1e9 : Math.abs(alt - (o.tAlt ?? o.alt)));   // where it is and where it's going
      if (U.dist(ax, ay, bx, by) < minNm * U.NM && vert < minFt) return true;
    }
  }
  return false;
};
SIM.spawnVfrIn = () => {
  if (SIM.gaCount() >= SIM.R.ga) return null;
  let pt, x, y, b;
  for (let k = 0; k < 6; k++) {
    pt = U.pick(D.VFR_PTS); b = U.brg(0, 0, pt.x, pt.y);
    x = pt.x + Math.sin(U.rad(b)) * 1.6 * U.NM; y = pt.y + Math.cos(U.rad(b)) * 1.6 * U.NM;
    if (!SIM.trackConflict(x, y, U.brg(x, y, pt.x, pt.y), 105, 1600, 2.5, 700)) break;
    if (k === 5) return null;
  }
  const type = SIM.gaType(), wantsTG = U.chance(0.3);
  const ac = SIM.newAc(SIM.mkGA(type, {
    kind: 'vfrin', x, y, alt: 1600, hdg: U.brg(x, y, pt.x, pt.y), gs: 105, tSpd: 105, tAlt: 1600, air: true, phase: 'vfrin', rp: pt,
    arrRwy: SIM.ops.vfr, gate: U.pick(D.GATES.FBO), circuits: wantsTG ? U.randi(2, 3) : 1, wantsTG, dep: U.pick(['KPIE', 'KLAL', 'KSRQ', 'KBKV', 'KZPH', 'KVDF', 'X39']), scratch: 'V' + SIM.ops.vfr.replace(/^0/, ''),
  }));
  ac.nav = { mode: 'route', wps: [{ x: pt.x, y: pt.y, leg: 'rp' }] }; ac.f.callAt = SIM.t + U.rand(1, 5);
  ac.route = 'VFR'; return ac;
};
SIM.spawnVfrPattern = () => {
  const type = U.pick(['C172', 'PA28', 'C172']), ti = D.TYPES[type], rwy = SIM.ops.vfr, side = SIM.defSide(rwy);
  const r = D.RWY[rwy], d = r.dir, s = side === 'R' ? { x: d.y, y: -d.x } : { x: -d.y, y: d.x }, off = ti.patOff * U.NM, a = r.len / 2 + 2500;
  const ac = SIM.newAc(SIM.mkGA(type, {
    kind: 'pat', x: r.thr.x + d.x * a + s.x * off, y: r.thr.y + d.y * a + s.y * off, alt: D.ELEV + ti.patAlt, tAlt: D.ELEV + ti.patAlt, hdg: U.n360(r.trueHdg + 180),
    gs: 90, tSpd: 90, air: true, phase: 'pattern', arrRwy: rwy, patSide: side, gate: 'FBO1', circuits: U.randi(2, 4), wantsTG: true, onFreq: true, estab: true, scratch: 'LCL', route: 'VFR LOCAL', cruise: 1000,
  }));
  ac.nav = { mode: 'route', wps: SIM.patternWps(ac, rwy, side, 'closed').slice(2) };
  return ac;
};
/* Overflights / Bay transitions: VFR hemispheric altitudes, spaced well apart from everyone else */
SIM.spawnAmbient = () => {
  for (let k = 0; k < 10; k++) {
    const bridge = U.chance(0.4), type = U.pick(['C172', 'PA28', 'SR22', 'BE36', 'C182']);
    let x, y, hdg, alt, owner = null, sq = '1200';
    const gs = U.randi(95, 140);
    if (bridge) {
      const east = U.chance(0.5); x = (east ? -13 : 13) * U.NM; y = D.RWY['10'].thr.y + U.rand(-1500, 1500); hdg = east ? 90 : 270; alt = east ? 2500 : 3500; owner = east ? 'P' : 'L'; sq = SIM.squawk();
    } else {
      const a = U.rand(0, 360), r = 14 * U.NM; x = Math.sin(U.rad(a)) * r; y = Math.cos(U.rad(a)) * r;
      hdg = U.n360(a + 180 + (U.chance(0.5) ? 1 : -1) * U.rand(35, 60));
      // VFR cruising altitudes (14 CFR 91.159): east odd thousands + 500, west even + 500; low locals below 1,500
      const mag = D.toMag(hdg), east = mag < 180;
      alt = U.chance(0.25) ? U.pick([1100, 1300, 1500]) : (east ? U.pick([3500, 5500]) : U.pick([2500, 4500, 6500]));
    }
    // keep overflights clear of each other and of the airport traffic (4 NM / 1,000 ft for the next 8 minutes)
    if (SIM.trackConflict(x, y, hdg, gs, alt)) continue;
    const ac = SIM.newAc(SIM.mkGA(type, { kind: 'amb', x, y, hdg, alt, tAlt: alt, gs, air: true, phase: 'over', owner, sq }));
    ac.tSpd = ac.gs; ac.nav = { mode: 'hdg', hdg }; ac.assoc = !!owner; return ac;
  }
  return null;
};
/* Approach keeps overflights apart from arrivals and each other: move a conflicting overflight 1,000 ft */
SIM.deconflictAmbient = () => {
  for (const a of SIM.acs) {
    if (a.dead || a.kind !== 'amb' || a.f.moved > 1) continue;
    if (!SIM.trackConflict(a.x, a.y, a.hdg, a.gs, a.tAlt, 3.5, 1000, a)) continue;
    for (const d of [1000, -1000, 2000]) {
      const alt = a.tAlt + d;
      if (alt < 1500 || alt > 7500) continue;
      const via = []; for (let v = a.alt; Math.abs(v - alt) > 250; v += Math.sign(alt - v) * 500) via.push(v);   // clear through the climb or descent too
      if (![...via, alt].some(v => SIM.trackConflict(a.x, a.y, a.hdg, a.gs, v, 3.5, 1000, a))) { a.tAlt = alt; a.f.moved = (a.f.moved || 0) + 1; break; }
    }
  }
};
SIM.seed = () => {
  const c = SIM.cfg, R = SIM.R;
  if (c.ifr) {
    SIM.spawnArrival(5.2, { force: true, checkIn: 99 });
    if (c.density !== 'light') SIM.spawnArrival(12, { force: true });
    SIM.spawnDeparture({ atHold: true });
    SIM.spawnDeparture();
  }
  if (c.vfr) {
    SIM.spawnVfrPattern(); SIM.spawnVfrIn();
    if (c.mix === 'vfr') { SIM.spawnVfrDep({ atHold: true }); SIM.spawnVfrDep(); }
  }
  if (c.vfr) for (let i = 0; i < Math.ceil(R.amb / 2); i++) SIM.spawnAmbient();
  const t = SIM.t;
  SIM.next = { arr: t + 3600 / R.arr * U.rand(0.5, 0.9), dep: t + 3600 / R.dep * U.rand(0.4, 0.8), vfrIn: t + R.vfrIn * U.rand(0.4, 0.8), vfrDep: t + R.vfrDep * U.rand(0.3, 0.6), amb: t + 60 };
};
SIM.spawner = () => {
  const n = SIM.next, R = SIM.R, t = SIM.t, c = SIM.cfg;
  // IFR: arrivals come off Final at the hourly rate (retry every 10 s while the spacing isn't there)
  if (c.ifr && t >= n.arr) { const a = SIM.spawnArrival(13); n.arr = t + (a ? 3600 / R.arr * U.rand(0.75, 1.25) : 10); }
  if (c.ifr && t >= n.dep) {
    const q = SIM.acs.filter(a => a.kind === 'dep' && !a.air && !a.dead).length;
    const d = q < R.q ? SIM.spawnDeparture() : null;
    n.dep = t + (d ? 3600 / R.dep * U.rand(0.7, 1.3) : 15);
  }
  if (c.vfr && t >= n.vfrIn) { const a = SIM.spawnVfrIn(); n.vfrIn = t + (a ? R.vfrIn * U.rand(0.7, 1.3) : 30); }
  if (c.vfr && t >= n.vfrDep) { const a = SIM.spawnVfrDep(); n.vfrDep = t + (a ? R.vfrDep * U.rand(0.7, 1.3) : 30); }
  if (c.vfr && t >= n.amb) { if (SIM.acs.filter(a => a.kind === 'amb').length < R.amb) SIM.spawnAmbient(); n.amb = t + U.rand(90, 180); }
};

/* ---------- radio ---------- */
SIM.pilotSay = (ac, phr, delay = 0, opt = {}) => { SIM.radio.push({ at: SIM.t + delay, q: SIM.t, ac, phr, opt }); };
SIM.atcSay = (ac, phr) => {
  SIM.log('atc', phr.t, ac);
  if (ac) { ac.awaiting = null; ac.f.repeated = false; ac.estab = true; ac.lastAtcT = SIM.t; }
  SIM.radioBusy = Math.max(SIM.radioBusy, SIM.t + 0.6 + phr.t.length * 0.03);
};
SIM.radioTick = () => {
  if (!SIM.radio.length) return;
  // one transmitter at a time: wait for the frequency (and any spoken audio / your PTT) to be clear
  if (SIM.t < SIM.radioBusy) return;
  if (typeof VOICE !== 'undefined' && VOICE.busy()) return;
  // readbacks go first, then the oldest pending call
  let i = SIM.radio.findIndex(m => m.opt.rb && m.at <= SIM.t);
  if (i < 0) {
    let best = Infinity;
    SIM.radio.forEach((m, k) => { if (m.at <= SIM.t && m.at < best) { best = m.at; i = k; } });
  }
  if (i < 0) return;
  const m = SIM.radio.splice(i, 1)[0];
  if (m.ac && (m.ac.dead || (!m.ac.onFreq && !m.opt.force))) return;
  if (m.ac && m.opt.awaiting && m.ac.lastAtcT != null && m.ac.lastAtcT > m.q) return; // controller already talked to them
  SIM.log('pilot', m.phr.t, m.ac);
  if (typeof VOICE !== 'undefined') VOICE.speak(m.phr.s, m.ac);
  SIM.radioBusy = SIM.t + 0.8 + m.phr.t.length * 0.06;   // ~150 words a minute, then a short gap
  if (m.opt.awaiting && m.ac) { m.ac.awaiting = SIM.t; m.ac.lastCall = m.phr; }
  if (m.opt.then) m.opt.then();
};

/* ---------- pilot-initiated transmissions ---------- */
const sideWord = s => s === 'R' ? 'right' : 'left';
SIM.msgArrCheckin = (ac, dnm) => {
  const cs = SIM.csPhr(ac, false), n = Math.max(2, Math.round(dnm)), rw = PH.rwyBare(ac.arrRwy);
  const ap = ac.appr === 'ILS' ? PH.P('ILS', 'I L S') : PH.P('visual');
  const aw = PH.ALPHA[SIM.wx.atis], atis = PH.P(`information ${aw[0].toUpperCase() + aw.slice(1)}`, `information ${aw}`);
  switch (U.randi(0, 3)) {
    case 0: return PH.join([PH.P('Tampa Tower'), cs, PH.P(`${n} mile final ${ap.t} runway ${rw.t}`, `${PH.words(n)} mile final ${ap.s} runway ${rw.s}`)]);
    case 1: return PH.join([PH.P('Tampa Tower'), cs, PH.P(`with you on the ${ap.t} ${rw.t}`, `with you on the ${ap.s} ${rw.s}`)]);
    case 2: return PH.join([PH.P('Tampa Tower'), cs, PH.P(`${ap.t} runway ${rw.t}, with ${atis.t}`, `${ap.s} runway ${rw.s}, with ${atis.s}`)]);
    default: return PH.join([PH.P('Tower'), cs, PH.P(`${ap.t} ${rw.t}`, `${ap.s} ${rw.s}`)]);
  }
};
SIM.msgReady = ac => {
  const cs = SIM.csPhr(ac, false), rw = PH.rwyBare(ac.depRwy), tw = D.HOLD_NAME[ac.holdNode] || '';
  const parts = [PH.P('Tampa Tower'), cs, PH.P(`holding short runway ${rw.t} at ${tw}`, `holding short runway ${rw.s} at ${PH.digits(tw)}`), PH.P('ready for departure')];
  if (ac.rules === 'VFR') parts.push(ac.wantsPattern ? PH.P('request closed traffic') : PH.P(`VFR ${PH.dirWord(ac.vfrDir)}`));
  return PH.join(parts);
};
SIM.msgVfrIn = ac => {
  const cs = SIM.csPhr(ac, false), a = PH.alt(Math.round(ac.alt / 100) * 100);
  return PH.join([PH.P('Tampa Tower'), cs, PH.P(`over ${ac.rp.name}`), a, PH.P(ac.wantsTG ? 'inbound for touch and goes' : 'inbound full stop'),
    PH.P(`with ${PH.ALPHA[SIM.wx.atis][0].toUpperCase() + PH.ALPHA[SIM.wx.atis].slice(1)}`, `with ${PH.ALPHA[SIM.wx.atis]}`)]);
};
SIM.msgDownwind = ac => {
  const cs = SIM.csPhr(ac, true), rw = PH.rwyBare(ac.arrRwy), last = (ac.circuits || 1) <= 1;
  return PH.join([cs, PH.P(`midfield ${sideWord(ac.patSide)} downwind runway ${rw.t}`, `midfield ${sideWord(ac.patSide)} downwind runway ${rw.s}`), PH.P(last ? 'full stop' : 'touch and go')]);
};
SIM.calls = ac => {
  const f = ac.f;
  if (ac.kind === 'arr' && ac.phase === 'final' && !ac.onFreq && !f.checked) {
    const dnm = -SIM.along(ac, ac.nav.rwy) / U.NM;
    if (dnm <= ac.checkInNm) { f.checked = true; ac.onFreq = true; SIM.pilotSay(ac, SIM.msgArrCheckin(ac, dnm), 0, { awaiting: true }); }
  }
  if (ac.phase === 'hold' && !f.called && SIM.t >= f.callAt) { f.called = true; ac.onFreq = true; ac.holdT = SIM.t; SIM.pilotSay(ac, SIM.msgReady(ac), 0, { awaiting: true }); }
  if (ac.phase === 'vfrin' && !f.called && SIM.t >= f.callAt) { f.called = true; ac.onFreq = true; SIM.pilotSay(ac, SIM.msgVfrIn(ac), 0, { awaiting: true }); }
  if (ac.awaiting != null && ac.onFreq && SIM.t - ac.awaiting > 45 && !f.repeated && ac.lastCall) {
    f.repeated = true; SIM.score -= 2; SIM.pilotSay(ac, ac.lastCall, 0, { awaiting: true });
  }
};

/* ---------- per-aircraft update ---------- */
SIM.update = (ac, dt) => {
  if (ac.yielding && !ac.air) { SIM.yieldTick(ac, dt); SIM.calls(ac); return; }
  switch (ac.phase) {
    case 'push': SIM.push(ac, dt); break;
    case 'taxi': SIM.taxi(ac, dt); break;
    case 'hold': ac.gs = 0; break;
    case 'lineup': SIM.lineup(ac, dt); break;
    case 'luaw': SIM.luawTick(ac); break;
    case 'roll': SIM.roll(ac, dt); break;
    case 'tgroll': SIM.tgroll(ac, dt); break;
    case 'rollout': SIM.rollout(ac, dt); break;
    case 'exit': SIM.exitMove(ac, dt); break;
    case 'clear': SIM.clearTick(ac); break;
    default: if (ac.air) SIM.fly(ac, dt);
  }
  SIM.calls(ac);
};

/* ground: the AI ground controller keeps taxiing aircraft apart.
   - in-trail spacing behind anything in front of the nose
   - an intersection (node) is reserved by the first aircraft to approach it; others hold short of it
   - a taxiway segment is one-way while someone is on it (no head-on meetings)
   - routes are planned away from segments other aircraft are using in the opposite direction
   - if two aircraft still lock up, the lower-priority one pulls over until the other has passed */
SIM.GND = new Set(['push', 'taxi', 'hold', 'lineup', 'luaw', 'exit', 'clear']);
SIM.gndTraffic = ac => SIM.acs.filter(o => o !== ac && !o.dead && !o.air && SIM.GND.has(o.phase) && !o.yielding);
SIM.edgeOf = o => (o.phase === 'taxi' && !o.yielding && o.lastNode && o.path.length && o.path[0].node) ? o.lastNode + '>' + o.path[0].node : null;
const revEdge = e => e ? e.split('>').reverse().join('>') : null;
SIM.sepNeed = (a, b) => (a.ti.cat === 'P' && b.ti.cat === 'P') ? 190 : (a.ti.cat === 'P' || b.ti.cat === 'P') ? 270 : 340;
SIM.gndWait = (ac, p) => {
  const hx = Math.sin(U.rad(ac.hdg)), hy = Math.cos(U.rad(ac.hdg));
  const next = ac.path[1], dP = U.dist(ac.x, ac.y, p.x, p.y);
  const myEdge = SIM.edgeOf(ac), myNext = p.node && next && next.node ? p.node + '>' + next.node : null;
  const near = p.node && dP < 460 && ac.resv !== p.node;
  for (const o of SIM.gndTraffic(ac)) {
    if (o.phase === 'exit' && o.gs < 1) continue;                                                    // stopped at the hold line, clear of the taxiway
    if ((o.phase === 'lineup' || o.phase === 'luaw') && p.node && o.holdNode === p.node && U.dist(o.x, o.y, p.x, p.y) < 650 && dP < 700) return o;   // hold line still being vacated
    const rx = o.x - ac.x, ry = o.y - ac.y, ahead = rx * hx + ry * hy, lat = Math.abs(rx * hy - ry * hx);
    if (ahead > 0 && ahead < SIM.sepNeed(ac, o) + ac.gs * U.KT * 2.5 && lat < 150) return o;     // in trail / in front
    if (Math.hypot(rx, ry) < SIM.sepNeed(ac, o) * 0.6 && ahead > -40) return o;                // anything right alongside
    const oe = SIM.edgeOf(o);
    if (myEdge && oe === revEdge(myEdge) && ahead > 0) return o;                               // head-on on this segment
    if (near) {
      if (myNext && (oe === revEdge(myNext) || o.resvEdge === revEdge(myNext))) return o;    // segment ahead is in use the other way
      if (o.resv === p.node) return o;                                                        // intersection reserved
      if (U.dist(o.x, o.y, p.x, p.y) < 330 && ahead > -80 && oe !== myNext) return o;         // intersection occupied
    }
  }
  if (near) { ac.resv = p.node; ac.resvEdge = myNext; }
  return null;
};
SIM.waitCycle = ac => { const seen = [ac]; let o = ac.waitOn; for (let i = 0; i < 6 && o; i++) { if (o === ac) return seen; if (seen.includes(o)) return null; seen.push(o); o = o.waitOn; } return null; };
SIM.gndHold = (ac, w, dt) => {
  ac.waitOn = w; ac.waitT = (ac.waitT || 0) + dt;
  if (ac.gs > 0) { ac.gs = Math.max(0, ac.gs - 6 * dt); SIM.fwd(ac, dt); }
  if (ac.waitT > 6) {
    const cyc = SIM.waitCycle(ac);
    if ((cyc && ac === cyc.reduce((m, o) => (o.waitT > 6 && o.id > m.id ? o : m), ac)) || ac.waitT > 150) SIM.startYield(ac);
  }
};
SIM.startYield = (ac, from) => {
  const hx = Math.sin(U.rad(ac.hdg)), hy = Math.cos(U.rad(ac.hdg)), others = SIM.gndTraffic(ac);
  const cands = [1, -1].map(s => ({ x: ac.x + hy * 240 * s + hx * 60, y: ac.y - hx * 240 * s + hy * 60 }));
  const room = c => Math.min(9999, ...others.map(o => U.dist(o.x, o.y, c.x, c.y)));
  const away = c => from ? U.dist(c.x, c.y, from.x, from.y) : 0;
  const to = room(cands[0]) + away(cands[0]) >= room(cands[1]) + away(cands[1]) ? cands[0] : cands[1];
  ac.yielding = { to, t: SIM.t, out: false, clearT: 0 };
  ac.resv = null; ac.resvEdge = null; ac.waitOn = null; ac.waitT = 0;
};
SIM.yieldTick = (ac, dt) => {
  const y = ac.yielding;
  if (!y.out) { if (SIM.steer(ac, y.to, dt, 5)) { y.out = true; ac.gs = 0; } return; }   // pull over onto the shoulder / apron
  ac.gs = 0;
  const busy = SIM.gndTraffic(ac).some(o => U.dist(o.x, o.y, ac.x, ac.y) < 650 && o.gs > 0.5);
  y.clearT = busy ? 0 : y.clearT + dt;
  if (y.clearT > 4 || SIM.t - y.t > 120) ac.yielding = null;          // back onto the taxiway
};
/* Plan a taxi route away from segments others are using the other way, and away from parked aircraft */
SIM.routeAvoid = (from, to, ac) => {
  const pen = {};
  for (const o of SIM.acs) {
    if (o === ac || o.dead || o.air || !SIM.GND.has(o.phase)) continue;
    const nodes = [o.lastNode, ...(o.path || []).map(q => q.node)].filter(Boolean);
    for (let i = 1; i < nodes.length; i++) { const k = nodes[i] + '>' + nodes[i - 1]; pen[k] = (pen[k] || 0) + 8000; }
    if (o.phase === 'hold' || o.phase === 'clear' || o.phase === 'push' || o.phase === 'exit') {
      for (const id in D.NODES) {
        if (id === to || id === from) continue;
        const n = D.NODES[id];
        if (U.dist(o.x, o.y, n.x, n.y) < 260) for (const e of D.ADJ[id] || []) { const k = e.to + '>' + id; pen[k] = (pen[k] || 0) + 6000; }
      }
    }
  }
  const r = D.route(from, to, pen);
  return r.length ? r : D.route(from, to);
};
SIM.taxi = (ac, dt) => {
  if (ac.yielding) return SIM.yieldTick(ac, dt);
  if (!ac.path.length) return SIM.taxiDone(ac);
  const p = ac.path[0];
  if (p.cross && ac.crossing !== p) {
    if (SIM.stripActive(p.cross) && !ac.xOK[p.node]) { ac.gs = Math.max(0, ac.gs - 6 * dt); if (!ac.f.xreq) SIM.requestCrossing(ac, p); return; }
    const w = SIM.gndWait(ac, p); if (w) return SIM.gndHold(ac, w, dt);     // don't start across unless the far side is clear
    ac.crossing = p; ac.onRunway = p.cross; ac.f.xreq = false; ac.resv = p.node;   // the far side is ours until we're across
    if (SIM.stripActive(p.cross)) {
      const roll = SIM.acs.find(o => o !== ac && o.onRunway === p.cross && (o.phase === 'roll' || o.phase === 'rollout' || o.phase === 'tgroll'));
      const arr = SIM.arrivalInside(p.cross, 0.7, ac);
      if (roll || arr) SIM.violation(50, `RUNWAY INCURSION — ${ac.cs} crossing ${D.STRIP_NAME[p.cross]} at ${p.name} with ${(roll || arr).cs} ${roll ? 'on the runway' : 'on short final'}`, ac);
    }
  }
  if (ac.crossing !== p) { const w = SIM.gndWait(ac, p); if (w) return SIM.gndHold(ac, w, dt); }
  else {                                                                       // crossing a runway: keep going, others make room
    const hx = Math.sin(U.rad(ac.hdg)), hy = Math.cos(U.rad(ac.hdg));
    const b = SIM.gndTraffic(ac).find(o => { const rx = o.x - ac.x, ry = o.y - ac.y, a = rx * hx + ry * hy; return a > 0 && a < SIM.sepNeed(ac, o) + 60 && Math.abs(rx * hy - ry * hx) < 150; });
    if (b) {
      ac.gs = Math.max(0, ac.gs - 6 * dt); ac.waitOn = b; ac.waitT = (ac.waitT || 0) + dt;
      if (ac.waitT > 3 && !b.onRunway && !b.yielding && ['taxi', 'clear', 'hold', 'exit'].includes(b.phase)) SIM.startYield(b, ac);
      return;
    }
  }
  ac.waitOn = null; ac.waitT = 0;
  const k = +SIM.cfg.taxiK || 1;
  const spd = (p.name === 'ramp' ? 8 : (ac.crossing === p ? ac.ti.taxi + 4 : ac.ti.taxi)) * k;
  if (SIM.steer(ac, p, dt, spd, ac.path[1])) {
    ac.path.shift(); ac.lastNode = p.node || ac.lastNode; ac.resv = null; ac.resvEdge = null;
    if (ac.crossing === p) { ac.crossing = null; ac.onRunway = null; if (SIM.stripActive(p.cross)) SIM.log('gc', `GC: Runway ${PH.rwyT(SIM.rwyInUse(p.cross))} at ${p.name}, crossing complete.`, ac); }
  }
};
/* Ground steering: limited nosewheel turn rate, slows for corners, cuts corners slightly */
SIM.steer = (ac, p, dt, spd, next) => {
  const d = U.dist(ac.x, ac.y, p.x, p.y), b = U.brg(ac.x, ac.y, p.x, p.y), err = U.adiff(ac.hdg, b);
  let corner = 0;
  if (next) corner = Math.abs(U.adiff(b, U.brg(p.x, p.y, next.x, next.y)));
  let tgt = spd;
  if (Math.abs(err) > 50) tgt = Math.min(tgt, 5); else if (Math.abs(err) > 20) tgt = Math.min(tgt, 9);
  if (corner > 40 && d < 450) tgt = Math.min(tgt, 9 + (d / 450) * (spd - 9));
  ac.gs += U.clamp(tgt - ac.gs, -5 * dt, 2 * dt);
  const rate = U.clamp(380 / Math.max(ac.gs, 4), 5, 22);            // nosewheel steering: gentle, tighter only when slow
  ac.hdg = U.n360(ac.hdg + U.clamp(err, -rate * dt, rate * dt));
  const lead = corner > 20 ? Math.min(90, ac.gs * U.KT * 2.5) : 18;  // begin the turn a little early
  if (d <= Math.max(lead, ac.gs * U.KT * dt * 1.2)) return true;
  if (Math.abs(err) > 120 && d < 60) { ac.x = p.x; ac.y = p.y; return true; }
  SIM.fwd(ac, dt); return false;
};
SIM.taxiDone = ac => {
  if (ac.taxiFor === 'dep') { SIM.placeAtHold(ac); ac.gs = 0; return; }
  ac.dead = true;
};
SIM.requestCrossing = (ac, p) => {
  ac.f.xreq = true;
  const rw = PH.rwyT(SIM.rwyInUse(p.cross));
  const an = w => (/^[AEIO8]/i.test(w) ? 'an ' : 'a ') + w;
  const desc = ac.ga ? an(ac.ti.name.split(' ')[0]) : an(`${ac.tel} ${ac.ti.name.replace(/^Boeing /, '').replace(/^Airbus /, 'A')}`);
  const item = { id: ac.id + ':' + p.node, ac, node: p.node, strip: p.cross, at: p.name, rw, text: `Cross runway ${rw} at ${p.name} with ${desc}`, t: SIM.t };
  SIM.coord.push(item);
  SIM.log('gc', `GC: ${item.text}.`, ac);
};
SIM.approveCrossing = item => {
  item.ac.xOK[item.node] = true; SIM.coord = SIM.coord.filter(c => c !== item);
  SIM.log('atc', `LC → GC: Runway ${item.rw} at ${item.at}, cross.`, item.ac);
};
SIM.beginLineup = ac => {
  const r = D.RWY[ac.depRwy];
  ac.phase = 'lineup'; ac.onRunway = r.strip; ac.path = [{ x: r.thr.x + r.dir.x * 150, y: r.thr.y + r.dir.y * 150 }, { x: r.thr.x + r.dir.x * 420, y: r.thr.y + r.dir.y * 420 }];
};
SIM.lineup = (ac, dt) => {
  if (SIM.steer(ac, ac.path[0], dt, ac.clr === 'to' ? 16 : 10, ac.path[1])) {
    ac.path.shift();
    if (ac.path.length) return;
    ac.hdg = D.RWY[ac.depRwy].trueHdg;
    if (ac.clr === 'to') SIM.startRoll(ac); else { ac.gs = 0; ac.phase = 'luaw'; ac.luawT = SIM.t; }
  }
};
SIM.luawTick = ac => {
  ac.gs = 0;
  if (SIM.t - ac.luawT > 90 && !ac.f.luawCall) {
    ac.f.luawCall = true;
    SIM.pilotSay(ac, PH.join([PH.P('Tower'), SIM.csPhr(ac, true), PH.P(`holding in position runway ${PH.rwyT(ac.depRwy)}`, `holding in position runway ${PH.rwySp(ac.depRwy)}`)]), 0, { awaiting: true });
  }
};
SIM.startRoll = ac => {
  const r = D.RWY[ac.depRwy];
  ac.phase = 'roll'; ac.hdg = r.trueHdg; ac.rollT = SIM.t; ac.onRunway = r.strip;
  ac.rollEl = 0; ac.rotEl = 0; ac.rolling = ac.gs > 4;                 // rolling takeoff straight from the line-up
  const occ = SIM.occupants(r.strip, ac);
  if (occ.length) SIM.violation(50, `RUNWAY INCURSION — ${ac.cs} began takeoff roll on ${D.STRIP_NAME[r.strip]} with ${occ[0].cs} on the runway (JO 7110.65 3-9-6)`, ac);
  const last = SIM.lastDep[r.strip];
  if (last && SIM.t - last.t < 120 && 'ABCD'.includes(last.cwt) && last.cwt < ac.ti.cwt)
    SIM.violation(20, `WAKE TURBULENCE — ${ac.cs} (CWT ${ac.ti.cwt}) rolled ${Math.round(SIM.t - last.t)}s behind ${last.cs} (CWT ${last.cwt}); 2 minutes required`, ac);
  const arr = SIM.arrivalInside(r.strip, 1.0, ac);
  if (arr) SIM.violation(30, `${ac.cs} departed with ${arr.cs} cleared to land inside 1 NM (JO 7110.65 3-9-6)`, ac);
};
/* Takeoff roll: engines spool to takeoff thrust over a few seconds, acceleration falls off with speed,
   rotate at Vr and lift off a few seconds later (~30-35 s and ~5,000 ft for a 737, ~15 s for a C172) */
SIM.accelRoll = (ac, dt) => {
  const ti = ac.ti; ac.rollEl = (ac.rollEl || 0) + dt;
  const spool = Math.min(1, (ac.rolling ? 0.6 : 0.3) + ac.rollEl / (ac.rolling ? 3 : 5));
  ac.gs += ti.accel * spool * (1 - Math.min(0.22, ac.gs / 700)) * dt;
};
SIM.roll = (ac, dt) => {
  SIM.accelRoll(ac, dt); SIM.fwd(ac, dt);
  if (ac.gs >= ac.ti.vr) { ac.rotEl += dt; if (ac.rotEl >= (ac.ti.rot || 2.5)) SIM.liftoff(ac); }
};
SIM.liftoff = ac => {
  const r = D.RWY[ac.depRwy];
  ac.air = true; ac.f.afterTO = true; ac.clr = null; ac.depT = SIM.t; ac.vs = ac.ti.cat === 'P' ? 8 : 14; ac.trate = 0;
  ac.phase = ac.closed ? 'pattern' : 'dep';
  ac.tAlt = ac.closed ? D.ELEV + ac.ti.patAlt : ac.depAlt;
  ac.tSpd = ac.closed ? (ac.ti.patSpd || ac.ti.vcl) : ac.ti.vcl;
  ac.nav = { mode: 'hdg', hdg: r.trueHdg };
  SIM.lastDep[r.strip] = { t: SIM.t, cwt: ac.ti.cwt, cs: ac.cs };
  if (ac.closed) ac.arrRwy = ac.depRwy;
};
SIM.tgroll = (ac, dt) => {
  if (ac.rollEl == null) { ac.rollEl = 0; ac.rotEl = 0; ac.rolling = true; }
  ac.tgEl = (ac.tgEl || 0) + dt;
  if (ac.tgEl < 3) ac.gs = Math.max(ac.ti.vr - 15, ac.gs - 3 * dt); else SIM.accelRoll(ac, dt);   // flaps up, power up
  SIM.fwd(ac, dt);
  if (ac.tgEl >= 3 && ac.gs >= ac.ti.vr) { ac.rotEl += dt; if (ac.rotEl >= (ac.ti.rot || 2)) { ac.closed = true; ac.tgEl = 0; ac.rollEl = null; SIM.liftoff(ac); } }
};
SIM.touchdown = ac => {
  const r = D.RWY[ac.nav.rwy];
  ac.air = false; ac.alt = D.ELEV; ac.onRunway = r.strip; ac.hdg = r.trueHdg; ac.landRwy = r.id; ac.spdAsg = null;
  if (ac.clr === 'tg') { ac.phase = 'tgroll'; ac.tgT = SIM.t; ac.tgEl = 0; ac.rollEl = null; ac.depRwy = r.id; SIM.stats.tg++; SIM.credit(2); ac.circuits = Math.max(1, (ac.circuits || 2) - 1); ac.clr = null; return; }
  ac.phase = 'rollout'; ac.clr = null; ac.exit = SIM.chooseExit(ac, r); ac.resv = ac.exit.node;
};
/* is a taxiway intersection in use? r: radius (300 = approaching/at it, 160 = physically on it) */
SIM.nodeBusy = (node, except, r = 300) => { const n = D.NODES[node]; return SIM.acs.some(o => o !== except && !o.dead && !o.air && SIM.GND.has(o.phase) && !o.yielding && (U.dist(o.x, o.y, n.x, n.y) < r || (o.resv === node && r === 300))); };
SIM.chooseExit = (ac, r) => {
  const al0 = SIM.along(ac, r.id), v = Math.max(ac.gs, 30);
  const need = al0 + ((v + 22) / 2) * U.KT * ((v - 22) / ac.ti.decel);
  const minA = Math.max(need, ac.ti.cat === 'P' ? 900 : 3000);
  const destSide = Math.sign(SIM.crossPt(D.NODES[ac.gate], r));
  const ex = D.EXITS[r.strip].map(e => ({ ...e, along: (e.rp.x - r.thr.x) * r.dir.x + (e.rp.y - r.thr.y) * r.dir.y, side: Math.sign(SIM.crossPt(D.NODES[e.node], r)) }))
    .filter(e => e.along >= minA && e.along <= r.len + 60).sort((a, b) => a.along - b.along);
  const free = ex.filter(e => !SIM.nodeBusy(e.node, ac));                 // never exit into an occupied taxiway
  return free.find(e => e.side === destSide) || free[0] || ex.find(e => e.side === destSide) || ex[0] || { node: D.DEP_HOLDS[r.opp]?.[0] || 'J_N', name: 'end', along: r.len };
};
SIM.rollout = (ac, dt) => {
  ac.gs = Math.max(22, ac.gs - ac.ti.decel * (ac.gs > 70 ? 1.15 : 0.75) * dt);   // reversers/autobrake, then taxi speed
  SIM.fwd(ac, dt);
  const al = SIM.along(ac, ac.landRwy);
  if (al < ac.exit.along - 400 && SIM.nodeBusy(ac.exit.node, ac)) {         // exit got blocked: take the next one
    const r = D.RWY[ac.landRwy], nx = D.EXITS[r.strip].map(e => ({ ...e, along: (e.rp.x - r.thr.x) * r.dir.x + (e.rp.y - r.thr.y) * r.dir.y }))
      .filter(e => e.along > ac.exit.along && e.along <= r.len + 60 && !SIM.nodeBusy(e.node, ac)).sort((a, b) => a.along - b.along)[0];
    if (nx) { ac.exit = nx; ac.resv = nx.node; }
  }
  if (al >= ac.exit.along) { ac.phase = 'exit'; ac.path = [{ ...D.NODES[ac.exit.node] }]; }
};
SIM.exitMove = (ac, dt) => {
  const r = D.RWY[ac.landRwy], off = Math.abs(SIM.crossPt(ac, r));
  if (off > 250) {
    ac.onRunway = null;                                                       // past the hold-short line: clear of the runway
    const n = D.NODES[ac.exit.node], hx = Math.sin(U.rad(ac.hdg)), hy = Math.cos(U.rad(ac.hdg));
    const busy = SIM.acs.some(o => o !== ac && !o.dead && !o.air && SIM.GND.has(o.phase) && !o.yielding && !(o.phase === 'exit' && o.gs < 1) &&
      (U.dist(o.x, o.y, n.x, n.y) < 170 || (o.phase === 'taxi' && o.resv === ac.exit.node) || (U.dist(o.x, o.y, ac.x, ac.y) < 230 && (o.x - ac.x) * hx + (o.y - ac.y) * hy > 0)));
    if (busy) { ac.gs = Math.max(0, ac.gs - 5 * dt); return; }                // hold short of the taxiway until it's clear
  }
  if (SIM.steer(ac, ac.path[0], dt, 15)) {
    ac.path = []; ac.gs = 0; ac.onRunway = null; ac.exitNode = ac.exit.node; ac.lastNode = ac.exit.node; ac.phase = 'clear'; ac.clearT = SIM.t; ac.coastT = SIM.t;
    if (ac.f.fcGround || !ac.onFreq) SIM.startTaxiIn(ac);
  }
};
SIM.clearTick = ac => {
  ac.gs = 0;
  if (SIM.t - ac.clearT > 60 && !ac.f.clearCall) {
    ac.f.clearCall = true;
    SIM.pilotSay(ac, PH.join([PH.P('Tower'), SIM.csPhr(ac, true), PH.P(`clear of runway ${PH.rwyT(ac.landRwy)} at ${ac.exit.name}`, `clear of runway ${PH.rwySp(ac.landRwy)} at ${PH.digits(ac.exit.name)}`)]), 0, { awaiting: true });
  }
  if (SIM.t - ac.clearT > 150) { SIM.violation(5, `${ac.cs} held on tower frequency clear of the runway — transfer to ground (JO 7110.65 3-10-9)`, ac); ac.onFreq = false; SIM.startTaxiIn(ac); }
};
SIM.startTaxiIn = ac => {
  ac.onFreq = false; ac.phase = 'taxi'; ac.taxiFor = 'in'; ac.resv = null; ac.resvEdge = null;
  const grp = Object.values(D.GATES).find(g => g.includes(ac.gate));
  if (grp && !SIM.gateFree(ac.gate, ac)) { const g = grp.find(x => x !== ac.gate && SIM.gateFree(x, ac)); if (g) ac.gate = g; }
  ac.lastNode = ac.exitNode;
  ac.path = SIM.routeAvoid(ac.exitNode, ac.gate, ac);
  if (!ac.f.credited) { ac.f.credited = true; if (ac.ga) { SIM.stats.vfr++; SIM.credit(5); } else { SIM.stats.arr++; SIM.credit(10); } }
};

/* air */
SIM.fly = (ac, dt) => {
  const ti = ac.ti, nav = ac.nav;
  let tgt = ac.hdg, dir = 0;
  if (nav.mode === 'hdg') { tgt = nav.hdg; dir = nav.dir || 0; }
  else if (nav.mode === 'route') {
    const wp = nav.wps[0];
    if (!wp) { SIM.routeDone(ac); return; }
    tgt = U.brg(ac.x, ac.y, wp.x, wp.y);
    if (U.dist(ac.x, ac.y, wp.x, wp.y) < (ti.cat === 'P' ? 1300 : 3200)) { nav.wps.shift(); SIM.wpReached(ac, wp); }
  } else if (nav.mode === 'final') tgt = SIM.finalSteer(ac);
  else if (nav.mode === 'orbit') { dir = nav.dir === 'L' ? -1 : 1; tgt = ac.hdg + dir * 90; }
  let d = U.adiff(ac.hdg, tgt);
  if (dir < 0 && nav.mode !== 'orbit') d = -U.n360(ac.hdg - tgt);
  if (dir > 0 && nav.mode !== 'orbit') d = U.n360(tgt - ac.hdg);
  if (Math.abs(d) < 2 && nav.mode === 'hdg') nav.dir = 0;
  // Coordinated turn: rate = 1091·tan(bank)/TAS, bank rolled in/out at ~5°/s
  const tas = Math.max(ac.gs, 50), maxBank = ti.cat === 'P' ? 30 : 25;
  const maxRate = U.clamp(1091 * Math.tan(U.rad(maxBank)) / tas, 1.0, ti.cat === 'P' ? 6.5 : 3.5);
  const wantRate = nav.mode === 'orbit' ? dir * maxRate : U.clamp(d * 0.45, -maxRate, maxRate);
  ac.trate = ac.trate || 0;
  ac.trate += U.clamp(wantRate - ac.trate, -maxRate * 0.6 * dt, maxRate * 0.6 * dt);
  const step = ac.trate * dt;
  ac.hdg = U.n360(ac.hdg + step);
  ac.bank = Math.atan(ac.trate * tas / 1091) * 180 / Math.PI;
  if (nav.mode === 'orbit' && nav.limit) { nav.turned = (nav.turned || 0) + Math.abs(step); if (nav.turned >= nav.limit) ac.nav = ac.navSaved || { mode: 'hdg', hdg: ac.hdg }; }
  if (nav.mode === 'final') SIM.finalVertical(ac, dt);
  else {
    // vertical speed eases in and out (ft/s); climb rate tapers with altitude
    const dA = ac.tAlt - ac.alt, cr = ti.cr / 60 * (ac.alt > 4000 ? 0.75 : 1), dr = ti.dr / 60;
    const want = U.clamp(dA / 6, -dr, cr);
    ac.vs = (ac.vs || 0) + U.clamp(want - (ac.vs || 0), -6 * dt, 6 * dt);
    ac.alt += ac.vs * dt;
  }
  if (ac.phase === 'dep' && ti.cat !== 'P') ac.tSpd = ac.alt < D.ELEV + 1000 ? ti.vr + 20 : Math.min(ti.vcl, 250);
  // controller-assigned speed (S###, MAS, RNS); on final it is handled in finalVertical
  if (ac.spdAsg && ac.nav.mode !== 'final' && !(ac.phase === 'dep' && ac.alt < D.ELEV + 1000))
    ac.tSpd = ac.spdAsg === 'min' ? (ti.cat === 'P' ? (ti.patSpd || 90) : ti.vapp + 10) : ac.spdAsg;
  if (ac.spdCap) ac.tSpd = Math.min(ac.tSpd, ac.spdCap);
  const acc = ac.phase === 'dep' ? (ti.cat === 'J' ? 2.5 : 1.5) : ac.tSpd < ac.gs ? 1.2 : 1.5;
  ac.gs += U.clamp(ac.tSpd - ac.gs, -acc * dt, acc * dt);
  SIM.fwd(ac, dt);
  if (ac.kind === 'arr') SIM.approachSpacing(ac);

  if (ac.f.afterTO && ac.alt > D.ELEV + (ti.cat === 'P' ? 300 : 400)) {
    ac.f.afterTO = false;
    if (ac.phase === 'pattern') { ac.patSide = ac.patSide || SIM.defSide(ac.depRwy); ac.nav = { mode: 'route', wps: SIM.patternWps(ac, ac.depRwy, ac.patSide, 'closed').slice(1) }; }
    else { ac.nav = { mode: 'hdg', hdg: D.toTrue(ac.depHdg) }; ac.f.turned = true; }
  }
  if (ac.onRunway && (ac.alt > D.ELEV + 400 || SIM.along(ac, ac.depRwy || ac.arrRwy) > D.RWY[ac.depRwy || ac.arrRwy].len)) ac.onRunway = null;
  const dnm = SIM.distNm(ac);
  if (ac.nav.mode === 'final') SIM.finalChecks(ac);
  if (ac.phase === 'dep') {
    if (ac.onFreq) {
      if (dnm > 3.5 && !ac.f.askFreq) { ac.f.askFreq = true; SIM.pilotSay(ac, PH.join([PH.P('Tower'), SIM.csPhr(ac, true), PH.P('looking for the frequency change')]), 0, { awaiting: true }); }
      if (dnm > 6.5) { SIM.violation(10, `${ac.cs} left Tampa Tower airspace without a frequency change`, ac); ac.onFreq = false; }
    } else if (dnm > 16) ac.dead = true;
  }
  if (ac.phase === 'missed') {
    if (ac.onFreq && dnm > 5.5 && !ac.f.missPen) { ac.f.missPen = true; SIM.violation(10, `${ac.cs} missed approach not coordinated/transferred to Tampa Approach (SOP 3-7)`, ac); ac.onFreq = false; }
    if (!ac.onFreq && dnm > 8) ac.dead = true;
  }
  if (ac.phase === 'over' && dnm > 22) ac.dead = true;
  if ((ac.phase === 'pattern' || ac.phase === 'vfrin') && dnm > 14) ac.dead = true;
};
SIM.wpReached = (ac, wp) => {
  if (wp.leg === 'rp' && !ac.f.instructed) {
    ac.nav = { mode: 'orbit', dir: 'L' };
    if (!ac.f.orbitCall) { ac.f.orbitCall = true; SIM.pilotSay(ac, PH.join([SIM.csPhr(ac, ac.estab), PH.P(`orbiting over ${ac.rp.name}, awaiting instructions`)]), 1, { awaiting: true }); }
  }
  if (wp.leg === 'mid' && !ac.clr && ac.onFreq && (ac.f.reportMid || ac.phase === 'pattern')) {
    ac.f.reportMid = false; SIM.pilotSay(ac, SIM.msgDownwind(ac), 0, { awaiting: true });
  }
  if (wp.leg === 'bentry' && ac.f.reportBase) {
    ac.f.reportBase = false;
    SIM.pilotSay(ac, PH.join([SIM.csPhr(ac, true), PH.P(`${sideWord(ac.patSide)} base runway ${PH.rwyT(ac.arrRwy)}`, `${sideWord(ac.patSide)} base runway ${PH.rwySp(ac.arrRwy)}`)]), 0, { awaiting: !ac.clr });
  }
  if (wp.leg === 'dwe' && ac.f.extend) { ac.nav = { mode: 'hdg', hdg: ac.hdg }; ac.f.awaitBase = true; }
};
SIM.routeDone = ac => { ac.nav = { mode: 'final', rwy: ac.arrRwy }; ac.f.gaDone = false; ac.f.occChecked = false; };
SIM.finalSteer = ac => {
  const r = D.RWY[ac.nav.rwy], al = SIM.along(ac, r.id);
  if (al > -300) return U.n360(r.trueHdg - U.clamp(SIM.crossPt(ac, r) * 0.05, -10, 10));
  const la = ac.ti.cat === 'P' ? 2200 : 6500;
  const a = Math.min(al + la, 0);
  return U.brg(ac.x, ac.y, r.thr.x + r.dir.x * a + r.dir.x * 200, r.thr.y + r.dir.y * a + r.dir.y * 200);
};
SIM.finalVertical = (ac, dt) => {
  const r = D.RWY[ac.nav.rwy], al = SIM.along(ac, r.id), ti = ac.ti;
  const gp = D.ELEV + 50 + Math.max(0, -al) * 0.0524;
  let target = Math.min(ac.alt, gp, ac.tAlt || 99999);
  if (al > -450) target = D.ELEV;
  const rate = (ti.cat === 'P' ? 1100 : 1700) / 60;
  ac.alt += U.clamp(target - ac.alt, -rate * dt, 0);
  ac.alt = Math.max(D.ELEV, ac.alt);
  if (ti.cat === 'P') ac.tSpd = al < -1.2 * U.NM ? Math.min(ac.tSpd || 90, 95) : ti.vapp;
  else {
    const pr = APPR[SIM.cfg.appr] || APPR.std, v = ti.vapp, nm = U.NM;
    let s = al < -7 * nm ? pr.far : al < -5 * nm ? pr.mid : al < -3.5 * nm ? v + pr.near : v;
    s = Math.max(s || v, v);
    if (ac.spdAsg) s = ac.spdAsg === 'min' || al > -3.5 * nm ? v : Math.max(v, ac.spdAsg);   // assigned speed to ~4 NM, then Vapp
    ac.tSpd = s;
  }
};
SIM.finalChecks = ac => {
  const r = D.RWY[ac.nav.rwy], al = SIM.along(ac, r.id), ti = ac.ti;
  if (ac.f.report3 && al > -3 * U.NM) {
    ac.f.report3 = false;
    SIM.pilotSay(ac, PH.join([SIM.csPhr(ac, true), PH.P(`3 mile final runway ${PH.rwyT(r.id)}`, `three mile final runway ${PH.rwySp(r.id)}`)]), 0, { awaiting: !ac.clr });
  }
  const dec = ti.cat === 'P' ? 1300 : 2900;
  if (al > -dec && !ac.clr && !ac.f.gaDone) {
    SIM.violation(25, `NO LANDING CLEARANCE — ${ac.cs} went around on short final runway ${PH.rwyT(r.id)} (JO 7110.65 3-10-5)`, ac);
    return SIM.goAround(ac, true);
  }
  if (ac.clr && ac.clr !== 'low' && !ac.f.occChecked && al > -(ti.cat === 'P' ? 700 : 1400)) {
    ac.f.occChecked = true;
    const occ = SIM.occupants(r.strip, ac);
    if (occ.length) {
      SIM.violation(50, `LOSS OF RUNWAY SEPARATION — ${ac.cs} on short final ${PH.rwyT(r.id)} with ${occ[0].cs} on the runway (JO 7110.65 3-10-3)`, ac);
      return SIM.goAround(ac, true);
    }
  }
  if (ac.clr === 'low' && al > -200) { ac.clr = null; ac.f.lowDone = true; SIM.credit(2); return SIM.goAround(ac, false); }
  if (al > 0 && ac.alt <= D.ELEV + 1) return SIM.touchdown(ac);
  if (al > 4000 && ac.alt > D.ELEV + 60) SIM.goAround(ac, true);
};
SIM.goAround = (ac, pilotInit) => {
  const r = D.RWY[ac.nav.rwy || ac.arrRwy];
  ac.f.gaDone = true; ac.clr = null; ac.f.occChecked = false; ac.f.report3 = false;
  if (!ac.f.lowDone) SIM.stats.ga++;
  ac.f.lowDone = false;
  if (ac.rules === 'IFR') { ac.phase = 'missed'; ac.nav = { mode: 'hdg', hdg: r.trueHdg }; ac.tAlt = 2000; ac.tSpd = Math.round(ac.ti.vcl * 0.85); ac.scratch = 'GA'; }
  else {
    ac.phase = 'pattern'; ac.patSide = ac.patSide || SIM.defSide(r.id); ac.arrRwy = r.id;
    ac.nav = { mode: 'route', wps: SIM.patternWps(ac, r.id, ac.patSide, 'closed') }; ac.tAlt = D.ELEV + ac.ti.patAlt; ac.tSpd = ac.ti.patSpd || ac.ti.vcl;
  }
  if (pilotInit && ac.onFreq) SIM.pilotSay(ac, PH.join([PH.P('Tampa Tower'), SIM.csPhr(ac, ac.estab), PH.P('going around')]), 0.3, { awaiting: true });
};

/* ---------- periodic checks ---------- */
SIM.checks = () => {
  const air = SIM.acs.filter(a => a.air && !a.dead && a.alt > D.ELEV + 150);
  for (const a of air) a.ca = false;
  for (let i = 0; i < air.length; i++) for (let j = i + 1; j < air.length; j++) {
    const a = air[i], b = air[j];
    const d = U.dist(a.x, a.y, b.x, b.y) / U.NM, dv = Math.abs(a.alt - b.alt);
    if (d < 0.6 && dv < 500) { a.ca = b.ca = true; }
    if (d < 0.3 && dv < 300 && a.onFreq && b.onFreq) {
      const k = [a.id, b.id].sort().join('-');
      if (!SIM.nmac[k] || SIM.t - SIM.nmac[k] > 120) { SIM.nmac[k] = SIM.t; SIM.violation(50, `LOSS OF SEPARATION — ${a.cs} and ${b.cs} ${(d * 6076).toFixed(0)} ft / ${dv.toFixed(0)} ft vertical`, a); }
    }
  }
  for (const ac of SIM.acs) {
    if (ac.phase === 'hold' && ac.f.called && SIM.t - ac.holdT > 300 && !ac.f.delayPen) { ac.f.delayPen = true; SIM.violation(5, `${ac.cs} held at runway ${PH.rwyT(ac.depRwy)} for more than 5 minutes`, ac); }
  }
  for (const c of SIM.coord) if (SIM.t - c.t > 120 && !c.pen) { c.pen = true; SIM.violation(5, `Runway crossing request for ${c.ac.cs} at ${c.at} not answered`, c.ac); }
  SIM.coord = SIM.coord.filter(c => !c.ac.dead);
  if (Math.floor(SIM.t) % 10 === 0) SIM.deconflictAmbient();
};
SIM.snapshot = () => {
  SIM.t4 += 1;
  const takeHist = SIM.t4 % 4 === 0;
  for (const ac of SIM.acs) {
    if (takeHist && ac.disp) { ac.hist.unshift({ x: ac.disp.x, y: ac.disp.y }); if (ac.hist.length > 8) ac.hist.pop(); }
    ac.disp = { x: ac.x, y: ac.y, alt: ac.alt, gs: ac.gs, hdg: ac.hdg };
  }
};
/* scheduled pilot reactions */
SIM.later = (delay, fn) => { (SIM.timers = SIM.timers || []).push({ at: SIM.t + delay, fn }); };
SIM.step = dt => {
  SIM.t += dt;
  if (SIM.timers && SIM.timers.length) { const due = SIM.timers.filter(x => x.at <= SIM.t); SIM.timers = SIM.timers.filter(x => x.at > SIM.t); due.forEach(x => x.fn()); }
  for (const ac of SIM.acs) if (!ac.dead) SIM.update(ac, dt * SIM.rtK(ac));
  SIM.acs = SIM.acs.filter(a => !a.dead);
  SIM.spawner();
  SIM.radioTick();
  SIM.t1 += dt;
  if (SIM.t1 >= 1) { SIM.t1 -= 1; SIM.checks(); SIM.snapshot(); }
};
