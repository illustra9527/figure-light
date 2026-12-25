import code from './trace.wgsl?raw'
import type { Camera } from './camera'
import type { Figure } from './figure'
import { sortTones, TONES, type Tones } from './tones'
import type { Vec } from './vec'

export interface Scene {
  light: Vec
  lightSize: number
  beam: number          // 照射範圍的半角（度）
  near: number          // 亮度校正的基準距離
  levels: number        // 明度分階：0 不分、3 或 5 階、1 剪影
  lines: boolean        // 橫切線
  tones: number         // 五大調：0 不用、1 只分區、2 分區並上色
  crisp: boolean        // 方塊版，全是平面
  figure: Figure
  camera: Camera
}

const ENOUGH = 512         // 精確結果累積到這個次數就停止計算，靜置時不耗電
const BUDGET = 12          // 每一輪精確計算希望 GPU 花的毫秒數
const MAX_PIXELS = 2e6
const GRID = [80, 96, 80]  // 反光用的 3D 格子，只包住人
const ROOM = 0.14          // 格子比人再大一圈（公尺）

const HUES = `const HUES = array(${TONES.map(({ hue }) => `vec3f(${[1, 3, 5].map((i) => (parseInt(hue.slice(i, i + 2), 16) / 255).toFixed(3))})`)});\n`

const PASSES = ['bake', 'prime', 'quick', 'bounce', 'measure', 'refine'] as const
type Pass = typeof PASSES[number]
/** 每一步用到 trace.wgsl 的哪幾個 binding */
const USES: Record<Pass | 'show', number[]> = { bake: [0, 4, 7], prime: [0, 5, 7], quick: [0, 5, 7], bounce: [0, 2, 3, 5, 6], measure: [0, 5, 6, 8], refine: [0, 1, 2, 3, 7], show: [0, 1, 5, 6, 9] }

