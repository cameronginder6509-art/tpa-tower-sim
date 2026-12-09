'use strict';
/* ===== KTPA airport + facility data =====
   Geometry is in feet, origin near the field centre, +x east, +y north.
   It is traced from the SAID (Saab) display (13.33 ft per screen pixel).
   Procedures, frequencies and headings come from the ZMA "D12 Tampa ATCT SOP"
   (TPA 7110.65E/3). */
const D = {};
D.PXFT = 13.33;
D.P = (px, py) => ({ x: (px - 1000) * D.PXFT, y: (560 - py) * D.PXFT });
D.ELEV = 26;
D.MAGVAR = 6;                                   // magnetic = true + 6 (approx. 6°W)
D.toTrue = m => U.n360(m - D.MAGVAR);
D.toMag = t => U.n360(t + D.MAGVAR);
D.ARP = { lat: 27.9755, lon: -82.5332 };
D.ll = (lat, lon) => ({ x: (lon - D.ARP.lon) * 60 * Math.cos(D.ARP.lat * Math.PI / 180) * U.NM - 1400, y: (lat - D.ARP.lat) * 60 * U.NM });

/* ---------- Runways ---------- */
D.RWY = {};
[['01L', '19R', 703, 965, 703, 145, '1L19R'], ['01R', '19L', 1023, 930, 1023, 310, '1R19L'], ['10', '28', 845, 760, 1370, 760, '1028']]
  .forEach(([a, b, x1, y1, x2, y2, strip]) => {
    const A = D.P(x1, y1), B = D.P(x2, y2), len = U.dist(A.x, A.y, B.x, B.y);
    const mk = (id, opp, T, E) => {
      const dir = { x: (E.x - T.x) / len, y: (E.y - T.y) / len }, th = U.brg(T.x, T.y, E.x, E.y);
      D.RWY[id] = { id, opp, thr: T, end: E, len, dir, trueHdg: th, magHdg: D.toMag(th), strip };
    };
    mk(a, b, A, B); mk(b, a, B, A);
  });
D.STRIPS = { '1L19R': ['01L', '19R'], '1R19L': ['01R', '19L'], '1028': ['10', '28'] };
D.STRIP_NAME = { '1L19R': '1L/19R', '1R19L': '1R/19L', '1028': '10/28' };
D.INTERSECT = [{ a: '1R19L', b: '1028', pt: D.P(1023, 760) }];
D.normRwy = s => { s = String(s).toUpperCase(); if (/^[1-9][LR]?$/.test(s)) s = '0' + s; return D.RWY[s] ? s : null; };

