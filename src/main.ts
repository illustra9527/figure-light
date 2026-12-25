import './style.css'
import { center, frame, projector, roomy, type Camera, type View } from './camera'
import { onNext } from './draw'
import { posed, unpack, type Body, type Figure, type Pose } from './figure'
import { drawGuides } from './guides'
import { gripped, unpackHand, type Grip, type Hand } from './hand'
import { dragSide, drawSide } from './side'
import { onAnswer, setTones, sorted } from './tags'
import { createTracer, type Scene } from './tracer'
import { mix } from './vec'
import { root, t } from './words'
import grips from './hands.json'
import list from './poses.json'

const POSES = list as unknown as (Pose & { around: number })[], GRIPS = grips as unknown as Grip[]
const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T
const canvas = $<HTMLCanvasElement>('view'), dome = $('dome'), lampDot = $('lamp'), look = $<HTMLSelectElement>('look'), far = $<HTMLInputElement>('far'), high = $<HTMLInputElement>('high')
const picked = (name: string): string => document.querySelector<HTMLInputElement>(`input[name=${name}]:checked`)!.value
const RAD = Math.PI / 180
const clamp = (v: number, low: number, top: number) => Math.min(top, Math.max(low, v))
const round = (a: number) => ((a + 540) % 360 + 360) % 360 - 180

const NEAREST = 0.3, FARTHEST = 7           // 鏡頭離對準的地方幾公尺
const LAMP = 3.9                            // 燈離人幾公尺
const START = POSES.find((p) => p.id === 'halt')!
const [startLook, startAround, startUp, startFar] = START.shot
const view: View = { look: startLook, around: startAround, up: startUp, far: startFar }
/** 燈在哪個方向（和鏡頭一樣，0 是人偶正面）、多高（度） */
const lamp = { around: startAround - 42, up: 40 }

/** 讀好的檔案：male、female、hand */
const files: Record<string, Body | Hand> = {}, asked: Record<string, Promise<void>> = {}
let figure: Figure | undefined, built = '', camera: Camera | undefined
const scene = { light: [0, 0, 0], lightSize: 0, beam: 60, near: LAMP * 1.04, levels: 0, lines: false, tones: 0, crisp: false } as unknown as Scene
let wake = () => {}

