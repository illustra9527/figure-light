// 自動檢查：用建置後的版本操作每一項功能，截圖放到 tools/shots/
// 用法：node tools/shot.mjs [輸出資料夾]，預設重新建置到暫存位置，不影響 dist
import { chromium } from 'playwright-core'
import { build } from 'vite'
import { createServer } from 'node:http'
import { existsSync, mkdirSync, readFileSync } from 'node:fs'

const OUT = 'tools/shots', DIST = 'node_modules/.shot'
mkdirSync(OUT, { recursive: true })
await build({ logLevel: 'error', build: { outDir: DIST, emptyOutDir: true } })
const TYPES = { html: 'text/html', js: 'text/javascript', css: 'text/css', webp: 'image/webp' }
const server = createServer((q, a) => {
  const f = DIST + q.url.replace(/[?#].*/, '').replace(/\/$/, '/index.html')
  if (!existsSync(f)) { a.statusCode = 404; return a.end() }
  a.setHeader('content-type', TYPES[f.split('.').pop()] ?? 'text/plain')
  a.end(readFileSync(f))
})
await new Promise((done) => server.listen(0, done))
const url = `http://localhost:${server.address().port}/`
const browser = await chromium.launch({ channel: 'chrome', args: ['--use-angle=metal', '--enable-gpu', '--enable-unsafe-webgpu', '--ignore-gpu-blocklist'] })
const errors = []
let bad = 0
const check = (name, ok, ...more) => { if (!ok) bad++; console.log(ok ? '通過　' : '不通過', name, ...more) }

async function open(options, path = '') {
  const page = await (await browser.newContext(options)).newPage()
  page.on('console', (m) => ['error', 'warning'].includes(m.type()) && errors.push(m.text()))
  page.on('pageerror', (e) => errors.push(String(e)))
  page.on('response', (r) => r.status() >= 400 && errors.push(r.url()))
  await page.goto(url + path)
  await clean(page)
  return page
}
const clean = async (page, n = 500) => {
  await page.waitForTimeout(150)
  await page.waitForFunction((n) => !document.querySelector('#curtain.on') && Number(document.querySelector('#view').dataset.samples) >= n, n, { timeout: 60000 })
}
/** 分享的網址就是目前全部的設定，拿來看操作有沒有作用 */
const state = async (page) => { await page.evaluate(() => { navigator.clipboard.writeText = (t) => { window.copied = t; return Promise.resolve() }; if (navigator.share) navigator.share = async ({ url }) => { window.copied = url } }); await page.locator('#share').evaluate((b) => b.click()); return Object.fromEntries(new URLSearchParams((await page.evaluate(() => window.copied)).split('#')[1])) }
const turned = (a, b) => Math.abs(((a - b + 540) % 360 + 360) % 360 - 180)
const settle = (page) => page.waitForTimeout(750)

const pc = await open({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 2 })
await pc.waitForTimeout(500)
await pc.screenshot({ path: `${OUT}/電腦.png` })
const box = await pc.locator('#view').boundingBox(), cx = box.width / 2, cy = box.height / 2
{
  await pc.getByRole('button', { name: '正面' }).click(); await settle(pc)
  const a = await state(pc)
  check('常用角度：正面', turned(+a.a, 0) < 0.1, a.a)
  await pc.mouse.move(cx, cy); await pc.mouse.down(); await pc.mouse.move(cx + 200, cy + 100, { steps: 8 }); await pc.mouse.up()
  const b = await state(pc)
  check('拖動畫面：左右繞、上下改變高低', turned(+b.a, 0) > 30 && +b.u > +a.u + 8, a.a, '→', b.a, a.u, '→', b.u)
  await pc.mouse.move(cx, cy); await pc.mouse.wheel(0, 300)
  const c = await state(pc)
  check('滾輪：遠近', +c.f > +b.f, b.f, '→', c.f)
  await pc.locator('#look').selectOption(''); await settle(pc)
  await pc.getByText('放鬆站').isVisible()
  await pc.locator('[name=pose][value=stand]').evaluate((i) => i.click()); await settle(pc)
  await pc.getByRole('button', { name: '正面' }).click(); await settle(pc)
  // 點頭部：站姿的頭在畫面上緣附近
  await pc.mouse.click(cx - 14, 95); await settle(pc)
  const d = await state(pc)
  check('點身體：對準頭', d.look === 'head', d.look)
  await pc.mouse.click(60, 400); await settle(pc)
  check('點空白處：回到全身', (await state(pc)).look === '')
  const s = await pc.locator('#side').boundingBox()
  await pc.mouse.move(s.x + 120, s.y + 60); await pc.mouse.down(); await pc.mouse.move(s.x + 60, s.y + 100, { steps: 5 }); await pc.mouse.up()
  const e = await state(pc)
  check('側面小圖：拖到低處和遠處', +e.u < -5 && +e.f > 3.5, e.u, e.f)
  await pc.locator('#side').screenshot({ path: `${OUT}/側面小圖.png` })
  const l = await pc.locator('#dome').boundingBox()
  await pc.mouse.click(l.x + l.width * 0.85, l.y + l.height / 2)
  const f = await state(pc)
  check('燈的圓盤：移到右邊低處', turned(+f.la, +f.a + 90) < 3 && +f.lu < 32, f.la, f.lu)
  await pc.locator('#view').focus(); await pc.keyboard.press('ArrowRight'); await pc.keyboard.press('+')
  const g = await state(pc)
  check('鍵盤：方向鍵和加號', turned(+g.a, +f.a) > 4 && +g.f < +f.f)
}

// 每個姿勢、兩種身形、兩種身體、強透視：畫得出來，而且整個人都在畫面裡
for (const [sex, kind] of [['male', 'body'], ['female', 'body'], ['male', 'box'], ['female', 'box']]) {
  await pc.locator(`[name=sex][value=${sex}]`).evaluate((i) => i.click()); await pc.locator(`[name=kind][value=${kind}]`).evaluate((i) => i.click())
  await pc.evaluate(() => { for (const i of document.querySelectorAll('[name=line]:checked')) i.click(); document.querySelector('[name=levels][value="1"]').click() })
  const out = []
  for (const id of await pc.evaluate(() => [...document.querySelectorAll('[name=pose]')].map((i) => i.value))) {
    await pc.locator(`[name=pose][value=${id}]`).evaluate((i) => i.click()); await settle(pc)
    await pc.getByRole('button', { name: '強透視' }).click(); await settle(pc)
    // 剪影是黑底白人：畫面最外圈和按鈕那一列都不能有白的
    const png = await pc.locator('#view').screenshot({ style: '#angles, .langs { visibility: hidden }' })
    const edge = await pc.evaluate(async (src) => {
      const i = new Image(); i.src = src; await i.decode()
      const c = new OffscreenCanvas(i.width, i.height).getContext('2d'); c.drawImage(i, 0, 0)
      const d = c.getImageData(0, 0, i.width, i.height).data; let edge = 0, all = 0
      for (let y = 0; y < i.height; y += 2) for (let x = 0; x < i.width; x += 2) if (d[(y * i.width + x) * 4] > 150) { all++; if (x < 4 || y < 4 || x > i.width - 5 || y > i.height - 5) edge++ }
      return [edge, all]
    }, 'data:image/png;base64,' + png.toString('base64'))
    if (edge[0] || edge[1] < 20000) out.push(id + edge)
  }
  check(`強透視整個人都在畫面裡：${sex} ${kind}`, !out.length, ...out)
}
await pc.evaluate(() => { document.querySelector('[name=levels][value="0"]').click(); document.querySelector('[name=kind][value=body]').click() })

// 分階：只剩那幾種灰
for (const n of [5, 3]) {
  await pc.locator(`[name=levels][value="${n}"]`).evaluate((i) => i.click()); await clean(pc)
  const png = await pc.locator('#view').screenshot({ path: `${OUT}/明度-${n}階.png`, style: '#angles, .langs { visibility: hidden }' })
  const share = await pc.evaluate(async ([src, n]) => {
    const i = new Image(); i.src = src; await i.decode()
    const c = new OffscreenCanvas(i.width, i.height).getContext('2d'); c.drawImage(i, 0, 0)
    const d = c.getImageData(0, 0, i.width, i.height).data, grays = Array.from({ length: n }, (_, k) => (k + 0.5) / n * 255)
    let hit = 0; for (let k = 0; k < d.length; k += 4) if (grays.some((g) => Math.abs(d[k] - g) < 4)) hit++
    return Math.round(hit / (d.length / 4) * 1000) / 10
  }, ['data:image/png;base64,' + png.toString('base64'), n])
  check(`明度 ${n} 階`, share > 96, share + '%')
}
await pc.locator('[name=levels][value="0"]').evaluate((i) => i.click())

// 分享：用網址打開，設定要一模一樣
{
  await pc.locator('#random').click(); await pc.waitForTimeout(100)
  const a = await state(pc), other = await open({ viewport: { width: 1280, height: 800 } }, '#' + new URLSearchParams(a))
  const b = await state(other)
  check('分享這個畫面', JSON.stringify(a) === JSON.stringify(b), JSON.stringify(a), JSON.stringify(b))
  await other.close()
}

// 連續速寫：時間到自動換姿勢；計時作畫：畫面固定
{
  const text = () => pc.locator('#clock b').textContent()
  await pc.locator('#quick').click()
  await pc.locator('#pace button[value="0.5"]').click()
  await pc.waitForSelector('.drawing')
  const one = await state(pc), first = await text()
  await pc.screenshot({ path: `${OUT}/連續速寫.png` })
  await pc.evaluate(() => { const now = window.realNow = Date.now; Date.now = () => now() + 31_000 })
  await pc.waitForTimeout(500)
  const two = await state(pc), count = await pc.locator('#clock span').textContent()
  await pc.locator('#skip').click()
  const three = await state(pc)
  check('連續速寫：時間到換姿勢、可以跳下一個', /^00:(30|29)$/.test(first) && one.pose !== two.pose && two.pose !== three.pose && count === '第 2 張', one.pose, two.pose, three.pose, count)
  await pc.locator('#stop').click()
  await pc.evaluate(() => { Date.now = window.realNow })
  await pc.locator('#draw').click()
  await pc.locator('#minutes').fill('151'); await pc.locator('#begin').click()
  const stopped = await pc.locator('#timer').evaluate((d) => d.open)
  await pc.locator('#minutes').fill('7'); await pc.locator('#minutes').press('Enter')
  await pc.waitForSelector('.drawing')
  const own = await text(), before = await state(pc)
  await pc.mouse.move(cx, cy); await pc.mouse.down(); await pc.mouse.move(cx + 200, cy, { steps: 4 }); await pc.mouse.up()
  check('計時作畫：自訂分鐘、碰到畫面不會動', stopped && /^0(7:00|6:59)$/.test(own) && (await state(pc)).a === before.a && !(await pc.locator('#skip').isVisible()), own)
  await pc.evaluate(() => { const now = window.realNow; Date.now = () => now() + 8 * 60_000 })
  await pc.waitForTimeout(500)
  check('時間到', await text() === '時間到')
  await pc.locator('#stop').click()
  await pc.evaluate(() => { Date.now = window.realNow })
}

// 拖動鏡頭的流暢度
{
  await pc.mouse.move(cx, cy); await pc.mouse.down()
  await pc.evaluate(() => { window.gpu = []; new MutationObserver(() => window.gpu.push(Number(document.querySelector('#view').dataset.fast))).observe(document.querySelector('#view'), { attributeFilter: ['data-fast'] }) })
  for (let i = 0; i < 120; i++) { await pc.mouse.move(cx + i * 3, cy + i); await pc.waitForTimeout(12) }
  await pc.mouse.up()
  const ms = await pc.evaluate(() => window.gpu.sort((a, b) => a - b)), v = await pc.evaluate(() => { const v = document.querySelector('#view'); return v.width + 'x' + v.height })
  check('拖動鏡頭：每格 16 毫秒以內', ms[Math.floor(ms.length / 2)] < 16, '中位數', ms[Math.floor(ms.length / 2)], '最慢', ms.at(-1), v)
}

// 手機和平板
for (const [name, width, height] of [['手機', 390, 760], ['平板', 820, 1100]]) {
  const m = await open({ viewport: { width, height }, deviceScaleFactor: 3, hasTouch: true, isMobile: true })
  for (const [tab, i] of [['camera', 0], ['lamp', 1], ['look', 2], ['draw', 3]]) {
    await m.locator('.tabs label').nth(i).click(); await m.waitForTimeout(100)
    await m.screenshot({ path: `${OUT}/${name}-${tab}.png` })
  }
  const fits = await m.evaluate(() => { const a = document.querySelector('#panel'); return a.scrollWidth <= a.clientWidth && document.documentElement.scrollHeight <= innerHeight })
  const cdp = await m.context().newCDPSession(m), touch = (type, ...at) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: at.map(([x, y], id) => ({ x, y, id })) })
  const a = await state(m)
  await touch('touchStart', [100, 300]); for (let x = 110; x <= 260; x += 10) await touch('touchMove', [x, 300]); await touch('touchEnd')
  const b = await state(m)
  await touch('touchStart', [150, 300], [240, 300]); for (let k = 0; k <= 60; k += 10) await touch('touchMove', [150 - k, 300], [240 + k, 300]); await touch('touchEnd')
  const c = await state(m)
  check(`${name}：版面沒有超出、一指繞著看、兩指拉近`, fits && turned(+a.a, +b.a) > 30 && +c.f < +b.f, a.a, '→', b.a, b.f, '→', c.f)
  await m.close()
}

