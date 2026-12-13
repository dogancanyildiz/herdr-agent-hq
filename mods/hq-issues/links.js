// Pure helpers (no herdr import) so node can test them.

// The program and arguments that open a web link in the browser, or null for anything
// that isn't one: an issue author picks links, and a local path would start a program.
// The url is one argument, never part of a shell string.
export function opener(url, platform) {
  if (!/^https?:\/\/\S+$/i.test(String(url ?? ""))) return null;
  // rundll32, not `cmd /c start`: cmd would read & in the url as a command separator.
  if (platform === "windows") return ["rundll32", ["url.dll,FileProtocolHandler", url]];
  return [platform === "macos" ? "open" : "xdg-open", [url]];
}

// Body images are fetched only from GitHub's own hosts, so opening an issue sends no
// request to a host its author chose (nor to localhost or the LAN).
export function githubImage(url) {
  // Host as letters, digits, dots and dashes only: no user@, no :port, no backslash tricks.
  const host = /^https:\/\/([a-z\d.-]+)(?:[/?#]|$)/i.exec(String(url ?? ""))?.[1]?.toLowerCase();
  if (!host) return false;
  return host === "github.com" || host.endsWith(".githubusercontent.com")
    || /^github-production-user-asset-[a-z\d]+\.s3\.amazonaws\.com$/.test(host);
}
