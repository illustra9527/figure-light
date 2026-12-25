// 人偶：讀零件、照姿勢擺好，做成 trace.wgsl 讀的一整個模型。
// 姿勢是用選的，換姿勢時才算一次，所以顯示卡只要處理一個模型，拖鏡頭才會順
import { add, cross, dot, mix, part, spin, sub, turned, unit, type Turn, type Vec } from './vec'

/** 手勢：食指到小指各三個關節彎幾度；拇指往掌心、往小指、指節彎幾度 */
export const HANDS: Record<string, number[][]> = {
  open: [[-4, 4, 2], [0, 4, 2], [0, 6, 3], [-2, 8, 4], [0, 0, 0]],
  relax: [[14, 22, 12], [22, 28, 16], [28, 32, 18], [32, 36, 20], [12, 8, 10]],
  fist: [[78, 98, 58], [82, 100, 60], [84, 100, 60], [84, 100, 60], [48, 52, 50]],
}
/** 手指的關節在全長的哪裡 */
const KNUCKLES = [0, 0.42, 0.72], THUMB = [0, 0.5]

/** 每塊骨頭的方向、左右手的手勢、左右腳趾頭往上彎幾度 */
export interface Stance { turn: Turn[]; hands: (string | number[][])[]; toes: number[] }
export interface Pose {
  id: string; name: string; group: string; flow: string; seat?: boolean; air?: number
  /** 強透視：對準哪裡、左右角度、上下角度、多遠 */
  shot: [string, number, number, number]
  /** 男女體型不同，手腳碰到的位置各算各的（tools/poses.mjs） */
  male: Stance; female: Stance
}
interface Finger { k: number; way: Vec; long: number; axis: Vec; side: Vec }
/** 一塊零件用了幾個點、幾個三角形、幾個包圍盒 */
export interface Piece { name: string; points: number; faces: number; nodes: number }
interface Part extends Piece { bone: number; along: Vec; from: Vec; finger?: Finger }
export interface Bone { name: string; up: number; pivot: Vec; rest: Turn }
/** coarse 是原本的三角形；fine 把每個切成四個，edges 是新的點夾在哪兩點中間 */
export interface Net<P = Piece> { parts: P[]; coarse: Uint32Array; edges: Uint32Array; fine: Uint32Array; nodes: Uint16Array }
export interface Look extends Net<Part> { rest: Float32Array }
export interface Body { bones: Bone[]; body: Look; box: Look }
export interface Seat { at: Vec; half: Vec }
export interface Figure {
  mesh: ArrayBuffer
  low: Vec; high: Vec
  /** 關節在哪裡。身體的名稱同 Bone，再加上 crown 頭頂、toe.L、toe.R 腳尖；空的名稱是正中間 */
  joints: Record<string, Vec>
  /** 側面小圖怎麼把關節連成線 */
  limbs: string[][]
  /** 動態線依序經過哪裡 */
  flow: Vec[]
  /** 比實物大幾倍 */
  scale: number
  /** 每塊零件往各個方向最突出的點，鏡頭用來框住整個人 */
  points: Vec[]
  seat?: Seat
}

/** 把每個三角形切成四個，輪廓才不會有稜角 */
export function split(coarse: Uint32Array, n: number) {
  const fine = new Uint32Array(coarse.length / 3 * 16), edges: number[] = [], made = new Map<number, number>()
  const middle = (a: number, b: number) => {
    const key = Math.min(a, b) * 65536 + Math.max(a, b)
    let m = made.get(key)
    if (m === undefined) { m = n + edges.length / 2; edges.push(a, b); made.set(key, m) }
    return m
  }
  for (let t = 0; t < coarse.length; t += 3) {
    const [a, b, c] = coarse.subarray(t, t + 3), x = middle(a, b), y = middle(b, c), z = middle(c, a)
    fine.set([a, x, z, 0, x, b, y, 0, z, y, c, 0, x, y, z, 0], t / 3 * 16)
  }
  return { edges: new Uint32Array(edges), fine }
}

