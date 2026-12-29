#!/usr/bin/env python3
"""Token + cost from local Claude/Codex session logs. Incremental via ~/.cache/hq/."""
from __future__ import annotations

import functools
import hashlib
import json
import os
import re
import sys
from collections import defaultdict
from datetime import datetime, timezone, timedelta

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import accounts
from _common import emit, ensure_dir, fail, home, now_ms, to_epoch_ms

# API list prices USD per million tokens. One table.
PRICES = {
    # model substring -> (input, output, cache_read, cache_write)
    # Gemini: AI Studio paid-tier list prices (ai.google.dev/gemini-api/docs/pricing), ≤200k tier.
    # Gemini 4 standard tier, no prompt-length tiers (checked 2026-12-16).
    "gemini-4-neon": (3.0, 15.0, 0.15, 0.0),
    "gemini-4-carbon": (4.0, 20.0, 0.20, 0.0),
    "gemini-4-hydrogen": (1.5, 7.5, 0.075, 0.0),
    "gemini-2.5-pro": (1.25, 10.0, 0.125, 0.0),
    "gemini-2.5-flash": (0.30, 2.50, 0.03, 0.0),
    "gemini-pro": (1.25, 10.0, 0.125, 0.0),
    "gemini-flash": (0.30, 2.50, 0.03, 0.0),
    "opus": (15.0, 75.0, 1.5, 18.75),
    "sonnet": (3.0, 15.0, 0.30, 3.75),
    "haiku": (1.0, 5.0, 0.10, 1.25),
    "fable": (5.0, 25.0, 0.50, 6.25),
    "gpt-5": (2.0, 8.0, 0.50, 2.0),
    "gpt-4": (2.5, 10.0, 0.625, 2.5),
    "o3": (2.0, 8.0, 0.50, 2.0),
    "o4": (2.0, 8.0, 0.50, 2.0),
    "codex": (2.0, 8.0, 0.50, 2.0),
    "luna": (2.0, 8.0, 0.50, 2.0),
    "default": (3.0, 15.0, 0.30, 3.75),
}

NO_PRICE = "fiyat yok"

DAY_IDS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"]
RANGE_MS = {"24h": 24 * 3600_000, "7d": 7 * 24 * 3600_000, "30d": 30 * 24 * 3600_000, "all": None}
BUCKET_MS = 3 * 3600_000
N_BUCKETS = 56
HOUR_MS = 3600_000
DAY_MS = 24 * HOUR_MS
PRUNE_AFTER_MS = 90 * DAY_MS
PRUNE_EVERY_MS = 30 * DAY_MS

_git_root_cache: dict[str, str | None] = {}


def price_of(model: str | None) -> tuple[float, float, float, float] | None:
    m = (model or "").lower()
    if "orchestrator" in m:  # no list price; "gemini-pro" would match it
        return None
    for key, p in PRICES.items():
        if key != "default" and key in m:
            return p
    # Unknown gemini-* must not fall through to Sonnet default.
    if "gemini" in m:
        return None
    return PRICES["default"]


def cost_usd(model: str | None, inp: int, out: int, cache_r: int, cache_w: int):
    p = price_of(model)
    if p is None:
        return NO_PRICE
    pi, po, pr, pw = p
    return (inp * pi + out * po + cache_r * pr + cache_w * pw) / 1_000_000.0


CACHE_VERSION = 4


def find_git_root(cwd: str | None) -> str | None:
    if not cwd:
        return None
    # "/" .rstrip("/") → "" → abspath("") is process cwd; keep "/" and resolve symlinks
    stripped = cwd.rstrip("/")
    c = os.path.realpath(stripped if stripped else "/")
    if c in _git_root_cache:
        return _git_root_cache[c]
    cur = c
    found = None
    while True:
        if os.path.isdir(os.path.join(cur, ".git")) or os.path.isfile(os.path.join(cur, ".git")):
            found = cur
            break
        parent = os.path.dirname(cur)
        if parent == cur:
            break
        cur = parent
    _git_root_cache[c] = found
    return found


