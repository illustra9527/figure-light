// 產生 public/figure/hand.bin：一隻手的 12 個手勢（人偶版、方塊版），每個手勢的位置都先算好
// 用法：node tools/hand.mjs <手.json，由 tools/hand.py 產生>
// 手勢寫在 tools/hand.json：
//   fingers  食指到小指，各四個角度 [掌指、近端、遠端, 張開]。0 是伸直，彎向掌心為正；張開往拇指那側為正
//   thumb    拇指比原本多轉幾度 [往小指, 往掌心前方, 自轉, 掌指, 指節]
//   wrist    手腕 [往掌心彎, 往拇指偏]
//   goals    要碰到哪裡，寫了就會自動微調角度，並讓手指不互相穿過：
//            ["碰", "thumb3.front", "index3.front"]  兩點貼在一起。寫法是 骨頭.哪一面，front 是指腹、pad 是靠近指尖的指腹、back 是指背、in 是拇指側、out 是小指側、tip 是指尖
//            ["靠", "index", "middle"]               兩根手指併攏，貼著
//            ["貼", "index3.front"]                  貼在手裡拿的東西上
//            ["桌", "index3.front"]                  碰到桌面，要寫 rise
//   loose    微調時 [四指, 拇指] 可以離原本幾度，預設 [14, 16]
//   prop     手裡拿的東西 { at 軸線經過手的哪一點, way 方向, r 半徑, from、to 從那一點往兩邊多長, tip 筆尖多長 }，公釐
//   place    lean 前臂往哪裡斜、rise 手腕離地幾公分（不寫就是手碰到地）、stand 讓拿的東西站直
import { readFileSync, statSync, writeFileSync } from 'node:fs'
import { gzipSync } from 'node:zlib'
import { add, between, cross, dot, len, qmul, spin, sub, turned, unit } from './math.mjs'
import { tree } from './tree.mjs'

const RAD = Math.PI / 180, LONG = 0.165, ROUND = 0.7                       // LONG：前臂留多長（公尺）
const FINGERS = ['index', 'middle', 'ring', 'pinky']
const model = JSON.parse(readFileSync(process.argv[2], 'utf8')), WRIST = model.chains.palm[0]
/** 手腕是原點，y 往指尖、z 是掌心朝的方向、x 往拇指（右手），公尺。前臂原本太短，把尾端拉長 */
const here = ([x, y, z]) => { const p = sub([x, y, z], WRIST).map((v) => v / 1000), over = Math.max(0, -0.05 - p[1]), k = 1 + over * 2.2; return [p[0] * k, p[1] - over * (LONG - 0.05) / 0.0405 + over, p[2] * k] }

// ---------- 骨頭 ----------

const NAMES = ['arm', 'palm', 'meta2', 'meta3', 'meta4', 'meta5', ...['thumb', ...FINGERS].flatMap((f) => [1, 2, 3].map((k) => f + k))]
const bones = NAMES.map((name) => {
  const chain = model.chains[name], k = chain ? 1 : Number(name.at(-1)), base = chain ? name : name.slice(0, -1), [a, b] = (chain ?? model.chains[base]).slice(k - 1, k + 1)
  const up = name === 'arm' ? undefined : name === 'palm' ? 'arm' : chain || name === 'thumb1' ? 'palm' : k === 1 ? 'meta' + (FINGERS.indexOf(base) + 2) : base + (k - 1), ends = [a, b].map((p) => sub(p, WRIST).map((v) => v / 1000))
  return { name, base, up, from: ends[0], to: ends[1], way: unit(sub(ends[1], ends[0])) }
})
const bone = (name) => bones.find((b) => b.name === name), clampTo = (v, [a, b]) => Math.min(b, Math.max(a, v))

// ---------- 皮膚 ----------

