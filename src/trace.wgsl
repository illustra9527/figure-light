// 光影計算，做法和 sketch-light 相同，改成一尊人偶、鏡頭可以自由移動。
//
// 分成兩段，拖動時才會順：
//   快速：人偶輪廓只算一次存起來（prime），移動燈時每個像素只查一次影子（quick），
//         反光用 1/16 的像素計算再放大（bounce），最後去雜點顯示。
//   精確：停手後在背後做路徑追蹤（refine），光線實際彈跳，多次平均，乾淨後淡入取代。
// 反光、柔和的影子邊緣、接觸陰影都來自光線彈跳，沒有另外加假的光。

struct Scene {
  light: vec3f,         // 燈的中心
  lightSize: f32,       // 燈的半徑：越大，影子邊緣越柔
  size: vec2u,          // 畫面像素
  start: u32,           // 精確計算已經累積幾次
  count: u32,           // 這一輪要再算幾次
  beam: vec2f,          // 照射範圍外緣、內緣角度的 cos
  near: f32,            // 亮度校正的基準距離
  levels: u32,          // 明度分階：0 不分、3 或 5 階、1 剪影
  eye: vec3f,           // 鏡頭的位置
  zoom: f32,            // 視角：離鏡頭 1 公尺的地方，畫面有多高
  ahead: vec3f,         // 畫面正中央看出去的方向
  lines: u32,           // 1 = 畫出橫切線
  low: vec3f,           // 3D 格子涵蓋的範圍
  seated: u32,          // 1 = 有方箱
  high: vec3f,
  seatAt: vec3f,
  tones: u32,           // 五大調：0 不用、1 只分區、2 分區並上色
  seatHalf: vec3f,
}
@group(0) @binding(0) var<uniform> s: Scene;
@group(0) @binding(1) var<storage, read_write> sum: array<vec4f>;    // 精確結果：rgb 亮度總和、a 次數
// 整個人烘焙成的 3D 格子：r 有多白、a 到表面的距離。直接看到的輪廓和影子用三角形算；彈跳只影響反光，查格子就夠
@group(0) @binding(2) var grid: texture_3d<f32>;
@group(0) @binding(3) var smoothly: sampler;
@group(0) @binding(4) var bakeTo: texture_storage_3d<rgba16float, write>;
@group(0) @binding(5) var<storage, read_write> seen: array<vec4u>;   // 每個像素看到的：距離、法線、橫切線的位置、影子與是什麼東西
@group(0) @binding(6) var<storage, read_write> soft: array<vec4f>;   // 低解析度的反光
// 人偶，由 figure.ts 組好：標頭（三角形起點、包圍盒樹起點）、頂點、三角形、包圍盒樹
@group(0) @binding(7) var<storage, read> mesh: array<vec4u>;
@group(0) @binding(8) var<storage, read_write> raw: array<u32>;      // 分五大調要用的資料，見 measure
@group(0) @binding(9) var<storage, read> zones: array<u32>;          // tones.ts 分好的結果：每一格是第幾調

const PI = 3.14159265;
const TARGET = vec3f(0.0, 1.0, 0.0);  // 燈對準的位置
const ROOM = 0.05;                    // 房間本身微弱的光，避免暗部全黑
const BOUNCES = 4;
const BODY = 0;
const SEAT = 1;
const PROP = 2;                       // 手裡拿的東西，和人偶在同一個模型裡
const FLOOR = 14;
const WALL = 15;
const WHITE = 0.8;
const CELL = 4u;                      // 反光一格涵蓋的像素邊長
// 弧形背景：地板往外平順地彎上去變成牆，繞著人一整圈
const FAR = 7.0;
const SWEEP = 2.6;

fn albedo(id: i32) -> f32 {
  if (id == BODY) { return WHITE; }
  return select(0.3, 0.42, id == SEAT || id == PROP);
}

// ---------- 人偶 ----------

/** 最近一次打到的三角形，和打在三角形裡的位置 */
struct Face { tri: u32, at: vec2f }
var<private> face: Face;

