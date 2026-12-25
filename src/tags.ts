// 五大調。標示：每一調放一個名字；猜題：圈一個地方讓人選，答完才上色。分區由 tracer.ts 算好交給 sorted()
import { findSpots, FIVE, pickCell, TONES, type Spots, type Tones } from './tones'
import { t } from './words'

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T
const canvas = $<HTMLCanvasElement>('view'), tags = $('tags'), ring = $('ring'), quiz = $('quiz'), ask = quiz.querySelector('p')!, score = quiz.querySelector('small')!, next = $('next')
tags.innerHTML = TONES.map(({ name, hue }) => `<div style="--hue:${hue}"><span>${name}</span></div>`).join('')
quiz.querySelector('div')!.innerHTML = FIVE.map(({ name, hue }) => `<button style="--hue:${hue}">${name}</button>`).join('')
const choices = [...quiz.querySelectorAll<HTMLButtonElement>('div button')]
let map: Tones | undefined, spots: Spots | undefined, mode = 'off'
let cell = -1, right = 0, total = 0, timer = 0
let paint = () => {}
/** 答完要上色、下一題要換打光時做什麼 */
export const onAnswer = (color: () => void, relight: () => void) => { paint = color; next.addEventListener('click', relight) }

/** 畫面有任何改變都重新出題，圈起來的地方才會和答案相符。傳回光影計算要用的設定 */
export function setTones(now: string) {
  if (now !== mode) { right = total = 0; mode = now }
  tags.hidden = mode !== 'show'
  quiz.hidden = mode !== 'quiz'
  ring.hidden = true
  cell = -1
  if (mode === 'show' && map) label(map)
  if (mode === 'quiz') { ask.textContent = t('出題中'); reveal(false); wait() }
  return { off: 0, show: 2, quiz: 1 }[mode]!
}
/** 停手一下才出題 */
const wait = () => { clearTimeout(timer); timer = window.setTimeout(pose, 300) }
function reveal(yes: boolean) {
  next.hidden = !yes
  score.hidden = yes
  score.textContent = total ? t('答對 {0}／{1}', right, total) : ''
  for (const b of choices) { b.disabled = yes || cell < 0; if (!yes) b.className = '' }
}
const scale = () => 4 * canvas.clientWidth / canvas.width       // 一格在畫面上有多大
const spot = (i: number) => [(i % map!.width + 0.5) * scale(), (Math.floor(i / map!.width) + 0.5) * scale()]
const put = (el: HTMLElement, [x, y]: number[]) => { el.style.transform = `translate(${x}px, ${y}px)` }

function pose() {
  if (mode !== 'quiz' || !map || cell >= 0) return
  cell = pickCell(map, 50 / scale(), (quiz.offsetTop - 20) / scale())
  if (cell < 0) return
  put(ring, spot(cell))
  ring.hidden = false
  ask.textContent = t('圈起來的是哪一個？')
  reveal(false)
}
choices.forEach((b, i) => b.addEventListener('click', () => {
  const k = map!.zone[cell] - 1, yes = i === k
  total++
  if (yes) right++
  ask.textContent = t(yes ? '對，是{0}：{1}' : '不對，是{0}：{1}', FIVE[k].name, FIVE[k].why)
  if (!yes) b.className = 'no'
  choices[k].className = 'yes'
  reveal(true)
  paint()
  next.focus({ preventScroll: true })
}))

export function sorted(t: Tones) {
  map = t
  if (mode === 'quiz' && cell < 0) wait()
  if (mode === 'show') label(t)
}

/** 名字放在人偶的外側，左半邊的往左、右半邊的往右 */
function label(t: Tones) {
  spots = findSpots(t, spots)
  const taken: number[][] = [], on = spots.cells.filter((i) => i >= 0 && t.thing[i] === spots!.main), middle = on.reduce((sum, i) => sum + spot(i)[0], 0) / on.length
  const dots = spots.cells.map((i) => i < 0 ? undefined : spot(i))
  dots.forEach((dot, k) => {
    const el = tags.children[k] as HTMLElement
    el.hidden = !dot
    if (!dot) return
    const [x, y] = dot, wide = (el.firstChild as HTMLElement).offsetWidth + 14, side = x <= middle
    // 依序試幾個位置，選第一個不會蓋到別的名字、別的點，也不超出畫面的
    const box = ([left, down]: [boolean, number]) => [left ? x - wide : x + 6, y - 12 + down, left ? x - 6 : x + wide, y + 12 + down]
    const free = (b: number[]) => b[0] > 0 && b[2] < canvas.clientWidth && !taken.some((o) => b[0] < o[2] && b[2] > o[0] && b[1] < o[3] && b[3] > o[1])
      && !dots.some((d) => d && d !== dot && d[0] > b[0] - 6 && d[0] < b[2] + 6 && d[1] > b[1] - 6 && d[1] < b[3] + 6)
    const tries: [boolean, number][] = [0, 24, -24, 48, -48].flatMap((down) => [[side, down], [!side, down]])
    const pick = tries.find((t) => free(box(t))) ?? tries[0]
    taken.push(box(pick))
    el.classList.toggle('left', pick[0])
    el.style.setProperty('--y', `${pick[1] - 11}px`)
    put(el, dot)
  })
}
