#!/usr/bin/env python3
"""One-shot machine snapshot: cpu, mem, disk, load, uptime_s, os. Self-contained for remote -c."""
from __future__ import annotations

import json
import os
import platform
import re
import subprocess
import sys
import time


def emit(obj):
    sys.stdout.write(json.dumps(obj) + "\n")


def fail(msg):
    emit({"error": msg})
    sys.exit(0)


def run(argv, timeout=8):
    try:
        p = subprocess.run(argv, capture_output=True, text=True, timeout=timeout)
        return p.returncode, p.stdout or "", p.stderr or ""
    except Exception as e:
        return 1, "", str(e)


def disk_pct(path="/"):
    try:
        st = os.statvfs(path)
        total = st.f_blocks * st.f_frsize
        free = st.f_bavail * st.f_frsize
        return 100.0 * (1 - free / total) if total else 0.0
    except Exception:
        code, out, _ = run(["df", "-P", path], 5)
        lines = out.strip().splitlines()
        if len(lines) >= 2:
            for p in lines[-1].split():
                if p.endswith("%"):
                    try:
                        return float(p[:-1])
                    except ValueError:
                        pass
        return 0.0


def load1():
    try:
        return os.getloadavg()[0]
    except Exception:
        return 0.0


def linux():
    cpu = 0.0
    try:
        with open("/proc/stat") as f:
            nums = [int(x) for x in f.readline().split()[1:]]
        idle, total = nums[3], sum(nums)
        time.sleep(0.15)
        with open("/proc/stat") as f:
            nums2 = [int(x) for x in f.readline().split()[1:]]
        idle2, total2 = nums2[3], sum(nums2)
        dt, di = total2 - total, idle2 - idle
        cpu = max(0.0, min(100.0, 100.0 * (1 - di / dt))) if dt > 0 else 0.0
    except Exception:
        pass
    mem = 0.0
    try:
        info = {}
        with open("/proc/meminfo") as f:
            for line in f:
                parts = line.replace(":", " ").split()
                info[parts[0]] = int(parts[1])
        total = info.get("MemTotal", 1)
        avail = info.get("MemAvailable", info.get("MemFree", 0))
        mem = 100.0 * (1 - avail / total)
    except Exception:
        pass
    uptime_s = 0
    try:
        with open("/proc/uptime") as f:
            uptime_s = int(float(f.read().split()[0]))
    except Exception:
        pass
    return {
        "cpu": round(cpu), "mem": round(mem), "disk": round(disk_pct()),
        "load": round(load1(), 2), "uptime_s": uptime_s, "os": "linux",
    }


def parse_vm_stat(text: str) -> float:
    """Memory % from vm_stat: used = active + wired + compressor (not inactive/speculative)."""
    page = 4096
    m = re.search(r"page size of (\d+)", text)
    if m:
        page = int(m.group(1))

    def pages(label):
        mm = re.search(rf"{label}:\s+(\d+)", text)
        return int(mm.group(1)) if mm else 0

    free = pages("Pages free") + pages("Pages speculative")
    used = pages("Pages active") + pages("Pages wired down") + pages("Pages occupied by compressor")
    # inactive excluded from used; still part of total addressable
    inactive = pages("Pages inactive")
    total = used + free + inactive
    _ = page
    if total <= 0:
        return 0.0
    return 100.0 * used / total


def _cpu_from_top(text: str) -> float | None:
    # Prefer the last CPU usage line (second sample from top -l 2)
    matches = list(re.finditer(r"CPU usage:\s*([\d.]+)%\s*user,\s*([\d.]+)%\s*sys", text))
    if not matches:
        return None
    m = matches[-1]
    return float(m.group(1)) + float(m.group(2))


def _cpu_from_ps() -> float | None:
    """Sum of ps %cpu / ncpu — fast under load (avoids top's multi-sample wait)."""
    code, out, _ = run(["/bin/ps", "-A", "-o", "%cpu="], 5)
    if code != 0:
        return None
    total = 0.0
    saw = False
    for line in out.splitlines():
        s = line.strip().replace(",", ".")
        if not s:
            continue
        try:
            total += float(s)
            saw = True
        except ValueError:
            continue
    if not saw:
        return None
    code2, nout, _ = run(["/usr/sbin/sysctl", "-n", "hw.ncpu"], 3)
    try:
        ncpu = int((nout or "").strip()) if code2 == 0 else 0
    except ValueError:
        ncpu = 0
    if ncpu <= 0:
        ncpu = os.cpu_count() or 1
    return min(100.0, total / ncpu)


def macos():
    cpu = _cpu_from_ps()
    if cpu is None:
        code, out, _ = run(["/usr/bin/top", "-l", "2", "-s", "1", "-n", "0"], 12)
        cpu = _cpu_from_top(out) if code == 0 else None
    mem = 0.0
    code, out, _ = run(["/usr/bin/vm_stat"], 5)
    if code == 0:
        mem = parse_vm_stat(out)
    uptime_s = 0
    code, out, _ = run(["/usr/sbin/sysctl", "-n", "kern.boottime"], 3)
    if code == 0:
        m = re.search(r"sec\s*=\s*(\d+)", out)
        if m:
            uptime_s = max(0, int(time.time()) - int(m.group(1)))
    return {
        "cpu": None if cpu is None else round(min(100.0, cpu)),
        "mem": round(min(100.0, mem)),
        "disk": round(disk_pct()),
        "load": round(load1(), 2),
        "uptime_s": uptime_s,
        "os": "macos",
    }


def main():
    sysname = platform.system().lower()
    try:
        if sysname == "linux":
            emit(linux())
        elif sysname == "darwin":
            emit(macos())
        else:
            emit({
                "cpu": 0, "mem": 0, "disk": round(disk_pct()),
                "load": round(load1(), 2), "uptime_s": 0, "os": sysname or "unknown",
            })
    except Exception as e:
        fail(str(e))


if __name__ == "__main__":
    main()
