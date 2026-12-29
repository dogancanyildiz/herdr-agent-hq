#!/usr/bin/env python3
"""Provider quotas via local CLIs only. No credential files, no direct network."""
from __future__ import annotations

import json
import os
import select
import subprocess
import sys
import time
from concurrent.futures import ThreadPoolExecutor

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import accounts
from _common import (
    elapsed_forecast,
    emit,
    fail,
    first_json,
    json_lines,
    now_ms,
    run,
    to_epoch_ms,
    which,
)

HOUR_MS = 3600_000
DAY_MS = 24 * HOUR_MS
SESSION_MS = 5 * HOUR_MS
WEEK_MS = 7 * DAY_MS

CLAUDE_REQ = json.dumps({
    "type": "control_request",
    "request_id": "hq-quota",
    "request": {"subtype": "get_usage", "skip_behaviors": True},
})


def _limit(id_: str, label: str, used: float, resets_at: int | None, duration_ms: int | None, now: int, with_forecast: bool = False) -> dict:
    used_i = int(round(float(used)))
    elapsed, forecast = elapsed_forecast(used_i, resets_at, duration_ms, now)
    out = {"id": id_, "used": used_i}
    if duration_ms and duration_ms > DAY_MS and abs(duration_ms / DAY_MS - 7) >= 1:
        out["days"] = int(duration_ms / DAY_MS)
    if elapsed is not None:
        out["elapsed"] = elapsed
    if resets_at is not None:
        out["resets_at"] = resets_at
    if duration_ms is not None:
        out["duration_ms"] = int(duration_ms)
    if with_forecast and forecast is not None:
        out["forecast"] = forecast
    return out


def assign_roles(limits: list, now: int) -> None:
    """Tag each limit: session | weekly | model. At most one weekly per provider.

    Only windows longer than 24h may fill the weekly slot when id "weekly" is absent.
    """
    if not limits:
        return
    others = []
    for lim in limits:
        if lim.get("id") == "weekly_model":
            lim["role"] = "model"
        else:
            others.append(lim)
    if not others:
        return
    weekly = next((l for l in others if l.get("id") == "weekly"), None)
    if weekly is None:
        longest = max(others, key=lambda l: l.get("duration_ms") or 0)
        if (longest.get("duration_ms") or 0) > DAY_MS:
            weekly = longest
    for lim in others:
        if weekly is not None and lim is weekly:
            lim["role"] = "weekly"
            if "forecast" not in lim:
                _, fc = elapsed_forecast(
                    lim.get("used", 0), lim.get("resets_at"), lim.get("duration_ms"), now,
                )
                if fc is not None:
                    lim["forecast"] = fc
        else:
            lim["role"] = "session"


def _add_weekly_model(limits: list, scope: str, pct: float, resets, now: int) -> None:
    """Keep a single weekly_model id; retain the highest used."""
    new = _limit("weekly_model", "", pct, resets, WEEK_MS, now, True)
    new["scope"] = scope
    for i, lim in enumerate(limits):
        if lim.get("id") == "weekly_model":
            if new["used"] > lim["used"]:
                limits[i] = new
            return
    limits.append(new)


