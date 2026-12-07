'use strict';
/* ===== Generic math / helpers ===== */
const U = {
  NM: 6076.12,          // feet per nautical mile
  KT: 1.68781,          // feet per second per knot
  clamp: (v, a, b) => Math.max(a, Math.min(b, v)),
  n360: h => ((h % 360) + 360) % 360,
  adiff: (a, b) => ((((b - a) % 360) + 540) % 360) - 180, // signed a->b
  brg: (x1, y1, x2, y2) => ((Math.atan2(x2 - x1, y2 - y1) * 180 / Math.PI) + 360) % 360,
  dist: (x1, y1, x2, y2) => Math.hypot(x2 - x1, y2 - y1),
  rand: (a, b) => a + Math.random() * (b - a),
  randi: (a, b) => Math.floor(a + Math.random() * (b - a + 1)),
  pick: a => a[Math.floor(Math.random() * a.length)],
  wpick: (a, wkey = 'w') => { const tot = a.reduce((s, x) => s + x[wkey], 0); let r = Math.random() * tot; for (const x of a) { r -= x[wkey]; if (r <= 0) return x; } return a[a.length - 1]; },
  pad: (n, w) => String(n).padStart(w, '0'),
  chance: p => Math.random() < p,
  rad: d => d * Math.PI / 180,
};

/* ===== FAA JO 7110.65 phraseology helpers (2-4-16 .. 2-4-22) =====
   Every phrase is {t: display text, s: spoken text for TTS}. */
const PH = (() => {
  const ONES = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'niner'];
  const W1 = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine'];
  const TEENS = ['ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen'];
  const TENS = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];
  const ALPHA = { A: 'alpha', B: 'bravo', C: 'charlie', D: 'delta', E: 'echo', F: 'foxtrot', G: 'golf', H: 'hotel', I: 'india', J: 'juliett', K: 'kilo', L: 'lima', M: 'mike', N: 'november', O: 'oscar', P: 'papa', Q: 'quebec', R: 'romeo', S: 'sierra', T: 'tango', U: 'uniform', V: 'victor', W: 'whiskey', X: 'x-ray', Y: 'yankee', Z: 'zulu' };
  const P = (t, s) => ({ t, s: s === undefined ? t : s });
  const words = n => { n = Math.round(n); if (n < 10) return W1[n]; if (n < 20) return TEENS[n - 10]; const t = Math.floor(n / 10), o = n % 10; return TENS[t] + (o ? ' ' + W1[o] : ''); };
  const digits = s => [...String(s)].map(c => /[0-9]/.test(c) ? ONES[+c] : c === '.' ? 'point' : (ALPHA[c.toUpperCase()] || c)).join(' ');
  // group form for air carrier flight numbers (2-4-20): "Delta Eighty-Eight Ninety"
  const group = num => {
    const s = String(num).replace(/^0+/, '') || '0';
    if (s.length <= 2) return words(+s);
    if (s.length === 3) { return s[1] === '0' ? digits(s) : digits(s[0]) + ' ' + words(+s.slice(1)); }
    if (s.length === 4) { const a = s.slice(0, 2), b = s.slice(2); if (b === '00') return words(+a) + ' hundred'; if (b[0] === '0') return words(+a) + ' ' + digits(b); return words(+a) + ' ' + words(+b); }
    return digits(s);
  };
  const rwyT = id => id.replace(/^0/, '');
  const rwySp = id => { const m = id.match(/^0?(\d+)([LRC]?)$/); return digits(m[1]) + (m[2] === 'L' ? ' left' : m[2] === 'R' ? ' right' : m[2] === 'C' ? ' center' : ''); };
  const rwy = id => P('Runway ' + rwyT(id), 'runway ' + rwySp(id));
  const rwyBare = id => P(rwyT(id), rwySp(id));
  const hdg = h => { const s = U.pad(Math.round(U.n360(h)) || 360, 3); return P('heading ' + s, 'heading ' + digits(s)); };
  const altT = a => a.toLocaleString('en-US');
  const altS = a => { const th = Math.floor(a / 1000), h = Math.round((a % 1000) / 100); let s = ''; if (th) s += digits(String(th)) + ' thousand'; if (h) s += (s ? ' ' : '') + ONES[h] + ' hundred'; return s || 'zero'; };
  const alt = a => P(altT(a), altS(a));
  const freq = f => P(f, digits(f));
  const wind = (d, s) => { if (s < 3) return P('wind calm'); const dd = U.pad(Math.round(d / 10) * 10 || 360, 3); return P(`wind ${dd} at ${s}`, `wind ${digits(dd)} at ${digits(String(s))}`); };
  const num = n => P(String(n), words(n));
  const join = (parts, sep = ', ') => P(parts.filter(Boolean).map(p => p.t).join(sep), parts.filter(Boolean).map(p => p.s).join(sep));
  const cap = p => P(p.t.charAt(0).toUpperCase() + p.t.slice(1), p.s);
  const clock = c => P(`${c} o'clock`, `${words(c)} o'clock`);
  const miles = n => n <= 1 ? P('1 mile', 'one mile') : P(`${n} miles`, `${words(n)} miles`);
  const dirWord = h => ['northbound', 'northeastbound', 'eastbound', 'southeastbound', 'southbound', 'southwestbound', 'westbound', 'northwestbound'][Math.round(U.n360(h) / 45) % 8];
  return { P, words, digits, group, rwy, rwyBare, rwyT, rwySp, hdg, alt, altT, altS, freq, wind, num, join, cap, clock, miles, dirWord, ALPHA };
})();
