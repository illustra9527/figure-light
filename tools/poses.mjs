// 產生 src/poses.json：照 tools/poses.json 挑的格數，從動作捕捉算出每塊骨頭的方向，再讓手腳碰到該碰的地方
// 用法：node tools/poses.mjs <放 bvh 的資料夾>（要先有 public/figure/）
// 動作來自 CMU Graphics Lab Motion Capture Database（mocap.cs.cmu.edu），BVH 由 cgspeed 轉檔：
//   https://github.com/una-dinosauria/cmu-mocap 的 data/，檔名就是 clip
//
// 動作捕捉只有骨頭的角度，不知道人偶多胖、多高，所以男女各算一次，算完檢查有沒有插進身體。
// 方向一律用整個人的座標：x 往人物的左手邊、y 往上、z 往前。長度是公尺
//
// tools/poses.json 的欄位：
//   name 名稱、clip 哪一段、at 第幾格。hands：左右手的手勢（見 src/figure.ts 的 HANDS）。flow：動態線從頭頂經過骨盆，畫到哪個關節
//   seat：坐在方箱上。air：離地幾公尺。turn：把某塊骨頭連同底下的一起轉（度，依序繞左右、上下、前後軸）
//   around：一開始從哪個角度看。shot：強透視的角度，對準哪裡、左右、上下、多遠
//   fix：照順序做的修正，每一項是 [做什麼, 哪一塊, 設定]，見下面的 DO
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { gunzipSync } from 'node:zlib'
import { createServer } from 'vite'
import { BONES } from './bones.mjs'
import { bvh } from './bvh.mjs'
import { add, between, cross, dot, fromMatrix, len, qmul, spin, sub, turned, unit } from './math.mjs'
import { solid } from './solid.mjs'

const [, , clips, from = 'tools/poses.json', to = 'src/poses.json'] = process.argv
const server = await createServer({ configFile: false, logLevel: 'error', server: { middlewareMode: true }, appType: 'custom' })
const { unpack, placed, skin, HANDS } = await server.ssrLoadModule('/src/figure.ts')
const RAD = Math.PI / 180, times = (a, k) => a.map((v) => v * k), flatten = (v, n) => unit(sub(v, times(n, dot(v, n)))), back = ([x, y, z, w]) => [-x, -y, -z, w]
/** 把零件的方向 d0 轉到 d1，同時讓正面 f0 盡量朝向 f1 */
const orient = (d0, f0, d1, f1) => { const u = unit(d1), q = between(d0, d1), a = flatten(turned(q, f0), u), b = flatten(f1, u); return qmul(spin(u, Math.atan2(dot(cross(a, b), u), dot(a, b))), q) }
/** 繞著 axis 轉了多少 */
const twist = (q, axis) => { const a = 2 * Math.atan2(dot(q, [...axis, 0]), q[3]); return a > Math.PI ? a - 2 * Math.PI : a < -Math.PI ? a + 2 * Math.PI : a }
const partway = (a, b, k) => { const s = dot(a, b) < 0 ? -1 : 1; return unit(a.map((v, i) => v * (1 - k) + b[i] * k * s)) }

const id = (name) => BONES.findIndex((b) => b.name === name)
const under = (name, top) => { for (let b = BONES.find((x) => x.name === name); b; b = BONES.find((x) => x.name === b.up)) if (b.name === top) return true; return false }

/** 一個性別的人偶：骨頭、每塊零件的點和表面 */
function load(sex) {
  const file = gunzipSync(readFileSync(`public/figure/${sex}.bin`)), { bones, body } = unpack(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength))
  let p0 = 0, f0 = 0
  const parts = body.parts.map((p) => {
    const points = Array.from({ length: p.points }, (_, i) => [...body.rest.slice((p0 + i) * 3, (p0 + i) * 3 + 3)]), faces = Array.from({ length: p.faces }, (_, i) => [...body.coarse.slice((f0 + i) * 3, (f0 + i) * 3 + 3)].map((v) => v - p0))
    const middle = times(points.reduce((a, b) => add(a, b)), 1 / points.length), one = { name: p.name, bone: p.bone, start: p0, count: p.points, points, middle, wide: Math.max(...points.map((q) => len(sub(q, middle)))), away: /^(finger|thumb|toe)/.test(p.name) ? () => 0.03 : solid(points, faces) }
    p0 += p.points; f0 += p.faces
    return one
  })
  const pivot = (name) => bones[id(name)].pivot, fingers = {}
  for (const s of ['L', 'R']) {
    const root = (n) => body.parts.find((p) => p.name === `finger_${n}.${s}`).from, across = unit(sub(root('pinky'), root('index'))), along = unit(sub(root('middle'), pivot('hand.' + s)))
    let palm = unit(cross(along, across))
    if (palm[0] * (s === 'L' ? -1 : 1) < 0) palm = times(palm, -1)
    fingers[s] = { along, palm, long: len(sub(root('middle'), pivot('hand.' + s))) }
  }
  return { sex, bones, body, parts, pivot, fingers, leg: len(sub(pivot('leg_lower.L'), pivot('leg_upper.L'))) + len(sub(pivot('foot.L'), pivot('leg_lower.L'))) }
}
const people = ['male', 'female'].map(load)