def fetch_claude(now: int) -> dict:
    bin_ = which("claude")
    if not bin_:
        return {"id": "claude", "name": "Claude Code", "ok": False, "reason": "claude not installed"}
    try:
        code, out, err = run(
            [bin_, "-p", "--safe-mode", "--no-session-persistence",
             "--input-format", "stream-json", "--output-format", "stream-json",
             "--verbose", "--setting-sources", ""],
            timeout=20,
            input_text=CLAUDE_REQ + "\n",
        )
        msg = next((m for m in json_lines(out) if m.get("type") == "control_response"), None)
        if not msg:
            return {"id": "claude", "name": "Claude Code", "ok": False, "reason": "no reply"}
        res = msg.get("response") or {}
        if res.get("subtype") != "success":
            return {"id": "claude", "name": "Claude Code", "ok": False, "reason": str(res.get("error") or "failed")}
        body = res.get("response") or {}
        rl = body.get("rate_limits") or {}
        plan = body.get("subscription_type")
        limits = []
        if isinstance(rl.get("limits"), list):
            for l in rl["limits"]:
                if not l or l.get("percent") is None:
                    continue
                kind = str(l.get("kind") or "limit")
                resets = to_epoch_ms(l.get("resets_at"))
                pct = float(l["percent"])
                if kind == "session":
                    limits.append(_limit("session", "", pct, resets, SESSION_MS, now))
                elif kind == "weekly_all":
                    limits.append(_limit("weekly", "", pct, resets, WEEK_MS, now, True))
                elif kind == "weekly_scoped":
                    scope = ((l.get("scope") or {}).get("model") or {}).get("display_name") or "model"
                    _add_weekly_model(limits, scope, pct, resets, now)
                else:
                    limits.append(_limit(kind, kind.replace("_", " "), pct, resets, None, now))
        ids = {l["id"] for l in limits}
        fh = rl.get("five_hour")
        if "session" not in ids and isinstance(fh, dict) and fh.get("utilization") is not None:
            limits.insert(0, _limit("session", "", fh["utilization"], to_epoch_ms(fh.get("resets_at")), SESSION_MS, now))
        if "weekly" not in ids and isinstance(rl.get("seven_day"), dict) and rl["seven_day"].get("utilization") is not None:
            w = rl["seven_day"]
            limits.append(_limit("weekly", "", w["utilization"], to_epoch_ms(w.get("resets_at")), WEEK_MS, now, True))
        if not any(l["id"] == "weekly_model" for l in limits):
            for m in rl.get("model_scoped") or []:
                if m and m.get("display_name") is not None and m.get("utilization") is not None:
                    _add_weekly_model(limits, m["display_name"], m["utilization"], to_epoch_ms(m.get("resets_at")), now)
        if not limits:
            return {"id": "claude", "name": "Claude Code", "ok": False, "reason": "no limits"}
        assign_roles(limits, now)
        out = {"id": "claude", "name": "Claude Code", "ok": True, "limits": limits}
        if plan:
            out["plan"] = str(plan)
        return out
    except Exception as e:
        return {"id": "claude", "name": "Claude Code", "ok": False, "reason": str(e)}


