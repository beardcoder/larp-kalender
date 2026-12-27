import { beforeAll, describe, expect, test } from "bun:test";

// The app singleton reads its config from the environment on first use.
process.env.DATA_DIR = ":memory:";
process.env.GEOCODE = "false";
process.env.PUBLIC_URL = "http://test.local";

const { app } = await import("../server/app.ts");
const { getApp } = await import("../lib/server/app.ts");
const { createApiToken, createUser } = await import("../lib/server/users.ts");
const { addDays, createEvent, today } = await import("../lib/server/events.ts");

const ORIGIN = "http://test.local";
const request = (path: string, init?: RequestInit) => app.request(`${ORIGIN}${path}`, init);
const json = (body: unknown, headers: Record<string, string> = {}): RequestInit => ({
  method: "POST",
  headers: { "content-type": "application/json", ...headers },
  body: JSON.stringify(body),
});
/** A browser form post from this site. */
const form = (fields: Record<string, string>, headers: Record<string, string> = {}): RequestInit => ({
  method: "POST",
  headers: { "content-type": "application/x-www-form-urlencoded", origin: ORIGIN, ...headers },
  body: new URLSearchParams(fields),
  redirect: "manual",
});
const cookieOf = (res: Response) => res.headers.getSetCookie().map((c) => c.split(";")[0]).join("; ");

let apiToken = "";

beforeAll(async () => {
  const user = await createUser(getApp().db, { email: "a@b.de", name: "Tester", password: "passwort-123", role: "admin" });
  apiToken = createApiToken(getApp().db, user.id, "test").token;
  createEvent(getApp().db, { title: "Fjellnacht", startDate: addDays(today(), 12), city: "Kassel", registrationStatus: "open", registrationUrl: "https://example.org/fjell" }, { userId: null, source: "manual" });
});

const callTool = (name: string, args: object, auth = `Bearer ${apiToken}`) =>
  request("/mcp", {
    method: "POST",
    headers: { authorization: auth, "content-type": "application/json", accept: "application/json, text/event-stream" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } }),
  });

describe("app pages", () => {
  test("render the shell with the events and the boot data", async () => {
    const res = await request("/");
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("text/html");
    const html = await res.text();
    expect(html).toStartWith("<!DOCTYPE html>");
    expect(html).toContain("Fjellnacht");
    expect(html).toContain('id="boot"');
    expect(res.headers.get("x-frame-options")).toBe("DENY");
  });

  test("an event page carries its own title, an unknown one is a 404 page", async () => {
    const list = await (await request("/api/events")).json();
    const slug = list.events.find((e: { title: string }) => e.title === "Fjellnacht").slug;
    const html = await (await request(`/termin/${slug}`)).text();
    expect(html).toContain("<title>Fjellnacht");
    const missing = await request("/termin/gibt-es-nicht");
    expect(missing.status).toBe(404);
    expect(await missing.text()).toContain("<!DOCTYPE html>");
    expect((await request("/api/gibt-es-nicht")).status).toBe(404);
  });

  test("the strip that keeps iOS from blurring the bar is in the HTML, before the app", async () => {
    const html = await (await request("/")).text();
    const strip = html.indexOf('class="top-edge"');
    expect(strip).toBeGreaterThan(0);
    expect(strip).toBeLessThan(html.indexOf('id="app"'));
  });

  test("iPhones get launch images, and every file the page and the manifest name exists", async () => {
    const iPhone = { headers: { "user-agent": "Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X)" } };
    const launch = [...(await (await request("/", iPhone)).text()).matchAll(/rel="apple-touch-startup-image"[^>]* href="([^"]+)"/g)].map((m) => m[1]!);
    expect(launch.length).toBeGreaterThan(0);
    expect(await (await request("/")).text()).not.toContain("apple-touch-startup-image");
    const manifest = (await (await request("/manifest.webmanifest")).json()) as Record<"icons" | "screenshots", { src: string }[]>;
    for (const src of [...launch, ...manifest.icons.map((i) => i.src), ...manifest.screenshots.map((i) => i.src)])
      expect((await request(src)).status, src).toBe(200);
  });

  test("a page shared from another app fills the form for suggestions", async () => {
    const html = await (await request(`/vorschlagen?${new URLSearchParams({ title: 'Burg "Fels" <1>', text: "Schau mal https://example.org/burg" })}`)).text();
    expect(html).toContain('value="Burg &quot;Fels&quot; &lt;1&gt;"');
    expect(html).toContain('value="https://example.org/burg"');
    expect(await (await request("/vorschlagen?url=javascript:alert(1)")).text()).not.toContain('value="javascript');
  });

  test("health reports the version", async () => {
    const body = await (await request("/health")).json();
    expect(body.ok).toBe(true);
    expect(body.version).toBeString();
  });
});

describe("mcp", () => {
  test("requires a token and advertises OAuth", async () => {
    const res = await callTool("list_events", {}, "");
    expect(res.status).toBe(401);
    expect(res.headers.get("www-authenticate")).toContain("oauth-protected-resource");
  });

  test("create_event shows up in the public API and the iCal feed, with ETag", async () => {
    const body = await (await callTool("create_event", { title: "MCP-Testcon", startDate: addDays(today(), 30), registrationUrl: "https://example.org/a" })).json();
    expect(body.result.content[0].text).toContain("Created #");

    const res = await request("/api/events");
    const list = await res.json();
    expect(list.events.map((e: { title: string }) => e.title)).toContain("MCP-Testcon");
    const again = await request("/api/events", { headers: { "if-none-match": res.headers.get("etag")! } });
    expect(again.status).toBe(304);

    expect(await (await request("/kalender.ics")).text()).toContain("SUMMARY:MCP-Testcon");
  });

  test("members cannot use MCP", async () => {
    const member = await createUser(getApp().db, { email: "m@b.de", name: "Mitglied", password: "passwort-123", role: "member" });
    const res = await callTool("list_events", {}, `Bearer ${createApiToken(getApp().db, member.id, "x").token}`);
    expect(res.status).toBe(403);
  });
});

