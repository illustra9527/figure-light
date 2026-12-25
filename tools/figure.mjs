// 產生 public/figure/male.bin、female.bin：男女兩尊人偶和方塊版的零件
// 用法：node tools/figure.mjs <零件.json，由 tools/parts.py 產生> <放 bvh 的資料夾>
import { mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { gzipSync } from 'node:zlib'
import { BONES } from './bones.mjs'
import { bvh } from './bvh.mjs'
import { add, between, cross, dot, len, sub, unit } from './math.mjs'

const [, , partsFile, clips] = process.argv
const parts = JSON.parse(readFileSync(partsFile, 'utf8')), base = bvh(join(clips, '14_01.bvh')).joints, off = (name) => base.find((j) => j.name === name).off, round = (v, n = 4) => Number(v.toFixed(n))

const SPACE = 0.05          // 橫切線隔幾公尺一條
mkdirSync('public/figure', { recursive: true })
for (const [sex, list] of Object.entries(parts)) {
  const find = (name) => list.find((p) => p.name === name), pivot = (name) => find(name).pivot
  // 腳只看左右朝向，不然腳背的斜度會讓腳尖翹起來
  const level = (b, [x, y, z]) => (b.name.startsWith('foot') ? [x, 0, z] : [x, y, z])
  const bones = BONES.map((b) => ({
    name: b.name, up: BONES.findIndex((x) => x.name === b.up), pivot: pivot(b.name),
    // 人偶原本的手腳方向，轉到動作捕捉的起始方向
    rest: b.to ? between(level(b, sub(pivot(b.to), pivot(b.name))), level(b, off(b.aim))).map((v) => round(v, 5)) : [0, 0, 0, 1],
  }))
  const fingers = {}
  for (const s of ['.L', '.R']) {
    const across = unit(sub(pivot('finger_pinky' + s), pivot('finger_index' + s))), along = unit(sub(pivot('finger_middle' + s), pivot('hand' + s)))
    let palm = unit(cross(along, across))
    if (palm[0] * (s === '.L' ? -1 : 1) < 0) palm = palm.map((v) => -v)
    fingers[s] = { along, across: unit(sub(across, along.map((v) => v * dot(across, along)))), palm }
  }
  /** 手指從哪裡彎、多長。k：食指到小指是 0～3，拇指是 4 */
  const finger = (p) => {
    const k = ['finger_index', 'finger_middle', 'finger_ring', 'finger_pinky', 'thumb'].findIndex((n) => p.name.startsWith(n))
    if (k < 0) return
    const far = p.points.reduce((a, b) => (len(sub(b, p.pivot)) > len(sub(a, p.pivot)) ? b : a)), way = unit(sub(far, p.pivot)), { palm, across } = fingers[p.name.slice(-2)]
    return { k, way, long: len(sub(far, p.pivot)), axis: unit(cross(way, palm)), side: unit(cross(way, across)) }
  }
  /** 橫切線沿著哪個方向數 */
  const along = (p) => {
    const b = BONES.find((x) => x.name === p.bone), f = finger(p)
    if (f) return f.way
    return b.to ? unit(sub(pivot(b.to), pivot(b.name))) : [0, 1, 0]
  }
  const body = list.map((p) => ({ ...p, along: along(p), finger: finger(p), faces: p.faces.flatMap(([a, b, c, d]) => [[a, b, c], [a, c, d]]) }))

  // 方塊版：每塊骨頭量出前後左右，做成上下寬窄不同的方塊
  const boxes = []
  /** 從 from 往 way 方向的方塊。front 是正面朝哪裡；cut：兩端各在百分之幾的地方量寬度 */
  function block(name, bone, points, from, way, front, { cut = [0.14, 0.86], ends = [0, 1], shrink = 0.94, narrow = Infinity, ...more } = {}) {
    const z = unit(way), x = unit(cross(front, z)), y = cross(z, x), at = points.map((p) => { const d = sub(p, from); return [dot(d, x), dot(d, y), dot(d, z)] })
    const low = Math.min(...at.map((p) => p[2])), high = Math.max(...at.map((p) => p[2])), h = high - low
    const ring = (k) => { const near = at.filter((p) => Math.abs(p[2] - low - h * k) < h * 0.13), r = (i, f) => f(...near.map((p) => p[i])); return [r(0, Math.min), r(0, Math.max), r(1, Math.min), r(1, Math.max)] }
    const [a, b] = cut.map(ring), corners = []
    // 由兩處的寬度往兩端延伸，但不超過 25%，才不會變成尖的
    const stretch = (k) => a.map((v, i) => { const t = (k - cut[0]) / (cut[1] - cut[0]), w = v + (b[i] - v) * Math.min(1.12, Math.max(-0.12, t)); return w })
    for (const end of [0, 1]) {
      const [x0, x1, y0, y1] = stretch(ends[end]), mx = (x0 + x1) / 2, my = (y0 + y1) / 2, hx = Math.min((x1 - x0) / 2 * shrink, narrow), hy = (y1 - y0) / 2 * shrink, t = low + h * ends[end]
      for (const [sx, sy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) corners.push(add(add(add(from, x, mx + sx * hx), y, my + sy * hy), z, t))
    }
    const points8 = [], faces = []
    for (const q of [[0, 3, 2, 1], [4, 5, 6, 7], [0, 1, 5, 4], [1, 2, 6, 5], [2, 3, 7, 6], [3, 0, 4, 7]]) { const n = points8.length; points8.push(...q.map((i) => corners[i])); faces.push([n, n + 1, n + 2], [n, n + 2, n + 3]) }
    boxes.push({ name, bone, pivot: from, points: points8, faces, along: z, ...more })
  }
  const all = (...names) => names.flatMap((n) => find(n)?.points ?? []), F = [0, 0, 1], U = [0, 1, 0]
  block('head', 'head', all('head'), pivot('head'), U, F, { cut: [0.12, 0.68], shrink: 0.92 })
  block('neck', 'neck', all('neck'), pivot('neck'), U, F, { ends: [0.1, 0.95] })
  // 胸口讓出手臂的位置，不要和上臂疊在一起
  const chestHalf = pivot('arm_upper.L')[0] - 0.045
  block('chest', 'chest', all('chest'), pivot('chest'), U, F, { cut: [0.2, 0.72], ends: [0.12, 0.9], shrink: 0.95, narrow: chestHalf })
  block('belly', 'belly', all('belly'), pivot('belly'), U, F, { cut: [0.3, 0.7], ends: [0.12, 0.88], shrink: 0.88 })
  block('pelvis', 'pelvis', all('pelvis'), pivot('pelvis'), U, F, { cut: [0.35, 0.8], ends: [0.05, 0.96], shrink: 0.95 })
  for (const s of ['.L', '.R']) {
    const limb = (name, to, more) => block(name + s, name + s, all(name + s), pivot(name + s), sub(pivot(to + s), pivot(name + s)), F, more)
    limb('arm_upper', 'arm_lower', { ends: [0.02, 0.93] }); limb('arm_lower', 'hand', { ends: [0.05, 0.96] }); limb('leg_upper', 'leg_lower', { cut: [0.25, 0.86], ends: [0.1, 0.94], shrink: 0.92 }); limb('leg_lower', 'foot', { cut: [0.25, 0.85], ends: [0.05, 0.97] })
    const { along: way, palm } = fingers[s]
    block('hand' + s, 'hand' + s, all('hand' + s), pivot('hand' + s), way, palm, { cut: [0.35, 0.8], ends: [0.02, 0.96] })
    // 四根手指當成一塊，分兩節
    const four = all(...['index', 'middle', 'ring', 'pinky'].map((n) => `finger_${n}${s}`)), root = find('finger_middle' + s), f = finger({ ...root, points: root.points })
    for (const ends of [[0.03, 0.42], [0.45, 0.94]]) block('finger' + s, 'hand' + s, four, root.pivot, way, palm, { cut: [0.2, 0.7], ends, finger: { ...f, way } })
    const thumb = find('thumb' + s), t = finger(thumb)
    block('thumb' + s, 'hand' + s, thumb.points, thumb.pivot, t.way, palm, { finger: t })
    // 腳：從腳跟到腳尖，前面矮後面高。趾頭另外一塊，踮腳時才能彎
    const forward = (([x, , z]) => [x, 0, z])(sub(pivot('toe_index' + s), pivot('foot' + s)))
    block('foot' + s, 'foot' + s, all('foot' + s), pivot('foot' + s), forward, U, { cut: [0.3, 0.85], ends: [0.02, 0.96] })
    block('toe' + s, 'foot' + s, all(...['big', 'index', 'middle', 'ring', 'pinky'].map((n) => `toe_${n}${s}`)), pivot('toe_index' + s), forward, U, { cut: [0.3, 0.6], ends: [0.1, 0.98] })
  }

  // 包圍盒樹：每次沿著最划算的方向切成兩半，直到每盒只剩一個三角形
  function tree({ points, faces }) {
    const box = (l) => { const b = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity]; for (const t of l) for (const i of faces[t]) for (let k = 0; k < 3; k++) { b[k] = Math.min(b[k], points[i][k]); b[k + 3] = Math.max(b[k + 3], points[i][k]) } return b }
    const area = (b) => { const [x, y, z] = [b[3] - b[0], b[4] - b[1], b[5] - b[2]]; return x * y + y * z + z * x }
    const middle = faces.map((f) => [0, 1, 2].map((k) => f.reduce((s, i) => s + points[i][k], 0))), nodes = [null], order = []
    const build = (n, l) => {
      if (l.length === 1) { nodes[n] = 32768 + order.length; order.push(l[0]); return }
      let best = [Infinity]
      for (let k = 0; k < 3; k++) {
        const sorted = [...l].sort((p, q) => middle[p][k] - middle[q][k])
        for (let s = 1; s < 12; s++) {
          const cut = Math.round(l.length * s / 12)
          if (!cut || cut === l.length) continue
          const a = sorted.slice(0, cut), b = sorted.slice(cut), cost = area(box(a)) * a.length + area(box(b)) * b.length
          if (cost < best[0]) best = [cost, a, b]
        }
      }
      const child = nodes.length
      nodes[n] = child; nodes.push(null, null)
      build(child, best[1]); build(child + 1, best[2])
    }
    build(0, faces.map((_, i) => i))
    return { nodes, faces: order.map((i) => faces[i]) }
  }
  const xyz = [[], [], []], corners = [[], [], []], nodes = []
  const describe = (p) => {
    const t = tree(p)
    if (t.nodes.length > 32768) throw new Error(p.name + ' 太大')
    for (const q of p.points) for (let k = 0; k < 3; k++) xyz[k].push(Math.round((q[k] - (k === 1 ? 0.9 : 0)) * 32768))
    for (const f of t.faces) for (let k = 0; k < 3; k++) corners[k].push(f[k])
    nodes.push(...t.nodes)
    const small = (v) => v.map((x) => round(x)), f = p.finger
    return { name: p.name, bone: BONES.findIndex((b) => b.name === p.bone), points: p.points.length, faces: t.faces.length, nodes: t.nodes.length, along: small(p.along.map((v) => v / SPACE)), from: small(p.pivot),
      ...f && { finger: { k: f.k, way: small(f.way), long: round(f.long), axis: small(f.axis), side: small(f.side) } } }
  }
  const meta = { bones, body: body.map(describe), box: boxes.map(describe) }
  const json = Buffer.from(JSON.stringify(meta)), text = Buffer.concat([json, Buffer.alloc((4 - json.length % 4) % 4, ' ')])
  const columns = [new Uint32Array([text.length, xyz[0].length, corners[0].length, nodes.length]), text, new Int16Array(xyz.flat()), new Uint16Array(corners.flat()), new Uint16Array(nodes)]
  const file = `public/figure/${sex}.bin`
  writeFileSync(file, gzipSync(Buffer.concat(columns.map((a) => Buffer.from(a.buffer, a.byteOffset, a.byteLength))), { level: 9 }))
  console.log(file, Math.round(statSync(file).size / 1024), 'KB', { 零件: body.length, 方塊: boxes.length, 三角形: corners[0].length })
}
