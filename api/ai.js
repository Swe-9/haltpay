// Vercel function: proxy to an OpenAI-compatible model that keeps the API key on the server.
// The application works without it. Requests carry summarised findings only.
//
// Environment variables (Vercel → Project → Settings → Environment Variables):
//   OPENAI_API_KEY        required to enable the hosted model
//   OPENAI_BASE_URL       optional, default https://api.openai.com/v1 (Groq, OpenRouter, Together, Gemini's OpenAI endpoint…)
//   OPENAI_MODEL          optional, default gpt-4o-mini; a comma-separated list is tried in order when a model is busy
//   ACCESS_CODE           optional; browsers must send the same code (x-access-code header)
//   ALLOW_MODEL_OVERRIDE  optional "true" lets the browser choose the model name
//   ALLOWED_ORIGINS       optional comma-separated extra origins allowed to call the function (the site itself is always allowed)
//   RATE_LIMIT            optional questions per visitor per 10 minutes, default 40

const ROLES = new Set(["system", "user", "assistant"]);
const RETRY = new Set([404, 408, 429, 500, 502, 503, 504]);
const BUSY = new Set([429, 503]); // worth one more try on the same model after a short pause
const WINDOW_MS = 10 * 60 * 1000, TIMEOUT_MS = 18000, BUDGET_MS = 45000, PAUSE_MS = 1200, MAX_CHARS = 60000;
const hits = new Map(); // per function instance; a best-effort limit, not a quota
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const modelList = () => (process.env.OPENAI_MODEL || "gpt-4o-mini").split(",").map((m) => m.trim()).filter(Boolean);
const hostOf = (u) => { try { return new URL(u).host; } catch { return ""; } };

// browsers send Origin (or at least Referer) with a POST; only this site and listed origins may call the model
function originAllowed(req) {
  const h = req.headers || {};
  const from = hostOf(h.origin || h.referer || "");
  if (!from) return false;
  const own = String(h["x-forwarded-host"] || h.host || "").split(",")[0].trim();
  const extra = (process.env.ALLOWED_ORIGINS || "").split(",").map((o) => hostOf(o.trim()) || o.trim()).filter(Boolean);
  return from === own || extra.includes(from) || /^(localhost|127\.0\.0\.1)(:\d+)?$/.test(from);
}

function overLimit(req) {
  const ip = String((req.headers || {})["x-forwarded-for"] || req.socket?.remoteAddress || "unknown").split(",")[0].trim();
  const now = Date.now(), max = Number(process.env.RATE_LIMIT) || 40;
  const recent = (hits.get(ip) || []).filter((t) => now - t < WINDOW_MS);
  recent.push(now);
  if (hits.size > 5000) hits.clear();
  hits.set(ip, recent);
  return recent.length > max;
}

export default async function handler(req, res) {
  const key = process.env.OPENAI_API_KEY;
  const base = (process.env.OPENAI_BASE_URL || "https://api.openai.com/v1").replace(/\/+$/, "");
  const models = modelList();
  const accessCode = process.env.ACCESS_CODE || "";
  res.setHeader("Cache-Control", "no-store");

  if (req.method === "GET") return res.status(200).json({ configured: Boolean(key), model: key ? models[0] : null, access_code_required: Boolean(accessCode) });
  if (req.method !== "POST") return res.status(405).json({ error: "Method not allowed" });
  if (!key) return res.status(503).json({ error: "The hosted model is not configured. Set OPENAI_API_KEY in the Vercel project and redeploy." });
  if (!originAllowed(req)) return res.status(403).json({ error: "The hosted model only answers requests from this site." });
  if (accessCode && req.headers["x-access-code"] !== accessCode) return res.status(401).json({ error: "Invalid or missing access code (Data & settings > Assistant model > Access code)." });
  if (overLimit(req)) return res.status(429).json({ error: "Too many questions in a short time. Please try again in a few minutes." });

  let body = req.body;
  if (typeof body === "string") { try { body = JSON.parse(body || "{}"); } catch { return res.status(400).json({ error: "Invalid JSON body" }); } }
  body = body || {};
  let messages = Array.isArray(body.messages)
    ? body.messages.slice(-16).map((m) => ({ role: ROLES.has(m && m.role) ? m.role : "user", content: String((m && m.content) || "").slice(0, 40000) }))
    : [];
  if (!messages.length) return res.status(400).json({ error: "messages[] is required" });
  // keep the newest turns within the overall size limit (the system prompt stays first)
  while (messages.length > 2 && messages.reduce((n, m) => n + m.content.length, 0) > MAX_CHARS) messages = [messages[0], ...messages.slice(2)];

  const candidates = process.env.ALLOW_MODEL_OVERRIDE === "true" && body.model ? [String(body.model)] : models;
  const common = {
    messages,
    temperature: Math.max(0, Math.min(1, Number(body.temperature ?? 0.2) || 0)),
    max_tokens: Math.max(16, Math.min(2000, Number(body.max_tokens) || 1200)),
  };
  // each model gets a second try when it is briefly busy; then the next model; all within a time budget
  let last = "no model was tried";
  const started = Date.now();
  models: for (const model of candidates) {
    for (let attempt = 0; attempt < 2; attempt++) {
      if (Date.now() - started > BUDGET_MS) break models;
      const ctrl = new AbortController(), timer = setTimeout(() => ctrl.abort(), Math.min(TIMEOUT_MS, BUDGET_MS + 10000 - (Date.now() - started)));
      try {
        const r = await fetch(`${base}/chat/completions`, { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` }, body: JSON.stringify({ model, ...common }), signal: ctrl.signal });
        const text = await r.text();
        if (r.ok) {
          const content = JSON.parse(text).choices?.[0]?.message?.content ?? "";
          if (content) return res.status(200).json({ content, model });
          last = `returned an empty answer (${model})`;
          continue models;
        }
        last = `returned HTTP ${r.status}: ${text.slice(0, 300)}`;
        if (!RETRY.has(r.status)) break models;
        if (!BUSY.has(r.status) || attempt) continue models;
      } catch (e) {
        last = e.name === "AbortError" ? `timed out (${model})` : `request failed: ${e.message}`;
        continue models;
      } finally { clearTimeout(timer); }
      await sleep(PAUSE_MS);
    }
  }
  return res.status(502).json({ error: `Upstream AI ${last}` });
}
