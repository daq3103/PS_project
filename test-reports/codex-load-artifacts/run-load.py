"""Guard each load stage; all HTTP >=400 (including 429) count as errors."""

import json
import math
import pathlib
import subprocess
import time

D = pathlib.Path(__file__).resolve().parent


def docker(*args):
    return subprocess.check_output(["docker", *args], text=True)


def states():
    rows = json.loads(docker("inspect", *names))
    return {
        r["Name"].lstrip("/"): {
            "restart": r["RestartCount"],
            "oom": r["State"]["OOMKilled"],
            "running": r["State"]["Running"],
        }
        for r in rows
    }


def cpu():
    a = list(map(int, pathlib.Path("/proc/stat").read_text().splitlines()[0].split()[1:9]))
    return sum(a), a[3] + a[4]


def ram():
    m = {
        line.split(":")[0]: int(line.split()[1])
        for line in pathlib.Path("/proc/meminfo").read_text().splitlines()
    }
    return 100 * (1 - m["MemAvailable"] / m["MemTotal"])


def percentile(a):
    return sorted(a)[max(0, math.ceil(len(a) * 0.95) - 1)] if a else 0


names = docker("ps", "-q").splitlines()
# Use canonical container names for readable stats and baseline.
names = [r["Name"].lstrip("/") for r in json.loads(docker("inspect", *names))]
baseline = states()
(D / "baseline.json").write_text(json.dumps(baseline, indent=2))
results = json.loads((D / "load-results.json").read_text()) if (D / "load-results.json").exists() else []
if any(row["stop_reason"] for row in results):
    raise RuntimeError("Previous load hit a stop condition; archive/review before running again")
for vus in [100, 300, 500, 1000]:
    if any(row["vus"] == vus and not row["stop_reason"] for row in results):
        continue
    out = D / f"load-{vus}.jsonl"
    summary = D / f"load-{vus}-summary.json"
    for path in [out, summary]:
        path.touch()
        path.chmod(0o666)
    log = (D / f"load-{vus}.log").open("w")
    run = str(int(time.time()))
    cmd = [
        "docker",
        "run",
        "--rm",
        "--name",
        "codex_load_k6",
        "--cpus=2",
        "--memory=1g",
        "--network",
        "codex_load_net",
        "--ip",
        "10.253.247.2",
        "-e",
        f"VUS={vus}",
        "-e",
        f"RUN={run}",
        "-v",
        f"{D}:/scripts",
        "grafana/k6",
        "run",
        "--quiet",
        "--out",
        f"json=/scripts/{out.name}",
        "--summary-export",
        f"/scripts/{summary.name}",
        "/scripts/load.js",
    ]
    prev = cpu()
    start = time.monotonic()
    offset = 0
    partial = ""
    durations = []
    error_values = []
    codes = {}
    reason = None
    process = subprocess.Popen(cmd, stdout=log, stderr=log)

    def parse(out=out, durations=durations, error_values=error_values, codes=codes):
        global offset, partial
        with out.open() as f:
            f.seek(offset)
            data = f.read()
            offset = f.tell()
        lines = (partial + data).split("\n")
        partial = lines.pop()
        window = []
        errs = []
        for line in lines:
            try:
                r = json.loads(line)
            except ValueError:
                continue
            if r.get("type") != "Point":
                continue
            d = r["data"]
            metric = r["metric"]
            if metric == "http_req_duration":
                window.append(d["value"])
                durations.append(d["value"])
            if metric == "operation_errors":
                errs.append(d["value"])
                error_values.append(d["value"])
            if metric == "statuses":
                key = d["tags"]["endpoint"] + ":" + d["tags"]["code"]
                codes[key] = codes.get(key, 0) + d["value"]
        return window, errs

    while process.poll() is None:
        time.sleep(2)
        cur = cpu()
        host_cpu = 100 * (1 - (cur[1] - prev[1]) / max(1, cur[0] - prev[0]))
        prev = cur
        mem = ram()
        observed = states()
        try:
            stats = [
                json.loads(x)
                for x in docker(
                    "stats", "--no-stream", "--format", "{{json .}}", *names, "codex_load_k6"
                ).splitlines()
            ]
        except subprocess.CalledProcessError:
            if process.poll() is not None:
                break
            raise
        window, errs = parse()
        p95 = percentile(window)
        err = sum(errs) / len(errs) if errs else 0
        sample = {
            "vus": vus,
            "seconds": round(time.monotonic() - start, 2),
            "host_cpu": host_cpu,
            "host_ram": mem,
            "p95_ms": p95,
            "error_rate": err,
            "containers": stats,
            "states": observed,
        }
        with (D / "monitor.jsonl").open("a") as f:
            f.write(json.dumps(sample) + "\n")
        if host_cpu > 85 or mem > 85:
            reason = "CPU/RAM máy vượt 85%"
        if p95 > 2000:
            reason = "p95 cửa sổ vượt 2 giây"
        if err > 0.01:
            reason = "Lỗi cửa sổ vượt 1% (gồm 429)"
        if any(s != baseline[n] for n, s in observed.items()):
            reason = "Container restart/OOM/dừng"
        if any(float(s["MemPerc"].rstrip("%")) > 85 for s in stats):
            reason = "RAM container vượt 85% giới hạn"
        if reason:
            subprocess.run(
                ["docker", "stop", "-t", "2", "codex_load_k6"],
                stdout=subprocess.DEVNULL,
                stderr=subprocess.DEVNULL,
            )
            break
    process.wait()
    log.close()
    parse()
    elapsed = time.monotonic() - start
    if process.returncode and not reason:
        reason = f"k6 tự dừng, exit {process.returncode}"
    row = {
        "vus": vus,
        "run": run,
        "seconds": round(elapsed, 2),
        "p95_ms": percentile(durations),
        "errors": sum(error_values),
        "requests": len(error_values),
        "error_rate": sum(error_values) / len(error_values) if error_values else None,
        "rps": len(error_values) / elapsed,
        "exit": process.returncode,
        "stop_reason": reason,
        "statuses": codes,
    }
    results.append(row)
    (D / "load-results.json").write_text(json.dumps(results, ensure_ascii=False, indent=2))
    print(json.dumps(row, ensure_ascii=False), flush=True)
    if reason:
        break
print("DONE", flush=True)
