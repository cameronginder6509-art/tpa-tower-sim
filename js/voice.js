'use strict';
/* ===== Audio: pilot TTS, radio clicks, push-to-talk speech recognition ===== */
const AUDIO_CFG = (() => {
  const def = { ptt: 'ControlLeft', pttLabel: 'Left Ctrl', mic: 'default', out: 'default', vol: 0.9, voices: true, clicks: true, lang: 'en-US' };
  try { return Object.assign(def, JSON.parse(localStorage.getItem('towersim.audio') || '{}')); } catch (e) { return def; }
})();
const saveAudioCfg = () => { try { localStorage.setItem('towersim.audio', JSON.stringify(AUDIO_CFG)); } catch (e) { } };

const VOICE = (() => {
  let voices = [], speaking = false, lastEnd = 0, ctx = null, pttDown = false;
  const load = () => { voices = (window.speechSynthesis?.getVoices() || []).filter(v => /^en/i.test(v.lang)); };
  if (window.speechSynthesis) { load(); speechSynthesis.onvoiceschanged = load; }

  /* radio squelch click / noise burst through the chosen output device */
  function actx() {
    if (!ctx) { try { ctx = new (window.AudioContext || window.webkitAudioContext)(); applySink(); } catch (e) { } }
    if (ctx && ctx.state === 'suspended') ctx.resume();
    return ctx;
  }
  async function applySink() { try { if (ctx && ctx.setSinkId && AUDIO_CFG.out) await ctx.setSinkId(AUDIO_CFG.out === 'default' ? '' : AUDIO_CFG.out); } catch (e) { } }
  function click(len = 0.09, gain = 0.06) {
    if (!AUDIO_CFG.clicks) return; const c = actx(); if (!c) return;
    const n = Math.floor(c.sampleRate * len), buf = c.createBuffer(1, n, c.sampleRate), d = buf.getChannelData(0);
    for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / n);
    const src = c.createBufferSource(), g = c.createGain(), f = c.createBiquadFilter();
    f.type = 'bandpass'; f.frequency.value = 1800; f.Q.value = 0.8; g.gain.value = gain * AUDIO_CFG.vol;
    src.buffer = buf; src.connect(f); f.connect(g); g.connect(c.destination); src.start();
  }
  function speak(text, ac) {
    if (!AUDIO_CFG.voices || !window.speechSynthesis || SIM.rate > 2 || SIM.skipping) return;
    const u = new SpeechSynthesisUtterance(text.replace(/,/g, ' ').replace(/\s+/g, ' '));
    if (ac) {
      if (ac.voiceIdx == null) ac.voiceIdx = Math.floor(Math.random() * 1000);
      if (voices.length) u.voice = voices[ac.voiceIdx % voices.length];
      u.pitch = 0.8 + (ac.voiceIdx % 7) * 0.07; u.rate = 1.12 + (ac.voiceIdx % 5) * 0.05;
    }
    u.volume = AUDIO_CFG.vol;
    u.onstart = () => { speaking = true; };
    u.onend = u.onerror = () => { speaking = false; lastEnd = performance.now(); click(0.06, 0.05); };
    speaking = true; click(0.05, 0.05);
    speechSynthesis.speak(u);
  }
  // frequency is busy while a pilot is talking, for a short gap after, and while you hold PTT
  const busy = () => pttDown || speaking || (window.speechSynthesis && speechSynthesis.speaking) || performance.now() - lastEnd < 450;
  return {
    speak, busy, click, applySink, actx,
    set: v => { AUDIO_CFG.voices = v; saveAudioCfg(); if (!v && window.speechSynthesis) speechSynthesis.cancel(); },
    get on() { return AUDIO_CFG.voices; },
    setPtt: v => { pttDown = v; },
  };
})();