fn point(tri: u32, k: u32) -> vec3f { return bitcast<vec3f>(mesh[1u + mesh[mesh[0].x + tri][k] * 2u].xyz); }
fn boxAt(n: u32, o: vec3f, inv: vec3f, far: f32) -> f32 {
  let a = (bitcast<vec3f>(mesh[n].xyz) - o) * inv;
  let b = (bitcast<vec3f>(mesh[n + 1u].xyz) - o) * inv;
  let near = min(a, b);
  let end = max(a, b);
  let t = max(max(near.x, near.y), max(near.z, 0.0));
  return select(1e9, t, t <= min(min(end.x, end.y), min(end.z, far)));
}
/** 光線打三角形；any 為真時只問有沒有被擋住，打到任何一個就結束 */
fn figureHit(o: vec3f, d: vec3f, far: f32, any: bool) -> f32 {
  let inv = 1.0 / select(d, vec3f(1e-7), abs(d) < vec3f(1e-7));
  let root = mesh[0].y;
  if (boxAt(root, o, inv, far) > 1e8) { return -1.0; }
  var stack: array<u32, 32>;
  var top = 0;
  var n = root;
  var best = far;
  var found = -1.0;
  loop {
    let first = mesh[n].w;
    let count = mesh[n + 1u].w;
    if (count > 0u) {
      for (var i = first; i < first + count; i++) {
        let a = point(i, 0u);
        let e1 = point(i, 1u) - a;
        let e2 = point(i, 2u) - a;
        let h = cross(d, e2);
        let k = 1.0 / dot(e1, h);
        let u = k * dot(o - a, h);
        let q = cross(o - a, e1);
        let v = k * dot(d, q);
        let t = k * dot(e2, q);
        if (u >= 0.0 && v >= 0.0 && u + v <= 1.0 && t > 0.0 && t < best) {
          if (any) { return t; }
          best = t;
          found = t;
          face = Face(i, vec2f(u, v));
        }
      }
    } else {
      let l = root + first * 2u;
      let a = boxAt(l, o, inv, best);
      let b = boxAt(l + 2u, o, inv, best);
      if (min(a, b) < 1e9) {
        n = select(l + 2u, l, a <= b);
        if (max(a, b) < 1e9) { stack[top] = select(l, l + 2u, a <= b); top++; }
        continue;
      }
    }
    if (top == 0) { break; }
    top--;
    n = stack[top];
  }
  return found;
}
fn seatHit(o: vec3f, d: vec3f) -> f32 {
  if (s.seated == 0u) { return -1.0; }
  let inv = 1.0 / select(d, vec3f(1e-7), abs(d) < vec3f(1e-7));
  let a = (s.seatAt - s.seatHalf - o) * inv;
  let b = (s.seatAt + s.seatHalf - o) * inv;
  let near = min(a, b);
  let end = max(a, b);
  let t = max(near.x, max(near.y, near.z));
  return select(-1.0, t, t > 0.0 && t <= min(end.x, min(end.y, end.z)));
}
fn seatGap(p: vec3f) -> f32 {
  let v = abs(p - s.seatAt) - s.seatHalf;
  return length(max(v, vec3f(0.0))) + min(max(v.x, max(v.y, v.z)), 0.0);
}

/** 弧形背景：q 是（離正中央多遠, 高度），傳回離表面多遠 */
fn sweepGap(q: vec2f) -> f32 {
  let v = q - vec2f(FAR - SWEEP, SWEEP);
  return select(min(q.y, FAR - q.x), SWEEP - length(v), v.x > 0.0 && v.y < 0.0);
}
struct Hit { t: f32, id: i32 }
fn room(o: vec3f, d: vec3f) -> Hit {
  let inner = FAR - SWEEP;
  let floorT = -o.y / d.y;
  if (floorT > 0.0 && length(o.xz + d.xz * floorT) < inner) { return Hit(floorT, FLOOR); }
  let a = dot(d.xz, d.xz);
  let b = dot(o.xz, d.xz);
  let k = b * b - a * (dot(o.xz, o.xz) - inner * inner);
  if (k < 0.0) { return Hit(-1.0, -1); }
  var t = max((sqrt(k) - b) / a, 0.0);
  for (var n = 0; n < 40; n++) {
    let p = o + d * t;
    let h = sweepGap(vec2f(length(p.xz), p.y));
    if (h < 1e-3) { return Hit(t, select(FLOOR, WALL, p.y > 0.05)); }
    t += h;
  }
  return Hit(t, WALL);
}
fn hit(o: vec3f, d: vec3f) -> Hit {
  var h = room(o, d);
  if (h.id < 0) { h.t = 1e9; }
  let seat = seatHit(o, d);
  if (seat >= 0.0 && seat < h.t) { h = Hit(seat, SEAT); }
  let t = figureHit(o, d, h.t, false);
  if (t >= 0.0) { h = Hit(t, select(BODY, PROP, mesh[mesh[0].x + face.tri].w == 1u)); }
  return h;
}
fn covered(o: vec3f, d: vec3f, far: f32) -> bool {
  let seat = seatHit(o, d);
  return (seat >= 0.0 && seat < far) || figureHit(o, d, far, true) >= 0.0;
}

