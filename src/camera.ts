// 鏡頭：繞著身體的某個部位轉，並自動框住整個人。離得越近，近的手腳越大，透視越強
import { add, cross, dot, sub, unit, type Vec } from './vec'
import type { Figure } from './figure'

/** ahead 是畫面正中央看出去的方向；zoom：離鏡頭 1 公尺的地方，畫面有多高。算法要和 trace.wgsl 的 sight() 一致 */
export interface Camera { eye: Vec; ahead: Vec; zoom: number }
/** 對準哪個關節（空的是身體中間）、左右角度（0 是正面，正的是走到他的左手邊）、上下角度、離多遠。at：移動途中，暫時對準的位置 */
export interface View { look: string; around: number; up: number; far: number; at?: Vec }

const RAD = Math.PI / 180
const LOWEST = 0.06          // 鏡頭最低離地幾公尺
const CLOSEST = 0.24         // 鏡頭離身體至少多遠
const WIDEST = 3.4           // 視角最寬大約 120 度，再寬就看不出形狀了

export const center = ({ joints }: Figure, look: string): Vec => joints[look] ?? joints['']

/** room：畫面上下各有幾成被文字和按鈕蓋住 */
export function frame(figure: Figure, view: View, ratio: number, room = { top: 0, bottom: 0 }): Camera {
  const at = view.at ?? center(figure, view.look), a = view.around * RAD, u = view.up * RAD, way: Vec = [Math.sin(a) * Math.cos(u), Math.sin(u), Math.cos(a) * Math.cos(u)]
  let eye = at
  // 太近會鑽進身體，往後退到離得開為止
  for (let far = view.far; ; far += 0.04) {
    eye = add(at, way, far)
    eye[1] = Math.max(eye[1], LOWEST)
    if (far > 9 || figure.points.every((p) => Math.hypot(...sub(p, eye)) > CLOSEST)) break
  }
  // 先看著目標，再依照整個人在畫面上的範圍，把方向修正到正中央
  let ahead = unit(sub(at, eye)), zoom = 1
  for (let n = 0; n < 8; n++) {
    const right = unit(cross(ahead, [0, 1, 0])), top = cross(right, ahead)
    let l = Infinity, r = -Infinity, b = Infinity, t = -Infinity
    for (const p of figure.points) {
      const d = sub(p, eye), z = dot(d, ahead)
      if (z < 0.12) continue
      const x = Math.max(-3, Math.min(3, dot(d, right) / z)), y = Math.max(-3, Math.min(3, dot(d, top) / z))
      if (x < l) l = x; if (x > r) r = x; if (y < b) b = y; if (y > t) t = y
    }
    const wide = (r - l) / ratio, high = (t - b) / (1 - room.top - room.bottom)
    zoom = Math.min(Math.max(wide, high) * 1.14, WIDEST)
    // 上下被文字和按鈕蓋住的話，人避開那一段
    ahead = unit(add(add(ahead, right, (l + r) / 2 * 0.9), top, ((b + t) + (room.top - room.bottom) * zoom) / 2 * 0.9))
    if (Math.abs(ahead[1]) > 0.996) { const flat = Math.hypot(ahead[0], ahead[2]) || 1, k = 0.0894 / flat; ahead = [ahead[0] * k, 0.996 * Math.sign(ahead[1]), ahead[2] * k] }
  }
  return { eye, ahead, zoom }
}

/** 從這個角度看，至少要退到多遠，整個人才放得進畫面。貼得太近時，手腳會有一部分跑到鏡頭後面 */
export function roomy(figure: Figure, view: View, ratio: number) {
  for (let far = view.far; ; far *= 1.08) {
    const camera = frame(figure, { ...view, far, at: undefined }, ratio), place = projector(camera, ratio, 1)
    if (far > 3 || figure.points.every((p) => { const [x, y, z] = place(p); return z > 0.02 && x > 0 && x < ratio && y > 0 && y < 1 })) return far
  }
}

/** 空間中的一點落在畫面的哪裡；z 是離鏡頭多深，負的就在背後 */
export function projector({ eye, ahead, zoom }: Camera, w: number, h: number) {
  const right = unit(cross(ahead, [0, 1, 0])), top = cross(right, ahead)
  return (p: Vec): Vec => { const d = sub(p, eye), z = dot(d, ahead); return [w / 2 + dot(d, right) / z / zoom * h, h / 2 - dot(d, top) / z / zoom * h, z] }
}
