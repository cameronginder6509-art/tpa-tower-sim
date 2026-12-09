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
  /* ASDE-X safety-logic aural alert: a cab-speaker chime (not on frequency) */
  function alert() {
    if (SIM.skipping) return; const c = actx(); if (!c) return;
    const t = c.currentTime;
    [0, 0.22, 0.44, 0.66].forEach((d, i) => {
      const o = c.createOscillator(), g = c.createGain();
      o.type = 'square'; o.frequency.value = i % 2 ? 740 : 990;
      g.gain.setValueAtTime(0.0001, t + d); g.gain.exponentialRampToValueAtTime(0.12 * AUDIO_CFG.vol + 0.0002, t + d + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t + d + 0.19);
      o.connect(g); g.connect(c.destination); o.start(t + d); o.stop(t + d + 0.21);
    });
  }
  // frequency is busy while a pilot is talking, for a short gap after, and while you hold PTT
  const busy = () => pttDown || speaking || (window.speechSynthesis && speechSynthesis.speaking) || performance.now() - lastEnd < 450;
  return {
    speak, busy, click, applySink, actx, alert,
    set: v => { AUDIO_CFG.voices = v; saveAudioCfg(); if (!v && window.speechSynthesis) speechSynthesis.cancel(); },
    get on() { return AUDIO_CFG.voices; },
    setPtt: v => { pttDown = v; },
  };
})();

/* ===== Spoken phraseology -> command parser =====
   Built to survive speech-to-text errors: phrase corrections, fuzzy airline names,
   digit-level callsign matching, several recognizer alternatives, and a confidence
   score. Anything uncertain is held for your confirmation instead of executed. */