/** 剛打到的那一點的法線；人偶再加上橫切線的位置 */
struct Front { n: vec3f, cut: vec2f }
fn front(h: Hit, p: vec3f, d: vec3f) -> Front {
  if (h.id == BODY || h.id == PROP) {
    let c = mesh[mesh[0].x + face.tri];
    let w = vec3f(1.0 - face.at.x - face.at.y, face.at);
    var n = vec3f(0.0);
    var cut = vec2f(0.0);
    for (var k = 0u; k < 3u; k++) {
      let i = 1u + c[k] * 2u;
      n += w[k] * unpackNormal(mesh[i].w);
      cut += w[k] * bitcast<vec2f>(mesh[i + 1u].xy);
    }
    n = normalize(n);
    // 平滑後的法線有時會稍微背對鏡頭，邊緣就會出現黑點
    let away = dot(n, d);
    if (away > -0.02) { n = normalize(n - d * (away + 0.02)); }
    return Front(n, cut);
  }
  if (h.id == SEAT) {
    let v = (p - s.seatAt) / s.seatHalf;
    let a = abs(v);
    return Front(select(select(vec3f(0.0, 0.0, sign(v.z)), vec3f(0.0, sign(v.y), 0.0), a.y > a.z), vec3f(sign(v.x), 0.0, 0.0), a.x > max(a.y, a.z)), vec2f(0.0));
  }
  if (h.id == FLOOR || h.id < 0) { return Front(vec3f(0.0, 1.0, 0.0), vec2f(0.0)); }
  let r = length(p.xz);
  let v = vec2f(FAR - SWEEP - r, max(SWEEP - p.y, 0.0));
  return Front(normalize(vec3f(p.x / r * v.x, v.y, p.z / r * v.x)), vec2f(0.0));
}

// ---------- 反光用的 3D 格子 ----------

fn nearestOn(p: vec3f, a: vec3f, b: vec3f, c: vec3f) -> vec2f {
  let ab = b - a;
  let ac = c - a;
  let ap = p - a;
  let d1 = dot(ab, ap);
  let d2 = dot(ac, ap);
  if (d1 <= 0.0 && d2 <= 0.0) { return vec2f(0.0); }
  let bp = p - b;
  let d3 = dot(ab, bp);
  let d4 = dot(ac, bp);
  if (d3 >= 0.0 && d4 <= d3) { return vec2f(1.0, 0.0); }
  let vc = d1 * d4 - d3 * d2;
  if (vc <= 0.0 && d1 >= 0.0 && d3 <= 0.0) { return vec2f(d1 / (d1 - d3), 0.0); }
  let cp = p - c;
  let d5 = dot(ab, cp);
  let d6 = dot(ac, cp);
  if (d6 >= 0.0 && d5 <= d6) { return vec2f(0.0, 1.0); }
  let vb = d5 * d2 - d1 * d6;
  if (vb <= 0.0 && d2 >= 0.0 && d6 <= 0.0) { return vec2f(0.0, d2 / (d2 - d6)); }
  let va = d3 * d6 - d5 * d4;
  if (va <= 0.0 && d4 - d3 >= 0.0 && d5 - d6 >= 0.0) {
    let w = (d4 - d3) / ((d4 - d3) + (d5 - d6));
    return vec2f(1.0 - w, w);
  }
  return vec2f(vb, vc) / (va + vb + vc);
}
fn boxGap(n: u32, p: vec3f) -> f32 {
  let v = max(max(bitcast<vec3f>(mesh[n].xyz) - p, p - bitcast<vec3f>(mesh[n + 1u].xyz)), vec3f(0.0));
  return dot(v, v);
}
const REACH = 0.3;       // 離身體這麼遠以外就不用算準
@compute @workgroup_size(4, 4, 4)
fn bake(@builtin(global_invocation_id) id: vec3u) {
  let p = s.low + (vec3f(id) + 0.5) / vec3f(textureDimensions(bakeTo)) * (s.high - s.low);
  let root = mesh[0].y;
  var stack: array<u32, 32>;
  var top = 0;
  var n = root;
  var best = REACH * REACH;
  var out = 1.0;
  var nearest = 0u;
  loop {
    let first = mesh[n].w;
    let count = mesh[n + 1u].w;
    if (count > 0u) {
      for (var i = first; i < first + count; i++) {
        let a = point(i, 0u);
        let b = point(i, 1u);
        let c = point(i, 2u);
        let w = nearestOn(p, a, b, c);
        let v = p - (a + (b - a) * w.x + (c - a) * w.y);
        if (dot(v, v) < best) { best = dot(v, v); out = dot(v, cross(b - a, c - a)); nearest = i; }
      }
    } else {
      let l = root + first * 2u;
      let a = boxGap(l, p);
      let b = boxGap(l + 2u, p);
      if (min(a, b) < best) {
        n = select(l + 2u, l, a <= b);
        if (max(a, b) < best) { stack[top] = select(l, l + 2u, a <= b); top++; }
        continue;
      }
    }
    if (top == 0) { break; }
    top--;
    n = stack[top];
  }
  var near = sqrt(best) * select(-1.0, 1.0, out >= 0.0);
  var tone = albedo(select(BODY, PROP, mesh[mesh[0].x + nearest].w == 1u));
  if (s.seated == 1u) { let g = seatGap(p); if (g < near) { near = g; tone = albedo(SEAT); } }
  textureStore(bakeTo, id, vec4f(tone, 0.0, 0.0, near));
}