/** 展開 public/figure/ 的檔案（tools/figure.mjs 產生） */
export function unpack(file: ArrayBuffer): Body {
  const [text, points, faces, count] = new Uint32Array(file, 0, 4), meta = JSON.parse(new TextDecoder().decode(new Uint8Array(file, 16, text)))
  let from = 16 + text
  const xyz = new Int16Array(file, from, points * 3); from += points * 6
  const corner = new Uint16Array(file, from, faces * 3); from += faces * 6
  const tree = new Uint16Array(file, from, count)
  let p0 = 0, f0 = 0, n0 = 0
  const look = (parts: Part[]): Look => {
    const np = parts.reduce((s, p) => s + p.points, 0), nf = parts.reduce((s, p) => s + p.faces, 0), nn = parts.reduce((s, p) => s + p.nodes, 0)
    const rest = new Float32Array(np * 3), coarse = new Uint32Array(nf * 3)
    for (let i = 0; i < np; i++) for (let k = 0; k < 3; k++) rest[i * 3 + k] = xyz[points * k + p0 + i] / 32768 + (k === 1 ? 0.9 : 0)
    let pp = 0, ff = 0
    for (const part of parts) {
      for (let t = ff; t < ff + part.faces; t++) for (let k = 0; k < 3; k++) coarse[t * 3 + k] = corner[faces * k + f0 + t] + pp
      pp += part.points; ff += part.faces
    }
    const nodes = tree.slice(n0, n0 + nn)
    p0 += np; f0 += nf; n0 += nn
    return { parts, rest, coarse, ...split(coarse, np), nodes }
  }
  return { bones: meta.bones, body: look(meta.body), box: look(meta.box) }
}

const RAD = Math.PI / 180
const ease = (a: number, b: number, v: number) => { const t = Math.min(1, Math.max(0, (v - a) / (b - a))); return t * t * (3 - 2 * t) }
/** 沿著手指一節一節彎，關節附近平滑過去 */
function bend(p: Vec, from: Vec, { k, way, long, axis, side }: Finger, shape: number[][]) {
  let q = sub(p, from)
  const u = dot(q, way) / long, turns = shape[k]
  const at = (joint: number, axis: Vec, angle: number, soft = 0.07) => {
    const w = ease(joint - soft, joint + soft, u + (joint ? 0 : 0.03)), c: Vec = [way[0] * long * joint, way[1] * long * joint, way[2] * long * joint]
    if (w && angle) q = add(c, turned(spin(axis, angle * RAD * w), sub(q, c)))
  }
  if (k < 4) for (const j of [2, 1, 0]) at(KNUCKLES[j], axis, turns[j])
  else { at(THUMB[1], side, turns[2]); at(0, side, turns[1]); at(0, axis, turns[0]) }
  return add(from, q)
}

/** 照每塊骨頭的方向，從骨盆開始接出位置 */
export function placed(bones: Bone[], turn: Turn[]) {
  const place: Vec[] = []
  bones.forEach((b, i) => { place[i] = b.up < 0 ? [0, 0, 0] : add(place[b.up], turned(turn[b.up], sub(b.pivot, bones[b.up].pivot))) })
  return place
}
/** 每個頂點擺好的位置。soft：脖子順著胸口到頭慢慢轉過去，領口才不會翹起來；方塊版的脖子維持一整塊 */
export function skin(bones: Bone[], { parts, rest }: Look, { turn, hands, toes }: Stance, place: Vec[], soft: boolean) {
  const P = new Float32Array(rest.length), index = (name: string) => bones.findIndex((b) => b.name === name), chest = index('chest'), neck = index('neck'), head = index('head')
  const tall = sub(bones[head].pivot, bones[neck].pivot), up = dot(tall, tall), lean = add(place[neck], turned(turn[chest], tall), 0.5)
  let i = 0
  for (const p of parts) {
    const { pivot, name } = bones[p.bone], q = turn[p.bone], o = place[p.bone], left = name.endsWith('L') ? 0 : 1, shape = hands[left], hand = p.finger && (typeof shape === 'string' ? HANDS[shape] : shape)
    const toe = p.name.startsWith('toe') && toes[left] ? spin(unit(cross([0, 1, 0], p.along)), -toes[left] * RAD) : undefined
    for (const end = i + p.points; i < end; i++) {
      let v: Vec = [rest[i * 3], rest[i * 3 + 1], rest[i * 3 + 2]], w: Vec
      if (soft && p.bone === neck) {
        const k = dot(sub(v, pivot), tall) / up, t = Math.min(1, Math.max(0, k)), a = (1 - t) * (1 - t), b = 2 * t * (1 - t), c = t * t
        const middle: Vec = [0, 1, 2].map((j) => o[j] * a + lean[j] * b + place[head][j] * c) as Vec
        w = add(middle, turned(part(turn[chest], turn[head], ease(0, 1, k)), sub(v, add(pivot, tall, t))))
      } else {
        if (hand) v = bend(v, p.from, p.finger!, hand)
        if (toe) { const under: Vec = [p.from[0], p.from[1] * 0.3, p.from[2]]; v = add(under, turned(toe, sub(v, under))) }
        w = add(o, turned(q, sub(v, pivot)))
      }
      P.set(w, i * 3)
    }
  }
  return P
}

