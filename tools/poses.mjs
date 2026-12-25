// 產生 src/poses.json：照 tools/poses.json 挑的格數，從動作捕捉算出每塊骨頭的方向
// 用法：node tools/poses.mjs <放 bvh 的資料夾>
// 動作來自 CMU Graphics Lab Motion Capture Database（mocap.cs.cmu.edu），BVH 由 cgspeed 轉檔：
//   https://github.com/una-dinosauria/cmu-mocap 的 data/，檔名就是 clip
//
// tools/poses.json 的欄位：
//   name 名稱、clip 哪一段、at 第幾格。hands：左右手的手勢（見 src/figure.ts 的 HANDS）。flow：動態線從頭頂經過骨盆，畫到哪個關節
//   flat：哪隻腳的腳掌要放平。plant：哪隻腳要彎膝蓋踩到地面（男女腿長不同，由 src/figure.ts 算）
//   seat：坐在方箱上。air：離地幾公尺。turn：修正動作捕捉的誤差，把某塊骨頭連同底下的一起轉（度，依序繞左右、上下、前後軸）
//   around：一開始從哪個角度看。shot：強透視的角度，對準哪裡、左右、上下、多遠
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { BONES } from './bones.mjs'
import { bvh } from './bvh.mjs'
import { add, fromMatrix, qmul, spin, sub, unit } from './math.mjs'

const [, , clips, from = 'tools/poses.json', to = 'src/poses.json'] = process.argv
const POSES = JSON.parse(readFileSync(from, 'utf8'))
const loaded = {}
const round = (v, n = 4) => Number(v.toFixed(n))
const poses = POSES.map(({ clip, at, turn = {}, flat = [], ...rest }) => {
  const { P, R } = (loaded[clip] ??= bvh(join(clips, clip + '.bvh'))).pose(at)
  // 整個人轉到面向 +z：骨盆和肩膀各佔一半
  const wide = add(unit(sub(P.LeftUpLeg, P.RightUpLeg)), unit(sub(P.LeftArm, P.RightArm))), face = spin([0, 1, 0], Math.atan2(wide[2], wide[0]))
  const Q = {}
  for (const b of BONES) if (b.joint) Q[b.name] = qmul(face, fromMatrix(R[b.joint]))
  // 三角肌那塊介於胸和上臂之間，手舉高時肩膀才會跟著抬起來
  for (const s of ['.L', '.R']) Q['shoulder' + s] = null
  const under = (name, top) => { for (let b = BONES.find((x) => x.name === name); b; b = BONES.find((x) => x.name === b.up)) if (b.name === top) return true; return false }
  for (const [top, [x, y, z]] of Object.entries(turn)) {
    const q = qmul(spin([0, 0, 1], z * Math.PI / 180), qmul(spin([0, 1, 0], y * Math.PI / 180), spin([1, 0, 0], x * Math.PI / 180)))
    for (const name of Object.keys(Q)) if (Q[name] && under(name, top)) Q[name] = qmul(q, Q[name])
  }
  // 腳掌踩平：只留下左右轉的方向
  for (const s of flat) { const q = Q['foot.' + s], l = Math.hypot(q[1], q[3]); Q['foot.' + s] = [0, q[1] / l, 0, q[3] / l] }
  return { ...rest, bones: BONES.map(({ name }) => Q[name] ? Q[name].map((v) => round(v)) : 0) }
})
writeFileSync(to, '[\n' + poses.map((p) => JSON.stringify(p)).join(',\n') + '\n]\n')
