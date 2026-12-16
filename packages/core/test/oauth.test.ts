import { describe, expect, it } from "vitest";
import { isAllowedRedirectUri, isPublicAddress, redirectUriMatches, wwwAuthenticate, oauthConfig } from "../src/index.js";

describe("OAuth redirect URIs", () => {
  it.each([
    ["https://app.example.com/cb", true],
    ["http://localhost:8080/callback", true],
    ["http://127.0.0.1/callback", true],
    ["http://[::1]:9000/cb", true],
    ["http://example.com/cb", false],
    ["http://localhost.evil.com/cb", false],
    ["javascript:alert(1)", false],
    ["https://app.example.com/cb#frag", false],
    ["https://user:pw@app.example.com/cb", false],
  ])("%s allowed=%s", (uri, ok) => expect(isAllowedRedirectUri(uri)).toBe(ok));

  it("matches exactly, or any port on the same loopback host and path", () => {
    expect(redirectUriMatches(["http://127.0.0.1/callback"], "http://127.0.0.1:51234/callback")).toBe(true);
    expect(redirectUriMatches(["http://127.0.0.1/callback"], "http://localhost:51234/callback")).toBe(false);
    expect(redirectUriMatches(["http://127.0.0.1/callback"], "http://127.0.0.1:51234/other")).toBe(false);
    expect(redirectUriMatches(["https://a.test/cb"], "https://a.test:8443/cb")).toBe(false);
    expect(redirectUriMatches(["https://a.test/cb"], "https://a.test/cb")).toBe(true);
  });
});

describe("SSRF guard for client metadata documents", () => {
  it.each([
    ["8.8.8.8", true],
    ["2606:4700::1111", true],
    ["127.0.0.1", false],
    ["10.1.2.3", false],
    ["172.20.0.1", false],
    ["192.168.1.1", false],
    ["169.254.169.254", false],
    ["100.64.0.1", false],
    ["0.0.0.0", false],
    ["::1", false],
    ["fd00::1", false],
    ["fe80::1", false],
    ["::ffff:10.0.0.1", false],
    ["not-an-ip", false],
  ])("%s public=%s", (ip, ok) => expect(isPublicAddress(ip)).toBe(ok));
});

it("401 challenge points at the protected resource metadata", () => {
  const cfg = oauthConfig("https://api.example.com/", "https://app.example.com");
  expect(cfg.resource).toBe("https://api.example.com/mcp");
  expect(wwwAuthenticate(cfg, "invalid_token")).toBe('Bearer resource_metadata="https://api.example.com/.well-known/oauth-protected-resource/mcp", scope="devmemory", error="invalid_token"');
});