const LIMBS = [['crown', 'neck', 'chest', 'pelvis'], ...['.L', '.R'].flatMap((s) => [['neck', 'arm_upper', 'arm_lower', 'hand'], ['pelvis', 'leg_upper', 'leg_lower', 'foot', 'toe']].map((l) => l.map((n, i) => (i ? n + s : n))))]
export function posed(body: Body, pose: Pose, sex: 'male' | 'female', kind: 'body' | 'box'): Figure {
  const { bones } = body, { parts, rest } = body[kind], { turn } = pose[sex], place = placed(bones, turn)
  const nc = rest.length / 3, P = skin(bones, body[kind], pose[sex], place, kind === 'body'), cut = new Float32Array(nc), mid = new Float32Array(nc)
  let i = 0
  for (const p of parts) {
    const torso = !/\./.test(bones[p.bone].name)
    for (const end = i + p.points; i < end; i++) {
      cut[i] = dot(sub([rest[i * 3], rest[i * 3 + 1], rest[i * 3 + 2]], p.from), p.along)
      mid[i] = torso ? rest[i * 3] * 20 : 99
    }
  }

  // 站到地上，左右前後置中。骨盆不算：方塊版的骨盆比較低，坐在地上時會害手腳懸空
  const low: Vec = [Infinity, Infinity, Infinity], high: Vec = [-Infinity, -Infinity, -Infinity]
  i = 0
  for (const p of parts) for (const end = i + p.points * 3; i < end; i++) { const k = i % 3; if (P[i] < low[k] && (k !== 1 || p.name !== 'pelvis')) low[k] = P[i]; if (P[i] > high[k]) high[k] = P[i] }
  const move: Vec = [-(low[0] + high[0]) / 2, (pose.air ?? 0) - low[1], -(low[2] + high[2]) / 2]
  for (let i = 0; i < nc * 3; i++) P[i] += move[i % 3]
  const joints: Record<string, Vec> = {}
  bones.forEach((b, i) => { joints[b.name] = add(place[i], move) })
  joints[''] = mix(joints.pelvis, joints.chest, 0.5)
  let from = 0
  for (const p of parts) {
    if (p.name === 'head') joints.crown = furthest(P, from, p.points, sub(joints.head, joints.neck))
    if (/^foot/.test(p.name)) joints[p.name.replace('foot', 'toe')] = furthest(P, from, p.points, turned(turn[p.bone], [0, 0, 1]))
    from += p.points
  }
  return { ...build(body[kind], P, cut, mid), low: add(low, move), high: add(high, move), joints, limbs: LIMBS, scale: 1,
    // 頭頂、脖子、骨盆到腳，用一條順的線帶過，不理會膝蓋的彎折
    flow: [joints.crown, joints.neck, mix(joints['leg_upper.L'], joints['leg_upper.R'], 0.5), joints[pose.flow]],
    seat: pose.seat ? sit(parts, P, joints.pelvis) : undefined }
}

