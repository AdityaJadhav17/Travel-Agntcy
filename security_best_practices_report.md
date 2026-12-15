# Travel application security and privacy review

14 December 2026 · Local single-owner deployment

## Executive summary

Keep this release restricted to its trusted single-owner environment. The Python dependency gate failed on four advisories for a transitive dependency. The npm audit passed. The new application telemetry records counts and durations and excludes prompt content. Existing local history, third-party processing, and operational logs still need a retention policy before deployment for other users.

Scope included FastAPI admission controls, the frontend and its stored data, outbound model and inventory requests, Docker and nginx settings, service transports, SQLite, CI dependency records and existing regression tests. This was a defensive source and configuration review plus tests using synthetic data. External infrastructure, deployed network controls, provider-side retention and historical logs were outside the review. Priorities reflect impact on this project, not external severity ratings.

## High priority

### 01 · Python dependency gate remains blocked

The locked export lists orjson 3.12.0 via langgraph-sdk and langsmith. The project audit reported PYSEC-2026-4403, PYSEC-2026-4404, PYSEC-2026-4405 and PYSEC-2026-4406. The scanner provided no fixed versions. The [PyPI release metadata](https://pypi.org/pypi/orjson/json) also listed all four for 3.13.0 at review time. These are package findings. Application-level impact has not been established.

Keep the [audit policy](scripts/ci/audit_policy.py) and empty exception list. Recheck for an upstream fix before release, refresh the lock with a compatible patched release and rerun the export and audit. Do not assume upgrading to 3.13.0 clears this gate. The npm audit of frontend production and development dependencies returned zero findings at review time.

### 02 · One owner per deployment

The [security middleware](agents/supervisors/travel/security.py#L202) and [store](agents/supervisors/travel/conversations.py#L81) share a single owner. All authorized sessions access the same collection of conversations. Multiple unrelated users would lack separate data ownership. Keep UI and API on their [loopback bindings](docker-compose.yaml#L157). Require per-account data isolation and shared quota enforcement before a hosted multi-user rollout.

The local defaults use explicit cookie origins, HttpOnly sessions, request-size limits, limited login attempts, two active prompts, a per-minute limit and persistent daily quota. HTTPS deployments should use the existing secure-cookie configuration. The load tests use the isolated fixture stack with these protections disabled. Their concurrency results do not change the local owner's quota.

### 03 · Historical credential remediation

The November review below recorded a previously committed Identity credential. Rotation status was not available in this checkout. Verify revocation with the owner and replace the credential if still active. Do not copy it into issues or logs.

## Medium priority

### 04 · Travel data retention and shared devices

The browser persists [history](frontend/src/hooks/useTripHistory.ts#L12) and [saved itineraries](frontend/src/stores/savedFlights.ts#L160) in local storage. [SQLite](agents/supervisors/travel/conversations.py#L81) persists conversations and replay responses. Signing out expires the session cookie. It does not erase those records. Use a private device profile, restrict volume and backup access, and define retention, deletion and recovery policy before shared use. Provide a clear-on-device option separately from server deletion. See [OWASP browser storage guidance](https://cheatsheetseries.owasp.org/cheatsheets/HTML5_Security_Cheat_Sheet.html).

### 05 · Operational logs and external processing

The previous graph and service logs included request text, extracted travel details and provider output fragments. The changes remove these payloads from ordinary travel search logging, reduce exception output and restrict the [model usage callback](common/travel_usage.py#L18) to numeric counters, controlled roles, outcomes and opaque request IDs. This does not sanitize historical logs, third-party diagnostics or optional traces. Limit access to log exports and expire previous records in accordance with retention requirements. Review any tracing changes separately. See [OWASP logging guidance](https://cheatsheetseries.owasp.org/cheatsheets/Logging_Cheat_Sheet.html).

The model receives travel context, which may include previous turns. Travel providers receive the requested itinerary and party parameters. Use synthetic data for benchmarks. Before inviting others, publish a data-flow notice and verify the providers' retention terms. The [inventory cache](agents/travel/search_cache.py#L29) is process-local and expires reuse after 30 seconds by default. Expired bytes can stay in memory until another request or shutdown. Set TRAVEL_SEARCH_CACHE_SECONDS=0 to disable reuse. No model replies or conversation histories are cached there.

### 06 · Service boundaries

The [parallel agent path](agents/supervisors/travel/graph/tools.py#L84) uses only the fixed hotel and activity cards on the private Docker network. Identity-enabled deployments retain the existing transport. The private service ports are not published to the host in the normal stack. Keep that network restricted to trusted services. The supervisor currently inherits the project environment file. Narrow it to explicitly required settings before expanding the deployment.

## Additional protections and verification

- [nginx](docker/nginx.conf#L6) now adds no-referrer, content-type protection and restrictions on framing, base URLs and embedded objects. This is a partial CSP. A broader script and connection allowlist needs separate compatibility testing.
- The [Markdown renderer](frontend/src/components/Chat/TravelResponseCard.tsx#L1146) skips embedded HTML and remote Markdown images. Ordinary links remain user-directed.
- The source review found only the environment example among tracked environment files. Local credentials and generated benchmark logs were excluded from Git. This is not a certification of historical secret hygiene.
- Validation covers the existing security and privacy tests, cancellation, identity transport selection, response correlation, cache ownership, saved-fare refresh and telemetry redaction. See [local controls](docs/local-security.md) and [measurement instructions](docs/measuring-latency.md).

---

# PR and security remediation, 2026-11-07

The combined branch addresses all six open dependency PRs, fixes both dependency
audit failures, and hardens the development stack's network defaults. The
previously embedded Identity API key was removed from current source. Revoke and
rotate it if it is still active, since it remains in Git history.

## PR resolution

All six PRs were mergeable with no submitted reviews or inline comments when
checked. The [main CI run](https://github.com/AdityaJadhav17/Travel-Agntcy/actions/runs/41500846602)
failed both dependency audits. The individual PR runs also failed one or both
audits; #48 additionally failed the Playwright package/image version guard.

| PR | Included update |
| --- | --- |
| [#44](https://github.com/AdityaJadhav17/Travel-Agntcy/pull/44) | TypeScript ESLint parser and plugin 8.72.1, with their matching dependencies. |
| [#45](https://github.com/AdityaJadhav17/Travel-Agntcy/pull/45) | PostCSS 8.5.32. |
| [#47](https://github.com/AdityaJadhav17/Travel-Agntcy/pull/47) | Axios 1.21.0. |
| [#48](https://github.com/AdityaJadhav17/Travel-Agntcy/pull/48) | Playwright Docker image and exact test package both 1.65.0. |
| [#49](https://github.com/AdityaJadhav17/Travel-Agntcy/pull/49) | Vite React plugin 6.2.1, with the current Vite 8 and TypeScript compatibility setup. |
| [#50](https://github.com/AdityaJadhav17/Travel-Agntcy/pull/50) | Lucide React's requested `^1.67.0` range, resolved to 1.70.0. |

## High priority

1. **Hard-coded Identity API key fallback (credential exposure).**
   The previous `config/config.py:74` embedded an API key fallback in source.
   It was unused by the application and has been removed. No request was sent
   using that key, so its current validity and permissions are unknown.
   If live, revoke it at the provider and issue a replacement through secret
   configuration. Removing a value from the current tree cannot revoke it.
2. **Unauthenticated development services published to all host interfaces.**
   The API accepts prompts and conversation deletions by UUID
   (`agents/supervisors/travel/main.py:150`, `:186`). The local Compose file
   published the API, agents, brokers and diagnostics without a host IP.
   A peer with network access could call services directly, consume provider
   quota, or access development infrastructure. All 21 host port bindings
   now use IPv4 loopback (`docker-compose.yaml:45`, `:151`, `:182` and
   subsequent port blocks). Native agent HTTP listeners also default to
   loopback; their production images explicitly listen inside the container.
3. **Vulnerable locked packages.**
   The Python audit found 14 advisories across LangGraph SDK, LiteLLM, msgpack,
   pyasn1, and pypdf. The patched lock uses 0.4.14, 1.102.2, 1.2.4, 0.6.5, and
   6.21.4, respectively. The npm audit also flagged
   [follow-redirects](https://github.com/advisories/GHSA-mrwp-f3q8-3g9p)
   for credential forwarding; the lock now uses 1.16.2.

## Medium priority

4. **Wildcard browser access with credentials.**
   The API middleware at `agents/supervisors/travel/main.py:59` allowed all
   origins, methods, and headers with credentials enabled. Browser requests
   now use an explicit origin allowlist, only GET/POST/DELETE, and no
   cross-origin credentials. The default permits the local UI. Deployments
   with another browser origin set `TRAVEL_ALLOWED_ORIGINS`. The regression
   test checks both accepted local preflight and denied untrusted origins.
   See [FastAPI's CORS documentation](https://fastapi.tiangolo.com/tutorial/cors/).
5. **Lint tooling vulnerable to glob amplification.**
   [The minimatch advisory](https://github.com/advisories/GHSA-g3hv-75wg-m249)
   affects the version shared by ESLint and TypeScript ESLint. Their current
   published dependencies still request vulnerable major versions, so the
   manifest pins a temporary override to 11.0.1. Clean install, peer checks,
   and the full lint run verify the combination. Remove the override once
   all consumers depend on a patched version directly.

## Validation and deployment boundary

The dependency audits pass on Windows and Linux without ignored findings or
exception changes. Frontend lint, formatting, TypeScript, and build checks
pass on both. Ruff and 162 Python tests pass on Linux with 96.57% targeted
branch-inclusive coverage. All 30 Chromium and Firefox tests pass, and all
five production images build. The redacted current-source credential scan,
workflow and Helm lint, source hygiene, and Playwright version guard pass.
Conversations survive an API restart, and the deterministic evaluation passes
10/10 scenarios with zero failed checks.
Logs and reports are under `.runtime/nov07-*` and `.runtime/ci/nov07-*`.

This is a local-stack source and dependency review. CORS and loopback binding
do not provide user authentication or conversation ownership. A public
deployment needs both before exposing the travel API or broker. The audits
cover the Python runtime/CI and npm production/development dependency sets.
Optional Python extras, container OS packages, and live infrastructure were
outside this review.

Changes are uncommitted on `codex/pr-security-nov07`, based on main at
`a1a6e5f4ee9f6db99622217097b9b8da3b43e0c9`. Commit and push the combined
update, and verify GitHub CI before merging. The original six PRs remain open
and can be closed as superseded after the combined fix merges.
