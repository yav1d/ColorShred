// Builds the 25 "Winter Shred" advent puzzles: difficulty ramps from gentle (Dec 1) to tough (Dec 25).
// Deterministic (fixed seeds), each verified by the solver with its best move count.
// Usage: node tools/advent.js <year> <out.json>
const CS = require('../src/engine.js'); const G = require('../src/gen.js'); const fs = require('fs');
const [,, YEAR, OUT] = process.argv;
const out = [];
for (let day = 1; day <= 25; day++) {
  const d = 0.12 + (day - 1) * 0.027;                    // 0.12 .. 0.77
  let lvl = null, relocs = 0;
  for (let k = 0; k < 40 && !lvl; k++) {
    G.setSeed((+YEAR * 1000 + day * 37 + k * 7919) | 0);
    const T = Object.assign(G.unstoppableTier(d, Math.max(0, d - 0.04), Math.min(1, d + 0.04)), { tries: 80 });
    const r = G.generate(T, { cap: 6000 });
    if (!r.lvl) continue;
    const full = CS.solve(r.lvl, null, 400000);
    if (!full || full.unsolvable) continue;
    lvl = r.lvl; relocs = full.relocs;
  }
  const opt = lvl.blocks.length + relocs;
  out.push({ tier: 'advent', day, ...lvl, relocs, opt, moves: opt + 5 });
  process.stderr.write(`Dec ${day}: ${lvl.w}x${lvl.h} blocks=${lvl.blocks.length} extra=${relocs}\n`);
}
fs.writeFileSync(OUT, JSON.stringify(out));
