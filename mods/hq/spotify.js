// Status bar strip for the Spotify app open on this Mac, driven by osascript. No account, token
// or network: the app is already signed in. This view runs its own exec (an exception to "only
// data.js execs"): a 2 s now-playing poll and one-shot button actions.

import { div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { checking, exec, window } from "herdr";
import { P } from "./kit.js";
import { t } from "./i18n/index.js";

// <pure>
// Unit separator: can't appear in a track or artist name, unlike any printable character.
export const SEP = "\u001f";
const guard = (body) => `if application "Spotify" is running then\n${body}\nelse\n  return "closed"\nend if`;
// Position goes out as whole milliseconds: a real ("12,5" under tr_TR) would depend on the locale.
export const readScript = guard(`  tell application "Spotify"
    set s to (player state as string)
    set t to current track
    set d to (duration of t) as integer
    set p to (round ((player position) * 1000)) as integer
    set a to artist of t
    if a is missing value then set a to ""
    set n to name of t
    if n is missing value then set n to ""
    set u to ASCII character 31
    return s & u & d & u & p & u & a & u & n
  end tell`);
export const actionScript = (action) => guard(`  tell application "Spotify" to ${action}`);

const EMPTY = { state: "empty", name: "", artist: "", duration: 0, position: 0 };

/** "playing␟198000␟42500␟Artist␟Name" -> { state, name, artist, duration (ms), position (ms) }. */
export function parseSpotify(raw) {
  const text = String(raw ?? "").replace(/\n$/, "");
  if (!text.trim()) return { ...EMPTY };
  if (text.trim() === "closed") return { ...EMPTY, state: "closed" };
  const [state, duration, position, artist = "", ...name] = text.split(SEP);
  const num = (v) => (Number.isFinite(Number(v)) ? Math.max(0, Number(v)) : 0);
  const clean = (v) => (v === "missing value" ? "" : v);
  return { state: state || "empty", name: clean(name.join(SEP)), artist: clean(artist), duration: num(duration), position: num(position) };
}

/** -1743: the person refused (or hasn't allowed) Automation for Spotify. */
export const deniedOf = (r) => r?.code !== 0 && String(r?.stderr ?? "").includes("-1743");
// </pure>

const DENIED_RETRY = 15; // polls: a denial is checked again every ~30 s, not every 2 s

// AppleScript drives the Spotify app: macOS only. Elsewhere the strip is not drawn and never polls.
const onMac = () => window()?.platform === "macos";

export class SpotifyStrip {
  init(cx) {
    this.off = !checking() && !onMac();
    if (this.off) return;
    this.track = checking()
      ? { state: "playing", name: t("spotify.sampleTrack"), artist: t("spotify.sampleArtist"), duration: 240000, position: 82000 }
      : { ...EMPTY, state: "closed" };
    this.busy = false;
    this.denied = false;
    this.skip = 0;
    if (checking()) return;
    cx.timer.every(2000, (cx) => this.poll(cx));
    this.poll(cx);
  }

  poll(cx) {
    if (window()?.visible === false || this.busy) return;
    if (this.denied && this.skip-- > 0) return;
    this.busy = true;
    cx.spawn(async (cx) => {
      try {
        const r = await exec("osascript", ["-e", readScript], { timeout: 5000 });
        this.denied = deniedOf(r);
        if (this.denied) {
          this.skip = DENIED_RETRY;
          this.track = { ...EMPTY, state: "permission" };
        } else if (r?.code === 0) {
          this.track = parseSpotify(r.stdout);
        }
      } catch {
        // timeout or spawn failure: keep the last track, try again next tick
      } finally {
        this.busy = false;
        cx.notify();
      }
    });
  }

  act(command, cx) {
    if (this.denied || checking()) return;
    cx.spawn(async (cx) => {
      try {
        const r = await exec("osascript", ["-e", actionScript(command)], { timeout: 5000 });
        if (deniedOf(r)) { this.denied = true; this.skip = DENIED_RETRY; this.track = { ...EMPTY, state: "permission" }; }
      } catch { /* the next poll shows the real state */ }
      this.poll(cx); // reflect the new state now, not up to 2 s later
    });
  }

  render() {
    if (this.off) return div();
    if (this.track.state === "closed") return div().id("spotify-closed").flex_none().text_color(P.dim).child(t("spotify.closed"));
    if (this.track.state === "permission") {
      return div().id("spotify-permission").flex_none().text_color(P.yellow)
        .tooltip(t("spotify.permissionHint"))
        .child(t("spotify.permission"));
    }
    const track = this.track;
    const progress = track.duration ? Math.max(0, Math.min(100, (track.position * 100) / track.duration)) : 0;
    const title = track.name ? (track.artist ? `${track.name} — ${track.artist}` : track.name) : (track.artist || t("spotify.unknown"));
    const control = (id, label, command, tip) =>
      div().id(id).size(24).flex_none().flex().items_center().justify_center().cursor_pointer().text_color(P.mut).tooltip(tip)
        .hover((s) => s.text_color(P.fg).bg(P.raised)).on_click((_event, cx) => this.act(command, cx)).child(label);
    return h_flex().flex_1().min_w(150).max_w(520).gap(5).items_center().overflow_hidden()
      .child(div().flex_none().text_color(P.accent).text_size(16).child("♫"))
      .child(v_flex().flex_1().min_w(40).gap(3).overflow_hidden()
        .child(div().id("spotify-title").truncate().text_color(P.fg).tooltip(title).child(title))
        .child(div().w_full().h(2).bg(P.line2).child(div().h_full().w(`${progress}%`).bg(P.accent))))
      .child(control("spotify-previous", "⏮", "previous track", t("spotify.previous")))
      .child(control("spotify-play-pause", track.state === "playing" ? "⏸" : "▶", "playpause", t("spotify.playPause")))
      .child(control("spotify-next", "⏭", "next track", t("spotify.next")));
  }
}