fn look(p: vec3f) -> vec4f { return textureSampleLevel(grid, smoothly, (p - s.low) / (s.high - s.low), 0.0); }
fn marchGrid(o: vec3f, d: vec3f, far: f32) -> f32 {
  let a = (s.low - o) / d;
  let b = (s.high - o) / d;
  let near = min(a, b);
  let end = max(a, b);
  var t = max(max(near.x, near.y), max(near.z, 0.0));
  let stop = min(min(end.x, end.y), min(end.z, far));
  let near0 = t;
  // 手臂貼著身體的夾縫裡，出發點會落在旁邊那塊裡面。先讓它走出來，夾縫才不會變成死黑
  // 離多遠才算走出來，每條光不一樣，有放行和沒放行的交界才不會是一條硬邊
  let clear = 0.01 + 0.035 * chance();
  var out = false;
  for (var n = 0; n < 48 && t < stop; n++) {
    let h = look(o + d * t).a;
    if (h < 0.01 && (out || t > near0 + 0.05)) { return t; }
    out = out || h >= clear;
    t += max(h, 0.01);
  }
  return -1.0;
}
/** 離開表面一點點再出發，才不會撞到自己；但不能穿到地板底下，否則接觸處會漏光 */
fn lift(p: vec3f, n: vec3f) -> vec3f {
  // 每條光離開的距離不一樣。都一樣的話，手指貼著東西的地方會有一圈硬邊：有的一出發就在手指裡面，有的在外面
  let o = p + n * (0.02 + 0.03 * chance());
  return vec3f(o.x, max(o.y, 1e-3), o.z);
}
/** 照到的那一點：位置、法線、有多白 */
struct Spot { p: vec3f, n: vec3f, tone: f32, found: bool }
fn seeRough(o: vec3f, d: vec3f) -> Spot {
  let floorT = -o.y / d.y;
  let far = select(1e9, floorT, floorT > 0.0);
  let t = marchGrid(o, d, far);
  if (t >= 0.0) {
    let p = o + d * t;
    let k = vec2f(1.0, -1.0);
    let w = 0.03;
    let n = normalize(k.xyy * look(p + k.xyy * w).a + k.yyx * look(p + k.yyx * w).a + k.yxy * look(p + k.yxy * w).a + k.xxx * look(p + k.xxx * w).a);
    return Spot(lift(p, n), n, look(p).r, true);
  }
  if (far > 8.0) { return Spot(o, d, 0.0, false); }
  return Spot(o + d * far + vec3f(0.0, 0.01, 0.0), vec3f(0.0, 1.0, 0.0), albedo(FLOOR), true);
}

// ---------- 光 ----------

fn basis(n: vec3f) -> mat3x3f {
  let up = select(vec3f(0.0, 1.0, 0.0), vec3f(1.0, 0.0, 0.0), abs(n.y) > 0.9);
  let x = normalize(cross(up, n));
  return mat3x3f(x, cross(n, x), n);
}
fn disc(r: vec2f) -> vec2f {
  let a = 2.0 * PI * r.y;
  return sqrt(r.x) * vec2f(cos(a), sin(a));
}

var<private> seed: u32;
fn random() -> u32 {
  seed = seed * 747796405u + 2891336453u;
  let w = ((seed >> ((seed >> 28u) + 4u)) ^ seed) * 277803737u;
  return (w >> 22u) ^ w;
}
fn unit(v: vec2u) -> vec2f { return vec2f(v >> vec2u(8u)) / 16777216.0; }
fn chance() -> f32 { return f32(random() >> 8u) / 16777216.0; }
// 前三組亂數改用分布平均的數列（6 維 R 數列，乘上 2^32），雜點消失得比純亂數快
const STEP = array(vec2u(3859688306u, 3468523226u), vec2u(3117001274u, 2801104767u), vec2u(2517223199u, 2262111973u));

/** 像素對應的視線方向，算法要和 camera.ts 一致 */
fn sight(pixel: vec2f) -> vec3f {
  let p = (pixel - 0.5 * vec2f(s.size)) / f32(s.size.y);
  let right = normalize(cross(s.ahead, vec3f(0.0, 1.0, 0.0)));
  return normalize(s.ahead + s.zoom * (p.x * right - p.y * cross(right, s.ahead)));
}
fn placeOf(pixel: vec2u, t: f32) -> vec3f { return s.eye + sight(vec2f(pixel) + 0.5) * t; }

// 燈稍微偏暖、環境稍微偏冷，石膏才不會死灰
fn warm() -> vec3f { return vec3f(1.03, 0.99, 0.92); }
fn cool() -> vec3f { return vec3f(0.94, 1.0, 1.1) * ROOM; }