/* ---------- Taxiway network ---------- */
const NODES_PX = {
  J_N: [738, 150], J1: [738, 250], J2: [738, 330], J3: [738, 400], J4: [738, 520], J5: [738, 640], J6: [738, 690], J_S: [738, 960],
  JX: [870, 330], CX: [870, 690],
  B_N: [992, 318], B2: [992, 330], B3: [992, 400], B4: [992, 520], B5: [992, 640], B6: [992, 690], T2: [992, 735], S1: [992, 790], B_S: [992, 935],
  E_N: [1060, 318], E2: [1060, 330], E3: [1060, 400], E4: [1060, 520], E5: [1060, 640], E6: [1060, 690], T3: [1060, 735], S2: [1060, 790], E_S: [1060, 935],
  T_W: [850, 735], T4: [1180, 735], T_E: [1365, 735],
  S3: [1180, 790], S4: [1300, 790], S_E: [1365, 790],
  GW1: [785, 400], GW2: [785, 520], GW3: [785, 640], GE1: [960, 400], GE2: [960, 520], GE3: [960, 640],
  CG1: [1130, 400], CG2: [1130, 520], CG3: [1150, 640], FBO1: [1240, 828], FBO2: [1320, 828],
};
D.NODES = {};
for (const k in NODES_PX) D.NODES[k] = { id: k, ...D.P(...NODES_PX[k]) };
// [a, b, taxiway name, runway strip crossed]
D.EDGES = [
  ['J_N', 'J1', 'J'], ['J1', 'J2', 'J'], ['J2', 'J3', 'J'], ['J3', 'J4', 'J'], ['J4', 'J5', 'J'], ['J5', 'J6', 'J'], ['J6', 'J_S', 'J'],
  ['J2', 'JX', 'J'], ['JX', 'B2', 'J'], ['B2', 'E2', 'J', '1R19L'],
  ['J6', 'CX', 'C'], ['CX', 'B6', 'C'], ['B6', 'E6', 'C', '1R19L'],
  ['B_N', 'B2', 'B'], ['B2', 'B3', 'B'], ['B3', 'B4', 'B'], ['B4', 'B5', 'B'], ['B5', 'B6', 'B'], ['B6', 'T2', 'B'], ['T2', 'S1', 'B', '1028'], ['S1', 'B_S', 'B'],
  ['E_N', 'E2', 'E'], ['E2', 'E3', 'E'], ['E3', 'E4', 'E'], ['E4', 'E5', 'E'], ['E5', 'E6', 'E'], ['E6', 'T3', 'E'], ['T3', 'S2', 'E', '1028'], ['S2', 'E_S', 'E'],
  ['T_W', 'CX', 'W'], ['T_W', 'T2', 'T'], ['T3', 'T4', 'T'], ['T4', 'T_E', 'T'],
  ['S1', 'S2', 'S', '1R19L'], ['S2', 'S3', 'S'], ['S3', 'S4', 'S'], ['S4', 'S_E', 'S'],
  ['GW1', 'J3', 'ramp'], ['GW2', 'J4', 'ramp'], ['GW3', 'J5', 'ramp'],
  ['GE1', 'B3', 'ramp'], ['GE2', 'B4', 'ramp'], ['GE3', 'B5', 'ramp'],
  ['CG1', 'E3', 'ramp'], ['CG2', 'E4', 'ramp'], ['CG3', 'E5', 'ramp'],
  ['FBO1', 'S3', 'ramp'], ['FBO2', 'S4', 'ramp'],
];
D.ADJ = {};
for (const [a, b, name, cross] of D.EDGES) {
  const A = D.NODES[a], B = D.NODES[b], len = U.dist(A.x, A.y, B.x, B.y);
  (D.ADJ[a] = D.ADJ[a] || []).push({ to: b, name, cross, len });
  (D.ADJ[b] = D.ADJ[b] || []).push({ to: a, name, cross, len });
}
// Dijkstra over the taxi graph. Returns [{x,y,node,cross,name}] excluding the start node.
// pen: optional extra cost per directed edge, keyed "from>to" (keeps opposing traffic apart)
D.route = (from, to, pen) => {
  const dist = { [from]: 0 }, prev = {}, done = new Set();
  while (true) {
    let u = null, best = Infinity;
    for (const k in dist) if (!done.has(k) && dist[k] < best) { best = dist[k]; u = k; }
    if (u === null || u === to) break;
    done.add(u);
    for (const e of D.ADJ[u] || []) {
      const nd = best + e.len + (e.cross ? 4000 : 0) + ((pen && pen[u + '>' + e.to]) || 0);
      if (nd < (dist[e.to] ?? Infinity)) { dist[e.to] = nd; prev[e.to] = { from: u, e }; }
    }
  }
  if (from !== to && !prev[to]) return [];
  const out = []; let cur = to;
  while (cur !== from) { const p = prev[cur]; out.unshift({ x: D.NODES[cur].x, y: D.NODES[cur].y, node: cur, cross: p.e.cross, name: p.e.name }); cur = p.from; }
  return out;
};

/* Departure hold-short positions per runway (node, spoken taxiway). */
D.DEP_HOLDS = { '01R': ['B_S', 'E_S'], '19L': ['B_N', 'E_N'], '01L': ['J_S'], '19R': ['J_N'], '10': ['T_W'], '28': ['T_E', 'S_E'] };
D.HOLD_NAME = { B_S: 'B', E_S: 'E', B_N: 'B', E_N: 'E', J_S: 'J', J_N: 'J', T_W: 'W', T_E: 'T', S_E: 'S' };