const VPARSE = (() => {
  const NUM = { zero: 0, oh: 0, o: 0, one: 1, won: 1, two: 2, too: 2, three: 3, tree: 3, four: 4, fower: 4, five: 5, fife: 5, six: 6, seven: 7, eight: 8, ate: 8, nine: 9, niner: 9 };
  const TEEN = { ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19 };
  const TENS = { twenty: 20, thirty: 30, forty: 40, fourty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90 };
  const PHON = { alpha: 'A', alfa: 'A', bravo: 'B', charlie: 'C', delta: 'D', echo: 'E', foxtrot: 'F', golf: 'G', hotel: 'H', india: 'I', juliet: 'J', juliett: 'J', kilo: 'K', lima: 'L', mike: 'M', november: 'N', oscar: 'O', papa: 'P', quebec: 'Q', romeo: 'R', sierra: 'S', tango: 'T', uniform: 'U', victor: 'V', whiskey: 'W', whisky: 'W', xray: 'X', yankee: 'Y', zulu: 'Z' };
  // common speech-to-text mistakes in ATC phraseology
  const FIX = [
    [/\bclear(ed)? (to|2|two|the) (land|lend|lands|plan)\b/g, 'cleared to land'],
    [/\bclear(ed)? (for|4|four)? ?(take ?off|takeoff|take-off|the takeoff)\b/g, 'cleared for takeoff'],
    [/\bclear(ed)? (for )?(the )?option\b/g, 'cleared for the option'],
    [/\bclear(ed)? (for )?(a )?touch(-| )?(and|n|&)(-| )?go\b/g, 'cleared touch and go'],
    [/\bclear(ed)? (for )?(the )?low approach\b/g, 'cleared low approach'],
    [/\bline ?up (and|n|&) (wait|weight|weigh|wade)\b/g, 'line up and wait'],
    [/\bposition (and|n) hold\b/g, 'line up and wait'],
    [/\bhold (short|shirt|sure|shore|shortly)\b/g, 'hold short'],
    [/\bgo(-| )?a? ?round\b/g, 'go around'],
    [/\bmake (a )?(left|right) (three sixty|360|3 60|three 60)\b/g, 'make $2 360'],
    [/\bclimb (and )?maintain\b/g, 'climb and maintain'], [/\bdescend (and )?maintain\b/g, 'descend and maintain'],
    [/\b(heading|runway|maintain|squawk)\s+(to|too)\s+/g, '$1 two '], [/\b(heading|runway)\s+for\s+/g, '$1 four '],
    [/\bone (left|right)\b/g, 'one $1'], [/\bwrong way\b/g, 'runway'], [/\brun way\b/g, 'runway'],
    [/\bsouth west\b/g, 'southwest'], [/\bjet blue\b/g, 'jetblue'], [/\bspeed bird\b/g, 'speedbird'], [/\bfed ex\b/g, 'fedex'],
    [/\bu p s\b/g, 'ups'], [/\bsea ?(ss)?na\b/g, 'cessna'], [/\bsessna\b/g, 'cessna'], [/\bserious\b/g, 'cirrus'], [/\bcherry key\b/g, 'cherokee'],
    [/\bair ?bus\b/g, 'airbus'], [/\bfrequency change approved\b/g, 'contact approach'],
  ];
  const ALIASES = { 'spirit': 'Spirit Wings', 'frontier': 'Frontier Flight', 'british': 'Speedbird', 'breeze': 'Moxy', 'skyhawk': 'Cessna', 'piper': 'Cherokee' };

  function lev(a, b) {
    const m = a.length, n = b.length; if (!m) return n; if (!n) return m;
    let p = Array.from({ length: n + 1 }, (_, j) => j);
    for (let i = 1; i <= m; i++) { const c = [i]; for (let j = 1; j <= n; j++) c[j] = Math.min(p[j] + 1, c[j - 1] + 1, p[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); p = c; }
    return p[n];
  }
  function numerize(text) {
    let t = ' ' + text.toLowerCase().replace(/x-ray/g, 'xray').replace(/[-,.?!;:]/g, ' ').replace(/(\d),(\d{3})/g, '$1$2').replace(/\s+/g, ' ') + ' ';
    for (const [re, to] of FIX) t = t.replace(re, to);
    const w = t.trim().split(/\s+/).filter(Boolean), out = [];
    for (let i = 0; i < w.length; i++) {
      const a = w[i];
      if (TENS[a] != null) { let v = TENS[a]; if (NUM[w[i + 1]] != null && NUM[w[i + 1]] > 0) { v += NUM[w[i + 1]]; i++; } out.push({ n: v }); continue; }
      if (TEEN[a] != null) { out.push({ n: TEEN[a] }); continue; }
      if (NUM[a] != null && !(a === 'o' && !/^\d|^(zero|oh|one|two|three|four|five|six|seven|eight|nine|niner)$/.test(w[i + 1] || ''))) { out.push({ n: NUM[a], d: 1 }); continue; }
      if (a === 'thousand' || a === 'hundred') { out.push({ m: a === 'thousand' ? 1000 : 100 }); continue; }
      if (/^\d+$/.test(a)) { out.push({ n: +a, s: a }); continue; }
      const dl = a.match(/^(\d{1,2})([lrc])$/);
      if (dl && w[i - 1] === 'runway') { out.push({ n: +dl[1], s: dl[1] }); out.push({ w: { l: 'left', r: 'right', c: 'center' }[dl[2]] }); continue; }
      const an = a.match(/^(\d+)([a-z]{1,2})$/);                       // "97h" -> 97 H (tail numbers)
      if (an) { out.push({ n: +an[1], s: an[1] }); for (const ch of an[2]) out.push({ w: ch.toUpperCase() }); continue; }
      out.push({ w: a });
    }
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
  function lettered(t) {
    const w = t.split(' '), out = [];
    for (let i = 0; i < w.length; i++) {
      const tok = PHON[w[i]] || w[i];
      if (/^(\d+|[A-Z])$/.test(tok) && out.length && /^[0-9A-Z]+$/.test(out[out.length - 1])) { out[out.length - 1] += tok; continue; }
      out.push(tok);
    }
    return out.join(' ');
  }
  /* --- callsign matching --- */
  function telMatch(words, i, tel) {          // fuzzy match a (possibly multi-word) telephony at word i
    const tw = tel.toLowerCase().split(' ');
    const seg = words.slice(i, i + tw.length).join(' '), tgt = tw.join(' ');
    const d = lev(seg, tgt), tol = tgt.length >= 7 ? 2 : tgt.length >= 4 ? 1 : 0;
    if (d <= tol) return { len: tw.length, exact: d === 0 };
    if (tw.length > 1 && lev(words[i] || '', tw[0]) <= (tw[0].length >= 6 ? 1 : 0)) return { len: 1, exact: false };   // "spirit" for "spirit wings"
    return null;
  }
  function findCallsign(t) {
    const live = SIM.acs.filter(a => !a.dead && a.kind !== 'amb');
    const words = t.split(' ');
    const cands = [];
    const tels = [...new Set(live.map(a => a.tel))];
    for (let i = 0; i < words.length && i < 6; i++) {
      for (const tel of tels) {
        let m = telMatch(words, i, tel);
        if (!m) for (const [alias, real] of Object.entries(ALIASES)) if (real === tel && words[i] === alias) m = { len: 1, exact: false };
        if (!m) continue;
        const after = words.slice(i + m.len), numTok = after[0] || '';
        for (const a of live.filter(x => x.tel === tel)) {
          if (!a.ga) {
            const said = numTok.replace(/\D/g, '');
            if (!said) continue;
            let score = said === a.num ? 3 : (said.length >= 2 && (a.num.endsWith(said) || said.endsWith(a.num))) ? 1.6 : (said.length === a.num.length && lev(said, a.num) === 1) ? 1.2 : 0;
            if (!score) continue;
            score += m.exact ? 1 : 0.4; if (a.onFreq) score += 0.6; if (a.awaiting != null) score += 0.3;
            cands.push({ ac: a, score, restIdx: i + m.len + 1, exact: said === a.num && m.exact });
          } else {
            const L = lettered(after.slice(0, 6).join(' ')).split(' ')[0] || '';
            const reg = a.reg.slice(1);
            let score = L === reg ? 3 : (L.length >= 2 && reg.endsWith(L)) ? 2.4 : (L.length >= 3 && reg.includes(L)) ? 1.5 : 0;
            if (!score) continue;
            score += m.exact ? 1 : 0.4; if (a.onFreq) score += 0.6;
            cands.push({ ac: a, score, restIdx: i + m.len, exact: score >= 3.4 });
          }
        }
      }
      if (cands.length) break;
    }
    if (!cands.length) {
      // number only ("eight eight nine zero, cleared to land") — accept if unique on frequency
      const n = words.find(w => /^\d{3,4}$/.test(w));
      const m = n && live.filter(a => !a.ga && a.onFreq && a.num === n);
      if (m && m.length === 1) return { ac: m[0], rest: t, exact: false, score: 2 };
      return null;
    }
    cands.sort((a, b) => b.score - a.score);
    const top = cands[0], second = cands[1];
    const ambiguous = second && second.score > top.score - 0.5 && second.ac !== top.ac;
    return { ac: top.ac, rest: words.slice(top.restIdx).join(' '), exact: top.exact && !ambiguous, score: top.score, ambiguous };
  }
  /* --- commands --- */
  const RWYWORD = /runway\s+(\d{1,2})\s*(left|right|center)?\b/;
  function commands(rest) {
    const r = ' ' + rest + ' ', found = [], notes = [];
    const add = (re, fn) => { const m = r.match(re); if (m) { const tok = fn(m); if (tok) found.push({ i: m.index, tok }); } };
    let rw = null;
    const rm = r.match(RWYWORD);
    if (rm) { rw = D.normRwy(rm[1] + (rm[2] ? rm[2][0].toUpperCase() : '')); if (!rw) notes.push(`There is no runway ${rm[1]}${rm[2] ? ' ' + rm[2] : ''} at Tampa`); }
    const rwTok = rw ? ' ' + rw : '';
    add(/\b(turn left|turn right|fly|left|right)\s+heading\s+(\d{1,3})\b/, m => { const h = +m[2]; if (h < 1 || h > 360) { notes.push('Heading out of range'); return null; } return (m[1].endsWith('left') ? 'L' : m[1].endsWith('right') ? 'R' : 'H') + String(h).padStart(3, '0'); });
    add(/\bfly runway heading\b/, () => 'RH');
    add(/\b(climb and |descend and )?maintain\s+(\d{3,5})\b(?! knots)/, m => { const a = +m[2]; if (a < 1000 || a > 10000) { notes.push('Altitude out of range'); return null; } return (m[1]?.startsWith('climb') ? 'C' : m[1]?.startsWith('descend') ? 'D' : 'A') + Math.round(a / 100); });
    add(/\bline up and wait\b/, () => 'LUAW');
    add(/\bcleared for takeoff\b/, () => 'CTO');
    add(/\bcleared to land\b/, () => 'CTL' + rwTok);
    add(/\bcleared for the option\b/, () => 'OPT' + rwTok);
    add(/\bcleared touch and go\b/, () => 'TG' + rwTok);
    add(/\bcleared low approach\b/, () => 'LA' + rwTok);
    add(/\bgo around\b/, () => 'GA');
    add(/\bhold short\b/, () => 'HS');
    add(/\bcontact (ground|departure|approach|tampa)\b|\bmonitor ground\b/, () => 'FC');
    add(/\benter (left|right) (downwind|base)\b/, m => 'E' + (m[1] === 'left' ? 'L' : 'R') + (m[2] === 'downwind' ? 'D' : 'B') + rwTok);
    add(/\bstraight in\b/, () => 'SI' + rwTok);
    add(/\b(make )?(left|right) closed traffic\b/, m => (m[2] === 'left' ? 'L' : 'R') + 'CT');
    add(/\bextend (your )?downwind\b/, () => 'EXT');
    add(/\bturn base\b/, () => 'B');
    add(/\bmake (left|right) 360\b/, m => '360' + (m[1] === 'left' ? 'L' : 'R'));
    add(/\bsquawk (\d{4})\b/, m => /^[0-7]{4}$/.test(m[1]) ? 'SQ' + m[1] : null);
    add(/\bident\b/, () => 'ID');
    add(/\b(reduce|increase)( speed)? to (\d{2,3})\b|\bmaintain (\d{2,3}) knots\b/, m => 'S' + (m[3] || m[4]));
    add(/\b(reduce to )?(minimum|final) approach speed\b/, () => 'MAS');
    add(/\bresume normal speed\b/, () => 'RNS');
    add(/\bcontinue\b/, () => 'CONT');
    if (/\btaxi\b/.test(r)) notes.push('Taxi instructions belong to Ground (TPA_GND 121.7); as Tower use hold short, line up and wait, cross, or contact ground');
    if (!found.length && !notes.length) add(/\broger\b/, () => 'ROG');
    return { cmds: found.sort((a, b) => a.i - b.i).map(f => f.tok), notes };
  }
  function parseOne(transcript, conf) {
    const t = numerize(transcript);
    const cs = findCallsign(t);
    if (!cs) return { ok: false, error: 'CALLSIGN?', norm: t, why: 'No aircraft callsign recognized' };
    const { cmds, notes } = commands(cs.rest || t);
    if (notes.length && !cmds.length) return { ok: false, ac: cs.ac, error: 'SAY AGAIN', norm: t, why: notes.join('. ') };
    if (!cmds.length) return { ok: false, ac: cs.ac, error: 'SAY AGAIN', norm: t, why: 'No instruction recognized' };
    if (notes.length) return { ok: false, ac: cs.ac, error: 'CHECK', norm: t, why: notes.join('. '), line: cs.ac.cs + ' ' + cmds.join(' '), needConfirm: true };
    // safety: clearances need high confidence; otherwise ask the controller to confirm
    const critical = cmds.some(c => /^(CTL|CTO|LUAW|TG|OPT|LA|GA)/.test(c));
    const lowConf = conf != null && conf > 0 && conf < 0.55;
    const needConfirm = !cs.exact || cs.ambiguous || (critical && lowConf);
    const why = !cs.exact ? `Callsign matched approximately (${cs.ac.cs})` : cs.ambiguous ? 'More than one aircraft sounds alike' : lowConf ? `Low recognition confidence (${Math.round(conf * 100)}%)` : '';
    return { ok: true, ac: cs.ac, line: cs.ac.cs + ' ' + cmds.join(' '), norm: t, needConfirm, why, score: cs.score + cmds.length * 0.2 + (conf || 0.6) };
  }
  /* try every recognizer alternative, keep the best-scoring interpretation */
  function parseBest(alts) {
    let best = null;
    for (const { t, c } of alts) {
      if (!t) continue;
      const p = parseOne(t, c); p.heard = t;
      if (!best) { best = p; continue; }
      const rank = x => (x.ok ? 10 : x.line ? 5 : x.ac ? 2 : 0) + (x.ok && !x.needConfirm ? 3 : 0) + (x.score || 0);
      if (rank(p) > rank(best)) best = p;
    }
    return best || { ok: false, error: 'NO AUDIO', heard: '' };
  }
  const parse = t => parseOne(t, null);
  return { parse, parseBest, numerize, lev };
})();

/* ===== Push-to-talk + speech recognition =====
   - keeps listening for as long as the key is held (auto-restarts if the engine stops on a pause)
   - 450 ms tail after release so the last word isn't clipped
   - noise suppression / echo cancellation / AGC on the mic stream
   - up to 5 alternatives per phrase, biased toward ATC vocabulary where the browser supports it */
const PTT = (() => {
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  const supported = !!SR;
  let rec = null, holding = false, segs = [], base = 0, interim = '', stream = null, capturing = null, finishing = null, noPhrases = false, lastErr = '';
  function ui(state, text) { if (typeof UI !== 'undefined') UI.pttState(state, text); }
  async function micTrack() {
    if (!navigator.mediaDevices?.getUserMedia) return null;
    try {
      if (!stream || stream.getAudioTracks().every(t => t.readyState === 'ended')) {
        const c = { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 };
        if (AUDIO_CFG.mic && AUDIO_CFG.mic !== 'default') c.deviceId = { exact: AUDIO_CFG.mic };
        stream = await navigator.mediaDevices.getUserMedia({ audio: c });
      }
      return stream.getAudioTracks()[0];
    } catch (e) { return null; }
  }
  function vocabulary() {
    const live = (typeof SIM !== 'undefined' ? SIM.acs : []).filter(a => !a.dead && a.kind !== 'amb');
    const p = new Set(['cleared to land', 'cleared for takeoff', 'line up and wait', 'hold short', 'go around', 'runway one left', 'runway one right',
      'runway one niner left', 'runway one niner right', 'runway two eight', 'runway one zero', 'turn left heading', 'turn right heading', 'fly heading',
      'climb and maintain', 'contact ground', 'contact departure', 'enter left downwind', 'enter right downwind', 'make straight in', 'cleared for the option',
      'cleared touch and go', 'extend downwind', 'turn base', 'niner', 'Tampa', 'traffic']);
    for (const a of live) { p.add(a.tel); if (!a.ga) p.add(`${a.tel} ${PH.group(a.num)}`); }
    return [...p].slice(0, 120);
  }
  function startRec(track) {
    const r = new SR();
    r.lang = AUDIO_CFG.lang; r.continuous = true; r.interimResults = true; r.maxAlternatives = 5;
    if (!noPhrases && 'phrases' in r && window.SpeechRecognitionPhrase) { try { r.phrases = vocabulary().map(x => new SpeechRecognitionPhrase(x, 4.0)); } catch (e) { noPhrases = true; } }
    base = segs.length;
    r.onresult = e => {
      interim = '';
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const res = e.results[i];
        if (res.isFinal) segs[base + i] = Array.from(res).map(a => ({ t: a.transcript.trim(), c: a.confidence }));
        else interim += res[0].transcript;
      }
      ui('listen', currentText());
    };
    r.onerror = e => {
      lastErr = e.error;
      if (e.error === 'phrases-not-supported') { noPhrases = true; return; }
      if (e.error === 'not-allowed' || e.error === 'service-not-allowed') ui('err', 'Microphone blocked — allow mic access for this site (lock icon in the address bar)');
      else if (e.error === 'network') ui('err', 'Speech service unreachable — check your internet connection');
      else if (e.error === 'audio-capture') ui('err', 'No microphone found — pick one under 🎧');
    };
    r.onend = () => {
      if (rec !== r) return;
      if (holding) { setTimeout(() => { if (holding && rec === r) { rec = startRec(track); } }, 60); return; }   // engine stopped on a pause: keep listening
      finish();
    };
    try { track ? r.start(track) : r.start(); } catch (e) { try { r.start(); } catch (e2) { } }
    return r;
  }
  const currentText = () => (segs.filter(Boolean).map(s => s[0].t).join(' ') + ' ' + interim).trim();
  async function begin() {
    if (holding) return;
    if (!supported) { ui('err', 'Voice recognition needs Chrome or Edge — type commands instead'); return; }
    holding = true; segs = []; interim = ''; lastErr = ''; clearTimeout(finishing);
    VOICE.setPtt(true); VOICE.click(0.05, 0.04); ui('listen', '');
    const track = await micTrack();
    if (!holding) return;                                 // released before the mic opened
    if (rec) { try { rec.abort(); } catch (e) { } }
    rec = startRec(track);
  }
  function end() {
    if (!holding) return;
    holding = false; VOICE.setPtt(false); VOICE.click(0.07, 0.05); ui('proc', currentText());
    setTimeout(() => { try { rec && rec.stop(); } catch (e) { finish(); } }, 450);    // tail: don't clip the last word
    finishing = setTimeout(finish, 3500);                                              // safety if the engine never ends
  }
  function finish() {
    clearTimeout(finishing);
    if (!rec) return; const r = rec; rec = null; try { r.abort(); } catch (e) { }
    const final = segs.filter(Boolean);
    const primary = (final.map(s => s[0].t).join(' ') + ' ' + interim).trim();
    if (!primary) { ui(lastErr && lastErr !== 'no-speech' && lastErr !== 'aborted' ? 'err' : 'idle', lastErr && lastErr !== 'no-speech' ? 'Nothing heard (' + lastErr + ')' : 'Nothing heard — hold the key while you speak'); return; }
    // build alternatives: swap each segment's alternatives in turn
    const alts = [{ t: primary, c: final.length ? Math.min(...final.map(s => s[0].c || 0.7)) : null }];
    final.forEach((s, k) => s.slice(1, 5).forEach(a => {
      const t = final.map((x, j) => j === k ? a.t : x[0].t).join(' ') + (interim ? ' ' + interim : '');
      alts.push({ t, c: a.c || null });
    }));
    const p = VPARSE.parseBest(alts);
    if (typeof UI !== 'undefined') UI.voiceResult(primary, p);
  }
  function matches(e) { return e.code === AUDIO_CFG.ptt || (e.type.startsWith('mouse') && ('Mouse' + e.button) === AUDIO_CFG.ptt); }
  function bind() {
    window.addEventListener('keydown', e => {
      if (capturing) { e.preventDefault(); capturing({ code: e.code, label: e.code.replace(/^Key/, '').replace(/^Digit/, '').replace(/(Control|Shift|Alt|Meta)(Left|Right)/, (m, a, b) => b + ' ' + a.replace('Control', 'Ctrl')) }); capturing = null; return; }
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
  return { bind, capture: cb => { capturing = cb; }, supported, begin, end, isHolding: () => holding };
})();
