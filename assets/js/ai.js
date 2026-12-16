// Assistant and memo drafting. A language model answers when one is available: this site's model through
// /api/ai, the user's own Gemini or OpenAI key (called straight from the browser), or a local Ollama.
// The built-in rules engine answers otherwise. Models receive summarised findings only.
import { fmtDate, money, nameSimilarity, normName, pct } from "./util.js";
import { SIGNALS } from "./engine.js";
import { corpusSize } from "./ml.js";

// ---------------------------------------------------------------------------------------------
// LLM settings + client
// ---------------------------------------------------------------------------------------------
const KEY = "haltpay.llm";
export const DEFAULT_LLM = { provider: "builtin", base_url: "", model: "", api_key: "", access_code: "", temperature: 0.2 };
// providers that use the visitor's own key; the key stays in this browser and goes straight to the provider
export const OWN_KEY = {
  gemini: { name: "Google Gemini", base: "https://generativelanguage.googleapis.com/v1beta/openai", model: "gemini-3.1-flash-lite", keyUrl: "https://aistudio.google.com/apikey" },
  openai: { name: "OpenAI", base: "https://api.openai.com/v1", model: "gpt-4o-mini", keyUrl: "https://platform.openai.com/api-keys" },
};
export function loadLLM() { try { return { ...DEFAULT_LLM, ...JSON.parse(localStorage.getItem(KEY) || "{}") }; } catch (_) { return { ...DEFAULT_LLM }; } }
export function saveLLM(s) { try { localStorage.setItem(KEY, JSON.stringify(s)); } catch (_) { /* ignore */ } }
export const llmEnabled = (s) => !!s && (s.provider === "proxy" || (s.provider === "gemini" && !!s.api_key) || ((s.provider === "openai" || s.provider === "ollama") && !!s.model));
let lastHostedModel = "";
const modelOf = (s) => s.model || OWN_KEY[s.provider]?.model || "";
export function llmLabel(s) {
  if (!llmEnabled(s)) return "Built-in model";
  if (s.provider === "proxy") { const m = lastHostedModel || s.model; return `This site's AI${m ? ` · ${m}` : ""}`; }
  if (s.provider === "gemini") return `Your Gemini key · ${modelOf(s)}`;
  if (s.provider === "openai") return `${s.base_url ? "Your endpoint" : "Your OpenAI key"} · ${modelOf(s)}`;
  return `Ollama · ${s.model}`;
}
const baseUrl = (s) => (s.provider === "gemini" ? OWN_KEY.gemini.base : s.base_url ? s.base_url.replace(/\/+$/, "") : s.provider === "ollama" ? "http://localhost:11434" : OWN_KEY.openai.base);