const hold = model.weights.map((w) => { const all = Object.values(w).reduce((a, b) => a + b); return NAMES.flatMap((n, i) => (w[n] ? [[i, w[n] / all]] : [])) })
const spots = model.points.map(here), faces = [], cuts = new Map(), LID = -0.145
/** 前臂的尾端原本是圓的，切平再蓋上：a 在裡面，b 在外面 */
const slice = (a, b) => {
  const key = a + ',' + b, t = (LID - spots[a][1]) / (spots[b][1] - spots[a][1])
  if (!cuts.has(key)) { cuts.set(key, spots.length); spots.push(add(spots[a], sub(spots[b], spots[a]), t)); hold.push(hold[a]) }
  return cuts.get(key)
}
for (const f of model.faces) {
  const inside = (i) => spots[i][1] >= LID, kept = f.flatMap((a, i) => { const b = f[(i + 1) % f.length]; return [...inside(a) ? [a] : [], ...inside(a) !== inside(b) ? [inside(a) ? slice(a, b) : slice(b, a)] : []] })
  for (let i = 2; i < kept.length; i++) faces.push([kept[0], kept[i - 1], kept[i]])
}
{
  const rim = [...cuts.values()], mid = [0, 2].map((k) => rim.reduce((s, i) => s + spots[i][k], 0) / rim.length), turn = (i) => Math.atan2(spots[i][2] - mid[1], spots[i][0] - mid[0])
  const lid = rim.sort((a, b) => turn(a) - turn(b)).map((i) => { hold.push(hold[i]); return spots.push([...spots[i]]) - 1 }), c = spots.push([mid[0], LID, mid[1]]) - 1
  hold.push(hold[lid[0]])
  lid.forEach((a, i) => faces.push([c, a, lid[(i + 1) % lid.length]]))
}
// 用到的點照最主要的骨頭排在一起
const main = hold.map((w) => w.reduce((a, b) => (b[1] > a[1] ? b : a))[0]), order = [...new Set(faces.flat())].sort((a, b) => main[a] - main[b] || a - b), place = new Map(order.map((v, i) => [v, i]))
const skin = { points: order.map((v) => spots[v]), hold: order.map((v) => hold[v]), main: order.map((v) => main[v]), faces: faces.map((f) => f.map((v) => place.get(v))) }

// 手指往哪裡彎。拇指量指甲那一節的截面，最寬的方向就是轉軸
{
  const t = bone('thumb3'), near = skin.points.filter((p, i) => NAMES[skin.main[i]] === 'thumb3').map((p) => sub(p, t.from)).filter((d) => dot(d, t.way) < 0.016).map((d) => add(d, t.way, -dot(d, t.way)))
  const u = unit(cross(t.way, [0, 0, 1])), v = cross(t.way, u), wide = (a) => { const w = add(u.map((x) => x * Math.cos(a)), v, Math.sin(a)), all = near.map((d) => dot(d, w)); return [Math.max(...all) - Math.min(...all), w] }
  let [, axis] = Array.from({ length: 90 }, (_, i) => wide(i * 2 * RAD)).reduce((a, b) => (b[0] > a[0] ? b : a))
  if (dot(cross(axis, t.way), [-1, 1, 0]) < 0) axis = axis.map((x) => -x)
  for (const b of bones) {
    if (b.base === 'thumb') b.flex = unit(add(axis, b.way, -dot(axis, b.way)))
    else if (FINGERS.includes(b.base)) b.flex = unit(cross(bone(b.base + 1).way, [0, 0, 1]))
    if (b.flex) b.front = unit(cross(b.flex, b.way))
  }
}
/** 模型原本手指就微彎、微開，量出來，手勢的角度才能從伸直並攏算起 */
const REST = Object.fromEntries(FINGERS.map((f) => {
  const [a, b, c] = [1, 2, 3].map((k) => bone(f + k).way), n = bone(f + 1).flex, angle = (u, v) => Math.atan2(dot(cross(u, v), n), dot(u, v)) / RAD
  return [f, [Math.asin(a[2]) / RAD, angle(a, b), angle(b, c), Math.atan2(a[0], a[1]) / RAD]]
}))

// ---------- 彎 ----------

