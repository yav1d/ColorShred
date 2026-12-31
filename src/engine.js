// ColorShred engine: rules + solver. Shared by the browser game and the Node level generator.
(function (root) {
  'use strict';

  // Shapes as cell offsets [dx, dy]
  const SHAPES = [
    [[0,0]],                          // 0  1x1
    [[0,0],[1,0]],                    // 1  2x1
    [[0,0],[0,1]],                    // 2  1x2
    [[0,0],[1,0],[2,0]],              // 3  3x1
    [[0,0],[0,1],[0,2]],              // 4  1x3
    [[0,0],[1,0],[0,1],[1,1]],        // 5  2x2
    [[0,0],[0,1],[1,1]],              // 6  L small
    [[1,0],[0,1],[1,1]],              // 7
    [[0,0],[1,0],[0,1]],              // 8
    [[0,0],[1,0],[1,1]],              // 9
    [[0,0],[0,1],[0,2],[1,2]],        // 10 L
    [[0,0],[1,0],[2,0],[1,1]],        // 11 T
    [[0,0],[1,0],[2,0],[0,1]],        // 12 L flat
    [[1,0],[1,1],[1,2],[0,2]],        // 13 J
    [[0,0],[1,0],[1,1],[2,1]],        // 14 Z
    [[0,0],[1,0],[2,0],[0,1],[1,1],[2,1]], // 15 3x2
    [[0,0],[1,0],[0,1],[1,1],[0,2],[1,2]], // 16 2x3
    // the L piece facing every way (10, 12 and 13 above are three of its eight)
    [[0,0],[1,0],[0,1],[0,2]],        // 17
    [[0,0],[1,0],[1,1],[1,2]],        // 18
    [[0,0],[0,1],[1,1],[2,1]],        // 19
    [[2,0],[0,1],[1,1],[2,1]],        // 20
    [[0,0],[1,0],[2,0],[2,1]],        // 21
    // the big pieces: a 6-long bar both ways and a 3x3 square
    [[0,0],[1,0],[2,0],[3,0],[4,0],[5,0],[0,1],[1,1],[2,1],[3,1],[4,1],[5,1]], // 22 6x2
    [[0,0],[1,0],[0,1],[1,1],[0,2],[1,2],[0,3],[1,3],[0,4],[1,4],[0,5],[1,5]], // 23 2x6
    [[0,0],[1,0],[2,0],[0,1],[1,1],[2,1],[0,2],[1,2],[2,2]],                   // 24 3x3
  ];
  const shapeInfo = SHAPES.map(cells => {
    let w = 0, h = 0;
    for (const [x, y] of cells) { w = Math.max(w, x + 1); h = Math.max(h, y + 1); }
    return { cells, w, h };
  });
  // Swivel blocks: ROT[sh] is the shape turned a quarter clockwise (-1 if that shape isn't in the set)
  const ROT = shapeInfo.map(({ cells, h }) => {
    const key = cs => cs.map(([x, y]) => x + ',' + y).sort().join(' ');
    const want = key(cells.map(([x, y]) => [h - 1 - y, x]));
    return SHAPES.findIndex(c => key(c) === want);
  });

  // axis: 0 = free, 1 = horizontal only, 2 = vertical only
  // Level: {w,h,walls:[idx], gates:[{s:'L'|'R'|'T'|'B', p, n, c, lock}], blocks:[{c,sh,x,y,ax,ice,lock}]}
  // lock (Season 3): the index of a key block. A locked block can't move, and a locked gate stays shut,
  // until that key block has been shredded.

  function makeCtx(level) {
    const { w, h } = level;
    const wall = new Uint8Array(w * h);
    for (const i of level.walls || []) wall[i] = 1;
    const blocks = level.blocks.map(b => ({ ...b, ax: b.hv ? 1 : (b.ax || 0), ice: b.ice || 0 }));
    // Precompute for each block: list of valid anchors (fits inside & not on walls), and exit flags
    const per = blocks.map(b => makePer(level, wall, b));
    return { level, w, h, wall, blocks, per };
  }
  function makePer(level, wall, b) {
      const { w, h } = level;
      const si = shapeInfo[b.sh];
      const anchors = new Int32Array(w * h).fill(-1);
      const list = [];
      for (let y = 0; y + si.h <= h; y++) for (let x = 0; x + si.w <= w; x++) {
        let ok = true;
        for (const [dx, dy] of si.cells) if (wall[(y + dy) * w + x + dx]) { ok = false; break; }
        if (ok) { anchors[y * w + x] = list.length; list.push(y * w + x); }
      }
      const exitSide = list.map(a => exitAt(level, b, si, a % w, (a / w) | 0));
      const exitGates = list.map(a => exitGatesAt(level, b, si, a % w, (a / w) | 0));
      return { si, anchors, list, exitSide, exitGates };
  }

  // Gate sides a block anchored at (x,y) lines up with (touching the wall, span inside the gate). '' if none.
  // Lining up is not enough on its own: sweepCells() must also be clear (see canExitFrom).
  function exitAt(level, b, si, x, y) {
    let out = '';
    for (const g of level.gates) {
      if (g.c !== b.c) continue;
      let s = '';
      if (g.s === 'L' && x === 0 && b.ax !== 2 && y >= g.p && y + si.h <= g.p + g.n) s = 'L';
      if (g.s === 'R' && x + si.w === level.w && b.ax !== 2 && y >= g.p && y + si.h <= g.p + g.n) s = 'R';
      if (g.s === 'T' && y === 0 && b.ax !== 1 && x >= g.p && x + si.w <= g.p + g.n) s = 'T';
      if (g.s === 'B' && y + si.h === level.h && b.ax !== 1 && x >= g.p && x + si.w <= g.p + g.n) s = 'B';
      if (s && !out.includes(s)) out += s;
    }
    return out;
  }

  // Same as exitAt, but per gate: [[side, gateIndex], ...] (needed to know which gates are locked)
  function exitGatesAt(level, b, si, x, y) {
    const out = [];
    level.gates.forEach((g, gi) => {
      if (g.c !== b.c) return;
      const one = exitAt({ w: level.w, h: level.h, gates: [g] }, b, si, x, y);
      if (one) out.push([one, gi]);
    });
    return out;
  }
  // A gate is shut while its key block is still on the board (pos unknown, e.g. a lone-block check: open)
  const gateShut = (ctx, gi, pos) => { const k = ctx.level.gates[gi].lock; return k != null && !!pos && pos[k] >= 0; };

  // Board cells the block's cells pass over on their way out through `side`
  // (e.g. the empty notch of an L shape). They must be free for the block to leave.
  function sweepCells(ctx, i, a, side) {
    const w = ctx.w, x = a % w, y = (a / w) | 0, out = [];
    const cells = ctx.per[i].si.cells, own = new Set(cells.map(([dx, dy]) => (y + dy) * w + x + dx));
    const [sx, sy] = { L: [-1, 0], R: [1, 0], T: [0, -1], B: [0, 1] }[side];
    for (const [dx, dy] of cells) {
      let cx = x + dx + sx, cy = y + dy + sy;
      while (cx >= 0 && cy >= 0 && cx < w && cy < ctx.h) {
        const c = cy * w + cx; if (!own.has(c)) out.push(c);
        cx += sx; cy += sy;
      }
    }
    return out;
  }
  function clearSides(ctx, occ, i, a, pos) {
    const k = ctx.per[i].anchors[a]; if (k < 0) return '';
    let out = '';
    for (const [side, gi] of ctx.per[i].exitGates[k]) {
      if (out.includes(side) || gateShut(ctx, gi, pos)) continue;
      if (sweepCells(ctx, i, a, side).every(c => !ctx.wall[c] && (occ[c] === -1 || occ[c] === i))) out += side;
    }
    return out;
  }

  // occupancy grid from positions (pos[i] = anchor index or -1 removed)
  function occupancy(ctx, pos) {
    const occ = new Int16Array(ctx.w * ctx.h).fill(-1);
    for (let i = 0; i < pos.length; i++) {
      if (pos[i] < 0) continue;
      const x = pos[i] % ctx.w, y = (pos[i] / ctx.w) | 0;
      for (const [dx, dy] of ctx.per[i].si.cells) occ[(y + dy) * ctx.w + x + dx] = i;
    }
    return occ;
  }

  function fits(ctx, occ, i, x, y) {
    const p = ctx.per[i];
    if (x < 0 || y < 0 || x + p.si.w > ctx.w || y + p.si.h > ctx.h) return false;
    if (p.anchors[y * ctx.w + x] < 0) return false;
    for (const [dx, dy] of p.si.cells) {
      const o = occ[(y + dy) * ctx.w + x + dx];
      if (o !== -1 && o !== i) return false;
    }
    return true;
  }

  function removedCount(pos) { let n = 0; for (const p of pos) if (p < 0) n++; return n; }
  function frozen(ctx, pos, i) { const b = ctx.blocks[i]; return b.ice > removedCount(pos) || (b.lock != null && pos[b.lock] >= 0); }

  // BFS reachable anchors for block i
  function reachable(ctx, occ, pos, i) {
    const w = ctx.w, start = pos[i], ax = ctx.blocks[i].ax;
    const seen = new Set([start]); const q = [start];
    const dirs = [];
    if (ax !== 2) dirs.push([1, 0], [-1, 0]);
    if (ax !== 1) dirs.push([0, 1], [0, -1]);
    for (let qi = 0; qi < q.length; qi++) {
      const a = q[qi], x = a % w, y = (a / w) | 0;
      for (const [dx, dy] of dirs) {
        const nx = x + dx, ny = y + dy;
        if (!fits(ctx, occ, i, nx, ny)) continue;
        const na = ny * w + nx;
        if (!seen.has(na)) { seen.add(na); q.push(na); }
      }
    }
    return q;
  }

  function canExitFrom(ctx, i, a, occ, pos) {
    const p = ctx.per[i]; const k = p.anchors[a];
    return k >= 0 && p.exitSide[k] !== '' && clearSides(ctx, occ, i, a, pos) !== '';
  }

  // Remove every block that can currently reach an exit; repeat until stable.
  function closure(ctx, pos) {
    pos = pos.slice(); let exits = 0, changed = true;
    const occ = occupancy(ctx, pos);
    while (changed) {
      changed = false;
      for (let i = 0; i < pos.length; i++) {
        if (pos[i] < 0 || frozen(ctx, pos, i)) continue;
        const r = reachable(ctx, occ, pos, i);
        if (r.some(a => canExitFrom(ctx, i, a, occ, pos))) {
          const x = pos[i] % ctx.w, y = (pos[i] / ctx.w) | 0;
          for (const [dx, dy] of ctx.per[i].si.cells) occ[(y + dy) * ctx.w + x + dx] = -1;
          pos[i] = -1; exits++; changed = true;
        }
      }
    }
    return { pos, exits };
  }

  // Min relocations BFS. Returns {relocs, plan:[{i, to}], states} or null if unsolvable/capped.
  function solve(level, startPos, cap) {
    if (special(level)) return solveX(level, startPos, cap);
    cap = cap || 200000;
    const ctx = level.__ctx || makeCtx(level);
    const p0 = startPos ? startPos.slice() : ctx.blocks.map(b => b.y * ctx.w + b.x);
    const c0 = closure(ctx, p0).pos;
    const key = p => p.join(',');
    if (c0.every(v => v < 0)) return { relocs: 0, plan: [], states: 1 };
    const parent = new Map([[key(c0), null]]);
    const W = ctx.w, N = c0.length;
    let frontier = [c0], depth = 0, states = 1;
    while (frontier.length) {
      depth++;
      const next = [];
      for (const s of frontier) {
        const occ = occupancy(ctx, s);
        const R = [], F = [];
        for (let j = 0; j < N; j++) {
          if (s[j] < 0 || frozen(ctx, s, j)) { R.push(null); F.push(null); continue; }
          const r = reachable(ctx, occ, s, j); R.push(r);
          const f = new Uint8Array(W * ctx.h); const ax = ctx.blocks[j].ax;
          for (const a of r) {
            const x = a % W, y = (a / W) | 0;
            const ek = ctx.per[j].anchors[a];
            for (const side of ctx.per[j].exitSide[ek]) for (const c of sweepCells(ctx, j, a, side)) f[c] = 1;
            for (const [dx, dy] of ctx.per[j].si.cells) {
              const cx = x + dx, cy = y + dy;
              if (ax !== 2) { if (cx > 0) f[cy * W + cx - 1] = 1; if (cx < W - 1) f[cy * W + cx + 1] = 1; }
              if (ax !== 1) { if (cy > 0) f[(cy - 1) * W + cx] = 1; if (cy < ctx.h - 1) f[(cy + 1) * W + cx] = 1; }
            }
          }
          F.push(f);
        }
        for (let i = 0; i < N; i++) {
          if (!R[i]) continue;
          const ox = s[i] % W, oy = (s[i] / W) | 0, cells = ctx.per[i].si.cells;
          for (const a of R[i]) {
            if (a === s[i]) continue;
            const t = s.slice(); t[i] = a;
            const nx = a % W, ny = (a / W) | 0;
            const occ2 = occ.slice();
            const freed = [];
            for (const [dx, dy] of cells) occ2[(oy + dy) * W + ox + dx] = -1;
            for (const [dx, dy] of cells) occ2[(ny + dy) * W + nx + dx] = i;
            for (const [dx, dy] of cells) { const c = (oy + dy) * W + ox + dx; if (occ2[c] === -1) freed.push(c); }
            let opens = false;
            for (let j = 0; j < N && !opens; j++) {
              if (j === i || !F[j]) continue;
              if (!freed.some(c => F[j][c])) continue;
              const r = reachable(ctx, occ2, t, j);
              if (r.some(b => canExitFrom(ctx, j, b, occ2, t))) opens = true;
            }
            const c = opens ? closure(ctx, t).pos : t;
            const k = key(c);
            if (parent.has(k)) continue;
            parent.set(k, { from: key(s), i, to: a });
            states++;
            if (c.every(v => v < 0)) {
              const plan = []; let cur = k;
              while (parent.get(cur)) { const e = parent.get(cur); plan.unshift({ i: e.i, to: e.to }); cur = e.from; }
              return { relocs: depth, plan, states };
            }
            if (states > cap) return null;
            next.push(c);
          }
        }
      }
      frontier = next;
    }
    return { unsolvable: true };
  }

  // ---------- Swivel and Heavy blocks ----------
  // Heavy (metal) blocks slide sideways only and drop straight down whenever nothing holds them up.
  // Returns the settled positions (a new array) and whether anything fell.
  function settle(ctx, pos) {
    const heavy = []; ctx.blocks.forEach((b, i) => { if (b.hv && pos[i] >= 0) heavy.push(i); });
    if (!heavy.length) return { pos, fell: false };
    pos = pos.slice(); const occ = occupancy(ctx, pos), W = ctx.w; let fell = false, moved = true;
    while (moved) {
      moved = false;
      heavy.sort((a, b) => pos[b] - pos[a]); // lowest first, so a stack comes down together
      for (const i of heavy) {
        let x = pos[i] % W, y = (pos[i] / W) | 0; const cells = ctx.per[i].si.cells;
        if (!fits(ctx, occ, i, x, y + 1)) continue;
        for (const [dx, dy] of cells) occ[(y + dy) * W + x + dx] = -1;
        while (fits(ctx, occ, i, x, y + 1)) y++;
        for (const [dx, dy] of cells) occ[(y + dy) * W + x + dx] = i;
        pos[i] = y * W + x; moved = fell = true;
      }
    }
    return { pos, fell };
  }
  const perCache = new WeakMap();
  function perFor(ctx, i, sh) { // geometry of block i as shape sh (cached per ctx)
    let m = perCache.get(ctx); if (!m) { m = new Map(); perCache.set(ctx, m); }
    const k = i + ':' + sh; let p = m.get(k);
    if (!p) { p = sh === ctx.blocks[i].sh ? ctx.per[i] : makePer(ctx.level, ctx.wall, { ...ctx.blocks[i], sh }); m.set(k, p); }
    return p;
  }
  // Turn block i a quarter clockwise where it stands. It turns about its middle when there's room,
  // otherwise it stays in the same top-left corner. Returns { sh, a } or null if there's no room.
  function rotateFit(ctx, pos, i) {
    const b = ctx.blocks[i]; if (!b.sw || pos[i] < 0) return null;
    const nsh = ROT[b.sh]; if (nsh < 0) return null;
    const cur = ctx.per[i].si, ns = shapeInfo[nsh], W = ctx.w, x = pos[i] % W, y = (pos[i] / W) | 0;
    const tmp = Object.create(ctx); tmp.per = ctx.per.slice(); tmp.per[i] = perFor(ctx.root || ctx, i, nsh);
    const occ = occupancy(ctx, pos);
    const cand = [[x + Math.floor((cur.w - ns.w) / 2), y + Math.floor((cur.h - ns.h) / 2)], [x + Math.ceil((cur.w - ns.w) / 2), y + Math.ceil((cur.h - ns.h) / 2)], [x, y]];
    for (const [cx, cy] of cand) if (fits(tmp, occ, i, cx, cy)) return { sh: nsh, a: cy * W + cx };
    return null;
  }
  const special = level => level.blocks.some(b => b.sw || b.hv);

  // Solver for boards with swivel or heavy blocks. A move is one drag (to any reachable spot, or out
  // through a gate) or one tap to turn a swivel block. Every block is shredded exactly once whatever the
  // order, so like solve() this counts relocations (drags that don't shred, and turns): moves = blocks + relocs.
  // With heavy blocks the order of shredding matters (a shred can drop a heavy block into the way), so exits
  // that make something fall are explored as free steps; exits that drop nothing are taken right away.
  function solveX(level, startPos, cap) {
    cap = cap || 200000;
    const ctx = level.__ctx || makeCtx(level), N = ctx.blocks.length, W = ctx.w;
    const heavyLvl = ctx.blocks.some(b => b.hv), swv = []; ctx.blocks.forEach((b, i) => { if (b.sw) swv.push(i); });
    const views = new Map();
    const view = sh => { const vk = swv.map(i => sh[i]).join(','); let v = views.get(vk); if (v) return v;
      v = Object.create(ctx); v.root = ctx; v.per = ctx.per.map((p, i) => sh[i] === ctx.blocks[i].sh ? p : perFor(ctx, i, sh[i]));
      v.blocks = ctx.blocks.map((b, i) => sh[i] === b.sh ? b : { ...b, sh: sh[i] }); views.set(vk, v); return v; };
    const exitable = (v, p, occ, i) => p[i] >= 0 && !frozen(v, p, i) && reachable(v, occ, p, i).some(a => canExitFrom(v, i, a, occ, p));
    const tidy = (v, p) => {
      p = settle(v, p).pos; if (!heavyLvl) return closure(v, p).pos;
      for (let changed = true; changed;) { // shred whatever can leave without dropping anything
        changed = false; const occ = occupancy(v, p);
        for (let i = 0; i < N; i++) {
          if (!exitable(v, p, occ, i)) continue;
          const t = p.slice(); t[i] = -1; const st = settle(v, t);
          if (!st.fell) { p = t; changed = true; break; }
        }
      }
      return p;
    };
    const sh0 = ctx.blocks.map(b => b.sh), v0 = view(sh0);
    const p0 = tidy(v0, startPos ? startPos.slice() : ctx.blocks.map(b => b.y * W + b.x));
    const key = (p, sh) => p.join(',') + '|' + swv.map(i => sh[i]).join(',');
    const done = p => p.every(v => v < 0);
    if (done(p0)) return { relocs: 0, plan: [], states: 1 };
    const parent = new Map([[key(p0, sh0), null]]);
    const finish = k => { const plan = []; let cur = k; while (parent.get(cur)) { const e = parent.get(cur); plan.unshift(e.step); cur = e.from; } return plan; };
    let layer = [[p0, sh0]], depth = 0, states = 1;
    while (layer.length) {
      const next = []; let found = null; // a finish one relocation further on: only taken once this depth is used up
      for (let li = 0; li < layer.length; li++) { // layer grows while we go: free exits stay at this depth
        const [s, sh] = layer[li], v = view(sh), occ = occupancy(v, s), ks = key(s, sh);
        const push = (t, tsh, step, free) => {
          const k = key(t, tsh), fin = done(t), d = free ? depth : depth + 1, old = parent.get(k);
          if (old !== undefined && (old === null || old.d <= d)) return null; // keep the cheaper way to reach a board
          parent.set(k, { from: ks, step, d }); states++;
          if (fin) { if (free) return k; if (!found) found = k; return null; }
          (free ? layer : next).push([t, tsh]); return null;
        };
        const won = k => ({ relocs: depth + 0, plan: finish(k), states });
        for (let i = 0; i < N; i++) {
          if (s[i] < 0 || frozen(v, s, i)) continue;
          const r = reachable(v, occ, s, i);
          let exitAt = -1;
          for (const a of r) {
            if (exitAt < 0 && canExitFrom(v, i, a, occ, s)) exitAt = a;
            if (a === s[i]) continue;
            const t = s.slice(); t[i] = a; push(tidy(v, t), sh, { i, to: a });
          }
          if (heavyLvl && exitAt >= 0) {
            const t = s.slice(); t[i] = -1; const k = push(tidy(v, t), sh, { i, to: exitAt, exit: true }, true);
            if (k) return won(k);
          }
          if (ctx.blocks[i].sw) {
            const rf = rotateFit(v, s, i);
            if (rf) { const t = s.slice(); t[i] = rf.a; const tsh = sh.slice(); tsh[i] = rf.sh;
              push(tidy(view(tsh), t), tsh, { i, to: rf.a, rot: true }); }
          }
        }
        if (states > cap) return null;
      }
      if (found) return { relocs: depth + 1, plan: finish(found), states };
      layer = next; depth++;
    }
    return { unsolvable: true };
  }

  root.CS = { SHAPES, shapeInfo, ROT, settle, rotateFit, special, solveX, makeCtx, occupancy, fits, reachable, closure, solve, frozen, canExitFrom, clearSides, sweepCells, exitAt, removedCount };
  if (typeof module !== 'undefined') module.exports = root.CS;
})(typeof window !== 'undefined' ? window : globalThis);