export async function chat(s, messages, { maxTokens = 1200 } = {}) {
  if (!llmEnabled(s)) throw new Error("No AI model is configured.");
  let r;
  try {
    if (s.provider === "proxy") {
      r = await fetch("/api/ai", { method: "POST", headers: { "Content-Type": "application/json", ...(s.access_code ? { "x-access-code": s.access_code } : {}) },
        body: JSON.stringify({ messages, max_tokens: maxTokens, temperature: s.temperature, model: s.model || undefined }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || `AI proxy returned HTTP ${r.status}`);
      if (j.model) lastHostedModel = j.model;
      return j.content;
    }
    if (s.provider === "ollama") {
      r = await fetch(`${baseUrl(s)}/api/chat`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ model: s.model, messages, stream: false, options: { temperature: s.temperature, num_predict: maxTokens } }) });
      if (!r.ok) throw new Error(`Ollama returned HTTP ${r.status}`);
      return (await r.json()).message.content;
    }
    r = await fetch(`${baseUrl(s)}/chat/completions`, { method: "POST", headers: { "Content-Type": "application/json", ...(s.api_key ? { Authorization: `Bearer ${s.api_key}` } : {}) },
      body: JSON.stringify({ model: modelOf(s), messages, temperature: s.temperature, max_tokens: maxTokens }) });
    if (!r.ok) throw new Error(`${OWN_KEY[s.provider]?.name || "Model endpoint"} returned HTTP ${r.status}: ${providerMessage(await r.text())}`);
    return (await r.json()).choices?.[0]?.message?.content ?? "";
  } catch (e) {
    if (e instanceof TypeError) throw new Error(`Could not reach ${s.provider === "proxy" ? "/api/ai" : baseUrl(s)}. ${s.provider === "ollama" ? "Start Ollama with OLLAMA_ORIGINS set to this site." : "Check the URL and that it allows browser (CORS) requests."}`);
    throw e;
  }
}
// first readable error message from a provider's JSON error body
function providerMessage(text) {
  try { const j = JSON.parse(text); const e = Array.isArray(j) ? j[0]?.error : j.error; return String(e?.message || e || text).slice(0, 200); } catch (_) { return text.slice(0, 200); }
}
// the shared model is unusable for now (quota, rate limit, busy or not configured): the visitor can switch to a key of their own
export const isCapacityError = (msg) => /429|quota|rate|too many|high demand|busy|overloaded|timed out|503|502|500|not configured|empty answer/i.test(String(msg));
export async function proxyStatus() { try { const r = await fetch("/api/ai"); return r.ok ? await r.json() : { configured: false }; } catch (_) { return { configured: false }; } }
export async function testConnection(s) {
  if (!llmEnabled(s)) return { ok: true, message: "Built-in model active. No external service is used." };
  try { const t = await chat(s, [{ role: "user", content: "Reply with the single word: ready" }], { maxTokens: 40 }); return { ok: true, message: `Connected to ${llmLabel(s)}${String(t).trim() ? `: "${String(t).trim().slice(0, 30)}"` : ""}` }; }
  catch (e) { return { ok: false, message: e.message }; }
}

// ---------------------------------------------------------------------------------------------
// Context for the model (summaries only)
// ---------------------------------------------------------------------------------------------
function caseBrief(c) {
  return `${c.id} [${c.severity}, score ${c.score}] ${c.title}\n  ${c.headline}\n  Money: in payment run ${money(c.exposure)}, recoverable ${money(c.recoverable)}${c.attempted ? `, attempted via email ${money(c.attempted)}` : ""}\n  Evidence from: ${c.sources.join(", ")}\n  Signals: ${uniqDetails(c).slice(0, 7).join(" | ")}\n  Actions: ${c.actions.join("; ")}`;
}
const uniqDetails = (c) => [...new Set([...c.signals].sort((a, b) => (b.w ?? SIGNALS[b.code]?.w ?? 0) - (a.w ?? SIGNALS[a.code]?.w ?? 0)).map((s) => `${SIGNALS[s.code]?.label || s.code}: ${s.detail}`))];

export function contextFor(A, question = "") {
  const k = A.kpis;
  const q = normName(question);
  const vendorHits = A.vendors.filter((v) => !v.synthetic && q && (q.includes(normName(v.vendor_name)) || normName(v.vendor_name).split(" ").filter((w) => w.length > 4).some((w) => q.includes(w)))).slice(0, 3);
  return [
    `Data as of ${fmtDate(k.asOf)}: ${k.invoices} invoices, ${k.vendors} vendors, ${k.employees} employees, ${k.pos} POs, ${k.changes} vendor changes, ${k.emails} emails.`,
    `Next payment run ${k.runDate ? fmtDate(k.runDate) : "n/a"}: ${k.run.count} invoices worth ${money(k.run.total)}. Hold ${k.run.block.count} (${money(k.run.block.amount)}), review ${k.run.review.count} (${money(k.run.review.amount)}), release ${k.run.clear.count} (${money(k.run.clear.amount)}).`,
    `Recoverable from past payments: ${money(k.recoverable)}. Attempted email fraud blocked: ${money(k.attempted)}.`,
    `CASES:\n${A.cases.map(caseBrief).join("\n")}`,
    vendorHits.length ? `VENDORS MENTIONED:\n${vendorHits.map((v) => `${v.vendor_id} ${v.vendor_name}: risk ${v.risk}, spend ${money(v.spend)}, ${v.invoiceCount} invoices, flags: ${v.signals.map((s) => s.detail).join("; ") || "none"}`).join("\n")}` : "",
  ].filter(Boolean).join("\n\n");
}

