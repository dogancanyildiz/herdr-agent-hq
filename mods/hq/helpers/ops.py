#!/usr/bin/env python3
"""One-shot machine snapshot: cpu, mem, disk, load, uptime_s, os. Self-contained for remote -c."""
from __future__ import annotations

import json
import datetime
import os
import platform
import plistlib
import re
import shlex
import subprocess
import sys
import time


def _run_jobs(argv):
    try:
        p = subprocess.run(argv, capture_output=True, text=True, timeout=8)
        return p.returncode, p.stdout or "", p.stderr or ""
    except Exception:
        return 1, "", ""


def _cron_values(field, low, high):
    values = set()
    for part in field.split(","):
        base, slash, step = part.partition("/")
        stride = int(step) if slash and step.isdigit() else (1 if not slash else 0)
        if stride < 1:
            raise ValueError()
        if base == "*":
            start, end = low, high
        elif "-" in base:
            a, b = base.split("-", 1)
            start, end = int(a), int(b)
        else:
            start, end = int(base), (high if slash else int(base))
        if start < low or end > high or start > end:
            raise ValueError()
        values.update(range(start, end + 1, stride))
    return values


def _cron_next(fields, now):
    aliases = {"@yearly": "0 0 1 1 *", "@annually": "0 0 1 1 *", "@monthly": "0 0 1 * *", "@weekly": "0 0 * * 0", "@daily": "0 0 * * *", "@midnight": "0 0 * * *", "@hourly": "0 * * * *"}
    if len(fields) == 1 and fields[0].lower() in aliases:
        fields = aliases[fields[0].lower()].split()
    if len(fields) != 5:
        return None
    names = {name: i for i, name in enumerate(("jan feb mar apr may jun jul aug sep oct nov dec".split()), 1)}
    names.update({name: i for i, name in enumerate("sun mon tue wed thu fri sat".split())})
    def numeric(field):
        for name, value in names.items():
            field = re.sub(rf"(?i)\b{name}\b", str(value), field)
        return field
    try:
        minute, hour, dom, month, dow = fields
        month, dow = numeric(month), numeric(dow)
        mins = _cron_values(minute, 0, 59)
        hours = _cron_values(hour, 0, 23)
        doms = _cron_values(dom, 1, 31)
        months = _cron_values(month, 1, 12)
        dows = _cron_values(dow, 0, 7)
    except (ValueError, TypeError):
        return None
    tz = now.tzinfo
    end = now.astimezone(datetime.timezone.utc) + datetime.timedelta(hours=24) if now.tzinfo else now + datetime.timedelta(hours=24)
    candidate = now.replace(second=0, microsecond=0) + datetime.timedelta(minutes=1)
    while candidate <= end:
        cron_dow = (candidate.weekday() + 1) % 7
        day_match = candidate.day in doms
        week_match = cron_dow in dows or (cron_dow == 0 and 7 in dows)
        day_ok = day_match and week_match if dom.startswith("*") or dow.startswith("*") else day_match or week_match
        valid_local = not tz or candidate.astimezone(datetime.timezone.utc).astimezone(tz).replace(tzinfo=None) == candidate.replace(tzinfo=None)
        within_window = candidate.astimezone(datetime.timezone.utc) <= end if tz else candidate <= end
        if valid_local and within_window and candidate.minute in mins and candidate.hour in hours and candidate.month in months and day_ok:
            return candidate
        candidate = (candidate.replace(tzinfo=None) + datetime.timedelta(minutes=1)).replace(tzinfo=tz)
    return None


def _cron_name(command):
    try:
        words = shlex.split(command)
        if not words:
            return "Scheduled command"
        i = 0
        wrappers = {"env", "nice", "sudo", "nohup", "command"}
        while i < len(words):
            word = words[i]
            if re.fullmatch(r"[A-Za-z_][A-Za-z0-9_]*=.*", word):
                i += 1
            elif os.path.basename(word) in wrappers:
                i += 1
                while i < len(words):
                    if "=" in words[i] or words[i] in ("-n", "-u", "-g", "-C", "-D"):
                        takes_value = words[i] in ("-n", "-u", "-g", "-C", "-D")
                        i += 1 + (1 if takes_value and i + 1 < len(words) else 0)
                    elif words[i].startswith("-"):
                        i += 1
                    else:
                        break
            else:
                break
        if i >= len(words) or "=" in words[i]:
            return "Scheduled command"
        exe = os.path.basename(words[i])
        return exe[:48] or "Scheduled command"
    except Exception:
        return "Scheduled command"


def _systemd_time(raw, tz):
    if isinstance(raw, (int, float)):
        return datetime.datetime.fromtimestamp(raw / (1e6 if raw > 1e11 else 1), tz)
    value = str(raw or "")
    try:
        parsed = datetime.datetime.fromisoformat(value.replace("Z", "+00:00"))
    except ValueError:
        parsed = None
        zones = {"EST": -5, "EDT": -4, "CST": -6, "CDT": -5, "MST": -7, "MDT": -6, "PST": -8, "PDT": -7, "CET": 1, "CEST": 2}
        m = re.fullmatch(r"(\w{3} \d{4}-\d\d-\d\d \d\d:\d\d:\d\d) ([A-Z]{2,4})", value)
        if m:
            fallback_tz = datetime.timezone(datetime.timedelta(hours=zones[m.group(2)])) if m.group(2) in zones else tz
            parsed = datetime.datetime.strptime(m.group(1), "%a %Y-%m-%d %H:%M:%S").replace(tzinfo=fallback_tz)
        for fmt in ("%a %Y-%m-%d %H:%M:%S %z", "%a %Y-%m-%d %H:%M:%S %Z"):
            if parsed is not None: break
            try:
                parsed = datetime.datetime.strptime(value, fmt).replace(tzinfo=tz)
                break
            except ValueError:
                pass
        if parsed is None:
            return None
    return parsed if parsed.tzinfo else parsed.replace(tzinfo=tz)


