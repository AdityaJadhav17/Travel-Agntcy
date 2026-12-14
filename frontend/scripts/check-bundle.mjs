import { readFileSync } from "node:fs"
import { budgets, measure, overBudget } from "./bundle-budget.mjs"

const read = (file) => readFileSync("dist/" + file)
const sizes = measure(JSON.parse(read(".vite/manifest.json")), read)
for (const [key, limit] of Object.entries(budgets)) {
  console.log(key, sizes[key], "/", limit, "gzip bytes")
}
const failures = overBudget(sizes)
if (failures.length)
  throw new Error("Bundle budget exceeded: " + failures.join(", "))