/* Runway exits: node on the parallel and its name. */
const EXIT_DEF = {
  '1L19R': [['J_N', 'J'], ['J1', 'J1'], ['J2', 'J2'], ['J3', 'V2'], ['J4', 'V4'], ['J5', 'V5'], ['J6', 'C'], ['J_S', 'J']],
  '1R19L': [['B_N', 'B'], ['B2', 'J'], ['B3', 'G1'], ['B4', 'L'], ['B5', 'G6'], ['B6', 'C'], ['S1', 'S'], ['B_S', 'B'],
            ['E_N', 'E'], ['E2', 'J'], ['E3', 'E3'], ['E4', 'E4'], ['E5', 'E5'], ['E6', 'C'], ['S2', 'S'], ['E_S', 'E']],
  '1028': [['T2', 'B'], ['T3', 'E'], ['T4', 'T4'], ['T_E', 'T'], ['S1', 'B'], ['S2', 'E'], ['S3', 'S3'], ['S4', 'S4'], ['S_E', 'S'], ['T_W', 'W']],
};
D.EXITS = {};
for (const strip in EXIT_DEF) {
  const r = D.RWY[D.STRIPS[strip][0]];
  D.EXITS[strip] = EXIT_DEF[strip].map(([node, name]) => {
    const n = D.NODES[node];
    const rp = strip === '1028' ? { x: n.x, y: r.thr.y } : { x: r.thr.x, y: n.y };
    return { node, name, rp };
  });
}
D.GATES = { W: ['GW1', 'GW2', 'GW3'], E: ['GE1', 'GE2', 'GE3'], CARGO: ['CG1', 'CG2', 'CG3'], FBO: ['FBO1', 'FBO2'] };

/* ---------- Frequencies (SOP 1-1, 2-1, 3-1, 4-1) ---------- */
D.FREQ = { CD: '133.6', GND: '121.7', LC1: '119.5', LC2: '119.05', F: '118.5', P: '125.3', W: '132.525', D: '118.8', L: '120.475', E: '118.15', B: '135.5', G: '134.25', S: '119.65' };
D.SECTOR_NAME = { F: 'Tampa Approach', P: 'Tampa Approach', L: 'Tampa Approach', S: 'Tampa Approach', W: 'Tampa Approach', E: 'Tampa Approach', D: 'Tampa Departure', B: 'Tampa Departure', G: 'Tampa Departure' };

/* ---------- Aircraft performance ---------- */
const CAT = {
  /* accel: kt/s on the takeoff roll (737 ~0-150 kt in ~30 s), cr: initial climb fpm, rot: seconds from Vr to liftoff */
  J: { vapp: 140, vr: 150, vcl: 250, accel: 5.2, cr: 3200, rot: 3, dr: 1500, tr: 2.6, patOff: 1.6, patAlt: 1500, decel: 4.5, exitMin: 4800, taxi: 15 },
  T: { vapp: 115, vr: 110, vcl: 200, accel: 4.2, cr: 2000, rot: 2.5, dr: 1200, tr: 3.0, patOff: 1.2, patAlt: 1500, decel: 4, exitMin: 3200, taxi: 14 },
  P: { vapp: 70, vr: 58, vcl: 85, accel: 3.6, cr: 750, rot: 1.5, dr: 700, tr: 4.5, patOff: 0.8, patAlt: 1000, decel: 3, exitMin: 1500, taxi: 10, patSpd: 90 },
};
D.TYPES = {
  B737: ['J', 'E', 'Boeing 737', 'Boeing seven thirty seven', 135], B738: ['J', 'E', 'Boeing 737', 'Boeing seven thirty seven', 145], B739: ['J', 'E', 'Boeing 737', 'Boeing seven thirty seven', 148],
  B38M: ['J', 'E', 'Boeing 737', 'Boeing seven thirty seven max', 145], B752: ['J', 'D', 'Boeing 757', 'Boeing seven fifty seven', 135], B753: ['J', 'D', 'Boeing 757', 'Boeing seven fifty seven', 142],
  B763: ['J', 'C', 'Boeing 767', 'Boeing seven sixty seven', 145], B772: ['J', 'B', 'Boeing 777', 'Boeing triple seven', 140], B788: ['J', 'C', 'Boeing 787', 'Boeing seven eighty seven', 140],
  A319: ['J', 'E', 'Airbus 319', 'Airbus three nineteen', 130], A320: ['J', 'E', 'Airbus 320', 'Airbus three twenty', 135], A20N: ['J', 'E', 'Airbus 320', 'Airbus three twenty neo', 135],
  A321: ['J', 'E', 'Airbus 321', 'Airbus three twenty one', 140], A21N: ['J', 'E', 'Airbus 321', 'Airbus three twenty one neo', 140], A333: ['J', 'B', 'Airbus 330', 'Airbus three thirty', 140],
  A343: ['J', 'B', 'Airbus 340', 'Airbus three forty', 145], BCS3: ['J', 'F', 'Airbus 220', 'Airbus two twenty', 130], E75L: ['J', 'F', 'Embraer 175', 'Embraer one seventy five', 130],
  CRJ9: ['J', 'F', 'CRJ 900', 'C R J nine hundred', 135], AT72: ['T', 'G', 'ATR 72', 'A T R seventy two', 110], C68A: ['J', 'H', 'Citation Latitude', 'Citation Latitude', 115],
  E55P: ['J', 'H', 'Phenom 300', 'Phenom three hundred', 110], CL35: ['J', 'H', 'Challenger 350', 'Challenger three fifty', 120], GLF5: ['J', 'G', 'Gulfstream 5', 'Gulfstream five', 130],
  C172: ['P', 'I', 'Cessna 172', 'Cessna one seventy two', 65], C182: ['P', 'I', 'Cessna 182', 'Cessna one eighty two', 70], PA28: ['P', 'I', 'Piper Cherokee', 'Piper Cherokee', 68],
  SR22: ['P', 'I', 'Cirrus SR22', 'Cirrus S R twenty two', 80], BE36: ['P', 'I', 'Bonanza', 'Bonanza', 80], DA40: ['P', 'I', 'Diamond Star', 'Diamond Star', 68], PA34: ['P', 'I', 'Seneca', 'Seneca', 85],
};
for (const k in D.TYPES) {
  const [cat, cwt, name, sp, vapp] = D.TYPES[k];
  D.TYPES[k] = { ...CAT[cat], cat, cwt, name, sp, vapp, vr: cat === 'P' ? CAT.P.vr : vapp + 10, icao: k };
  if ('ABC'.includes(cwt)) Object.assign(D.TYPES[k], { accel: 4.4, cr: 2600, rot: 4 });   // heavies: longer roll, slower rotation
}
D.GA_TEL = { C172: 'Cessna', C182: 'Cessna', PA28: 'Cherokee', SR22: 'Cirrus', BE36: 'Bonanza', DA40: 'Diamond', PA34: 'Seneca', C68A: 'November', E55P: 'November', CL35: 'November', GLF5: 'November' };

