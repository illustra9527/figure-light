// 包圍盒樹：每次沿著最划算的方向切成兩半，直到每盒只剩一個三角形
export function tree({ points, faces }) {
  const box = (l) => { const b = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity]; for (const t of l) for (const i of faces[t]) for (let k = 0; k < 3; k++) { b[k] = Math.min(b[k], points[i][k]); b[k + 3] = Math.max(b[k + 3], points[i][k]) } return b }
  const area = (b) => { const [x, y, z] = [b[3] - b[0], b[4] - b[1], b[5] - b[2]]; return x * y + y * z + z * x }
  const middle = faces.map((f) => [0, 1, 2].map((k) => f.reduce((s, i) => s + points[i][k], 0))), nodes = [null], order = []
  const build = (n, l) => {
    if (l.length === 1) { nodes[n] = 32768 + order.length; order.push(l[0]); return }
    let best = [Infinity]
    for (let k = 0; k < 3; k++) {
      const sorted = [...l].sort((p, q) => middle[p][k] - middle[q][k])
      for (let s = 1; s < 12; s++) {
        const cut = Math.round(l.length * s / 12)
        if (!cut || cut === l.length) continue
        const a = sorted.slice(0, cut), b = sorted.slice(cut), cost = area(box(a)) * a.length + area(box(b)) * b.length
        if (cost < best[0]) best = [cost, a, b]
      }
    }
    const child = nodes.length
    nodes[n] = child; nodes.push(null, null)
    build(child, best[1]); build(child + 1, best[2])
  }
  build(0, faces.map((_, i) => i))
  return { nodes, faces: order.map((i) => faces[i]) }
}