const get = async (name: string) => {
  const r = await fetch(`${root}figure/${name}.bin`)
  if (!r.ok) throw new Error(`${name}.bin 下載失敗（${r.status}）`)
  files[name] = (name === 'hand' ? unpackHand : unpack)(await new Response(r.body!.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer())
}
const hand = () => picked('part') === 'hand', file = () => (hand() ? 'hand' : picked('sex'))
/** 左手是右手左右翻過來，建議的角度也要跟著翻 */
const flip = () => (hand() && picked('side') === 'left' ? -1 : 1)
/** 目前選的姿勢或手勢 */
const pose = () => (hand() ? GRIPS.find((g) => g.id === picked('grip')) : POSES.find((p) => p.id === picked('pose')))!
const shot = (p = pose()): Pose['shot'] => [p.shot[0], p.shot[1] * flip(), p.shot[2], p.shot[3]]
/** 可以對準的部位 */
const LOOKS: Record<string, string> = { body: look.innerHTML, hand: [['', '整隻手'], ['thumb', '拇指'], ['index', '食指'], ['middle', '中指'], ['ring', '無名指'], ['pinky', '小指'], ['palm', '手掌'], ['wrist', '手腕']].map(([v, name]) => `<option value="${v}">${t(name)}</option>`).join('') }

function update() {
  const part = picked('part'), kind = picked('kind') as 'body' | 'box', name = file(), data = files[name], now = pose(), key = [name, kind, now.id, flip()].join()
  Object.assign(document.body.dataset, { tab: picked('tab'), part, side: picked('side'), tones: picked('tones') })
  for (const label of $('poses').children) (label as HTMLElement).style.backgroundImage = `url(${root}pose-${picked('sex')}.webp)`
  $('pose-name').textContent = t(now.name)
  if (look.dataset.part !== part) { look.innerHTML = LOOKS[part]; look.dataset.part = part }
  if (![...look.options].some((o) => o.value === view.look)) view.look = ''
  if (!data) (asked[name] ??= get(name)).then(update, (e) => { delete asked[name]; fail(e) })
  else if (key !== built) {
    figure = hand() ? gripped(data as Hand, GRIPS.indexOf(now as Grip), picked('side') as 'right' | 'left', kind) : posed(data as Body, POSES.find((p) => p === now)!, name as 'male' | 'female', kind)
    built = key
  }
  scene.tones = setTones(picked('tones'))
  if (!figure) return

  view.around = round(view.around)
  view.up = clamp(view.up, -80, 85)
  view.far = clamp(view.far, NEAREST, FARTHEST)
  lamp.up = clamp(lamp.up, 8, 85)
  const w = canvas.clientWidth, h = canvas.clientHeight, room = document.body.classList.contains('drawing') ? { top: 0, bottom: 0 } : { top: (matchMedia('(max-aspect-ratio: 1)').matches ? 62 : 0) / h, bottom: (picked('tones') === 'quiz' ? $('quiz').offsetHeight + 24 : 50) / h }
  camera = frame(figure, view, w / h, room)

  const on = new Set([...document.querySelectorAll<HTMLInputElement>('[name=line]:checked')].map((i) => i.value)), a = lamp.around * RAD, u = lamp.up * RAD
  scene.figure = figure
  scene.camera = camera
  scene.light = [Math.sin(a) * Math.cos(u) * LAMP, 1 + Math.sin(u) * LAMP, Math.cos(a) * Math.cos(u) * LAMP]
  scene.lightSize = 0.006 + 0.9 * $<HTMLInputElement>('size').valueAsNumber ** 2      // 平方讓小燈那一段調得更細
  scene.levels = Number(picked('levels'))
  scene.lines = on.has('cut')
  scene.crisp = kind === 'box'

  // 圓盤下方永遠是自己這一側，所以鏡頭繞著走時，燈的位置會跟著轉
  const turn = (lamp.around - view.around) * RAD, r = 1 - lamp.up / 90
  lampDot.style.left = `${50 + Math.sin(turn) * r * 50}%`
  lampDot.style.top = `${50 + Math.cos(turn) * r * 50}%`
  high.valueAsNumber = lamp.up
  far.valueAsNumber = Math.log(view.far / NEAREST) / Math.log(FARTHEST / NEAREST)
  look.value = view.look
  drawSide(figure, view, camera)
  drawGuides(figure, camera, on, w, h, room)
  wake()
}

// ---------- 鏡頭 ----------

let gliding = 0
const stay = () => { cancelAnimationFrame(gliding); delete view.at }
/** 慢慢移動到新的角度，看得出是從哪裡繞過去的 */
function glide(to: Partial<View>) {
  if (!figure) { Object.assign(view, to); return update() }
  stay()
  const from = { ...view }, goal = { ...view, ...to }, start = performance.now(), at = center(figure, from.look), turn = round(goal.around - from.around), long = matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 520
  view.look = goal.look
  const step = () => {
    const x = long ? Math.min(1, (performance.now() - start) / long) : 1, k = x * x * (3 - 2 * x)
    view.around = from.around + turn * k
    view.up = from.up + (goal.up - from.up) * k
    view.far = from.far * (goal.far / from.far) ** k
    if (x < 1) { view.at = mix(at, center(figure!, goal.look), k); gliding = requestAnimationFrame(step) } else delete view.at
    update()
  }
  step()
}
/** 換姿勢或強透視時，燈跟著鏡頭走，光才不會跑到背後 */
const follow = (around: number) => { lamp.around += around - view.around }
const shoot = ([look, around, up, far]: Pose['shot']) => { follow(around); glide({ look, around, up, far }) }

/** 換角度或換姿勢後，如果貼得太近會切到手腳，就退到放得下的地方 */
const fitting = (to: Partial<View>) => figure ? roomy(figure, { ...view, ...to }, canvas.clientWidth / canvas.clientHeight) : view.far
const whole = (to: Partial<View>) => glide({ ...to, far: fitting(to) })

const ANGLES: Record<string, () => void> = {
  front: () => whole({ around: 0 }), turn: () => whole({ around: 40 * flip() }), side: () => whole({ around: 90 * flip() }), back: () => whole({ around: 180 }),
  low: () => whole({ look: '', up: -32, far: Math.min(view.far, 1.8) }), high: () => whole({ look: '', up: 58, far: Math.min(view.far, 2.2) }),
  shot: () => shoot(shot()),
}
$('angles').addEventListener('click', (e) => ANGLES[(e.target as HTMLElement).dataset.angle ?? '']?.())
look.addEventListener('change', () => glide({ look: look.value }))

/** 點身體或手：對準最靠近的部位，點空白處回到全身 */
function pick(x: number, y: number) {
  if (!figure || !camera) return
  const place = projector(camera, canvas.clientWidth, canvas.clientHeight)
  let best = Math.max(46, canvas.clientHeight * 0.1), name = ''
  for (const o of look.options) {
    if (!o.value || !figure.joints[o.value]) continue
    const p = place(figure.joints[o.value]), d = Math.hypot(p[0] - x, p[1] - y)
    if (p[2] > 0 && d < best) { best = d; name = o.value }
  }
  glide({ look: name })
}

// 拖動繞著看，滾輪或兩指改變遠近，點一下對準
const fingers = new Map<number, { x: number; y: number }>()
let moved = 0
const spread = () => { const [a, b] = [...fingers.values()]; return Math.hypot(a.x - b.x, a.y - b.y) }
canvas.addEventListener('pointerdown', (e) => {
  canvas.setPointerCapture(e.pointerId)
  if (!fingers.size) moved = 0
  fingers.set(e.pointerId, { x: e.offsetX, y: e.offsetY })
})
canvas.addEventListener('pointermove', (e) => {
  const was = fingers.get(e.pointerId)
  if (!was) return
  const now = { x: e.offsetX, y: e.offsetY }, dx = now.x - was.x, dy = now.y - was.y, before = fingers.size === 2 ? spread() : 0
  moved += Math.hypot(dx, dy)
  fingers.set(e.pointerId, now)
  if (moved < 6) return
  stay()
  if (fingers.size === 2) view.far *= before / spread()
  else if (fingers.size === 1) {
    const full = Math.min(canvas.clientWidth, canvas.clientHeight)
    view.around -= dx / full * 200
    view.up += dy / full * 130
  }
  update()
})
for (const type of ['pointerup', 'pointercancel'] as const) canvas.addEventListener(type, (e) => {
  if (type === 'pointerup' && fingers.size === 1 && moved < 6) pick(e.offsetX, e.offsetY)
  fingers.delete(e.pointerId)
})
canvas.addEventListener('wheel', (e) => { e.preventDefault(); stay(); view.far *= Math.exp(clamp(e.deltaY, -120, 120) * 0.0018); update() }, { passive: false })
canvas.addEventListener('keydown', (e) => {
  const step: Record<string, () => void> = { ArrowLeft: () => { view.around -= 5 }, ArrowRight: () => { view.around += 5 }, ArrowUp: () => { view.up += 4 }, ArrowDown: () => { view.up -= 4 }, '+': () => { view.far /= 1.1 }, '=': () => { view.far /= 1.1 }, '-': () => { view.far *= 1.1 } }
  if (!step[e.key] || e.metaKey || e.ctrlKey) return
  e.preventDefault()
  stay()
  step[e.key]()
  update()
})
far.addEventListener('input', () => { stay(); view.far = NEAREST * (FARTHEST / NEAREST) ** far.valueAsNumber; update() })
dragSide((up, far) => { stay(); Object.assign(view, { up, far }); update() }, () => figure ? center(figure, view.look)[1] : 1, FARTHEST - 0.1)

// ---------- 燈 ----------

/** 圓盤上的位置（-1～1）：圓心是正上方，越靠邊緣越低 */
function light(x: number, y: number) {
  lamp.up = (1 - Math.min(1, Math.hypot(x, y))) * 90
  if (Math.hypot(x, y) > 0.02) lamp.around = view.around + Math.atan2(x, y) / RAD
  update()
}
const lampDrag = (e: PointerEvent) => { const b = dome.getBoundingClientRect(); light((e.clientX - b.left) / b.width * 2 - 1, (e.clientY - b.top) / b.height * 2 - 1) }
dome.addEventListener('pointerdown', (e) => { if (e.isPrimary) { dome.setPointerCapture(e.pointerId); lampDrag(e) } })
dome.addEventListener('pointermove', (e) => { if (e.isPrimary && dome.hasPointerCapture(e.pointerId)) lampDrag(e) })
dome.addEventListener('keydown', (e) => {
  const to = ({ ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] } as Record<string, number[]>)[e.key]
  if (!to) return
  e.preventDefault()
  light(parseFloat(lampDot.style.left) / 50 - 1 + to[0] * 0.05, parseFloat(lampDot.style.top) / 50 - 1 + to[1] * 0.05)
})
high.addEventListener('input', () => { lamp.up = high.valueAsNumber; update() })

