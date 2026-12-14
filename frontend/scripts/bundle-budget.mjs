import { gzipSync } from "node:zlib"

// Sum independently compressed HTTP resources. Count shared chunks only once.
export function measure(manifest, read) {
  const initial = new Set()
  const visited = new Set()
  function visit(key) {
    if (visited.has(key)) return
    visited.add(key)
    const chunk = manifest[key]
    if (!chunk?.file) throw new Error("Missing Vite entry or chunk: " + key)
    initial.add(chunk.file)
    for (const css of chunk.css ?? []) initial.add(css)
    for (const dependency of chunk.imports ?? []) visit(dependency)
  }
  visit("index.html")
  const sizes = { initialJS: 0, initialCSS: 0, allJS: 0 }
  const files = new Set(Object.values(manifest).map((chunk) => chunk.file))
  for (const file of new Set([...initial, ...files])) {
    if (!/\.(?:js|css)$/.test(file)) continue
    const bytes = gzipSync(read(file)).length
    const js = file.endsWith(".js")
    if (js) sizes.allJS += bytes
    if (initial.has(file)) sizes[js ? "initialJS" : "initialCSS"] += bytes
  }
  if (!sizes.initialJS || !sizes.initialCSS)
    throw new Error("Incomplete production build")
  return sizes
}

export const budgets = { initialJS: 155000, initialCSS: 16000, allJS: 260000 }

export function overBudget(sizes) {
  return Object.keys(budgets).filter((key) => sizes[key] > budgets[key])
}