@functools.cache
def canonical_root(folder: str | None) -> str | None:
    """The main repository of a folder: every worktree of it gives the same path."""
    root = find_git_root(folder)
    dot = os.path.join(root, ".git") if root else ""
    if not root or os.path.isdir(dot):
        return root
    try:
        with open(dot, encoding="utf-8") as f:
            gitdir = os.path.join(root, f.read().split("gitdir:", 1)[1].strip())
        with open(os.path.join(gitdir, "commondir"), encoding="utf-8") as f:
            common = os.path.realpath(os.path.join(gitdir, f.read().strip()))
    except (OSError, IndexError):
        return root  # a submodule has no commondir: it is its own project
    return os.path.dirname(common) if os.path.basename(common) == ".git" else common


def roots_path() -> str:
    return os.path.join(cache_dir(), "roots.json")


def known_roots(cwds=()) -> dict[str, str]:
    """{folder: main repository}, kept on disk: a deleted worktree can no longer be asked whose it was."""
    try:
        with open(roots_path(), encoding="utf-8") as f:
            saved = json.load(f)
    except (OSError, ValueError):
        saved = {}
    saved = saved if isinstance(saved, dict) else {}
    found = {c: r for c in cwds if c and os.path.isdir(c) and (r := canonical_root(c))}
    if any(saved.get(c) != r for c, r in found.items()):
        saved.update(found)
        try:
            with open(roots_path() + ".tmp", "w", encoding="utf-8") as f:
                json.dump(saved, f)
            os.replace(roots_path() + ".tmp", roots_path())
        except OSError:
            pass
    return saved


def standing(cwd: str | None, roots: dict[str, str]) -> str | None:
    """The folder itself, or the repository it belonged to when it is gone."""
    return cwd if not cwd or os.path.isdir(cwd) else roots.get(cwd, cwd)


def _under(path: str, root: str) -> bool:
    p = os.path.realpath(path.rstrip("/") or "/").lower()
    r = os.path.realpath(root.rstrip("/") or "/").lower()
    return p == r or p.startswith(r + "/")


def match_project(cwd: str | None, spaces: list[dict]) -> str:
    """Map session cwd to a space name via live folders + git root."""
    if not cwd:
        return "other"
    stripped = cwd.rstrip("/")
    c = os.path.realpath(stripped if stripped else "/")
    root = find_git_root(c)
    if root:
        for s in spaces:
            for folder in s.get("folders") or []:
                if folder and _under(str(folder), root):
                    return s.get("name") or "other"
            # legacy single folder field
            folder = s.get("folder")
            if folder and _under(str(folder), root):
                return s.get("name") or "other"
        # A worktree belongs to the project its main repository, or any other worktree of it, is open in.
        main = canonical_root(root) or root
        for s in spaces:
            if any(f and canonical_root(str(f)) == main for f in [*(s.get("folders") or []), s.get("folder")]):
                return s.get("name") or "other"
        return os.path.basename(main) or "other"
    c_l = c.lower()
    for s in spaces:
        for folder in s.get("folders") or []:
            if folder and os.path.realpath(str(folder).rstrip("/") or "/").lower() == c_l:
                return s.get("name") or "other"
        folder = s.get("folder")
        if folder and os.path.realpath(str(folder).rstrip("/") or "/").lower() == c_l:
            return s.get("name") or "other"
    return "other"


def cache_dir() -> str:
    root = os.path.join(home(), ".cache", "hq")
    ensure_dir(root)
    return root


def version_path() -> str:
    return os.path.join(cache_dir(), "version")


def reset_cache() -> None:
    """Wipe event log, offsets, seen keys, and session meta (version bump)."""
    root = cache_dir()
    for name in ("tokens_events.jsonl", "claude_seen.json", "session_meta.json", "tokens_prune_at"):
        try:
            os.remove(os.path.join(root, name))
        except OSError:
            pass
    try:
        for fn in os.listdir(root):
            if fn.endswith(".offset"):
                try:
                    os.remove(os.path.join(root, fn))
                except OSError:
                    pass
    except OSError:
        pass


