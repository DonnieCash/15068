// PART 1 of 5 (environment): the walk grid.
// A storefront's floor as a grid of small cells. Each cell is 0 (nothing known), 1 (walkable)
// or 2 (blocked), and has a ground height. A scan brings its own grid (made by tools/NKScan);
// a built room or lot fills one from rectangles. Moving, path finding and "where can I stand to
// look at this" all read the grid, so they work the same in every kind of space.
import { base64Bytes } from '../util.js';

export class NavGrid {
  constructor(x0, z0, cell, nx, nz) {
    this.x0 = x0; this.z0 = z0; this.cell = cell; this.nx = nx; this.nz = nz;
    this.state = new Uint8Array(nx * nz);
    this.y = new Float32Array(nx * nz);
  }

  // From a scan's nav file (format nks-nav/1).
  static fromScan(j) {
    const g = new NavGrid(j.x0, j.z0, j.cell, j.nx, j.nz);
    g.state.set(base64Bytes(j.walk).subarray(0, g.state.length));
    const h = new Int8Array(base64Bytes(j.y_cm).buffer);
    for (let i = 0; i < g.y.length; i++) g.y[i] = h[i] / 100;
    return g;
  }

  // The same grid, grown to cover a bigger rectangle.
  grown(minX, minZ, maxX, maxZ) {
    const c = this.cell;
    const ax = Math.min(0, Math.floor((minX - this.x0) / c)), az = Math.min(0, Math.floor((minZ - this.z0) / c));
    const bx = Math.max(this.nx, Math.ceil((maxX - this.x0) / c)), bz = Math.max(this.nz, Math.ceil((maxZ - this.z0) / c));
    if (ax === 0 && az === 0 && bx === this.nx && bz === this.nz) return this;
    const g = new NavGrid(this.x0 + ax * c, this.z0 + az * c, c, bx - ax, bz - az);
    for (let z = 0; z < this.nz; z++) {
      const from = z * this.nx, to = (z - az) * g.nx - ax;
      g.state.set(this.state.subarray(from, from + this.nx), to);
      g.y.set(this.y.subarray(from, from + this.nx), to);
    }
    return g;
  }

  index(x, z) {
    const cx = Math.floor((x - this.x0) / this.cell), cz = Math.floor((z - this.z0) / this.cell);
    return cx < 0 || cz < 0 || cx >= this.nx || cz >= this.nz ? -1 : cz * this.nx + cx;
  }
  centre(i) { return { x: this.x0 + (i % this.nx + 0.5) * this.cell, z: this.z0 + (Math.floor(i / this.nx) + 0.5) * this.cell }; }
  walkable(x, z) { const i = this.index(x, z); return i >= 0 && this.state[i] === 1; }

  // Ground height, blended over the walkable cells around the point so the eye does not step.
  ground(x, z) {
    const c = this.cell, fx = (x - this.x0) / c - 0.5, fz = (z - this.z0) / c - 0.5;
    const ix = Math.floor(fx), iz = Math.floor(fz), tx = fx - ix, tz = fz - iz;
    let sum = 0, wsum = 0;
    for (let dz = 0; dz < 2; dz++) for (let dx = 0; dx < 2; dx++) {
      const cx = ix + dx, cz = iz + dz;
      if (cx < 0 || cz < 0 || cx >= this.nx || cz >= this.nz) continue;
      const i = cz * this.nx + cx;
      if (this.state[i] !== 1) continue;
      const w = (dx ? tx : 1 - tx) * (dz ? tz : 1 - tz) + 1e-4;
      sum += this.y[i] * w; wsum += w;
    }
    if (wsum > 0) return sum / wsum;
    const i = this.index(x, z);
    return i >= 0 ? this.y[i] : 0;
  }