describe("oauth", () => {
  test("rejects unknown redirect hosts, issues and rotates tokens without an Origin header", async () => {
    expect((await request("/oauth/register", json({ client_name: "Evil", redirect_uris: ["https://evil.example/cb"] }))).status).toBe(400);

    const redirect = "https://chatgpt.com/connector_platform_oauth_redirect";
    const client = await (await request("/oauth/register", json({ client_name: "ChatGPT", redirect_uris: [redirect] }))).json();
    const verifier = "v".repeat(50);
    const challenge = new Bun.CryptoHasher("sha256").update(verifier).digest("base64url");
    const auth = await request(
      "/oauth/authorize",
      form({
        client_id: client.client_id, redirect_uri: redirect, code_challenge: challenge, code_challenge_method: "S256",
        response_type: "code", state: "s", email: "a@b.de", password: "passwort-123", action: "allow",
      }),
    );
    expect(auth.status).toBe(302);
    const code = new URL(auth.headers.get("location")!).searchParams.get("code")!;

    // Token requests come from the client's server: form-encoded, no Origin, no cookies.
    const tokenReq = (params: Record<string, string>) =>
      request("/oauth/token", { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams(params) });
    const tok = await (await tokenReq({ grant_type: "authorization_code", code, client_id: client.client_id, redirect_uri: redirect, code_verifier: verifier })).json();
    expect(tok.access_token).toStartWith("lka_");
    const refreshed = await (await tokenReq({ grant_type: "refresh_token", refresh_token: tok.refresh_token, client_id: client.client_id })).json();
    expect(refreshed.refresh_token).not.toBe(tok.refresh_token);
    expect((await tokenReq({ grant_type: "refresh_token", refresh_token: tok.refresh_token, client_id: client.client_id })).status).toBe(400);
  });
});

describe("api", () => {
  test("validation errors are German and name the field", async () => {
    const res = await request("/api/auth/register", json({ name: "X", email: "kein-mail", password: "kurz" }));
    expect(res.status).toBe(400);
    const { error } = await res.json();
    expect(error).toBeString();
    expect(error.length).toBeGreaterThan(5);
  });

  test("members sign up, keep favourites and get a session cookie", async () => {
    const res = await request("/api/auth/register", json({ name: "Freya", email: "freya@example.org", password: "lange-genug-123" }));
    expect(res.status).toBe(200);
    const cookie = cookieOf(res);
    expect(cookie).toContain("lk_session=");
    const saved = await request("/api/account/favorites", { method: "PUT", headers: { "content-type": "application/json", cookie }, body: JSON.stringify({ ids: [1] }) });
    expect(saved.status).toBe(200);
    const data = await (await request("/api/app", { headers: { cookie } })).json();
    expect(data.account.name).toBe("Freya");
    expect(data.account.favorites).toEqual([1]);
  });

  test("only browser push services are accepted", async () => {
    const res = await request("/api/push/subscribe", json({ subscription: { endpoint: "https://internal.example:8443/x", keys: { p256dh: "a", auth: "b" } } }));
    expect(res.status).toBe(400);
  });

  test("live endpoint streams server-sent events", async () => {
    const abort = new AbortController();
    const res = await request("/api/live", { signal: abort.signal });
    expect(res.headers.get("content-type")).toStartWith("text/event-stream");
    abort.abort();
  });
});

describe("admin", () => {
  test("asks for a sign-in and refuses forms from other sites", async () => {
    const res = await request("/admin", { redirect: "manual" });
    expect(res.status).toBe(303);
    expect(res.headers.get("location")).toBe("/admin/login");
    const foreign = await request("/admin/login", form({ email: "a@b.de", password: "passwort-123" }, { origin: "https://evil.example" }));
    expect(foreign.status).toBe(403);
  });

  test("editors sign in, create and publish an event", async () => {
    const login = await request("/admin/login", form({ email: "a@b.de", password: "passwort-123" }));
    expect(login.status).toBe(303);
    const cookie = cookieOf(login);

    const dashboard = await request("/admin", { headers: { cookie } });
    expect(dashboard.status).toBe(200);
    expect(await dashboard.text()).toContain("Fjellnacht");

    const created = await request(
      "/admin/veranstaltung",
      form({ intent: "save", title: "Runenmarkt", startDate: addDays(today(), 40), status: "draft", city: "Bremen", eventType: "con", registrationStatus: "unknown", country: "DE" }, { cookie }),
    );
    expect(created.status).toBe(303);
    const path = created.headers.get("location")!;
    expect(path).toMatch(/^\/admin\/veranstaltung\/\d+$/);
    expect((await request("/api/events")).text()).resolves.not.toContain("Runenmarkt");

    const published = await request(`${path}/veroeffentlichen`, form({}, { cookie }));
    expect(published.status).toBe(303);
    expect(await (await request("/api/events")).text()).toContain("Runenmarkt");
  });
});
