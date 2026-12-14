import { spawnSync } from "node:child_process"
import { writeFileSync } from "node:fs"

export function verifyAudit(report, status) {
  const findings = report?.vulnerabilities
  if (
    report?.error ||
    report?.auditReportVersion !== 2 ||
    !findings ||
    typeof findings !== "object" ||
    Array.isArray(findings) ||
    report.metadata?.vulnerabilities?.total !== Object.keys(findings).length
  ) {
    throw new Error("npm audit did not return a complete report")
  }
  if (Object.keys(findings).length) {
    throw new Error("npm audit found vulnerabilities")
  }
  if (status !== 0) throw new Error("npm audit command failed")
}

if (process.argv[2]) {
  const npm = spawnSync("npm", ["audit", "--audit-level=low", "--json"], {
    encoding: "utf8",
  })
  writeFileSync(process.argv[2], npm.stdout ?? "")
  if (npm.stderr) process.stderr.write(npm.stderr)
  try {
    if (npm.error) throw npm.error
    verifyAudit(JSON.parse(npm.stdout), npm.status)
    console.log("npm audit passed")
  } catch (error) {
    console.error(error.message)
    process.exitCode = 1
  }
}