def ensure_cache_version() -> None:
    path = version_path()
    try:
        with open(path, encoding="utf-8") as f:
            cur = f.read().strip()
    except Exception:
        cur = ""
    if cur == str(CACHE_VERSION):
        return
    reset_cache()
    try:
        with open(path, "w", encoding="utf-8") as f:
            f.write(str(CACHE_VERSION))
    except OSError:
        pass


def cache_path(key: str) -> str:
    h = hashlib.sha1(key.encode()).hexdigest()[:24]
    return os.path.join(cache_dir(), h + ".offset")


def read_offset(path: str) -> int:
    try:
        with open(cache_path(path)) as f:
            return int(f.read().strip() or "0")
    except Exception:
        return 0


def write_offset(path: str, off: int) -> None:
    try:
        with open(cache_path(path), "w") as f:
            f.write(str(off))
    except Exception:
        pass


def iter_new_lines(path: str, pending_offsets: dict[str, int]):
    """Yield complete lines after last offset. Reset if shrunk. Defer offset write."""
    try:
        size = os.path.getsize(path)
    except OSError:
        return
    off = read_offset(path)
    if off > size:
        off = 0
    try:
        with open(path, "rb") as f:
            f.seek(off)
            while True:
                line = f.readline()
                if not line:
                    break
                if not line.endswith(b"\n"):
                    break
                off = f.tell()
                try:
                    text = line.decode("utf-8", errors="replace")
                except Exception:
                    continue
                yield text
        pending_offsets[path] = off
    except OSError:
        return


def state_path() -> str:
    return os.path.join(cache_dir(), "tokens_events.jsonl")


def seen_path() -> str:
    return os.path.join(cache_dir(), "claude_seen.json")


def meta_path() -> str:
    return os.path.join(cache_dir(), "session_meta.json")


def prune_stamp_path() -> str:
    return os.path.join(cache_dir(), "tokens_prune_at")


def load_seen() -> dict[str, int]:
    """Map dedupe key → last-seen epoch ms. Migrates legacy list form."""
    try:
        with open(seen_path(), encoding="utf-8") as f:
            data = json.load(f)
        if isinstance(data, dict):
            out = {}
            for k, v in data.items():
                try:
                    out[str(k)] = int(v)
                except (TypeError, ValueError):
                    continue
            return out
        if isinstance(data, list):
            # legacy: no timestamps — keep with age 0 so next prune can drop
            return {str(x): 0 for x in data}
    except Exception:
        pass
    return {}


def save_seen(seen: dict[str, int], now: int | None = None) -> None:
    try:
        now = now if now is not None else now_ms()
        cutoff = now - PRUNE_AFTER_MS
        items = [(k, t) for k, t in seen.items() if t >= cutoff]
        items.sort(key=lambda kv: kv[1])
        if len(items) > 100_000:
            items = items[-100_000:]
        with open(seen_path(), "w", encoding="utf-8") as f:
            json.dump({k: t for k, t in items}, f)
    except OSError:
        pass


def load_meta() -> dict:
    try:
        with open(meta_path(), encoding="utf-8") as f:
            data = json.load(f)
        return data if isinstance(data, dict) else {}
    except Exception:
        return {}


def save_meta(meta: dict) -> None:
    try:
        with open(meta_path(), "w", encoding="utf-8") as f:
            json.dump(meta, f)
    except OSError:
        pass


def append_events(events: list[dict]) -> bool:
    if not events:
        return True
    try:
        with open(state_path(), "a", encoding="utf-8") as f:
            for e in events:
                f.write(json.dumps(e, ensure_ascii=False) + "\n")
        return True
    except OSError:
        return False


def load_events(since_ms: int | None) -> list[dict]:
    path = state_path()
    if not os.path.isfile(path):
        return []
    out = []
    try:
        with open(path, "r", encoding="utf-8", errors="replace") as f:
            for line in f:
                try:
                    e = json.loads(line)
                except json.JSONDecodeError:
                    continue
                ts = e.get("t")
                if since_ms is not None and (ts is None or ts < since_ms):
                    continue
                out.append(e)
    except OSError:
        pass
    return out