/* ===== Spoken phraseology -> command parser ===== */
const VPARSE = (() => {
  const NUM = { zero: 0, oh: 0, one: 1, won: 1, two: 2, too: 2, three: 3, tree: 3, four: 4, fower: 4, five: 5, fife: 5, six: 6, seven: 7, eight: 8, ate: 8, nine: 9, niner: 9 };
  const TEEN = { ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19 };
  const TENS = { twenty: 20, thirty: 30, forty: 40, fourty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90 };
  const PHON = { alpha: 'A', alfa: 'A', bravo: 'B', charlie: 'C', delta: 'D', echo: 'E', foxtrot: 'F', golf: 'G', hotel: 'H', india: 'I', juliet: 'J', juliett: 'J', kilo: 'K', lima: 'L', mike: 'M', november: 'N', oscar: 'O', papa: 'P', quebec: 'Q', romeo: 'R', sierra: 'S', tango: 'T', uniform: 'U', victor: 'V', whiskey: 'W', xray: 'X', yankee: 'Y', zulu: 'Z' };

  /* words -> merged numbers: "twenty eight fifty seven" -> "2857", "one thousand six hundred" -> "1600" */
  function numerize(text) {
    let t = text.toLowerCase().replace(/x-ray/g, 'xray').replace(/[-,.?!]/g, ' ').replace(/(\d),(\d{3})/g, '$1$2');
    const w = t.split(/\s+/).filter(Boolean), out = [];
    for (let i = 0; i < w.length; i++) {
      const a = w[i];
      if (TENS[a] != null) { let v = TENS[a]; if (NUM[w[i + 1]] != null && NUM[w[i + 1]] > 0) { v += NUM[w[i + 1]]; i++; } out.push({ n: v }); continue; }
      if (TEEN[a] != null) { out.push({ n: TEEN[a] }); continue; }
      if (NUM[a] != null) { out.push({ n: NUM[a], d: 1 }); continue; }
      if (a === 'thousand' || a === 'hundred') { out.push({ m: a === 'thousand' ? 1000 : 100 }); continue; }
      if (/^\d+$/.test(a)) { out.push({ n: +a, s: a }); continue; }
      out.push({ w: a });
    }
    // multipliers: "two thousand", "one thousand six hundred", "three thousand five hundred"
    const o2 = [];
    for (let i = 0; i < out.length; i++) {
      const x = out[i];
      if (x.n != null && out[i + 1]?.m) {
        let v = x.n * out[i + 1].m; i++;
        if (out[i + 1]?.n != null && out[i + 2]?.m === 100) { v += out[i + 1].n * 100; i += 2; }
        o2.push({ n: v, s: String(v), big: true }); continue;
      }
      o2.push(x);
    }
    // join adjacent number atoms: digits / group form
    const res = [];
    for (let i = 0; i < o2.length; i++) {
      const x = o2[i];
      if (x.n != null && !x.big) {
        let s = x.s ?? String(x.n);
        while (o2[i + 1] && o2[i + 1].n != null && !o2[i + 1].big) { i++; s += o2[i].s ?? (o2[i].d ? String(o2[i].n) : String(o2[i].n).padStart(2, '0')); }
        res.push(s);
      } else res.push(x.s ?? x.w);
    }
    return res.join(' ');
  }
  /* letters for GA registrations: "cessna 1 2 3 4 xray" -> "cessna 1234X" */
  function lettered(t) {
    const w = t.split(' '), out = [];
    for (let i = 0; i < w.length; i++) {
      let tok = PHON[w[i]] || w[i];
      if (/^(\d+|[A-Z])$/.test(tok) && out.length && /^[0-9A-Z]+$/.test(out[out.length - 1]) && /[0-9A-Z]$/.test(out[out.length - 1])) { out[out.length - 1] += tok; continue; }
      out.push(tok);
    }
    return out.join(' ');
  }
  function findCallsign(t) {
    const live = SIM.acs.filter(a => !a.dead && a.kind !== 'amb');
    // airline: telephony + number
    for (const a of live.filter(x => !x.ga)) {
      const tel = a.tel.toLowerCase();
      const m = t.match(new RegExp('\\b' + tel.replace(/ /g, '\\s+') + '\\s+(\\d{1,4})\\b'));
      if (m && m[1] === a.num) return { ac: a, rest: t.slice(m.index + m[0].length) };
    }
    for (const a of live.filter(x => !x.ga)) {             // fuzzy: same airline, number ends match
      const tel = a.tel.toLowerCase(), m = t.match(new RegExp('\\b' + tel.replace(/ /g, '\\s+') + '\\s+(\\d{1,4})\\b'));
      if (m && (a.num.endsWith(m[1]) || m[1].endsWith(a.num))) return { ac: a, rest: t.slice(m.index + m[0].length) };
    }
    const L = lettered(t);
    for (const a of live.filter(x => x.ga)) {
      const reg = a.reg.slice(1), tel = a.tel.toLowerCase();
      const m = L.match(new RegExp('\\b(?:' + tel + '|november|n)\\s+([0-9A-Z]{2,6})\\b', 'i'));
      if (m && m[1].length >= 2 && (reg === m[1].toUpperCase() || reg.endsWith(m[1].toUpperCase()))) return { ac: a, rest: t };
    }
    return null;
  }
  const rwyFrom = s => { const m = s.match(/runway\s+(\d{1,2})\s*(left|right|center|l|r|c)?\b/); if (!m) return null; return D.normRwy(m[1] + (m[2] ? m[2][0].toUpperCase() : '')); };
  function commands(rest) {
    const r = ' ' + rest + ' ', found = [];
    const add = (re, fn) => { const m = r.match(re); if (m) found.push({ i: m.index, tok: fn(m) }); };
    const rw = rwyFrom(r), rwTok = rw ? ' ' + rw : '';
    add(/\b(turn left|turn right|fly)\s+heading\s+(\d{1,3})/, m => (m[1] === 'fly' ? 'H' : m[1] === 'turn left' ? 'L' : 'R') + m[2].padStart(3, '0'));
    add(/\bfly runway heading\b/, () => 'RH');
    add(/\b(climb and |descend and |climb |descend )?maintain\s+(\d{3,5})/, m => (m[1]?.startsWith('climb') ? 'C' : m[1]?.startsWith('descend') ? 'D' : 'A') + Math.round(+m[2] / 100));
    add(/\bline up and wait\b|\bposition and hold\b/, () => 'LUAW');
    add(/\bcleared for (the )?take ?off\b/, () => 'CTO');
    add(/\bcleared to land\b/, () => 'CTL' + rwTok);
    add(/\bcleared (for the )?option\b/, () => 'OPT' + rwTok);
    add(/\bcleared touch and go\b|\bcleared for touch and go\b/, () => 'TG' + rwTok);
    add(/\bcleared (for )?(the )?low approach\b/, () => 'LA' + rwTok);
    add(/\bgo around\b/, () => 'GA');
    add(/\bhold short\b/, () => 'HS');
    add(/\bcontact (ground|departure|approach|tampa)\b|\bfrequency change approved\b|\bmonitor ground\b/, () => 'FC');
    add(/\benter (left|right) (downwind|base)\b/, m => 'E' + (m[1] === 'left' ? 'L' : 'R') + (m[2] === 'downwind' ? 'D' : 'B') + rwTok);
    add(/\bstraight in\b/, () => 'SI' + rwTok);
    add(/\bmake (left|right) closed traffic\b/, m => (m[1] === 'left' ? 'L' : 'R') + 'CT');
    add(/\bextend (your )?downwind\b/, () => 'EXT');
    add(/\bturn base\b/, () => 'B');
    add(/\bmake (left|right) 360\b/, m => '360' + (m[1] === 'left' ? 'L' : 'R'));
    add(/\bsquawk (\d{4})\b/, m => 'SQ' + m[1]);
    add(/\bident\b/, () => 'ID');
    add(/\bcontinue\b/, () => 'CONT');
    if (!found.length) add(/\broger\b/, () => 'ROG');
    // runway assigned with no other clearance, e.g. "make straight in runway one zero" handled above
    return found.sort((a, b) => a.i - b.i).map(f => f.tok);
  }
  function parse(transcript) {
    const t = numerize(transcript);
    const cs = findCallsign(t);
    if (!cs) return { error: 'CALLSIGN?', norm: t };
    const cmds = commands(cs.rest);
    if (!cmds.length) return { ac: cs.ac, error: 'SAY AGAIN', norm: t };
    return { ac: cs.ac, line: cs.ac.cs + ' ' + cmds.join(' '), norm: t };
  }
  return { parse, numerize };
})();