/** 一組設定變成每塊骨頭的 [旋轉, 位移] */
function bend({ fingers, thumb, wrist, cup = 0 }) {
  const T = [], put = (name, q) => { const b = bone(name), up = b.up ? T[NAMES.indexOf(b.up)] : [[0, 0, 0, 1], [0, 0, 0]], r = qmul(up[0], q), o = add(turned(up[0], b.from), up[1]); T[NAMES.indexOf(name)] = [r, sub(o, turned(r, b.from))] }
  put('arm', [0, 0, 0, 1])
  put('palm', qmul(spin([0, 0, 1], wrist[1] * RAD * -1), spin([1, 0, 0], wrist[0] * RAD)))
  // 握起來時小指那側的手掌會往內收
  put('meta2', [0, 0, 0, 1]); put('meta3', [0, 0, 0, 1])
  put('meta4', spin([1, 0, 0], cup * 0.5 * RAD)); put('meta5', qmul(spin([0, 1, 0], cup * 0.5 * RAD), spin([1, 0, 0], cup * RAD)))
  const t1 = bone('thumb1')
  put('thumb1', qmul(spin([0, 0, 1], thumb[0] * RAD), qmul(spin(unit(cross(t1.way, [0, 0, 1])), thumb[1] * RAD), spin(t1.way, thumb[2] * RAD))))
  put('thumb2', spin(bone('thumb2').flex, thumb[3] * RAD)); put('thumb3', spin(bone('thumb3').flex, thumb[4] * RAD))
  FINGERS.forEach((f, i) => {
    const [a, b, c, side] = fingers[i], r = REST[f]
    put(f + 1, qmul(spin([0, 0, 1], (r[3] - side) * RAD), spin(bone(f + 1).flex, (a - r[0]) * RAD)))
    put(f + 2, spin(bone(f + 2).flex, (b - r[1]) * RAD)); put(f + 3, spin(bone(f + 3).flex, (c - r[2]) * RAD))
  })
  return T
}
const move = ([q, t], p) => add(turned(q, p), t)
/** 皮膚跟著骨頭走。直接平均位置會讓關節變扁，混一部分平均旋轉（dual quaternion），彎起來的關節才有肉 */
const drape = (T, points, hold) => {
  const dual = T.map(([q, t]) => [q, qmul([...t, 0], q).map((v) => v / 2)])
  return points.map((p, i) => {
    const list = hold[i], first = T[list[0][0]][0]
    let flat = [0, 0, 0], q = [0, 0, 0, 0], d = [0, 0, 0, 0]
    for (const [b, w] of list) {
      const s = T[b][0].reduce((a, v, k) => a + v * first[k], 0) < 0 ? -w : w
      flat = add(flat, move(T[b], p), w); q = add(q, dual[b][0], s); d = add(d, dual[b][1], s)
    }
    const l = Math.hypot(...q), shift = qmul(d.map((v) => v / l), [-q[0] / l, -q[1] / l, -q[2] / l, q[3] / l]).slice(0, 3).map((v) => v * 2)
    return add(flat, sub(add(turned(q.map((v) => v / l), p), shift), flat), ROUND)
  })
}


const normals = (points, faces) => { const N = points.map(() => [0, 0, 0]); for (const [a, b, c] of faces) { const n = cross(sub(points[b], points[a]), sub(points[c], points[a])); for (const i of [a, b, c]) N[i] = add(N[i], n) } return N.map(unit) }
const skinNormals = normals(skin.points, skin.faces)
/** 手指彎起來，指腹的肉會被擠出來：每一點最多鼓起幾公釐，跟著哪根手指的彎曲程度 */
const flesh = skin.points.map((p, i) => {
  const b = bones[skin.main[i]], f = FINGERS.indexOf(b.base)
  if (f < 0) return
  const t = Math.min(1, Math.max(0, dot(sub(p, b.from), b.way) / len(sub(b.to, b.from)))), k = Number(b.name.at(-1)), front = dot(skinNormals[i], b.front)
  return [f, (k === 1 ? 4.2 * t ** 0.7 : k === 2 ? 3.4 * (1 - t * 0.35) : 1.2 * (1 - t)) * Math.max(0, front * 0.8 + 0.2) / 1000]
})
/** 擺好的皮膚，再加上鼓起來的肉 */
const dressed = (g, T) => drape(T, skin.points, skin.hold).map((p, i) => {
  if (!flesh[i]) return p
  const [f, most] = flesh[i], k = clampTo((g.fingers[f][1] - 35) / 70, [0, 1])
  return add(p, turned(T[skin.main[i]][0], skinNormals[i]), most * k)
})