/** 一個人正在擺的姿勢 */
function stand(who, turn, hands) {
  const { bones, body, parts, pivot, fingers, leg } = who, s = { turn, hands: [...hands], toes: [0, 0], place: [], ground: 0 }, n = (side) => (side === 'L' ? 0 : 1), notes = {}, placedHands = new Set(), grounded = {}
  const at = (name) => s.place[id(name)], to = (name, v) => { s.turn[id(name)] = unit(v) }, raw = (a, b) => sub(pivot(b), pivot(a))
  const settle = () => {
    // 三角肌那塊跟著上臂抬起來一半，但不跟著扭
    for (const side of ['.L', '.R']) { const d = raw('arm_upper' + side, 'arm_lower' + side), c = turn[id('chest')]; to('shoulder' + side, qmul(partway([0, 0, 0, 1], between(turned(c, d), turned(turn[id('arm_upper' + side)], d)), 0.45), c)) }
    s.place = placed(bones, turn)
  }
  const skinned = () => { const P = skin(bones, body, s, s.place, true); return (name) => { const p = parts.find((x) => x.name === name); return Array.from({ length: p.count }, (_, i) => [...P.slice((p.start + i) * 3, (p.start + i) * 3 + 3)]) } }
  const of = (test) => { const get = skinned(); return parts.filter((p) => test(p.name)).flatMap((p) => get(p.name)) }
  const lowest = (test) => Math.min(...of(test).map((p) => p[1]))
  /** 一點離身體多遠：負的就是在裡面 */
  const away = (p, list) => { let d = 0.03; for (const q of list) { const b = bones[q.bone], local = add(turned(back(turn[q.bone]), sub(p, s.place[q.bone])), b.pivot); if (len(sub(local, q.middle)) < q.wide + 0.03) d = Math.min(d, q.away(local)) } return d }
  const deepest = (points, list, floor) => Math.min(...points.map((p) => Math.min(away(p, list), floor ? p[1] - s.ground : 1)))
  /** 手或腳要到 goal，膝蓋或手肘往 pole 那邊彎 */
  const reach = (limb, side, goal, pole) => {
    const [a, b, c] = (limb === 'arm' ? ['arm_upper.', 'arm_lower.', 'hand.'] : ['leg_upper.', 'leg_lower.', 'foot.']).map((x) => x + side), d1 = raw(a, b), d2 = raw(b, c), l1 = len(d1), l2 = len(d2), keep = turn[id(c)]
    let miss = 0
    for (let i = 0; i < (limb === 'arm' ? 8 : 1); i++) {
      const A = at(a), way = sub(goal, A), full = len(way), d = Math.min(full, (l1 + l2) * 0.998), u = unit(way), out = flatten(pole, u), x = (l1 * l1 - l2 * l2 + d * d) / (2 * d), y = Math.sqrt(Math.max(l1 * l1 - x * x, 0))
      const mid = add(add(A, u, x), out, y), end = add(A, u, d), front = limb === 'arm' ? times(out, -1) : out
      to(a, orient(d1, [0, 0, 1], sub(mid, A), front)); to(b, orient(d2, [0, 0, 1], sub(end, mid), front))
      if (limb === 'arm') { const axis = unit(d2), k = twist(qmul(back(turn[id(b)]), keep), axis); to(b, qmul(turn[id(b)], spin(axis, k * 0.6))) }
      settle(); miss = full - d
    }
    notes[c] = miss > 0.004 ? `${c} 差 ${(miss * 100).toFixed(1)} 公分碰不到` : ''
  }
  const bent = (limb, side) => { const [a, b, c] = (limb === 'arm' ? ['arm_upper.', 'arm_lower.', 'hand.'] : ['leg_upper.', 'leg_lower.', 'foot.']).map((x) => at(x + side)); return flatten(sub(b, a), unit(sub(c, a))) }

  const toe = (side) => body.parts.find((p) => p.name === 'toe_index.' + side).from, ofFoot = (side) => (x) => /^(foot|toe)/.test(x) && x.endsWith('.' + side)
  /** 腳掌的方向：放平，或腳跟抬起 heel 度、趾頭貼著地 */
  const sole = (side, { yaw, heel = 0, toes = heel }) => {
    const f = 'foot.' + side, forward = (([x, , z]) => unit([x, 0, z]))(sub(toe(side), pivot(f))), now = turned(turn[id(f)], forward), flat = spin([0, 1, 0], (yaw === undefined ? Math.atan2(now[0], now[2]) : yaw * RAD) - Math.atan2(forward[0], forward[2]))
    to(f, qmul(spin(turned(flat, unit(cross([0, 1, 0], forward))), heel * RAD), flat)); s.toes[n(side)] = toes
    settle()
  }

  const DO = {
    /** 連同底下的一起轉幾度 */
    turn(bone, [x, y, z]) { const q = qmul(spin([0, 0, 1], z * RAD), qmul(spin([0, 1, 0], y * RAD), spin([1, 0, 0], x * RAD))); bones.forEach((b, i) => { if (under(b.name, bone)) turn[i] = unit(qmul(q, turn[i])) }) },
    /** 手臂或腿指向 way，正面朝 front。底下的跟著轉 */
    aim(bone, { way, front }) {
      const d = raw(bone, BONES.find((x) => x.name === bone).to), old = turn[id(bone)], q = front ? orient(d, [0, 0, 1], way, front) : qmul(between(turned(old, d), way), old), move = qmul(q, back(old))
      bones.forEach((b, i) => { if (under(b.name, bone)) turn[i] = unit(qmul(move, turn[i])) })
    },
    /** 這塊骨頭相對上一塊最多轉幾度 */
    limit(bone, most) { const up = turn[bones[id(bone)].up], r = qmul(back(up), turn[id(bone)]), a = 2 * Math.acos(Math.min(1, Math.abs(r[3]))) / RAD; if (a > most) { const move = qmul(qmul(up, partway([0, 0, 0, 1], r, most / a)), back(turn[id(bone)])); bones.forEach((b, i) => { if (under(b.name, bone)) turn[i] = unit(qmul(move, turn[i])) }) } },
    /** 髖關節離地幾倍腿長 */
    hips(_, k) { s.ground = (at('leg_upper.L')[1] + at('leg_upper.R')[1]) / 2 - k * leg },
    /** 地面在這幾塊零件最低的地方 */
    ground(_, names) { grounded[names] = (x) => names.includes(x); s.ground = lowest((x) => names.includes(x)) },
    /** 用這隻腳站著：腳掌放平，地面就在它底下 */
    stand(side, how = {}) { grounded['foot.' + side] = ofFoot(side); sole(side, how); s.ground = lowest(ofFoot(side)) },
    /** 腳踩在地上。yaw：腳尖朝哪（度，往左為正），heel：腳跟抬起幾度（趾頭會跟著平貼地面），at：腳踝離髖關節左右、前後幾公尺，knee：膝蓋朝哪 */
    foot(side, { at: spot, knee, ...how } = {}) {
      const f = 'foot.' + side; grounded[f] = ofFoot(side)
      const pole = knee ?? bent('leg', side), hip = at('leg_upper.' + side)
      sole(side, how)
      // 太遠踩不到的話，腳往身體收近一點
      const ankle = spot ? [hip[0] + spot[0], 0, hip[2] + spot[1]] : at(f), y = s.ground + at(f)[1] - lowest(ofFoot(side)), gap = [ankle[0] - hip[0], ankle[2] - hip[2]], near = Math.min(1, Math.sqrt(Math.max(0, (leg * 0.995) ** 2 - (hip[1] - y) ** 2)) / len(gap))
      reach('leg', side, [hip[0] + gap[0] * near, y, hip[2] + gap[1] * near], pole)
    },
    /** 這隻腳跪著：膝蓋著地，腳尖頂著地板 */
    kneel(side, { heel = 72, way }) {
      const shin = 'leg_lower.' + side, f = 'foot.' + side, flat = way ?? (([x, , z]) => unit([x, 0, z]))(sub(at(f), at(shin)))
      let best = Infinity, keep
      grounded['foot.' + side] = ofFoot(side); grounded[shin] = (x) => x === shin || x === 'leg_upper.' + side
      for (let a = -20; a < 45; a += 0.5) {
        DO.aim(shin, { way: [flat[0] * Math.cos(a * RAD), Math.sin(a * RAD), flat[2] * Math.cos(a * RAD)], front: [0, -1, 0] }); settle()
        sole(side, { yaw: Math.atan2(-flat[0], -flat[2]) / RAD, heel })
        const gap = Math.abs(lowest(ofFoot(side)) - lowest((x) => x === shin || x === 'leg_upper.' + side))
        if (gap < best) { best = gap; keep = [...turn] }
      }
      turn.splice(0, turn.length, ...keep); settle()
      s.ground = lowest((x) => x === shin || x === 'leg_upper.' + side || ofFoot(side)(x))
    },
    /** 腳尖順著小腿伸直，point 是 0～1 */
    point(side, k) { const f = 'foot.' + side; to(f, qmul(partway([0, 0, 0, 1], between(turned(turn[id(f)], sub(toe(side), pivot(f))), sub(at(f), at('leg_lower.' + side))), k), turn[id(f)])) },
    /** 手貼在某個地方。
     *  on：貼在哪塊骨頭，spot 是那塊零件上的位置（左右、上下、前後，-1～1），out 是從哪個方向貼過去；on 是 floor 就撐在地上，around 是手在肩膀的哪個方向
     *  fingers：手指朝哪，palm：掌心朝哪（預設貼著表面），by：用掌心 palm 或掌根 heel 碰，elbow：手肘朝哪，shape：手指從哪個手勢開始彎，curl：最多彎到握拳的幾成，碰到就停 */
    hand(side, { on, spot = [0, 0, 0], out, around, far = 0.985, fingers: way, palm, by = 'palm', elbow, shape = 'open', curl = 0.6, gap = 0.001 }) {
      const h = 'hand.' + side, me = fingers[side], mine = (x) => new RegExp(`^(arm|hand|finger|thumb|shoulder).*\\.${side}$`).test(x), others = parts.filter((p) => !mine(p.name)), solidFloor = on === 'floor'
      let point, normal
      if (solidFloor) {
        const S = at('arm_upper.' + side), l = (len(raw('arm_upper.' + side, 'arm_lower.' + side)) + len(raw('arm_lower.' + side, h))) * far, down = S[1] - s.ground - 0.03, r = Math.sqrt(Math.max(0, l * l - down * down))
        grounded[h] = (x) => x.endsWith('.' + side) && /^(hand|finger|thumb)/.test(x); point = add([S[0] + Math.sin(around * RAD) * r, s.ground, S[2] + Math.cos(around * RAD) * r], unit(way), me.long * 0.6); normal = [0, 1, 0]
      } else {
        const p = parts.find((x) => x.name === on), box = [0, 1, 2].map((k) => [Math.min(...p.points.map((q) => q[k])), Math.max(...p.points.map((q) => q[k]))]), q = turn[p.bone], start = add(s.place[p.bone], turned(q, sub(box.map(([a, b], k) => (a + b) / 2 + spot[k] * (b - a) / 2), bones[p.bone].pivot))), ray = unit(turned(q, out))
        for (let t = 0.4; t > -0.3; t -= 0.002) { point = add(start, ray, t); if (away(point, [p]) <= 0) break }
        normal = unit([0, 1, 2].map((k) => { const e = [0, 0, 0]; e[k] = 0.012; return away(add(point, e), [p]) - away(sub(point, e), [p]) }))
      }
      // 手的方向：手指朝 way，掌心朝著表面
      const inward = unit(palm ?? times(normal, -1)), T = orient(me.along, me.palm, flatten(way, inward), inward)
      to(h, T)
      const local = parts.find((x) => x.name === h).points.map((p) => sub(p, pivot(h))), touch = by === 'heel' ? 0.22 : 0.6, near = local.filter((p) => Math.abs(dot(p, me.along) - me.long * touch) < 0.02), high = Math.max(...near.map((p) => dot(p, me.palm)))
      const spotOnHand = add(times(me.along, me.long * touch), me.palm, high), pole = elbow ? turned(turn[id('chest')], elbow) : bent('arm', side), start = HANDS[shape], fist = HANDS.fist, blend = (ks) => start.map((f, i) => f.map((v, j) => v + (fist[i][j] - v) * ks[i]))
      const off = solidFloor ? normal : unit(turned(turn[parts.find((x) => x.name === on).bone], out))
      let push = 0
      placedHands.add(side)
      s.hands[n(side)] = blend([0, 0, 0, 0, 0])
      // 慢慢往外退到不再插進去
      for (let i = 0; i < 60 && push < 0.08; i++) {
        reach('arm', side, add(sub(point, turned(T, spotOnHand)), off, push), pole)
        const deep = deepest(of((x) => x === h || (solidFloor && x === 'thumb.' + side)), others, true)
        if (deep >= -gap) break
        push += Math.max(0.001, -deep * 0.4)
      }
      // 每根手指從伸直慢慢彎，碰到就停
      const ks = [0, 0, 0, 0, 0], names = ['finger_index', 'finger_middle', 'finger_ring', 'finger_pinky', 'thumb'], most = Array.isArray(curl) ? curl : [curl, curl, curl, curl, curl * 0.5]
      const depth = (i) => deepest(of((x) => x === `${names[i]}.${side}`), others, true)
      for (let i = 0; i < 5; i++) {
        let best = -0.12, top = -Infinity
        for (let k = -0.12; k <= most[i] + 1e-6; k += 0.02) { ks[i] = k; s.hands[n(side)] = blend(ks); const d = depth(i); if (d < -gap * 1.5) { if (top > -Infinity && top >= -gap * 1.5) break } if (d > top || d >= -gap * 1.5) { top = Math.max(top, Math.min(d, 0)); best = k } }
        ks[i] = best; s.hands[n(side)] = blend(ks)
      }
      s.hands[n(side)] = s.hands[n(side)].map((f) => f.map((v) => Math.round(v)))
    },
    /** 上半身慢慢傾過去，直到手肘靠在 on 上。每一步都重新放一次手 */
    lean(side, { turn: [x, y, z], on, hand, most = 40 }) {
      const first = [...turn], list = parts.filter((p) => on.includes(p.name)), set = (k) => {
        turn.splice(0, turn.length, ...first)
        for (const [bone, part] of [['belly', 0.6], ['chest', 0.4], ['neck', -0.3], ['head', -0.3]]) { DO.turn(bone, [x * k * part, y * k * part, z * k * part]); settle() }
        DO.hand(side, hand)
      }
      let k = 0
      for (; k < most; k++) { set(k); if (deepest(of((v) => /^arm/.test(v) && v.endsWith('.' + side)), list) < 0.002) break }
      notes.lean = k === most ? '手肘靠不到' : ''
    },
    /** 把一段肢體繞著 axis 轉到剛好碰到 on 為止：先往 axis 正方向退開，再靠回去。soft：可以壓進去多少，near：離關節多近的地方不算 */
    rest(bone, { on, axis, most = 40, soft = 0.002, near = 0 }) {
      const list = parts.filter((p) => on.includes(p.name)), own = (x) => x === bone, hip = at(bone), clear = () => of(own).filter((p) => len(sub(p, hip)) > near), first = [...turn], set = (a) => { bones.forEach((b, i) => { turn[i] = under(b.name, bone) ? unit(qmul(spin(axis, a * RAD), first[i])) : first[i] }); settle() }
      let last = most
      for (let a = most; a >= -most; a -= 0.5) { set(a); if (deepest(clear(), list) < -soft) break; last = a }
      set(last)
    },
  }
  /** 沒有指定要貼哪裡的手，插進身體的話就往外推 */
  const clear = () => {
    for (const side of ['L', 'R']) {
      const h = 'hand.' + side, others = parts.filter((p) => !new RegExp(`^(arm|shoulder).*\\.${side}$`).test(p.name) && !/^(hand|finger|thumb)/.test(p.name)), pole = bent('arm', side), start = at(h), away = (([x, , z], [a, , b]) => unit([x - a, 0, z - b]))(start, at('pelvis'))
      if (placedHands.has(side)) continue
      for (let push = 0; push < 0.15 && deepest(of((x) => x.endsWith('.' + side) && /^(hand|finger|thumb)/.test(x)), others) < -0.001; push += 0.004) reach('arm', side, add(start, away, push), pole)
    }
  }
  /** 該碰到地的有沒有懸空 */
  const floating = () => {
    const base = lowest(() => true)
    return Object.entries(grounded).map(([name, test]) => [name, lowest(test) - base]).filter(([, d]) => !(d < 0.005)).map(([name, d]) => `${name} 離地 ${(d * 1000).toFixed(0)} 公釐`)
  }
  settle()
  return { s, notes, floating, clear, DO, settle, lowest, away, parts, bones, skinned }
}