// ---------- 姿勢 ----------

/** 縮圖排成 4 欄，rows 是整張圖有幾列 */
const cells = (list: { id: string; name: string }[], field: string, rows: number, first: string, image = '') => list.map(({ id, name }, i) => `<label title="${t(name)}" style="background-position:${i % 4 / 3 * 100}% ${Math.floor(i / 4) / (rows - 1) * 100}%${image}"><input type="radio" name="${field}" value="${id}" aria-label="${t(name)}"${id === first ? ' checked' : ''}></label>`).join('')
$('poses').innerHTML = cells(POSES, 'pose', 4, START.id)
$('grips').innerHTML = cells(GRIPS, 'grip', 3, 'relax', `;background-image:url(${root}pose-hand.webp)`)
const choose = (id: string) => { document.querySelector<HTMLInputElement>(`[name=${hand() ? 'grip' : 'pose'}][value=${id}]`)!.checked = true; reveal() }
/** 手機上姿勢排成一列，選到的那格要捲進畫面 */
const reveal = () => { const row = $(hand() ? 'grips' : 'poses'), on = row.querySelector<HTMLElement>('label:has(:checked)')!; row.scrollLeft = on.offsetLeft - (row.clientWidth - on.offsetWidth) / 2 }
$('panel').addEventListener('change', (e) => {
  const { name } = e.target as HTMLInputElement
  // 剪影沒有明暗，不能同時標五大調；以剛選的為準
  if (picked('levels') === '1' && picked('tones') !== 'off') document.querySelector<HTMLInputElement>(name === 'tones' ? '[name=levels][value="0"]' : '[name=tones][value=off]')!.checked = true
  // 換左右手：畫面剛好左右相反，光還是從同一側來
  if (name === 'side') { stay(); follow(-view.around); view.around *= -1 }
  if (!['pose', 'grip', 'part'].includes(name)) return update()
  // 換姿勢：轉到那個姿勢好認的一側，高低和遠近照舊。身體和手互換時，退到看得到全部的地方
  const around = pose().around * flip()
  follow(around)
  update()
  if (name === 'part') { reveal(); glide({ look: '', around, up: 10, far: 3.2 }) } else whole({ look: '', around, far: Math.max(view.far, 1.2) })
})
$('size').addEventListener('input', update)