/* ---------- Airlines serving TPA ---------- */
D.AIRLINES = [
  { icao: 'SWA', tel: 'Southwest', w: 22, fleet: ['B737', 'B738', 'B38M'], dests: ['KBWI', 'KMDW', 'KATL', 'KBNA', 'KHOU', 'KDAL', 'KSTL', 'KPIT', 'KISP', 'KALB', 'KCMH', 'KDEN', 'KMCI'], gates: 'E' },
  { icao: 'DAL', tel: 'Delta', w: 14, fleet: ['A321', 'B739', 'A320', 'B752', 'A21N'], dests: ['KATL', 'KDTW', 'KMSP', 'KJFK', 'KLGA', 'KBOS', 'KSLC', 'KRDU'], gates: 'W' },
  { icao: 'AAL', tel: 'American', w: 10, fleet: ['A321', 'B738', 'A319'], dests: ['KDFW', 'KCLT', 'KPHL', 'KMIA', 'KORD', 'KDCA'], gates: 'E' },
  { icao: 'UAL', tel: 'United', w: 8, fleet: ['B739', 'A320', 'B38M', 'B753'], dests: ['KEWR', 'KORD', 'KIAD', 'KDEN', 'KIAH'], gates: 'W' },
  { icao: 'JBU', tel: 'JetBlue', w: 6, fleet: ['A320', 'A321', 'BCS3'], dests: ['KJFK', 'KBOS', 'KEWR', 'KHPN'], gates: 'W' },
  { icao: 'NKS', tel: 'Spirit Wings', w: 4, fleet: ['A20N', 'A21N', 'A320'], dests: ['KFLL', 'KDTW', 'KEWR', 'KATL'], gates: 'E' },
  { icao: 'FFT', tel: 'Frontier Flight', w: 3, fleet: ['A20N', 'A21N'], dests: ['KDEN', 'KPHL', 'KCVG', 'KCLE'], gates: 'E' },
  { icao: 'ASA', tel: 'Alaska', w: 2, fleet: ['B739'], dests: ['KSEA', 'KSAN'], gates: 'W' },
  { icao: 'AAY', tel: 'Allegiant', w: 2, fleet: ['A320', 'A319'], dests: ['KCVG', 'KPIT', 'KSBN'], gates: 'E' },
  { icao: 'SCX', tel: 'Sun Country', w: 2, fleet: ['B738'], dests: ['KMSP'], gates: 'E' },
  { icao: 'ACA', tel: 'Air Canada', w: 3, fleet: ['A321', 'BCS3', 'A320'], dests: ['CYYZ', 'CYUL', 'CYOW'], gates: 'W' },
  { icao: 'WJA', tel: 'Westjet', w: 2, fleet: ['B38M', 'B737'], dests: ['CYYZ', 'CYHM'], gates: 'W' },
  { icao: 'BAW', tel: 'Speedbird', w: 1, fleet: ['B788', 'B772'], dests: ['EGLL', 'EGKK'], gates: 'W' },
  { icao: 'DLH', tel: 'Lufthansa', w: 1, fleet: ['A333'], dests: ['EDDF'], gates: 'W' },
  { icao: 'EDW', tel: 'Edelweiss', w: 1, fleet: ['A343'], dests: ['LSZH'], gates: 'W' },
  { icao: 'CMP', tel: 'Copa', w: 1, fleet: ['B38M', 'B738'], dests: ['MPTO'], gates: 'W' },
  { icao: 'SIL', tel: 'Silver', w: 2, fleet: ['AT72'], dests: ['KTLH', 'KPNS', 'KEYW', 'MYNN'], gates: 'E' },
  { icao: 'MXY', tel: 'Moxy', w: 2, fleet: ['BCS3'], dests: ['KPVD', 'KORF', 'KCHS'], gates: 'E' },
  { icao: 'VXP', tel: 'Avelo', w: 1, fleet: ['B738'], dests: ['KHVN', 'KILG'], gates: 'E' },
  { icao: 'FDX', tel: 'FedEx', w: 2, fleet: ['B752', 'B763'], dests: ['KMEM'], gates: 'CARGO', cargo: true },
  { icao: 'UPS', tel: 'UPS', w: 1, fleet: ['B752', 'B763'], dests: ['KSDF'], gates: 'CARGO', cargo: true },
];
D.DEST_BRG = { KATL: 330, KDTW: 355, KMSP: 340, KJFK: 25, KLGA: 25, KBOS: 25, KSLC: 300, KRDU: 15, KDFW: 290, KCLT: 10, KPHL: 20, KMIA: 140, KORD: 340, KDCA: 15, KEWR: 22, KIAD: 15, KDEN: 300, KIAH: 285, KHPN: 22, KFLL: 140, KBWI: 18, KMDW: 340, KBNA: 345, KHOU: 285, KDAL: 290, KSTL: 330, KPIT: 5, KISP: 25, KALB: 20, KCMH: 0, KMCI: 315, KCVG: 355, KCLE: 0, KSEA: 310, KSAN: 280, KSBN: 345, KPVD: 25, KORF: 15, KCHS: 20, KHVN: 25, KILG: 20, CYYZ: 5, CYUL: 15, CYOW: 10, CYHM: 5, EGLL: 45, EGKK: 45, EDDF: 45, LSZH: 45, MPTO: 180, KTLH: 330, KPNS: 300, KEYW: 180, MYNN: 120, KMEM: 315, KSDF: 345 };
/* Preferred routes / DPs (SOP 1-2B: LGTNG for turbojets, TAMPA DP for props) */
D.depRoute = (brg, cat, dest) => {
  const dp = cat === 'J' ? 'LGTNG' : 'TAMPA';
  let fx;
  if (brg >= 330 || brg < 40) fx = cat === 'J' ? 'BAYPO2 WILON' : 'OCF'; else if (brg < 100) fx = 'VARZE'; else if (brg < 170) fx = 'CROWD8 CROWD'; else if (brg < 230) fx = 'GANDY8 SABEE'; else if (brg < 300) fx = 'DORMR'; else fx = 'DARBS';
  return (/\d/.test(fx) ? fx : dp + ' ' + fx) + ' DCT ' + dest;
};
D.ARR_ORIGINS = ['KATL', 'KDTW', 'KJFK', 'KBWI', 'KDFW', 'KORD', 'KCLT', 'KPHL', 'KDEN', 'KBOS', 'KMDW', 'KEWR', 'KIAH', 'KBNA', 'KMSP', 'CYYZ'];
D.ARR_ROUTE = o => { const b = D.DEST_BRG[o] ?? 0; if (b >= 270 || b < 20) return U.pick(['OLAKE4 JAYMC BLFRG3', 'DADES BLFRG3', 'LZARD BLFRG3']); return U.pick(['GRNCH SHFTY BAYPO', 'CYY ZOOMR DRIIC']); };

