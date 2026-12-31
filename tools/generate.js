// Generates verified-solvable levels. Usage: node tools/generate.js <tier> <count> <seed> <out.json>
const CS = require('../src/engine.js');
const G = require('../src/gen.js');
const fs = require('fs');
const [,, TIER, COUNT, SEED, OUT, BAND] = process.argv;
// optional band for the new Season 2 sets, so each set starts easy and climbs: e = easy, m = medium, h = the tier as it is
const BANDS = { e: { w: [6, 6], h: [7, 7], colors: [3, 4], walls: [0, 1], fill: [0.62, 0.74], target: [1, 2] },
                m: { w: [6, 7], h: [7, 8], colors: [4, 5], walls: [0, 2], fill: [0.72, 0.82], target: [2, 4] } };
G.setSeed(+SEED || 1234567);
const makeLevel = T => G.generate(T, { tier: TIER });
const TIERS = G.TIERS;
// Resume: keep levels already in the output file and continue with a fresh seed, so a restart never loses work.
const out = fs.existsSync(OUT) ? JSON.parse(fs.readFileSync(OUT, 'utf8')) : [];
if (out.length) G.setSeed((+SEED || 1234567) + out.length * 104729);
const name = TIER, base = /^(expert|maze|frozen|arrows|blitz|keys|gatelock|workshop)2$/.test(TIER) ? TIER.slice(0, -1) : TIER, T = { ...TIERS[TIER], ...(BANDS[BAND] || {}), count: +COUNT };
let made = out.length;
// New Season 2 sets: build the board with the fast plain solver, then turn 1-2 blocks into swivels.
// A swivel is set facing a way that fits no gate where possible, so turning it is part of the solve.
const BIGS = [15, 16, 22, 23, 24], R = () => G.rnd();
function addSwivels(lvl) {
  const fitsAt = (L, sh, x, y, skip) => { const si = CS.shapeInfo[sh]; if (x < 0 || y < 0 || x + si.w > L.w || y + si.h > L.h) return false;
    const occ = new Set(L.walls); L.blocks.forEach((b, j) => { if (j !== skip) CS.shapeInfo[b.sh].cells.forEach(([dx, dy]) => occ.add((b.y + dy) * L.w + b.x + dx)); });
    return si.cells.every(([dx, dy]) => !occ.has((y + dy) * L.w + x + dx)); };
  const gateOk = (L, b, sh) => { const q = CS.shapeInfo[sh]; return L.gates.some(g => g.c === b.c && (((g.s === 'L' || g.s === 'R') && g.n >= q.h) || ((g.s === 'T' || g.s === 'B') && g.n >= q.w))); };
  const cand = lvl.blocks.map((b, i) => i).filter(i => { const sh = lvl.blocks[i].sh; return CS.ROT[sh] >= 0 && CS.ROT[sh] !== sh && !lvl.blocks[i].lock; });
  for (let t = 0; t < 8 && cand.length; t++) {
    const L = JSON.parse(JSON.stringify(lvl)), n = 1 + (R() < 0.45 ? 1 : 0), pickd = new Set();
    while (pickd.size < Math.min(n, cand.length)) pickd.add(cand[Math.floor(R() * cand.length)]);
    for (const i of pickd) { const b = L.blocks[i]; delete b.ax; delete b.ice; b.sw = 1;
      // try a facing that no gate of its color takes (the player has to turn it), else keep it as is
      let sh = b.sh; for (let k = 0; k < 3; k++) { sh = CS.ROT[sh]; if (sh === b.sh) break; if (!gateOk(L, b, sh) && fitsAt(L, sh, b.x, b.y, i)) { b.sh = sh; break; } } }
    const full = CS.solve(L, null, BAND === 'e' ? 15000 : 40000); if (!full || full.unsolvable) continue;
    if (full.relocs < T.target[0] - 1 || full.relocs > T.target[1]) continue; // a turn can open a shortcut: allow one under
    // the swivel has to matter: either a swivel faces a way no gate takes (it must be turned), or the board is harder without turns
    const stuck = L.blocks.some(b => b.sw && !gateOk(L, b, b.sh));
    if (!stuck) { const plain = JSON.parse(JSON.stringify(L)); plain.blocks.forEach(b => delete b.sw);
      const r0 = CS.solve(plain, null, 15000); if (r0 && !r0.unsolvable && r0.relocs <= full.relocs) continue; }
    return { L, full };
  }
  return null;
}
const POST = T.mustUse === 'sw' && T.mustBig;
while (made < T.count) {
  if (POST) {
    const r = G.generate({ ...T, swivelP: 0, mustUse: null, target: [Math.max(1, T.target[0] - 1), T.target[1]] }, { tier: 'plain' });
    if (!r.lvl || !r.lvl.blocks.some(b => BIGS.includes(b.sh))) { process.stderr.write('.'); continue; }
    const got = addSwivels(r.lvl); if (!got) { process.stderr.write('s'); continue; }
    const { L: lvl, full } = got, opt = lvl.blocks.length + full.relocs;
    const level = { tier: name, ...lvl, opt, moves: opt + ({ e: 8, m: 5 }[BAND] || { expert: 3, maze: 3, frozen: 3, arrows: 3, blitz: 3, keys: 4, gatelock: 4, workshop: 3 }[base]), relocs: full.relocs };
    if (base === 'blitz') level.time = 25 + lvl.blocks.length * 3;
    out.push(level); made++;
    process.stderr.write(`\n${name} #${made}: ${lvl.w}x${lvl.h} blocks=${lvl.blocks.length} relocs=${full.relocs} sw=${lvl.blocks.filter(b => b.sw).length}`);
    fs.writeFileSync(OUT, JSON.stringify(out)); continue;
  }
  const { lvl, relocs } = makeLevel(T);
  if (!lvl || relocs < T.target[0] || relocs > T.target[1]) { process.stderr.write('.'); continue; }
  const full = CS.solve(lvl, null, 400000);
  if (!full || full.unsolvable) continue;
  // new-piece tiers: the new piece has to matter (without it the board is harder or impossible)
  if (T.mustUse) {
    const key = T.mustUse, has = lvl.blocks.filter(b => b[key]).length;
    if (!has) { process.stderr.write('n'); continue; }
    if (key === 'sw') {
      const plain = JSON.parse(JSON.stringify(lvl)); plain.blocks.forEach(b => delete b.sw);
      const r0 = CS.solve(plain, null, 400000);
      if (r0 && !r0.unsolvable && r0.relocs <= full.relocs) { process.stderr.write('s'); continue; }
    }
  }
  if (T.mustBig && !lvl.blocks.some(b => [15, 16, 22, 23, 24].includes(b.sh))) { process.stderr.write('b'); continue; }
  const opt = lvl.blocks.length + full.relocs;
  const slack = { easy: 8, medium: 5, hard: 3, superhard: 1, expert: 3, master: 2, legend: 1, blitz: 3, frozen: 3, mythic: 0, maze: 3, arrows: 3, easy2: 8, medium2: 5, keys: 4, gatelock: 4, workshop: 3, swivel: 8, steel: 5, easy3: 8, medium3: 5 }[base];
  const level = { tier: name, ...lvl, opt, moves: opt + slack, relocs: full.relocs };
  if (['superhard', 'master', 'legend'].includes(name)) level.time = 60 + lvl.blocks.length * 7;
  if (base === 'blitz') level.time = 25 + lvl.blocks.length * 3;   // a short clock
  if (name === 'mythic') level.time = 60 + lvl.blocks.length * 6;
  out.push(level); made++;
  process.stderr.write(`\n${name} #${made}: ${lvl.w}x${lvl.h} blocks=${lvl.blocks.length} relocs=${full.relocs} states=${full.states}`);
  fs.writeFileSync(OUT, JSON.stringify(out));
}
