// 產生網站用的圖，全部由觀察台自己算出來
// 用法：node tools/images.mjs [poses|guide|og]（要先有 public/figure/ 和 src/poses.json；不寫就全部重做）
//   poses  姿勢縮圖 public/pose-male.webp、pose-female.webp：兩種身形各 16 格，排成 4×4；pose-hand.webp：右手 12 格，排成 4×3
//   guide  教學頁的圖 public/guide/*.webp
//   og     分享縮圖 public/og.jpg
import { chromium } from 'playwright-core'
import { createServer } from 'vite'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'

const only = process.argv[2], want = (name) => !only || only === name
const server = await createServer({ logLevel: 'error', server: { port: 5295 } })
await server.listen()
const browser = await chromium.launch({ channel: 'chrome', args: ['--use-angle=metal', '--enable-gpu', '--enable-unsafe-webgpu', '--ignore-gpu-blocklist'] })
const page = await browser.newPage({ viewport: { width: 268, height: 216 }, deviceScaleFactor: 2 })
page.on('pageerror', (e) => console.log(String(e)))
/** 只留畫面，照網址的設定算到乾淨。輔助線的文字拿掉，三種語言才能共用同一張圖 */
async function shoot(hash, [width, height] = [268, 216]) {
  await page.setViewportSize({ width, height })
  await page.goto(`http://localhost:5295/#${hash}`)
  await page.reload()
  await page.addStyleTag({ content: '#clock, #guides text, .langs { display: none !important }' })
  await page.evaluate(() => document.body.classList.add('drawing'))
  await page.waitForTimeout(150)
  await page.waitForFunction(() => Number(document.querySelector('#view').dataset.samples) >= 500 && !document.querySelector('#curtain.on'), null, { timeout: 60000 })
  await page.waitForTimeout(400)
  return (await page.screenshot()).toString('base64')
}
/** 幾張圖拼成一張。crop：只取原圖的 [左, 上, 寬, 高]（0～1） */
const sheet = (list, cols, w, h, { crop = [0, 0, 1, 1], type = 'webp', quality = 0.82 } = {}) => page.evaluate(async ([list, cols, w, h, crop, type, quality]) => {
  const c = document.createElement('canvas'), g = c.getContext('2d')
  c.width = cols * w
  c.height = Math.ceil(list.length / cols) * h
  g.imageSmoothingQuality = 'high'
  for (const [i, s] of list.entries()) {
    const m = new Image(); m.src = 'data:image/png;base64,' + s; await m.decode()
    g.drawImage(m, crop[0] * m.width, crop[1] * m.height, crop[2] * m.width, crop[3] * m.height, i % cols * w, Math.floor(i / cols) * h, w, h)
  }
  return c.toDataURL('image/' + type, quality).split(',')[1]
}, [list, cols, w, h, crop, type, quality])
const save = (file, data) => { writeFileSync(file, Buffer.from(data, 'base64')); console.log(file, Math.round(data.length * 0.75 / 1024) + ' KB') }

/** 網址設定：姿勢、身形、左右角度、上下角度、遠近，其他照預設 */
const at = (pose, sex, a, u, f, { kind = 'body', look = '', line = '', lamp = -45, high = 42, levels = 0 } = {}) => `pose=${pose}&sex=${sex}&kind=${kind}&look=${look}&line=${line}&levels=${levels}&a=${a}&u=${u}&f=${f}&la=${a + lamp}&lu=${high}&ls=0.4`
/** 手的網址設定：手勢、左右角度、上下角度、遠近 */
const hold = (grip, a, u, f, { kind = 'body', line = '' } = {}) => `part=hand&grip=${grip}&side=right&kind=${kind}&look=&line=${line}&a=${a}&u=${u}&f=${f}&la=${a - 45}&lu=42&ls=0.4`
const STRONG = ['halt', 'male', -10, 0, 0.4, { look: 'hand.R', high: 38 }]

