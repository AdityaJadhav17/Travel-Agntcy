"""Generate an offline report from a bounded window of travel logs."""
import argparse
from html import escape
import json
from pathlib import Path
import sys

if __package__:
    from .summarize_travel_timings import summarize
    from .travel_costs import estimate
else:
    from summarize_travel_timings import summarize
    from travel_costs import estimate


def comparison(before, after):
    def index(path):
        rows = (json.loads(line) for line in path.read_text(encoding="utf-8-sig").splitlines())
        return {(int(r["users"]), r["dates"]): r for r in rows}

    old, new = index(before), index(after)
    if old.keys() != new.keys():
        raise ValueError("Mismatched load scenarios")
    rows = ""
    for (users, dates), r in new.items():
        previous = old[users, dates]
        if any(x["completed"] != users for x in (r, previous)):
            raise ValueError("Incomplete run")
        a, b = float(previous["done"][1]), float(r["done"][1])
        rows += f"""<tr><th>{users} · {escape(dates)}</th><td>{a:,.0f}</td><td>{b:,.0f}</td>
        <td>{(b/a-1):+.1%}</td><td>{float(r["done"][2]):,.0f}</td></tr>"""
    return f"""<h2>Concurrent searches</h2><p>Completion time in milliseconds by user count and dates.
    Negative changes mean faster searches.</p><article tabindex="0" aria-label="Load comparison">
    <table><thead><tr><th>Users · dates</th><th>Before</th><th>After</th><th>Median Δ</th><th>New p95</th>
    </tr></thead><tbody>{rows}</tbody></table></article>"""


def render(lines, rates, title, load=""):
    lines = list(lines)
    rows = sorted((r for r in summarize(lines) if r["unit"] == "ms"),
                  key=lambda r: r["p95"] or 0, reverse=True)
    spend = estimate(lines, rates)
    events, models = spend["events"], spend["models"]
    total = spend["estimated_usd"]
    amount = f"${total:,.6f}" if total is not None else "Unavailable"
    requests = [r for r in rows if r["metric"] in ("stream", "response")]
    stats = [
        ("Completed requests", sum(r["samples"] for r in requests)),
        ("Unsuccessful requests", sum(r["unsuccessful"] for r in requests)),
        ("Provider attempts", events.get("provider_attempts", 0)),
        ("Estimated spend", amount),
    ]
    cards = "".join(f"<div>{label}<strong>{value}</strong></div>" for label, value in stats)
    maximum = max([1] + [r["p95"] or 0 for r in rows])

    def ms(value):
        return "—" if value is None else f"{value:,.2f}"

    bars = ""
    for r in rows:
        mid, tail = r["median"], r["p95"]
        bars += f"""<tr><th>{r['metric'].replace('_', ' ').capitalize()}</th>
        <td class="plot"><div style="width:{100*(tail or 0)/maximum:.3f}%"><i style="width:{100*(mid or 0)/(tail or 1):.3f}%"></i></div></td>
        <td>{ms(mid)}</td><td>{ms(tail)}</td><td>{r['samples']}</td><td>{r['unsuccessful']}</td></tr>"""
    fields = ["calls", "uncached_input", "cached_input", "output", "missing_usage"]
    tokens = "".join(f"<tr><th>{role.title()}</th>" + "".join(
        f"<td>{int(data.get(key, 0)):,}</td>" for key in fields) + "</tr>"
        for role, data in sorted(models.items()))
    missing = ", ".join(spend["missing_rates"])
    note = f"Missing rates · {missing}" if missing else "Estimates use supplied prices and recorded usage."
    if any(m.get("missing_usage") for m in models.values()):
        note += " Missing usage prevents a total."
    return f"""<!doctype html>
<html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'">
<title>Travel · Operations</title>
<style>
*{{box-sizing:border-box}}body{{background:#f5f5ef;color:#152e30;margin:0 auto;max-width:1100px;
padding:4vw;font:15px/1.5 system-ui;font-variant-numeric:tabular-nums}}
header{{border-top:4px solid;padding-top:14px;color:#17655d;font-weight:650;letter-spacing:.13em}}
h1{{font:normal clamp(32px,5vw,58px)/1.1 Georgia;margin:30px 0 10px}}
section{{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(190px,100%),1fr));background:#103938;
color:#d1e6de;border-radius:12px;padding:22px;gap:16px;margin:30px 0}}
strong{{display:block;font-size:25px;color:white}}h2{{margin:36px 0 4px;font-weight:550}}
p{{color:#445b5b;overflow-wrap:anywhere}}article{{overflow:auto}}table{{width:100%;border-collapse:collapse;
text-align:right;white-space:nowrap;font-size:14px}}th,td{{padding:10px 6px;border-bottom:1px solid #ccd6cf}}
th:first-child{{text-align:left}}.plot{{width:42%;min-width:125px}}.plot div,i{{background:#b3d9ce;
height:11px;border-radius:2px}}i{{display:block;background:#117668}}
@media(max-width:700px){{.plot{{display:none}}th,td{{font-size:12px;padding:9px 4px}}}}
</style><header>TRAVEL / OPERATIONS</header>
<h1>Search performance</h1><p>{escape(title)}</p><section>{cards}</section>{load}
<h2>Latency</h2><p>Median in dark teal and 95th percentile in light teal, in milliseconds.
Times include successful samples only. Stages may overlap.</p>
<article tabindex="0" aria-label="Latency table"><table><thead><tr><th>Stage</th><th class="plot"></th>
<th>Median</th><th>p95</th><th>Samples</th><th>Failed</th></tr></thead><tbody>{bars}</tbody></table></article>
<h2>Provider usage</h2><p>{events.get('provider_cache_hit',0)} cache hits ·
{events.get('provider_cache_join',0)} joined lookups · {events.get('provider_unsuccessful',0)} unsuccessful attempts</p>
<h2>Model usage and spend</h2><p>{note}</p>
<article tabindex="0" aria-label="Token counts"><table><thead><tr><th>Role</th><th>Calls</th><th>Input</th>
<th>Cached input</th><th>Output</th><th>Missing usage</th></tr></thead><tbody>{tokens}</tbody></table></article>
<p>Input excludes cached tokens. No model rows means no usage records were supplied.</p></html>"""


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--rates", type=argparse.FileType("r", encoding="utf8"))
    parser.add_argument("--output", required=True, type=Path)
    parser.add_argument("--title", default="Local service log snapshot")
    parser.add_argument("--compare", nargs=2, type=Path, metavar=("BEFORE", "AFTER"))
    args = parser.parse_args()
    html = render(sys.stdin, json.load(args.rates) if args.rates else {}, args.title,
                  comparison(*args.compare) if args.compare else "")
    args.output.write_text(html, encoding="utf8")