/* VFR reporting points around TPA (Tampa TAC checkpoints) */
D.VFR_PTS = [
  { name: 'Busch Gardens', ...D.ll(28.037, -82.421) },
  { name: 'the Gandy Bridge', ...D.ll(27.876, -82.572) },
  { name: 'the Courtney Campbell Causeway', ...D.ll(27.972, -82.625) },
  { name: 'the Howard Frankland Bridge', ...D.ll(27.915, -82.585) },
  { name: 'Westchase', ...D.ll(28.055, -82.610) },
  { name: 'Davis Islands', ...D.ll(27.917, -82.455) },
  { name: 'Lake Carroll', ...D.ll(28.048, -82.490) },
];

/* ---------- Video map geography (lat/lon) ---------- */
D.COAST = [
  // Old Tampa Bay east shore (Westshore / Interbay)
  [[28.035, -82.650], [28.020, -82.605], [27.995, -82.588], [27.972, -82.575], [27.955, -82.560], [27.935, -82.548], [27.905, -82.540], [27.880, -82.545], [27.855, -82.552], [27.835, -82.545], [27.822, -82.525], [27.820, -82.495], [27.838, -82.482], [27.870, -82.487], [27.905, -82.482], [27.930, -82.470], [27.944, -82.458]],
  // Hillsborough Bay east shore
  [[27.944, -82.450], [27.925, -82.440], [27.900, -82.425], [27.870, -82.410], [27.830, -82.405], [27.790, -82.410], [27.760, -82.420]],
  // Pinellas shore of Old Tampa Bay
  [[28.040, -82.690], [28.000, -82.700], [27.965, -82.690], [27.930, -82.660], [27.900, -82.640], [27.870, -82.630], [27.840, -82.620], [27.800, -82.610], [27.770, -82.615]],
];
D.BRIDGES = [
  [[27.972, -82.575], [27.985, -82.690]],   // Courtney Campbell
  [[27.935, -82.548], [27.905, -82.625]],   // Howard Frankland
  [[27.890, -82.543], [27.870, -82.615]],   // Gandy
];
D.SATS = [
  { id: 'PIE', lat: 27.9102, lon: -82.6874, rwys: [[0, 1.7], [40, 1.1]] },
  { id: 'TPF', lat: 27.9155, lon: -82.4493, rwys: [[40, 0.6], [180, 0.5]] },
  { id: 'MCF', lat: 27.8493, lon: -82.5212, rwys: [[40, 1.9]] },
  { id: 'SPG', lat: 27.7651, lon: -82.6270, rwys: [[70, 0.7], [180, 0.6]] },
  { id: 'VDF', lat: 28.0140, lon: -82.3453, rwys: [[50, 0.8], [180, 0.8]] },
];