// 燈是一片朝向人偶的圓盤；q 是圓盤上的位置（-1～1）
fn lampPoint(q: vec2f) -> vec3f {
  let b = basis(normalize(TARGET - s.light));
  return s.light + (b[0] * q.x + b[1] * q.y) * s.lightSize;
}
/** 燈上某一點照到 p 的亮度，還沒考慮遮擋。亮度依距離校正，所以移動燈不會過曝 */
fn shed(p: vec3f, n: vec3f, bulb: vec3f) -> f32 {
  let to = bulb - p;
  let l = normalize(to);
  let out = -dot(normalize(TARGET - s.light), l);
  return max(dot(n, l), 0.0) * max(out, 0.0) * smoothstep(s.beam.x, s.beam.y, out) * s.near * s.near / dot(to, to);
}
/** 查影子時離開表面多遠：光越斜就離得越遠，三角形的稜角才不會互相擋住，把明暗交界切成鋸齒 */
fn rise(n: vec3f, l: vec3f) -> f32 { return 1.5e-3 + 6e-3 * (1.0 - max(dot(n, l), 0.0)); }
fn scatter(n: vec3f, r: vec2f) -> vec3f {
  let e = disc(r);
  return normalize(basis(n) * vec3f(e, sqrt(max(0.0, 1.0 - dot(e, e)))));
}
/** 從 o 往 d 看過去，經過彈跳後收到多少光 */
fn gather(start: vec3f, toward: vec3f) -> vec3f {
  var o = start;
  var d = toward;
  var light = vec3f(0.0);
  var keep = 1.0;
  for (var b = 1; b < BOUNCES; b++) {
    let spot = seeRough(o, d);
    if (!spot.found) { light += keep * cool(); break; }
    o = spot.p;
    keep *= spot.tone;
    let lamp = lampPoint(disc(unit(vec2u(random(), random()))));
    let e = shed(o, spot.n, lamp);
    if (e > 0.0 && marchGrid(o, normalize(lamp - o), distance(lamp, o)) < 0.0) { light += keep * warm() * e; }
    // 已經很暗的光線隨機提早結束，留下的按機率補回亮度，平均結果不變
    let stay = clamp(1.6 * keep, 0.1, 1.0);
    if (chance() > stay) { break; }
    keep /= stay;
    d = scatter(spot.n, unit(vec2u(random(), random())));
  }
  return light;
}

// ---------- 快速 ----------

fn packNormal(n: vec3f) -> u32 {
  let p = n.xy / (abs(n.x) + abs(n.y) + abs(n.z));
  return pack2x16snorm(select(p, (1.0 - abs(p.yx)) * select(vec2f(-1.0), vec2f(1.0), p >= vec2f(0.0)), n.z < 0.0));
}
fn unpackNormal(v: u32) -> vec3f {
  let p = unpack2x16snorm(v);
  var n = vec3f(p, 1.0 - abs(p.x) - abs(p.y));
  if (n.z < 0.0) { n = vec3f((1.0 - abs(n.yx)) * select(vec2f(-1.0), vec2f(1.0), n.xy >= vec2f(0.0)), n.z); }
  return normalize(n);
}
const RIM = 4u;
const CUTS = 32.0;        // 橫切線的編號存進 16 位元時的範圍
// 最後一格的低 2 位元放影子（0 被擋住、1 照得到、2 背對燈，不列入平均），接著 1 位元是不是邊緣，再上面是看到什麼
fn owner(w: u32) -> i32 { return i32((w >> 4u) & 15u); }
/** 是不是同一個面：同一種東西、方向差不多、前後沒有落差 */
fn same(w: vec4u, t: f32, n: vec3f, who: i32, close: f32) -> bool {
  return owner(w.w) == who && dot(unpackNormal(w.y), n) > close && (who >= FLOOR || abs(bitcast<f32>(w.x) - t) < 0.05);
}

@compute @workgroup_size(8, 8)
fn prime(@builtin(global_invocation_id) id: vec3u) {
  if (any(id.xy >= s.size)) { return; }
  let d = sight(vec2f(id.xy) + 0.5);
  let h = hit(s.eye, d);
  var v = vec4u(bitcast<u32>(-1.0), 0u, 0u, u32(WALL) << 4u);
  if (h.id >= 0) {
    let f = front(h, s.eye + d * h.t, d);
    v = vec4u(bitcast<u32>(h.t), packNormal(f.n), pack2x16snorm(clamp(f.cut / CUTS, vec2f(-1.0), vec2f(1.0))), u32(h.id) << 4u);
  }
  seen[id.y * s.size.x + id.x] = v;
}

const SIDES = array(vec2i(1, 0), vec2i(-1, 0), vec2i(0, 1), vec2i(0, -1));
fn beside(pixel: vec2u, by: vec2i) -> vec4u {
  let q = vec2u(clamp(vec2i(pixel) + by, vec2i(0), vec2i(s.size) - 1));
  return seen[q.y * s.size.x + q.x];
}
// 相鄰 4×4 個像素各查燈上不同的一點，顯示時再平均，等於每個像素查了 16 點，而且沒有雜點
@compute @workgroup_size(8, 8)
fn quick(@builtin(global_invocation_id) id: vec3u) {
  if (any(id.xy >= s.size)) { return; }
  let at = id.y * s.size.x + id.x;
  let v = seen[at];
  let t = bitcast<f32>(v.x);
  if (t < 0.0) { return; }
  let n = unpackNormal(v.y);
  let k = f32(((id.x & 3u) * 5u + (id.y & 3u) * 4u) % 16u);
  let lamp = lampPoint(sqrt((k + 0.5) / 16.0) * vec2f(cos(k * 2.39996), sin(k * 2.39996)));
  var p = placeOf(id.xy, t);
  p += n * rise(n, normalize(lamp - p));
  var shade = 2u;
  if (shed(p, n, lamp) > 0.0) { shade = select(1u, 0u, covered(p, normalize(lamp - p), distance(lamp, p))); }
  // 旁邊是別的面：這個像素的精確結果會混到兩個面，分階時不能拿來平均（見 squint）
  var rim = false;
  for (var i = 0; i < 4; i++) { rim = rim || !same(beside(id.xy, SIDES[i]), t, n, owner(v.w), 0.9); }
  seen[at].w = (v.w & ~7u) | shade | select(0u, RIM, rim);
}

