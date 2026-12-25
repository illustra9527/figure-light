export type Vec = [number, number, number]
/** 旋轉，四元數 x、y、z、w */
export type Turn = [number, number, number, number]
export const add = (a: Vec, b: Vec, k = 1): Vec => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k]
export const sub = (a: Vec, b: Vec) => add(a, b, -1)
export const dot = (a: Vec, b: Vec) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
export const cross = (a: Vec, b: Vec): Vec => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
export const unit = (a: Vec): Vec => { const l = Math.hypot(...a) || 1; return [a[0] / l, a[1] / l, a[2] / l] }
export const mix = (a: Vec, b: Vec, k: number): Vec => add(a, sub(b, a), k)
export const both = ([ax, ay, az, aw]: Turn, [bx, by, bz, bw]: Turn): Turn => [aw * bx + ax * bw + ay * bz - az * by, aw * by - ax * bz + ay * bw + az * bx, aw * bz + ax * by - ay * bx + az * bw, aw * bw - ax * bx - ay * by - az * bz]
export const spin = (axis: Vec, a: number): Turn => { const s = Math.sin(a / 2); return [axis[0] * s, axis[1] * s, axis[2] * s, Math.cos(a / 2)] }
export const turned = ([x, y, z, w]: Turn, v: Vec): Vec => { const t = cross([x, y, z], v); return add(add(v, t, 2 * w), cross([x, y, z], t), 2) }
/** 從 a 轉到 b 的路上走 k（0～1） */
export function part(a: Turn, b: Turn, k: number): Turn {
  const s = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3] < 0 ? -1 : 1, q = a.map((v, i) => v * (1 - k) + b[i] * k * s), l = Math.hypot(...q)
  return q.map((v) => v / l) as Turn
}
/** 把 a 方向轉到 b 方向，走最短的路 */
export function between(a: Vec, b: Vec): Turn {
  const u = unit(a), v = unit(b), c = cross(u, v), w = 1 + dot(u, v), l = Math.hypot(...c, w)
  return [c[0] / l, c[1] / l, c[2] / l, w / l]
}
