'use strict';
/* ===== UI shell: loader, CRC window, comms, flight plans, audio settings ===== */
const UI = (() => {
  const $ = s => document.querySelector(s);
  const U_ = {};
  let view = 'stars', hist = [], hi = -1, lastPanel = 0, logEl, started = false, skipConnect = false;
  U_.sel = null;

  /* ---------- loader ---------- */
  const cfg = { airport: 'KTPA', position: 'TPA_TWR', flow: 'AUTO', density: 'normal', mix: 'mixed', r1028: false, weather: 'real', pace: '0.6', appr: 'std', taxiK: '1', rtTO: true };
  const PACE = { '0.4': 'SLOW', '0.6': 'NORMAL', '1': 'REAL' };
  const SPEED_KEYS = ['pace', 'appr', 'taxiK', 'rtTO'];
  function show(id) { document.querySelectorAll('.screen').forEach(s => s.classList.toggle('hidden', s.id !== id)); }
  function seg(el, key) {
    el.querySelectorAll('button').forEach(b => {
      b.classList.toggle('on', String(cfg[key]) === b.dataset.v);
      b.onclick = () => {
        cfg[key] = b.dataset.v === 'true' ? true : b.dataset.v === 'false' ? false : b.dataset.v;
        document.querySelectorAll(`.seg[data-key="${key}"]`).forEach(g => seg(g, key));     // session screen and in-game window stay in sync
        if (started && SPEED_KEYS.includes(key)) { SIM.setSpeeds(cfg); paceBtn(); }
      };
    });
  }
  function initLoader() {
    $('#btn-play').onclick = () => show('scr-airport');
    $('#apt-list').innerHTML = AIRPORTS.list.map(a => `<div class="apt-card${a.ready ? '' : ' soon'}" data-apt="${a.id}">
        <div class="apt-id">${a.id}</div><div class="apt-name">${a.name}</div>
        <div class="apt-meta">${a.artcc} · ${a.facility}${a.ready ? '' : ''}<br>${a.meta}</div>${a.ready ? '<div class="apt-go">Select ›</div>' : ''}</div>`).join('');
    document.querySelectorAll('.apt-card:not(.soon)').forEach(c => c.onclick = () => { cfg.airport = c.dataset.apt; show('scr-position'); });
    document.querySelectorAll('.pos-row:not(.locked)').forEach(r => r.onclick = () => { cfg.position = r.dataset.pos; show('scr-session'); });
    document.querySelectorAll('[data-back]').forEach(b => b.onclick = () => show(b.dataset.back));
    document.querySelectorAll('.seg').forEach(el => seg(el, el.dataset.key));
    $('#btn-connect').onclick = connect;
    $('#btn-skip').onclick = () => { skipConnect = true; };
    $('#btn-audio-menu').onclick = () => openAudio();
    // live METAR preview on the session screen
    WX.fetchMetar().then(m => { $('#metar-preview').textContent = m.raw; }).catch(() => { $('#metar-preview').textContent = 'Live METAR unavailable — random weather will be used.'; });
  }
  async function connect() {
    show('scr-connect'); skipConnect = false;
    const box = $('#connect-log'), bar = $('#connect-bar'); box.innerHTML = '';
    const line = t => { const d = document.createElement('div'); d.textContent = '> ' + t; box.appendChild(d); box.scrollTop = box.scrollHeight; };
    const wait = ms => new Promise(r => { const t0 = performance.now(); const f = () => (skipConnect || performance.now() - t0 >= ms) ? r() : setTimeout(f, 40); f(); });
    const steps = [
      'CRC — Consolidated Radar Client', 'Connecting to VATSIM network (USA-EAST)…', 'Authenticated · Rating S2 (Tower)',
      `Position ${cfg.position} · LC1 ${D.FREQ.LC1} · primary frequency set`, 'Loading facility ZMA › D12 Tampa TRACON › TPA ATCT',
      'Loading STARS TCW TPA-1T · video maps NORTH_H SOUTH_H SAT FINAL_1 EMERGCY CLASBC1', 'Loading SAID (Saab) surface display · KTPA',
    ];
    for (let i = 0; i < steps.length; i++) { line(steps[i]); bar.style.width = (i + 1) / (steps.length + 2) * 100 + '%'; await wait(320); }
    if (cfg.weather === 'real') {
      line('Fetching live KTPA METAR (IEM)…');
      try { const m = await Promise.race([WX.fetchMetar(), new Promise((_, j) => setTimeout(() => j(new Error('t')), 6000))]); cfg.realWx = m; line(m.raw); }
      catch (e) { line('METAR unavailable — using simulated weather'); cfg.realWx = null; }
      line('Requesting NEXRAD composite for WX1–WX6…'); WX.loadRadar();
    }
    bar.style.width = '100%'; line('Position relief briefing ready.');
    await wait(400);
    start();
  }
  function start() {
    SIM.onLog = addLog;
    SIM.init({ ...cfg });
    paceBtn();
    $('#loader').classList.add('hidden'); $('#app').classList.remove('hidden');
    STARS.init($('#stars-canvas'), $('#stars-dcb'));
    SAID.init($('#said-canvas'), $('#said-dcb'));
    setView('stars');
    requestAnimationFrame(() => SAID.fit());
    if (cfg.weather === 'real') WX.start();
    VOICE.actx();
    briefing();
    started = true; last = performance.now(); requestAnimationFrame(frame);
    $('#cmd').focus();
    pttState('idle');
    initWindows();
  }
  function briefing() {
    const w = SIM.wx, o = SIM.ops;
    addLog('info', `POSITION RELIEF BRIEFING — ${cfg.position} (S2), LC1 ${D.FREQ.LC1} combined LC2.`);
    addLog('info', `ATIS ${w.atis}${w.real ? ' (live)' : ' (simulated)'}: ${SIM.metar()}`);
    addLog('info', `${o.name} OPERATIONS. Landing ${PH.rwyT(o.arr)}${o.arrT !== o.arr ? ' (props ' + PH.rwyT(o.arrT) + ')' : ''}, departing ${PH.rwyT(o.dep)}${o.depT !== o.dep ? ' (props ' + PH.rwyT(o.depT) + ')' : ''}. VFR runway ${PH.rwyT(o.vfr)}. Runway 10/28 ${SIM.cfg.r1028 ? 'ACTIVE' : 'INACTIVE (released to GC)'}.`);
    addLog('info', `Automatic releases in effect (SOP 3-2A). Jets: ${o.name === 'NORTH' ? 'H005' : 'H205 (19R) / H215 (19L)'} 6,000. Props: ${o.name === 'NORTH' ? 'H340/H025 3,000 or H310/H060 1,600' : 'H185 3,000 or H310/H060 1,600'}. Go-arounds: runway heading, maintain 2,000.`);
    addLog('info', `Push-to-talk: ${AUDIO_CFG.pttLabel}${PTT.supported ? '' : ' (voice recognition needs Chrome or Edge)'}. Alt+click a target for its flight plan, drag data blocks to move them. F1 = commands. I have the position.`);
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
    const who = kind === 'atc' ? 'TPA_TWR' : kind === 'pilot' ? (ac ? ac.cs : '???') : kind === 'gc' ? 'TPA_GND' : kind === 'viol' ? 'ALERT' : kind === 'voice' ? 'MIC' : 'INFO';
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
  function slew(ac, e) {
    if (!ac) { hideFP(); return; }
    if (e && e.altKey) { showFP(ac, e.clientX, e.clientY); return; }
    const inp = $('#cmd');
    if (inp.value.trim()) { run(inp.value, ac); return; }
    select(ac); inp.focus();
  }
  function run(text, clickAc) {
    const inp = $('#cmd'), e = $('#cmderr');
    try { CMD.exec(text, clickAc); hist.unshift(text); hist = hist.slice(0, 50); hi = -1; inp.value = ''; e.textContent = ''; return true; }
    catch (ex) { e.textContent = ex.message; e.classList.remove('shake'); void e.offsetWidth; e.classList.add('shake'); if (!/^[A-Z ?]+$/.test(ex.message)) console.error(ex); return false; }
    finally { renderPanels(true); }
  }
  /* voice: what the recognizer heard -> command */
  /* voice: what the recognizer heard -> command (confirm anything uncertain; never guess a clearance) */
  let pendingVoice = null;
  function voiceResult(text, p) {
    addLog('voice', `"${text}"${p.line ? '  →  ' + p.line : ''}`);
    const inp = $('#cmd');
    if (p.ok && !p.needConfirm) {
      if (run(p.line)) { pttState('ok', p.line); return; }
      pttState('fail', 'Not valid now: ' + $('#cmderr').textContent);
      if (p.ac && p.ac.onFreq) SIM.pilotSay(p.ac, PH.join([SIM.csPhr(p.ac, p.ac.estab), PH.P('unable, say again?')]), 1.2);
      inp.value = p.line; inp.focus();
      return;
    }
    if (p.line) {                                  // understood but uncertain: hold for confirmation
      pendingVoice = p.line; inp.value = p.line; inp.focus(); inp.select();
      pttState('confirm', `${p.line} — ${p.why}. Enter = send, Esc = cancel`);
      $('#cmderr').textContent = 'CONFIRM?';
      return;
    }
    pttState('fail', p.why || 'Say again');
    if (p.ac && p.ac.onFreq) SIM.pilotSay(p.ac, PH.join([SIM.csPhr(p.ac, p.ac.estab), PH.P('say again?')]), 1.2);
    else SIM.pilotSay(null, PH.P('Station calling Tampa Tower, say again'), 1.2);
    $('#cmderr').textContent = p.error || 'SAY AGAIN';
    inp.value = ''; inp.placeholder = `Heard: "${text}" — type the command instead (fallback)`;
  }
  let pttTimer = 0;
  function pttState(state, text) {
    const el = $('#ptt'); if (!el) return;
    el.className = 'ptt ' + state;
    const esc = t => String(t || '').replace(/[<&]/g, c => c === '<' ? '&lt;' : '&amp;');
    el.innerHTML = state === 'listen' ? `<b>● LISTENING</b> ${esc(text) || '…speak now'}`
      : state === 'proc' ? `<b>◌ PROCESSING</b> ${esc(text)}`
      : state === 'ok' ? `<b>✓ SENT</b> ${esc(text)}`
      : state === 'confirm' ? `<b>? CONFIRM</b> ${esc(text)}`
      : state === 'fail' ? `<b>✗ SAY AGAIN</b> ${esc(text)}`
      : state === 'err' ? `⚠ ${esc(text)}` : `PTT <b>${esc(AUDIO_CFG.pttLabel)}</b>`;
    const tx = document.querySelector('#vs-tx'); if (tx) tx.classList.toggle('on', state === 'listen');
    clearTimeout(pttTimer);
    if (['ok', 'fail', 'err'].includes(state)) pttTimer = setTimeout(() => pttState('idle'), state === 'ok' ? 3500 : 7000);
  }
  function initInput() {
    const inp = $('#cmd');
    inp.addEventListener('keydown', e => {
      if (e.key === 'Enter') { e.preventDefault(); if (inp.value.trim() === '?') { inp.value = ''; toggleHelp(); return; } const wasVoice = pendingVoice; if (run(inp.value) && wasVoice) { pendingVoice = null; pttState('ok', wasVoice); } inp.placeholder = 'DAL8890 CTL   ·   890 CTO   ·   or hold push-to-talk and speak   ·   ? for commands'; }
      else if (e.key === 'Escape') { inp.value = ''; $('#cmderr').textContent = ''; hideFP(); if (pendingVoice) { pendingVoice = null; pttState('idle'); addLog('voice', 'Voice command cancelled.'); } }
      else if (e.key === 'ArrowUp') { e.preventDefault(); if (hist.length) { hi = Math.min(hi + 1, hist.length - 1); inp.value = hist[hi]; } }
      else if (e.key === 'ArrowDown') { e.preventDefault(); hi = Math.max(hi - 1, -1); inp.value = hi >= 0 ? hist[hi] : ''; }
    });
    document.addEventListener('keydown', e => {
      if (e.key === 'Alt') e.preventDefault();          // keep Alt for Alt+click flight plans
      if (!started) return;
      if (e.key === 'F1') { e.preventDefault(); toggleHelp(); return; }
      if (e.key === 'Pause' || (e.ctrlKey && e.key.toLowerCase() === 'p')) { e.preventDefault(); togglePause(); return; }
      if (e.code === AUDIO_CFG.ptt) return;
      if (!$('#audio').classList.contains('hidden')) return;
      if (document.activeElement !== inp && e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) inp.focus();
    });
    document.querySelectorAll('.tab').forEach(t => t.onclick = () => setView(t.dataset.view));
    $('#btn-pause').onclick = togglePause;
    document.querySelectorAll('.rate').forEach(b => b.onclick = () => setRate(+b.dataset.r));
    $('#btn-speeds').onclick = () => $('#speeds').classList.toggle('hidden');
    $('#speeds-close').onclick = () => $('#speeds').classList.add('hidden');
    document.querySelectorAll('.skip').forEach(b => b.onclick = () => skip(+b.dataset.s));
    $('#btn-help').onclick = toggleHelp; $('#help-close').onclick = toggleHelp;
    $('#btn-audio').onclick = () => openAudio();
    $('#btn-end').onclick = () => { if (confirm('Close the position and return to the main menu?')) location.reload(); };
    const tb = $('#help-table'); tb.innerHTML = CMD.HELP.map(([a, b]) => `<tr><td>${a}</td><td>${b}</td></tr>`).join('');
    PTT.bind();
    initAudio();
  }
  /* CRC-style floating windows: drag by title, resize from the corner, layout remembered */
  function initWindows() {
    let saved = {}; try { saved = JSON.parse(localStorage.getItem('towersim.windows') || '{}'); } catch (e) { }
    const save = () => { const o = {}; document.querySelectorAll('.cw').forEach(w => { o[w.id] = { l: w.offsetLeft, t: w.offsetTop, w: w.offsetWidth, h: w.offsetHeight, hid: w.classList.contains('hidden') }; }); try { localStorage.setItem('towersim.windows', JSON.stringify(o)); } catch (e) { } };
    const place = w => {
      const p = saved[w.id], host = $('#app');
      if (p && p.l < host.clientWidth - 40 && p.t < host.clientHeight - 20) { Object.assign(w.style, { left: p.l + 'px', top: p.t + 'px', width: p.w + 'px', height: p.h + 'px', right: 'auto', bottom: 'auto' }); w.classList.toggle('hidden', !!p.hid); }
      else { w.setAttribute('style', w.dataset.def); }
    };
    document.querySelectorAll('.cw').forEach(w => {
      place(w);
      w.querySelector('.cw-x').onclick = () => { w.classList.add('hidden'); save(); };
      const t = w.querySelector('.cw-t');
      t.onmousedown = e => {
        if (e.target.classList.contains('cw-x')) return;
        const r = w.getBoundingClientRect(), ox = e.clientX - r.left, oy = e.clientY - r.top;
        const mv = m => { w.style.left = Math.max(0, m.clientX - ox) + 'px'; w.style.top = Math.max(26, m.clientY - oy) + 'px'; w.style.right = 'auto'; w.style.bottom = 'auto'; };
        const up = () => { window.removeEventListener('mousemove', mv); window.removeEventListener('mouseup', up); save(); };
        window.addEventListener('mousemove', mv); window.addEventListener('mouseup', up);
      };
      w.addEventListener('mouseup', save);
    });
    $('#btn-menu').onclick = () => $('#menu').classList.toggle('hidden');
    document.querySelectorAll('#menu div').forEach(d => d.onclick = () => {
      $('#menu').classList.add('hidden');
      if (d.dataset.reset) { saved = {}; document.querySelectorAll('.cw').forEach(w => { w.classList.remove('hidden'); place(w); }); save(); return; }
      const w = $('#' + d.dataset.w); w.classList.toggle('hidden'); save();
    });
    $('#vs-spkr').classList.toggle('on', AUDIO_CFG.voices);
    $('#vs-spkr').onclick = () => { VOICE.set(!AUDIO_CFG.voices); $('#vs-spkr').classList.toggle('on', AUDIO_CFG.voices); };
    $('#vs-tx').onmousedown = () => PTT.begin(); $('#vs-tx').onmouseup = () => PTT.end(); $('#vs-tx').onmouseleave = () => PTT.isHolding() && PTT.end();
    $('#vs-ptt').textContent = AUDIO_CFG.pttLabel;
  }
  function paceBtn() { const b = $('#btn-speeds'); if (b) b.textContent = 'SPEEDS · ' + (PACE[cfg.pace] || cfg.pace + '×') + (cfg.appr === 'min' ? ' · MAS' : ''); }
  function toggleHelp() { $('#help').classList.toggle('hidden'); }
  function togglePause() { SIM.paused = !SIM.paused; $('#btn-pause').textContent = SIM.paused ? '▶ RESUME' : '❚❚ PAUSE'; $('#btn-pause').classList.toggle('on', SIM.paused); if (SIM.paused && window.speechSynthesis) speechSynthesis.cancel(); }
  function setRate(r) { SIM.rate = [1, 2, 4].includes(r) ? r : 1; document.querySelectorAll('.rate').forEach(b => b.classList.toggle('on', +b.dataset.r === SIM.rate)); }
  /* skip ahead — quiet fast-forward */
  function skip(sec) {
    if (window.speechSynthesis) speechSynthesis.cancel();
    const n = Math.round(sec / 0.1);
    SIM.skipping = true;
    try { for (let i = 0; i < n; i++) { SIM.step(0.1); SIM.radioBusy = Math.min(SIM.radioBusy, SIM.t); } } finally { SIM.skipping = false; }
    addLog('info', `Skipped ahead ${sec >= 60 ? sec / 60 + ' min' : sec + ' s'}.`);
    renderPanels(true);
  }

  /* ---------- audio settings (PTT, mic, output) ---------- */
  function initAudio() {
    const set = (id, v) => { const el = $(id); if (el.type === 'checkbox') el.checked = v; else el.value = v; };
    set('#au-vol', AUDIO_CFG.vol); set('#au-voices', AUDIO_CFG.voices); set('#au-clicks', AUDIO_CFG.clicks);
    $('#au-ptt').textContent = AUDIO_CFG.pttLabel;
    $('#au-ptt').onclick = () => { $('#au-ptt').textContent = 'Press a key or mouse button…'; PTT.capture(k => { AUDIO_CFG.ptt = k.code; AUDIO_CFG.pttLabel = k.label; saveAudioCfg(); $('#au-ptt').textContent = k.label; pttState('idle'); const vp = document.querySelector('#vs-ptt'); if (vp) vp.textContent = k.label; }); };
    $('#au-vol').oninput = e => { AUDIO_CFG.vol = +e.target.value; saveAudioCfg(); };
    $('#au-voices').onchange = e => VOICE.set(e.target.checked);
    $('#au-clicks').onchange = e => { AUDIO_CFG.clicks = e.target.checked; saveAudioCfg(); };
    $('#au-mic').onchange = e => { AUDIO_CFG.mic = e.target.value; saveAudioCfg(); meter(); };
    $('#au-out').onchange = e => { AUDIO_CFG.out = e.target.value; saveAudioCfg(); VOICE.applySink(); VOICE.click(0.15, 0.12); };
    $('#au-test').onclick = () => { VOICE.click(0.1, 0.1); VOICE.speak('Tampa Tower, Delta eighty eight ninety, radio check', { voiceIdx: 3 }); };
    $('#au-perm').onclick = async () => { try { const s = await navigator.mediaDevices.getUserMedia({ audio: true }); s.getTracks().forEach(t => t.stop()); listDevices(); meter(); } catch (e) { $('#au-note').textContent = 'Microphone permission was denied.'; } };
    $('#audio-close').onclick = () => { $('#audio').classList.add('hidden'); stopMeter(); };
    $('#au-sr').textContent = PTT.supported ? 'Available' : 'Not available in this browser — use Chrome or Edge';
  }
  async function listDevices() {
    if (!navigator.mediaDevices?.enumerateDevices) return;
    const dev = await navigator.mediaDevices.enumerateDevices();
    const fill = (sel, kind, cur) => { const el = $(sel); el.innerHTML = '<option value="default">System default</option>' + dev.filter(d => d.kind === kind && d.deviceId && d.deviceId !== 'default').map(d => `<option value="${d.deviceId}">${(d.label || kind).replace(/</g, '')}</option>`).join(''); el.value = [...el.options].some(o => o.value === cur) ? cur : 'default'; };
    fill('#au-mic', 'audioinput', AUDIO_CFG.mic); fill('#au-out', 'audiooutput', AUDIO_CFG.out);
    $('#au-perm').classList.toggle('hidden', dev.some(d => d.label));
  }
  let meterStream = null, meterRaf = 0;
  async function meter() {
    stopMeter();
    try {
      meterStream = await navigator.mediaDevices.getUserMedia({ audio: AUDIO_CFG.mic === 'default' ? true : { deviceId: { exact: AUDIO_CFG.mic } } });
      const c = VOICE.actx(), src = c.createMediaStreamSource(meterStream), an = c.createAnalyser(); an.fftSize = 512; src.connect(an);
      const buf = new Uint8Array(an.fftSize);
      const tick = () => { an.getByteTimeDomainData(buf); let m = 0; for (const v of buf) m = Math.max(m, Math.abs(v - 128)); $('#au-level').style.width = Math.min(100, m / 128 * 220) + '%'; meterRaf = requestAnimationFrame(tick); };
      tick();
    } catch (e) { }
  }
  function stopMeter() { cancelAnimationFrame(meterRaf); if (meterStream) meterStream.getTracks().forEach(t => t.stop()); meterStream = null; const l = $('#au-level'); if (l) l.style.width = '0'; }
  function openAudio() { $('#audio').classList.remove('hidden'); listDevices(); if (navigator.mediaDevices) meter(); }

  /* ---------- Alt+click flight plan window ---------- */
  function fpHtml(ac) {
    return `<div class="fpe-h">${ac.cs} - ${ac.pilot.name} ${ac.pilot.home} (${ac.pilot.cid})<span class="x">✕</span></div>
      <div class="fpe-g"><label>AID<b>${ac.cs}</b></label><label>CID<b>${String(ac.id * 37 % 900 + 100)}</b></label><label>BCN<b>${ac.sq}</b></label>
      <label>TYP<b>${ac.type}</b></label><label>EQ<b>${ac.eq}</b></label><label>DEP<b>${ac.dep}</b></label><label>DEST<b>${ac.dest}</b></label>
      <label>SPD<b>${ac.ti.cat === 'P' ? ac.ti.vapp + 45 : 440 + (ac.id % 5) * 7}</b></label><label>ALT<b>${ac.rules === 'VFR' ? 'VFR/' + Math.round((ac.cruise || 1600) / 100) : Math.round((ac.cruise || 35000) / 100)}</b></label></div>
      <div class="fpe-r"><span>RTE</span><div>${ac.route}</div></div><div class="fpe-r"><span>RMK</span><div>${ac.rmk}</div></div>`;
  }
  function showFP(ac, x, y) {
    const w = $('#fpwin'); w.innerHTML = fpHtml(ac) + `<div class="fpe-s">${statusText(ac)}</div>`; w.classList.remove('hidden');
    const W = 470, H = w.offsetHeight || 190;
    w.style.left = Math.min(window.innerWidth - W - 8, x + 14) + 'px'; w.style.top = Math.min(window.innerHeight - H - 8, Math.max(8, y - 20)) + 'px';
    w.querySelector('.x').onclick = hideFP;
    // drag the window by its header
    const h = w.querySelector('.fpe-h');
    h.onmousedown = ev => { const ox = ev.clientX - w.offsetLeft, oy = ev.clientY - w.offsetTop; const mv = m => { w.style.left = m.clientX - ox + 'px'; w.style.top = m.clientY - oy + 'px'; }; const up = () => { window.removeEventListener('mousemove', mv); window.removeEventListener('mouseup', up); }; window.addEventListener('mousemove', mv); window.addEventListener('mouseup', up); };
  }
  function hideFP() { $('#fpwin').classList.add('hidden'); }

  /* ---------- side panels ---------- */
  function renderPanels(force) {
    const now = performance.now();
    if (!force && now - lastPanel < 250) return; lastPanel = now;
    const z = SIM.zulu();
    const rx = $('#vs-rx'); if (rx) rx.classList.toggle('rx', !PTT.isHolding() && SIM.t < SIM.radioBusy + 0.2 && SIM.radioBusy - SIM.t > 0.5);
    $('#clock').textContent = `${U.pad(z.getUTCHours(), 2)}${U.pad(z.getUTCMinutes(), 2)}:${U.pad(z.getUTCSeconds(), 2)}Z`;
    $('#score').textContent = `SCORE ${SIM.score}`;
    $('#stats').textContent = `ARR ${SIM.stats.arr} · DEP ${SIM.stats.dep} · VFR ${SIM.stats.vfr} · T&G ${SIM.stats.tg} · GA ${SIM.stats.ga} · ERR ${SIM.stats.viol}`;
    $('#atis').textContent = `ATIS ${SIM.wx.atis} · ${SIM.wx.vrb ? 'VRB' : U.pad(SIM.wx.dir, 3)}/${SIM.wx.spd}${SIM.wx.gust ? 'G' + SIM.wx.gust : ''} · A${SIM.wx.altim.replace('.', '')} · ${SIM.ops.name}${SIM.wx.real ? ' · LIVE WX' : ''}`;
    const co = $('#coord');
    co.innerHTML = SIM.coord.length ? '' : '<div class="muted">No coordination pending</div>';
    for (const c of SIM.coord) {
      const d = document.createElement('div'); d.className = 'citem';
      d.innerHTML = `<span>GC: ${c.text}</span>`;
      const b = document.createElement('button'); b.textContent = 'APPROVE'; b.onclick = () => { SIM.approveCrossing(c); renderPanels(true); };
      d.appendChild(b); co.appendChild(d);
    }
    const pend = SIM.acs.filter(a => a.awaiting != null && a.onFreq && !a.dead).sort((a, b) => a.awaiting - b.awaiting);
    const pe = $('#pending');
    pe.innerHTML = pend.length ? pend.map(a => `<span class="pc" data-id="${a.id}">${a.cs} ${Math.round(SIM.t - a.awaiting)}s</span>`).join('') : '<span class="muted">No one waiting</span>';
    pe.querySelectorAll('.pc').forEach(s => s.onclick = () => select(SIM.acs.find(a => a.id === +s.dataset.id)));
    const ac = U_.sel && !U_.sel.dead ? U_.sel : null;
    const fp = $('#fpe');
    if (!ac) { fp.innerHTML = '<div class="fpe-h">No flight selected — click a target or type a callsign</div>'; return; }
    if (!force && fp.dataset.id === String(ac.id) && fp.dataset.t && now - +fp.dataset.t < 1000) return;
    fp.dataset.id = ac.id; fp.dataset.t = now;
    fp.innerHTML = fpHtml(ac) + `<div class="fpe-s">${statusText(ac)}</div>`;
    fp.querySelector('.x').onclick = () => select(null);
  }
  function statusText(ac) {
    const parts = [];
    const rw = ac.nav?.rwy || ac.arrRwy || ac.depRwy;
    const rt = id => id ? PH.rwyT(id) : '';
    parts.push(`${ac.rules} · ${ac.ti.name} (CWT ${ac.ti.cwt})`);
    const ph = {
      push: () => 'Pushing back / starting', taxi: () => ac.taxiFor === 'in' ? 'Taxiing in' : 'Taxiing out', hold: () => `Holding short ${rt(ac.depRwy)} at ${D.HOLD_NAME[ac.holdNode]}`,
      lineup: () => 'Lining up', luaw: () => 'In position (LUAW)', roll: () => 'Takeoff roll', tgroll: () => 'Touch-and-go', rollout: () => 'Landing rollout', exit: () => 'Exiting runway',
      clear: () => 'Clear of runway — needs FC to Ground', final: () => `Final ${rt(rw)} ${(-SIM.along(ac, rw) / U.NM).toFixed(1)} NM`,
      pattern: () => `Pattern ${rt(rw)} (${ac.patSide === 'R' ? 'right' : 'left'})`, vfrin: () => `Inbound VFR from ${ac.rp?.name}`,
      dep: () => `Departure hdg ${U.pad(ac.depHdg, 3)} · ${ac.depAlt}`, missed: () => 'Missed approach', over: () => 'VFR transit',
    }[ac.phase];
    parts.push(ph ? ph() : ac.phase);
    if (ac.air) parts.push(`${Math.round(ac.alt)} ft · ${Math.round(ac.gs)} kt`);
    if (ac.clr) parts.push(`Clearance: ${{ land: 'cleared to land', tg: 'touch-and-go', low: 'low approach', to: 'takeoff', luaw: 'LUAW' }[ac.clr]}`);
    if (ac.kind === 'dep' || ac.kind === 'vfrdep') parts.push(`Assigned: ${ac.wantsPattern ? 'closed traffic' : 'H' + U.pad(ac.depHdg, 3) + ' / ' + ac.depAlt.toLocaleString()} · DEP ${ac.depSec ? D.FREQ[ac.depSec] : ''}`);
    parts.push(ac.onFreq ? 'On TWR freq' : 'Not on your frequency (CM = contact me)');
    return parts.join(' · ');
  }

  /* ---------- main loop ---------- */
  let last = 0;
  function frame(now) {
    const dt = Math.min(0.1, (now - last) / 1000); last = now;
    if (!SIM.paused) { let rem = dt * SIM.rate * (SIM.pace || 0.6); while (rem > 0) { const s = Math.min(0.1, rem); SIM.step(s); rem -= s; } }
    SAID.safety();
    if (view === 'stars' || view === 'split') STARS.draw();
    if (view === 'said' || view === 'split') SAID.draw();
    renderPanels(false);
    requestAnimationFrame(frame);
  }

  window.addEventListener('DOMContentLoaded', () => { initLoader(); initInput(); });
  return Object.assign(U_, { select, slew, togglePause, setRate, addLog, voiceResult, pttState, showFP, hideFP, skip });
})();
