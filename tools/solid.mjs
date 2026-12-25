// 一塊零件的「離表面多遠」格子：外面是正的、裡面是負的。用來找手該貼在哪裡、有沒有插進身體
import { cross, sub, unit } from './math.mjs'

const CELL = 0.005, BAND = 0.03
/** 點到三角形的距離平方。p 在三角形的座標裡：a 是原點，b、c 是兩條邊 */
function apart(px, py, pz, bx, by, bz, cx, cy, cz) {
  const far = (x, y, z) => x * x + y * y + z * z, at = (v, w) => far(px - bx * v - cx * w, py - by * v - cy * w, pz - bz * v - cz * w)
  const d1 = bx * px + by * py + bz * pz, d2 = cx * px + cy * py + cz * pz
  if (d1 <= 0 && d2 <= 0) return far(px, py, pz)
  const bb = far(bx, by, bz), bc = bx * cx + by * cy + bz * cz, cc = far(cx, cy, cz), d3 = d1 - bb, d4 = d2 - bc
  if (d3 >= 0 && d4 <= d3) return at(1, 0)
  const vc = d1 * d4 - d3 * d2
  if (vc <= 0 && d1 >= 0 && d3 <= 0) return at(d1 / (d1 - d3), 0)
  const d5 = d1 - bc, d6 = d2 - cc
  if (d6 >= 0 && d5 <= d6) return at(0, 1)
  const vb = d5 * d2 - d1 * d6
  if (vb <= 0 && d2 >= 0 && d6 <= 0) return at(0, d2 / (d2 - d6))
  const va = d3 * d6 - d5 * d4
  if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) { const w = (d4 - d3) / (d4 - d3 + d5 - d6); return at(1 - w, w) }
  const k = 1 / (va + vb + vc)
  return at(vb * k, vc * k)
}
export function solid(points, faces) {
  const low = [0, 1, 2].map((k) => Math.min(...points.map((p) => p[k])) - BAND), size = [0, 1, 2].map((k) => Math.ceil((Math.max(...points.map((p) => p[k])) + BAND - low[k]) / CELL) + 1)
  const [nx, ny, nz] = size, D = new Float32Array(nx * ny * nz).fill(BAND), hits = new Map()
  for (const f of faces) {
    const [a, b, c] = f.map((i) => points[i]), ab = sub(b, a), ac = sub(c, a), n = unit(cross(ab, ac)), from = [0, 1, 2].map((k) => Math.max(0, Math.floor((Math.min(a[k], b[k], c[k]) - BAND - low[k]) / CELL))), to = [0, 1, 2].map((k) => Math.min(size[k] - 1, Math.ceil((Math.max(a[k], b[k], c[k]) + BAND - low[k]) / CELL)))
    for (let z = from[2]; z <= to[2]; z++) for (let y = from[1]; y <= to[1]; y++) for (let x = from[0]; x <= to[0]; x++) {
      const i = x + nx * (y + ny * z), px = low[0] + x * CELL - a[0], py = low[1] + y * CELL - a[1], pz = low[2] + z * CELL - a[2], out = px * n[0] + py * n[1] + pz * n[2]
      if (Math.abs(out) >= D[i]) continue
      const d = Math.sqrt(apart(px, py, pz, ab[0], ab[1], ab[2], ac[0], ac[1], ac[2]))
      if (d < D[i]) D[i] = d
    }
    // 沿著 x 方向的每條線穿過哪些三角形，用來分裡外
    const e = (p, q, y, z) => (q[1] - p[1]) * (z - p[2]) - (q[2] - p[2]) * (y - p[1])
    for (let z = from[2]; z <= to[2]; z++) for (let y = from[1]; y <= to[1]; y++) {
      const Y = low[1] + y * CELL + 1.3e-6, Z = low[2] + z * CELL + 2.7e-6, u = e(b, c, Y, Z), v = e(c, a, Y, Z), w = e(a, b, Y, Z)
      if ((u > 0 && v > 0 && w > 0) || (u < 0 && v < 0 && w < 0)) { const key = y + ny * z; if (!hits.has(key)) hits.set(key, []); hits.get(key).push((a[0] * u + b[0] * v + c[0] * w) / (u + v + w)) }
    }
  }
  for (const [key, list] of hits) { list.sort((a, b) => a - b); for (let x = 0; x < nx; x++) { const at = low[0] + x * CELL; if (list.filter((h) => h < at).length % 2) D[x + nx * key] *= -1 } }
  /** 零件原本座標裡的一點離表面多遠，太遠就回 BAND */
  return (p) => {
    const g = [0, 1, 2].map((k) => (p[k] - low[k]) / CELL), i = g.map(Math.floor)
    if (i.some((v, k) => v < 0 || v >= size[k] - 1)) return BAND
    const [fx, fy, fz] = g.map((v, k) => v - i[k]), o = i[0] + nx * (i[1] + ny * i[2]), row = (o) => D[o] + (D[o + 1] - D[o]) * fx, flat = (o) => row(o) + (row(o + nx) - row(o)) * fy
    return flat(o) + (flat(o + nx * ny) - flat(o)) * fz
  }
}