  // Cells in the rectangle that nothing is known about become walkable at height y.
  // With force, known cells are overwritten too.
  fillRect(x1, z1, x2, z2, y, force = false) {
    this._cells(x1, z1, x2, z2, i => { if (force || this.state[i] === 0) { this.state[i] = 1; this.y[i] = y; } });
  }
  blockRect(x1, z1, x2, z2) { this._cells(x1, z1, x2, z2, i => { this.state[i] = 2; }); }
  // Blocks a box turned by `heading` radians (the footprint of a car or a table).
  blockBox(cx, cz, halfLen, halfWid, heading, margin = 0.25) {
    const r = Math.hypot(halfLen, halfWid) + margin, cos = Math.cos(heading), sin = Math.sin(heading);
    this._cells(cx - r, cz - r, cx + r, cz + r, i => {
      const p = this.centre(i), dx = p.x - cx, dz = p.z - cz;
      const lx = dx * cos - dz * sin, lz = dx * sin + dz * cos;   // into the box's own axes
      if (Math.abs(lx) <= halfLen + margin && Math.abs(lz) <= halfWid + margin) this.state[i] = 2;
    });
  }
  _cells(x1, z1, x2, z2, fn) {
    const c = this.cell;
    const ax = Math.max(0, Math.floor((Math.min(x1, x2) - this.x0) / c)), bx = Math.min(this.nx - 1, Math.floor((Math.max(x1, x2) - this.x0) / c));
    const az = Math.max(0, Math.floor((Math.min(z1, z2) - this.z0) / c)), bz = Math.min(this.nz - 1, Math.floor((Math.max(z1, z2) - this.z0) / c));
    for (let z = az; z <= bz; z++) for (let x = ax; x <= bx; x++) fn(z * this.nx + x);
  }

