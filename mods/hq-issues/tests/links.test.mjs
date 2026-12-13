// hq-issues: links open with the platform's own opener, the url as one argument and only
// for web links; body images are fetched only from GitHub's hosts.
import assert from "node:assert/strict";
import test from "node:test";
import { opener, githubImage } from "../links.js";

test("opener picks the platform's program and passes the url as one argument", () => {
  const url = "https://github.com/o/r/issues/1?a=1&b=2";
  assert.deepEqual(opener(url, "macos"), ["open", [url]]);
  assert.deepEqual(opener(url, "linux"), ["xdg-open", [url]]);
  assert.deepEqual(opener(url, "windows"), ["rundll32", ["url.dll,FileProtocolHandler", url]]);
  assert.deepEqual(opener("http://example.com/x", "macos"), ["open", ["http://example.com/x"]]);
});

test("opener refuses anything that isn't a web link", () => {
  for (const url of ["/Applications/Calculator.app", "file:///etc/passwd", "\\\\server\\share\\x.exe", "javascript:alert(1)",
    "ftp://example.com/x", "-a Terminal", "https://a b", "", null, undefined]) {
    for (const platform of ["macos", "linux", "windows"]) assert.equal(opener(url, platform), null, `${url} on ${platform}`);
  }
});

test("githubImage allows GitHub's image hosts", () => {
  for (const url of [
    "https://github.com/user-attachments/assets/abc",
    "https://github.com/o/r/assets/1/abc",
    "https://user-images.githubusercontent.com/1/abc.png",
    "https://private-user-images.githubusercontent.com/1/abc.png?jwt=x",
    "https://camo.githubusercontent.com/abc",
    "https://github-production-user-asset-6210df.s3.amazonaws.com/1/abc.png",
  ]) assert.equal(githubImage(url), true, url);
});

test("githubImage refuses other hosts, http, ports, user info and look-alikes", () => {
  for (const url of [
    "https://example.com/a.png", "http://github.com/a.png", "http://localhost:8080/a.png", "https://127.0.0.1/a.png",
    "https://192.168.1.10/a.png", "https://github.com.evil.com/a.png", "https://evilgithub.com/a.png",
    "https://githubusercontent.com.evil.com/a.png", "https://evil.com/#.githubusercontent.com", "https://github.com@evil.com/a.png",
    "https://github.com:8443/a.png", "https://evil.com\\@github.com/a.png", "https://github-production-user-asset-x.s3.amazonaws.com.evil.com/a",
    "https://other-bucket.s3.amazonaws.com/a.png", "", null,
  ]) assert.equal(githubImage(url), false, String(url));
});