/* ===== Push-to-talk + speech recognition ===== */
const PTT = (() => {
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  let rec = null, active = false, finalText = '', interim = '', micStream = null, capturing = null;
  const supported = !!SR;
  function ui(state, text) { if (typeof UI !== 'undefined') UI.pttState(state, text); }
  async function begin() {
    if (active) return;
    if (!supported) { ui('err', 'Voice recognition needs Chrome or Edge'); return; }
    active = true; finalText = ''; interim = ''; VOICE.setPtt(true); VOICE.click(0.05, 0.04);
    if (window.speechSynthesis && speechSynthesis.speaking) { /* you can step on pilots, like the real thing */ }
    rec = new SR(); rec.lang = AUDIO_CFG.lang; rec.continuous = true; rec.interimResults = true; rec.maxAlternatives = 1;
    rec.onresult = e => {
      interim = '';
      for (let i = e.resultIndex; i < e.results.length; i++) { const r = e.results[i]; if (r.isFinal) finalText += ' ' + r[0].transcript; else interim += r[0].transcript; }
      ui('tx', (finalText + ' ' + interim).trim());
    };
    rec.onerror = e => { if (e.error === 'not-allowed') ui('err', 'Microphone blocked — allow mic access for this site'); };
    rec.onend = () => { if (!active) finish(); };
    ui('tx', '');
    try {
      let track = null;
      if (AUDIO_CFG.mic && AUDIO_CFG.mic !== 'default' && navigator.mediaDevices) {
        micStream = micStream || await navigator.mediaDevices.getUserMedia({ audio: { deviceId: { exact: AUDIO_CFG.mic } } });
        track = micStream.getAudioTracks()[0];
      }
      try { track ? rec.start(track) : rec.start(); } catch (e) { rec.start(); }   // Chrome 135+ accepts a MediaStreamTrack
    } catch (e) { try { rec.start(); } catch (e2) { } }
  }
  function end() {
    if (!active) return;
    active = false; VOICE.setPtt(false); VOICE.click(0.07, 0.05);
    try { rec && rec.stop(); } catch (e) { finish(); }
    setTimeout(() => { if (rec) finish(); }, 1500);
  }
  function finish() {
    if (!rec) return; const r = rec; rec = null; try { r.abort(); } catch (e) { }
    const text = (finalText + ' ' + interim).trim();
    if (!text) { ui('idle'); return; }
    const p = VPARSE.parse(text);
    if (typeof UI !== 'undefined') UI.voiceResult(text, p);
  }
  /* key / mouse binding */
  function matches(e) { return e.code === AUDIO_CFG.ptt || (e.type.startsWith('mouse') && ('Mouse' + e.button) === AUDIO_CFG.ptt); }
  function bind() {
    window.addEventListener('keydown', e => {
      if (capturing) { e.preventDefault(); capturing({ code: e.code, label: e.code.replace(/Left$/, '').replace(/^Key/, '').replace(/(Control|Shift|Alt)(Left|Right)/, (m, a, b) => b + ' ' + a.replace('Control', 'Ctrl')) }); capturing = null; return; }
      if (matches(e)) { e.preventDefault(); if (!e.repeat) begin(); }
    });
    window.addEventListener('keyup', e => { if (matches(e)) { e.preventDefault(); end(); } });
    window.addEventListener('mousedown', e => {
      if (capturing && e.button > 2) { e.preventDefault(); capturing({ code: 'Mouse' + e.button, label: 'Mouse ' + (e.button + 1) }); capturing = null; return; }
      if (e.button > 2 && matches(e)) { e.preventDefault(); begin(); }
    });
    window.addEventListener('mouseup', e => { if (e.button > 2 && matches(e)) { e.preventDefault(); end(); } });
    window.addEventListener('blur', () => end());
  }
  const capture = cb => { capturing = cb; };
  return { bind, capture, supported, begin, end };
})();