// 英文和日文：檔案都下載得到、不超出面板、英文版沒有漏翻的中文；切換語言時設定要留著
for (const [lang, other] of [['en', '日本語'], ['ja', 'English']]) {
  const left = new Set()
  let tight = true, kept = false
  for (const [name, options] of [['電腦', { viewport: { width: 1280, height: 800 } }], ['手機', { viewport: { width: 390, height: 760 }, isMobile: true, hasTouch: true }]]) {
    const p = await open(options, lang + '/')
    for (const i of [0, 1, 2, 3]) {
      if (name === '手機') { await p.locator('.tabs label').nth(i).click(); await p.waitForTimeout(80) }
      await p.screenshot({ path: `${OUT}/${lang}-${name}${name === '手機' ? i : ''}.png` })
      tight &&= await p.evaluate(() => { const a = document.querySelector('#panel'); return a.scrollWidth <= a.clientWidth && [...a.querySelectorAll('label, button')].every((e) => e.scrollWidth <= e.clientWidth + 1) })
    }
    if (lang === 'en') for (const t of await p.evaluate(() => { const c = document.documentElement.cloneNode(true); for (const e of c.querySelectorAll('.langs, script')) e.remove(); return c.innerHTML.match(/[一-鿿]+/g) ?? [] })) left.add(t)
    if (name === '電腦') {
      await p.locator('[name=pose][value=dance]').evaluate((i) => i.click()); await settle(p)
      await p.locator('.langs a').getByText(other, { exact: true }).click()
      await p.waitForFunction((was) => document.documentElement.lang !== was && document.querySelector('[name=pose]:checked')?.value === 'dance', lang, { timeout: 5000 }).then(() => { kept = true }, () => {})
    }
    await p.close()
  }
  check(lang, !left.size && tight && kept, '漏翻', [...left].join('、') || '無', '版面', tight ? '沒有超出' : '超出', '切換語言', kept ? '設定還在' : '設定不見了')
}

