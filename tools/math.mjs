// 向量和四元數（x, y, z, w）
export const add = (a, b, k = 1) => a.map((v, i) => v + b[i] * k)
export const sub = (a, b) => add(a, b, -1)
export const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
export const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
export const len = (a) => Math.hypot(...a)
export const unit = (a) => { const l = len(a) || 1; return a.map((v) => v / l) }
export const qmul = ([ax, ay, az, aw], [bx, by, bz, bw]) => [aw * bx + ax * bw + ay * bz - az * by, aw * by - ax * bz + ay * bw + az * bx, aw * bz + ax * by - ay * bx + az * bw, aw * bw - ax * bx - ay * by - az * bz]
/** 繞 axis 轉 a（弧度） */
export const spin = (axis, a) => [...unit(axis).map((v) => v * Math.sin(a / 2)), Math.cos(a / 2)]
/** 把 a 方向轉到 b 方向，走最短的路 */
export const between = (a, b) => { const u = unit(a), v = unit(b); return unit([...cross(u, v), 1 + dot(u, v)]) }
export const turned = (q, v) => { const [x, y, z, w] = q, u = [x, y, z], t = cross(u, v).map((c) => c * 2); return add(add(v, t, w), cross(u, t)) }
/** 旋轉矩陣（一列一列）轉成四元數 */
export function fromMatrix([a, b, c, d, e, f, g, h, i]) {
  const t = a + e + i
  if (t > 0) { const s = Math.sqrt(t + 1) * 2; return unit([(h - f) / s, (c - g) / s, (d - b) / s, s / 4]) }
  if (a > e && a > i) { const s = Math.sqrt(1 + a - e - i) * 2; return unit([s / 4, (b + d) / s, (c + g) / s, (h - f) / s]) }
  if (e > i) { const s = Math.sqrt(1 + e - a - i) * 2; return unit([(b + d) / s, s / 4, (f + h) / s, (c - g) / s]) }
  const s = Math.sqrt(1 + i - a - e) * 2
  return unit([(c + g) / s, (f + h) / s, s / 4, (d - b) / s])
}
