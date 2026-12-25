// 計時作畫：收起面板，只留畫面和倒數。連續速寫：時間到就換下一個姿勢
import { t } from './words'

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T
const clock = $('clock'), time = clock.querySelector('b')!, count = clock.querySelector('span')!, hold = $('hold'), skip = $('skip')

let next = () => {}
/** 連續速寫換姿勢時要做什麼 */
export const onNext = (change: () => void) => { next = change }

let left = 0        // 開始或繼續的那一刻還剩幾毫秒
let since = 0       // 從什麼時候開始倒數，0 是暫停中
let every = 0       // 連續速寫每個姿勢幾毫秒，0 是只畫一張
let done = 0        // 連續速寫第幾個
let tick = 0
let sound: AudioContext | undefined, awake: WakeLockSentinel | undefined

/** 用時鐘算，不累加，切到別的 App 再回來也準 */
const rest = () => Math.max(0, left - (since && Date.now() - since))
const drawing = () => document.body.classList.contains('drawing')

/** 畫圖時不會碰螢幕，要請系統別關掉。切到別的 App 會失效，回來要重新要求；不支援的瀏覽器就算了 */
async function stayAwake() {
  awake = await navigator.wakeLock?.request('screen').catch(() => undefined)
  if (!drawing()) awake?.release()      // 還沒要到就按了結束
}

function show() {
  const s = Math.ceil(rest() / 1000), two = (n: number) => String(n).padStart(2, '0'), hours = Math.floor(s / 3600)
  time.textContent = s ? `${hours ? hours + ':' : ''}${two(Math.floor(s / 60) % 60)}:${two(s % 60)}` : t('時間到')
  if (s) return
  if (every) { ring(1); return change() }
  clearInterval(tick)
  hold.hidden = true
  clock.classList.add('over')
  ring(3)
}
/** 換下一個姿勢，重新倒數 */
function change() {
  next()
  count.textContent = t('第 {0} 張', ++done)
  left = every
  if (since) since = Date.now()
  show()
}
function run(yes: boolean) {
  left = rest()
  since = yes ? Date.now() : 0
  clearInterval(tick)
  if (yes) tick = window.setInterval(show, 250)
  hold.textContent = yes ? t('暫停') : t('繼續')
  show()
}
/** 短音，響幾聲 */
function ring(times: number) {
  if (!sound) return
  sound.resume()
  for (let k = 0; k < times; k++) {
    const tone = sound.createOscillator(), volume = sound.createGain(), at = sound.currentTime + k * 0.45
    tone.frequency.value = 880
    volume.gain.setValueAtTime(0, at)
    volume.gain.linearRampToValueAtTime(0.25, at + 0.02)
    volume.gain.exponentialRampToValueAtTime(0.001, at + 0.4)
    tone.connect(volume).connect(sound.destination)
    tone.start(at)
    tone.stop(at + 0.4)
  }
}

// 自訂時間：拉桿和數字框是同一個值，不在 1～150 之間時瀏覽器會擋下來
const slide = $<HTMLInputElement>('slide'), minutes = $<HTMLInputElement>('minutes'), begin = $<HTMLButtonElement>('begin')
slide.addEventListener('input', () => { begin.value = minutes.value = slide.value })
minutes.addEventListener('input', () => { begin.value = slide.value = minutes.value })

for (const [button, dialog, many] of [['quick', 'pace', true], ['draw', 'timer', false]] as const) {
  const ask = $<HTMLDialogElement>(dialog)
  $(button).addEventListener('click', () => { ask.returnValue = ''; ask.showModal() })
  ask.addEventListener('close', () => {
    const chosen = Number(ask.returnValue)
    if (!chosen) return
    // 猜題的面板會擋住畫面
    if (document.querySelector('[name=tones][value=quiz]:checked')) document.querySelector<HTMLInputElement>('[name=tones][value=off]')!.click()
    sound ??= new AudioContext()        // 要在按下按鈕時建立，瀏覽器才准之後出聲
    document.body.classList.add('drawing')
    clock.classList.remove('over')
    hold.hidden = false
    skip.hidden = !many
    count.textContent = ''
    done = since = 0
    left = chosen * 60_000
    every = many ? left : 0
    run(true)
    if (many) change()
    stayAwake()
  })
}
hold.addEventListener('click', () => run(!since))
skip.addEventListener('click', change)
$('stop').addEventListener('click', () => {
  clearInterval(tick)
  document.body.classList.remove('drawing')
  awake?.release()
})
document.addEventListener('visibilitychange', () => { if (!document.hidden && drawing()) { show(); stayAwake() } })
