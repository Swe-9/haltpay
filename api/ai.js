// Vercel function: optional proxy to an OpenAI-compatible model that keeps the API key on the server.
// The application works without it. Requests carry summarised findings only.
//
// Environment variables (Vercel → Project → Settings → Environment Variables):
//   OPENAI_API_KEY        required to enable the hosted model
//   OPENAI_BASE_URL       optional, default https://api.openai.com/v1 (Groq, OpenRouter, Together, Gemini's OpenAI endpoint…)
//   OPENAI_MODEL          optional, default gpt-4o-mini
//   ACCESS_CODE           optional; browsers must send the same code (x-access-code header)
//   ALLOW_MODEL_OVERRIDE  optional "true" lets the browser choose the model name

const ROLES = new Set(["system", "user", "assistant"]);

export default async function handler(req, res) {
  const key = process.env.OPENAI_API_KEY;
  const base = (process.env.OPENAI_BASE_URL || "https://api.openai.com/v1").replace(/\/+$/, "");
  const model = process.env.OPENAI_MODEL || "gpt-4o-mini";
  const accessCode = process.env.ACCESS_CODE || "";
  res.setHeader("Cache-Control", "no-store");

  if (req.method === "GET") return res.status(200).json({ configured: Boolean(key), model: key ? model : null, access_code_required: Boolean(accessCode) });
  if (req.method !== "POST") return res.status(405).json({ error: "Method not allowed" });
  if (!key) return res.status(503).json({ error: "The hosted model is not configured. Set OPENAI_API_KEY in the Vercel project and redeploy." });
  if (accessCode && req.headers["x-access-code"] !== accessCode) return res.status(401).json({ error: "Invalid or missing access code (Data & settings > Assistant model > Access code)." });

  let body = req.body;
  if (typeof body === "string") { try { body = JSON.parse(body || "{}"); } catch { return res.status(400).json({ error: "Invalid JSON body" }); } }
  body = body || {};
  const messages = Array.isArray(body.messages)
    ? body.messages.slice(-16).map((m) => ({ role: ROLES.has(m && m.role) ? m.role : "user", content: String((m && m.content) || "").slice(0, 40000) }))
    : [];
  if (!messages.length) return res.status(400).json({ error: "messages[] is required" });

  const payload = {
    model: (process.env.ALLOW_MODEL_OVERRIDE === "true" && body.model) || model,
    messages,
    temperature: Math.max(0, Math.min(1, Number(body.temperature ?? 0.2) || 0)),
    max_tokens: Math.max(16, Math.min(2000, Number(body.max_tokens) || 1200)),
  };
  try {
    const r = await fetch(`${base}/chat/completions`, { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` }, body: JSON.stringify(payload) });
    const text = await r.text();
    if (!r.ok) return res.status(502).json({ error: `Upstream AI returned HTTP ${r.status}: ${text.slice(0, 300)}` });
    const data = JSON.parse(text);
    return res.status(200).json({ content: data.choices?.[0]?.message?.content ?? "", model: payload.model });
  } catch (e) {
    return res.status(502).json({ error: `AI request failed: ${e.message}` });
  }
}