// 教學頁：三種語言的電腦和手機版都不能左右超出、圖都要載入；開關、拉桿、拖動對照都有反應；按鈕連回同一種語言的觀察台
for (const lang of ['', 'en/', 'ja/']) for (const [name, options] of [['電腦', { viewport: { width: 1440, height: 900 } }], ['手機', { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true }]]) {
  const g = await (await browser.newContext(options)).newPage()
  g.on('pageerror', (e) => errors.push(String(e)))
  g.on('response', (r) => r.status() >= 400 && errors.push(r.url()))
  await g.goto(`${url}${lang}guide/`)
  const loaded = await g.evaluate(async () => { for (const i of document.images) i.loading = 'eager'; await Promise.all([...document.images].map((i) => i.decode().catch(() => {}))); return [...document.images].every((i) => i.naturalWidth) })
  const fits = await g.evaluate(() => document.documentElement.scrollWidth <= innerWidth)
  const left = lang === 'en/' ? await g.evaluate(() => { const c = document.documentElement.cloneNode(true); for (const e of c.querySelectorAll('.langs, script:not([type]), style')) e.remove(); return c.innerHTML.replace(/<!--.*?-->/g, '').match(/[一-鿿。，]+/g) ?? [] }) : []
  await g.locator('.toggle').click()
  await g.locator('#walk').fill('6')
  const box = g.locator('.compare')
  await box.scrollIntoViewIfNeeded()
  await box.click({ position: { x: 60, y: 60 } })
  await g.waitForTimeout(400)
  const [line, near, cut, home] = await g.evaluate(() => [getComputedStyle(document.querySelector('.strip img + img')).opacity, document.querySelector('#frames .on').getAttribute('src') + document.querySelector('#say .on').textContent, parseFloat(document.querySelector('.compare').style.getPropertyValue('--p')), document.querySelector('.go').href])
  check(`教學頁 ${lang || 'zh'} ${name}`, loaded && fits && !left.length && line === '1' && near.includes('near-6') && near.includes('35') && cut < 20 && home === url + lang, fits ? '' : '左右超出', left.join('、'), near)
  await g.screenshot({ path: `${OUT}/教學-${lang.slice(0, 2) || 'zh'}-${name}.png`, fullPage: true })
  await g.close()
}

// 不支援 WebGPU 的瀏覽器應該看到說明
const old = await browser.newPage()
await old.addInitScript(() => Object.defineProperty(Navigator.prototype, 'gpu', { get: () => undefined }))
await old.goto(url)
await old.waitForSelector('#message:not([hidden])')
check('不支援時有說明', (await old.textContent('#message')).includes('Chrome'))

check('主控台沒有錯誤', !errors.length, ...new Set(errors))
await browser.close()
server.close()
process.exit(bad ? 1 : 0)