def maybe_prune_events(now: int) -> None:
    stamp_p = prune_stamp_path()
    try:
        last = int(open(stamp_p).read().strip())
    except Exception:
        last = 0
    if last and now - last < PRUNE_EVERY_MS:
        return
    path = state_path()
    if not os.path.isfile(path):
        try:
            with open(stamp_p, "w") as f:
                f.write(str(now))
        except OSError:
            pass
        return
    cutoff = now - PRUNE_AFTER_MS
    seen_keys: set[str] = set()
    kept: list[str] = []
    try:
        with open(path, "r", encoding="utf-8", errors="replace") as f:
            for line in f:
                try:
                    e = json.loads(line)
                except json.JSONDecodeError:
                    continue
                ts = e.get("t")
                if ts is None or ts < cutoff:
                    continue
                key = e.get("k") or f'{e.get("provider")}|{ts}|{e.get("model")}|{e.get("tokens")}|{e.get("cwd")}'
                if key in seen_keys:
                    continue
                seen_keys.add(key)
                kept.append(json.dumps(e, ensure_ascii=False))
        tmp = path + ".tmp"
        with open(tmp, "w", encoding="utf-8") as f:
            for row in kept:
                f.write(row + "\n")
        os.replace(tmp, path)
        with open(stamp_p, "w") as f:
            f.write(str(now))
        # age-prune seen keys (do not wipe the whole map)
        save_seen(load_seen(), now)
    except OSError:
        pass


def collect_claude(pending_offsets: dict[str, int], seen: dict[str, int], root: str | None = None, provider: str = "claude") -> list[dict]:
    root = root or accounts.log_root("claude", {"HOME": home()})
    events = []
    if not os.path.isdir(root):
        return events
    for dirpath, _, files in os.walk(root):
        for name in files:
            if not name.endswith(".jsonl"):
                continue
            path = os.path.join(dirpath, name)
            for line in iter_new_lines(path, pending_offsets):
                try:
                    obj = json.loads(line)
                except json.JSONDecodeError:
                    continue
                msg = obj.get("message")
                if not isinstance(msg, dict):
                    continue
                usage = msg.get("usage")
                if not isinstance(usage, dict):
                    continue
                mid = msg.get("id")
                rid = obj.get("requestId")
                if mid and rid:
                    key = f"{mid}|{rid}"
                    if key in seen:
                        continue
                    seen[key] = to_epoch_ms(obj.get("timestamp")) or now_ms()
                else:
                    key = None
                ts = to_epoch_ms(obj.get("timestamp")) or now_ms()
                cwd = obj.get("cwd")
                model = msg.get("model") or obj.get("requestedModel")
                try:
                    inp = int(usage.get("input_tokens") or 0)
                    out = int(usage.get("output_tokens") or 0)
                    cr = int(usage.get("cache_read_input_tokens") or 0)
                    cw = int(usage.get("cache_creation_input_tokens") or 0)
                except (TypeError, ValueError):
                    continue
                ev = {
                    "t": ts, "provider": provider, "cwd": cwd,
                    "model": model or "claude",
                    "input": inp, "output": out, "cache_read": cr, "cache_write": cw,
                    "tokens": inp + out + cr + cw,
                    "cost": cost_usd(model, inp, out, cr, cw),
                }
                if key:
                    ev["k"] = key
                events.append(ev)
    return events