  // The closest walkable spot to a point, searching out to maxR metres.
  nearest(x, z, maxR = 8) {
    if (this.walkable(x, z)) return { x, z };
    const c = this.cell, cx = Math.floor((x - this.x0) / c), cz = Math.floor((z - this.z0) / c), R = Math.ceil(maxR / c);
    let best = null, bestD = Infinity;
    for (let r = 1; r <= R; r++) {
      if (best && (r - 1) * c > Math.sqrt(bestD)) break;
      for (let dz = -r; dz <= r; dz++) for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dz)) !== r) continue;
        const ax = cx + dx, az = cz + dz;
        if (ax < 0 || az < 0 || ax >= this.nx || az >= this.nz) continue;
        const i = az * this.nx + ax;
        if (this.state[i] !== 1) continue;
        const p = this.centre(i), d = (p.x - x) * (p.x - x) + (p.z - z) * (p.z - z);
        if (d < bestD) { bestD = d; best = p; }
      }
    }
    return best;
  }

  // True when the line between two points never crosses a cell the grid knows nothing about
  // (a wall, the outside). Cells blocked by a car or a table count as seen through.
  sees(ax, az, bx, bz) {
    const d = Math.hypot(bx - ax, bz - az), n = Math.max(1, Math.ceil(d / (this.cell * 0.5)));
    for (let k = 0; k <= n; k++) {
      const t = k / n, i = this.index(ax + (bx - ax) * t, az + (bz - az) * t);
      if (i < 0 || this.state[i] === 0) return false;
    }
    return true;
  }

  // True when nothing stands between two points except the thing being looked at. Cells blocked by a car or a table
  // count as in the way, unless they lie inside `own`, the looked-at thing's own footprint
  // { x, z, halfLen, halfWid, heading (radians, compass), margin }.
  visibleOutside(ax, az, bx, bz, own) {
    const d = Math.hypot(bx - ax, bz - az), n = Math.max(1, Math.ceil(d / (this.cell * 0.5)));
    const sin = Math.sin(own.heading), cos = Math.cos(own.heading);
    for (let k = 0; k <= n; k++) {
      const t = k / n, x = ax + (bx - ax) * t, z = az + (bz - az) * t, i = this.index(x, z);
      if (i < 0) return false;
      const s = this.state[i];
      if (s === 1) continue;
      if (s === 2) {
        const dx = x - own.x, dz = z - own.z, lx = dx * sin - dz * cos, lz = dx * cos + dz * sin;
        if (Math.abs(lx) <= own.halfLen + own.margin && Math.abs(lz) <= own.halfWid + own.margin) continue;
      }
      return false;
    }
    return true;
  }

  // True when the straight line between two points stays on walkable cells.
  clear(ax, az, bx, bz) {
    const d = Math.hypot(bx - ax, bz - az), n = Math.max(1, Math.ceil(d / (this.cell * 0.5)));
    for (let k = 0; k <= n; k++) { const t = k / n; if (!this.walkable(ax + (bx - ax) * t, az + (bz - az) * t)) return false; }
    return true;
  }

  // A walking route between two points, or null when there is none. A* over the cells,
  // then the corners that are not needed are removed.
  path(ax, az, bx, bz) {
    const s = this.nearest(ax, az, 3), e = this.nearest(bx, bz, 8);
    if (!s || !e) return null;
    if (this.clear(s.x, s.z, e.x, e.z)) return [s, e];
    const nx = this.nx, start = this.index(s.x, s.z), goal = this.index(e.x, e.z);
    const N = nx * this.nz, g = new Float32Array(N).fill(Infinity), from = new Int32Array(N).fill(-1), done = new Uint8Array(N);
    const gx = goal % nx, gz = Math.floor(goal / nx);
    const h = i => { const dx = Math.abs(i % nx - gx), dz = Math.abs(Math.floor(i / nx) - gz); return Math.max(dx, dz) + 0.4142 * Math.min(dx, dz); };
    const heap = [], push = (i, f) => { heap.push([f, i]); let k = heap.length - 1; while (k > 0) { const p = (k - 1) >> 1; if (heap[p][0] <= heap[k][0]) break; [heap[p], heap[k]] = [heap[k], heap[p]]; k = p; } };
    const pop = () => {
      const top = heap[0], last = heap.pop();
      if (heap.length) { heap[0] = last; let k = 0; for (;;) { const l = 2 * k + 1, r = l + 1; let m = k; if (l < heap.length && heap[l][0] < heap[m][0]) m = l; if (r < heap.length && heap[r][0] < heap[m][0]) m = r; if (m === k) break; [heap[m], heap[k]] = [heap[k], heap[m]]; k = m; } }
      return top;
    };
    g[start] = 0; push(start, h(start));
    let found = false;
    while (heap.length) {
      const cur = pop()[1];
      if (done[cur]) continue; done[cur] = 1;
      if (cur === goal) { found = true; break; }
      const cx = cur % nx, cz = Math.floor(cur / nx);
      for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
        if (!dx && !dz) continue;
        const ax2 = cx + dx, az2 = cz + dz;
        if (ax2 < 0 || az2 < 0 || ax2 >= nx || az2 >= this.nz) continue;
        const n = az2 * nx + ax2;
        if (this.state[n] !== 1 || done[n]) continue;
        if (dx && dz && (this.state[cz * nx + ax2] !== 1 || this.state[az2 * nx + cx] !== 1)) continue; // no cutting corners
        const cost = g[cur] + (dx && dz ? 1.4142 : 1);
        if (cost < g[n]) { g[n] = cost; from[n] = cur; push(n, cost + h(n)); }
      }
    }
    if (!found) return null;
    const cells = []; for (let i = goal; i !== -1; i = from[i]) cells.push(this.centre(i)); cells.reverse();
    cells[0] = s; cells[cells.length - 1] = e;
    const out = [cells[0]]; let a = 0;
    while (a < cells.length - 1) {
      let b = cells.length - 1;
      while (b > a + 1 && !this.clear(cells[a].x, cells[a].z, cells[b].x, cells[b].z)) b--;
      out.push(cells[b]); a = b;
    }
    return out;
  }
}
