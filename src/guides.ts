// 疊在畫面上的輔助線：視平線、動態線，身體的肩線和髖線，手的指節弧線
import { projector, type Camera } from './camera'
import type { Figure } from './figure'
import { FINGERS } from './hand'
import { add, sub, type Vec } from './vec'
import { t } from './words'

const svg = document.getElementById('guides')!
const n = (v: number) => v.toFixed(1)
/** 順順地通過每一點 */
const curve = (line: Vec[]) => line.slice(1).reduce((d, p, i) => {
  const a = line[Math.max(i - 1, 0)], b = line[i], c = line[Math.min(i + 2, line.length - 1)]
  return d + `C${[b[0] + (p[0] - a[0]) / 6, b[1] + (p[1] - a[1]) / 6, p[0] - (c[0] - b[0]) / 6, p[1] - (c[1] - b[1]) / 6, p[0], p[1]].map(n).join(' ')}`
}, `M${n(line[0][0])} ${n(line[0][1])}`)

export function drawGuides(figure: Figure, camera: Camera, on: Set<string>, w: number, h: number, room: { top: number; bottom: number }) {
  const { joints, flow, scale } = figure, place = projector(camera, w, h), seen = (p: Vec) => p[2] > 0.08
  let out = ''
  const draw = (name: string, points: Vec[]) => { const line = points.map(place); if (line.every(seen)) out += `<path class="under" d="${curve(line)}"/><path class="${name}" d="${curve(line)}"/>` }
  if (on.has('eye')) {
    // 鏡頭同樣高度、無限遠的地方
    const y = h / 2 + camera.ahead[1] / Math.hypot(camera.ahead[0], camera.ahead[2]) / camera.zoom * h, top = room.top * h, bottom = h * (1 - room.bottom)
    const name = t('視平線 {0} 公分', Math.round(camera.eye[1] / scale * 100))
    if (y > top && y < bottom) out += `<path class="under" d="M0 ${n(y)}H${w}"/><path class="eye" d="M0 ${n(y)}H${w}"/><text x="${w - 12}" y="${n(y > top + 24 ? y - 8 : y + 20)}" text-anchor="end">${name}</text>`
    else out += `<text x="${w - 12}" y="${n(y <= top ? top + 20 : bottom - 10)}" text-anchor="end">${y <= top ? '↑' : '↓'} ${name}</text>`
  }
  if (on.has('flow')) draw('flow', flow)
  if (on.has('tilt') && !joints.crown) for (const k of ['1', '2', '3', '']) draw('tilt', FINGERS.map((f) => joints[f + k]))
  if (on.has('tilt') && joints.crown) for (const [name, bone] of [[t('肩線'), 'arm_upper'], [t('髖線'), 'leg_upper']]) {
    const l = joints[bone + '.L'], r = joints[bone + '.R'], over = sub(l, r), ends = [add(l, over, 0.35), add(r, over, -0.35)].map(place).sort((a, b) => a[0] - b[0])
    if (!ends.every(seen)) continue
    const [a, b] = ends, d = `M${n(a[0])} ${n(a[1])}L${n(b[0])} ${n(b[1])}`, right = b[0] + 46 < w
    out += `<path class="under" d="${d}"/><path class="tilt" d="${d}"/><text x="${n(right ? b[0] + 8 : a[0] - 8)}" y="${n((right ? b[1] : a[1]) + 5)}"${right ? '' : ' text-anchor="end"'}>${name}</text>`
  }
  svg.innerHTML = out
}