D.NAVAIDS = [
  { id: 'PIE', lat: 27.9077, lon: -82.6849 },
  { id: 'LAL', lat: 27.9866, lon: -82.0137 },
  { id: 'SRQ', lat: 27.4005, lon: -82.5584 },
];
/* Fictional VATSIM pilot identities */
D.FIRST = ['Jake', 'Maria', 'Chris', 'Alex', 'Sam', 'Jordan', 'Taylor', 'Ryan', 'Emily', 'Luis', 'Priya', 'Noah', 'Ethan', 'Olivia', 'Marco', 'Kenji', 'Hannah', 'Diego', 'Ben', 'Ava', 'Liam', 'Zoe', 'Omar', 'Grace'];
D.LAST = ['Nelson', 'Garcia', 'Smith', 'Brown', 'Lee', 'Martinez', 'Wilson', 'Clark', 'Lopez', 'Young', 'King', 'Wright', 'Scott', 'Green', 'Baker', 'Adams', 'Hill', 'Rivera', 'Campbell', 'Mitchell', 'Roberts', 'Turner', 'Phillips', 'Evans'];
D.HOMES = ['KDFW', 'KATL', 'KMCO', 'KJFK', 'EGLL', 'KORD', 'KLAX', 'KSEA', 'CYYZ', 'KBOS', 'KDEN', 'EDDF', 'KPHX', 'KTPA', 'KMIA'];