def _window_label(mins) -> tuple[str, str, int]:
    """Return (id, label, duration_ms) from window minutes."""
    try:
        m = int(mins)
    except (TypeError, ValueError):
        return "session", "", SESSION_MS
    if m == 300:
        return "session", "", SESSION_MS
    if m == 10080:
        return "weekly", "", WEEK_MS
    hours = m / 60.0
    if hours > 48:
        days = max(1, m // (60 * 24))
        # Seven-day windows retain their weekly role even when the duration differs slightly.
        return f"win_{m}", "", m * 60_000
    if m >= 60 and m % 60 == 0:
        h = m // 60
        return f"win_{m}", "", m * 60_000
    return f"win_{m}", "", m * 60_000


def _codex_from_rpc(result: dict, now: int, skip_expired: bool = False) -> dict | None:
    by_id = result.get("rateLimitsByLimitId")
    if not by_id and result.get("rateLimits"):
        r = result["rateLimits"]
        by_id = {r.get("limitId") or "codex": r}
    if not by_id:
        return None
    ids = sorted(by_id.keys(), key=lambda i: (0 if i == "codex" else 1, i))
    limits = []
    plan = None
    for lid in ids:
        r = by_id[lid]
        plan = plan or r.get("planType")
        for slot, default_key in (("primary", "session"), ("secondary", "weekly")):
            w = r.get(slot)
            if not w or w.get("usedPercent") is None:
                continue
            mins = w.get("windowDurationMins")
            resets = to_epoch_ms(w.get("resetsAt"))
            if skip_expired and resets is not None and resets < now:
                continue
            if mins is not None:
                dur_key, label, dur = _window_label(mins)
            else:
                dur_key = default_key
                label = ""
                dur = SESSION_MS if default_key == "session" else WEEK_MS
            # normalize primary/secondary defaults when minutes match known windows
            if default_key == "session" and (mins is None or int(mins) == 300):
                dur_key, label, dur = "session", "", SESSION_MS
            if default_key == "weekly" and (mins is None or int(mins) == 10080):
                dur_key, label, dur = "weekly", "", WEEK_MS
            lim = _limit(dur_key, label, w["usedPercent"], resets, dur, now, dur_key == "weekly")
            if dur_key.startswith("win_"):
                lim["days"] = int(dur / DAY_MS)
            limits.append(lim)
        if limits:
            break
    if not limits:
        return None
    assign_roles(limits, now)
    out = {"id": "codex", "name": "Codex", "ok": True, "limits": limits}
    if plan:
        out["plan"] = str(plan)
    credits = _reset_credits(result.get("rateLimitResetCredits"))
    if credits:
        out["reset_credits"] = credits
    return out


def _reset_credits(summary) -> dict | None:
    """Banked limit resets Codex reports. Read only: redeeming one cannot be undone, so nothing here does it."""
    if not isinstance(summary, dict) or not isinstance(summary.get("availableCount"), int):
        return None
    rows = [c for c in summary.get("credits") or [] if isinstance(c, dict) and c.get("status") == "available"]
    return {"available": summary["availableCount"], "expires_at": sorted(e for e in (to_epoch_ms(c.get("expiresAt")) for c in rows) if e is not None)}


def _codex_from_sessions(now: int) -> dict | None:
    """Fallback: newest rate_limits in session logs (no auth files)."""
    root = os.path.join(os.environ.get("CODEX_HOME") or os.path.expanduser("~/.codex"), "sessions")
    if not os.path.isdir(root):
        return None
    newest = []
    for dirpath, _, files in os.walk(root):
        for name in files:
            if name.endswith(".jsonl"):
                p = os.path.join(dirpath, name)
                try:
                    newest.append((os.path.getmtime(p), p))
                except OSError:
                    pass
    newest.sort(reverse=True)
    for _, path in newest[:40]:
        try:
            with open(path, "r", encoding="utf-8", errors="replace") as f:
                lines = f.readlines()
        except OSError:
            continue
        for line in reversed(lines[-200:]):
            if "rate_limits" not in line:
                continue
            try:
                obj = json.loads(line)
            except json.JSONDecodeError:
                continue
            payload = obj.get("payload") if isinstance(obj.get("payload"), dict) else obj
            rl = payload.get("rate_limits") if isinstance(payload, dict) else None
            if not isinstance(rl, dict):
                continue

            def camel(w):
                if not w:
                    return None
                return {
                    "usedPercent": w.get("used_percent", w.get("usedPercent")),
                    "windowDurationMins": w.get("window_minutes", w.get("windowDurationMins")),
                    "resetsAt": w.get("resets_at", w.get("resetsAt")),
                }

            fake = {
                "rateLimits": {
                    "limitId": rl.get("limit_id") or "codex",
                    "planType": rl.get("plan_type"),
                    "primary": camel(rl.get("primary") or {}),
                    "secondary": camel(rl.get("secondary") or {}),
                }
            }
            got = _codex_from_rpc(fake, now, skip_expired=True)
            if got:
                return got
    return None


def _codex_app_server(bin_: str, timeout: float = 18) -> dict | None:
    """Keep stdin open until id 2 arrives — app-server exits early if stdin closes.

    Uses unbuffered os.read so two JSON replies in one kernel write are both seen
    (text + bufsize=1 + select/readline can leave the second line stuck in the buffer).
    """
    reqs = (
        b'{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"clientInfo":{"name":"hq","version":"1.0"}}}\n'
        b'{"jsonrpc":"2.0","method":"initialized"}\n'
        b'{"jsonrpc":"2.0","id":2,"method":"account/rateLimits/read","params":{}}\n'
    )
    try:
        p = subprocess.Popen(
            [bin_, "app-server"],
            stdin=subprocess.PIPE,
            stdout=subprocess.PIPE,
            stderr=subprocess.DEVNULL,
            bufsize=0,
        )
    except FileNotFoundError:
        return None
    result = None
    try:
        assert p.stdin is not None and p.stdout is not None
        p.stdin.write(reqs)
        p.stdin.flush()
        deadline = time.time() + timeout
        buf = b""
        fd = p.stdout.fileno()
        while time.time() < deadline:
            remain = max(0.05, deadline - time.time())
            ready, _, _ = select.select([fd], [], [], remain)
            if not ready:
                if p.poll() is not None:
                    break
                continue
            try:
                chunk = os.read(fd, 4096)
            except OSError:
                break
            if not chunk:
                break
            buf += chunk
            while b"\n" in buf:
                raw, buf = buf.split(b"\n", 1)
                line = raw.decode("utf-8", errors="replace").strip()
                if not line:
                    continue
                try:
                    msg = json.loads(line)
                except json.JSONDecodeError:
                    continue
                if msg.get("id") == 2:
                    if msg.get("result"):
                        result = msg["result"]
                    # drain done — got the rate-limits reply
                    deadline = 0
                    break
    finally:
        try:
            if p.stdin:
                p.stdin.close()
        except Exception:
            pass
        try:
            if p.stdout:
                p.stdout.close()
        except Exception:
            pass
        try:
            p.kill()
        except Exception:
            pass
        try:
            p.wait(timeout=1)
        except Exception:
            pass
    return result


def fetch_codex(now: int) -> dict:
    bin_ = which("codex")
    if bin_:
        result = _codex_app_server(bin_)
        if result:
            got = _codex_from_rpc(result, now)
            if got:
                return got
    fallback = _codex_from_sessions(now)
    if fallback:
        return {**fallback, "stale": True}  # an old log line: shown, but no evidence of a reset
    return {"id": "codex", "name": "Codex", "ok": False, "reason": "no reply"}


def _pick_agy_weekly(buckets: list[dict], by_id: dict) -> dict | None:
    """Prefer a weekly bucket with usage; else gemini-weekly. Skip missing reset."""
    weekly = []
    for b in buckets:
        if "weekly" not in str(b.get("id", "")):
            continue
        if to_epoch_ms(b.get("reset_time")) is None:
            continue
        weekly.append(b)
    if not weekly:
        return None
    used = [b for b in weekly if float(b.get("remaining_fraction", 1)) < 1.0]
    if used:
        gem = by_id.get("gemini-weekly")
        if gem in used:
            return gem
        return used[0]
    gem = by_id.get("gemini-weekly")
    if gem and gem in weekly:
        return gem
    return weekly[0]


def _agy_limits(buckets: list[dict], by_id: dict, now: int) -> list[dict]:
    """Every model group's own 5-hour and weekly window. One weekly stays the provider's (role "weekly"), the
    other group's gets id "weekly_model", like Claude's model week."""
    def group(b: dict) -> str:
        return "other_models" if str(b.get("id", "")).startswith("3p") else "gemini"

    # An untouched limit has no reset time yet; a reset time that cannot be read is a broken row.
    shown = [b for b in buckets if to_epoch_ms(b.get("reset_time")) is not None or (not b.get("reset_time") and b["remaining_fraction"] >= 1)]
    main = _pick_agy_weekly(buckets, by_id)
    limits = []
    for b in shown:
        name, used = str(b.get("id", "")), (1 - float(b["remaining_fraction"])) * 100
        if name.endswith("5h"):
            lim = _limit("session", "", used, to_epoch_ms(b.get("reset_time")), SESSION_MS, now)
        elif "weekly" in name:
            lim = _limit("weekly" if b is main else "weekly_model", "", used, to_epoch_ms(b.get("reset_time")), WEEK_MS, now, True)
        else:
            continue
        lim["scope"] = group(b)
        limits.append(lim)
    return limits


def fetch_agy(now: int) -> dict:
    bin_ = which("agy") or (os.path.expanduser("~/.local/bin/agy") if os.access(os.path.expanduser("~/.local/bin/agy"), os.X_OK) else None)
    if not bin_:
        return {"id": "agy", "name": "Antigravity", "ok": False, "reason": "agy not installed"}
    code, out, err = run([bin_, "-p", "/usage", "--output-format", "json"], timeout=25)
    reply = first_json(out)
    if not reply:
        code2, out2, _ = run([bin_, "-p", "/quota", "--output-format", "json"], timeout=25)
        reply = first_json(out2)
    if not reply:
        return {"id": "agy", "name": "Antigravity", "ok": False, "reason": "no reply"}
    if reply.get("problem"):
        return {"id": "agy", "name": "Antigravity", "ok": False, "reason": str(reply["problem"])}
    if reply.get("status") and reply.get("status") != "SUCCESS":
        return {"id": "agy", "name": "Antigravity", "ok": False, "reason": "usage failed"}
    buckets = []
    for g in ((reply.get("command") or {}).get("data") or {}).get("groups") or []:
        for b in g.get("buckets") or []:
            if isinstance(b, dict) and isinstance(b.get("remaining_fraction"), (int, float)):
                buckets.append(b)
    if not buckets:
        return {"id": "agy", "name": "Antigravity", "ok": False, "reason": "no limits"}
    by_id = {b["id"]: b for b in buckets if b.get("id")}
    limits = _agy_limits(buckets, by_id, now)
    if not limits:
        return {"id": "agy", "name": "Antigravity", "ok": False, "reason": "no limits"}
    assign_roles(limits, now)
    return {"id": "agy", "name": "Antigravity", "ok": True, "limits": limits}


def _month_ms(reset_ms: int) -> int:
    """Length of the monthly period that ends at reset_ms (previous calendar month, UTC)."""
    from datetime import datetime, timezone

    end = datetime.fromtimestamp(reset_ms / 1000, tz=timezone.utc)
    y, m = (end.year, end.month - 1) if end.month > 1 else (end.year - 1, 12)
    try:
        start = end.replace(year=y, month=m)
    except ValueError:  # e.g. Mar 31 -> Feb 31
        start = end.replace(year=y, month=m, day=28)
    return int((end - start).total_seconds() * 1000)


def fetch_copilot(now: int) -> dict:
    """Premium-request quota via `gh api`; gh keeps the token, only the JSON reaches us."""
    name = "Copilot CLI"
    bin_ = which("gh")
    if not bin_:
        return {"id": "copilot", "name": name, "ok": False, "reason": "gh not installed"}
    try:
        code, out, _ = run([bin_, "api", "/copilot_internal/user"], timeout=20)
        if code != 0:
            return {"id": "copilot", "name": name, "ok": False, "reason": "gh api failed"}
        try:
            body = json.loads(out)  # gh prints indented JSON; first_json reads line by line
        except ValueError:
            body = None
        if not isinstance(body, dict):
            return {"id": "copilot", "name": name, "ok": False, "reason": "no reply"}
        snap = (body.get("quota_snapshots") or {}).get("premium_interactions")
        if not isinstance(snap, dict) or snap.get("unlimited") or not isinstance(snap.get("percent_remaining"), (int, float)):
            return {"id": "copilot", "name": name, "ok": False, "reason": "no limits"}
        reset = to_epoch_ms(body.get("quota_reset_date_utc"))
        if reset is None and body.get("quota_reset_date"):
            reset = to_epoch_ms(str(body["quota_reset_date"]) + "T00:00:00+00:00")
        dur = _month_ms(reset) if reset is not None else 30 * DAY_MS
        used = min(100.0, max(0.0, 100.0 - float(snap["percent_remaining"])))
        limits = [_limit("monthly", "", used, reset, dur, now, True)]
        assign_roles(limits, now)
        res = {"id": "copilot", "name": name, "ok": True, "limits": limits}
        if body.get("copilot_plan"):
            res["plan"] = str(body["copilot_plan"])
        return res
    except Exception as e:
        return {"id": "copilot", "name": name, "ok": False, "reason": str(e)}


FETCH = {"claude": fetch_claude, "codex": fetch_codex, "agy": fetch_agy, "copilot": fetch_copilot}
NAMES = {"claude": "Claude Code", "codex": "Codex", "agy": "Antigravity", "copilot": "Copilot CLI"}
GH_OWN = ("HOME", "XDG_CONFIG_HOME", "GH_CONFIG_DIR", "GH_TOKEN", "GITHUB_TOKEN")


def fetch_account(a: dict) -> dict:
    """This script again for one provider, in the account's own environment."""
    who = {"id": a["id"], "name": f'{NAMES[a["base"]]} · {a["alias"]}'}
    # Copilot's numbers come from gh: without a gh sign-in of its own they would be the default account's.
    if a["base"] == "copilot" and not any(k in a["env"] for k in GH_OWN):
        return {**who, "ok": False, "reason": "no gh account of its own"}
    env = {**os.environ, **a["env"]}
    env["PATH"] = env.get("PATH", "") + os.pathsep + os.path.expanduser("~/.local/bin")
    _code, out, _err = run([sys.executable, "-I", os.path.abspath(__file__), a["base"]], timeout=55, env=env)
    got = first_json(out)
    if not isinstance(got, dict) or "ok" not in got:
        return {**who, "ok": False, "reason": "no reply"}
    return {**got, **who}


def main() -> None:
    now = now_ms()
    if sys.argv[1:2] and sys.argv[1] in FETCH:
        emit(FETCH[sys.argv[1]](now))
        return
    # Side by side: one after another they could pass the 120 s after which the collector stops this script.
    pool = ThreadPoolExecutor(max_workers=8)
    own = [pool.submit(f, now) for f in (fetch_claude, fetch_codex, fetch_agy, fetch_copilot)]
    found = accounts.accounts()
    others = [pool.submit(fetch_account, a) for a in found]
    # `at` is taken after the reads: the computer may sleep through a reset while one of them runs.
    providers = [
        *(o.result() for o in own),
        {"id": "cursor", "name": "Cursor", "ok": False, "reason": "off"},
        *(o.result() for o in others),
    ]
    emit({"at": now_ms(), "providers": providers, "accounts": accounts.public(found)})


if __name__ == "__main__":
    try:
        main()
    except Exception as e:
        fail(str(e))