fn softSize() -> vec2u { return (s.size + CELL - 1u) / CELL; }
fn softPixel(c: vec2u) -> vec2u { return min(c * CELL + CELL / 2u, s.size - 1u); }
@compute @workgroup_size(8, 8)
fn bounce(@builtin(global_invocation_id) id: vec3u) {
  let size = softSize();
  if (any(id.xy >= size)) { return; }
  let pixel = softPixel(id.xy);
  let v = seen[pixel.y * s.size.x + pixel.x];
  let t = bitcast<f32>(v.x);
  var light = vec3f(0.0);
  if (t >= 0.0) {
    let n = unpackNormal(v.y);
    let p = placeOf(pixel, t);
    seed = (id.y * size.x + id.x) * 9781u + 1u;    // 每次用同一組亂數，移動燈時不會閃爍
    let offset = vec2u(random(), random());
    for (var i = 0u; i < 12u; i++) { light += gather(lift(p, n), scatter(n, unit(offset + i * STEP[0]))) / 12.0; }
  }
  soft[id.y * size.x + id.x] = vec4f(light, t);
}

// ---------- 精確 ----------

fn trace(pixel: vec2f, i: u32, offset: array<vec2u, 3>) -> vec3f {
  let lamp = lampPoint(disc(unit(offset[1] + i * STEP[1])));
  let d = sight(pixel + unit(offset[0] + i * STEP[0]));
  let h = hit(s.eye, d);
  if (h.id < 0) { return cool(); }
  let at = s.eye + d * h.t;
  let n = front(h, at, d).n;
  var light = vec3f(0.0);
  let l = normalize(lamp - at);
  let o = at + n * rise(n, l);
  let e = shed(o, n, lamp);
  if (e > 0.0 && !covered(o, l, distance(lamp, o))) { light = warm() * e; }
  return albedo(h.id) * (light + gather(lift(at, n), scatter(n, unit(offset[2] + i * STEP[2]))));
}
@compute @workgroup_size(8, 8)
fn refine(@builtin(global_invocation_id) id: vec3u) {
  if (any(id.xy >= s.size)) { return; }
  let at = id.y * s.size.x + id.x;
  seed = at * 9781u + 1u;
  var offset: array<vec2u, 3>;
  for (var k = 0; k < 3; k++) { offset[k] = vec2u(random(), random()); }
  seed ^= (s.start + 1u) * 26699u;
  var total = vec3f(0.0);
  for (var i = 0u; i < s.count; i++) { total += trace(vec2f(id.xy), s.start + i, offset); }
  let before = select(sum[at], vec4f(0.0), s.start == 0u);
  sum[at] = before + vec4f(total, f32(s.count));
}

// ---------- 顯示 ----------

@vertex fn corner(@builtin(vertex_index) i: u32) -> @builtin(position) vec4f {
  return vec4f(f32(i & 1u) * 4.0 - 1.0, f32(i >> 1u) * 4.0 - 1.0, 0.0, 1.0);
}
/** 彈回來的光，由低解析度的結果平均而來；只取同一個面上的，邊緣才不會糊掉 */
fn bounced(pixel: vec2u, p: vec3f, n: vec3f) -> vec3f {
  let size = vec2i(softSize());
  let home = vec2f(pixel) / f32(CELL) - 0.5;
  var back = vec3f(0.0);
  var weight = 0.0;
  for (var y = -2; y <= 3; y++) {
    for (var x = -2; x <= 3; x++) {
      let cell = vec2i(floor(home)) + vec2i(x, y);
      if (any(cell < vec2i(0)) || any(cell >= size)) { continue; }
      let near = softPixel(vec2u(cell));
      let c = seen[near.y * s.size.x + near.x];
      let away = vec2f(cell) - home;
      let q = placeOf(near, bitcast<f32>(c.x));
      let w = exp(-dot(away, away) * 0.22) * (pow(max(dot(unpackNormal(c.y), n), 0.0), 6.0) * exp(-24.0 * abs(dot(q - p, n))) + 1e-4);
      back += soft[cell.y * size.x + cell.x].rgb * w;
      weight += w;
    }
  }
  return back / max(weight, 1e-6);
}
/** 影子也和同一個面上的鄰近像素平均：照得到的、所有的各佔多少 */
fn lamplight(pixel: vec2u, v: vec4u, n: vec3f) -> vec2f {
  var open = 0.0;
  var all = 0.0;
  // 三角形權重剛好讓 16 個取樣點各佔一樣的份量
  for (var y = -3; y <= 3; y++) {
    for (var x = -3; x <= 3; x++) {
      let w = beside(pixel, vec2i(x, y));
      if ((w.w & 3u) == 2u || !same(w, bitcast<f32>(v.x), n, owner(v.w), 0.8)) { continue; }
      let k = f32((4 - abs(x)) * (4 - abs(y))) / 256.0;
      all += k;
      if ((w.w & 3u) == 1u) { open += k; }
    }
  }
  return vec2f(open, all);
}
fn preview(pixel: vec2u) -> vec3f {
  let v = seen[pixel.y * s.size.x + pixel.x];
  let t = bitcast<f32>(v.x);
  if (t < 0.0) { return cool(); }
  let n = unpackNormal(v.y);
  let p = placeOf(pixel, t);
  var e = 0.0;
  for (var k = 0.0; k < 4.0; k += 1.0) { e += 0.25 * shed(p, n, lampPoint(0.7 * vec2f(cos(k * 1.5708 + 0.4), sin(k * 1.5708 + 0.4)))); }
  let light = lamplight(pixel, v, n);
  return albedo(owner(v.w)) * (warm() * e * light.x / max(light.y, 0.25) + bounced(pixel, p, n));
}