def collect_codex(pending_offsets: dict[str, int], meta: dict, root: str | None = None, provider: str = "codex") -> list[dict]:
    root = root or accounts.log_root("codex", {"HOME": home()})
    events = []
    if not os.path.isdir(root):
        return events
    for dirpath, _, files in os.walk(root):
        for name in files:
            if not (name.startswith("rollout-") and name.endswith(".jsonl")):
                continue
            path = os.path.join(dirpath, name)
            file_meta = meta.setdefault(path, {})
            for line in iter_new_lines(path, pending_offsets):
                try:
                    obj = json.loads(line)
                except json.JSONDecodeError:
                    continue
                typ = obj.get("type")
                payload = obj.get("payload") if isinstance(obj.get("payload"), dict) else {}
                ts = to_epoch_ms(obj.get("timestamp")) or now_ms()
                if typ == "session_meta":
                    if payload.get("cwd"):
                        file_meta["cwd"] = payload["cwd"]
                    continue
                if typ == "turn_context":
                    if payload.get("model"):
                        file_meta["model"] = payload["model"]
                    if payload.get("cwd"):
                        file_meta["cwd"] = payload["cwd"]
                    continue
                # Only token_usage_record — event_msg/token_count duplicates the same turn.
                if typ != "token_usage_record":
                    continue
                usage = payload.get("usage") or payload.get("turn_token_usage")
                if not isinstance(usage, dict):
                    continue
                try:
                    inp = int(usage.get("input_tokens") or 0)
                    cached = int(usage.get("cached_input_tokens") or 0)
                    cw = int(usage.get("cache_write_input_tokens") or 0)
                    # reasoning_output_tokens is already inside output_tokens
                    out_t = int(usage.get("output_tokens") or 0)
                except (TypeError, ValueError):
                    continue
                raw_in = max(0, inp - cached) if cached and inp >= cached else inp
                cwd = file_meta.get("cwd")
                model = file_meta.get("model") or "codex"
                events.append({
                    "t": ts, "provider": provider, "cwd": cwd,
                    "model": model,
                    "input": raw_in, "output": out_t, "cache_read": cached, "cache_write": cw,
                    "tokens": raw_in + out_t + cached + cw,
                    "cost": cost_usd(model, raw_in, out_t, cached, cw),
                })
    return events


def agy_workspace_map(root: str) -> dict[str, str]:
    """conversationId → workspace from last_conversations + history.jsonl."""
    out: dict[str, str] = {}
    try:
        with open(os.path.join(root, "cache", "last_conversations.json"), encoding="utf-8") as f:
            data = json.load(f)
        if isinstance(data, dict):
            for ws, cid in data.items():
                if isinstance(cid, str) and isinstance(ws, str):
                    out[cid] = ws
    except Exception:
        pass
    try:
        with open(os.path.join(root, "history.jsonl"), encoding="utf-8", errors="replace") as f:
            for line in f:
                try:
                    obj = json.loads(line)
                except json.JSONDecodeError:
                    continue
                cid = obj.get("conversationId")
                ws = obj.get("workspace")
                if isinstance(cid, str) and isinstance(ws, str) and cid not in out:
                    out[cid] = ws
    except Exception:
        pass
    return out


def _agy_transcript_paths(logs_dir: str) -> list[str]:
    """Prefer transcript_full; only fall back to chunks when full is missing."""
    full = os.path.join(logs_dir, "transcript_full.jsonl")
    if os.path.isfile(full):
        return [full]
    chunk_dir = os.path.join(logs_dir, "chunks", "transcript")
    if not os.path.isdir(chunk_dir):
        return []
    names = sorted(n for n in os.listdir(chunk_dir) if n.endswith(".jsonl"))
    return [os.path.join(chunk_dir, n) for n in names]