if (want('poses')) for (const sex of ['male', 'female']) {
  const shots = []
  for (const p of JSON.parse(readFileSync('src/poses.json', 'utf8'))) shots.push(await shoot(`pose=${p.id}&sex=${sex}&kind=body&look=&line=&a=${p.around}&u=6&f=4.5&la=${p.around - 40}&lu=42&ls=0.45`))
  save(`public/pose-${sex}.webp`, await sheet(shots, 4, 160, 129))
}
if (want('poses')) {
  const shots = []
  for (const g of JSON.parse(readFileSync('src/hands.json', 'utf8'))) shots.push(await shoot(`part=hand&grip=${g.id}&side=right&kind=body&look=&line=&a=${g.around}&u=10&f=3.2&la=${g.around - 40}&lu=42&ls=0.45`, [260, 286]))
  save('public/pose-hand.webp', await sheet(shots, 4, 160, 176))
}

if (want('og')) save('public/og.jpg', await sheet([await shoot(at(...STRONG), [1200, 630])], 1, 1200, 630, { type: 'jpeg', quality: 0.86 }))

if (want('guide')) {
  mkdirSync('public/guide', { recursive: true })
  /** view：at() 的參數，或 hold() 的結果；size：畫面大小；out：輸出的寬 */
  const one = async (name, view, size, out, crop = [0, 0, 1, 1]) => save(`public/guide/${name}.webp`, await sheet([await shoot(typeof view === 'string' ? view : at(...view), size)], 1, out, Math.round(out * size[1] * crop[3] / size[0] / crop[2]), { crop }))
  // 開頭：右邊裁掉一段，人偏右，左邊留給標題
  await one('hero', STRONG, [1500, 750], 1800, [0, 0, 0.84, 1])
  // 動態線：有線和沒線各一張，按鈕切換
  for (const [name, pose, sex, a, w] of [['kick', 'kick', 'female', -70, 460], ['dance', 'dance', 'male', 62, 690], ['run', 'run', 'female', 75, 460], ['reach', 'reach', 'male', 30, 460]]) for (const line of ['', 'flow']) await one(name + (line && '-line'), [pose, sex, a, 2, 4, { line }], [w, 800], w * 1.5)
  await one('tilt', ['stand', 'male', 5, 2, 4.5, { line: 'tilt' }], [700, 800], 1050)
  for (const kind of ['body', 'box']) await one('sit-' + kind, ['ground', 'male', 38, 12, 3, { kind }], [1280, 600], 1800)
  // 透視：同一個姿勢，離手 7 公尺走到 35 公分
  for (const [i, far] of [7, 3, 1.5, 1, 0.7, 0.5, 0.35].entries()) await one('near-' + i, ['halt', 'male', -10, 0, far, { look: 'hand.R', high: 38 }], [800, 700], 1200)
  for (const [name, up] of [['low', -32], ['level', 12], ['high', 52]]) await one('eye-' + name, ['walk', 'male', 40, up, 2.2, { kind: 'box', line: 'eye' }], [400, 532], 800)
  // 橫切線：人在左邊，右邊留給文字
  await one('cut', ['ground', 'female', -30, 8, 0.5, { look: 'foot.R', line: 'cut' }], [1500, 750], 1800, [0.16, 0, 0.84, 1])
  for (const levels of [0, 3]) await one('tone-' + levels, ['chin', 'male', -35, 6, 3.5, { levels, lamp: -60 }], [800, 760], 1200)
  for (const sex of ['male', 'female']) await one(sex, ['akimbo', sex, 0, 2, 6, { line: 'tilt' }], [400, 532], 800)
  // 手：手背和手心一樣遠，指節弧線可以互相對照
  for (const [name, a] of [['back', 180], ['palm', 0]]) await one('hand-' + name, hold('open', a, 4, 6, { line: 'tilt' }), [400, 532], 800)
  await one('hand-box', hold('reach', 130, 14, 3.2, { kind: 'box' }), [1000, 640], 1500)
}
await browser.close()
await server.close()
