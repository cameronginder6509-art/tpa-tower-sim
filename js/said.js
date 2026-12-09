'use strict';
/* ===== SAID (Saab Surface Awareness Initiative Display) ===== */
const SAID = (() => {
  const S = { scale: 0.075, cx: 900, cy: 0, rot: 0, night: false, vectors: false, db: true, ldr: 2, char: 1, hist: [] };
  const DEF = { scale: 0.075, cx: 900, cy: 0, rot: 0 };
  let cv, ctx, W = 0, H = 0, dcb;
  const PAL = {
    day: { bg: '#005d7a', twy: '#3b3b3b', ramp: '#3b3b3b', rwy: '#000000', bldg: '#5d5d5d', tgt: '#38d6ec', db: '#ffffff', dbg: '#2bdc2b', vec: '#2a5cff' },
    night: { bg: '#00243a', twy: '#2a2a2a', ramp: '#262626', rwy: '#000000', bldg: '#3c3c3c', tgt: '#30b8cc', db: '#c8c8c8', dbg: '#22b022', vec: '#2244cc' },
  };
  const pal = () => S.night ? PAL.night : PAL.day;
  const R = th => { const r = U.rad(S.rot); return [Math.cos(r), Math.sin(r)]; };
  const toScr = (x, y) => { const [c, s] = R(); const dx = x - S.cx, dy = y - S.cy; const rx = dx * c - dy * s, ry = dx * s + dy * c; return [W / 2 + rx * S.scale, H / 2 - ry * S.scale]; };
  const fromScr = (sx, sy) => { const [c, s] = R(); const rx = (sx - W / 2) / S.scale, ry = -(sy - H / 2) / S.scale; return [rx * c + ry * s + S.cx, -rx * s + ry * c + S.cy]; };
  const P = D.P;
  const font = px => `${Math.round(px * (0.85 + S.char * 0.15))}px "Consolas","Lucida Console",monospace`;

  // Static airport polygons in SAID screen-pixel space (from the reference picture)
  const RAMPS = [
    [[748, 365], [862, 365], [862, 445], [812, 470], [800, 520], [800, 660], [855, 690], [748, 690]],
    [[888, 365], [985, 365], [985, 690], [905, 690], [905, 620], [955, 610], [965, 470], [940, 400], [888, 400]],
    [[1070, 360], [1135, 360], [1135, 460], [1070, 460]], [[1070, 540], [1240, 540], [1240, 700], [1070, 700]],
    [[1070, 800], [1375, 800], [1375, 850], [1070, 850]], [[1190, 680], [1480, 700], [1480, 712], [1190, 705]],
  ];
  const BLDGS = [
    [[760, 410], [855, 380], [865, 410], [810, 460], [790, 640], [845, 640], [850, 655], [760, 655]],
    [[895, 380], [970, 410], [975, 670], [905, 670], [900, 610], [945, 600], [950, 470], [925, 420], [895, 410]],
    [[838, 480], [915, 480], [915, 520], [838, 520]], [[848, 530], [900, 530], [905, 595], [845, 595]],
    [[912, 285], [975, 285], [975, 320], [912, 320]], [[1088, 375], [1130, 375], [1130, 445], [1088, 445]],
    [[1078, 560], [1130, 560], [1130, 615], [1078, 615]], [[1150, 595], [1238, 595], [1238, 690], [1150, 690]],
    [[1075, 815], [1180, 815], [1180, 845], [1075, 845]], [[1185, 812], [1365, 812], [1365, 842], [1185, 842]],
    [[795, 822], [845, 822], [845, 860], [795, 860]], [[862, 830], [930, 830], [930, 895], [862, 895]], [[806, 200], [812, 200], [812, 300], [806, 300]],
  ];
  const HUB = { c: [876, 463], r: 11, airsides: [[805, 420], [945, 425], [810, 605], [935, 600]] };

  function init(canvas, dcbEl) {
    cv = canvas; ctx = cv.getContext('2d'); dcb = dcbEl; buildDcb();
    cv.addEventListener('wheel', e => { e.preventDefault(); S.hist.push({ ...S }); const f = e.deltaY > 0 ? 1 / 1.15 : 1.15; const [wx, wy] = fromScr(e.offsetX, e.offsetY); S.scale = U.clamp(S.scale * f, 0.01, 0.6); const [nx, ny] = fromScr(e.offsetX, e.offsetY); S.cx += wx - nx; S.cy += wy - ny; buildDcb(); }, { passive: false });
    let drag = null;
    let dbDrag = null;
    cv.addEventListener('mousedown', e => {
      if (e.button === 1) { e.preventDefault(); const ac = pick(e.offsetX, e.offsetY); if (ac) ac.hl = !ac.hl; return; }
      if (e.button > 2) return;
      const hit = SIM.acs.find(a => a._sdb && e.offsetX >= a._sdb[0] && e.offsetX <= a._sdb[2] && e.offsetY >= a._sdb[1] && e.offsetY <= a._sdb[3]);
      if (hit && !e.altKey) { dbDrag = { ac: hit, x: e.offsetX, y: e.offsetY, ox: hit._sdb[4], oy: hit._sdb[5], moved: false }; return; }
      drag = { x: e.offsetX, y: e.offsetY, cx: S.cx, cy: S.cy, moved: false };
    });
    window.addEventListener('mousemove', e => {
      if (!dbDrag) return; const r = cv.getBoundingClientRect(); const dx = e.clientX - r.left - dbDrag.x, dy = e.clientY - r.top - dbDrag.y;
      if (Math.abs(dx) + Math.abs(dy) > 3) dbDrag.moved = true;
      if (dbDrag.moved) dbDrag.ac.adb = { dx: dbDrag.ox + dx, dy: dbDrag.oy + dy };
    });
    window.addEventListener('mouseup', e => { if (!dbDrag) return; const d = dbDrag; dbDrag = null; if (!d.moved) UI.slew(d.ac, e); });
    window.addEventListener('mousemove', e => {
      if (!drag) return; const r = cv.getBoundingClientRect(); const sx = e.clientX - r.left, sy = e.clientY - r.top;
      if (Math.abs(sx - drag.x) + Math.abs(sy - drag.y) > 4) drag.moved = true;
      if (drag.moved) { S.cx = drag.cx; S.cy = drag.cy; const [ax, ay] = fromScr(drag.x, drag.y), [bx, by] = fromScr(sx, sy); S.cx = drag.cx - (bx - ax); S.cy = drag.cy - (by - ay); }
    });
    window.addEventListener('mouseup', e => { if (!drag) return; const d = drag; drag = null; if (!d.moved) UI.slew(pick(d.x, d.y), e); });
    cv.addEventListener('contextmenu', e => e.preventDefault());
  }
  const visible = ac => !ac.air || (ac.alt < D.ELEV + 1600 && SIM.distNm(ac) < 4.5);
  function pick(sx, sy) {
    let best = null, bd = 16;
    for (const ac of SIM.acs) { if (!visible(ac)) continue; const [x, y] = toScr(ac.x, ac.y); const d = Math.hypot(x - sx, y - sy); if (d < bd) { bd = d; best = ac; } if (ac._sdb && sx >= ac._sdb[0] && sx <= ac._sdb[2] && sy >= ac._sdb[1] && sy <= ac._sdb[3]) return ac; }
    return best;
  }
  function btn(html, opts = {}) {
    const b = document.createElement('div'); b.className = 'abtn' + (opts.cls ? ' ' + opts.cls : '') + (opts.span ? ' span2' : '');
    b.innerHTML = html; if (opts.click) b.addEventListener('click', e => { opts.click(e); buildDcb(); });
    if (opts.wheel) b.addEventListener('wheel', e => { e.preventDefault(); opts.wheel(e.deltaY > 0 ? -1 : 1); buildDcb(); }, { passive: false });
    return b;
  }
  const onoff = (on) => on ? '<span class="y">ON</span>/OFF' : 'ON/<span class="y">OFF</span>';
  function buildDcb() {
    if (!dcb) return; dcb.innerHTML = '';
    const rng = Math.round(1 / S.scale * 20);
    const cells = [
      btn(`RANGE<br>${rng}`, { span: true, click: e => { S.scale *= e.shiftKey ? 1 / 1.25 : 1.25; }, wheel: d => { S.scale *= d > 0 ? 1.15 : 1 / 1.15; } }),
      btn('MAP<br>RPOS', { click: () => { S.cx = DEF.cx; S.cy = DEF.cy; } }), btn('UNDO', { click: () => { const h = S.hist.pop(); if (h) Object.assign(S, { scale: h.scale, cx: h.cx, cy: h.cy, rot: h.rot }); } }),
      btn('PREF', { cls: 'top' }), btn('BRITE'), btn('', { span: true, cls: 'blank' }), btn('TOOLS', { span: true }),
      btn(`VECTOR<br>${onoff(S.vectors)}`, { click: () => { S.vectors = !S.vectors; } }), btn('TEMP DATA'), btn('LOCAL<br>1Ø1-188'), btn('DB<br>AREA'),
      btn(`DB<br>${onoff(S.db)}`, { click: () => { S.db = !S.db; } }), btn('TRK<br>SUSP'), btn(`DCB<br>${onoff(true)}`),
      btn('ROTATE', { click: () => { S.hist.push({ ...S }); S.rot = (S.rot + 90) % 360; } }), btn('DEFAULT', { click: () => { S.hist.push({ ...S }); Object.assign(S, DEF); } }),
      btn(`${S.night ? 'DAY/<span class="y">NITE</span>' : '<span class="y">DAY</span>/NITE'}`, { click: () => { S.night = !S.night; } }),
      btn('CHAR<br>SIZE', { click: () => { S.char = (S.char + 1) % 4; } }),
      btn(`VECTOR<br>${5}`), btn(`LDR LNG<br>${S.ldr}`, { click: () => { S.ldr = (S.ldr + 1) % 6; } }), btn('LOCAL<br>189-276'), btn('DB EDIT'), btn('INIT<br>CNTL'), btn('TERM<br>CNTL'),
      btn('<span class="g">ONLINE</span>'),
    ];
    // grid layout matching the reference: two rows, RANGE/TOOLS/blank span both rows
    const order = [0, 1, 14, 2, 15, 3, 16, 4, 17, 5, 6, 7, 18, 8, 19, 9, 20, 10, 21, 11, 22, 12, 23, 13, 24];
    order.forEach(i => dcb.appendChild(cells[i]));
  }
  function poly(pts, fill) { ctx.fillStyle = fill; ctx.beginPath(); pts.forEach(([px, py], i) => { const p = P(px, py); const [x, y] = toScr(p.x, p.y); i ? ctx.lineTo(x, y) : ctx.moveTo(x, y); }); ctx.closePath(); ctx.fill(); }
  function seg(a, b, width, color, cap = 'round') { const [x1, y1] = toScr(a.x, a.y), [x2, y2] = toScr(b.x, b.y); ctx.strokeStyle = color; ctx.lineWidth = Math.max(1, width * S.scale); ctx.lineCap = cap; ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke(); }
  function drawAirport() {
    const p = pal();
    for (const r of RAMPS) poly(r, p.ramp);
    for (const [a, b] of D.EDGES) seg(D.NODES[a], D.NODES[b], 80, p.twy);
    for (const s in D.EXITS) for (const e of D.EXITS[s]) seg(e.rp, D.NODES[e.node], 80, p.twy);
    for (const b of BLDGS) poly(b, p.bldg);
    const hc = P(...HUB.c); for (const a of HUB.airsides) seg(hc, P(...a), 70, p.bldg, 'butt');
    for (const a of HUB.airsides) { const q = P(...a); const [x, y] = toScr(q.x, q.y); ctx.fillStyle = p.bldg; ctx.beginPath(); ctx.arc(x, y, 230 * S.scale, 0, 7); ctx.fill(); }
    { const [x, y] = toScr(hc.x, hc.y); ctx.fillStyle = p.bldg; ctx.beginPath(); ctx.arc(x, y, 150 * S.scale, 0, 7); ctx.fill(); }
    for (const s in D.STRIPS) {
      const r = D.RWY[D.STRIPS[s][0]];
      const ext = k => ({ x: r.thr.x + r.dir.x * k, y: r.thr.y + r.dir.y * k }), ext2 = k => ({ x: r.end.x + r.dir.x * k, y: r.end.y + r.dir.y * k });
      seg(ext(-380), ext(0), 210, p.ramp, 'butt'); seg(ext2(0), ext2(380), 210, p.ramp, 'butt');   // blast pads
      seg(r.thr, r.end, 150, p.rwy, 'butt');
      seg(ext(-300), ext(-40), 150, p.rwy, 'butt'); seg(ext2(40), ext2(300), 150, p.rwy, 'butt');   // displaced / overrun blocks
    }
    // runway status: highlight occupied runways subtly, labels at ends
    ctx.font = font(11); ctx.fillStyle = '#9fb7c0'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    for (const id in D.RWY) { const r = D.RWY[id]; const q = { x: r.thr.x - r.dir.x * 420, y: r.thr.y - r.dir.y * 420 }; const [x, y] = toScr(q.x, q.y); ctx.fillText(PH.rwyT(id), x, y); }
    // taxiway labels
    ctx.fillStyle = '#c8c8c8'; ctx.font = font(10);
    const lbl = [['J', 'J4'], ['B', 'B4'], ['E', 'E4'], ['C', 'CX'], ['J', 'JX'], ['T', 'T4'], ['S', 'S3'], ['W', 'T_W']];
    if (S.scale > 0.05) for (const [t, n] of lbl) { const q = D.NODES[n]; const [x, y] = toScr(q.x + 120, q.y + 140); ctx.fillText(t, x, y); }
    ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
  }
  function drawTargets() {
    const p = pal(), blink = Math.floor(performance.now() / 500) % 2 === 0;
    for (const ac of SIM.acs) {
      ac._sdb = null;
      if (!visible(ac)) continue;
      const [x, y] = toScr(ac.x, ac.y);
      if (x < -50 || y < -50 || x > W + 50 || y > H + 50) continue;
      if (S.vectors && ac.gs > 3) { const v = ac.gs * U.KT * 20, [vx, vy] = toScr(ac.x + Math.sin(U.rad(ac.hdg)) * v, ac.y + Math.cos(U.rad(ac.hdg)) * v); ctx.strokeStyle = p.vec; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(vx, vy); ctx.stroke(); }
      // aircraft icon: orange for heavies (CWT A-C), cyan for everything else
      const heavy = 'ABC'.includes(ac.ti.cwt);
      const sz = heavy ? 11 : ac.ti.cat === 'P' ? 6 : 8.5;
      const alert = ALERTS.some(a => a.acs.includes(ac));
      drawPlane(x, y, ac.hdg - S.rot, sz, alert && blink ? '#ff2020' : heavy ? '#ff8f1f' : ac.kind === 'amb' ? '#7fb6c4' : '#3fd6ee');
      if (UI.sel === ac) { ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 1; ctx.strokeRect(x - sz - 3, y - sz - 3, sz * 2 + 6, sz * 2 + 6); }
      if (!S.db) continue;
      const L = 14 + S.ldr * 8;
      let ex = x + L * 0.75, ey = y - L * 0.75;
      if (ac.adb) { ex = x + ac.adb.dx; ey = y + ac.adb.dy; }
      const lh = Math.round(14 * (0.85 + S.char * 0.15));
      { const bx = U.clamp(x, ex - 2, ex + 90), by = U.clamp(y, ey - lh * 2 + 4, ey + 2); const L2 = Math.hypot(bx - x, by - y);
        if (L2 > sz + 2) { ctx.strokeStyle = ac.hl ? '#3f9bff' : p.dbg; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(x + (bx - x) / L2 * (sz + 1), y + (by - y) / L2 * (sz + 1)); ctx.lineTo(bx, by); ctx.stroke(); } }
      const calling = ac.awaiting != null && ac.onFreq;
      ctx.font = font(14);
      const z = t => t.replace(/0/g, 'Ø');
      const where = ac.phase === 'push' ? 'P/B' : ac.kind === 'amb' ? '' : (ac.dest === 'KTPA' ? 'TPA' : (ac.dest || '').replace(/^K/, ''));
      const l1 = z(ac.cs);
      const l2 = z(`${ac.type} ${where}`) + (ac.air ? ' ' + z(U.pad(Math.round(ac.alt / 100), 3)) : '');
      const dbc = alert ? '#ff4040' : ac.hl ? '#3f9bff' : p.dbg;
      ctx.fillStyle = calling && blink ? '#ffff70' : (ac.ca ? '#ff4040' : dbc);
      ctx.fillText(l1, ex, ey - lh);
      ctx.fillStyle = dbc; ctx.fillText(l2, ex, ey);
      ex += 2;
      ac._sdb = [ex - 8, ey - lh * 2, ex + 110, ey + 4, ex - x, ey - y];
    }
  }
  function drawPlane(x, y, hdg, sz, col) {
    ctx.save(); ctx.translate(x, y); ctx.rotate(U.rad(hdg)); ctx.scale(sz / 10, sz / 10);
    ctx.fillStyle = col; ctx.beginPath();
    ctx.moveTo(0, -10); ctx.lineTo(1.6, -6); ctx.lineTo(1.6, -2.5); ctx.lineTo(10, 1.5); ctx.lineTo(10, 3.4); ctx.lineTo(1.6, 1.2);
    ctx.lineTo(1.3, 6.5); ctx.lineTo(4.2, 8.6); ctx.lineTo(4.2, 10); ctx.lineTo(0, 9); ctx.lineTo(-4.2, 10); ctx.lineTo(-4.2, 8.6); ctx.lineTo(-1.3, 6.5);
    ctx.lineTo(-1.6, 1.2); ctx.lineTo(-10, 3.4); ctx.lineTo(-10, 1.5); ctx.lineTo(-1.6, -2.5); ctx.lineTo(-1.6, -6); ctx.closePath(); ctx.fill();
    ctx.restore();
  }
  let ALERTS = [], alertSaid = {};
  function safetyLogic() {
    const out = [];
    for (const s in D.STRIPS) {
      if (!SIM.stripActive(s)) continue;
      const occ = SIM.occupants(s);
      const arr = SIM.acs.find(a => a.air && !a.dead && a.nav.mode === 'final' && D.RWY[a.nav.rwy].strip === s && SIM.along(a, a.nav.rwy) > -0.9 * U.NM && SIM.along(a, a.nav.rwy) < 0);
      if (arr && occ.length && arr.clr !== 'low') out.push({ k: s + 'A', text: `ARRIVAL RWY ${PH.rwyT(arr.nav.rwy)} OCCUPIED`, acs: [arr, ...occ] });
      const fast = occ.filter(o => o.gs > 40 && (o.phase === 'roll' || o.phase === 'tgroll'));
      if (fast.length && occ.length > 1) out.push({ k: s + 'D', text: `RWY ${PH.rwyT(fast[0].depRwy || s)} DEPARTURE CONFLICT`, acs: occ });
    }
    ALERTS = out;
    for (const a of out) if (!alertSaid[a.k] || SIM.t - alertSaid[a.k] > 20) {        // aural alert once per event
      alertSaid[a.k] = SIM.t;
      SIM.log('viol', `ASDE-X: ${a.text} — ${a.acs.map(o => o.cs).join(', ')}`);
      if (typeof VOICE !== 'undefined' && VOICE.alert) VOICE.alert('Warning, ' + a.text.toLowerCase().replace(/rwy/, 'runway'));
    }
  }
  function drawAlerts() {
    if (!ALERTS.length) return;
    const blink = Math.floor(performance.now() / 400) % 2 === 0;
    ctx.font = font(16); ctx.textAlign = 'center';
    ALERTS.forEach((a, i) => {
      const w = ctx.measureText(a.text).width + 24, y = 54 + i * 28;
      ctx.fillStyle = blink ? '#c00000' : '#7a0000'; ctx.fillRect(W / 2 - w / 2, y - 18, w, 24);
      ctx.fillStyle = '#ffffff'; ctx.fillText(a.text, W / 2, y);
    });
    ctx.textAlign = 'left';
  }
  function drawHeader() {
    const z = SIM.zulu();
    ctx.font = font(14); ctx.fillStyle = '#18e018'; ctx.textAlign = 'right';
    ctx.fillText(`${U.pad(z.getUTCMonth() + 1, 2)}/${U.pad(z.getUTCDate(), 2)}/${String(z.getUTCFullYear()).slice(2)}`.replace(/0/g, 'Ø'), W - 40, 70);
    ctx.fillText(`${U.pad(z.getUTCHours(), 2)}${U.pad(z.getUTCMinutes(), 2)}/${U.pad(z.getUTCSeconds(), 2)}`.replace(/0/g, 'Ø'), W - 40, 88);
    ctx.textAlign = 'left';
    // runway occupancy status box
    ctx.font = font(12); let y = 70;
    for (const s in D.STRIPS) {
      const occ = SIM.occupants(s); const name = D.STRIP_NAME[s];
      ctx.fillStyle = occ.length ? '#ffcc00' : (SIM.stripActive(s) ? '#7fd0e0' : '#6b8790');
      ctx.fillText(`${name.padEnd(7)} ${occ.length ? 'OCCUPIED ' + occ.map(o => o.cs).join(' ') : SIM.stripActive(s) ? 'CLEAR' : 'INACTIVE'}`, 20, y); y += 16;
    }
  }
  function draw() {
    if (!cv) return;
    const w = cv.clientWidth, h = cv.clientHeight;
    if (w !== W || h !== H) { W = cv.width = w; H = cv.height = h; }
    if (!W || !H) return;
    ctx.fillStyle = pal().bg; ctx.fillRect(0, 0, W, H);
    drawAirport(); drawTargets(); drawHeader(); drawAlerts();
  }
  function fit() { if (!cv) return; const h = cv.clientHeight || 800; S.scale = DEF.scale = U.clamp(Math.min(h / 11800, (cv.clientWidth || 1200) / 12500), 0.03, 0.2); }
  return { init, draw, S, fit, safety: safetyLogic };
})();