def collect_agy(pending_offsets: dict[str, int], meta: dict, top: str | None = None, provider: str = "agy") -> list[dict]:
    """Antigravity transcripts under ~/.gemini/antigravity-cli/brain/**."""
    top = top or accounts.log_root("agy", {"HOME": home()})
    root = os.path.join(top, "brain")
    events: list[dict] = []
    if not os.path.isdir(root):
        return events
    workspaces = agy_workspace_map(top)
    for brain_id in os.listdir(root):
        logs = os.path.join(root, brain_id, ".system_generated", "logs")
        if not os.path.isdir(logs):
            continue
        cwd = workspaces.get(brain_id)
        brain_meta = meta.setdefault(f"agy:{brain_id}", {})
        if cwd:
            brain_meta["cwd"] = cwd
        else:
            cwd = brain_meta.get("cwd")
        for path in _agy_transcript_paths(logs):
            for line in iter_new_lines(path, pending_offsets):
                try:
                    obj = json.loads(line)
                except json.JSONDecodeError:
                    continue
                if not isinstance(obj, dict):
                    continue
                if obj.get("input_tokens") is None and obj.get("output_tokens") is None:
                    continue
                try:
                    inp = int(obj.get("input_tokens") or 0)
                    cr = int(obj.get("cache_read_tokens") or 0)
                    out_t = int(obj.get("output_tokens") or 0)
                except (TypeError, ValueError):
                    continue
                ts = to_epoch_ms(obj.get("created_at")) or now_ms()
                step = obj.get("step_index")
                key = f"agy|{brain_id}|{step}|{obj.get('created_at')}"
                # Older rows have no model name: they stay "agy", unpriced. The effort suffix does not change the price.
                model = re.sub(r"-(none|low|medium|high|xhigh|max)$", "", str(obj.get("model") or "agy"))
                events.append({
                    "t": ts, "provider": provider, "cwd": cwd,
                    "model": model,
                    "input": inp, "output": out_t, "cache_read": cr, "cache_write": 0,
                    "tokens": inp + out_t + cr,
                    "cost": NO_PRICE if model == "agy" else cost_usd(model, inp, out_t, cr, 0),
                    "k": key,
                })
    return events


def collect_accounts(found: list[dict], pending_offsets: dict[str, int], seen: dict[str, int], meta: dict) -> list[dict]:
    """The other accounts' logs. A folder that is a link to one already read is not read twice."""
    events: list[dict] = []
    done = {os.path.realpath(accounts.log_root(b, {"HOME": home()})) for b in ("claude", "codex", "agy")}
    for a in found:
        root = accounts.log_root(a["base"], {"HOME": home(), **a["env"]})
        if root is None or os.path.realpath(root) in done:
            continue
        done.add(os.path.realpath(root))
        collect = {"claude": collect_claude, "codex": collect_codex, "agy": collect_agy}[a["base"]]
        events += collect(pending_offsets, seen if a["base"] == "claude" else meta, root, a["id"])
    return events


def without_copies(events: list[dict], before: list[dict]) -> list[dict]:
    """A second home made by copying the first holds the same history: what is already counted is left out."""
    if not events:
        return []
    def mark(e: dict) -> tuple:
        return e["t"], e["model"], e["input"], e["output"], e["cache_read"]
    known = {mark(e) for e in [*before, *load_events(min(e["t"] for e in events))]}
    out = []
    for e in events:
        if mark(e) not in known:
            known.add(mark(e))
            out.append(e)
    return out


def forget_agy_offsets() -> None:
    root = os.path.join(home(), ".gemini", "antigravity-cli", "brain")
    if not os.path.isdir(root):
        return
    for brain_id in os.listdir(root):
        for path in _agy_transcript_paths(os.path.join(root, brain_id, ".system_generated", "logs")):
            try:
                os.remove(cache_path(path))
            except OSError:
                pass


def drop_events(keys: set[str]) -> bool:
    """Remove the cached events that are about to be appended again."""
    if not keys or not os.path.isfile(state_path()):
        return True
    try:
        tmp = state_path() + ".tmp"
        with open(tmp, "w", encoding="utf-8") as f:
            for e in load_events(None):
                if e.get("k") not in keys:
                    f.write(json.dumps(e, ensure_ascii=False) + "\n")
        os.replace(tmp, state_path())
        return True
    except OSError:
        return False


def top_projects(events: list[dict], n: int = 5) -> list[str]:
    by = defaultdict(int)
    for e in events:
        by[e["project"]] += e["tokens"]
    ranked = sorted(by.items(), key=lambda kv: -kv[1])
    names = []
    for name, _ in ranked:
        if name == "other":
            continue
        names.append(name)
        if len(names) >= n:
            break
    names.append("other")
    return names


def fold_other(project: str, keep: list[str]) -> str:
    return project if project in keep else "other"


