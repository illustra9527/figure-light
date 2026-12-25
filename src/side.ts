// 從旁邊看的小圖：鏡頭在左邊，人在右邊，可以直接拖鏡頭改變高低和遠近
import { center, type Camera, type View } from './camera'
import type { Figure } from './figure'
import { dot, sub, type Vec } from './vec'
import { t } from './words'

const svg = document.getElementById('side') as unknown as SVGSVGElement
const SCALE = 33, FLOOR = 104, MAN = 238         // 一公尺多大、地面和人的位置
const LIMBS = [['crown', 'neck', 'chest', 'pelvis'], ...['.L', '.R'].flatMap((s) => [['neck', 'arm_upper', 'arm_lower', 'hand'], ['pelvis', 'leg_upper', 'leg_lower', 'foot', 'toe']].map((l) => l.map((n, i) => (i ? n + s : n))))]

// 近的地方照比例畫，遠的地方壓縮，才放得下
const squeeze = (v: number, from: number, k: number) => (v <= from ? v : from + k * Math.log(1 + (v - from) / k))
const stretch = (v: number, from: number, k: number) => (v <= from ? v : from + k * (Math.exp((v - from) / k) - 1))
const n = (v: number) => v.toFixed(1)

export function drawSide(figure: Figure, view: View, camera: Camera) {
  const a = view.around * Math.PI / 180, toward: Vec = [Math.sin(a), 0, Math.cos(a)], at = view.at ?? center(figure, view.look), { joints } = figure
  const spot = (p: Vec) => [MAN - dot(sub(p, at), toward) * SCALE, FLOOR - p[1] * SCALE], line = (names: string[]) => 'M' + names.map((k) => spot(joints[k]).map(n).join(' ')).join('L')
  const x = MAN - squeeze(dot(sub(camera.eye, at), toward), 2.2, 1.7) * SCALE, y = FLOOR - squeeze(camera.eye[1], 1.9, 0.5) * SCALE
  const [head, foot] = [figure.high[1], figure.low[1]].map((v) => FLOOR - v * SCALE), look = spot(at), body = n(spot(joints.pelvis)[0]), tilt = Math.atan2(look[1] - y, look[0] - x) * 180 / Math.PI
  // 離鏡頭遠的那隻手腳畫淡一點
  const right: Vec = [toward[2], 0, -toward[0]], far = dot(sub(joints['arm_upper.L'], joints['arm_upper.R']), right) > 0 ? '.R' : '.L'
  const skull = [joints.crown, joints.head].map(spot)
  svg.innerHTML = `<path class="floor" d="M8 ${FLOOR}H276"/><path class="sight" d="M${n(x)} ${n(y)}L${body} ${n(head)}M${n(x)} ${n(y)}L${body} ${n(foot)}"/><path class="eye" d="M8 ${n(y)}H276"/>`
    + LIMBS.map((l) => `<path class="man${l.at(-1)!.endsWith(far) ? ' far' : ''}" d="${line(l)}"/>`).sort((p) => (p.includes(' far') ? -1 : 1)).join('')
    + `<circle class="man" cx="${n((skull[0][0] + skull[1][0]) / 2)}" cy="${n((skull[0][1] + skull[1][1]) / 2)}" r="4" fill="#232323"/>`
    + `<path class="cam" transform="translate(${n(x)} ${n(y)}) rotate(${n(tilt)})" d="M-13-7H3V-3L10-7V7L3 3V7H-13Z"/>`
    + `<text x="${n(Math.max(x - 12, 10))}" y="${n(y < 26 ? y + 24 : y - 12)}">${t('{0} 公分高', Math.round(camera.eye[1] * 100))}</text>`
}

/** 拖鏡頭：畫面上的位置換成上下角度和遠近 */
export function dragSide(move: (up: number, far: number) => void, height: () => number, farthest: number) {
  const go = (e: PointerEvent) => {
    const b = svg.getBoundingClientRect(), x = (e.clientX - b.left) / b.width * 284, y = (e.clientY - b.top) / b.height * 114
    const away = Math.min(farthest, Math.max(0.03, stretch((MAN - x) / SCALE, 2.2, 1.7))), high = Math.max(0.06, stretch((FLOOR - y) / SCALE, 1.9, 0.5)) - height()
    move(Math.atan2(high, away) * 180 / Math.PI, Math.hypot(high, away))
  }
  svg.addEventListener('pointerdown', (e) => { if (e.isPrimary) { svg.setPointerCapture(e.pointerId); go(e) } })
  svg.addEventListener('pointermove', (e) => { if (e.isPrimary && svg.hasPointerCapture(e.pointerId)) go(e) })
}