const SYSTEM = `You are the payment assurance assistant in Group Finance at Reverra Materials, a lithium-ion battery recycler. You support the Finance Controller and accounts payable, and the teams that supply evidence: Procurement, HR, Operations, IT Security and Internal Audit. Answer ONLY from the findings provided.
Cite case IDs (C-01...) and invoice/vendor IDs. Use Indian number format with ₹ and lakh/crore where natural. Be concise and practical:
lead with the answer, then the evidence, then the next action. Findings are risk indicators, not proof of guilt; say so when naming people.`;

// why a model answer fell back to the built-in engine, worded for the user
function fallbackNote(llm, e) {
  const shared = llm.provider === "proxy";
  return { failed: shared ? "shared" : "own", error: e.message,
    note: shared && isCapacityError(e.message) ? "This site's AI is busy or has used its quota for now" : `${llmLabel(llm)} could not be used: ${e.message.replace(/[()]/g, "")}` };
}

export async function answer(A, question, llm, history = []) {
  if (llmEnabled(llm)) {
    try {
      const msgs = [{ role: "system", content: `${SYSTEM}\n\nFINDINGS:\n${contextFor(A, question)}` }, ...history.slice(-6), { role: "user", content: question }];
      const text = await chat(llm, msgs);
      if (!String(text).trim()) throw new Error("The model returned an empty answer.");
      return { text, source: llmLabel(llm) };
    } catch (e) {
      const f = fallbackNote(llm, e);
      return { text: `${offlineAnswer(A, question)}\n\n_(${f.note}. This answer is from the built-in engine.)_`, source: "Built-in model", failed: f.failed, error: f.error };
    }
  }
  return { text: offlineAnswer(A, question), source: "Built-in model" };
}

// ---------------------------------------------------------------------------------------------
// Built-in answers: intent routing over the analysis
// ---------------------------------------------------------------------------------------------
const bullet = (xs) => xs.map((x) => `- ${x}`).join("\n");
const caseLine = (c) => `**${c.id}** ${c.title} (${c.severity}${c.exposure ? `, ${money(c.exposure, { compact: true })} held` : ""}${c.recoverable ? `, ${money(c.recoverable, { compact: true })} recoverable` : ""}${c.attempted ? `, ${money(c.attempted, { compact: true })} attempted` : ""})`;

export function explainCase(c) {
  return `**${c.id} · ${c.title}**\n${c.headline}\n\n**Evidence** (from ${c.sources.join(", ")}):\n${bullet(uniqDetails(c).slice(0, 8))}\n\n**What to do:**\n${bullet(c.actions)}`;
}