/** 畫面計算。場景變動時先用快速近似顯示，停手後在背後算精確結果，乾淨了再淡入（見 trace.wgsl） */
export async function createTracer(canvas: HTMLCanvasElement, scene: Scene, on: { tones(t: Tones): void; fail(e: unknown): void }) {
  const adapter = await navigator.gpu?.requestAdapter()
  if (!adapter) return null
  const device = await adapter.requestDevice()
  device.lost.then(on.fail)
  const ctx = canvas.getContext('webgpu')!, format = navigator.gpu.getPreferredCanvasFormat()
  ctx.configure({ device, format })
  const module = device.createShaderModule({ code: HUES + code })
  const [show, ...rest] = await Promise.all([
    device.createRenderPipelineAsync({ layout: 'auto', vertex: { module, entryPoint: 'corner' }, fragment: { module, entryPoint: 'show', targets: [{ format }] } }),
    ...PASSES.map((entryPoint) => device.createComputePipelineAsync({ layout: 'auto', compute: { module, entryPoint } })),
  ])
  const pipes = { show, ...Object.fromEntries(PASSES.map((pass, i) => [pass, rest[i]])) as Record<Pass, GPUComputePipeline> }

  const uniform = device.createBuffer({ size: 144, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST })
  const grid = device.createTexture({ size: GRID, dimension: '3d', format: 'rgba16float', usage: GPUTextureUsage.STORAGE_BINDING | GPUTextureUsage.TEXTURE_BINDING }).createView()
  const sampler = device.createSampler({ magFilter: 'linear', minFilter: 'linear' })
  const storage = (size: number, more = 0) => device.createBuffer({ size, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST | more })
  let mesh: GPUBuffer | undefined, buffers: Record<'sum' | 'seen' | 'soft' | 'raw' | 'zones' | 'read', GPUBuffer> | undefined
  let groups: Record<Pass | 'show', GPUBindGroup> | undefined
  let baked: Figure | undefined, primed = '', lit = '', measured = '', shown = ''       // 目前算好的是哪一種狀態，不同才重算
  let done = 0, sorted = 0, perRound = 1, shrink = 1, slow = 0, busy = false, raf = 0

  function fit() {
    const w = canvas.clientWidth, h = canvas.clientHeight
    if (!w || !h) return false
    const ratio = Math.min(devicePixelRatio, 2, Math.sqrt(MAX_PIXELS / (w * h))) * shrink, width = Math.round(w * ratio), height = Math.round(h * ratio)
    if (!buffers || canvas.width !== width || canvas.height !== height) {
      canvas.width = width
      canvas.height = height
      for (const b of Object.values(buffers ?? {})) b.destroy()
      const cells = Math.ceil(width / 4) * Math.ceil(height / 4)
      buffers = {
        sum: storage(width * height * 16), seen: storage(width * height * 16), soft: storage(cells * 16),
        raw: storage(cells * 4, GPUBufferUsage.COPY_SRC), zones: storage(cells * 4),
        read: device.createBuffer({ size: cells * 4, usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST }),
      }
      groups = undefined
      primed = lit = measured = ''
    }
    if (scene.figure !== baked) {
      const size = scene.figure.mesh.byteLength
      if (!mesh || mesh.size < size) { mesh?.destroy(); mesh = storage(size); groups = undefined }
      device.queue.writeBuffer(mesh, 0, scene.figure.mesh)
    }
    if (!groups) {
      const all = [{ buffer: uniform }, { buffer: buffers.sum }, grid, sampler, grid, { buffer: buffers.seen }, { buffer: buffers.soft }, { buffer: mesh! }, { buffer: buffers.raw }, { buffer: buffers.zones }]
      groups = Object.fromEntries(Object.entries(USES).map(([pass, use]) => [pass, device.createBindGroup({ layout: pipes[pass as Pass].getBindGroupLayout(0), entries: use.map((binding) => ({ binding, resource: all[binding] })) })])) as Record<Pass | 'show', GPUBindGroup>
    }
    return true
  }

  function frame() {
    raf = 0
    if (busy) return
    const bakeNow = scene.figure !== baked
    if (!fit()) return
    const { width, height } = canvas, { figure, camera } = scene
    const wantPrime = JSON.stringify(camera), wantLight = JSON.stringify([scene.light, scene.lightSize, scene.beam])
    const run: Pass[] = []
    if (bakeNow) run.push('bake')
    if (bakeNow || wantPrime !== primed) run.push('prime')
    if (run.length || wantLight !== lit) { run.push('quick', 'bounce'); done = 0 }
    baked = figure
    primed = wantPrime
    lit = wantLight
    if (bakeNow) measured = ''
    const measure = scene.tones > 0 && measured !== wantPrime + wantLight
    if (measure) { run.push('measure'); measured = wantPrime + wantLight }
    const fast = run.length > 0, enough = done >= ENOUGH || scene.levels === 1
    canvas.dataset.samples = String(enough ? ENOUGH : done)       // 給 tools/shot.mjs 判斷畫面算好了沒
    const view = [scene.levels, scene.lines, scene.tones, sorted].join()
    if (!fast && enough && view === shown) return
    shown = view
    if (!fast && !enough) run.push('refine')
    const count = fast || enough ? 0 : Math.max(1, Math.round(perRound))

    const data = new ArrayBuffer(144), floats = new Float32Array(data), uints = new Uint32Array(data), cos = (deg: number) => Math.cos(deg * Math.PI / 180)
    floats.set([...scene.light, scene.lightSize])
    uints.set([width, height, done, count], 4)
    floats.set([cos(scene.beam), cos(scene.beam * 0.55), scene.near], 8)
    uints[11] = scene.levels
    floats.set([...camera.eye, camera.zoom, ...camera.ahead], 12)
    uints[19] = Number(scene.lines)
    const { seat } = figure, low = figure.low.map((v) => v - ROOM), high = figure.high.map((v) => v + ROOM)
    if (seat) for (const k of [0, 1, 2]) { low[k] = Math.min(low[k], seat.at[k] - seat.half[k] - 0.05); high[k] = Math.max(high[k], seat.at[k] + seat.half[k] + 0.05) }
    floats.set(low, 20)
    uints[23] = Number(!!seat)
    floats.set(high, 24)
    if (seat) { floats.set(seat.at, 28); floats.set(seat.half, 32) }
    uints[31] = scene.tones
    device.queue.writeBuffer(uniform, 0, data)

    const encoder = device.createCommandEncoder(), compute = encoder.beginComputePass()
    for (const pass of run) {
      compute.setPipeline(pipes[pass])
      compute.setBindGroup(0, groups![pass])
      if (pass === 'bake') compute.dispatchWorkgroups(GRID[0] / 4, GRID[1] / 4, GRID[2] / 4)
      else { const cell = pass === 'bounce' || pass === 'measure' ? 32 : 8; compute.dispatchWorkgroups(Math.ceil(width / cell), Math.ceil(height / cell)) }
    }
    compute.end()
    const { raw, zones, read } = buffers!
    if (measure) encoder.copyBufferToBuffer(raw, read)
    const render = encoder.beginRenderPass({ colorAttachments: [{ view: ctx.getCurrentTexture().createView(), loadOp: 'clear', storeOp: 'store' }] })
    render.setPipeline(pipes.show)
    render.setBindGroup(0, groups!.show)
    render.draw(3)
    render.end()

    const from = performance.now()
    busy = true
    device.queue.submit([encoder.finish()])
    done += count
    if (!enough) canvas.dataset.samples = String(done)
    device.queue.onSubmittedWorkDone().then(async () => {
      const ms = performance.now() - from
      if (measure) {
        await read.mapAsync(GPUMapMode.READ)
        const tones = sortTones(new Uint32Array(read.getMappedRange()).slice(), Math.ceil(width / 4), Math.ceil(height / 4), scene.crisp)
        read.unmap()
        device.queue.writeBuffer(zones, 0, tones.marks as Uint32Array<ArrayBuffer>)
        sorted++
        on.tones(tones)
      }
      busy = false
      if (fast && !bakeNow) {
        canvas.dataset.fast = ms.toFixed(1)
        // 連續太慢代表顯示卡吃不消，改用較低的解析度
        slow = ms > 28 ? slow + 1 : 0
        if (slow > 5 && shrink > 0.5) { shrink *= 0.8; slow = 0 }
      } else if (count) perRound = Math.min(64, Math.max(1, perRound * Math.min(2, Math.max(0.5, BUDGET / ms))))
      wake()
    }, () => {})
  }

  const wake = () => { raf ||= requestAnimationFrame(frame) }
  new ResizeObserver(wake).observe(canvas)
  wake()
  return { wake() { canvas.dataset.samples = '0'; wake() } }
}