/** 替 tones.ts 準備資料，每 4×4 個像素一格。從低位元起：看到什麼 4、燈照的情形 2（同 quick 的 shade）、面向燈的程度 10、彈回來多少 16 */
@compute @workgroup_size(8, 8)
fn measure(@builtin(global_invocation_id) id: vec3u) {
  let size = softSize();
  if (any(id.xy >= size)) { return; }
  let pixel = softPixel(id.xy);
  let v = seen[pixel.y * s.size.x + pixel.x];
  let t = bitcast<f32>(v.x);
  var cell = 63u;
  if (t >= 0.0) {
    let who = owner(v.w);
    var count: array<u32, 4>;
    for (var k = 0u; k < 16u; k++) {
      let q = min(id.xy * CELL + vec2u(k & 3u, k >> 2u), s.size - 1u);
      let w = seen[q.y * s.size.x + q.x].w;
      if (owner(w) == who) { count[w & 3u]++; }
    }
    var how = 0u;
    for (var k = 1u; k < 4u; k++) { if (count[k] > count[how]) { how = k; } }
    let n = unpackNormal(v.y);
    let p = placeOf(pixel, t);
    let facing = dot(n, normalize(s.light - p));
    if (how == 0u && facing < 0.12 && who < FLOOR) { how = 2u; }     // 光擦過去、被自己的起伏擋住，算是背光
    else if (how == 2u && facing > 0.05) { how = 3u; }            // 不是背光，是在照射範圍外
    let back = dot(bounced(pixel, p, n), vec3f(0.2126, 0.7152, 0.0722));
    // 面向燈的程度不管遠近，同一個平面才會是同一調
    let toward = max(dot(n, normalize(s.light - TARGET)), 0.0);
    cell = u32(who) | (how << 4u) | (u32(toward * 1023.0) << 6u) | (u32(min(back, 1.0) * 65535.0) << 16u);
  }
  raw[id.y * size.x + id.x] = cell;
}
fn dye(zone: i32, gray: f32) -> vec3f { return mix(vec3f(gray), HUES[zone - 1] * (0.55 + 0.45 * gray), 0.7); }
/** 五大調的顏色 */
fn tint(pixel: vec2u, gray: f32) -> vec3f {
  let size = vec2i(softSize());
  let v = seen[pixel.y * s.size.x + pixel.x];
  let who = owner(v.w);
  if (who >= FLOOR) {      // 地板和牆只有投影，直接看影子，邊緣才細緻
    let light = lamplight(pixel, v, unpackNormal(v.y));
    return mix(vec3f(gray), dye(5, gray), smoothstep(0.42, 0.58, (light.y - light.x) / max(light.y, 1e-3)) * step(0.0, bitcast<f32>(v.x)));
  }
  // 人身上由每一格投票，交界才會是平順的曲線
  let home = vec2f(pixel) / f32(CELL) - 0.5;
  var vote: array<f32, 7>;
  for (var y = -2; y <= 3; y++) {
    for (var x = -2; x <= 3; x++) {
      let c = clamp(vec2i(floor(home)) + vec2i(x, y), vec2i(0), size - 1);
      let near = softPixel(vec2u(c));
      if (owner(seen[near.y * s.size.x + near.x].w) != who) { continue; }
      let away = vec2f(c) - home;
      vote[zones[c.y * size.x + c.x] & 7u] += exp(-dot(away, away) * 0.3);
    }
  }
  var color = vec3f(0.0);
  var all = 1e-9;
  for (var k = 0; k < 7; k++) {
    let w = pow(vote[k], 9.0);
    if (k == 0) { color += w * vec3f(gray); } else { color += w * dye(k, gray); }
    all += w;
  }
  return color / all;
}
/** 分階用：把同一個面上的鄰近像素平均，像瞇眼看一樣去掉細節，交界處也不會有雜點 */
fn squint(pixel: vec2u) -> vec3f {
  let v = seen[pixel.y * s.size.x + pixel.x];
  let n = unpackNormal(v.y);
  let last = vec2i(s.size) - 1;
  var total = vec4f(0.0);
  for (var y = -3; y <= 3; y++) {
    for (var x = -3; x <= 3; x++) {
      if (x * x + y * y > 10) { continue; }
      let q = vec2u(clamp(vec2i(pixel) + vec2i(x, y) * 2, vec2i(0), last));
      let at = q.y * s.size.x + q.x;
      if ((seen[at].w & RIM) > 0u || !same(seen[at], bitcast<f32>(v.x), n, owner(v.w), 0.9)) { continue; }
      total += sum[at];
    }
  }
  if (total.a == 0.0) { total = sum[pixel.y * s.size.x + pixel.x]; }     // 手指這類很細的地方
  return total.rgb / total.a;
}
/** 剪影：這個像素有多少是人。和旁邊的像素平均，邊緣才不會有鋸齒 */
fn shape(pixel: vec2u) -> f32 {
  var all = 0.0;
  for (var y = -1; y <= 1; y++) {
    for (var x = -1; x <= 1; x++) { if (owner(beside(pixel, vec2i(x, y)).w) < FLOOR) { all += f32((2 - abs(x)) * (2 - abs(y))) / 16.0; } }
  }
  return all;
}
/** 橫切線：編號剛好是整數的地方畫一條，中線畫在正中央。和左右上下比，算出離線有幾個像素遠 */
fn contour(pixel: vec2u) -> f32 {
  let v = seen[pixel.y * s.size.x + pixel.x];
  if (owner(v.w) != BODY) { return 0.0; }
  let c = unpack2x16snorm(v.z) * CUTS;
  var step = array(vec2f(9.0), vec2f(9.0));
  for (var i = 0; i < 4; i++) {
    let w = beside(pixel, SIDES[i]);
    if (owner(w.w) == BODY) { step[i / 2] = min(step[i / 2], abs(unpack2x16snorm(w.z) * CUTS - c)); }
  }
  let slope = max(sqrt(step[0] * step[0] + step[1] * step[1]), vec2f(1e-4));
  let ring = select(0.0, 1.0 - smoothstep(0.5, 1.3, abs(c.x - round(c.x)) / slope.x), slope.x < 0.45);
  let middle = select(0.0, 1.0 - smoothstep(0.7, 1.5, abs(c.y) / slope.y), slope.y < 0.45);
  return max(ring, middle);
}