/** 做成 trace.wgsl 讀的模型。P 是每個點的位置，cut 是第幾條橫切線，mid 是離中線多遠 */
export function build({ parts, coarse, edges, fine, nodes }: Net, corners: Float32Array, cuts: Float32Array, mids: Float32Array): Pick<Figure, 'mesh' | 'points'> {
  const nc = corners.length / 3, n = nc + edges.length / 2, P = new Float32Array(n * 3), N = new Float32Array(n * 3), cut = new Float32Array(n), mid = new Float32Array(n), points: Vec[] = []
  P.set(corners); cut.set(cuts); mid.set(mids)

  // 法線：每個頂點把周圍三角形的方向加起來
  for (let t = 0; t < coarse.length; t += 3) {
    const [a, b, c] = [coarse[t] * 3, coarse[t + 1] * 3, coarse[t + 2] * 3]
    const ux = P[b] - P[a], uy = P[b + 1] - P[a + 1], uz = P[b + 2] - P[a + 2], vx = P[c] - P[a], vy = P[c + 1] - P[a + 1], vz = P[c + 2] - P[a + 2]
    const x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx
    for (const j of [a, b, c]) { N[j] += x; N[j + 1] += y; N[j + 2] += z }
  }
  const tidy = (j: number) => { const l = Math.hypot(N[j], N[j + 1], N[j + 2]) || 1; N[j] /= l; N[j + 1] /= l; N[j + 2] /= l }
  for (let i = 0; i < nc; i++) tidy(i * 3)
  // 每條邊的中點順著兩端的法線推到曲面上
  for (let e = 0; e < edges.length / 2; e++) {
    const a = edges[e * 2], b = edges[e * 2 + 1], j = (nc + e) * 3
    let da = 0, db = 0
    for (let k = 0; k < 3; k++) { const half = (P[b * 3 + k] - P[a * 3 + k]) / 2; da += half * N[a * 3 + k]; db -= half * N[b * 3 + k] }
    for (let k = 0; k < 3; k++) { P[j + k] = (P[a * 3 + k] + P[b * 3 + k]) / 2 - (da * N[a * 3 + k] + db * N[b * 3 + k]) / 4; N[j + k] = N[a * 3 + k] + N[b * 3 + k] }
    tidy(j)
    cut[nc + e] = (cut[a] + cut[b]) / 2
    mid[nc + e] = (mid[a] + mid[b]) / 2
  }

  // 每塊零件往各個方向最突出的點
  let from = 0
  const ways: Vec[] = [[1, 0, 0], [0, 1, 0], [0, 0, 1], [1, 1, 1], [1, 1, -1], [1, -1, 1], [-1, 1, 1]].map((v) => unit(v as Vec))
  for (const p of parts) {
    const ends = new Set<number>()
    for (const w of ways) {
      let a = from, b = from, least = Infinity, most = -Infinity
      for (let i = from; i < from + p.points; i++) { const d = P[i * 3] * w[0] + P[i * 3 + 1] * w[1] + P[i * 3 + 2] * w[2]; if (d < least) { least = d; a = i } if (d > most) { most = d; b = i } }
      ends.add(a).add(b)
    }
    for (const i of ends) if (P[i * 3 + 1] >= 0) points.push([P[i * 3], P[i * 3 + 1], P[i * 3 + 2]])
    from += p.points
  }

  // 一格 16 位元組：標頭 1 格、每個頂點 2 格、每個三角形 1 格、每個包圍盒 2 格
  const over = parts.length * 2, faceAt = 1 + n * 2, treeAt = faceAt + fine.length / 4
  const out = new ArrayBuffer((treeAt + (over + nodes.length) * 2) * 16), f = new Float32Array(out), u = new Uint32Array(out), h = new Int16Array(out)
  u.set([faceAt, treeAt])
  for (let i = 0; i < n; i++) {
    const o = 4 + i * 8, j = i * 3, l = Math.abs(N[j]) + Math.abs(N[j + 1]) + Math.abs(N[j + 2]), x = N[j] / l, y = N[j + 1] / l
    f[o] = P[j]; f[o + 1] = P[j + 1]; f[o + 2] = P[j + 2]
    const back = N[j + 2] < 0
    h[(o + 3) * 2] = Math.round((back ? (1 - Math.abs(y)) * (x < 0 ? -1 : 1) : x) * 32767)
    h[(o + 3) * 2 + 1] = Math.round((back ? (1 - Math.abs(x)) * (y < 0 ? -1 : 1) : y) * 32767)
    f[o + 4] = cut[i]; f[o + 5] = mid[i]
  }
  u.set(fine, faceAt * 4)

  // 每塊零件裡面怎麼分組是固定的，只要由下往上重算每個盒子；零件和零件之間再分組一次
  const cell = (i: number) => (treeAt + i * 2) * 4
  const cover = (to: number, a: number, b: number) => { for (let k = 0; k < 3; k++) { if (f[a + k] < f[to + k]) f[to + k] = f[a + k]; if (f[b + k] > f[to + 4 + k]) f[to + 4 + k] = f[b + k] } }
  const clear = (o: number) => { for (let k = 0; k < 3; k++) { f[o + k] = Infinity; f[o + 4 + k] = -Infinity } }
  const roots: number[] = []
  let root = over, face = 0, base = 0
  for (const p of parts) {
    for (let i = p.nodes - 1; i >= 0; i--) {
      const o = cell(root + i), v = nodes[base + i], leaf = v >= 32768
      clear(o)
      if (leaf) {
        const t = (face + v - 32768) * 4
        for (let j = t * 4; j < (t + 4) * 4; j++) if (j % 4 < 3) { const q = 4 + fine[j] * 8; cover(o, q, q) }
        u[o + 3] = t; u[o + 7] = 4
      } else { for (const c of [root + v, root + v + 1]) cover(o, cell(c), cell(c) + 4); u[o + 3] = root + v; u[o + 7] = 0 }
    }
    roots.push(root)
    root += p.nodes; face += p.faces; base += p.nodes
  }
  let used = 1
  const pair = (at: number, list: number[]) => {
    const o = cell(at)
    if (list.length === 1) { const c = cell(list[0]); u.copyWithin(o, c, c + 8); return }
    clear(o)
    for (const r of list) cover(o, cell(r), cell(r) + 4)
    const wide = [0, 1, 2].map((k) => f[o + 4 + k] - f[o + k]), k = wide.indexOf(Math.max(...wide)), middle = (r: number) => f[cell(r) + k] + f[cell(r) + 4 + k]
    list.sort((a, b) => middle(a) - middle(b))
    const next = used, half = list.length >> 1
    used += 2
    u[o + 3] = next; u[o + 7] = 0
    pair(next, list.slice(0, half)); pair(next + 1, list.slice(half))
  }
  pair(0, roots)
  return { mesh: out, points }
}

function furthest(P: Float32Array, from: number, count: number, way: Vec): Vec {
  let best = -Infinity, at = from
  for (let i = from; i < from + count; i++) { const d = P[i * 3] * way[0] + P[i * 3 + 1] * way[1] + P[i * 3 + 2] * way[2]; if (d > best) { best = d; at = i } }
  return [P[at * 3], P[at * 3 + 1], P[at * 3 + 2]]
}
/** 屁股和大腿後側最低的地方就是方箱的高度 */
function sit(parts: Part[], P: Float32Array, [x, , z]: Vec): Seat {
  let from = 0, top = Infinity
  for (const p of parts) {
    if (p.name === 'pelvis' || /^leg_upper/.test(p.name)) for (let i = from; i < from + p.points; i++) if (Math.hypot(P[i * 3] - x, P[i * 3 + 2] - z) < 0.2) top = Math.min(top, P[i * 3 + 1])
    from += p.points
  }
  return { at: [x, top / 2, z - 0.06], half: [0.24, top / 2, 0.22] }
}