// ---------- 方塊版：每一節一塊，量好寬窄之後跟著骨頭整塊轉 ----------

/** 從 b 骨頭量出上下寬窄不同的方塊。cut 是在全長的哪兩處量寬度，ends 是方塊從哪裡到哪裡 */
function block(b, { points = skin.points.filter((_, i) => skin.main[i] === NAMES.indexOf(b.name)), from = b.from, way = b.way, front = b.front ?? [0, 0, 1], cut = [0.25, 0.75], ends = [0.04, 0.96], shrink = 0.9, long = len(sub(b.to, b.from)) }) {
  const z = way, x = unit(cross(front, z)), y = cross(z, x), all = points.map((p) => { const d = sub(p, from); return [dot(d, x), dot(d, y), dot(d, z) / long] }), corners = []
  const ring = (k) => { const near = all.filter((p) => Math.abs(p[2] - k) < 0.2), list = near.length > 5 ? near : all; return [0, 1].flatMap((i) => [Math.min(...list.map((p) => p[i])), Math.max(...list.map((p) => p[i]))]) }
  const [u, v] = cut.map(ring)
  for (const end of ends) {
    const [x0, x1, y0, y1] = u.map((a, i) => a + (v[i] - a) * (end - cut[0]) / (cut[1] - cut[0])), side = (a, c, s) => (a + c) / 2 + (c - a) / 2 * shrink * s
    for (const [sx, sy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) corners.push(add(add(add(from, x, side(x0, x1, sx)), y, side(y0, y1, sy)), z, end * long))
  }
  const points8 = [], faces = []
  for (const q of [[0, 3, 2, 1], [4, 5, 6, 7], [0, 1, 5, 4], [1, 2, 6, 5], [2, 3, 7, 6], [3, 0, 4, 7]]) { const n = points8.length; points8.push(...q.map((i) => corners[i])); faces.push([n, n + 1, n + 2], [n, n + 2, n + 3]) }
  return { name: b.name, bone: NAMES.indexOf(b.name), points: points8, faces }
}
const inPalm = skin.points.filter((p, i) => /^(palm|meta)/.test(NAMES[skin.main[i]]))
const boxes = bones.filter((b) => !b.name.startsWith('meta')).map((b) => block(b, b.name === 'palm' ? { points: inPalm, way: [0, 1, 0], long: 0.092, cut: [0.3, 0.85], ends: [0.06, 0.97] }
  : b.name === 'arm' ? { from: [0, LID, 0], way: [0, 1, 0], long: -LID, cut: [0.2, 0.85], ends: [0, 0.98] } : /[a-z]3$/.test(b.name) ? { ends: [0.04, 0.94] } : {}))

// ---------- 橫切線：每一點在骨頭鏈上的第幾公分 ----------

const SPACE = 0.011
const along = {}
for (const b of bones) along[b.name] = b.name === 'arm' || b.name === 'palm' || b.name.startsWith('meta') || b.name.endsWith('1') ? b.from[1] : along[b.up] + len(sub(b.from, bone(b.up).from))
const ringAt = (name, p) => { const b = bone(name); return name === 'arm' || name === 'palm' || name.startsWith('meta') ? p[1] : along[name] + dot(sub(p, b.from), b.way) }
const rings = [...skin.points.map((p, i) => skin.hold[i].reduce((s, [b, w]) => s + w * ringAt(NAMES[b], p), 0)), ...boxes.flatMap((b) => b.points.map((p) => ringAt(b.name, p)))].map((v) => v / SPACE)

// ---------- 微調：碰到該碰的地方，又不互相穿過 ----------

/** 每一節當成兩端粗細不同的圓棍，量出半徑 */
const rods = bones.filter((b) => b.name !== 'arm' && b.name !== 'palm').map((b) => {
  const mine = skin.points.filter((_, i) => NAMES[skin.main[i]] === b.name).map((p) => { const d = sub(p, b.from), t = dot(d, b.way) / len(sub(b.to, b.from)); return [t, len(add(d, b.way, -dot(d, b.way)))] })
  const r = (lo, hi) => { const l = mine.filter(([t]) => t >= lo && t < hi).map((v) => v[1]).sort((x, y) => x - y); return l.length ? l[l.length >> 1] : undefined }, a = r(-0.1, 0.4) ?? 0.009, c = r(0.5, 0.95) ?? a, end = b.name.endsWith('3')
  // 指尖那端往回縮一個半徑，圓棍才不會超出指尖
  return { name: b.name, base: b.base, bone: NAMES.indexOf(b.name), ends: [b.from, end ? add(b.to, b.way, -c * 0.8) : b.to], r: b.base.startsWith('meta') ? [0.011, 0.011] : [a, c] }
})
/** 兩條線段最近的地方在各自的幾成、相距多遠 */
function closest([p, q], [u, v]) {
  const d1 = sub(q, p), d2 = sub(v, u), r = sub(p, u), a = dot(d1, d1), e = dot(d2, d2), f = dot(d2, r), c = dot(d1, r), b = dot(d1, d2), m = a * e - b * b, clamp = (x) => Math.min(1, Math.max(0, x))
  let s = m > 1e-12 ? clamp((b * f - c * e) / m) : 0, t = (b * s + f) / e
  if (t < 0 || t > 1) { t = clamp(t); s = clamp((b * t - c) / a) }
  return [s, t, len(sub(add(p, d1, s), add(u, d2, t)))]
}
/** 「thumb3.front」這種寫法是皮膚上的哪一點 */
const spot = (text) => {
  const [name, side] = text.split('.'), b = bone(name), long = len(sub(b.to, b.from)), out = { front: b.front, pad: b.front, back: b.front?.map((v) => -v), in: b.flex, out: b.flex?.map((v) => -v), tip: b.way }[side]
  if (!out) throw new Error('看不懂 ' + text)
  const at = add(b.from, b.way, long * (side === 'tip' ? 1 : side === 'pad' ? 0.78 : name.endsWith('3') ? 0.55 : 0.5))
  return skin.points.map((p, i) => [i, skin.main[i] === NAMES.indexOf(name) ? dot(sub(p, at), out) - 1.5 * len(add(sub(p, at), out, -dot(sub(p, at), out))) : -1]).reduce((x, y) => (y[1] > x[1] ? y : x))[0]
}
const LIMITS = { fingers: [[-25, 98], [-3, 118], [-8, 85], [-25, 25]], thumb: [[-35, 60], [-30, 75], [-60, 60], [-30, 65], [-25, 85]] }
/** 照 goals 調整角度。prop 是手裡的東西，位置也一起調 */
const tilt = ([x, y, z] = [0, 0, 0]) => qmul(spin([0, 1, 0], y * RAD), qmul(spin([1, 0, 0], x * RAD), spin([0, 0, 1], z * RAD)))
function solve(g) {
  const p = structuredClone(g), { loose = [14, 16] } = g, goals = (g.goals ?? []).map(([what, ...on]) => ({ what, on, at: what === '靠' ? undefined : on.map(spot) }))
  if (!goals.length) return p
  // [讀寫的位置, 範圍, 容許離原本多遠]
  const free = [...p.fingers.flatMap((f, i) => f.map((_, k) => [f, k, LIMITS.fingers[k], (k === 3 ? 0.4 : 1) * loose[0]])), ...p.thumb.map((_, k) => [p.thumb, k, LIMITS.thumb[k], loose[1]])]
  if (p.prop) free.push(...[0, 1, 2].flatMap((k) => [[p.prop.at, k, [-200, 200], 10], [p.prop.way, k, [-2, 2], 0.2]]))
  const { lean, rise } = p.place, q0 = tilt(lean), tall = goals.some((o) => o.what === '桌') && ((v) => turned(q0, v)[1] + rise / 100)
  const first = free.map(([o, k]) => o[k]), rodOf = (T, r) => r.ends.map((v) => move(T[r.bone], v))
  const cost = () => {
    const T = bend(p), at = rods.map((r) => rodOf(T, r)), prop = p.prop && { at: p.prop.at.map((v) => v / 1000), way: unit(p.prop.way), r: p.prop.r / 1000 }
    let sum = 0
    free.forEach(([o, k, , ease], i) => { sum += ((o[k] - first[i]) / ease) ** 2 * 0.6 })
    for (const { what, on, at: ends } of goals) {
      if (what === '靠') {
        // 每個關節到旁邊那根手指最近的地方
        const [i, j] = on.map((f) => [1, 2, 3].map((k) => rods.findIndex((r) => r.name === f + k)))
        for (const k of i.slice(1)) for (const e of [0, 1]) { const gap = Math.min(...j.map((m) => { const [, t, d] = closest([at[k][e], add(at[k][e], [0, 0, 1e-5])], at[m]); return d - rods[m].r[0] - (rods[m].r[1] - rods[m].r[0]) * t })) - rods[k].r[e]; sum += Math.max(0, gap * 1000) ** 2 }
        continue
      }
      if (what === '桌') { const [q] = drape(T, [skin.points[ends[0]]], [skin.hold[ends[0]]]); sum += (tall(q) * 1000) ** 2 * 2; continue }
      const q = drape(T, ends.map((i) => skin.points[i]), ends.map((i) => skin.hold[i])), n = ends.map((i) => turned(T[skin.main[i]][0], skinNormals[i]))
      if (what === '碰') { sum += (len(sub(q[0], q[1])) * 1000) ** 2 * 2 + 12 * (1 + dot(n[0], n[1])) ** 2; continue }
      const d = sub(q[0], prop.at), out = add(d, prop.way, -dot(d, prop.way)); sum += ((len(out) - prop.r) * 1000) ** 2 * 2 + 12 * (1 + dot(n[0], unit(out))) ** 2
    }
    for (let i = 0; i < rods.length; i++) {
      if (tall) for (const e of [0, 1]) { const deep = rods[i].r[e] - tall(at[i][e]) - 0.0015; if (deep > 0) sum += (deep * 1000) ** 2 * 3 }
      for (let j = i + 1; j < rods.length; j++) {
        const a = rods[i], b = rods[j]
        if (a.base === b.base || (a.base.startsWith('meta') && (b.base.startsWith('meta') || b.name.endsWith('1')))) continue
        const [s, t, d] = closest(at[i], at[j]), deep = a.r[0] + (a.r[1] - a.r[0]) * s + b.r[0] + (b.r[1] - b.r[0]) * t - d - 0.0008
        if (deep > 0) sum += (deep * 1000) ** 2 * 3
      }
      if (prop) { const [s, , d] = closest(at[i], [add(prop.at, prop.way, -0.2), add(prop.at, prop.way, 0.2)]), deep = prop.r + rods[i].r[0] + (rods[i].r[1] - rods[i].r[0]) * s - d - 0.0008; if (deep > 0) sum += (deep * 1000) ** 2 * 3 }
    }
    return sum
  }
  let best = cost()
  for (let step = 1; step > 0.01; ) {
    let better = false
    for (const [o, k, range, ease] of free) for (const way of [1, -1]) { const old = o[k]; o[k] = clampTo(old + way * step * ease, range); const now = cost(); if (now < best - 1e-6) { best = now; better = true; break } o[k] = old }
    if (!better) step /= 2
  }
  // 該碰到的地方還差多遠，超過 5 公釐看得出沒碰到
  const T = bend(p), rod = p.prop && { at: p.prop.at.map((v) => v / 1000), way: unit(p.prop.way) }
  for (const { what, on, at } of goals) if (what !== '靠') {
    const [a, b] = drape(T, at.map((i) => skin.points[i]), at.map((i) => skin.hold[i])), d = rod && sub(a, rod.at)
    const gap = Math.abs(what === '碰' ? len(sub(a, b)) : what === '桌' ? tall(a) : len(add(d, rod.way, -dot(d, rod.way))) - p.prop.r / 1000) * 1000
    if (gap > 5) { process.exitCode = 1; console.log('不通過', g.name, what, on.join(' 和 '), '還差', gap.toFixed(1), '公釐') }
  }
  if (process.env.LOG) console.log(g.id, best.toFixed(1), JSON.stringify({ fingers: p.fingers.map((f) => f.map(Math.round)), thumb: p.thumb.map(Math.round), prop: p.prop && { at: p.prop.at.map(Math.round), way: unit(p.prop.way).map((v) => +v.toFixed(2)) } }))
  return p
}

/** 圓柱或筆：a 是下端，b 是上端。tip 是下端削尖的那一段 */
function lathe(a, b, { r, tip = 0 }) {
  const way = unit(sub(b, a)), long = len(sub(b, a)), x = unit(cross(way, Math.abs(way[0]) > 0.9 ? [0, 1, 0] : [1, 0, 0])), y = cross(way, x), N = 28, R = r / 1000, points = [], faces = []
  const ring = (t, r) => { const n = points.length; for (let i = 0; i < N; i++) { const c = i / N * 2 * Math.PI; points.push(add(add(add(a, way, t), x, Math.cos(c) * r), y, Math.sin(c) * r)) } return n }
  // 轉角的地方各用自己的點，邊緣才會利
  const wall = (t0, r0, t1, r1) => { const p = ring(t0, r0), q = ring(t1, r1); for (let i = 0; i < N; i++) { const j = (i + 1) % N; faces.push([p + i, p + j, q + j], [p + i, q + j, q + i]) } }
  const lid = (t, r, up) => { const n = ring(t, r), c = points.push(add(a, way, t)) - 1; for (let i = 0; i < N; i++) { const j = (i + 1) % N; faces.push(up ? [c, n + i, n + j] : [c, n + j, n + i]) } }
  if (tip) wall(0, 0.0006, tip / 1000, R)
  wall(tip / 1000, R, long, R); lid(long, R, true); lid(0, tip ? 0.0006 : R, false)
  return { points, faces }
}

// ---------- 每個手勢 ----------

const list = JSON.parse(readFileSync('tools/hand.json', 'utf8')), frames = [], hands = []
for (const raw of list) {
  const g = solve(raw), T = bend(g), points = [...dressed(g, T), ...boxes.flatMap((b) => b.points.map((p) => move(T[b.bone], p)))]
  const { lean, rise, stand } = g.place, axis = g.prop && unit(g.prop.way), q = stand === undefined ? tilt(lean) : qmul(spin([0, 1, 0], stand * RAD), between(axis, [0, 1, 0]))
  const seen = points.map((p) => turned(q, p)), hand = seen.filter((_, i) => i < skin.points.length && NAMES[skin.main[i]] !== 'arm'), rod = g.prop && ((mm) => turned(q, add(g.prop.at.map((v) => v / 1000), axis, mm / 1000)))
  const up = rise === undefined ? -Math.min(...hand.map((p) => p[1]), ...rod ? [rod(g.prop.from)[1]] : []) : rise / 100
  const above = seen.filter((p, i) => i < skin.points.length && p[1] + up > 0), mid = (k) => (Math.min(...above.map((p) => p[k])) + Math.max(...above.map((p) => p[k]))) / 2, shift = [-mid(0), up, -mid(2)]
  const things = rod && lathe(add(rod(stand === undefined ? g.prop.from : -(rod(0)[1] + up) * 1000), shift), add(rod(g.prop.to), shift), g.prop)
  if (process.env.LOG) console.log(g.id, '離桌面幾公釐', JSON.stringify(Object.fromEntries(['palm', 'meta5', 'thumb3', ...FINGERS.map((f) => f + 3)].map((n) => [n, Math.round((Math.min(...seen.filter((_, i) => i < skin.points.length && NAMES[skin.main[i]] === n).map((p) => p[1])) + up) * 1000)]))), '手腕', Math.round(up * 1000))
  frames.push(seen.map((p) => add(p, shift)))
  const joints = { wrist: [0, 0, 0], ...Object.fromEntries(['thumb', ...FINGERS].flatMap((f) => [...[1, 2, 3].map((k) => [f + k, move(T[NAMES.indexOf(f + k)], bone(f + k).from)]), [f, move(T[NAMES.indexOf(f + 3)], bone(f + 3).to)]])) }
  joints.wrist = move(T[0], [0, 0, 0]); joints.arm = move(T[0], [0, -LONG, 0]); joints.palm = move(T[1], [0, 0.05, 0])
  for (const k in joints) joints[k] = add(turned(q, joints[k]), shift).map((v) => Number(v.toFixed(4)))
  hands.push({ ...g, joints, things })
}

// ---------- 存檔 ----------

const UNIT = 80000, corners = [[], [], []], nodes = [], xyz = []
const describe = (name, points, faces) => {
  const t = tree({ points, faces })
  for (const f of t.faces) for (let k = 0; k < 3; k++) corners[k].push(f[k])
  nodes.push(...t.nodes)
  return { name, faces: t.faces.length, nodes: t.nodes.length }
}
const body = NAMES.map((name, b) => ({ ...describe(name, skin.points, skin.faces.filter((f) => skin.main[f[0]] === b)), points: skin.main.filter((m) => m === b).length }))
let base = 0
const box = boxes.map((b) => { const one = { ...describe(b.name, [...Array(base).fill([0, 0, 0]), ...b.points], b.faces.map((f) => f.map((i) => i + base))), points: b.points.length }; base += b.points.length; return one })
for (const f of frames) for (let k = 0; k < 3; k++) xyz.push(...f.map((p) => Math.round(p[k] * UNIT)))
const count = xyz.length
const props = hands.map(({ things }) => things && { ...describe('prop', things.points, things.faces), points: things.points.length }), held = hands.flatMap((h) => h.things?.points ?? [])
for (let k = 0; k < 3; k++) xyz.push(...held.map((p) => Math.round(p[k] * UNIT)))
if (xyz.some((v) => Math.abs(v) > 32767)) throw new Error('超出範圍')
// 手勢只存和上一個點差多少，壓縮後小很多；超過 16 位元會繞回來，讀的時候照樣加就會對
for (let i = count - 1; i > 0; i--) xyz[i] -= xyz[i - 1]
const meta = { body, box, joints: hands.map((h) => h.joints), props }
const text = Buffer.from(JSON.stringify(meta)), padded = Buffer.concat([text, Buffer.alloc((4 - text.length % 4) % 4, ' ')])
const columns = [new Uint32Array([padded.length, frames[0].length, frames.length, corners[0].length]), padded, new Int16Array(xyz), new Int16Array(rings.map((v) => Math.round(v * 1000))), new Uint16Array(corners.flat()), new Uint16Array(nodes)]
writeFileSync('public/figure/hand.bin', gzipSync(Buffer.concat(columns.map((a) => Buffer.from(a.buffer, a.byteOffset, a.byteLength))), { level: 9 }))
writeFileSync('src/hands.json', '[\n' + hands.map(({ id, name, around, shot }) => '  ' + JSON.stringify({ id, name, around, shot })).join(',\n') + '\n]\n')
console.log('public/figure/hand.bin', Math.round(statSync('public/figure/hand.bin').size / 1024), 'KB', { 點: skin.points.length, 三角形: skin.faces.length, 方塊: boxes.length, 手勢: hands.length })