def build_burn(
    events: list[dict],
    keep: list[str],
    provider: str,
    now: int,
    used,
    week_start: int | None = None,
) -> list[dict]:
    """Last-hour project burn. rate = (hour_tokens / week_total) * used."""
    hour_since = now - HOUR_MS
    week_from = week_start if week_start is not None else hour_since
    by_proj = defaultdict(int)
    week_total = 0
    for e in events:
        if e.get("provider") != provider:
            continue
        t = e["t"]
        if t >= week_from:
            week_total += e["tokens"]
        if t >= hour_since:
            by_proj[e["project"]] += e["tokens"]
    burn = []
    for pi, name in enumerate(keep):
        tok = by_proj.get(name, 0)
        if not tok:
            continue
        rate = None
        if used is not None and week_total > 0:
            rate = round(tok / week_total * float(used), 1)
        burn.append({"project": pi, "tokens": tok, "rate": rate})
    burn.sort(key=lambda b: -b["tokens"])
    return burn[:5]


def build(range_key: str, spaces: list[dict], weekly_windows: dict, found: list[dict] | None = None) -> dict:
    now = now_ms()
    ensure_cache_version()
    maybe_prune_events(now)
    span = RANGE_MS.get(range_key, RANGE_MS["7d"])
    since = None if span is None else now - span

    week_starts = []
    for win in (weekly_windows or {}).values():
        if isinstance(win, dict) and win.get("start") is not None:
            week_starts.append(int(win["start"]))
    load_since = since
    if week_starts:
        earliest = min(week_starts)
        load_since = earliest if since is None else min(since, earliest)

    pending_offsets: dict[str, int] = {}
    seen = load_seen()
    meta = load_meta()
    # Once: agy rows cached before model names were read get re-read. Events whose log is gone are kept.
    agy_stamp = os.path.join(cache_dir(), "agy_models")
    reread = not os.path.exists(agy_stamp)
    if reread:
        forget_agy_offsets()
    agy = collect_agy(pending_offsets, meta)
    if reread:  # rows the 90-day prune already removed stay removed
        agy = [e for e in agy if e["t"] >= now - PRUNE_AFTER_MS]
    fresh = collect_claude(pending_offsets, seen) + collect_codex(pending_offsets, meta) + agy
    fresh += without_copies(collect_accounts(found or [], pending_offsets, seen, meta), fresh)
    ready = drop_events({e["k"] for e in agy}) if reread else True
    if ready and append_events(fresh):
        for path, off in pending_offsets.items():
            write_offset(path, off)
        save_seen(seen, now)
        save_meta(meta)
        # Last: a crash before this only repeats the re-read, which drops its own rows first.
        if reread:
            try:
                open(agy_stamp, "w").close()
            except OSError:
                pass

    events_all = load_events(load_since)
    roots = known_roots({e.get("cwd") for e in events_all})
    for e in events_all:
        e["project"] = match_project(standing(e.get("cwd"), roots), spaces)

    period = [e for e in events_all if since is None or e["t"] >= since]
    keep = top_projects(period)
    for e in events_all:
        e["project"] = fold_other(e["project"], keep)
    period = [e for e in events_all if since is None or e["t"] >= since]

    totals = {
        "tokens": 0, "input": 0, "output": 0, "cache_write": 0, "cache_read": 0,
        "cost": 0.0, "unpriced_tokens": 0,
    }
    by_proj = {
        p: {"tokens": 0, "cost": 0.0, "unpriced_tokens": 0, "trend": [0] * 14}
        for p in keep
    }
    by_day = defaultdict(lambda: defaultdict(int))
    by_model = defaultdict(int)

    trend_span = span or (30 * 24 * 3600_000)
    trend_start = now - trend_span
    bucket_w = max(1, trend_span // 14)

    for e in period:
        totals["tokens"] += e["tokens"]
        totals["input"] += e["input"]
        totals["output"] += e["output"]
        totals["cache_write"] += e["cache_write"]
        totals["cache_read"] += e["cache_read"]
        cost = e.get("cost")
        priced = isinstance(cost, (int, float))
        if priced:
            totals["cost"] += cost
        else:
            totals["unpriced_tokens"] += e["tokens"]
        p = e["project"]
        if p not in by_proj:
            p = "other"
        by_proj[p]["tokens"] += e["tokens"]
        if priced:
            by_proj[p]["cost"] += cost
        else:
            by_proj[p]["unpriced_tokens"] += e["tokens"]
        bi = min(13, max(0, int((e["t"] - trend_start) // bucket_w)))
        by_proj[p]["trend"][bi] += e["tokens"]
        day = datetime.fromtimestamp(e["t"] / 1000, tz=timezone.utc).astimezone().date()
        by_day[day.isoformat()][p] += e["tokens"]
        by_model[e["model"] or "?"] += e["tokens"]

    totals["cost"] = round(totals["cost"], 2)
    total_tok = totals["tokens"] or 1
    projects = []
    for p in keep:
        info = by_proj[p]
        projects.append({
            "name": p,
            **({"id": "other"} if p == "other" else {}),
            "tokens": info["tokens"],
            "cost": round(info["cost"], 2),
            "unpriced_tokens": info["unpriced_tokens"],
            "share": round(100 * info["tokens"] / total_tok),
            "trend": info["trend"],
        })

    # Every calendar day of the last week since the first use in range: a day without use is a zero, not left out.
    today = datetime.fromtimestamp(now / 1000).date()
    week = [(today - timedelta(days=i)).isoformat() for i in range(6, -1, -1)]
    days_sorted = [d for d in week if by_day and d >= min(by_day)]
    daily = []
    for d in days_sorted:
        dt = datetime.fromisoformat(d).date()
        idx = (dt.weekday() + 1) % 7
        daily.append({"day": DAY_IDS[idx], "by": [by_day[d].get(p, 0) for p in keep]})

    model_total = sum(by_model.values()) or 1
    models = [
        {"name": name, "share": round(100 * tok / model_total)}
        for name, tok in sorted(by_model.items(), key=lambda kv: -kv[1])[:8]
    ]

    weekly = {}
    for prov, win in (weekly_windows or {}).items():
        if not isinstance(win, dict):
            continue
        start = win.get("start")
        end = win.get("end")
        if start is None or end is None:
            continue
        start, end = int(start), int(end)
        span_ms = max(1, end - start)
        bucket_ms = max(1, span_ms // N_BUCKETS)
        buckets: list = []
        cur_i = int((now - start) // bucket_ms) if now >= start else -1
        for i in range(N_BUCKETS):
            b0 = start + i * bucket_ms
            b1 = b0 + bucket_ms
            if b0 >= end or i > cur_i:
                buckets.append(null_bucket(len(keep)))
                continue
            counts = [0] * len(keep)
            for e in events_all:
                if e["provider"] != prov:
                    continue
                if e["t"] < b0 or e["t"] >= b1:
                    continue
                try:
                    counts[keep.index(e["project"])] += e["tokens"]
                except ValueError:
                    counts[-1] += e["tokens"]
            buckets.append(counts)
        weekly[prov] = {
            "start": start,
            "end": end,
            "bucket_ms": bucket_ms,
            "buckets": buckets,
            "burn": build_burn(events_all, keep, prov, now, win.get("used"), start),
        }

    return {
        "at": now,
        "range": range_key,
        "totals": totals,
        "projects": projects,
        "daily": daily,
        "models": models,
        "weekly": weekly,
    }


def null_bucket(n: int):
    return None


def parse_args(argv: list[str]) -> tuple[str, list[dict], dict]:
    range_key = "7d"
    spaces: list[dict] = []
    weekly: dict = {}
    i = 0
    while i < len(argv):
        a = argv[i]
        if a in RANGE_MS:
            range_key = a
        elif a.startswith("["):
            spaces = json.loads(a)
        elif a.startswith("{"):
            weekly = json.loads(a)
        i += 1
    return range_key, spaces, weekly


def main() -> None:
    range_key, spaces, weekly = parse_args(sys.argv[1:])
    if range_key not in RANGE_MS:
        range_key = "7d"
    emit(build(range_key, spaces, weekly, accounts.accounts()))


if __name__ == "__main__":
    try:
        main()
    except Exception as e:
        fail(str(e))