export function offlineAnswer(A, question) {
  const q = question.toLowerCase();
  const k = A.kpis;
  const idm = q.match(/\bc-?\s?(\d{1,2})\b/);
  if (idm) {
    const c = A.cases.find((x) => x.id === `C-${idm[1].padStart(2, "0")}`);
    if (c) return explainCase(c);
  }
  const inv = A.invoices.find((i) => q.includes(i.doc_id.toLowerCase()) || (i.invoice_no.length > 4 && q.includes(i.invoice_no.toLowerCase())));
  if (inv) {
    return `**${inv.doc_id} · ${inv.invoice_no}** from ${inv.vendor_name}: ${money(inv.amount)}, status ${inv.status}${inv.payment_date ? ` (${fmtDate(inv.payment_date)})` : ""}.\nRisk **${inv.risk}/100 → ${inv.tier.toUpperCase()}**.\n${inv.signals.length ? bullet(inv.signals.map((s) => `${SIGNALS[s.code]?.label}: ${s.detail}`)) : "No risk signals."}${inv.caseId ? `\n\nPart of case **${inv.caseId}**.` : ""}`;
  }
  // people and vendors named in the question
  const emp = A.employees.find((e) => q.includes(e.name.toLowerCase()) || (e.name.split(" ")[1]?.length > 3 && q.includes(e.name.split(" ")[1].toLowerCase()) && q.includes(e.name.split(" ")[0].toLowerCase())));
  if (emp) {
    const cs = A.cases.filter((c) => c.employeeIds.includes(emp.emp_id) || c.signals.some((s) => s.detail.includes(emp.name)));
    const approved = A.invoices.filter((i) => i.approved_by === emp.user_id), entered = A.invoices.filter((i) => i.entered_by === emp.user_id);
    return `**${emp.name}**, ${emp.designation} (${emp.department}, ${emp.emp_id})${emp.approval_limit ? `, approval limit ${money(emp.approval_limit)}` : ""}.\nApproved ${approved.length} invoices, keyed ${entered.length}.\n${cs.length ? `Appears in:\n${bullet(cs.map(caseLine))}\n\nNote: these are risk indicators that need investigation, not proof of wrongdoing.` : "Not linked to any case."}`;
  }
  const vend = A.vendors.filter((v) => !v.synthetic).map((v) => [v, Math.max(q.includes(normName(v.vendor_name)) ? 1 : 0, ...normName(v.vendor_name).split(" ").filter((w) => w.length > 4).map((w) => (q.includes(w) ? 0.9 : 0)))]).filter(([, s]) => s > 0).sort((a, b) => b[1] - a[1])[0];
  if (vend) {
    const v = vend[0];
    const cs = A.cases.filter((c) => c.vendorIds.includes(v.vendor_id));
    return `**${v.vendor_name}** (${v.vendor_id}): risk **${v.risk}/100**, ${v.invoiceCount} invoices, ${money(v.spend)} billed, ${money(v.scheduled)} in the payment run.\n${v.signals.length ? `Vendor flags:\n${bullet(v.signals.map((s) => s.detail))}` : "No vendor-master flags."}${cs.length ? `\n\nCases:\n${bullet(cs.map(caseLine))}` : ""}`;
  }
  if (/(how much|at risk|exposure|held|hold|block|stop|payment run|this run|friday|release)/.test(q)) {
    const held = A.invoices.filter((i) => i.status === "Scheduled" && i.tier === "block").sort((a, b) => b.amount - a.amount);
    return `The ${k.runDate ? fmtDate(k.runDate) : "next"} payment run has **${k.run.count} invoices worth ${money(k.run.total)}**.\n- **Hold ${k.run.block.count}** worth **${money(k.run.block.amount)}**\n- Review ${k.run.review.count} worth ${money(k.run.review.amount)}\n- Release ${k.run.clear.count} worth ${money(k.run.clear.amount)}\n\nHeld:\n${bullet(held.map((i) => `${i.vendor_name} ${i.invoice_no}: ${money(i.amount)} (risk ${i.risk}): ${SIGNALS[i.signals.slice().sort((a, b) => (b.w ?? SIGNALS[b.code].w) - (a.w ?? SIGNALS[a.code].w))[0]?.code]?.label || ""}`))}`;
  }
  if (/(recover|already paid|paid twice|claw|refund)/.test(q)) {
    const cs = A.cases.filter((c) => c.recoverable > 0);
    return `**${money(k.recoverable)}** looks recoverable from payments already made:\n${bullet(cs.map((c) => `${c.id} ${c.title}: ${money(c.recoverable)}`))}\n\nPursue duplicates with a debit note or set-off against the vendor's next bill; route employee-linked payments through Legal and Internal Audit.`;
  }
  if (/(email|phish|bec|spoof|imperson|inbox|ceo)/.test(q)) {
    const bad = A.emails.filter((m) => m.tier !== "clear").sort((a, b) => b.score - a.score);
    return bad.length ? `${bad.length} email${bad.length > 1 ? "s" : ""} in the AP inbox look like payment fraud:\n${bullet(bad.map((m) => `**${m.email_id}** "${m.subject}" from ${m.from} · score ${Math.round(m.score * 100)}: ${m.flags[0]?.text || m.cues.map((c) => c.label).join(", ")}${m.changeGroups.length ? ` → **led to a bank-detail change**` : ""}`))}` : "No suspicious emails found in the inbox data.";
  }
  if (/(duplicate|twice|double)/.test(q)) {
    const cs = A.cases.filter((c) => /duplicate/.test(c.type));
    return cs.length ? `Duplicate billing found:\n${bullet(cs.map((c) => `${caseLine(c)}: ${c.headline}`))}` : "No duplicate invoices found.";
  }
  if (/(employee|shell|conflict|insider|own company|related party)/.test(q)) {
    const cs = A.cases.filter((c) => c.type === "shell_vendor");
    return cs.length ? cs.map(explainCase).join("\n\n") : "No vendor shares a PAN, bank account, phone or address with an employee.";
  }
  if (/(split|limit|threshold|authority|approval)/.test(q)) {
    const cs = A.cases.filter((c) => c.type === "split_invoice" || c.signals.some((s) => s.code === "LIMIT_CLUSTER" || s.code === "OVER_LIMIT"));
    return cs.length ? `Approval-limit findings:\n${bullet(cs.map((c) => `${caseLine(c)}: ${c.headline}`))}` : "No approval-limit problems found.";
  }
  if (/(first|priorit|start|urgent|most important|top)/.test(q)) {
    const top = [...A.cases].sort((a, b) => b.exposure + b.recoverable + b.attempted - (a.exposure + a.recoverable + a.attempted)).slice(0, 3);
    return `Start with these three. Together they cover ${money(top.reduce((s, c) => s + c.exposure + c.recoverable + c.attempted, 0), { compact: true })}:\n${top.map((c, i) => `${i + 1}. ${caseLine(c)}\n   → ${c.actions[0]}`).join("\n")}`;
  }
  if (/(feedstock|weigh|weight|grade|assay|chemistry|nmc|lfp|lco|black mass|scrap|lot|grn|lims|variance)/.test(q)) {
    const cs = A.cases.filter((c) => c.type === "feedstock_overbilling");
    const lots = A.invoices.filter((i) => i.overbill > 0);
    return cs.length ? `**${lots.length} feedstock lots** were billed above the weighbridge weight or at a higher battery chemistry than the lab assay found. Over-billing totals **${money(lots.reduce((s, i) => s + i.overbill, 0))}**.\n\n${cs.map(explainCase).join("\n\n")}` : "All feedstock lots reconcile with the weighbridge and the lab assay within tolerance.";
  }
  if (/(department|cross|function|hr|procurement|operations|it team|who owns)/.test(q)) {
    const by = {};
    for (const c of A.cases) for (const s of c.sources) by[s] = (by[s] || 0) + 1;
    return `Evidence came from ${Object.keys(by).length} departments:\n${bullet(Object.entries(by).sort((a, b) => b[1] - a[1]).map(([d, n]) => `**${d}**: in ${n} of ${A.cases.length} cases`))}\n\nThe shell vendor, for example, is only visible when the vendor master (Procurement) is joined to the employee master (HR). The bank-detail fraud needs the change log (Procurement) plus the inbox (IT) plus the payment run (Finance).`;
  }
  if (/(how|method|model|algorithm|work|ai|machine learning|explain)/.test(q)) {
    return `Payment Assurance combines five techniques:\n- **Entity resolution** links suppliers, employees and bank accounts across functions (PAN inside GSTIN, bank account, phone, address).\n- **Feedstock reconciliation** matches each battery lot's invoice to the weighbridge weight and the lab's chemistry assay.\n- **Statistics and machine learning**: an isolation forest (${A.ml.enabled ? `${A.ml.trees} trees, ${A.ml.flagged} invoices flagged` : "off"}), robust outlier scores, a bunching test at approval limits and Benford digit tests.\n- **Email screening**: a naive Bayes classifier (${corpusSize()} labelled examples) plus header checks for look-alike domains, impersonation and reply-to redirection.\n- **Explainable scoring**: each exception has a weight and they combine as 1 − Π(1 − w), so every score can be traced. Weights adapt when investigators confirm or dismiss cases.`;
  }
  if (/(summary|overview|status|what did you find|findings|report)/.test(q) || q.trim().length < 4) {
    return `**${A.cases.length} cases** from ${k.invoices} invoices (${k.cases.critical} critical).\n- Hold **${money(k.run.block.amount)}** in the ${k.runDate ? fmtDate(k.runDate) : "next"} run (${k.run.block.count} invoices)\n- Recover **${money(k.recoverable)}** already paid\n- Blocked **${money(k.attempted)}** of email fraud attempts\n\nTop cases:\n${bullet(A.cases.slice(0, 5).map(caseLine))}`;
  }
  return `I couldn't match that to the findings. Try:\n- "How much should we hold in this payment run?"\n- "Explain C-01"\n- "Which emails are phishing?"\n- "What should we do first?"\n- a vendor, employee or invoice number, e.g. "Nexgen Facility Services"`;
}