const POSES = JSON.parse(readFileSync(from, 'utf8')), loaded = {}, round = (v, n = 4) => Number(v.toFixed(n)) + 0
let bad = 0
const poses = POSES.map(({ clip, at, turn = {}, hands, fix = [], ...rest }) => {
  const { P, R } = (loaded[clip] ??= bvh(join(clips, clip + '.bvh'))).pose(at)
  // 整個人轉到面向 +z：骨盆和肩膀各佔一半
  const wide = add(unit(sub(P.LeftUpLeg, P.RightUpLeg)), unit(sub(P.LeftArm, P.RightArm))), face = spin([0, 1, 0], Math.atan2(wide[2], wide[0]))
  const out = { ...rest }
  for (const who of people) {
    const m = stand(who, BONES.map((b, i) => (b.joint ? qmul(qmul(face, fromMatrix(R[b.joint])), who.bones[i].rest) : [0, 0, 0, 1])), hands)
    for (const [bone, by] of Object.entries(turn)) m.DO.turn(bone, by)
    m.settle()
    // 人偶的脖子沒有真人軟，頭相對胸口轉太多會不自然
    m.DO.limit('neck', 32); m.DO.limit('head', 32)
    m.settle()
    m.s.ground = m.lowest(() => true)
    for (const [what, ...more] of fix) { m.DO[what](...more); m.settle() }
    m.clear()
    report(rest.id ?? `${clip}:${at}`, who, m)
    out[who.sex] = { turn: m.s.turn.map((q) => q.map((v) => round(v))), hands: m.s.hands, toes: m.s.toes }
  }
  return out
})

