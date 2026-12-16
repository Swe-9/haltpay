// Unit tests for the optional Vercel function api/ai.js (not deployed). Run: node --test tests/api.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import handler from "../api/ai.js";

const SITE = { host: "haltpay.test", origin: "https://haltpay.test" };
let visitor = 0;
function call(method, { body, headers = {}, env = {} } = {}) {
  const saved = { ...process.env };
  Object.assign(process.env, env);
  for (const k of ["OPENAI_API_KEY", "ACCESS_CODE", "OPENAI_MODEL", "RATE_LIMIT", "ALLOWED_ORIGINS"]) if (!(k in env)) delete process.env[k];
  const res = { code: 0, body: null, headers: {}, setHeader(k, v) { this.headers[k] = v; }, status(c) { this.code = c; return this; }, json(b) { this.body = b; return this; } };
  const h = { ...SITE, "x-forwarded-for": `10.0.0.${++visitor}`, ...headers };
  return Promise.resolve(handler({ method, body, headers: h }, res)).then(() => { process.env = saved; return res; });
}
const okFetch = (content = "ok") => async () => new Response(JSON.stringify({ choices: [{ message: { content } }] }), { status: 200 });

test("only answers requests from the site itself or listed origins", async () => {
  const realFetch = globalThis.fetch;
  globalThis.fetch = okFetch();
  try {
    const msg = { messages: [{ role: "user", content: "hi" }] };
    assert.equal((await call("POST", { env: { OPENAI_API_KEY: "k" }, body: msg, headers: { origin: "https://elsewhere.example" } })).code, 403);
    assert.equal((await call("POST", { env: { OPENAI_API_KEY: "k" }, body: msg, headers: { origin: undefined } })).code, 403, "no Origin or Referer is refused");
    assert.equal((await call("POST", { env: { OPENAI_API_KEY: "k" }, body: msg, headers: { origin: undefined, referer: "https://haltpay.test/#/app/assistant" } })).code, 200);
    assert.equal((await call("POST", { env: { OPENAI_API_KEY: "k", ALLOWED_ORIGINS: "https://partner.example" }, body: msg, headers: { origin: "https://partner.example" } })).code, 200);
  } finally { globalThis.fetch = realFetch; }
});

test("limits questions per visitor", async () => {
  const realFetch = globalThis.fetch;
  globalThis.fetch = okFetch();
  try {
    const opts = { env: { OPENAI_API_KEY: "k", RATE_LIMIT: "2" }, body: { messages: [{ role: "user", content: "hi" }] }, headers: { "x-forwarded-for": "203.0.113.9" } };
    assert.equal((await call("POST", opts)).code, 200);
    assert.equal((await call("POST", opts)).code, 200);
    const third = await call("POST", opts);
    assert.equal(third.code, 429);
    assert.match(third.body.error, /Too many questions/);
  } finally { globalThis.fetch = realFetch; }
});

test("retries a busy model once, then falls back to the next model, and stops on other errors", async () => {
  const realFetch = globalThis.fetch;
  const tried = [];
  globalThis.fetch = async (url, init) => { const { model } = JSON.parse(init.body); tried.push(model); return model === "busy" ? new Response("high demand", { status: 503 }) : new Response(JSON.stringify({ choices: [{ message: { content: `from ${model}` } }] }), { status: 200 }); };
  try {
    const r = await call("POST", { env: { OPENAI_API_KEY: "k", OPENAI_MODEL: "busy, steady" }, body: { messages: [{ role: "user", content: "hi" }] } });
    assert.deepEqual(r.body, { content: "from steady", model: "steady" });
    assert.deepEqual(tried, ["busy", "busy", "steady"], "a busy model is retried once before the next model");
    globalThis.fetch = async () => new Response("bad key", { status: 401 });
    const bad = await call("POST", { env: { OPENAI_API_KEY: "k", OPENAI_MODEL: "a,b" }, body: { messages: [{ role: "user", content: "hi" }] } });
    assert.equal(bad.code, 502);
    assert.match(bad.body.error, /401/);
    const status = await call("GET", { env: { OPENAI_API_KEY: "k", OPENAI_MODEL: "first, second" } });
    assert.equal(status.body.model, "first");
  } finally { globalThis.fetch = realFetch; }
});

test("GET reports configuration without exposing the key", async () => {
  const off = await call("GET");
  assert.equal(off.code, 200);
  assert.deepEqual(off.body, { configured: false, model: null, access_code_required: false });
  const on = await call("GET", { env: { OPENAI_API_KEY: "sk-test", ACCESS_CODE: "1234" } });
  assert.equal(on.body.configured, true);
  assert.equal(on.body.access_code_required, true);
  assert.ok(!JSON.stringify(on.body).includes("sk-test"));
  assert.equal(on.headers["Cache-Control"], "no-store");
});

test("rejects unsupported methods, missing key, bad access code and empty input", async () => {
  assert.equal((await call("PUT")).code, 405);
  assert.equal((await call("POST", { body: { messages: [{ role: "user", content: "hi" }] } })).code, 503);
  assert.equal((await call("POST", { env: { OPENAI_API_KEY: "k", ACCESS_CODE: "abc" }, headers: { "x-access-code": "nope" }, body: { messages: [{ role: "user", content: "hi" }] } })).code, 401);
  assert.equal((await call("POST", { env: { OPENAI_API_KEY: "k" }, body: "{not json" })).code, 400);
  assert.equal((await call("POST", { env: { OPENAI_API_KEY: "k" }, body: { messages: [] } })).code, 400);
});

test("forwards a sanitised request and returns the model's answer", async () => {
  const realFetch = globalThis.fetch;
  let sent = null;
  globalThis.fetch = async (url, init) => { sent = { url, init: { ...init, body: JSON.parse(init.body) } }; return new Response(JSON.stringify({ choices: [{ message: { content: "ok" } }] }), { status: 200 }); };
  try {
    const r = await call("POST", { env: { OPENAI_API_KEY: "k", OPENAI_MODEL: "m1" }, body: JSON.stringify({ messages: [{ role: "hacker", content: "x".repeat(50000) }], model: "other", max_tokens: 99999, temperature: 7 }) });
    assert.equal(r.code, 200);
    assert.deepEqual(r.body, { content: "ok", model: "m1" });
    assert.match(sent.url, /\/chat\/completions$/);
    assert.equal(sent.init.headers.Authorization, "Bearer k");
    assert.equal(sent.init.body.model, "m1", "browser cannot override the model unless allowed");
    assert.equal(sent.init.body.messages[0].role, "user", "unknown roles are coerced");
    assert.equal(sent.init.body.messages[0].content.length, 40000, "content is truncated");
    assert.equal(sent.init.body.max_tokens, 2000);
    assert.equal(sent.init.body.temperature, 1);
  } finally { globalThis.fetch = realFetch; }
});

test("reports upstream failures as 502", async () => {
  const realFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response("rate limited", { status: 429 });
  try {
    const r = await call("POST", { env: { OPENAI_API_KEY: "k" }, body: { messages: [{ role: "user", content: "hi" }] } });
    assert.equal(r.code, 502);
    assert.match(r.body.error, /429/);
  } finally { globalThis.fetch = realFetch; }
});
