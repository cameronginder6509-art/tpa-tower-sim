'use strict';
/* ===== Real-world weather =====
   METAR: Iowa Environmental Mesonet current obs for KTPA (CORS enabled).
   Radar: RainViewer composite reflectivity tiles, converted into STARS WX levels 1-6. */
const WX = (() => {
  const W = { metar: null, radarTime: null, grid: null, res: 0.5, half: 60, status: 'NOT LOADED', levelsDrawn: null, img: null };
  const N = Math.round(2 * 60 / 0.5);   // 240 x 240 cells of 0.5 NM around TPA

  function parseMetar(raw) {
    const out = { raw, dir: null, spd: 0, gust: null, altim: '29.92', temp: 20, dew: 15 };
    const w = raw.match(/\s(\d{3}|VRB)(\d{2,3})(?:G(\d{2,3}))?KT/);
    if (w) { out.dir = w[1] === 'VRB' ? null : +w[1]; out.spd = +w[2]; out.gust = w[3] ? +w[3] : null; }
    const a = raw.match(/\sA(\d{4})/); if (a) out.altim = (a[1].slice(0, 2) + '.' + a[1].slice(2));
    const t = raw.match(/\s(M?\d{2})\/(M?\d{2})?\s/); if (t) { out.temp = +t[1].replace('M', '-'); if (t[2]) out.dew = +t[2].replace('M', '-'); }
    return out;
  }
  async function fetchMetar() {
    const ctl = new AbortController(); const tm = setTimeout(() => ctl.abort(), 6000);
    try {
      const r = await fetch('https://mesonet.agron.iastate.edu/api/1/currents.json?station=TPA&network=FL_ASOS', { signal: ctl.signal });
      const j = await r.json(); const raw = j.data?.[0]?.raw;
      if (!raw) throw new Error('no METAR');
      W.metar = parseMetar(raw); return W.metar;
    } finally { clearTimeout(tm); }
  }

  /* --- radar --- */
  const Z = 7, TS = 256;
  const gx = lon => (lon + 180) / 360 * TS * (1 << Z);
  const gy = lat => { const r = lat * Math.PI / 180; return (1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2 * TS * (1 << Z); };
  const nmToLL = (xnm, ynm) => ({ lat: D.ARP.lat + ynm / 60, lon: D.ARP.lon + (xnm * U.NM + 1400) / (U.NM * 60 * Math.cos(D.ARP.lat * Math.PI / 180)) });
  /* RainViewer's free palette (blue -> yellow -> orange -> red -> magenta) mapped to NWS VIP levels */
  function level(r, g, b, a) {
    if (a < 40) return 0;
    if (b > r && b > g * 0.8) { const br = r + g + b; return br > 330 ? 2 : 1; }           // blues: light/moderate rain
    if (r > 180 && g > 170 && b < 120) return 3;                                             // yellow
    if (r > 180 && g > 90) return 4;                                                         // orange
    if (r > 150 && g <= 90 && b < 120) return 5;                                             // red
    if (r > 150 && b >= 120) return 6;                                                       // magenta / white cores
    if (a < 200) return 1;                                                                   // translucent beige = very light
    return 1;
  }
  async function loadRadar() {
    W.status = 'LOADING';
    const ctl = new AbortController(); const tm = setTimeout(() => ctl.abort(), 9000);
    try {
      const m = await (await fetch('https://api.rainviewer.com/public/weather-maps.json', { signal: ctl.signal })).json();
      const fr = m.radar.past[m.radar.past.length - 1];
      const cx = gx(D.ARP.lon), cy = gy(D.ARP.lat);
      const tx0 = Math.floor(cx / TS) - 1, ty0 = Math.floor(cy / TS) - 1;
      const cv = document.createElement('canvas'); cv.width = cv.height = TS * 3;
      const g = cv.getContext('2d', { willReadFrequently: true });
      await Promise.all([0, 1, 2].flatMap(i => [0, 1, 2].map(j => new Promise(res => {
        const img = new Image(); img.crossOrigin = 'anonymous';
        img.onload = () => { g.drawImage(img, i * TS, j * TS); res(); }; img.onerror = res;
        img.src = `${m.host}${fr.path}/${TS}/${Z}/${tx0 + i}/${ty0 + j}/2/1_1.png`;
      }))));
      const px = g.getImageData(0, 0, cv.width, cv.height).data;
      const grid = new Uint8Array(N * N);
      let wet = 0;
      for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
        const xnm = -W.half + (i + 0.5) * W.res, ynm = W.half - (j + 0.5) * W.res;
        const ll = nmToLL(xnm, ynm);
        const X = Math.floor(gx(ll.lon) - tx0 * TS), Y = Math.floor(gy(ll.lat) - ty0 * TS);
        if (X < 0 || Y < 0 || X >= cv.width || Y >= cv.height) continue;
        const k = (Y * cv.width + X) * 4, L = level(px[k], px[k + 1], px[k + 2], px[k + 3]);
        grid[j * N + i] = L; if (L) wet++;
      }
      W.grid = grid; W.radarTime = new Date(fr.time * 1000); W.status = wet ? 'OK' : 'OK (NO PRECIP)'; W.levelsDrawn = null;
    } catch (e) { W.status = 'WX NOT AVAILABLE'; }
    finally { clearTimeout(tm); }
  }
  /* Build an overlay image: levels 1-3 dim blue-gray, 4-6 dim mustard; 2/5 light stipple, 3/6 dense stipple */
  function overlay(enabled) {
    const key = enabled.join('');
    if (!W.grid) return null;
    if (W.levelsDrawn === key && W.img) return W.img;
    const S = 4, cv = document.createElement('canvas'); cv.width = cv.height = N * S;
    const g = cv.getContext('2d');
    const base = [null, '#1d3147', '#1d3147', '#1d3147', '#433e1c', '#433e1c', '#433e1c'];
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      const L = W.grid[j * N + i]; if (!L || !enabled[L - 1]) continue;
      g.fillStyle = base[L]; g.fillRect(i * S, j * S, S, S);
      if (L === 2 || L === 5 || L === 3 || L === 6) {
        g.fillStyle = L >= 4 ? '#8a7f36' : '#3f6a95';
        const dense = L === 3 || L === 6;
        for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) if (dense ? (x + y) % 2 === 0 : (x % 2 === 0 && y % 2 === 0 && (x + y) % 4 === 0)) g.fillRect(i * S + x, j * S + y, 1, 1);
      }
    }
    W.img = cv; W.levelsDrawn = key; return cv;
  }
  function start() {
    loadRadar();
    setInterval(loadRadar, 5 * 60 * 1000);
    setInterval(async () => {
      try {
        const m = await fetchMetar();
        if (typeof SIM !== 'undefined' && SIM.wx && SIM.wx.real && m.raw !== SIM.wx.raw) {
          const mag = m.dir == null ? 360 : Math.round(D.toMag(m.dir) / 10) * 10 || 360;
          Object.assign(SIM.wx, { raw: m.raw, dir: mag, spd: m.spd, gust: m.gust, vrb: m.dir == null, altim: m.altim, temp: m.temp, dew: m.dew });
          SIM.wx.atis = String.fromCharCode(((SIM.wx.atis.charCodeAt(0) - 65 + 1) % 26) + 65);
          SIM.log('info', `ATIS ${SIM.wx.atis} current: ${SIM.metar()}`);
        }
      } catch (e) { /* keep last */ }
    }, 10 * 60 * 1000);
  }
  return { W, fetchMetar, loadRadar, overlay, start, parseMetar, N };
})();
