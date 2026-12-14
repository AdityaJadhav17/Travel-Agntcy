import assert from "node:assert/strict"
import test from "node:test"
import { verifyAudit } from "./audit-dependencies.mjs"

const clean = {
  auditReportVersion: 2,
  vulnerabilities: {},
  metadata: { vulnerabilities: { total: 0 } },
}

test("only successful and complete clean reports pass", () => {
  verifyAudit(clean, 0)
  for (const status of [1, null]) {
    assert.throws(() => verifyAudit(clean, status), /command failed/)
  }
  for (const report of [
    null,
    {},
    { ...clean, error: "registry unavailable" },
    { ...clean, vulnerabilities: [] },
    { ...clean, vulnerabilities: { vite: {} } },
    { ...clean, metadata: {} },
  ]) {
    assert.throws(() => verifyAudit(report, 0), /complete report/)
  }
})

test("even development findings and previously exempt packages fail", () => {
  const report = {
    ...clean,
    vulnerabilities: { picomatch: { nodes: ["node_modules/picomatch"] } },
    metadata: { vulnerabilities: { total: 1 } },
  }
  for (const status of [0, 1]) {
    assert.throws(() => verifyAudit(report, status), /found vulnerabilities/)
  }
})