def scheduled_jobs(now=None, system=None, home=None):
    """Local scheduled jobs with a run in the next 24 hours."""
    now = now or datetime.datetime.now().astimezone()
    system = system or platform.system()
    home = home or os.path.expanduser("~")
    jobs = []

    def add(name, next_run, source):
        if next_run and now < next_run <= now + datetime.timedelta(hours=24):
            jobs.append({"name": str(name)[:80], "in_hours": round((next_run - now).total_seconds() / 3600, 2), "source": source})

    if system == "Darwin":
        loaded = None
        code, out, _ = _run_jobs(["launchctl", "list"])
        if code == 0:
            loaded = {line.split()[-1] for line in out.splitlines() if line.split()}
        code, out, _ = _run_jobs(["crontab", "-l"])
        if code == 0:
            for line in out.splitlines():
                line = line.strip()
                if not line or line.startswith("#"):
                    continue
                line = line.split("%", 1)[0]
                fields = line.split(None, 5)
                if fields and fields[0].startswith("@"):
                    fields = [fields[0], "", "", "", "", " ".join(fields[1:])]
                if len(fields) == 6:
                    nxt = _cron_next(fields[:5] if fields[1] else fields[:1], now)
                    add(_cron_name(fields[5]), nxt if nxt else None, "cron")
        folder = os.path.join(home, "Library", "LaunchAgents")
        try:
            paths = [os.path.join(folder, x) for x in os.listdir(folder) if x.endswith(".plist")]
        except OSError:
            paths = []
        for path in paths:
            try:
                with open(path, "rb") as f:
                    item = plistlib.load(f)
                if item.get("Disabled") is True:
                    continue
                label = item.get("Label", os.path.basename(path))
                if loaded is not None and label not in loaded:
                    continue
                intervals = item.get("StartCalendarInterval")
                if isinstance(intervals, dict): intervals = [intervals]
                for spec in intervals or []:
                    if not isinstance(spec, dict): continue
                    candidate = now.replace(second=0, microsecond=0) + datetime.timedelta(minutes=1)
                    while candidate <= now + datetime.timedelta(hours=24):
                        weekday = (candidate.weekday() + 1) % 7
                        try:
                            matches = ("Hour" not in spec or candidate.hour == int(spec["Hour"])) and ("Minute" not in spec or candidate.minute == int(spec["Minute"]))
                        except (ValueError, TypeError):
                            matches = False
                        if matches and ("Weekday" not in spec or spec["Weekday"] in (weekday, weekday or 7)) and ("Day" not in spec or spec["Day"] == candidate.day) and ("Month" not in spec or spec["Month"] == candidate.month):
                            add(label, candidate, "launchagent")
                            break
                        candidate += datetime.timedelta(minutes=1)
                interval = item.get("StartInterval")
                if isinstance(interval, int) and interval > 0:
                    last = item.get("LastRunTime")
                    if isinstance(last, datetime.datetime):
                        add(label, last.astimezone(now.tzinfo) + datetime.timedelta(seconds=interval), "launchagent")
                    elif isinstance(last, (int, float)):
                        add(label, datetime.datetime.fromtimestamp(last, now.tzinfo) + datetime.timedelta(seconds=interval), "launchagent")
                    else:
                        jobs.append({"name": str(label)[:80], "interval_hours": round(interval / 3600, 2), "source": "launchagent"})
            except Exception:
                continue
    elif system == "Linux":
        code, out, _ = _run_jobs(["systemctl", "--user", "list-timers", "--all", "--json=short"])
        rows = None
        if code == 0:
            try:
                rows = json.loads(out)
            except (ValueError, TypeError):
                rows = None
        if isinstance(rows, list):
            for row in rows:
                if not isinstance(row, dict): continue
                raw = row.get("next")
                nxt = _systemd_time(raw, now.tzinfo)
                unit = row.get("unit") or row.get("activates") or "Scheduled timer"
                add(unit, nxt, "systemd")
        else:
            code, out, _ = _run_jobs(["systemctl", "--user", "list-timers", "--all"])
            parsed = False
            if code == 0:
                for line in out.splitlines():
                    if line.startswith(("NEXT", "-", "\u25cf")) or not line.strip(): continue
                    fields = line.split()
                    unit_i = next((i for i, word in enumerate(fields) if word.endswith(".timer")), None)
                    if unit_i is None: continue
                    raw = " ".join(fields[:min(unit_i, 4)])
                    nxt = _systemd_time(raw, now.tzinfo)
                    if nxt:
                        add(fields[unit_i], nxt, "systemd"); parsed = True
            if not parsed:
                code, out, _ = _run_jobs(["crontab", "-l"])
                if code == 0:
                    for line in out.splitlines():
                        line = line.split("%", 1)[0]
                        fields = line.split(None, 5)
                        if fields and fields[0].startswith("@"):
                            fields = [fields[0], "", "", "", "", " ".join(fields[1:])]
                        if len(fields) == 6:
                            nxt = _cron_next(fields[:5] if fields[1] else fields[:1], now)
                            add(_cron_name(fields[5]), nxt if nxt else None, "cron")
    return sorted(jobs, key=lambda job: job.get("in_hours", job.get("interval_hours", 0)))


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
    if len(sys.argv) > 1 and sys.argv[1] == "jobs":
        emit({"jobs": scheduled_jobs()})
        return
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
