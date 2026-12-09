'use strict';
/* ===== Controller command entry -> JO 7110.65 phraseology ===== */
const CMD = (() => {
  const RWY_RE = /^(0?1[LR]|19[LR]|10|28)$/;
  const err = code => { throw new Error(code); };
  const P = PH.P;
  const AIR_ARR = ['final', 'pattern', 'vfrin', 'missed'];
  const GND_DEP = ['hold', 'lineup', 'luaw'];

  function findAc(tok) {
    if (!tok) return null;
    tok = tok.toUpperCase();
    const live = SIM.acs.filter(a => !a.dead);
    let m = live.find(a => a.cs === tok); if (m) return m;
    if (tok.length < 2 || RWY_RE.test(tok) || /^[HLRACD]\d+$/.test(tok)) return null;
    const ends = live.filter(a => a.cs.endsWith(tok) || (a.ga && a.reg.slice(1).endsWith(tok)));
    if (ends.length === 1) return ends[0];
    const starts = live.filter(a => a.cs.startsWith(tok));
    if (starts.length === 1 && tok.length >= 4) return starts[0];
    return null;
  }
  const needFreq = ac => { if (!ac.onFreq) err('NOT ON FREQ'); };
  const rwyOf = ac => ac.nav?.rwy || ac.arrRwy;
  const cleared = (c, rwyId, what) => { c.say.push(P(`runway ${PH.rwyT(rwyId)}, ${what}`, `runway ${PH.rwySp(rwyId)}, ${what}`)); };
  const windOnce = c => { if (!c.flags.wind) { c.flags.wind = true; c.say.push(SIM.windPhr()); } };

  function trafficPhr(ac, o) {
    const b = U.brg(ac.x, ac.y, o.x, o.y), rel = U.n360(b - ac.hdg);
    let clk = Math.round(rel / 30) % 12; if (clk === 0) clk = 12;
    const nm = Math.max(1, Math.round(U.dist(ac.x, ac.y, o.x, o.y) / U.NM));
    const alt = PH.alt(Math.round(o.alt / 100) * 100);
    return PH.join([P('traffic'), PH.clock(clk), PH.miles(nm), P(PH.dirWord(o.hdg)), o.air ? alt : P('on the ground'), P(`a ${o.ti.name}`, `a ${o.ti.sp}`)]);
  }
  function posDesc(o) {
    if (o.air && o.nav.mode === 'final') { const n = Math.max(1, Math.round(-SIM.along(o, o.nav.rwy) / U.NM)); return P(`on ${n} mile final`, `on ${PH.words(n)} mile final`); }
    if (o.phase === 'pattern') return P(`on the ${sideWord(o.patSide || 'L')} downwind`);
    if (!o.air) return P('on the runway');
    return P('');
  }

  const H = {};
  /* ---- landing clearances (3-10-5) ---- */
  function landing(kind) {
    return (ac, arg, c) => {
      needFreq(ac);
      if (!AIR_ARR.includes(ac.phase) || ac.phase === 'missed') err('ILL FNCT');
      let r = arg || rwyOf(ac);
      if (!r) err('ILL RWY');
      if (r !== rwyOf(ac)) {
        if (ac.rules === 'IFR' && D.RWY[r].strip !== D.RWY[rwyOf(ac)].strip) err('ILL RWY');
        c.acts.push(() => { ac.arrRwy = r; if (ac.nav.mode === 'final') ac.nav.rwy = r; });
      }
      if (ac.phase === 'vfrin') { c.acts.push(() => { ac.f.instructed = true; ac.phase = 'pattern'; ac.arrRwy = r; ac.patSide = ac.patSide || SIM.defSide(r); ac.nav = { mode: 'route', wps: SIM.patternWps(ac, r, ac.patSide, 'straight') }; }); }
      const strip = D.RWY[r].strip;
      const lu = SIM.acs.find(o => o !== ac && (o.phase === 'luaw' || o.phase === 'lineup') && D.RWY[o.depRwy].strip === strip);
      windOnce(c);
      let k = kind;
      if (kind === 'opt') k = (ac.circuits || 1) > 1 ? 'tg' : 'land';
      const what = { land: 'cleared to land', tg: 'cleared touch-and-go', opt: 'cleared for the option', low: 'cleared low approach' }[kind];
      cleared(c, r, what);
      c.rb.push(P(`${what} ${PH.rwyT(r)}`, `${what} ${PH.rwySp(r)}`));
      c.now.push(() => { ac.clr = k; ac.f.gaDone = false; });   // pilot has the clearance as soon as it's issued
      c.acts.push(() => {
        ac.clr = k; ac.f.gaDone = false;
        if (k === 'land' && ac.wantsTG) ac.circuits = 1;
        if (lu && k !== 'low') SIM.violation(50, `Landing clearance issued to ${ac.cs} with ${lu.cs} in position on ${D.STRIP_NAME[strip]} (JO 7110.65 3-10-5, 3-9-4)`, ac);
      });
    };
  }
  H.CTL = landing('land'); H.CL = H.CTL; H.TG = landing('tg'); H.OPT = landing('opt'); H.LA = landing('low');

  /* ---- takeoff (3-9-9), LUAW (3-9-4) ---- */
  H.CTO = (ac, arg, c) => {
    needFreq(ac);
    if (!GND_DEP.includes(ac.phase)) err('ILL FNCT');
    const r = D.RWY[ac.depRwy];
    if (!c.flags.hdg && !ac.wantsPattern && Math.abs(U.adiff(r.magHdg, ac.depHdg)) > 4) {
      c.say.push(P('fly ' + PH.hdg(ac.depHdg).t, 'fly ' + PH.hdg(ac.depHdg).s)); c.rb.push(PH.hdg(ac.depHdg)); c.flags.hdg = true;
    }
    if (ac.wantsPattern && !c.flags.pattern) H.closed(ac.patSide || SIM.defSide(ac.depRwy))(ac, null, c);
    windOnce(c);
    cleared(c, ac.depRwy, 'cleared for takeoff');
    c.rb.push(P(`cleared for takeoff ${PH.rwyT(ac.depRwy)}`, `cleared for takeoff ${PH.rwySp(ac.depRwy)}`));
    c.acts.push(() => {
      ac.clr = 'to';
      if (ac.phase === 'hold') SIM.beginLineup(ac); else if (ac.phase === 'luaw') SIM.startRoll(ac);
    });
  };
  H.LUAW = (ac, arg, c) => {
    needFreq(ac);
    if (ac.phase !== 'hold') err('ILL FNCT');
    const r = D.RWY[ac.depRwy];
    cleared(c, ac.depRwy, 'line up and wait');
    // SOP 3-4A: inform the closest traffic inbound within 6 NM to the same runway
    const inb = SIM.acs.filter(o => o.air && o.nav.mode === 'final' && D.RWY[o.nav.rwy].strip === r.strip && SIM.along(o, o.nav.rwy) > -6 * U.NM && SIM.along(o, o.nav.rwy) < 0)
      .sort((a, b) => SIM.along(b, b.nav.rwy) - SIM.along(a, a.nav.rwy))[0];
    if (inb) { const n = Math.max(1, Math.round(-SIM.along(inb, inb.nav.rwy) / U.NM)); c.say.push(P(`traffic a ${inb.ti.name} ${n} mile final runway ${PH.rwyT(inb.nav.rwy)}`, `traffic a ${inb.ti.sp} ${PH.words(n)} mile final runway ${PH.rwySp(inb.nav.rwy)}`)); }
    c.rb.push(P(`line up and wait ${PH.rwyT(ac.depRwy)}`, `line up and wait ${PH.rwySp(ac.depRwy)}`));
    c.acts.push(() => { ac.clr = 'luaw'; SIM.beginLineup(ac); });
  };
  H.LU = H.LUAW;
  H.HS = (ac, arg, c) => {
    needFreq(ac);
    if (ac.phase !== 'hold') err('ILL FNCT');
    c.say.push(P(`hold short runway ${PH.rwyT(ac.depRwy)}`, `hold short runway ${PH.rwySp(ac.depRwy)}`));
    c.rb.push(P(`holding short ${PH.rwyT(ac.depRwy)}`, `holding short ${PH.rwySp(ac.depRwy)}`));
  };
  /* ---- go around (3-8-1 / SOP 3-7: maintain 2,000) ---- */
  H.GA = (ac, arg, c) => {
    needFreq(ac);
    if (!ac.air || !['final', 'pattern', 'missed'].includes(ac.phase)) err('ILL FNCT');
    const r = rwyOf(ac);
    if (ac.rules === 'IFR') {
      c.say.push(P('go around'), P('fly runway heading'), P('climb and maintain 2,000', 'climb and maintain two thousand'));
      c.rb.push(P('going around, runway heading, 2,000', 'going around, runway heading, two thousand'));
    } else {
      const s = ac.patSide || SIM.defSide(r);
      c.say.push(P('go around'), P(`make ${sideWord(s)} traffic runway ${PH.rwyT(r)}`, `make ${sideWord(s)} traffic runway ${PH.rwySp(r)}`));
      c.rb.push(P(`going around, ${sideWord(s)} traffic`));
    }
    c.acts.push(() => { if (ac.phase !== 'missed') SIM.goAround(ac, false); ac.nav = ac.rules === 'IFR' ? { mode: 'hdg', hdg: D.RWY[r].trueHdg } : ac.nav; ac.tAlt = ac.rules === 'IFR' ? 2000 : ac.tAlt; ac.f.gaIssued = true; });
  };
  /* ---- headings / altitudes ---- */
  H.heading = (ac, tok, c) => {
    needFreq(ac);
    const m = tok.match(/^([HLR])(\d{1,3})$/), h = +m[2];
    if (h < 1 || h > 360) err('ILL VALUE');
    const hp = PH.hdg(h), turn = m[1] === 'L' ? 'turn left ' : m[1] === 'R' ? 'turn right ' : 'fly ';
    if (GND_DEP.includes(ac.phase)) {
      c.say.push(P('fly ' + hp.t, 'fly ' + hp.s)); c.rb.push(hp); c.flags.hdg = true;
      c.acts.push(() => { ac.depHdg = h; ac.wantsPattern = false; ac.closed = false; });
      return;
    }
    if (!ac.air) err('ILL FNCT');
    c.say.push(P(turn + hp.t, turn + hp.s)); c.rb.push(P((m[1] === 'H' ? '' : turn) + hp.t, (m[1] === 'H' ? '' : turn) + hp.s));
    c.acts.push(() => { ac.nav = { mode: 'hdg', hdg: D.toTrue(h), dir: m[1] === 'L' ? -1 : m[1] === 'R' ? 1 : 0 }; ac.f.afterTO = false; ac.f.turned = true; if (ac.phase === 'vfrin') ac.f.instructed = true; });
  };
  H.RH = (ac, arg, c) => {
    needFreq(ac);
    c.say.push(P('fly runway heading')); c.rb.push(P('runway heading'));
    c.acts.push(() => { const r = D.RWY[ac.depRwy || rwyOf(ac)]; if (ac.air) ac.nav = { mode: 'hdg', hdg: r.trueHdg }; else { ac.depHdg = Math.round(r.magHdg); ac.wantsPattern = false; } });
    c.flags.hdg = true;
  };
  H.altitude = (ac, tok, c) => {
    needFreq(ac);
    const m = tok.match(/^([ACD])(\d{1,3})$/), a = +m[2] * 100;
    if (a < 1000 || a > 10000) err('ILL VALUE');
    const ap = PH.alt(a), cur = ac.air ? ac.alt : D.ELEV;
    const verb = a > cur + 150 ? 'climb and maintain ' : a < cur - 150 ? 'descend and maintain ' : 'maintain ';
    c.say.push(P(verb + ap.t, verb + ap.s)); c.rb.push(P(verb.replace(' and maintain', '') + ap.t, verb.replace(' and maintain', '') + ap.s));
    c.acts.push(() => { if (ac.air) ac.tAlt = a; else ac.depAlt = a; });
  };
  /* ---- frequency change (2-1-17 / 3-10-9) ---- */
  H.FC = (ac, arg, c) => {
    needFreq(ac);
    let fac, fq, after;
    if (['rollout', 'exit', 'clear', 'tgroll'].includes(ac.phase) && ac.phase !== 'tgroll') {
      fac = 'Ground'; fq = D.FREQ.GND;
      c.say.push(P(`contact Ground ${fq}`, `contact ground ${PH.digits(fq)}`));
      c.rb.push(P(`Ground ${fq}`, `ground ${PH.digits(fq)}`));
      after = () => { ac.f.fcGround = true; ac.onFreq = false; if (ac.phase === 'clear') SIM.startTaxiIn(ac); };
    } else if (ac.air && (ac.phase === 'dep')) {
      const sec = ac.depSec || 'D'; fq = D.FREQ[sec]; fac = D.SECTOR_NAME[sec];
      c.say.push(P(`contact ${fac} ${fq}`, `contact ${fac} ${PH.digits(fq)}`));
      c.rb.push(P(`${fac.replace('Tampa ', '')} ${fq}, good day`, `${fac.replace('Tampa ', '')} ${PH.digits(fq)}, good day`));
      after = () => {
        ac.onFreq = false;
        if (!ac.f.turned && !(ac.rules === 'VFR')) SIM.violation(5, `${ac.cs} transferred before established on assigned heading (SOP 3-2D)`, ac);
        else if (!ac.f.depCredit) { ac.f.depCredit = true; SIM.stats.dep++; SIM.credit(10); }
      };
    } else if (ac.air && (ac.phase === 'missed' || ac.phase === 'pattern' || ac.phase === 'vfrin' || ac.phase === 'over')) {
      fq = D.FREQ.F; fac = 'Tampa Approach';
      if (ac.rules === 'VFR') fq = SIM.distNm(ac) && ac.x < 0 ? D.FREQ.P : D.FREQ.L;
      c.say.push(P(`contact Tampa Approach ${fq}`, `contact tampa approach ${PH.digits(fq)}`));
      c.rb.push(P(`Approach ${fq}`, `approach ${PH.digits(fq)}`));
      after = () => { ac.onFreq = false; if (ac.phase !== 'missed') { ac.phase = 'dep'; ac.f.depCredit = true; ac.nav = { mode: 'hdg', hdg: ac.hdg }; } };
    } else err('ILL FNCT');
    c.acts.push(after);
  };
  /* ---- VFR pattern instructions (3-10-1, 4-8 / AIM 4-3) ---- */
  const entry = (kind, side) => (ac, arg, c) => {
    needFreq(ac);
    if (!ac.air || !['vfrin', 'pattern', 'final'].includes(ac.phase) || ac.rules !== 'VFR') err('ILL FNCT');
    const r = arg || rwyOf(ac) || SIM.ops.vfr;
    const s = side || ac.patSide || SIM.defSide(r);
    const rp = PH.rwyBare(r);
    if (kind === 'dw') { c.say.push(P(`enter ${sideWord(s)} downwind runway ${rp.t}`, `enter ${sideWord(s)} downwind runway ${rp.s}`), P('report midfield downwind')); c.rb.push(P(`${sideWord(s)} downwind ${rp.t}, report midfield`, `${sideWord(s)} downwind ${rp.s}, report midfield`)); }
    if (kind === 'base') { c.say.push(P(`enter ${sideWord(s)} base runway ${rp.t}`, `enter ${sideWord(s)} base runway ${rp.s}`), P('report base')); c.rb.push(P(`${sideWord(s)} base ${rp.t}, report base`, `${sideWord(s)} base ${rp.s}, report base`)); }
    if (kind === 'straight') { c.say.push(P(`make straight-in runway ${rp.t}`, `make straight in runway ${rp.s}`), P('report 3 mile final', 'report three mile final')); c.rb.push(P(`straight-in ${rp.t}, report 3 mile final`, `straight in ${rp.s}, report three mile final`)); }
    c.acts.push(() => {
      ac.f.instructed = true; ac.phase = 'pattern'; ac.arrRwy = r; ac.patSide = s;
      ac.tAlt = D.ELEV + ac.ti.patAlt; ac.tSpd = ac.ti.patSpd || ac.ti.vcl;
      ac.nav = { mode: 'route', wps: SIM.patternWps(ac, r, s, kind) };
      if (kind === 'dw') ac.f.reportMid = true; if (kind === 'base') ac.f.reportBase = true; if (kind === 'straight') ac.f.report3 = true;
    });
  };
  H.ELD = entry('dw', 'L'); H.ERD = entry('dw', 'R'); H.ELB = entry('base', 'L'); H.ERB = entry('base', 'R'); H.SI = entry('straight');
  H.closed = side => (ac, arg, c) => {
    needFreq(ac);
    c.flags.pattern = true;
    c.say.push(P(`make ${sideWord(side)} closed traffic`)); c.rb.push(P(`${sideWord(side)} closed traffic`));
    c.acts.push(() => {
      ac.patSide = side;
      if (!ac.air) { ac.closed = true; ac.wantsPattern = true; ac.depHdg = Math.round(D.RWY[ac.depRwy].magHdg); }
      else if (ac.phase === 'dep' || ac.phase === 'pattern') { ac.closed = true; ac.phase = 'pattern'; ac.arrRwy = ac.depRwy || ac.arrRwy; ac.nav = { mode: 'route', wps: SIM.patternWps(ac, ac.arrRwy, side, 'closed').slice(1) }; ac.tAlt = D.ELEV + ac.ti.patAlt; }
    });
  };
  H.LCT = H.closed('L'); H.RCT = H.closed('R');
  H.EXT = (ac, arg, c) => { needFreq(ac); if (ac.phase !== 'pattern') err('ILL FNCT'); c.say.push(P("extend downwind, I'll call your base")); c.rb.push(P('extend downwind')); c.acts.push(() => { ac.f.extend = true; }); };
  H.B = (ac, arg, c) => {
    needFreq(ac); if (ac.phase !== 'pattern') err('ILL FNCT');
    c.say.push(P('turn base')); c.rb.push(P('turning base'));
    c.acts.push(() => { ac.f.extend = false; ac.f.awaitBase = false; ac.nav = { mode: 'final', rwy: ac.arrRwy }; ac.f.gaDone = false; ac.f.occChecked = false; });
  };
  H.orbit = (ac, tok, c) => {
    needFreq(ac); if (!ac.air) err('ILL FNCT');
    const d = tok.endsWith('L') ? 'L' : 'R';
    c.say.push(P(`make ${sideWord(d)} 360`, `make ${sideWord(d)} three sixty`)); c.rb.push(P(`${sideWord(d)} 360`, `${sideWord(d)} three sixty`));
    c.acts.push(() => { ac.navSaved = ac.nav.mode === 'final' ? { mode: 'final', rwy: ac.nav.rwy } : JSON.parse(JSON.stringify(ac.nav)); ac.nav = { mode: 'orbit', dir: d, limit: 360 }; });
  };
  /* ---- traffic / sequencing (2-1-21, 3-10-1) ---- */
  H.TFC = (ac, arg, c) => {
    needFreq(ac);
    const o = findAc(arg); if (!o || o === ac) err('NO FLIGHT');
    c.say.push(trafficPhr(ac, o));
    const sees = U.chance(0.65);
    c.rb.push(P(sees ? 'traffic in sight' : 'looking'));
    if (!sees) c.acts.push(() => SIM.pilotSay(ac, PH.join([SIM.csPhr(ac, true), P('traffic in sight now')]), U.rand(8, 15)));
  };
  H.FOL = (ac, arg, c) => {
    needFreq(ac);
    const o = findAc(arg); if (!o || o === ac) err('NO FLIGHT');
    const r = rwyOf(ac);
    const ahead = SIM.acs.filter(x => x !== ac && x.air && x.nav.mode === 'final' && D.RWY[x.nav.rwy].strip === D.RWY[r].strip).length;
    const n = Math.max(2, ahead + 1);
    c.say.push(P(`number ${n}`, `number ${PH.words(n)}`), PH.join([P(`follow the ${o.ti.name}`, `follow the ${o.ti.sp}`), posDesc(o)], ' '));
    c.rb.push(P(`number ${n}, traffic in sight`, `number ${PH.words(n)}, traffic in sight`));
  };
  H.CONT = (ac, arg, c) => { needFreq(ac); if (!ac.air) err('ILL FNCT'); const r = rwyOf(ac); c.say.push(P(`runway ${PH.rwyT(r)}, continue`, `runway ${PH.rwySp(r)}, continue`)); c.rb.push(P('continue')); };
  H.ROG = (ac, arg, c) => { c.say.push(P('roger')); c.noRb = true; };
  H.XR = (ac, arg, c) => {
    const item = SIM.coord.find(x => x.ac === ac);
    if (!item) err('NO REQ');
    c.coordOnly = true; c.acts.push(() => SIM.approveCrossing(item));
  };
  /* "Contact me": coordinate with Final or Ground to have the aircraft switch to tower now */
  H.CM = (ac, arg, c) => {
    if (ac.onFreq) err('ON FREQ');
    const arrPre = ac.air && ac.nav.mode === 'final' && ac.kind === 'arr';
    const gnd = !ac.air && ['taxi', 'push', 'hold', 'clear'].includes(ac.phase);
    const vfrPre = ac.phase === 'vfrin';
    if (!arrPre && !gnd && !vfrPre) err('ILL TRK');
    c.coordOnly = true;
    c.acts.push(() => {
      const who = ac.air ? (ac.kind === 'arr' ? 'Final (F)' : 'Approach') : 'GC';
      SIM.log('atc', `LC → ${who}: Have ${ac.cs} contact me, ${D.FREQ.LC1}.`, ac);
      ac.f.checked = true; ac.f.called = true;
      let msg;
      const cs = SIM.csPhr(ac, false);
      if (arrPre) msg = SIM.msgArrCheckin(ac, -SIM.along(ac, ac.nav.rwy) / U.NM);
      else if (vfrPre) msg = SIM.msgVfrIn(ac);
      else if (ac.phase === 'hold') msg = SIM.msgReady(ac);
      else if (ac.taxiFor === 'dep') msg = PH.join([PH.P('Tampa Tower'), cs, PH.P(`taxiing to runway ${PH.rwyT(ac.depRwy)}`, `taxiing to runway ${PH.rwySp(ac.depRwy)}`)]);
      else msg = PH.join([PH.P('Tampa Tower'), cs, PH.P('on frequency')]);
      if (ac.phase === 'hold') ac.holdT = SIM.t;
      else if (ac.taxiFor === 'dep') ac.f.called = false;          // will still call ready at the runway
      SIM.pilotSay(ac, msg, U.rand(4, 9), { force: true, awaiting: true, then: () => { ac.onFreq = true; } });
      ac.onFreqPending = true;
    });
  };
  /* ---- speed adjustment (5-7-2) ---- */
  H.speed = (ac, tok, c) => {
    needFreq(ac); if (!ac.air) err('ILL FNCT');
    const v = +tok.slice(1), ti = ac.ti, lo = ti.cat === 'P' ? 70 : ti.vapp, hi = ti.cat === 'P' ? 140 : 250;
    if (v < lo || v > hi) err('ILL SPD');
    const verb = v < ac.gs - 3 ? 'reduce speed to' : v > ac.gs + 3 ? 'increase speed to' : 'maintain';
    const sp = PH.group(String(v));
    c.say.push(P(`${verb} ${v}${verb === 'maintain' ? ' knots' : ''}`, `${verb} ${sp}${verb === 'maintain' ? ' knots' : ''}`));
    c.rb.push(P(`${verb.replace(' speed', '')} ${v}`, `${verb.replace(' speed', '')} ${sp}`));
    c.acts.push(() => { ac.spdAsg = v; });
  };
  H.MAS = (ac, arg, c) => {
    needFreq(ac); if (!ac.air) err('ILL FNCT');
    c.say.push(P('reduce to minimum approach speed')); c.rb.push(P('minimum approach speed'));
    c.acts.push(() => { ac.spdAsg = 'min'; });
  };
  H.FAS = H.MAS;
  H.RNS = (ac, arg, c) => {
    needFreq(ac); if (!ac.air) err('ILL FNCT');
    c.say.push(P('resume normal speed')); c.rb.push(P('resume normal speed'));
    c.acts.push(() => { ac.spdAsg = null; });
  };
  H.X = (ac, arg, c) => { c.coordOnly = true; c.acts.push(() => { ac.dead = true; SIM.coord = SIM.coord.filter(x => x.ac !== ac); }); };
  H.squawk = (ac, tok, c) => { needFreq(ac); const s = tok.slice(2); c.say.push(P(`squawk ${s}`, `squawk ${PH.digits(s)}`)); c.rb.push(P(`squawk ${s}`, `squawk ${PH.digits(s)}`)); c.acts.push(() => { ac.sq = s; }); };
  H.ID = (ac, arg, c) => { needFreq(ac); c.say.push(P('ident')); c.rb.push(P('ident')); c.acts.push(() => { ac.identT = SIM.t; }); };

  const ARG_RWY = new Set(['CTL', 'CL', 'TG', 'OPT', 'LA', 'ELD', 'ERD', 'ELB', 'ERB', 'SI']);
  const ARG_AC = new Set(['TFC', 'FOL']);

  function exec(line, clickAc) {
    line = line.trim().toUpperCase();
    if (!line) { if (clickAc) UI.select(clickAc); return; }
    if (line === 'P' || line === 'PAUSE') { UI.togglePause(); return 'OK'; }
    const rm = line.match(/^\.?RATE\s+(\d+)$/); if (rm) { UI.setRate(+rm[1]); return 'OK'; }
    let toks = line.split(/\s+/);
    let ac = clickAc || findAc(toks[0]);
    if (!clickAc && ac) toks.shift();
    else if (!ac) { if (UI.sel && !UI.sel.dead && !(toks.length === 1 && /^[A-Z]{3}\d+$|^N\d/.test(toks[0]))) ac = UI.sel; else err('NO FLIGHT'); }
    UI.select(ac);
    if (!toks.length) return 'OK';
    const c = { ac, say: [], rb: [], acts: [], now: [], flags: {} };
    for (let i = 0; i < toks.length; i++) {
      const t = toks[i];
      let arg = null;
      if (ARG_RWY.has(t) && toks[i + 1] && RWY_RE.test(toks[i + 1])) { arg = D.normRwy(toks[++i]); if (!arg) err('ILL RWY'); }
      if (ARG_AC.has(t)) { arg = toks[++i]; if (!arg) err('FORMAT'); }
      if (H[t] && typeof H[t] === 'function' && t !== 'closed' && t !== 'heading' && t !== 'altitude' && t !== 'orbit' && t !== 'squawk') H[t](ac, arg, c);
      else if (/^[HLR]\d{1,3}$/.test(t)) H.heading(ac, t, c);
      else if (/^[ACD]\d{1,3}$/.test(t)) H.altitude(ac, t, c);
      else if (/^360[LR]$/.test(t)) H.orbit(ac, t, c);
      else if (/^SQ[0-7]{4}$/.test(t)) H.squawk(ac, t, c);
      else if (/^S\d{2,3}$/.test(t)) H.speed(ac, t, c);
      else err('ILL FNCT');
    }
    if (c.say.length) {
      const first = !ac.estab;
      const head = [SIM.csPhr(ac, ac.estab)];
      if (first) head.push(P('Tampa Tower'));
      const body = [...head, ...c.say];
      const tx = PH.join(body); tx.t += '.'; tx.s += '.';
      SIM.atcSay(ac, tx);
      c.now.forEach(f => f());
      if (!c.noRb) {
        const rb = PH.join([...c.rb, SIM.csPhr(ac, true)]);
        const acts = c.acts.slice();
        ac.f.rbPending = true;
        SIM.pilotSay(ac, PH.cap(rb), U.rand(1.5, 3.0), { force: true, rb: true, then: () => { SIM.later(U.rand(1, 3), () => { ac.f.rbPending = false; acts.forEach(f => f()); }); } });
      } else c.acts.forEach(f => f());
    } else c.acts.forEach(f => f());
    return 'OK';
  }

  const HELP = [
    ['Select', 'Click a target, or type the callsign / unique suffix first (e.g. "DAL8890 CTL" or "890 CTL")'],
    ['CTL [rwy]', 'Wind, runway, cleared to land  (CL also works)'],
    ['TG / OPT / LA [rwy]', 'Cleared touch-and-go / for the option / low approach'],
    ['CTO', 'Fly heading (per SOP Table 3-1), wind, runway, cleared for takeoff'],
    ['LUAW (LU)', 'Runway, line up and wait (+ traffic inside 6 NM, SOP 3-4A)'],
    ['HS', 'Hold short of the departure runway'],
    ['GA', 'Go around, fly runway heading, climb and maintain 2,000 (SOP 3-7)'],
    ['H### / L### / R###', 'Fly / turn left / turn right heading (on the ground: departure heading)'],
    ['RH', 'Fly runway heading'],
    ['A## / C## / D##', 'Maintain / climb / descend (hundreds of feet, e.g. C30)'],
    ['FC', 'Frequency change: Ground 121.7 after landing, Departure after takeoff, Approach after a go-around'],
    ['S### / MAS / RNS', 'Reduce / increase speed to ### knots · reduce to minimum approach speed · resume normal speed'],
    ['ELD / ERD [rwy]', 'Enter left / right downwind, report midfield'],
    ['ELB / ERB [rwy]', 'Enter left / right base, report base'],
    ['SI [rwy]', 'Make straight-in, report 3 mile final'],
    ['LCT / RCT', 'Make left / right closed traffic'],
    ['EXT / B', "Extend downwind, I'll call your base / turn base"],
    ['360L / 360R', 'Make left / right 360'],
    ['TFC <acid>', 'Traffic advisory: clock, miles, direction, altitude, type'],
    ['FOL <acid>', 'Number N, follow the <type> on N mile final'],
    ['CONT / ROG', 'Runway N, continue / roger'],
    ['CM', 'Contact me: have Final / Ground switch an aircraft (on final, inbound VFR, taxiing) to your frequency now'],
    ['XR', 'Approve the Ground Control runway crossing for that aircraft (or click APPROVE)'],
    ['SQ#### / ID', 'Squawk / ident'],
    ['X', 'Delete aircraft'],
    ['P, RATE n', 'Pause / sim rate (1, 2, 4)'],
  ];
  return { exec, findAc, HELP };
})();