const some = (a: number, b: number) => a + Math.random() * (b - a)
/** 隨機換姿勢、角度和打光。一半用強透視 */
function shuffle() {
  const others = (hand() ? GRIPS : POSES).filter((p) => p !== pose()), now = others[Math.floor(Math.random() * others.length)]
  choose(now.id)
  stay()
  const [look, around, up, far] = shot(), strong = Math.random() < 0.5
  Object.assign(view, strong ? { look, around: around + some(-12, 12), up: up + some(-4, 8), far: far * some(1, 1.4) } : { look: '', around: some(-180, 180), up: some(-10, 40), far: 1.4 * 3.2 ** Math.random() })
  update()
  view.far = fitting({})
  Object.assign(lamp, { around: view.around + some(25, 75) * (Math.random() < 0.5 ? -1 : 1), up: some(25, 60) })
  update()
}
$('random').addEventListener('click', shuffle)
onNext(shuffle)

// ---------- 五大調猜題 ----------

onAnswer(() => { scene.tones = 2; wake() }, () => {
  // 只從前面和兩側打，五個調子才容易都看得到
  Object.assign(lamp, { around: view.around + some(20, 100) * (Math.random() < 0.5 ? -1 : 1), up: some(25, 60) })
  update()
})

// ---------- 分享 ----------

