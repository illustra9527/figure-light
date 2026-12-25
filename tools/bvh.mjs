// 讀 BVH，算出某一格每個關節的位置和方向
import { readFileSync } from 'node:fs'
const D = Math.PI / 180
const mul = (a, b) => [0, 1, 2].flatMap((r) => [0, 1, 2].map((c) => a[r * 3] * b[c] + a[r * 3 + 1] * b[c + 3] + a[r * 3 + 2] * b[c + 6]))
const app = (m, v) => [0, 1, 2].map((r) => m[r * 3] * v[0] + m[r * 3 + 1] * v[1] + m[r * 3 + 2] * v[2])
const rot = { X: (a) => { const c = Math.cos(a), s = Math.sin(a); return [1, 0, 0, 0, c, -s, 0, s, c] }, Y: (a) => { const c = Math.cos(a), s = Math.sin(a); return [c, 0, s, 0, 1, 0, -s, 0, c] }, Z: (a) => { const c = Math.cos(a), s = Math.sin(a); return [c, -s, 0, s, c, 0, 0, 0, 1] } }
export function bvh(file) {
  const w = readFileSync(file, 'utf8').split(/\s+/), joints = [], stack = []
  let i = 0, at = 0
  for (; w[i] !== 'MOTION'; i++) {
    if (w[i] === 'ROOT' || w[i] === 'JOINT') { joints.push({ name: w[i + 1], up: stack.at(-1) ?? -1, chan: [] }); stack.push(joints.length - 1) }
    else if (w[i] === 'End') { joints.push({ name: joints[stack.at(-1)].name + 'End', up: stack.at(-1), chan: [] }); stack.push(joints.length - 1) }
    else if (w[i] === '}') stack.pop()
    else if (w[i] === 'OFFSET') joints[stack.at(-1)].off = [1, 2, 3].map((k) => Number(w[i + k]))
    else if (w[i] === 'CHANNELS') { const n = Number(w[i + 1]); joints[stack.at(-1)].chan = w.slice(i + 2, i + 2 + n); joints[stack.at(-1)].at = at; at += n }
  }
  const frames = Number(w[w.indexOf('Frames:', i) + 1]), from = w.indexOf('Time:', i) + 2
  return { joints, frames, pose(f) {
    const P = {}, R = {}, out = []
    joints.forEach((j) => {
      let r = [1, 0, 0, 0, 1, 0, 0, 0, 1], p = [...j.off]
      j.chan.forEach((c, k) => { const v = Number(w[from + f * at + j.at + k]); if (c.endsWith('position')) p['XYZ'.indexOf(c[0])] = v; else r = mul(r, rot[c[0]](v * D)) })
      const u = out[j.up]
      const o = u ? { p: app(u.r, p).map((v, k) => v + u.p[k]), r: mul(u.r, r) } : { p, r }
      out.push(o); P[j.name] = o.p; R[j.name] = o.r
    })
    return { P, R }
  } }
}
