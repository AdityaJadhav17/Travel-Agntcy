"""Inspect effective Compose settings in memory. Never print resolved secrets."""
import json
import subprocess


def issues(services):
    for name, service in services.items():
        if any(p.get("host_ip") not in ("127.0.0.1", "::1") for p in service.get("ports", [])):
            yield f"{name} publishes beyond loopback"
        if service.get("network_mode") == "host":
            yield f"{name} uses host networking"
    for name in ("flight-agent", "hotel-agent", "activity-agent", "nats"):
        if name not in services or services[name].get("ports"):
            yield f"{name} must be present and internal"
    env = services["travel-supervisor"]["environment"]
    if env.get("TRAVEL_SECURITY_ENABLED") != "true":
        yield "Enable travel security"
    if len((env.get("TRAVEL_ACCESS_KEY") or "").strip()) < 24:
        yield "Configure a strong app unlock key with scripts/setup_local_access.py"
    if env.get("IDENTITY_AUTH_ENABLED", "false").lower() != "false":
        if (env.get("IDENTITY_SERVICE_API_KEY") or "").strip() in ("", "xxx", "dummy_api_key"):
            yield "Set the supervisor Identity credential before enabling Identity"
    if "grafana" in services:
        grafana = services["grafana"]["environment"]
        if grafana.get("GF_AUTH_ANONYMOUS_ENABLED") != "false":
            yield "Disable anonymous Grafana access"
        if (grafana.get("GF_SECURITY_ADMIN_PASSWORD") or "").strip() in ("", "admin"):
            yield "Configure GRAFANA_ADMIN_PASSWORD for observability"


if __name__ == "__main__":
    config = subprocess.run(["docker", "compose", "config", "--format", "json"],
                            capture_output=True, check=False)
    if config.returncode:
        raise SystemExit("Compose configuration failed. Validate with docker compose config --quiet.")
    findings = list(issues(json.loads(config.stdout)["services"]))
    if findings:
        raise SystemExit("\n".join(findings))
    print("Local binding and access configuration passed. Credential validity and revocation are unverified.")