/** 檢查：有沒有插進別塊零件（相連的不算）、有沒有手腳碰不到、站著的有沒有站穩 */
function report(name, who, { s, notes, floating, parts, bones, away, skinned }) {
  const get = skinned(), up = (i) => bones[i].up, root = (i) => (/^shoulder/.test(bones[i]?.name) ? up(i) : i), linked = (a, b) => root(a) === root(b) || root(up(a)) === root(b) || root(up(b)) === root(a)
  const worst = {}
  for (const p of parts) {
    if (p.name === 'belly') continue
    const points = get(p.name)
    for (const q of parts) {
      if (linked(p.bone, q.bone)) continue
      const small = /^(hand|finger|thumb|foot|toe)/, thighs = /^leg_upper/.test(p.name) && /^(leg_upper|belly)/.test(q.name), d = -Math.min(...points.filter((v) => !thighs || len(sub(v, s.place[p.bone])) > 0.2).map((v) => away(v, [q]))), key = [bones[p.bone].name, bones[q.bone].name].sort().join(' × ')
      if (d > (small.test(p.name) || small.test(q.name) ? 0.004 : 0.02)) worst[key] = Math.max(worst[key] ?? 0, d)
    }
  }
  const all = [...(s.turn.flat().every(Number.isFinite) ? [] : ['方向算壞了']), ...Object.values(notes).filter(Boolean), ...floating(), ...Object.entries(worst).map(([k, d]) => `${k} 插進 ${(d * 1000).toFixed(0)} 公釐`)]
  if (all.length) bad++
  console.log(all.length ? '不通過' : '通過　', name, who.sex, all.join('、'))
}
writeFileSync(to, '[\n' + poses.map((p) => JSON.stringify(p)).join(',\n') + '\n]\n')
await server.close()
if (bad) process.exitCode = 1
