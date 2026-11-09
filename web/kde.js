/* Shared Gaussian KDE over map points (0..100 x 0..100).

Single kernel for the dashboard density metric, the fly density metric,
and the fly terrain builder — one bandwidth semantic, one bilinear
sampler, one identity key. Loaded as a classic script before app.js
(index.html) and before the fly module (fly.html); sets window.MM_KDE.

Conventions (kept identical to the code this replaces):
- gaussian splat truncated at 3*bandwidth, cell units
- flipY=true: grid row 0 is map y=100 (canvas convention, density metrics)
- flipY=false: grid row 0 is map y=0 (terrain builder convention)
*/

(function () {
  'use strict';

  function keyOf(pts) {
    if (!pts || !pts.length) return '0:';
    function fk(p) { return (p.branch || 0) + ':' + (p.step || 0); }
    return pts.length + ':' + fk(pts[0]) + '/' + fk(pts[pts.length - 1]);
  }

  function splat(pts, n, bw, flipY, cut) {
    var grid = new Float64Array(n * n);
    if (!pts || !pts.length) return grid;
    var cell = 100 / (n - 1), rad = Math.ceil((bw * 3) / cell);
    var i, gx, gy;
    for (i = 0; i < pts.length; i++) {
      var p = pts[i];
      if (typeof p.x !== 'number' || typeof p.y !== 'number') continue;
      if (cut !== undefined && p.step > cut) continue;
      var px = (p.x / 100) * (n - 1);
      var py = flipY ? (1 - p.y / 100) * (n - 1) : (p.y / 100) * (n - 1);
      var x0 = Math.max(0, Math.floor(px - rad)), x1 = Math.min(n - 1, Math.ceil(px + rad));
      var y0 = Math.max(0, Math.floor(py - rad)), y1 = Math.min(n - 1, Math.ceil(py + rad));
      for (gy = y0; gy <= y1; gy++) for (gx = x0; gx <= x1; gx++) {
        var dx = (gx - px) * cell, dy = (gy - py) * cell;
        grid[gy * n + gx] += Math.exp(-(dx * dx + dy * dy) / (2 * bw * bw));
      }
    }
    return grid;
  }

  function gridMax(grid) {
    var mx = 0;
    for (var i = 0; i < grid.length; i++) if (grid[i] > mx) mx = grid[i];
    return mx;
  }

  function sample(grid, n, x, y, flipY) {
    var qx = (x / 100) * (n - 1);
    var qy = flipY ? (1 - y / 100) * (n - 1) : (y / 100) * (n - 1);
    var ix = Math.max(0, Math.min(n - 2, Math.floor(qx)));
    var iy = Math.max(0, Math.min(n - 2, Math.floor(qy)));
    var fx = Math.max(0, Math.min(1, qx - ix));
    var fy = Math.max(0, Math.min(1, qy - iy));
    return grid[iy * n + ix] * (1 - fx) * (1 - fy) + grid[iy * n + ix + 1] * fx * (1 - fy) +
      grid[(iy + 1) * n + ix] * (1 - fx) * fy + grid[(iy + 1) * n + ix + 1] * fx * fy;
  }

  /* splat + normalize-to-max + write per-point field; returns keyOf(pts) */
  function paint(pts, n, bw, flipY, field) {
    var grid = splat(pts, n, bw, flipY, undefined);
    var mx = gridMax(grid);
    for (var i = 0; i < pts.length; i++) {
      var p = pts[i];
      if (typeof p.x !== 'number' || typeof p.y !== 'number') continue;
      p[field] = mx > 0 ? sample(grid, n, p.x, p.y, flipY) / mx : 0;
    }
    return keyOf(pts);
  }

  window.MM_KDE = {
    keyOf: keyOf, splat: splat, gridMax: gridMax, sample: sample, paint: paint
  };
})();