// ---------------------------------------------------------------------------------------------
// Investigation memo
// ---------------------------------------------------------------------------------------------
export function memoTemplate(c, A) {
  const invs = c.invoiceIds.map((id) => A.invoices.find((i) => i.doc_id === id)).filter(Boolean);
  const emails = c.emailIds.map((id) => A.emails.find((m) => m.email_id === id)).filter(Boolean);
  return [
    `# Investigation memo: ${c.id}`,
    `**${c.title}** · Severity: ${c.severity.toUpperCase()} (score ${c.score}/100) · Prepared ${fmtDate(new Date())} · Reverra Materials, Payment Assurance`,
    `## Summary\n${c.headline}`,
    `## Financial impact\n- In the upcoming payment run: ${money(c.exposure)}\n- Recoverable from past payments: ${money(c.recoverable)}${c.attempted ? `\n- Attempted through email: ${money(c.attempted)}` : ""}`,
    `## Evidence (${c.sources.join(", ")})\n${bullet(uniqDetails(c))}`,
    c.facts.length ? `## Key facts\n${bullet(c.facts)}` : "",
    invs.length ? `## Transactions\n${bullet(invs.map((i) => `${i.doc_id} · ${i.invoice_no} · ${fmtDate(i.invoice_date)} · ${money(i.amount)} · ${i.status} · risk ${i.risk}`))}` : "",
    emails.length ? `## Emails\n${bullet(emails.map((m) => `${m.email_id} · ${m.from} → ${m.to} · "${m.subject}" · email score ${Math.round(m.score * 100)}`))}` : "",
    `## Recommended actions\n${c.actions.map((a, i) => `${i + 1}. ${a}`).join("\n")}`,
    `## Caveat\nThese are risk indicators produced automatically from ERP, HR and email data. They justify holding a payment and investigating; they are not proof of wrongdoing by any person.`,
  ].filter(Boolean).join("\n\n");
}

