'use strict';
/* ===== STARS (TDW) display — CRC style ===== */
const STARS = (() => {
  const S = {
    range: 12, rr: 5, wx: [true, true, true, true, true, true], cx: 0, cy: 0, ldrDir: 'N', ldr: 2, char: 1, brite: 1, icons: false, ssa: true, placeCntr: false,
    ptl: 1.0, ptlOwn: true, ptlAll: false, histN: 5, aux: false,
    maps: { NORTH_H: true, SOUTH_H: false, SAT: true, FINAL_1: true, EMERGCY: false, CLASBC1: false },
  };
  let cv, ctx, W = 0, H = 0, dcb;
  const LDR_DIRS = { N: [0, -1], NE: [0.7, -0.7], E: [1, 0], SE: [0.7, 0.7], S: [0, 1], SW: [-0.7, 0.7], W: [-1, 0], NW: [-0.7, -0.7] };
  const COL = { map: '#8c8c00', ring: '#4a4a4a', text: '#00d000', owned: '#ffffff', other: '#00c800', ldb: '#00b400', hist: ['#2040ff', '#1a36d0', '#152ca8', '#102280', '#0c1a60', '#081448', '#061038', '#040c28'], ca: '#ff3030', compass: '#909090', hl: '#3f9bff' };
  const nm = v => v / U.NM;
  const toScr = (xnm, ynm) => { const sc = Math.min(W, H) / (2 * S.range); return [W / 2 + (xnm - S.cx) * sc, H / 2 - (ynm - S.cy) * sc]; };
  const fromScr = (sx, sy) => { const sc = Math.min(W, H) / (2 * S.range); return [(sx - W / 2) / sc + S.cx, -(sy - H / 2) / sc + S.cy]; };
  const llnm = (lat, lon) => { const p = D.ll(lat, lon); return [nm(p.x), nm(p.y)]; };
  const font = (px, bold) => `${bold ? 'bold ' : ''}${Math.round(px * (0.85 + S.char * 0.15))}px "Consolas","Lucida Console",monospace`;

  function init(canvas, dcbEl) {
    cv = canvas; ctx = cv.getContext('2d'); dcb = dcbEl;
    buildDcb();
    cv.addEventListener('wheel', e => { e.preventDefault(); S.range = U.clamp(Math.round(S.range * (e.deltaY > 0 ? 1.15 : 1 / 1.15) * 10) / 10, 2, 60); buildDcb(); }, { passive: false });
    let drag = null;
    let dbDrag = null;
    cv.addEventListener('mousedown', e => {
      if (e.button === 1) { e.preventDefault(); const ac = pick(e.offsetX, e.offsetY); if (ac) ac.hl = !ac.hl; return; }
      if (e.button > 2) return;
      const hit = SIM.acs.find(a => a._db && e.offsetX >= a._db[0] && e.offsetX <= a._db[2] && e.offsetY >= a._db[1] && e.offsetY <= a._db[3]);
      if (hit && !e.altKey) { dbDrag = { ac: hit, x: e.offsetX, y: e.offsetY, ox: hit._db[4], oy: hit._db[5], moved: false }; return; }
      drag = { x: e.offsetX, y: e.offsetY, cx: S.cx, cy: S.cy, moved: false };
    });
    window.addEventListener('mousemove', e => {
      if (!dbDrag) return; const r = cv.getBoundingClientRect(); const dx = e.clientX - r.left - dbDrag.x, dy = e.clientY - r.top - dbDrag.y;
      if (Math.abs(dx) + Math.abs(dy) > 3) dbDrag.moved = true;
      if (dbDrag.moved) dbDrag.ac.sdb = { dx: dbDrag.ox + dx, dy: dbDrag.oy + dy };
    });
    window.addEventListener('mouseup', e => { if (!dbDrag) return; const d = dbDrag; dbDrag = null; if (!d.moved) UI.slew(d.ac, e); });
    window.addEventListener('mousemove', e => {
      if (!drag) return; const r = cv.getBoundingClientRect(); const dx = e.clientX - r.left - drag.x, dy = e.clientY - r.top - drag.y;
      if (Math.abs(dx) + Math.abs(dy) > 4) drag.moved = true;
      if (drag.moved) { const sc = Math.min(W, H) / (2 * S.range); S.cx = drag.cx - dx / sc; S.cy = drag.cy + dy / sc; }
    });
    window.addEventListener('mouseup', e => {
      if (!drag) return; const d = drag; drag = null;
      if (d.moved) return;
      if (S.placeCntr) { const [x, y] = fromScr(d.x, d.y); S.cx = x; S.cy = y; S.placeCntr = false; buildDcb(); return; }
      const ac = pick(d.x, d.y); UI.slew(ac, e);
    });
    cv.addEventListener('contextmenu', e => e.preventDefault());
  }
  function pick(sx, sy) {
    let best = null, bd = 16;
    for (const ac of SIM.acs) {
      if (!visible(ac)) continue; const p = ac.disp || ac; const [x, y] = toScr(nm(p.x), nm(p.y));
      const d = Math.hypot(x - sx, y - sy); if (d < bd) { bd = d; best = ac; }
      // allow clicking the data block too
      if (ac._db && sx >= ac._db[0] && sx <= ac._db[2] && sy >= ac._db[1] && sy <= ac._db[3]) return ac;
    }
    return best;
  }
  // Radar-derived targets only: anything on the ground or reporting 000 is filtered (no ground clutter)
  const visible = ac => ac.air && Math.round(((ac.disp || ac).alt) / 100) > 0;

  function btn(label, opts = {}) {
    const b = document.createElement('div'); b.className = 'sbtn' + (opts.on ? ' on' : '') + (opts.dis ? ' dis' : '') + (opts.half ? ' half' : '');
    b.innerHTML = label.replace(/\n/g, '<br>');
    if (opts.click) b.addEventListener('click', e => { opts.click(e); buildDcb(); });
    if (opts.wheel) b.addEventListener('wheel', e => { e.preventDefault(); opts.wheel(e.deltaY > 0 ? -1 : 1); buildDcb(); }, { passive: false });
    return b;
  }
  function col(...btns) { const c = document.createElement('div'); c.className = 'scol'; btns.forEach(b => c.appendChild(b)); return c; }
  function buildDcb() {
    if (!dcb) return; dcb.innerHTML = '';
    if (S.aux) {                                   // auxiliary DCB (STARS "SHIFT" menu) replaces the main one
      dcb.appendChild(col(btn('VOL\n10', { dis: true })));
      dcb.appendChild(col(btn(`HISTORY\n${S.histN}`, { click: e => { S.histN = (S.histN + (e.shiftKey ? 10 : 1)) % 11; }, wheel: d => { S.histN = U.clamp(S.histN + d, 0, 10); } })));
      dcb.appendChild(col(btn('H_RATE\n4.0', { dis: true })));
      dcb.appendChild(col(btn('CURSOR\nHOME', { half: true, click: () => { S.cx = 0; S.cy = 0; } }), btn('CSR SPD\n4', { half: true, dis: true })));
      dcb.appendChild(col(btn('PTL OWN', { half: true, on: S.ptlOwn, click: () => { S.ptlOwn = !S.ptlOwn; } }), btn('PTL ALL', { half: true, on: S.ptlAll, click: () => { S.ptlAll = !S.ptlAll; } })));
      dcb.appendChild(col(btn('DWELL\nOFF', { dis: true })));
      dcb.appendChild(col(btn('TPA\nCRDA', { dis: true })));
      dcb.appendChild(col(btn('SHIFT', { on: true, click: () => { S.aux = false; } })));
      return;
    }
    const rangeB = btn(`RANGE\n${Math.round(S.range)}`, { click: e => { S.range = U.clamp(S.range + (e.shiftKey ? 2 : -2), 2, 60); }, wheel: d => { S.range = U.clamp(S.range - d, 2, 60); } });
    rangeB.title = 'Click: zoom in (shift-click out) · wheel to adjust';
    dcb.appendChild(col(rangeB));
    dcb.appendChild(col(btn('PLACE\nCNTR', { half: true, on: S.placeCntr, click: () => { S.placeCntr = !S.placeCntr; } }), btn('OFF\nCNTR', { half: true, on: S.cx !== 0 || S.cy !== 0, click: () => { S.cx = 0; S.cy = 0; } })));
    dcb.appendChild(col(btn(`RR\n${S.rr}`, { click: () => { const o = [1, 2, 5, 10]; S.rr = o[(o.indexOf(S.rr) + 1) % o.length]; }, wheel: d => { const o = [1, 2, 5, 10]; S.rr = o[U.clamp(o.indexOf(S.rr) + d, 0, 3)]; } })));
    dcb.appendChild(col(btn('PLACE\nRR', { half: true, dis: true }), btn('RR\nCNTR', { half: true })));
    dcb.appendChild(col(btn('MAPS', { click: () => { } })));
    const mp = (n, k, lbl) => btn(`${n}\n${lbl}`, { half: true, on: S.maps[k], click: () => { S.maps[k] = !S.maps[k]; } });
    dcb.appendChild(col(mp(1, 'NORTH_H', 'NORTH_H'), mp(2, 'SOUTH_H', 'SOUTH_H')));
    dcb.appendChild(col(mp(3, 'SAT', 'SAT'), mp(4, 'FINAL_1', 'FINAL_1')));
    dcb.appendChild(col(mp(5, 'EMERGCY', 'EMERGCY'), mp(6, 'CLASBC1', 'CLASBC1')));
    for (let i = 1; i <= 6; i++) dcb.appendChild(col(btn('WX' + i, { on: S.wx[i - 1], click: () => { S.wx[i - 1] = !S.wx[i - 1]; } })));
    dcb.appendChild(col(btn('BRITE', { click: () => { S.brite = (S.brite + 1) % 3; } })));
    const dirs = Object.keys(LDR_DIRS);
    dcb.appendChild(col(btn(`LDR DIR\n${S.ldrDir}`, { half: true, click: () => { S.ldrDir = dirs[(dirs.indexOf(S.ldrDir) + 1) % 8]; } }), btn(`LDR\n${S.ldr}`, { half: true, click: () => { S.ldr = (S.ldr + 1) % 8; }, wheel: d => { S.ldr = U.clamp(S.ldr + d, 0, 7); } })));
    const ptlSteps = [0, 0.5, 1, 1.5, 2, 3, 4, 5];
    dcb.appendChild(col(btn(`PTL\nLNTH ${S.ptl.toFixed(1)}`, { click: e => { const i = ptlSteps.indexOf(S.ptl); S.ptl = ptlSteps[(i + (e.shiftKey ? ptlSteps.length - 1 : 1)) % ptlSteps.length]; }, wheel: d => { S.ptl = ptlSteps[U.clamp(ptlSteps.indexOf(S.ptl) + d, 0, ptlSteps.length - 1)]; } })));
    dcb.appendChild(col(btn('CHAR\nSIZE', { click: () => { S.char = (S.char + 1) % 4; } })));
    dcb.appendChild(col(btn('MODE\nFSL', { dis: true })));
    dcb.appendChild(col(btn('PREF', { on: S.icons, click: () => { S.icons = !S.icons; } })));
    dcb.appendChild(col(btn('SITE\nFUSED', { dis: true })));
    dcb.appendChild(col(btn('SSA\nFILTER', { half: true, on: !S.ssa, click: () => { S.ssa = !S.ssa; } }), btn('GI TEXT\nFILTER', { half: true })));
    dcb.appendChild(col(btn('SHIFT', { on: S.aux, click: () => { S.aux = !S.aux; } })));
  }

  function line(pts, color, width = 1, dash) {
    ctx.strokeStyle = color; ctx.lineWidth = width; ctx.setLineDash(dash || []); ctx.beginPath();
    pts.forEach(([x, y], i) => { const [sx, sy] = toScr(x, y); i ? ctx.lineTo(sx, sy) : ctx.moveTo(sx, sy); }); ctx.stroke(); ctx.setLineDash([]);
  }
  function drawMaps() {
    const mc = S.brite === 0 ? '#5a5a00' : S.brite === 2 ? '#c8c800' : COL.map;
    // coastline / bridges
    for (const c of D.COAST) line(c.map(([a, b]) => llnm(a, b)), S.brite === 2 ? '#3d6a8a' : '#24465e', 1);
    for (const c of D.BRIDGES) line(c.map(([a, b]) => llnm(a, b)), '#3a3a3a', 1, [4, 4]);
    // TPA runways
    for (const s in D.STRIPS) { const r = D.RWY[D.STRIPS[s][0]]; line([[nm(r.thr.x), nm(r.thr.y)], [nm(r.end.x), nm(r.end.y)]], '#d0d0d0', 2); }
    // extended centerlines + final tick marks
    const fl = (id) => {
      const r = D.RWY[id], len = 10;
      const p0 = [nm(r.thr.x), nm(r.thr.y)], p1 = [p0[0] - r.dir.x * len, p0[1] - r.dir.y * len];
      line([p0, p1], mc, 1, [6, 6]);
      if (S.maps.FINAL_1) for (let i = 1; i <= len; i++) {
        const c = [p0[0] - r.dir.x * i, p0[1] - r.dir.y * i], w = i % 5 === 0 ? 0.35 : 0.15;
        line([[c[0] - r.dir.y * w, c[1] + r.dir.x * w], [c[0] + r.dir.y * w, c[1] - r.dir.x * w]], mc, 1);
      }
    };
    if (S.maps.NORTH_H) { fl('01L'); fl('01R'); }
    if (S.maps.SOUTH_H) { fl('19L'); fl('19R'); }
    if (SIM.cfg && SIM.cfg.r1028) { fl(SIM.rwyInUse('1028')); }
    if (S.maps.SAT) for (const a of D.SATS) {
      const [x, y] = llnm(a.lat, a.lon);
      for (const [h, l] of a.rwys) { const dx = Math.sin(U.rad(h)) * l / 2, dy = Math.cos(U.rad(h)) * l / 2; line([[x - dx, y - dy], [x + dx, y + dy]], mc, 1); }
      const [sx, sy] = toScr(x, y); ctx.fillStyle = mc; ctx.font = font(11); ctx.fillText(a.id, sx + 8, sy - 6);
    }
    if (S.maps.SAT) for (const v of D.NAVAIDS) { const [x, y] = llnm(v.lat, v.lon); const [sx, sy] = toScr(x, y); ctx.strokeStyle = mc; ctx.beginPath(); for (let k = 0; k < 6; k++) { const a = k * Math.PI / 3; ctx.lineTo(sx + 6 * Math.cos(a), sy + 6 * Math.sin(a)); } ctx.closePath(); ctx.stroke(); ctx.beginPath(); ctx.arc(sx, sy, 1.5, 0, 7); ctx.stroke(); ctx.fillStyle = mc; ctx.font = font(11); ctx.fillText(v.id, sx + 9, sy + 4); }
    if (S.maps.EMERGCY) for (const a of D.SATS) { const [x, y] = llnm(a.lat, a.lon); const [sx, sy] = toScr(x, y); ctx.strokeStyle = mc; ctx.beginPath(); ctx.arc(sx, sy, 9, 0, 7); ctx.stroke(); }
    if (S.maps.CLASBC1) for (const rr of [5, 10, 15, 20, 30]) { const [sx, sy] = toScr(0, 0); const sc = Math.min(W, H) / (2 * S.range); ctx.strokeStyle = '#2f5f9a'; ctx.setLineDash([10, 6]); ctx.beginPath(); ctx.arc(sx, sy, rr * sc, 0, 7); ctx.stroke(); ctx.setLineDash([]); }
    // VFR checkpoints
    for (const p of D.VFR_PTS) { const [sx, sy] = toScr(nm(p.x), nm(p.y)); ctx.strokeStyle = mc; ctx.beginPath(); ctx.moveTo(sx - 4, sy + 3); ctx.lineTo(sx, sy - 4); ctx.lineTo(sx + 4, sy + 3); ctx.closePath(); ctx.stroke(); }
  }
  function drawWx() {
    if (typeof WX === 'undefined' || !WX.W.grid || !S.wx.some(Boolean)) return;
    const img = WX.overlay(S.wx); if (!img) return;
    const [x0, y0] = toScr(-WX.W.half, WX.W.half), [x1, y1] = toScr(WX.W.half, -WX.W.half);
    ctx.save(); ctx.imageSmoothingEnabled = false; ctx.globalAlpha = S.brite === 0 ? 0.6 : S.brite === 2 ? 1 : 0.85; ctx.drawImage(img, x0, y0, x1 - x0, y1 - y0); ctx.restore();
  }
  function drawRings() {
    const [sx, sy] = toScr(0, 0), sc = Math.min(W, H) / (2 * S.range);
    ctx.strokeStyle = COL.ring; ctx.lineWidth = 1;
    for (let r = S.rr; r <= S.range * 2.2; r += S.rr) { ctx.beginPath(); ctx.arc(sx, sy, r * sc, 0, Math.PI * 2); ctx.stroke(); }
  }
  function drawCompass() {
    const m = 14, cxs = W / 2, cys = H / 2;
    ctx.font = font(12); ctx.fillStyle = COL.compass; ctx.strokeStyle = COL.compass; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    for (let b = 0; b < 360; b += 10) {
      const dx = Math.sin(U.rad(b)), dy = -Math.cos(U.rad(b));
      const tx = dx > 0 ? (W - m - cxs) / dx : dx < 0 ? (m - cxs) / dx : Infinity, ty = dy > 0 ? (H - m - cys) / dy : dy < 0 ? (m - cys) / dy : Infinity;
      const t = Math.min(tx, ty), x = cxs + dx * t, y = cys + dy * t;
      ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x - dx * 8, y - dy * 8); ctx.stroke();
      ctx.fillText(U.pad(b, 3), x - dx * 26, y - dy * 22);
      for (let k = 2; k < 10; k += 2) { const b2 = b + k; const ex = Math.sin(U.rad(b2)), ey = -Math.cos(U.rad(b2)); const t2x = ex > 0 ? (W - m - cxs) / ex : ex < 0 ? (m - cxs) / ex : Infinity, t2y = ey > 0 ? (H - m - cys) / ey : ey < 0 ? (m - cys) / ey : Infinity; const t2 = Math.min(t2x, t2y); const X = cxs + ex * t2, Y = cys + ey * t2; ctx.beginPath(); ctx.moveTo(X, Y); ctx.lineTo(X - ex * 4, Y - ey * 4); ctx.stroke(); }
    }
    ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
  }
  function posSymbol(ac) {
    if (ac.kind === 'amb') return ac.owner || '*';
    if (ac.onFreq) return 'T';
    if (ac.kind === 'arr' && !ac.f.checked) return 'F';
    if (ac.phase === 'dep' || ac.phase === 'missed') return ac.phase === 'missed' ? 'F' : (ac.depSec || 'D');
    return 'T';
  }
  function drawTargets() {
    const blink = Math.floor(performance.now() / 500) % 2 === 0;
    const alt2 = Math.floor(performance.now() / 1500) % 2 === 0;
    for (const ac of SIM.acs) {
      ac._db = null;
      if (!visible(ac) || !ac.disp) continue;
      const p = ac.disp;
      // history
      ac.hist.slice(0, S.histN).forEach((h, i) => { const [hx, hy] = toScr(nm(h.x), nm(h.y)); ctx.fillStyle = COL.hist[i] || COL.hist[7]; ctx.beginPath(); ctx.arc(hx, hy, 2.6, 0, 7); ctx.fill(); });
      const [x, y] = toScr(nm(p.x), nm(p.y));
      const owned = ac.onFreq && ac.kind !== 'amb';
      const sel = UI.sel === ac;
      const dbCol = ac.ca ? COL.ca : ac.hl ? COL.hl : owned ? COL.owned : ac.assoc || ac.kind !== 'amb' ? COL.other : COL.ldb;
      // PTL: projected track line, ground track x PTL length (minutes)
      if (S.ptl > 0 && (S.ptlAll || (S.ptlOwn && owned) || ac.ptl)) {
        const L = p.gs * S.ptl / 60, h = U.rad(ac.nav.mode === 'final' ? D.RWY[ac.nav.rwy].trueHdg : p.hdg);
        const [px, py] = toScr(nm(p.x) + Math.sin(h) * L, nm(p.y) + Math.cos(h) * L);
        ctx.strokeStyle = dbCol; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(px, py); ctx.stroke();
      }
      if (S.icons) {
        ctx.save(); ctx.translate(x, y); ctx.rotate(U.rad(p.hdg)); ctx.fillStyle = dbCol; ctx.beginPath(); ctx.moveTo(0, -7); ctx.lineTo(5, 6); ctx.lineTo(0, 3); ctx.lineTo(-5, 6); ctx.closePath(); ctx.fill(); ctx.restore();
      } else {
        if (ac.kind === 'amb' && !ac.assoc) {   // unassociated beacon target: blue circle with an X, like CRC
          ctx.strokeStyle = '#2f7dff'; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.arc(x, y, 5, 0, 7); ctx.stroke();
          ctx.strokeStyle = '#a8ffa8'; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(x - 3, y - 3); ctx.lineTo(x + 3, y + 3); ctx.moveTo(x + 3, y - 3); ctx.lineTo(x - 3, y + 3); ctx.stroke();
          ctx.strokeStyle = COL.ldb; ctx.beginPath(); ctx.moveTo(x, y - 6); ctx.lineTo(x, y - 30); ctx.stroke();
          ctx.fillStyle = COL.ldb; ctx.font = font(13); ctx.fillText(U.pad(Math.max(0, Math.round(p.alt / 100)), 3), x + 2, y - 32);
          continue;
        }
        ctx.fillStyle = '#1e64ff'; ctx.beginPath(); ctx.arc(x, y, 4.5, 0, 7); ctx.fill();
        ctx.fillStyle = dbCol; ctx.font = font(13, true); ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(posSymbol(ac), x, y + 0.5); ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
      }
      if (ac.identT && SIM.t - ac.identT < 18 && blink) { ctx.strokeStyle = '#ffffff'; ctx.beginPath(); ctx.arc(x, y, 9, 0, 7); ctx.stroke(); }
      const a3 = U.pad(Math.max(0, Math.round(p.alt / 100)), 3);
      ctx.font = font(13);
      if (ac.kind === 'amb' && !ac.assoc) { ctx.fillStyle = COL.ldb; ctx.fillText(a3, x + 6, y - 8); continue; }
      const [lx, ly] = LDR_DIRS[S.ldrDir], L = 10 + S.ldr * 9;
      const ex = x + lx * L, ey = y + ly * L;
      const lh = Math.round(14 * (0.85 + S.char * 0.15));
      let tx = ex + (lx < -0.1 ? -80 : 3), ty = ey - (ly > 0.1 ? -lh : lh * 0.9);
      if (ac.sdb) { tx = x + ac.sdb.dx; ty = y + ac.sdb.dy; }
      const line1 = (ac.awaiting != null && blink ? '' : '') + ac.cs + (ac.ca ? ' CA' : '');
      const gs2 = U.pad(Math.min(99, Math.round(p.gs / 10)), 2);
      const line2 = alt2 ? `${a3} ${gs2}${ac.ti.cwt}` : `${(ac.scratch || '').padEnd(3).slice(0, 3)} ${ac.type}`;
      const calling = ac.awaiting != null && ac.onFreq;
      ctx.fillStyle = calling && !blink ? '#ffff60' : dbCol;
      ctx.fillText(line1, tx, ty);
      ctx.fillStyle = dbCol; ctx.fillText(line2, tx, ty + lh);
      if (sel) { ctx.strokeStyle = '#00ffff'; ctx.strokeRect(tx - 3, ty - lh + 2, 78, lh * 2 + 2); }
      ac._db = [tx - 3, ty - lh, tx + 80, ty + lh + 4, tx - x, ty - y];
      { // leader line to the nearest edge of the data block
        const bx = U.clamp(x, tx - 2, tx + 76), by = U.clamp(y, ty - lh + 2, ty + lh);
        const L2 = Math.hypot(bx - x, by - y);
        if (L2 > 8) { ctx.strokeStyle = dbCol; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(x + (bx - x) / L2 * 6, y + (by - y) / L2 * 6); ctx.lineTo(bx, by); ctx.stroke(); }
      }
    }
  }
  function txt(lines, x, y) { ctx.font = font(13); let yy = y; const lh = Math.round(16 * (0.85 + S.char * 0.15)); for (const [t, c] of lines) { ctx.fillStyle = c || COL.text; ctx.fillText(t, x, yy); yy += lh; } }
  function drawLists() {
    const z = SIM.zulu(), hh = U.pad(z.getUTCHours(), 2) + U.pad(z.getUTCMinutes(), 2), ss = U.pad(z.getUTCSeconds(), 2);
    const G = COL.text, Y = '#d8d800';
    if (S.ssa) txt([
      [`${hh}/${ss} ${SIM.wx.altim}`], [`${SIM.paused ? 'PAUSED ' : ''}OK/OK/NA S2 FUSED`, SIM.paused ? Y : G], [`${Math.round(S.range)}NM PTL: ${S.ptl.toFixed(1)}`],
      ['N99 999 U N99 999 A'], [`TPA ${SIM.wx.altim}  ${SIM.wx.atis} ${U.pad(SIM.wx.dir, 3)}${U.pad(SIM.wx.spd, 2)}`],
      [`${SIM.ops.name} OPS  ARR ${PH.rwyT(SIM.ops.arr)} DEP ${PH.rwyT(SIM.ops.dep)}`], [`10/28 ${SIM.cfg.r1028 ? 'ACTIVE' : 'INACTIVE'}`, SIM.cfg.r1028 ? G : Y],
      [WX.W.radarTime ? `WX ${U.pad(WX.W.radarTime.getUTCHours(), 2)}${U.pad(WX.W.radarTime.getUTCMinutes(), 2)}Z ${WX.W.status}` : `WX ${WX.W.status}`, Y],
    ], 70, 70);
    // tower list (arrivals)
    const arrs = SIM.acs.filter(a => a.air && a.nav.mode === 'final' && !a.dead).sort((a, b) => SIM.along(b, b.nav.rwy) - SIM.along(a, a.nav.rwy));
    txt([['TPA TOWER'], ...arrs.slice(0, 8).map((a, i) => [`${i + 1} ${a.cs.padEnd(8)} ${a.type.padEnd(4)} ${PH.rwyT(a.nav.rwy).padEnd(3)}${a.clr ? ' ' + a.clr.toUpperCase().slice(0, 3) : ''}`, a.clr ? G : Y])], 70, H * 0.55);
    // flight plan / departure list
    const deps = SIM.acs.filter(a => !a.air && (a.kind === 'dep' || a.kind === 'vfrdep') && !a.dead);
    txt([['FLIGHT PLAN'], ...deps.slice(0, 8).map((a, i) => [`${i + 1} ${a.cs.padEnd(8)} ${a.sq}  ${PH.rwyT(a.depRwy)}`, a.phase === 'hold' || a.phase === 'luaw' ? '#ffffff' : G])], W - 290, 70);
    // coordination list (GC runway crossings)
    txt([['GC CROSSINGS'], ...SIM.coord.map((c, i) => [`${i + 1} ${c.ac.cs.padEnd(8)} ${c.rw}@${c.at}`, Y])], W - 290, H * 0.38);
    const vfr = SIM.acs.filter(a => a.ga && a.kind !== 'amb' && a.air);
    txt([['VFR LIST'], ...vfr.slice(0, 6).map((a, i) => [`${i + 1} ${a.cs.padEnd(7)} ${a.type} ${a.phase === 'pattern' ? 'PTN' : a.phase === 'vfrin' ? 'INB' : 'DEP'}`])], W - 290, H * 0.55);
    const coast = SIM.acs.filter(a => !a.air && a.coastT != null && SIM.t - a.coastT < 40);
    txt([['COAST/SUSPEND'], ...coast.slice(0, 5).map((a, i) => [`${i + 1} ${a.cs.padEnd(8)} CST`])], W - 290, H * 0.68);
    const cas = SIM.acs.filter(a => a.ca);
    txt([['LA/CA/MCI', cas.length ? COL.ca : G], ...cas.slice(0, 4).map(a => [a.cs, COL.ca])], W - 290, H * 0.76);
    txt([['CRDA STATUS'], ['1 TPA 01R/10'], ['2 TPA 01R/28'], ['3 TPA 19L/28'], ['4 TPA 19L/10'], ['5 TPA 10/01L'], ['6 TPA 10/19R']], 70, H - 150);
  }
  function draw() {
    if (!cv) return;
    const w = cv.clientWidth, h = cv.clientHeight;
    if (w !== W || h !== H) { W = cv.width = w; H = cv.height = h; }
    if (!W || !H) return;
    ctx.fillStyle = '#000'; ctx.fillRect(0, 0, W, H);
    drawWx(); drawRings(); drawMaps(); drawCompass(); drawTargets(); drawLists();
    if (S.placeCntr) { ctx.fillStyle = '#d8d800'; ctx.font = font(13); ctx.fillText('PLACE CNTR — click new center', W / 2 - 110, 40); }
  }
  return { init, draw, S };
})();
