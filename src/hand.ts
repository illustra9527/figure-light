// 手：讀 tools/hand.mjs 算好的手勢，做成 trace.wgsl 讀的模型。
// 放大成和人一樣大再放進同一個房間，光影和鏡頭就能沿用身體那一套
import { build, split, type Figure, type Net, type Piece } from './figure'
import { mix, type Vec } from './vec'

export interface Grip { id: string; name: string; around: number; shot: [string, number, number, number] }
interface Prop extends Piece { xyz: Int16Array[]; coarse: Uint32Array; tree: Uint16Array }
interface Kind { parts: Piece[]; coarse: Uint32Array; nodes: Uint16Array; from: number; points: number }
/** props：手裡拿的東西，沒有就是 null */
export interface Hand { grips: { xyz: Int16Array; joints: Record<string, Vec>; prop?: Prop }[]; rings: Int16Array; all: number; body: Kind; box: Kind }

const SCALE = 7, UNIT = 80000, SPREAD = 1000        // 後兩個和 tools/hand.mjs 存檔時一樣
export const FINGERS = ['index', 'middle', 'ring', 'pinky']
const LIMBS = [['arm', 'wrist'], ...['thumb', ...FINGERS].map((f) => ['wrist', f + 1, f + 2, f + 3, f])]

export function unpackHand(file: ArrayBuffer): Hand {
  const [text, all, count, faces] = new Uint32Array(file, 0, 4), meta = JSON.parse(new TextDecoder().decode(new Uint8Array(file, 16, text)))
  let from = 16 + text
  // 存的是和上一個點差多少，加回來
  const steps = new Int16Array(file, from, all * count * 3)
  for (let i = 1; i < steps.length; i++) steps[i] += steps[i - 1]
  const grips: Hand['grips'] = (meta.joints as Record<string, Vec>[]).map((joints, i) => ({ joints, xyz: new Int16Array(file, from + i * all * 6, all * 3) })); from += count * all * 6
  const props = meta.props as (Piece | null)[], held = props.reduce((s, p) => s + (p?.points ?? 0), 0), things = new Int16Array(file, from, held * 3); from += held * 6
  const rings = new Int16Array(file, from, all); from += all * 2
  const corner = new Uint16Array(file, from, faces * 3); from += faces * 6
  const tree = new Uint16Array(file, from)
  let f0 = 0, n0 = 0, p0 = 0
  const kind = (parts: Piece[]): Kind => {
    const nf = parts.reduce((s, p) => s + p.faces, 0), nn = parts.reduce((s, p) => s + p.nodes, 0), points = parts.reduce((s, p) => s + p.points, 0), coarse = new Uint32Array(nf * 3)
    for (let t = 0; t < nf; t++) for (let k = 0; k < 3; k++) coarse[t * 3 + k] = corner[faces * k + f0 + t]
    const one = { parts, coarse, nodes: tree.slice(n0, n0 + nn), from: p0, points }
    f0 += nf; n0 += nn; p0 += points
    return one
  }
  const body = kind(meta.body), box = kind(meta.box)
  p0 = 0
  props.forEach((p, i) => {
    if (!p) return
    const at = p0, { coarse, nodes } = kind([p])
    grips[i].prop = { ...p, coarse, tree: nodes, xyz: [0, 1, 2].map((k) => things.subarray(held * k + at, held * k + at + p.points)) }
  })
  return { grips, rings, all, body, box }
}

/** 檔案裡是右手，左手就左右翻過來 */
export function gripped(hand: Hand, i: number, side: 'right' | 'left', kind: 'body' | 'box'): Figure {
  const { xyz, joints: at, prop } = hand.grips[i], own = hand[kind], n = own.points, all = n + (prop?.points ?? 0), flip = side === 'left' ? -1 : 1
  const coarse = new Uint32Array([...own.coarse, ...prop ? prop.coarse.map((v) => v + n) : []]), nodes = new Uint16Array([...own.nodes, ...prop?.tree ?? []]), parts = [...own.parts, ...prop ? [prop] : []]
  if (flip < 0) for (let t = 0; t < coarse.length; t += 3) [coarse[t + 1], coarse[t + 2]] = [coarse[t + 2], coarse[t + 1]]
  const P = new Float32Array(all * 3), cut = new Float32Array(all), low: Vec = [Infinity, 0, Infinity], high: Vec = [-Infinity, -Infinity, -Infinity], net: Net = { parts, coarse, nodes, ...split(coarse, all) }
  // 拿的東西標成另一種材質，顏色深一點
  for (let t = own.coarse.length / 3 * 16 + 3; t < net.fine.length; t += 4) net.fine[t] = 1
  for (let j = 0; j < all; j++) {
    for (let k = 0; k < 3; k++) P[j * 3 + k] = (j < n ? xyz[hand.all * k + own.from + j] : prop!.xyz[k][j - n]) / UNIT * SCALE * (k ? 1 : flip)
    cut[j] = j < n ? hand.rings[own.from + j] / SPREAD : 99
    // 地板底下的前臂看不到，不算進範圍
    if (P[j * 3 + 1] >= 0) for (let k = 0; k < 3; k++) { low[k] = Math.min(low[k], P[j * 3 + k]); high[k] = Math.max(high[k], P[j * 3 + k]) }
  }
  const joints = Object.fromEntries(Object.entries(at).map(([name, p]) => [name, [p[0] * SCALE * flip, p[1] * SCALE, p[2] * SCALE] as Vec]))
  joints[''] = [0, high[1] / 2, 0]
  const { arm, wrist } = joints
  if (arm[1] < 0) joints.arm = mix(arm, wrist, arm[1] / (arm[1] - wrist[1]))      // 只畫地板以上的
  return { ...build(net, P, cut, new Float32Array(all).fill(99)), low, high, joints, limbs: LIMBS, scale: SCALE, flow: ['arm', 'wrist', 'middle1', 'middle2', 'middle'].map((k) => joints[k]) }
}