export async function memo(c, A, llm) {
  const base = memoTemplate(c, A);
  if (!llmEnabled(llm)) return { text: base, source: "Built-in model" };
  try {
    const text = await chat(llm, [{ role: "system", content: `${SYSTEM}\nRewrite the draft into a crisp investigation memo for the CFO and Head of Internal Audit. Keep every number and ID exactly as given. Start with the first section; do not repeat the title. Use "## " headings and "- " bullets. Max 350 words.` },
      { role: "user", content: base }], { maxTokens: 900 });
    if (!String(text).trim()) throw new Error("The model returned an empty answer.");
    // the memo title is fixed; drop any title line the model adds anyway
    const body = String(text).trim().replace(/^(#{1,4}\s+|\*\*)?[^\n]*investigation memo[^\n]*\n+/i, "");
    return { text: `# Investigation memo: ${c.id}\n\n${body}`, source: llmLabel(llm) };
  } catch (e) { const f = fallbackNote(llm, e); return { text: `${base}\n\n_(${f.note}. This memo is from the built-in template.)_`, source: "Built-in model", failed: f.failed, error: f.error }; }
}

// Minimal, escaped Markdown to HTML for answers and memos: headings, bold/italic/code, bullet and numbered
// lists (one nested level), simple tables. Lists continue across blank lines.
export function md(text) {
  const esc = (s) => s.replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" }[c]));
  const inline = (s) => esc(s).replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>").replace(/(^|[^*])\*(?!\s)(.+?)\*/g, "$1<em>$2</em>").replace(/_\((.+?)\)_/g, "<em>($1)</em>").replace(/`(.+?)`/g, "<code>$1</code>");
  const out = [];
  let list = null, table = null;
  const flushList = () => { if (list) { out.push(`<${list.t}>${list.items.map((i) => `<li>${i.html}${i.sub.length ? `<ul>${i.sub.map((s) => `<li>${s}</li>`).join("")}</ul>` : ""}</li>`).join("")}</${list.t}>`); list = null; } };
  const cells = (l) => l.trim().replace(/^\|/, "").replace(/\|$/, "").split("|").map((c) => inline(c.trim()));
  const flushTable = () => {
    if (!table) return;
    const [head, ...rows] = table;
    out.push(`<div class="tblwrap"><table class="tbl mdt"><thead><tr>${head.map((c) => `<th>${c}</th>`).join("")}</tr></thead><tbody>${rows.map((r) => `<tr>${r.map((c) => `<td>${c}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`);
    table = null;
  };
  const flush = () => { flushList(); flushTable(); };
  const item = (indent, t, html) => {
    if (indent >= 2 && list && list.items.length) { list.items[list.items.length - 1].sub.push(html); return; }
    if (!list || list.t !== t) { flushList(); list = { t, items: [] }; }
    list.items.push({ html, sub: [] });
  };
  for (const raw of String(text).replace(/\r/g, "").split("\n")) {
    const line = raw.trimEnd();
    let m;
    if (/^\s*\|.*\|$/.test(line)) { flushList(); if (!/^\s*\|[\s:|-]+\|$/.test(line)) (table ||= []).push(cells(line)); continue; }
    flushTable();
    if ((m = line.match(/^#{1,4}\s+(.*)/))) { flush(); out.push(`<h4>${inline(m[1])}</h4>`); }
    else if (/^\s*([-*_])\1{2,}$/.test(line)) flush();
    else if ((m = line.match(/^(\s*)[-•*]\s+(.*)/))) item(m[1].length, "ul", inline(m[2]));
    else if ((m = line.match(/^(\s*)\d+[.)]\s+(.*)/))) item(m[1].length, "ol", inline(m[2]));
    else if ((m = line.match(/^\s{2,}(→.*)/)) && list) { list.items[list.items.length - 1].html += `<br><span class="muted">${inline(m[1])}</span>`; }
    else if (!line.trim()) continue;
    else { flush(); out.push(`<p>${inline(line)}</p>`); }
  }
  flush();
  return out.join("");
}
export { pct, nameSimilarity };
