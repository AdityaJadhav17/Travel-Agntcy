import assert from "node:assert/strict"
import test from "node:test"
import { gzipSync } from "node:zlib"
import { budgets, measure, overBudget } from "./bundle-budget.mjs"

test("static imports count once and lazy code only counts toward total JS", () => {
  const manifest = {
    "index.html": {
      file: "app.js",
      imports: ["vendor", "shared"],
      css: ["app.css"],
      dynamicImports: ["graph"],
    },
    vendor: { file: "vendor.js", imports: ["shared"], css: ["app.css"] },
    shared: { file: "shared.js" },
    graph: { file: "graph.js", css: ["graph.css"] },
  }
  const bytes = gzipSync("payload").length
  assert.deepEqual(
    measure(manifest, () => "payload"),
    {
      initialJS: 3 * bytes,
      initialCSS: bytes,
      allJS: 4 * bytes,
    },
  )
  assert.throws(() => measure({}, () => ""), /Missing Vite/)
})

test("each limit fails independently even for a one-byte regression", () => {
  assert.deepEqual(overBudget(budgets), [])
  for (const [key, bytes] of Object.entries(budgets)) {
    assert.deepEqual(overBudget({ ...budgets, [key]: bytes + 1 }), [key])
  }
})