const NUMBERS: [string, () => number, (v: number) => void][] = [
  ['a', () => view.around, (v) => { view.around = v }], ['u', () => view.up, (v) => { view.up = v }], ['f', () => view.far, (v) => { view.far = v }],
  ['la', () => lamp.around, (v) => { lamp.around = v }], ['lu', () => lamp.up, (v) => { lamp.up = v }], ['ls', () => $<HTMLInputElement>('size').valueAsNumber, (v) => { $<HTMLInputElement>('size').valueAsNumber = v }],
]
function link() {
  const all = new URLSearchParams({ look: view.look, line: [...document.querySelectorAll<HTMLInputElement>('[name=line]:checked')].map((i) => i.value).join('.') })
  for (const name of ['part', ...hand() ? ['grip', 'side'] : ['pose', 'sex'], 'kind', 'levels', 'tones']) all.set(name, picked(name))
  for (const [name, read] of NUMBERS) all.set(name, String(Math.round(read() * 100) / 100))
  return `${location.origin}${location.pathname}#${all}`
}
/** 網址可能被改過或是舊版的，看不懂的項目就維持原樣 */
function restore() {
  const all = new URLSearchParams(location.hash.slice(1))
  for (const i of document.querySelectorAll<HTMLInputElement>('#panel input[type=radio]')) if (all.get(i.name) === i.value) i.checked = true
  if (all.has('line')) for (const i of document.querySelectorAll<HTMLInputElement>('[name=line]')) i.checked = all.get('line')!.split('.').includes(i.value)
  if (all.has('look')) view.look = all.get('look')!       // 不認得的部位 update() 會改成全身
  for (const [name, , set] of NUMBERS) if (all.get(name) && Number.isFinite(Number(all.get(name)))) set(Number(all.get(name)))
  update()
}
addEventListener('hashchange', () => { stay(); restore(); reveal() })
// 換語言時帶著目前的設定
document.querySelector('.langs')!.addEventListener('click', (e) => { if (e.target instanceof HTMLAnchorElement) e.target.hash = new URL(link()).hash })

const share = $('share')
share.addEventListener('click', async () => {
  const url = link()
  // 手機開系統的分享選單，可以直接傳到 LINE；電腦複製網址
  if (navigator.share && matchMedia('(pointer: coarse)').matches) return navigator.share({ title: document.title, url }).catch(() => {})
  try { await navigator.clipboard.writeText(url) } catch { prompt(t('複製這個網址'), url); return }
  const name = share.firstElementChild!
  name.textContent = t('已複製網址')
  setTimeout(() => { name.textContent = t('分享畫面') }, 2000)
})

// ---------- 開始 ----------

const lift = () => $('curtain').classList.remove('on')
const say = (text: string) => { $('message').firstElementChild!.textContent = text; $('message').hidden = false; lift() }
function fail(e: unknown) { console.error(e); say(t('畫面計算中斷了，請重新整理頁面。')) }

new ResizeObserver(update).observe(canvas)
restore()
reveal()
await asked[file()]
update()
const tracer = figure && await createTracer(canvas, scene, { tones: sorted, fail }).catch((e) => { console.error(e); return null })
if (tracer) { wake = tracer.wake; lift() }
else say(t('這個瀏覽器無法顯示。請改用新版 Chrome、Edge 或 Safari；iPhone、iPad 需要 iOS 26 以上，Android 需要 Android 12 以上並使用 Chrome。'))