@fragment fn show(@builtin(position) at: vec4f) -> @location(0) vec4f {
  let pixel = vec2u(at.xy);
  // 和紙上練習負空間一樣：空隙塗黑，人留白
  if (s.levels == 1u) { return vec4f(vec3f(mix(0.13, 0.88, shape(pixel))), 1.0); }
  let sure = smoothstep(6.0, 60.0, f32(s.start + s.count));          // 精確結果夠乾淨了才淡入
  var x = vec3f(0.0);
  if (sure > 0.0) {
    if (s.levels > 0u) { x = squint(pixel); } else {
      let v = sum[pixel.y * s.size.x + pixel.x];
      x = v.rgb / v.a;
    }
  }
  if (sure < 1.0) { x = mix(preview(pixel), x, sure); }
  // 只壓縮快要過曝的部分，其餘亮度不動，明暗關係才可信
  x = select(x, 0.8 + 0.2 * (1.0 - exp((0.8 - x) / 0.2)), x > vec3f(0.8));
  if (s.levels > 0u || s.tones == 2u) { x = vec3f(dot(x, vec3f(0.2126, 0.7152, 0.0722))); }
  x = select(1.055 * pow(x, vec3f(1.0 / 2.4)) - 0.055, 12.92 * x, x < vec3f(0.0031308));
  if (s.levels > 0u) {
    // 依看起來的亮度平均切成幾段，每段只用中間那個灰；交界處柔化一個像素，才不會有鋸齒
    let n = f32(s.levels);
    let v = min(x.r, 0.999) * n;
    let edge = clamp(fwidth(v), 0.01, 0.5);
    x = vec3f((floor(v) + smoothstep(1.0 - edge, 1.0, fract(v)) + 0.5) / n);
  }
  if (s.tones == 2u) { x = tint(pixel, x.r); }
  // 亮的地方畫深線，暗的地方畫淺線
  if (s.lines == 1u) { let g = dot(x, vec3f(0.333)); x = mix(x, select(x + 0.22, x * 0.42, g > 0.3), 0.85 * contour(pixel)); }
  // 加上不到一階的雜訊，平滑的背景才不會出現一圈一圈的色階
  let dither = fract(52.9829189 * fract(dot(at.xy, vec2f(0.06711056, 0.00583715)))) - 0.5;
  return vec4f(x + dither / 255.0, 1.0);
}
