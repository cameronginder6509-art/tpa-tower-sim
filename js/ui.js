'use strict';
/* ===== Pilot voices (Web Speech API, like vice's TTS readbacks) ===== */
const VOICE = (() => {
  let on = true, voices = [];
  const load = () => { voices = (window.speechSynthesis?.getVoices() || []).filter(v => /^en/i.test(v.lang)); };
  if (window.speechSynthesis) { load(); speechSynthesis.onvoiceschanged = load; }
  function speak(text, ac) {
    if (!on || !window.speechSynthesis || SIM.rate > 2) return;
    const u = new SpeechSynthesisUtterance(text.replace(/,/g, ' '));
    if (ac) { if (ac.voiceIdx == null) ac.voiceIdx = Math.floor(Math.random() * 1000); if (voices.length) u.voice = voices[ac.voiceIdx % voices.length]; u.pitch = 0.75 + (ac.voiceIdx % 7) * 0.08; }
    u.rate = 1.15 + (ac ? (ac.voiceIdx % 5) * 0.05 : 0); u.volume = 0.9;
    speechSynthesis.speak(u);
  }
  return { speak, set: v => { on = v; if (!v && window.speechSynthesis) speechSynthesis.cancel(); }, get on() { return on; } };
})();

/* ===== UI shell: loader, CRC window, comms, flight plan editor ===== */
const UI = (() => {
  const $ = s => document.querySelector(s);
  const U_ = {};
  let view = 'stars', hist = [], hi = -1, lastPanel = 0, logEl, started = false;
  U_.sel = null;

  /* ---------- loader ---------- */
  const cfg = { airport: 'KTPA', flow: 'N', density: 'normal', vfr: true, r1028: false, voice: true, position: 'S2' };
  function show(id) { document.querySelectorAll('.screen').forEach(s => s.classList.toggle('hidden', s.id !== id)); }
  function seg(el, key) {
    el.querySelectorAll('button').forEach(b => {
      b.classList.toggle('on', String(cfg[key]) === b.dataset.v);
      b.onclick = () => { cfg[key] = b.dataset.v === 'true' ? true : b.dataset.v === 'false' ? false : b.dataset.v; seg(el, key); };
    });
  }
  function initLoader() {
    $('#btn-play').onclick = () => show('scr-airport');
    document.querySelectorAll('.apt-card:not(.soon)').forEach(c => c.onclick = () => { cfg.airport = c.dataset.apt; show('scr-session'); });
    document.querySelectorAll('[data-back]').forEach(b => b.onclick = () => show(b.dataset.back));
    document.querySelectorAll('.seg').forEach(el => seg(el, el.dataset.key));
    $('#btn-connect').onclick = connect;
  }
  function connect() {
    show('scr-connect');
    const lines = [
      'CRC 1.x — Consolidated Radar Client', 'Connecting to VATSIM network (USA-EAST)…', 'Authenticated. Rating: S2 (Tower Controller)',
      'Callsign TPA_TWR · LC1 119.500 · Primary frequency set', 'Loading facility ZMA › D12 Tampa TRACON › TPA ATCT', 'Loading STARS TCW TPA-1T · video maps NORTH_H SOUTH_H SAT FINAL_1',
      'Loading SAID (Saab) surface display · KTPA', 'Fetching ATIS / METAR KTPA…', 'Position relief briefing ready.',
    ];
    const box = $('#connect-log'); box.innerHTML = '';
    lines.forEach((l, i) => setTimeout(() => { const d = document.createElement('div'); d.textContent = '> ' + l; box.appendChild(d); if (i === lines.length - 1) setTimeout(start, 450); }, 260 * i));
  }
  function start() {
    VOICE.set(cfg.voice);
    SIM.onLog = addLog;
    SIM.init({ ...cfg });
    $('#loader').classList.add('hidden'); $('#app').classList.remove('hidden');
    STARS.init($('#stars-canvas'), $('#stars-dcb'));
    SAID.init($('#said-canvas'), $('#said-dcb'));
    setView('stars');
    requestAnimationFrame(() => SAID.fit());
    briefing();
    started = true; last = performance.now(); requestAnimationFrame(frame);
    $('#cmd').focus();
  }
  function briefing() {
    const w = SIM.wx, o = SIM.ops;
    addLog('info', `POSITION RELIEF BRIEFING — TPA_TWR (S2), LC1 119.500 combined LC2.`);
    addLog('info', `ATIS ${w.atis}: ${SIM.metar()}`);
    addLog('info', `${o.name} OPERATIONS. Landing ${PH.rwyT(o.arr)}${o.arrT !== o.arr ? ' (props ' + PH.rwyT(o.arrT) + ')' : ''}, departing ${PH.rwyT(o.dep)}${o.depT !== o.dep ? ' (props ' + PH.rwyT(o.depT) + ')' : ''}. VFR runway ${PH.rwyT(o.vfr)}. Runway 10/28 ${SIM.cfg.r1028 ? 'ACTIVE' : 'INACTIVE (released to GC)'}.`);
    addLog('info', `Automatic releases in effect (SOP 3-2A). Jets: ${o.name === 'NORTH' ? 'H005' : 'H205 (19R) / H215 (19L)'} 6,000. Props: ${o.name === 'NORTH' ? 'H340/H025 3,000 or H310/H060 1,600' : 'H185 3,000 or H310/H060 1,600'}. Go-arounds: runway heading, maintain 2,000.`);
    addLog('info', `Traffic: ${SIM.acs.filter(a => a.kind === 'arr').length} IFR arrivals inbound, ${SIM.acs.filter(a => a.kind === 'dep').length} departures taxiing/holding, VFR ${SIM.cfg.vfr ? 'in the pattern' : 'none'}. Type ? or press F1 for commands. I have the position.`);
  }

  /* ---------- views ---------- */
  function setView(v) {
    view = v;
    document.querySelectorAll('.tab').forEach(t => t.classList.toggle('on', t.dataset.view === v));
    $('#views').className = 'views ' + v;
    setTimeout(() => SAID.fit(), 30);
  }

  /* ---------- comms log ---------- */
  function addLog(kind, text, ac) {
    if (!logEl) logEl = $('#log');
    const z = SIM.zulu();
    const d = document.createElement('div'); d.className = 'l ' + kind;
    const who = kind === 'atc' ? 'TPA_TWR' : kind === 'pilot' ? (ac ? ac.cs : '') : kind === 'gc' ? 'TPA_GND' : kind === 'viol' ? 'ALERT' : 'INFO';
    d.innerHTML = `<span class="ts">${U.pad(z.getUTCHours(), 2)}:${U.pad(z.getUTCMinutes(), 2)}:${U.pad(z.getUTCSeconds(), 2)}</span><span class="who">${who}</span><span class="tx"></span>`;
    d.querySelector('.tx').textContent = text;
    if (ac) d.onclick = () => select(ac);
    logEl.appendChild(d);
    while (logEl.children.length > 400) logEl.firstChild.remove();
    logEl.scrollTop = logEl.scrollHeight;
    if (kind === 'viol') { const s = $('#score'); s.classList.remove('flash'); void s.offsetWidth; s.classList.add('flash'); }
  }

  /* ---------- selection / command entry ---------- */
  function select(ac) { U_.sel = ac || null; renderPanels(true); }
  function slew(ac) {
    const inp = $('#cmd');
    if (!ac) { return; }
    if (inp.value.trim()) { run(inp.value, ac); return; }
    select(ac); inp.focus();
  }
  function run(text, clickAc) {
    const inp = $('#cmd'), e = $('#cmderr');
    try { CMD.exec(text, clickAc); hist.unshift(text); hist = hist.slice(0, 50); hi = -1; inp.value = ''; e.textContent = ''; }
    catch (ex) { e.textContent = ex.message; e.classList.remove('shake'); void e.offsetWidth; e.classList.add('shake'); if (!/^[A-Z ]+$/.test(ex.message)) console.error(ex); }
    renderPanels(true);
  }
  function initInput() {
    const inp = $('#cmd');
    inp.addEventListener('keydown', e => {
      if (e.key === 'Enter') { e.preventDefault(); if (inp.value.trim() === '?') { inp.value = ''; toggleHelp(); return; } run(inp.value); }
      else if (e.key === 'Escape') { inp.value = ''; $('#cmderr').textContent = ''; }
      else if (e.key === 'ArrowUp') { e.preventDefault(); if (hist.length) { hi = Math.min(hi + 1, hist.length - 1); inp.value = hist[hi]; } }
      else if (e.key === 'ArrowDown') { e.preventDefault(); hi = Math.max(hi - 1, -1); inp.value = hi >= 0 ? hist[hi] : ''; }
    });
    document.addEventListener('keydown', e => {
      if (!started) return;
      if (e.key === 'F1') { e.preventDefault(); toggleHelp(); return; }
      if (e.key === 'Pause' || (e.ctrlKey && e.key.toLowerCase() === 'p')) { e.preventDefault(); togglePause(); return; }
      if (document.activeElement !== inp && e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) inp.focus();
    });
    document.querySelectorAll('.tab').forEach(t => t.onclick = () => setView(t.dataset.view));
    $('#btn-pause').onclick = togglePause;
    document.querySelectorAll('.rate').forEach(b => b.onclick = () => setRate(+b.dataset.r));
    $('#btn-help').onclick = toggleHelp; $('#help-close').onclick = toggleHelp;
    $('#btn-voice').onclick = () => { VOICE.set(!VOICE.on); $('#btn-voice').classList.toggle('on', VOICE.on); };
    $('#btn-end').onclick = () => { if (confirm('Close the position and return to the main menu?')) location.reload(); };
    const tb = $('#help-table'); tb.innerHTML = CMD.HELP.map(([a, b]) => `<tr><td>${a}</td><td>${b}</td></tr>`).join('');
  }
  function toggleHelp() { $('#help').classList.toggle('hidden'); }
  function togglePause() { SIM.paused = !SIM.paused; $('#btn-pause').textContent = SIM.paused ? '▶ RESUME' : '❚❚ PAUSE'; $('#btn-pause').classList.toggle('on', SIM.paused); if (SIM.paused && window.speechSynthesis) speechSynthesis.cancel(); }
  function setRate(r) { SIM.rate = [1, 2, 4].includes(r) ? r : 1; document.querySelectorAll('.rate').forEach(b => b.classList.toggle('on', +b.dataset.r === SIM.rate)); }

  /* ---------- side panels ---------- */
  function renderPanels(force) {
    const now = performance.now();
    if (!force && now - lastPanel < 250) return; lastPanel = now;
    const z = SIM.zulu();
    $('#clock').textContent = `${U.pad(z.getUTCHours(), 2)}${U.pad(z.getUTCMinutes(), 2)}:${U.pad(z.getUTCSeconds(), 2)}Z`;
    $('#score').textContent = `SCORE ${SIM.score}`;
    $('#stats').textContent = `ARR ${SIM.stats.arr} · DEP ${SIM.stats.dep} · VFR ${SIM.stats.vfr} · T&G ${SIM.stats.tg} · GA ${SIM.stats.ga} · ERR ${SIM.stats.viol}`;
    $('#atis').textContent = `ATIS ${SIM.wx.atis} · ${U.pad(SIM.wx.dir, 3)}/${SIM.wx.spd} · A${SIM.wx.altim.replace('.', '')} · ${SIM.ops.name}`;
    // coordination
    const co = $('#coord');
    co.innerHTML = SIM.coord.length ? '' : '<div class="muted">No coordination pending</div>';
    for (const c of SIM.coord) {
      const d = document.createElement('div'); d.className = 'citem';
      d.innerHTML = `<span>GC: ${c.text}</span>`;
      const b = document.createElement('button'); b.textContent = 'APPROVE'; b.onclick = () => { SIM.approveCrossing(c); renderPanels(true); };
      d.appendChild(b); co.appendChild(d);
    }
    // pending calls
    const pend = SIM.acs.filter(a => a.awaiting != null && a.onFreq && !a.dead).sort((a, b) => a.awaiting - b.awaiting);
    const pe = $('#pending');
    pe.innerHTML = pend.length ? pend.map(a => `<span class="pc" data-id="${a.id}">${a.cs} ${Math.round(SIM.t - a.awaiting)}s</span>`).join('') : '<span class="muted">No one waiting</span>';
    pe.querySelectorAll('.pc').forEach(s => s.onclick = () => select(SIM.acs.find(a => a.id === +s.dataset.id)));
    // flight plan editor
    const ac = U_.sel && !U_.sel.dead ? U_.sel : null;
    const fp = $('#fpe');
    if (!ac) { fp.innerHTML = '<div class="fpe-h">No flight selected — click a target or type a callsign</div>'; return; }
    if (!force && fp.dataset.id === String(ac.id) && fp.dataset.t && now - +fp.dataset.t < 1000) return;
    fp.dataset.id = ac.id; fp.dataset.t = now;
    const st = statusText(ac);
    fp.innerHTML = `<div class="fpe-h">${ac.cs} - ${ac.pilot.name} ${ac.pilot.home} (${ac.pilot.cid})<span class="x" id="fpe-x">✕</span></div>
      <div class="fpe-g"><label>AID<b>${ac.cs}</b></label><label>CID<b>${String(ac.id * 37 % 900 + 100)}</b></label><label>BCN<b>${ac.sq}</b></label>
      <label>TYP<b>${ac.type}</b></label><label>EQ<b>${ac.eq}</b></label><label>DEP<b>${ac.dep}</b></label><label>DEST<b>${ac.dest}</b></label>
      <label>SPD<b>${ac.ti.cat === 'P' ? ac.ti.vapp + 40 : 440 + (ac.id % 5) * 7}</b></label><label>ALT<b>${ac.rules === 'VFR' ? 'VFR/' + Math.round((ac.cruise || 1600) / 100) : Math.round((ac.cruise || 35000) / 100)}</b></label></div>
      <div class="fpe-r"><span>RTE</span><div>${ac.route}</div></div><div class="fpe-r"><span>RMK</span><div>${ac.rmk}</div></div>
      <div class="fpe-s">${st}</div>`;
    $('#fpe-x').onclick = () => select(null);
  }
  function statusText(ac) {
    const parts = [];
    const rw = ac.nav?.rwy || ac.arrRwy || ac.depRwy;
    parts.push(`${ac.rules} · ${ac.ti.name} (CWT ${ac.ti.cwt})`);
    const rt = id => id ? PH.rwyT(id) : '';
    const ph = {
      taxi: () => ac.taxiFor === 'in' ? 'Taxiing in (Ground)' : 'Taxiing out with Ground', hold: () => `Holding short ${rt(ac.depRwy)} at ${D.HOLD_NAME[ac.holdNode]}`,
      lineup: () => 'Lining up', luaw: () => 'In position (LUAW)', roll: () => 'Takeoff roll', tgroll: () => 'Touch-and-go', rollout: () => 'Landing rollout', exit: () => 'Exiting runway',
      clear: () => 'Clear of runway — needs FC to Ground', final: () => `Final ${rt(rw)} ${(-SIM.along(ac, rw) / U.NM).toFixed(1)} NM`,
      pattern: () => `Pattern ${rt(rw)} (${ac.patSide === 'R' ? 'right' : 'left'})`, vfrin: () => `Inbound VFR from ${ac.rp?.name}`,
      dep: () => `Departure hdg ${U.pad(ac.depHdg, 3)} · ${ac.depAlt}`, missed: () => 'Missed approach', over: () => 'VFR transit',
    }[ac.phase];
    parts.push(ph ? ph() : ac.phase);
    if (ac.air) parts.push(`${Math.round(ac.alt)} ft · ${Math.round(ac.gs)} kt`);
    if (ac.clr) parts.push(`Clearance: ${{ land: 'cleared to land', tg: 'touch-and-go', low: 'low approach', to: 'takeoff', luaw: 'LUAW' }[ac.clr]}`);
    if (ac.kind === 'dep' || ac.kind === 'vfrdep') parts.push(`Assigned: ${ac.wantsPattern ? 'closed traffic' : 'H' + U.pad(ac.depHdg, 3) + ' / ' + ac.depAlt.toLocaleString()} · DEP ${ac.depSec ? D.FREQ[ac.depSec] : ''}`);
    parts.push(ac.onFreq ? 'On TWR freq' : 'Not on your frequency');
    return parts.join(' · ');
  }

  /* ---------- main loop ---------- */
  let last = 0;
  function frame(now) {
    const dt = Math.min(0.1, (now - last) / 1000); last = now;
    if (!SIM.paused) { let rem = dt * SIM.rate; while (rem > 0) { const s = Math.min(0.1, rem); SIM.step(s); rem -= s; } }
    if (view === 'stars' || view === 'split') STARS.draw();
    if (view === 'said' || view === 'split') SAID.draw();
    renderPanels(false);
    requestAnimationFrame(frame);
  }

  window.addEventListener('DOMContentLoaded', () => { initLoader(); initInput(); });
  return Object.assign(U_, { select, slew, togglePause, setRate, addLog, get view() { return view; } });
})();
