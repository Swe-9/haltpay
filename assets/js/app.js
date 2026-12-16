// HaltPay Payment Assurance for Reverra Materials: routing, state and all views.
import { analyze, DEFAULTS, SIGNALS, CONTROLS, controlStats, learnWeights } from "./engine.js";
import { esc, money, fmtDate, fmtDateTime, parseDate, setCurrency, currency, sum, parseGSTIN, parsePAN, normInvoiceNo, hashString, DAY } from "./util.js";
import { BENFORD, benford } from "./ml.js";
import { TABLES } from "./schema.js";
import { buildDataset, clearDataset, datasetId, DATA_FILES, DEFAULT_DATASET, loadActivity, loadDataset, loadDefaultData, readFile, remap, saveDataset, store } from "./data.js";
import { buildGraph, renderGraph, nodeDetail, initGraphInteraction } from "./graph.js";
import { answer, llmEnabled, llmLabel, loadLLM, saveLLM, testConnection, proxyStatus, memo, md, OWN_KEY } from "./ai.js";
import { download, holdListCSV, riskRegisterCSV, findingsJSON, pdfReport } from "./report.js";
import { icon } from "./icons.js";
import { COL, PALETTE, donut, sparkline, columns, scatter, gauge, buildUp, flows, heat, netLine, niceMax, logTicks } from "./charts.js";
import { initTips, hideTip, enter, confetti } from "./fx.js";
import { startTour } from "./tour.js";

const $ = (s, el = document) => el.querySelector(s);
const ROLES = {
  controller: { label: "Finance Controller", user: "anita.desai", name: "Anita Desai", home: "run", icon: "coin", desc: "Payment-run decisions" },
  procurement: { label: "Procurement", user: "rahul.deshpande", name: "Rahul Deshpande", home: "vendors", icon: "vendors", desc: "Vendor master and bank changes" },
  hr: { label: "Human Resources", user: "nisha.menon", name: "Nisha Menon", home: "graph", icon: "people", desc: "Employee-vendor conflicts" },
  operations: { label: "Operations & Quality", user: "vikram.rao", name: "Vikram Rao", home: "feedstock", icon: "flask", desc: "Feedstock weight and chemistry" },
  it: { label: "IT Security", user: "arjun.bhatt", name: "Arjun Bhatt", home: "inbox", icon: "shield", desc: "Payment-instruction emails" },
  audit: { label: "Internal Audit", user: "kavya.rao", name: "Kavya Rao", home: "cases", icon: "audit", desc: "Cases and evidence" },
};
const S = {
  data: null, name: "", id: "", isDefault: false, A: null, defaultCache: null, pending: [],
  settings: { ...DEFAULTS, ...store.get("settings", {}) }, decisions: {}, runDec: {}, done: {}, notes: {}, learned: { weights: {}, changes: [] },
  llm: loadLLM(), chat: [], memo: {}, view: "overview", arg: null, runFilter: "all", caseFilter: "open", vq: "", graphScope: "suspicious", graphSel: null,
  model: store.get("model", null), busy: false, role: store.get("role", "controller"),
  sort: { run: { key: "risk", dir: -1 }, vendors: { key: "risk", dir: -1 } },
  caseStage: null, feedSup: null, wi: null, approved: null, sim: new Set(["NEW_VENDOR", "BANK_CHANGE_RECENT"]), screen: "",
  server: { configured: false }, ownKeyForm: false, aiIssue: null,
};
if (!ROLES[S.role]) S.role = "controller";
setCurrency(store.get("currency", "₹"));

// ---------------------------------------------------------------------------------------------
// helpers
// ---------------------------------------------------------------------------------------------
const DEPT = { Finance: "fin", Procurement: "proc", HR: "hr", Operations: "ops", "IT / Security": "it", "Internal Audit": "ia" };
const dept = (d) => `<span class="dept ${DEPT[d] || "ia"}">${esc(d)}</span>`;
const st = (cls, label) => `<span class="st ${cls}">${esc(label ?? cls)}</span>`;
const scoreChip = (x) => `<span class="score ${x.tier}" title="Risk score ${x.risk} of 100">${x.risk}</span>`;
const sigW = (s) => (s.w !== undefined ? s.w : S.learned.weights[s.code] ?? SIGNALS[s.code]?.w ?? 0);
const bySig = (a, b) => sigW(b) - sigW(a);
const TIER_DEC = { block: "hold", review: "review", clear: "release" };
const DEC_LABEL = { hold: "Hold", review: "Review", release: "Release" };
const DEC_COL = { hold: COL.hold, review: COL.review, release: COL.release };
const TIER_COL = { block: COL.hold, review: COL.review, clear: COL.release };
const SEV_LABEL = { critical: "Critical", high: "High", medium: "Medium" };
const decisionOf = (i) => S.runDec[i.doc_id] || TIER_DEC[i.tier];
const m = (n) => money(n, { compact: true });
const controlOf = (code) => CONTROLS.find((c) => c.codes.includes(code));
const OWNER = { shell_vendor: "Internal Audit", bank_change_fraud: "Procurement", impersonation_email: "IT Security", duplicate_invoice: "Accounts Payable",
  duplicate_vendor: "Procurement", feedstock_overbilling: "Operations & Quality", new_vendor: "Procurement", amount_error: "Accounts Payable", split_invoice: "Internal Audit",
  control_breach: "Procurement", vendor_risk: "Procurement" };
const cutoff = () => (S.A?.kpis.runDate ? new Date(+S.A.kpis.runDate - 86400000 + 17 * 3600000) : null);
const userName = (u) => (u === "system" ? "HaltPay" : S.A?.employees.find((x) => x.user_id === u)?.name || Object.values(ROLES).find((r) => r.user === u)?.name || u || "—");
const who = (u) => { const e = S.A?.employees.find((x) => x.user_id === u); return e ? `${e.name} (${e.designation || e.department})` : u || "—"; };
const me = () => ROLES[S.role];
const pctOf = (a, b) => (b ? `${Math.round((a / b) * 100)}%` : "0%");
const kg = (n) => `${Math.round(n).toLocaleString("en-IN")} kg`;
function toast(msg) { document.querySelectorAll(".toast").forEach((t) => t.remove()); const t = Object.assign(document.createElement("div"), { className: "toast", textContent: msg, role: "status" }); document.body.appendChild(t); setTimeout(() => t.remove(), 3200); }
function openDrawer(head, body) {
  closeDrawer();
  document.body.insertAdjacentHTML("beforeend", `<div class="drawer-bg" data-action="close-drawer"></div><aside class="drawer" role="dialog" aria-modal="true" tabindex="-1"><div class="dh">${head}<button class="btn sm ghost x" data-action="close-drawer" aria-label="Close">${icon("x", 16)}</button></div><div class="db">${body}</div></aside>`);
  $(".drawer").focus();
  enter($(".drawer"));
}
function closeDrawer() { hideTip(); document.querySelectorAll(".drawer, .drawer-bg").forEach((e) => e.remove()); }
const card = (title, body, { right = "", flush = false, id = "" } = {}) => `<section class="card"${id ? ` id="${id}"` : ""}><div class="hd"><h3>${title}</h3>${right ? `<div class="r">${right}</div>` : ""}</div><div class="bd${flush ? " flush" : ""}">${body}</div></section>`;
const sigRow = (s) => {
  const w = sigW(s), def = SIGNALS[s.code], ctl = controlOf(s.code);
  return `<div class="sig"><div class="lab">${esc(def?.label || s.code)}${ctl ? ` <span class="tag mono">${ctl.id}</span>` : ""}</div><div class="det">${esc(s.detail)}</div><div class="src">${(def?.src || []).map(dept).join("")}</div>
    <div class="wb"><div class="tiny">impact ${Math.round(w * 100)}</div><div class="wbar"><i style="width:${Math.round(w * 100)}%"></i></div></div></div>`;
};
const ph = (title, sub, act = "") => `<div class="ph"><div><h1>${title}</h1>${sub ? `<p>${sub}</p>` : ""}</div>${act ? `<div class="act">${act}</div>` : ""}</div>`;

// sortable tables
function sortRows(t, rows, keys) {
  const { key, dir } = S.sort[t], f = keys[key] || keys.risk;
  return [...rows].sort((a, b) => { const x = f(a), y = f(b); return (typeof x === "string" ? x.localeCompare(y) : x - y) * dir || b.risk - a.risk; });
}
const th = (t, k, label, cls = "") => {
  const s = S.sort[t], on = s.key === k;
  return `<th class="${cls}" aria-sort="${on ? (s.dir > 0 ? "ascending" : "descending") : "none"}"><button class="thb${on ? " on" : ""}" data-action="sort" data-t="${t}" data-k="${k}">${label}<span class="caret">${on ? (s.dir > 0 ? "▲" : "▼") : ""}</span></button></th>`;
};

// confirmation dialog
function confirmBox(message, okLabel = "Confirm") {
  return new Promise((resolve) => {
    document.body.insertAdjacentHTML("beforeend", `<div class="modal-bg"><div class="modal" role="alertdialog" aria-modal="true" aria-labelledby="mdl-t"><p id="mdl-t">${esc(message)}</p><div class="modal-act"><button class="btn" data-m="0">Cancel</button><button class="btn primary" data-m="1">${esc(okLabel)}</button></div></div></div>`);
    const bg = document.querySelector(".modal-bg");
    const done = (v) => { bg.remove(); document.removeEventListener("keydown", onKey, true); resolve(v); };
    const onKey = (e) => { if (e.key === "Escape") { e.stopPropagation(); done(false); } };
    document.addEventListener("keydown", onKey, true);
    bg.addEventListener("click", (e) => { const b = e.target.closest("[data-m]"); if (b) done(b.dataset.m === "1"); else if (e.target === bg) done(false); });
    bg.querySelector('[data-m="1"]').focus();
  });
}

// global search (top bar, Ctrl/⌘ K)
function searchResults(q) {
  const A = S.A; q = q.trim().toLowerCase();
  if (!A || q.length < 2) return [];
  const hit = (...xs) => xs.some((x) => String(x || "").toLowerCase().includes(q));
  const exact = (...xs) => xs.some((x) => String(x || "").toLowerCase() === q);
  return [
    ...A.cases.filter((c) => hit(c.id, c.title)).slice(0, 4).map((c) => ({ kind: "Case", label: `${c.id} · ${c.title}`, go: `#/app/cases/${c.id}`, x: exact(c.id) })),
    ...A.vendors.filter((v) => !v.synthetic && hit(v.vendor_name, v.vendor_id, v.gstin)).slice(0, 4).map((v) => ({ kind: "Supplier", label: `${v.vendor_name} · ${v.vendor_id}`, vendor: v.vendor_id, x: exact(v.vendor_id, v.gstin, v.vendor_name) })),
    ...A.invoices.filter((i) => hit(i.doc_id, i.invoice_no)).slice(0, 4).map((i) => ({ kind: "Invoice", label: `${i.invoice_no} · ${i.vendor_name} · ${money(i.amount)}`, inv: i.doc_id, x: exact(i.doc_id, i.invoice_no) })),
    ...A.emails.filter((m) => hit(m.subject, m.from)).slice(0, 3).map((m) => ({ kind: "Email", label: m.subject, go: `#/app/inbox/${m.email_id}`, x: false })),
  ].sort((a, b) => b.x - a.x).slice(0, 10);
}
let searchSel = 0, searchList = [];
function renderSearch() {
  const box = $("#gresults"), q = $("#gsearch").value;
  searchList = searchResults(q);
  if (q.trim().length < 2) { box.hidden = true; return; }
  searchSel = Math.min(searchSel, Math.max(0, searchList.length - 1));
  box.innerHTML = searchList.length ? searchList.map((r, k) => `<button class="gres ${k === searchSel ? "on" : ""}" role="option" aria-selected="${k === searchSel}" data-res="${k}"><span class="gk">${r.kind}</span>${esc(r.label)}</button>`).join("") : `<div class="gempty">No matches</div>`;
  box.hidden = false;
}
function openResult(k) {
  const r = searchList[k]; if (!r) return;
  $("#gsearch").value = ""; $("#gresults").hidden = true; $("#gsearch").blur();
  if (r.go) location.hash = r.go;
  else if (r.vendor) { if (!location.hash.startsWith("#/app")) location.hash = "#/app/vendors"; setTimeout(() => { const v = S.A.vendors.find((x) => x.vendor_id === r.vendor); if (v) openDrawer(...vendorDrawer(v)); }, 30); }
  else if (r.inv) { if (!location.hash.startsWith("#/app")) location.hash = "#/app/run"; setTimeout(() => { const i = S.A.invoices.find((x) => x.doc_id === r.inv); if (i) openDrawer(...invoiceDrawer(i)); }, 30); }
}

// ---------------------------------------------------------------------------------------------
// case workflow (status, owner, activity)
// ---------------------------------------------------------------------------------------------
const STATUS_CLS = { "Open": "neutral", "Under investigation": "info", "Payment held": "hold", "Contained": "review", "Recovery in progress": "review", "Awaiting supplier": "review",
  "Closed - recovered": "ok", "Closed - prevented": "ok", "Closed - no issue": "neutral", "Confirmed fraud": "hold" };
const statusLabel = (s) => s.replace(" - ", " – ");
const statusChip = (s) => st(STATUS_CLS[s] || "neutral", statusLabel(s));
function activityOf(c) {
  const rows = (S.data?.case_activity || []).filter((r) => r.case_type === c.type && (r.email_id ? c.emailIds.includes(r.email_id) : c.vendorIds.includes(r.vendor_id)));
  return [...rows, ...(S.notes[c.key] || [])].map((r) => ({ ...r, date: parseDate(r.at) })).sort((a, b) => a.date - b.date);
}
function statusOf(c) {
  const d = S.decisions[c.key];
  if (d === "confirmed") return "Confirmed fraud";
  if (d === "dismissed") return "Closed - no issue";
  const withStatus = activityOf(c).filter((r) => r.status);
  return withStatus.length ? withStatus[withStatus.length - 1].status : "Open";
}
const isClosed = (c) => /^Closed/.test(statusOf(c));
const recoveredOf = (c) => sum(activityOf(c).filter((r) => r.status === "Closed - recovered").map((r) => Number(r.amount) || 0));
const ownerOf = (c) => { const a = activityOf(c).find((r) => r.user_id && r.user_id !== "system" && r.action !== "Vendor master change"); return a ? userName(a.user_id) : OWNER[c.type] || "Finance"; };
const openedOf = (c) => activityOf(c).find((r) => r.action === "Case opened")?.date || S.A.kpis.asOf;
const dueOf = (c) => (isClosed(c) ? "—" : c.exposure > 0 && cutoff() ? `${fmtDate(cutoff())}, 17:00` : fmtDate(new Date(+openedOf(c) + 10 * 86400000)));
const atStake = (c) => c.exposure + c.recoverable + c.attempted;
function allActivity() {
  const A = S.A;
  return A.cases.flatMap((c) => activityOf(c).map((r) => ({ ...r, c }))).sort((a, b) => b.date - a.date);
}
const lastScreen = () => { const xs = (S.data?.case_activity || []).filter((r) => r.user_id === "system").map((r) => parseDate(r.at)).filter(Boolean); return xs.length ? new Date(Math.max(...xs)) : S.A?.kpis.asOf; };

// ---------------------------------------------------------------------------------------------
// data + analysis
// ---------------------------------------------------------------------------------------------
async function defaultDataset() {
  if (!S.defaultCache) {
    const [sources, activity] = await Promise.all([loadDefaultData(), loadActivity()]);
    const data = buildDataset(sources);
    data.case_activity = activity;
    S.defaultCache = { data, id: datasetId(data) };
  }
  return S.defaultCache;
}
async function useDefault() {
  const d = await defaultDataset();
  Object.assign(S, { data: d.data, id: d.id, name: DEFAULT_DATASET, isDefault: true, chat: [], memo: {} });
  saveDataset({ data: d.data, name: DEFAULT_DATASET, id: d.id, isDefault: true });
  analyzeNow();
}
function analyzeNow() {
  S.decisions = store.get(`dec.${S.id}`, {}); S.runDec = store.get(`run.${S.id}`, {}); S.done = store.get(`done.${S.id}`, {}); S.notes = store.get(`notes.${S.id}`, {});
  S.approved = store.get(`approved.${S.id}`, null); S.wi = null;
  let A = analyze(S.data, { settings: S.settings });
  const L = learnWeights(A.cases, S.decisions);
  if (Object.keys(L.weights).length) A = analyze(S.data, { settings: S.settings, weights: L.weights });
  S.learned = L; S.A = A;
}
async function ensureData() {
  if (S.data) { if (!S.A) analyzeNow(); return; }
  const saved = await loadDataset();
  if (saved && saved.data && (!saved.isDefault || saved.data.case_activity)) { Object.assign(S, { data: saved.data, id: saved.id, name: saved.name, isDefault: !!saved.isDefault }); analyzeNow(); return; }
  await useDefault();
}

// ---------------------------------------------------------------------------------------------
// routing + chrome
// ---------------------------------------------------------------------------------------------
let booted = false;
async function route() {
  const h = location.hash.replace(/^#\/?/, "");
  closeDrawer();
  if (!S.A) { try { await ensureData(); } catch (e) { $("#portal").innerHTML = `<div class="empty">Data could not be loaded: ${esc(e.message)}</div>`; return; } }
  renderTopbar();
  if (!h.startsWith("app")) {
    $("#workspace").hidden = true; $("#portal").hidden = false;
    hideTip();
    $("#portal").innerHTML = renderPortal(S.A);
    document.title = "Payment Assurance · Reverra Materials";
    if (S.screen !== "portal") enter($("#portal"));
    S.screen = "portal";
    return;
  }
  $("#portal").hidden = true; $("#workspace").hidden = false;
  let [, view = "overview", arg = null] = h.split("/");
  if (!TITLES[view]) { view = "overview"; arg = null; history.replaceState(null, "", "#/app/overview"); }
  const changed = view !== S.view;
  S.view = view; S.arg = arg ? decodeURIComponent(arg) : null;
  render();
  if (changed || S.screen !== "app") enter($("#view"));
  S.screen = "app";
  if (changed) { window.scrollTo(0, 0); if (booted) $("#view").focus({ preventScroll: true }); }
  booted = true;
}
function renderTopbar() {
  const r = me();
  $("#role-select").innerHTML = Object.entries(ROLES).map(([k, v]) => `<option value="${k}" ${k === S.role ? "selected" : ""}>${esc(v.name)} · ${esc(v.label)}</option>`).join("");
  $("#role-av").textContent = r.name.split(" ").map((w) => w[0]).join("");
  $("#tb-meta").textContent = S.A ? `Last screening ${fmtDateTime(lastScreen())}` : "";
  const items = S.A ? allActivity() : [];
  const latest = items[0]?.date;
  const seen = store.get(`seen.${S.id}`, latest ? +latest - 2 * 3600000 : 0);
  const n = items.filter((x) => +x.date > seen && x.user_id !== me().user).length;
  $("#bell-count").textContent = n > 9 ? "9+" : n || "";
  $("#bell-count").hidden = !n;
}

const NAV = [
  ["Monitor", [["overview", "overview", "Overview"], ["run", "run", "Payment run", (A) => A.kpis.run.block.count, true], ["cases", "cases", "Cases", (A) => A.cases.filter((c) => !isClosed(c)).length, true]]],
  ["Investigate", [["feedstock", "feedstock", "Feedstock", (A) => A.invoices.filter((i) => i.overbill > 0 && i.status !== "Paid").length], ["graph", "links", "Entity links"], ["inbox", "mail", "Mailbox", (A) => A.kpis.emailsFlagged], ["vendors", "vendors", "Vendors", (A) => A.kpis.vendorsFlagged]]],
  ["Insights", [["assistant", "assistant", "Assistant"], ["value", "value", "Value"], ["method", "method", "Methodology"]]],
  ["Admin", [["data", "data", "Data & settings"]]],
  ["Help", [["tour", "tour", "Product tour"]]],
];
const TITLES = Object.fromEntries(NAV.flatMap(([, items]) => items.map((i) => [i[0], i[2]])));

function render() {
  const A = S.A;
  hideTip();
  $("#sidenav").innerHTML = NAV.map(([g, items]) => `<div class="grp">${g}</div>${items.map(([id, ic, label, cnt, alert]) => {
    const n = A && cnt ? cnt(A) : 0;
    return `<a href="#/app/${id}" class="${S.view === id ? "on" : ""}"${S.view === id ? ' aria-current="page"' : ""}>${icon(ic, 17)}${label}${n ? `<span class="cnt ${alert ? "alert" : ""}">${n}</span>` : ""}</a>`;
  }).join("")}`).join("") + (A ? `<div class="meta">Chakan plant · FY 2026-27<br>Next run ${A.kpis.runDate ? fmtDate(A.kpis.runDate) : "—"}</div>` : "");
  const views = { overview: vOverview, run: vRun, cases: vCases, feedstock: vFeedstock, graph: vGraph, inbox: vInbox, vendors: vVendors, assistant: vAssistant, value: vValue, method: vMethod, data: vData, tour: vTour };
  if (!A && S.view !== "data") { $("#view").innerHTML = `<div class="empty">No dataset loaded. <a href="#/app/data">Load data</a></div>`; return; }
  try {
    $("#view").innerHTML = (views[S.view] || vOverview)(A);
  } catch (err) {
    console.error(err);
    $("#view").innerHTML = `<div class="card empty"><h3 style="font-size:15px">This page could not be displayed</h3><p class="small muted">${esc(err.message)}</p><button class="btn primary" data-action="reload">Reload</button></div>`;
  }
  document.title = `${TITLES[S.view] || "Overview"} · Payment Assurance`;
  if (S.view === "assistant") { const box = $(".msgs"); if (box) box.scrollTop = box.scrollHeight; }
  if (S.view === "data" && S.llm.provider === "proxy") checkProxy();
}

// ---------------------------------------------------------------------------------------------
// shared figures
// ---------------------------------------------------------------------------------------------
function runTotals(A) {
  const run = A.invoices.filter((i) => i.status === "Scheduled");
  const t = { hold: { n: 0, a: 0 }, review: { n: 0, a: 0 }, release: { n: 0, a: 0 }, total: sum(run.map((i) => i.amount)), count: run.length };
  for (const i of run) { const d = decisionOf(i); t[d].n++; t[d].a += i.amount; }
  return t;
}
const recoveredYTD = (A) => sum(A.cases.map(recoveredOf));
const recoverableOpen = (A) => sum(A.cases.filter((c) => !isClosed(c)).map((c) => c.recoverable));

function runHistory(A, n = 12) {
  const by = new Map();
  for (const i of A.invoices) {
    if (!i.payment_date || (i.status !== "Paid" && i.status !== "Scheduled")) continue;
    const k = +i.payment_date;
    if (!by.has(k)) by.set(k, { date: i.payment_date, released: 0, flagged: 0, current: i.status === "Scheduled" });
    const r = by.get(k);
    const flagged = i.status === "Scheduled" ? decisionOf(i) === "hold" : i.tier === "block";
    r[flagged ? "flagged" : "released"] += i.amount;
  }
  return [...by.values()].sort((a, b) => a.date - b.date).slice(-n);
}
function runChart(A) {
  const runs = runHistory(A);
  if (!runs.length) return `<div class="empty">No payment runs.</div>`;
  return columns(runs, {
    label: "Weekly payment runs: released and held", fmt: m,
    series: [{ key: "released", color: (r) => (r.current ? COL.blueL : "#3a5fd0") }, { key: "flagged", color: COL.hold }],
    xlab: (r) => fmtDate(r.date).slice(0, 6),
    tip: (r) => `${r.current ? "Next run, " : ""}${fmtDate(r.date)}\nReleased ${money(r.released)}\n${r.current ? "On hold" : "Flagged"} ${money(r.flagged)} (${pctOf(r.flagged, r.released + r.flagged)})`,
    attrs: (r) => (r.current ? ` data-action="run-go" data-f="all"` : ""),
  }) + `<div class="legend"><span><i style="background:#3a5fd0"></i>Released</span><span><i style="background:${COL.hold}"></i>Held or flagged</span><span><i style="background:${COL.blueL}"></i>Next run (click to open)</span></div>`;
}

// trends for the KPI cards
const monthStart = (d) => Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1);
function monthKeys(A, n = 12) {
  const end = A.kpis.asOf || new Date();
  return Array.from({ length: n }, (_, k) => new Date(Date.UTC(end.getUTCFullYear(), end.getUTCMonth() - (n - 1 - k), 1)));
}
const monthIdx = (keys, d) => (d ? keys.findIndex((k) => +k === monthStart(d)) : -1);
const monthLabel = (d, long = false) => d.toLocaleDateString("en-IN", { month: long ? "long" : "short", year: long ? "numeric" : undefined, timeZone: "UTC" });
const closedAt = (c) => activityOf(c).find((r) => /^Closed/.test(r.status || ""))?.date || null;
function openTrend(A, n = 12) {
  const end = +(A.kpis.asOf || new Date());
  const past = Array.from({ length: n - 1 }, (_, k) => end - (n - 1 - k) * 7 * DAY).map((t) => A.cases.filter((c) => +openedOf(c) <= t && !(closedAt(c) && +closedAt(c) <= t)).length);
  return [...past, A.cases.filter((c) => !isClosed(c)).length];
}
function recoveredTrend(A) {
  const keys = monthKeys(A), rows = A.cases.flatMap((c) => activityOf(c).filter((r) => r.status === "Closed - recovered" && r.date));
  return keys.map((k, i) => sum(rows.filter((r) => +r.date < (keys[i + 1] ? +keys[i + 1] : Infinity)).map((r) => Number(r.amount) || 0)));
}
function screenTrend(A) {
  const keys = monthKeys(A), out = keys.map(() => 0);
  for (const i of A.invoices) { const k = monthIdx(keys, i.invoice_date); if (k >= 0) out[k]++; }
  return out;
}

// exceptions per control per month
function controlHeat(A) {
  const keys = monthKeys(A);
  const rows = CONTROLS.map((c) => {
    const cells = keys.map(() => 0);
    for (const i of A.invoices) {
      if (!i.signals.some((s) => c.codes.includes(s.code) && (s.w === undefined || s.w > 0.1))) continue;
      const k = monthIdx(keys, i.invoice_date); if (k >= 0) cells[k]++;
    }
    if (c.emails) for (const e of A.emails) { if (e.tier === "clear") continue; const k = monthIdx(keys, e.received_at); if (k >= 0) cells[k]++; }
    return { c, cells };
  }).filter((r) => sum(r.cells));
  if (!rows.length) return `<p class="small muted">No exceptions in the last 12 months.</p>`;
  return `<div class="tblwrap">${heat(rows.map(({ c, cells }) => ({
    label: `<span class="mono">${c.id}</span>${esc(c.name)}`, total: sum(cells),
    cells: cells.map((v, k) => ({ v, tip: `${c.id} · ${c.name}\n${monthLabel(keys[k], true)}: ${v} exception${v === 1 ? "" : "s"}\nOwner: ${c.owner}` })),
  })), keys.map((k) => monthLabel(k)), { caption: "Exceptions by control and month", totalLabel: "12 mo" })}</div>`;
}
const actRow = (r, withCase = true) => `<li class="tl-item"><span class="tl-dot ${r.status ? STATUS_CLS[r.status] || "" : ""}"></span><div><div class="tl-head"><b>${esc(userName(r.user_id))}</b> · ${esc(r.action)}${withCase && r.c ? ` · <a href="#/app/cases/${r.c.id}">${r.c.id}</a>` : ""}<span class="tl-time">${fmtDateTime(r.date)}</span></div>${r.note ? `<div class="tl-note">${esc(r.note)}</div>` : ""}</div></li>`;

// ---------------------------------------------------------------------------------------------
// Portal
// ---------------------------------------------------------------------------------------------
function renderPortal(A) {
  const k = A.kpis, t = runTotals(A), ctl = controlStats(A);
  const openCases = A.cases.filter((c) => !isClosed(c));
  const counts = {
    controller: [t.hold.n, "on hold"], procurement: [k.vendorsFlagged, "vendors flagged"], hr: [A.cases.filter((c) => c.employeeIds.length).length, "conflicts"],
    operations: [A.invoices.filter((i) => i.overbill > 0 && i.status !== "Paid").length, "lots on hold"], it: [k.emailsFlagged, "emails flagged"], audit: [openCases.length, "open cases"],
  };
  const sources = [["Accounts payable", "Finance", A.invoices.length], ["Vendor master", "Procurement", A.vendors.filter((v) => !v.synthetic).length], ["Purchase orders", "Procurement", A.purchaseOrders.length],
    ["Weighbridge and LIMS", "Operations", A.receipts.length], ["Employee master", "HR", A.employees.length], ["AP mailbox", "IT / Security", A.emails.length]];
  const cut = cutoff();
  return `<div class="p-head"><div class="p-wrap p-hero">
      <div><div class="crumb">Group Finance ${icon("chevron", 14)} Controls &amp; Assurance</div>
        <h1>Good ${new Date().getHours() < 12 ? "morning" : new Date().getHours() < 17 ? "afternoon" : "evening"}, ${esc(me().name.split(" ")[0])}</h1>
        <p class="lede">Accounts-payable assurance for Group Finance, Chakan recycling plant.</p>
        <div class="p-facts"><div><b>${m(recoveredYTD(A))}</b>recovered this year</div><div><b>${openCases.length}</b>open cases</div><div><b>${k.invoices}</b>invoices screened</div><div><b>${CONTROLS.length}</b>controls</div></div>
        <p class="p-tour"><button class="btn" data-action="tour-start" data-step="0">${icon("tour", 15)}Take the product tour</button></p></div>
      ${k.runDate ? `<div class="runcard"><div class="rc-top"><div><div class="t">Next payment run</div><div class="d">${fmtDate(k.runDate)}</div></div><a class="btn primary" href="#/app/run">Review run ${icon("chevron", 15)}</a></div>
        <div class="rc-grid"><div><div class="l">Payments</div><div class="v">${t.count}</div></div><div><div class="l">Value</div><div class="v">${m(t.total)}</div></div><div><div class="l">On hold</div><div class="v" style="color:var(--hold)">${m(t.hold.a)}</div></div><div><div class="l">For review</div><div class="v" style="color:var(--review)">${t.review.n}</div></div></div>
        <div class="rc-gate">${gateOnly(t)}</div>
        <div class="rc-foot"><span>${icon("clock", 14)} Cut-off ${cut ? `${fmtDate(cut)}, 17:00` : "—"}</span><span>${t.release.n} cleared</span></div></div>` : ""}
    </div></div>
    <div class="p-wrap">
      <div class="p-section"><h2>Workspaces</h2>
        <div class="tiles">${Object.entries(ROLES).map(([key, r]) => { const [n, lbl] = counts[key]; return `<a class="tile" href="#/app/${r.home}" data-role="${key}"><span class="ti">${icon(r.icon, 20)}</span><span class="tn">${esc(r.label)}</span><span class="td">${esc(r.desc)}</span><span class="tc"><b class="${n ? "alert" : ""}">${n}</b>${esc(lbl)}</span></a>`; }).join("")}</div></div>
      <div class="p-section p-two">
        ${card("Control status", `<div class="tblwrap"><table class="tbl"><thead><tr><th>ID</th><th>Control</th><th>Owner</th><th class="num">This run</th><th>Status</th></tr></thead><tbody>
          ${ctl.map((c) => `<tr><td class="mono">${c.id}</td><td>${esc(c.name)}</td><td>${dept(c.owner)}</td><td class="num">${c.inRun || "—"}</td><td>${c.inRun ? st("hold", "Exceptions") : st("ok", "Effective")}</td></tr>`).join("")}</tbody></table></div>`, { flush: true })}
        <div class="grid" style="align-content:start">
          ${card("Recent activity", `<ul class="tl compact">${allActivity().slice(0, 5).map((r) => actRow(r)).join("")}</ul>`, { right: `<a href="#/app/cases">All cases</a>` })}
          ${card("Data sources", `<div class="tblwrap"><table class="tbl"><tbody>${sources.map(([s, o, n]) => `<tr><td>${esc(s)}</td><td>${dept(o)}</td><td class="num">${n}</td></tr>`).join("")}</tbody></table></div>`, { flush: true, right: `Synced ${fmtDate(k.asOf)}` })}
        </div>
      </div>
    </div>
    <footer class="p-foot"><div class="p-wrap"><span>© 2026 Reverra Materials Pvt Ltd · Group Finance</span><span>HaltPay 2.4 · <a href="#/app/method">Methodology</a></span></div></footer>`;
}

// ---------------------------------------------------------------------------------------------
// Overview
// ---------------------------------------------------------------------------------------------
const gateTip = (t, d) => `${DEC_LABEL[d]}\n${t[d].n} payment${t[d].n === 1 ? "" : "s"} · ${money(t[d].a)}\n${pctOf(t[d].a, t.total)} of the run by value`;
const gateOnly = (t) => {
  const w = (x) => (t.total ? (x / t.total) * 100 : 0);
  return `<div class="gate" role="img" aria-label="Payment run split: hold ${t.hold.n}, review ${t.review.n}, release ${t.release.n}"><i class="h" style="width:${w(t.hold.a)}%" data-tip="${esc(gateTip(t, "hold"))}"></i><i class="r" style="width:${w(t.review.a)}%" data-tip="${esc(gateTip(t, "review"))}"></i><i class="c" style="width:${w(t.release.a)}%" data-tip="${esc(gateTip(t, "release"))}"></i></div>`;
};
const gateBar = (t) => {
  return `${gateOnly(t)}
  <div class="legend"><span><i style="background:var(--hold)"></i>Hold <b>${t.hold.n}</b> · ${money(t.hold.a)}</span><span><i style="background:#e08a2d"></i>Review <b>${t.review.n}</b> · ${money(t.review.a)}</span><span><i style="background:#2f9e6e"></i>Release <b>${t.release.n}</b> · ${money(t.release.a)}</span><span style="margin-left:auto">Total <b>${t.count}</b> · ${money(t.total)}</span></div>`;
};
const caseRows = (cases) => cases.map((c) => `<tr class="click" data-case="${c.id}"><td class="mono">${c.id}</td><td>${st(c.severity, SEV_LABEL[c.severity])}</td><td><b>${esc(c.title)}</b><div class="sub">${esc(ownerOf(c))}</div></td><td class="num">${m(atStake(c))}</td><td>${statusChip(statusOf(c))}</td></tr>`).join("");

function runDonut(t) {
  const segs = [["hold", COL.hold], ["review", COL.review], ["release", COL.release]];
  const ring = donut(segs.map(([d, c]) => ({ value: t[d].a, color: c, tip: gateTip(t, d), attrs: `data-action="run-go" data-f="${d}"` })), { center: m(t.total), sub: `${t.count} payments`, label: `Payment run by value: hold ${money(t.hold.a)}, review ${money(t.review.a)}, release ${money(t.release.a)}` });
  const legend = `<ul class="dlegend">${segs.map(([d, c]) => `<li><button data-action="run-go" data-f="${d}"><i style="background:${c}"></i>${DEC_LABEL[d]}<span class="s">${t[d].n} payment${t[d].n === 1 ? "" : "s"}</span><span class="v">${money(t[d].a)}</span><span class="go">${icon("chevron", 14)}</span></button></li>`).join("")}</ul>`;
  return `<div class="dwrap">${ring}${legend}</div>`;
}
function severityDonut(open) {
  const sev = [["critical", COL.hold], ["high", COL.review], ["medium", COL.blue]];
  const n = (s) => open.filter((c) => c.severity === s);
  const ring = donut(sev.map(([s, c]) => ({ value: n(s).length, color: c, tip: `${SEV_LABEL[s]}\n${n(s).map((x) => x.id).join(", ") || "None"}\n${m(sum(n(s).map(atStake)))} at stake` })), { center: String(open.length), sub: "open cases", label: `Open cases by severity: ${sev.map(([s]) => `${SEV_LABEL[s]} ${n(s).length}`).join(", ")}` });
  const legend = `<ul class="dlegend">${sev.map(([s, c]) => `<li><button data-action="cases-go" data-f="${s === "critical" ? "critical" : "open"}"><i style="background:${c}"></i>${SEV_LABEL[s]}<span class="s">${m(sum(n(s).map(atStake)))}</span><span class="v">${n(s).length}</span><span class="go">${icon("chevron", 14)}</span></button></li>`).join("")}</ul>`;
  return `<div class="dwrap">${ring}${legend}</div>`;
}

function vOverview(A) {
  const k = A.kpis, t = runTotals(A);
  const open = A.cases.filter((c) => !isClosed(c));
  const runs = runHistory(A), rec = recoveredYTD(A), recv = recoverableOpen(A), share = rec + recv ? rec / (rec + recv) : 0;
  const byDept = {};
  for (const c of A.cases) for (const d of c.sources) byDept[d] = (byDept[d] || 0) + 1;
  return ph("Overview", "", `<button class="btn" data-action="pdf">${icon("download", 15)}Report</button><a class="btn primary" href="#/app/run">Payment run</a>`)
  + `<div class="grid g5">
    <div class="kpi hold" data-tip="Held or flagged per weekly run\nLast ${runs.length} runs"><div class="l">${icon("hold")}On hold</div><div class="v">${m(t.hold.a)}</div><div class="s">${t.hold.n} payments · ${k.runDate ? fmtDate(k.runDate) : ""}</div>${sparkline(runs.map((r) => r.flagged), { color: COL.hold })}</div>
    <div class="kpi release" data-tip="Recovered, cumulative\nLast 12 months"><div class="l">${icon("check")}Recovered</div><div class="v">${m(rec)}</div><div class="s">this financial year</div>${sparkline(recoveredTrend(A), { color: COL.release })}</div>
    <div class="kpi" data-tip="Recovered against still recoverable\n${m(rec)} recovered · ${m(recv)} open"><div class="l">${icon("refresh")}Recoverable</div><div class="v">${m(recv)}</div><div class="s">in open cases</div><div class="meter"><i style="width:${(share * 100).toFixed(1)}%;background:var(--release)"></i></div><div class="mcap">${Math.round(share * 100)}% of identified losses recovered</div></div>
    <div class="kpi" data-tip="Open cases at each week end\nLast 12 weeks"><div class="l">${icon("cases")}Open cases</div><div class="v">${open.length}</div><div class="s">${open.filter((c) => c.severity === "critical").length} critical</div>${sparkline(openTrend(A), { color: COL.copper })}</div>
    <div class="kpi" data-tip="Invoices screened per month\nLast 12 months"><div class="l">${icon("shield")}Screened</div><div class="v">${k.invoices}</div><div class="s">invoices, 12 months</div>${sparkline(screenTrend(A), { color: COL.blue })}</div></div>
  <div class="grid g-main mt">
    ${card(`Payment run · ${k.runDate ? fmtDate(k.runDate) : "—"}`, runDonut(t), { right: S.approved ? st("ok", "Approved") : cutoff() ? `Cut-off ${fmtDate(cutoff())}, 17:00` : "" })}
    ${card("Open cases by severity", severityDonut(open), { right: `<a href="#/app/cases">All cases</a>` })}
  </div>
  <div class="grid g-main mt">
    ${card("Open cases", `<div class="tblwrap"><table class="tbl"><thead><tr><th>Case</th><th>Severity</th><th>Subject · owner</th><th class="num">At stake</th><th>Status</th></tr></thead><tbody>${caseRows(open.slice(0, 8))}</tbody></table></div>`, { flush: true, right: `<a href="#/app/cases">View all</a>` })}
    ${card("Recent activity", `<ul class="tl compact">${allActivity().slice(0, 7).map((r) => actRow(r)).join("")}</ul>`)}
  </div>
  <div class="grid g-main mt">
    ${card("Payment runs · last 12 weeks", `<div class="chartbox">${runChart(A)}</div>`)}
    ${card("Cases by data source", `<p class="small muted" style="margin-top:0">Most cases need records from more than one team.</p><div class="hbars">${Object.entries(byDept).sort((a, b) => b[1] - a[1]).map(([d, n]) => `<div class="row" data-tip="${esc(d)}\nUsed in ${n} of ${A.cases.length} cases"><span>${dept(d)}</span><div class="track"><i style="width:${(n / A.cases.length) * 100}%;background:var(--d-${DEPT[d] || "ia"})"></i></div><span class="right small">${n}</span></div>`).join("")}</div>`)}
  </div>
  <div class="mt">${card("Exceptions by control · last 12 months", controlHeat(A), { right: `<span class="heatkey">Fewer <i style="background:#fbe4e1"></i><i style="background:#f6c3bc"></i><i style="background:#e98d82"></i><i style="background:var(--hold)"></i> More</span>` })}</div>`;
}

// ---------------------------------------------------------------------------------------------
// Payment run
// ---------------------------------------------------------------------------------------------
const wiDecision = (i) => S.runDec[i.doc_id] || (i.risk >= S.wi.hold ? "hold" : i.risk >= S.wi.review ? "review" : "release");
const jitter = (id) => ((parseInt(hashString(id), 36) % 1000) / 1000 - 0.5) * 3;
function riskMap(A) {
  const run = A.invoices.filter((i) => i.status === "Scheduled");
  if (!run.length) return `<div class="empty">No payments in this run.</div>`;
  const amts = run.map((i) => Math.max(i.amount, 1));
  const lo = 10 ** Math.floor(Math.log10(Math.min(...amts))), hi = 10 ** Math.ceil(Math.log10(Math.max(...amts)));
  const W = 760, L = 58, R = 16;
  const pts = run.map((i) => {
    const d = wiDecision(i), base = `${i.vendor_name}\n${i.invoice_no} · ${money(i.amount)} · score ${i.risk}`;
    return { x: Math.min(100, Math.max(0, i.risk + jitter(i.doc_id))), y: Math.max(i.amount, 1), r: 6.5, color: DEC_COL[d], tip: `${base}\n${DEC_LABEL[d]}${S.runDec[i.doc_id] ? " (manual)" : ""}`,
      attrs: `data-inv="${esc(i.doc_id)}" data-score="${i.risk}" data-tb="${esc(base)}"${S.runDec[i.doc_id] ? ` data-ovr="${S.runDec[i.doc_id]}"` : ""} tabindex="0" role="button" aria-label="${esc(i.vendor_name)}, invoice ${esc(i.invoice_no)}, ${money(i.amount)}, score ${i.risk}"` };
  });
  const { hold, review } = S.wi;
  return scatter(pts, {
    W, H: 290, L, R, cls: "riskmap", label: "Payments in this run by risk score and amount", data: ` data-x0="${L}" data-x1="${W - R}"`,
    x: { min: 0, max: 100, ticks: [0, 20, 40, 60, 80, 100], title: "Risk score" },
    y: { min: lo, max: hi, log: true, ticks: logTicks(lo, hi), fmt: m, title: "Amount (log scale)" },
    under: (sx, sy, b) => `<rect class="zone zr" x="${sx(review).toFixed(1)}" y="${b.T}" width="${(sx(hold) - sx(review)).toFixed(1)}" height="${b.B - b.T}" fill="rgba(224,138,45,.09)"/><rect class="zone zh" x="${sx(hold).toFixed(1)}" y="${b.T}" width="${(b.R - sx(hold)).toFixed(1)}" height="${b.B - b.T}" fill="rgba(180,35,24,.07)"/>
      <line class="thr tr" x1="${sx(review).toFixed(1)}" x2="${sx(review).toFixed(1)}" y1="${b.T}" y2="${b.B}" stroke="${COL.review}"/><line class="thr th" x1="${sx(hold).toFixed(1)}" x2="${sx(hold).toFixed(1)}" y1="${b.T}" y2="${b.B}" stroke="${COL.hold}"/>
      <text class="thrl tlr" x="${(sx(review) + 5).toFixed(1)}" y="${b.T + 11}" fill="#b54708">Review ${review}</text><text class="thrl tlh" x="${(sx(hold) + 5).toFixed(1)}" y="${b.T + 25}" fill="${COL.hold}">Hold ${hold}</text>`,
  });
}
function wiSummary(A) {
  const c = { hold: { n: 0, a: 0 }, review: { n: 0, a: 0 }, release: { n: 0, a: 0 } };
  for (const i of A.invoices.filter((x) => x.status === "Scheduled")) { const d = wiDecision(i); c[d].n++; c[d].a += i.amount; }
  const dh = c.hold.a - runTotals(A).hold.a, same = S.wi.hold === S.settings.blockAt && S.wi.review === S.settings.reviewAt;
  return `<span>Hold <b>${c.hold.n}</b> · ${m(c.hold.a)}</span><span>Review <b>${c.review.n}</b> · ${m(c.review.a)}</span><span>Release <b>${c.release.n}</b> · ${m(c.release.a)}</span>
    ${same ? `<span class="faint">Current thresholds</span>` : `<span class="delta ${dh > 0 ? "up" : dh < 0 ? "down" : ""}">${dh ? `${dh > 0 ? "+" : "−"}${m(Math.abs(dh))} held compared with now` : "Same amount held as now"}</span>`}
    <span class="act"><button class="btn sm ghost" data-action="wi-reset"${same ? " disabled" : ""}>Reset</button><button class="btn sm primary" data-action="wi-apply"${same ? " disabled" : ""}>Apply thresholds</button></span>`;
}
function updateWhatIf() {
  const svg = $(".riskmap"); if (!svg) return;
  const { hold, review } = S.wi, x0 = +svg.dataset.x0, x1 = +svg.dataset.x1, sx = (v) => x0 + (v / 100) * (x1 - x0);
  const set = (sel, attrs) => { const el = svg.querySelector(sel); if (el) for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, typeof v === "number" ? v.toFixed(1) : v); };
  set(".zr", { x: sx(review), width: sx(hold) - sx(review) }); set(".zh", { x: sx(hold), width: x1 - sx(hold) });
  set(".tr", { x1: sx(review), x2: sx(review) }); set(".th", { x1: sx(hold), x2: sx(hold) });
  set(".tlr", { x: sx(review) + 5 }); set(".tlh", { x: sx(hold) + 5 });
  svg.querySelector(".tlr").textContent = `Review ${review}`; svg.querySelector(".tlh").textContent = `Hold ${hold}`;
  for (const p of svg.querySelectorAll(".pt")) {
    const s = +p.dataset.score, d = p.dataset.ovr || (s >= hold ? "hold" : s >= review ? "review" : "release");
    p.setAttribute("fill", DEC_COL[d]); p.dataset.tip = `${p.dataset.tb}\n${DEC_LABEL[d]}${p.dataset.ovr ? " (manual)" : ""}`;
  }
  $("#wi-hold-v").textContent = hold; $("#wi-review-v").textContent = review;
  $("#wi-sum").innerHTML = wiSummary(S.A);
}

function vRun(A) {
  const t = runTotals(A);
  if (!S.wi) S.wi = { hold: S.settings.blockAt, review: S.settings.reviewAt };
  const locked = !!S.approved, ap = S.approved;
  let rows = sortRows("run", A.invoices.filter((i) => i.status === "Scheduled"), { risk: (i) => i.risk, vendor: (i) => i.vendor_name, invoice: (i) => +i.invoice_date || 0, amount: (i) => i.amount, decision: (i) => ["hold", "review", "release"].indexOf(decisionOf(i)) });
  if (S.runFilter !== "all") rows = rows.filter((i) => decisionOf(i) === S.runFilter);
  const f = (id, label, n) => `<button class="${S.runFilter === id ? "on" : ""}" data-action="runfilter" data-f="${id}">${label} (${n})</button>`;
  return ph(`Payment run · ${A.kpis.runDate ? fmtDate(A.kpis.runDate) : "—"}`, `${t.count} payments · ${money(t.total)} · cut-off ${cutoff() ? `${fmtDate(cutoff())}, 17:00` : "—"}`,
    `<button class="btn" data-action="csv-hold">${icon("download", 15)}Hold list</button><button class="btn" data-action="csv-register">${icon("download", 15)}Risk register</button><button class="btn" data-action="pdf">${icon("file", 15)}Report</button>${locked ? "" : `<button class="btn primary" data-action="approve-run">${icon("check", 15)}Approve run</button>`}`)
  + (ap ? `<div class="banner" role="status">${icon("check", 18)}<span>Run approved by <b>${esc(userName(ap.by))}</b> on ${fmtDateTime(new Date(ap.at))}: ${ap.release.n} payments released (${m(ap.release.a)}), ${ap.hold.n} held (${m(ap.hold.a)}).</span><button class="btn sm" data-action="unapprove">Reopen run</button></div><div class="mt"></div>` : "")
  + `<div class="card"><div class="bd">${gateBar(t)}</div></div>
  <div class="mt">${card("Risk map", `<div class="chartbox">${riskMap(A)}</div>
    <div class="legend"><span><i style="background:${COL.hold};border-radius:50%"></i>Hold</span><span><i style="background:${COL.review};border-radius:50%"></i>Review</span><span><i style="background:${COL.release};border-radius:50%"></i>Release</span><span>Select a dot to open the invoice</span></div>
    <div class="wi mt"><label><span class="lh">Hold at score <b id="wi-hold-v">${S.wi.hold}</b></span><input type="range" class="hold" min="2" max="100" step="1" value="${S.wi.hold}" data-wi="hold"${locked ? " disabled" : ""}></label>
      <label><span class="lh">Review at score <b id="wi-review-v">${S.wi.review}</b></span><input type="range" class="review" min="1" max="99" step="1" value="${S.wi.review}" data-wi="review"${locked ? " disabled" : ""}></label></div>
    <div class="wi-sum" id="wi-sum" aria-live="polite">${wiSummary(A)}</div>`, { right: "Drag the thresholds to see what would be held" })}</div>
  <div class="toolbar mt"><div class="seg">${f("all", "All", t.count)}${f("hold", "Hold", t.hold.n)}${f("review", "Review", t.review.n)}${f("release", "Release", t.release.n)}</div>
    ${Object.keys(S.runDec).length && !locked ? `<button class="btn sm ghost" data-action="run-reset">Clear overrides (${Object.keys(S.runDec).length})</button>` : ""}</div>
  <section class="card"><div class="tblwrap"><table class="tbl"><thead><tr>${th("run", "risk", "Score")}${th("run", "vendor", "Supplier")}${th("run", "invoice", "Invoice")}${th("run", "amount", "Amount", "num")}<th>Main exception</th>${th("run", "decision", "Decision")}</tr></thead><tbody>
  ${rows.map((i) => {
    const d = decisionOf(i), top = [...i.signals].sort(bySig)[0], ctl = top && controlOf(top.code);
    return `<tr class="click" data-inv="${esc(i.doc_id)}"><td>${scoreChip(i)}</td><td><b>${esc(i.vendor_name)}</b><div class="sub">${esc(i.vendor_id)}${i.caseId ? ` · ${i.caseId}` : ""}</div></td>
      <td class="nowrap"><span class="mono">${esc(i.invoice_no)}</span><div class="sub">${fmtDate(i.invoice_date)}</div></td><td class="num">${money(i.amount)}</td>
      <td class="why">${top ? `${esc(SIGNALS[top.code]?.label)}${ctl ? ` <span class="tag mono">${ctl.id}</span>` : ""}${i.signals.length > 1 ? `<div class="sub">+${i.signals.length - 1} more</div>` : ""}` : `<span class="faint">—</span>`}</td>
      <td><div class="seg">${["hold", "review", "release"].map((x) => `<button class="${d === x ? `on ${x}` : ""}" data-action="rundec" data-id="${esc(i.doc_id)}" data-d="${x}" aria-pressed="${d === x}"${locked ? " disabled" : ""}>${DEC_LABEL[x]}</button>`).join("")}</div>${S.runDec[i.doc_id] ? `<div class="sub">overridden</div>` : ""}</td></tr>`;
  }).join("") || `<tr><td colspan="6" class="empty">No payments.</td></tr>`}
  </tbody></table></div></section>`;
}

// how the noisy-OR score builds up, strongest exception first
function scoreSteps(signals) {
  const best = {};
  for (const s of signals) { const w = sigW(s); if (w > 0 && (!best[s.code] || w > best[s.code])) best[s.code] = w; }
  const ws = Object.entries(best).sort((a, b) => b[1] - a[1]);
  const final = Math.round((1 - ws.reduce((p, [, w]) => p * (1 - w), 1)) * 100);
  let acc = 0;
  const step = (label, w, n = 1) => {
    const from = acc; acc = 1 - (1 - acc) * (1 - w);
    return { label, from: from * 100, to: acc * 100, tip: `${label}\n${n > 1 ? `${n} exceptions, combined weight` : "Weight"} ${Math.round(w * 100)}: closes ${Math.round(w * 100)}% of the remaining gap\nScore ${Math.round(from * 100)} → ${Math.round(acc * 100)}` };
  };
  // show exceptions until the score stops moving (at most five), then group the rest
  const out = [];
  let k = 0;
  for (; k < ws.length && out.length < 5; k++) { out.push(step(SIGNALS[ws[k][0]]?.label || ws[k][0], ws[k][1])); if (Math.round(acc * 100) >= final) { k++; break; } }
  const rest = ws.slice(k);
  if (rest.length) {
    const s = step("", 1 - rest.reduce((p, [, w]) => p * (1 - w), 1), rest.length);
    s.label = `${rest.length} more exception${rest.length > 1 ? "s" : ""}${Math.round(s.to) === Math.round(s.from) ? `, score already ${Math.round(s.from)}` : ""}`;
    s.tip = `${s.label}\n${rest.map(([code]) => SIGNALS[code]?.label || code).join("\n")}`;
    out.push(s);
  }
  return out;
}
const scorePanel = (risk, tier, signals) => `<div class="scorepanel">${gauge(risk, { review: S.settings.reviewAt, block: S.settings.blockAt, label: "Risk score" })}
  <div><h3 style="margin:0 0 10px">How the score adds up</h3>${signals.length ? buildUp(scoreSteps(signals), { review: S.settings.reviewAt, block: S.settings.blockAt, total: risk, tier }) : `<p class="small muted" style="margin:0">No exceptions, so this payment scores 0 and is released.</p>`}</div></div>`;

function invoiceDrawer(i) {
  const A = S.A, v = A.vendors.find((x) => x.vendor_id === i.vendor_id) || {};
  const sigs = [...i.signals].sort(bySig);
  const rcpt = (A.receipts || []).filter((r) => r.vendor_id === i.vendor_id && normInvoiceNo(r.invoice_no) === normInvoiceNo(i.invoice_no));
  const head = `<div class="scorebox ${i.tier}"><b>${i.risk}</b><span>score</span></div><div><div class="sub mono">${esc(i.doc_id)}</div><h2 style="font-size:17px;margin:2px 0">${esc(i.vendor_name)}</h2><div class="small">${st(TIER_DEC[i.tier], DEC_LABEL[TIER_DEC[i.tier]])} <span class="mono">${esc(i.invoice_no)}</span> · <b>${money(i.amount)}</b></div></div>`;
  const body = `<dl class="kv"><dt>Invoice date</dt><dd>${fmtDate(i.invoice_date)}</dd><dt>Posted</dt><dd>${fmtDateTime(i.posting_date)} · ${esc(who(i.entered_by))}</dd><dt>Approved</dt><dd>${i.approved_at ? `${fmtDateTime(i.approved_at)} · ${esc(who(i.approved_by))}` : "—"}</dd>
    <dt>Purchase order</dt><dd>${esc(i.po_number || "None")}</dd><dt>Description</dt><dd>${esc(i.description)}</dd><dt>Status</dt><dd>${esc(i.status)}${i.payment_date ? ` · ${fmtDate(i.payment_date)}` : ""}</dd><dt>Bank account</dt><dd class="mono">${esc(i.payment_account || "—")}</dd>
    <dt>Supplier</dt><dd><a href="#" data-action="vendor" data-id="${esc(v.vendor_id)}">${esc(v.vendor_name)} (${esc(v.vendor_id)})</a></dd>
    ${rcpt.map((r) => `<dt>Goods receipt</dt><dd>${esc(r.grn_no)} · billed ${esc(r.declared_grade)}, assayed ${esc(r.assay_grade)} · ${Math.round(r.invoiced_kg).toLocaleString("en-IN")} kg billed, ${Math.round(r.weighbridge_kg).toLocaleString("en-IN")} kg weighed</dd>`).join("")}</dl>
    <div class="mt">${scorePanel(i.risk, i.tier, i.signals)}</div>
    <h3>Exceptions</h3>
    <div class="card"><div class="bd flush">${sigs.map(sigRow).join("") || `<div class="bd muted">No exceptions.</div>`}</div></div>
    ${i.caseId ? `<p class="mt"><a class="btn primary" href="#/app/cases/${i.caseId}">Open case ${i.caseId}</a></p>` : ""}`;
  return [head, body];
}

// ---------------------------------------------------------------------------------------------
// Cases
// ---------------------------------------------------------------------------------------------
const caseItem = (c, on) => `<a class="citem sev-${c.severity} ${on ? "on" : ""}" href="#/app/cases/${c.id}"><div class="top"><span class="mono">${c.id}</span>${statusChip(statusOf(c))}<span style="margin-left:auto">${m(atStake(c) || recoveredOf(c))}</span></div>
  <div class="t">${esc(c.title)}</div><div class="m"><span>${esc(ownerOf(c))}</span><span>${fmtDate(openedOf(c))}</span></div></a>`;

const CASE_FILTERS = { open: (c) => !isClosed(c), closed: (c) => isClosed(c), critical: (c) => c.severity === "critical", all: () => true };
const STAGES = [
  ["new", "Open", (s) => s === "Open", COL.slate],
  ["investigating", "Investigating", (s) => s === "Under investigation" || s === "Confirmed fraud", COL.blue],
  ["held", "Payment held", (s) => s === "Payment held", COL.hold],
  ["recovery", "Recovery and follow-up", (s) => ["Contained", "Recovery in progress", "Awaiting supplier"].includes(s), COL.review],
  ["closed", "Closed", (s) => /^Closed/.test(s), COL.release],
];
const stageOf = (c) => { const s = statusOf(c); return (STAGES.find(([, , f]) => f(s)) || STAGES[0])[0]; };
const caseList = (A) => A.cases.filter(S.caseStage ? (c) => stageOf(c) === S.caseStage : CASE_FILTERS[S.caseFilter] || CASE_FILTERS.all);
function pipeline(A) {
  return `<div class="pipe" role="group" aria-label="Cases by stage">${STAGES.map(([id, label, , col]) => {
    const xs = A.cases.filter((c) => stageOf(c) === id), amt = sum(xs.map((c) => (id === "closed" ? recoveredOf(c) || atStake(c) : atStake(c))));
    return `<button data-action="stage" data-s="${id}" class="${S.caseStage === id ? "on" : ""}" aria-pressed="${S.caseStage === id}" style="--c:${col}" data-tip="${esc(label)}\n${esc(xs.map((c) => c.id).join(", ") || "No cases")}"><span class="pl">${label}</span><span class="pn">${xs.length}</span><span class="pa">${xs.length ? `${m(amt)} ${id === "closed" ? "resolved" : "at stake"}` : "—"}</span><i class="pbar" style="width:${A.cases.length ? (xs.length / A.cases.length) * 100 : 0}%"></i></button>`;
  }).join("")}</div>`;
}

function vCases(A) {
  const list = caseList(A);
  const c = A.cases.find((x) => x.id === S.arg) || list[0];
  const n = (k) => A.cases.filter(CASE_FILTERS[k]).length;
  const f = (id, label) => `<button class="${!S.caseStage && S.caseFilter === id ? "on" : ""}" data-action="casefilter" data-f="${id}">${label} (${n(id)})</button>`;
  return ph("Cases", "", `<button class="btn" data-action="pdf">${icon("download", 15)}Report</button>`)
  + pipeline(A)
  + `<div class="toolbar"><div class="seg">${f("open", "Open")}${f("closed", "Closed")}${f("critical", "Critical")}${f("all", "All")}</div>${S.caseStage ? `<span class="small muted">Showing stage: <b>${esc(STAGES.find((s) => s[0] === S.caseStage)[1])}</b></span><button class="btn sm ghost" data-action="stage" data-s="${S.caseStage}">Clear</button>` : ""}</div>
  <div class="split"><div class="clist">${list.map((x) => caseItem(x, c && x.id === c.id)).join("") || `<div class="empty">No cases.</div>`}</div>
    <div>${c ? caseDetail(c, A) : `<div class="card empty">Select a case.</div>`}</div></div>`;
}

function caseDetail(c, A) {
  const invs = c.invoiceIds.map((id) => A.invoices.find((i) => i.doc_id === id)).filter(Boolean);
  const emails = c.emailIds.map((id) => A.emails.find((x) => x.email_id === id)).filter(Boolean);
  const sigs = [...new Map(c.signals.map((s) => [`${s.code}|${s.detail}`, s])).values()].sort(bySig);
  const g = buildGraph(A, { scope: "case", caseObj: c });
  const status = statusOf(c), mm = S.memo[c.key], acts = activityOf(c), rec = recoveredOf(c);
  const tier = c.score >= S.settings.blockAt ? "block" : c.score >= S.settings.reviewAt ? "review" : "clear";
  return `<section class="card"><div class="bd"><div class="chead"><div class="scorebox ${tier}"><b>${c.score}</b><span>score</span></div>
      <div style="flex:1;min-width:240px"><div style="display:flex;gap:6px;align-items:center;flex-wrap:wrap"><span class="mono small muted">${c.id}</span>${st(c.severity, SEV_LABEL[c.severity])}${statusChip(status)}</div><h2>${esc(c.title)}</h2><div>${c.sources.map(dept).join("")}</div></div>
      ${isClosed(c) && !S.decisions[c.key] ? "" : `<div style="display:flex;gap:8px;flex-wrap:wrap">${S.decisions[c.key] ? `<button class="btn sm ghost" data-action="decide" data-d="reset">Reopen</button>` : `<button class="btn sm" data-action="decide" data-d="confirmed">${icon("check", 14)}Confirm fraud</button><button class="btn sm" data-action="decide" data-d="dismissed">${icon("x", 14)}Not an issue</button>`}</div>`}</div>
      <p class="summary mt">${esc(c.headline)}</p></div>
    <div class="meta-row"><div><div class="l">${rec ? "Recovered" : c.attempted && !c.exposure ? "Attempted, blocked" : "In this payment run"}</div><div class="v" style="color:${rec || (c.attempted && !c.exposure) ? "var(--release)" : c.exposure ? "var(--hold)" : "inherit"}">${money(rec || c.exposure || c.attempted)}</div></div><div><div class="l">Recoverable</div><div class="v">${money(rec ? 0 : c.recoverable)}</div></div>
      <div><div class="l">Owner</div><div class="v small" style="font-size:14px">${esc(ownerOf(c))}</div></div><div><div class="l">${isClosed(c) ? "Opened" : "Due"}</div><div class="v small" style="font-size:14px">${isClosed(c) ? fmtDate(openedOf(c)) : dueOf(c)}</div></div></div></section>
  <div class="grid g2 mt">
    ${card(`Exceptions <span class="muted small" style="font-weight:400">${sigs.length}</span>`, sigs.slice(0, 10).map(sigRow).join(""), { flush: true })}
    <div class="grid" style="align-content:start">
      ${card("Activity", `<ul class="tl">${acts.map((r) => actRow(r, false)).join("") || `<li class="muted small">No activity yet.</li>`}</ul>
        <form class="note-form" data-form="note"><input class="field" id="note" placeholder="Add a note" autocomplete="off" aria-label="Add a note"><button class="btn" type="submit">${icon("send", 15)}Post</button></form>`)}
      ${card("Next steps", `<ul class="actions-list">${c.actions.map((a, n) => { const key = `${c.key}|${n}`; return `<li class="${S.done[key] ? "done" : ""}"><input type="checkbox" data-done="${esc(key)}" ${S.done[key] ? "checked" : ""} aria-label="Mark complete"><span>${esc(a)}</span></li>`; }).join("")}</ul>`, { flush: true })}
    </div></div>
  ${invs.length ? `<div class="mt">${card(`Transactions <span class="muted small" style="font-weight:400">${invs.length}</span>`, `<div class="tblwrap"><table class="tbl"><thead><tr><th>Score</th><th>Document</th><th>Invoice</th><th>Date</th><th class="num">Amount</th><th>Status</th><th>Keyed / approved</th></tr></thead><tbody>
    ${invs.map((i) => `<tr class="click" data-inv="${esc(i.doc_id)}"><td>${scoreChip(i)}</td><td class="mono">${esc(i.doc_id)}</td><td class="mono">${esc(i.invoice_no)}</td><td class="nowrap">${fmtDate(i.invoice_date)}</td><td class="num">${money(i.amount)}</td><td>${esc(i.status)}</td><td class="small">${esc(userName(i.entered_by))} / ${esc(i.approved_by ? userName(i.approved_by) : "—")}</td></tr>`).join("")}</tbody></table></div>`, { flush: true })}</div>` : ""}
  ${g.nodes.length > 1 || emails.length ? `<div class="grid ${g.nodes.length > 1 && emails.length ? "g2" : ""} mt">${g.nodes.length > 1 ? `<section class="card"><div class="hd"><h3>Entity links</h3><div class="r"><a href="#/app/graph">Open map</a></div></div><div class="graphwrap">${renderGraph(g, { compact: true })}</div></section>` : ""}
    ${emails.length ? card("Emails", emails.map((x) => `<div class="flag" style="cursor:pointer" data-action="goto-email" data-id="${esc(x.email_id)}">${icon("mail", 16)}<span><b>${esc(x.subject)}</b><br><span class="mono small">${esc(x.from)}</span> · ${fmtDateTime(x.received_at)}</span></div>`).join("")) : ""}</div>` : ""}
  <div class="mt">${card("Investigation memo", mm ? `${mm.failed ? `<div class="ai-callout" style="margin:0 0 12px" role="status">${icon("alert", 16)}<span>${mm.failed === "shared" ? "This site's AI is busy or has used its quota, so this memo uses the built-in template." : `Your key could not be used: ${esc(mm.error || "")}`}</span><button class="btn sm" data-action="own-key">${mm.failed === "shared" ? "Use my own key" : "Change my key"}</button></div>` : ""}<div class="memo">${md(mm.text)}</div><div class="tiny muted mt">Drafted by ${esc(mm.source || "Built-in model")}</div>` : `<button class="btn primary" data-action="memo">${icon("file", 15)}Draft memo</button>`,
    { id: "memo-card", right: mm ? `<button class="btn sm" data-action="memo-dl">${icon("download", 14)}Download</button><button class="btn sm" data-action="memo-copy">Copy</button>` : "" })}</div>`;
}

// ---------------------------------------------------------------------------------------------
// Feedstock
// ---------------------------------------------------------------------------------------------
function feedScatter(rows, tol, vname) {
  const maxKg = niceMax(Math.max(...rows.map((x) => x.r.invoiced_kg)));
  const vs = rows.map((x) => x.varPct), lo = Math.min(-4, Math.floor(Math.min(...vs)) - 1), hi = Math.max(2, Math.ceil(Math.max(...vs)) + 1);
  const stepY = hi - lo > 12 ? 4 : 2, yt = [];
  for (let v = Math.ceil(lo / stepY) * stepY; v <= hi; v += stepY) yt.push(v);
  const colOf = (x) => (x.grade ? COL.hold : x.varPct < -tol ? COL.review : COL.blue);
  const pts = [...rows].sort((a, b) => Number(a.grade || a.varPct < -tol) - Number(b.grade || b.varPct < -tol)).map((x) => ({
    x: x.r.invoiced_kg, y: x.varPct, r: x.grade ? 7 : 5.5, color: colOf(x), cls: S.feedSup && S.feedSup !== x.r.vendor_id ? "dim" : "",
    tip: `${vname(x.r.vendor_id)} · ${x.r.grn_no}\nBilled ${kg(x.r.invoiced_kg)}, weighed ${kg(x.r.weighbridge_kg)} (${x.varPct > 0 ? "+" : ""}${x.varPct.toFixed(1)}%)\nBilled ${x.r.declared_grade}, assayed ${x.r.assay_grade}${x.i?.overbill ? `\nOver-billed ${money(x.i.overbill)}` : ""}`,
    attrs: `data-sup="${esc(x.r.vendor_id)}"${x.i ? ` data-inv="${esc(x.i.doc_id)}" tabindex="0" role="button" aria-label="${esc(x.r.grn_no)}, ${esc(vname(x.r.vendor_id))}, variance ${x.varPct.toFixed(1)} percent"` : ""}`,
  }));
  return scatter(pts, {
    W: 640, H: 280, cls: "feedmap", label: "Weighbridge variance against billed weight for each lot",
    x: { min: 0, max: maxKg, ticks: [0, 0.25, 0.5, 0.75, 1].map((f) => f * maxKg), fmt: (v) => `${(v / 1000).toFixed(v % 1000 ? 1 : 0)} t`, title: "Billed weight" },
    y: { min: lo, max: hi, ticks: yt, fmt: (v) => `${v > 0 ? "+" : ""}${v}%`, title: "Weighed vs billed" },
    under: (sx, sy, b) => `<rect class="band" x="${b.L}" y="${sy(tol).toFixed(1)}" width="${b.R - b.L}" height="${(sy(-tol) - sy(tol)).toFixed(1)}"/><line x1="${b.L}" x2="${b.R}" y1="${sy(0).toFixed(1)}" y2="${sy(0).toFixed(1)}" stroke="#2f9e6e" stroke-width="1"/>`,
  });
}
function feedFlows(rows) {
  const by = {};
  for (const x of rows) {
    const k = `${x.r.declared_grade}|${x.r.assay_grade}`;
    by[k] ||= { from: x.r.declared_grade, to: x.r.assay_grade, value: 0, lots: 0, bad: !!x.grade };
    by[k].value += x.r.invoiced_kg; by[k].lots++;
  }
  const links = Object.values(by).map((l) => ({ ...l, tip: `Billed ${l.from}, assayed ${l.to}\n${l.lots} lot${l.lots > 1 ? "s" : ""} · ${kg(l.value)}${l.bad ? "\nPriced at the assayed grade" : ""}` }));
  return flows(links, { label: "Billed battery chemistry against lab assay, by billed weight", fmt: (v) => `${(v / 1000).toFixed(1)} t` });
}
function vFeedstock(A) {
  const R = A.receipts || [];
  if (!R.length) return ph("Feedstock", "") + `<div class="card empty">No goods receipts loaded.</div>`;
  const invOf = (r) => A.invoices.find((i) => i.vendor_id === r.vendor_id && normInvoiceNo(i.invoice_no) === normInvoiceNo(r.invoice_no));
  const rows = R.map((r) => { const i = invOf(r); return { r, i, varPct: r.invoiced_kg ? ((r.weighbridge_kg - r.invoiced_kg) / r.invoiced_kg) * 100 : 0, grade: r.assay_grade && r.assay_grade !== r.declared_grade }; });
  const billed = sum(R.map((r) => r.invoiced_kg)), weighed = sum(R.map((r) => r.weighbridge_kg));
  const exc = rows.filter((x) => x.grade || x.varPct < -S.settings.weightTolerancePct).sort((a, b) => b.r.received_on - a.r.received_on);
  const over = sum([...new Set(exc.map((x) => x.i).filter(Boolean))].map((i) => i.overbill || 0));
  const vname = (id) => A.vendors.find((v) => v.vendor_id === id)?.vendor_name || id;
  const bySup = [...new Set(R.map((r) => r.vendor_id))].map((vid) => {
    const xs = rows.filter((x) => x.r.vendor_id === vid);
    const b = sum(xs.map((x) => x.r.invoiced_kg)), w = sum(xs.map((x) => x.r.weighbridge_kg));
    return { vid, name: vname(vid), lots: xs.length, b, w, v: b ? ((w - b) / b) * 100 : 0, g: xs.filter((x) => x.grade).length, o: sum([...new Set(xs.map((x) => x.i).filter(Boolean))].map((i) => i.overbill || 0)) };
  }).sort((a, b) => b.o - a.o);
  const tol = S.settings.weightTolerancePct;
  return ph("Feedstock reconciliation", "Supplier invoices against weighbridge weight and lab assay")
  + `<div class="grid g5"><div class="kpi"><div class="l">${icon("feedstock")}Lots</div><div class="v">${R.length}</div><div class="s">${bySup.length} suppliers</div></div>
    <div class="kpi"><div class="l">Billed</div><div class="v">${(billed / 1000).toFixed(1)} t</div><div class="s">12 months</div></div>
    <div class="kpi"><div class="l">Weighed</div><div class="v">${(weighed / 1000).toFixed(1)} t</div><div class="s">${(((weighed - billed) / billed) * 100).toFixed(2)}% vs billed</div></div>
    <div class="kpi review"><div class="l">Variances</div><div class="v">${exc.length}</div><div class="s">${rows.filter((x) => x.grade).length} chemistry · ${rows.filter((x) => x.varPct < -tol).length} weight</div></div>
    <div class="kpi hold"><div class="l">Over-billed</div><div class="v">${m(over)}</div><div class="s">at assayed grade</div></div></div>
  <div class="grid g-main mt">
    ${card("Weighbridge variance by lot", `<div class="chips" role="group" aria-label="Highlight a supplier"><button class="chip ${S.feedSup ? "" : "on"}" data-action="feed-sup" data-v="" aria-pressed="${!S.feedSup}">All suppliers</button>${bySup.map((s) => `<button class="chip ${S.feedSup === s.vid ? "on" : ""}" data-action="feed-sup" data-v="${esc(s.vid)}" aria-pressed="${S.feedSup === s.vid}">${esc(s.name)}</button>`).join("")}</div>
      <div class="chartbox mt">${feedScatter(rows, tol, vname)}</div>
      <div class="legend"><span><i style="background:${COL.blue};border-radius:50%"></i>Within tolerance</span><span><i style="background:${COL.review};border-radius:50%"></i>Weight short</span><span><i style="background:${COL.hold};border-radius:50%"></i>Chemistry mismatch</span><span><i style="background:rgba(47,158,110,.25)"></i>±${tol}% tolerance</span></div>`)}
    ${card("Billed chemistry against lab assay", `<div class="chartbox">${feedFlows(rows)}</div><p class="small muted" style="margin:6px 0 0">Ribbon width is billed weight. Red ribbons are lots billed as a richer chemistry than the lab found.</p>`)}
  </div>
  <div class="mt">${card("By supplier", `<div class="tblwrap"><table class="tbl"><thead><tr><th>Supplier</th><th class="num">Lots</th><th class="num">Billed</th><th class="num">Weighed</th><th class="num">Variance</th><th class="num">Chemistry</th><th class="num">Over-billed</th><th>Status</th></tr></thead><tbody>
    ${bySup.map((s) => `<tr class="click" data-vendor="${esc(s.vid)}"><td><b>${esc(s.name)}</b><div class="sub">${esc(s.vid)}</div></td><td class="num">${s.lots}</td><td class="num">${kg(s.b)}</td><td class="num">${kg(s.w)}</td><td class="num" style="color:${s.v < -tol ? "var(--hold)" : "inherit"}">${s.v.toFixed(2)}%</td><td class="num">${s.g ? `${s.g} mismatch${s.g > 1 ? "es" : ""}` : "—"}</td><td class="num">${s.o ? money(s.o) : "—"}</td><td>${s.o ? st("hold", "Exceptions") : st("ok", "In tolerance")}</td></tr>`).join("")}</tbody></table></div>`, { flush: true, right: `Tolerance ${tol}%` })}</div>
  <div class="mt">${card("Lots with variances", `<div class="tblwrap"><table class="tbl"><thead><tr><th>GRN</th><th>Supplier</th><th>Received</th><th>Billed</th><th>Assay</th><th class="num">Billed kg</th><th class="num">Weighed kg</th><th class="num">Var.</th><th class="num">Over-billed</th><th>Payment</th></tr></thead><tbody>
    ${exc.map((x) => `<tr class="click" data-inv="${esc(x.i?.doc_id || "")}"><td class="mono">${esc(x.r.grn_no)}</td><td>${esc(vname(x.r.vendor_id))}</td><td class="nowrap">${fmtDate(x.r.received_on)}</td>
      <td>${esc(x.r.declared_grade)}</td><td>${x.grade ? st("hold", x.r.assay_grade) : esc(x.r.assay_grade)}</td><td class="num">${kg(x.r.invoiced_kg)}</td><td class="num">${kg(x.r.weighbridge_kg)}</td>
      <td class="num" style="color:${x.varPct < -tol ? "var(--hold)" : "inherit"}">${x.varPct.toFixed(1)}%</td><td class="num">${x.i?.overbill ? money(x.i.overbill) : "—"}</td><td>${x.i ? (x.i.status === "Scheduled" ? st("hold", "Held") : st("neutral", x.i.status)) : "—"}</td></tr>`).join("") || `<tr><td colspan="10" class="empty">All lots within tolerance.</td></tr>`}</tbody></table></div>`,
    { flush: true, right: Object.entries(A.gradeRate || {}).map(([g, r]) => `${esc(g)} ${money(r)}/kg`).join(" · ") })}</div>`;
}

// ---------------------------------------------------------------------------------------------
// Entity links
// ---------------------------------------------------------------------------------------------
function vGraph(A) {
  const g = buildGraph(A, { scope: S.graphScope });
  S.lastGraph = g;
  const f = (id, label) => `<button class="${S.graphScope === id ? "on" : ""}" data-action="graphscope" data-f="${id}">${label}</button>`;
  return ph("Entity links", "", `<div class="seg">${f("suspicious", "Flagged")}${f("all", "All shared identifiers")}</div>`)
  + `<div class="grid g-main"><section class="card"><div class="hd"><h3>Link map</h3><div class="r">Drag nodes to rearrange · hover to trace links<button class="btn sm ghost" data-action="graph-reset">${icon("refresh", 14)}Reset layout</button></div></div><div class="graphwrap" style="border-radius:0">${renderGraph(g)}</div>
    <div class="glegend"><span><i style="background:#b42318"></i>Supplier on hold</span><span><i style="background:#e08a2d"></i>For review</span><span><i style="background:#2f9e6e"></i>Clear</span><span><i style="background:#6d28d9;border-radius:50%"></i>Employee</span><span><i style="background:#fff;border:1.5px solid #94a3b8;transform:rotate(45deg)"></i>Shared identifier</span><span><i style="background:#e08a2d;height:3px"></i>Email</span></div></section>
    ${card("Details", graphDetail(A), { id: "graph-detail" })}</div>`;
}
function graphDetail(A) {
  if (!S.graphSel) return `<p class="small muted" style="margin:0">Select a node.</p><p class="small muted">${S.lastGraph?.nodes.length || 0} nodes · ${S.lastGraph?.edges.length || 0} links</p>`;
  const d = nodeDetail(A, S.graphSel);
  const links = (S.lastGraph?.edges || []).filter((e) => e.a === S.graphSel || e.b === S.graphSel).map((e) => { const o = S.lastGraph.nodes.find((n) => n.id === (e.a === S.graphSel ? e.b : e.a)); return `<li>${esc(e.label)}: <b>${esc(o?.label || "")}</b></li>`; }).join("");
  if (d.kind === "vendor" && d.obj) return `<h3 style="font-size:15px">${esc(d.obj.vendor_name)}</h3>${st(d.obj.tier, `score ${d.obj.risk}`)}<dl class="kv mt"><dt>Vendor ID</dt><dd>${esc(d.obj.vendor_id)}</dd><dt>Billed</dt><dd>${money(d.obj.spend)}</dd><dt>Onboarded</dt><dd>${fmtDate(d.obj.created_on)} · ${esc(userName(d.obj.created_by))}</dd></dl><ul class="facts" style="padding-left:18px">${links}</ul><p><button class="btn sm" data-action="vendor" data-id="${esc(d.obj.vendor_id)}">Supplier profile</button></p>`;
  if (d.kind === "employee" && d.obj) return `<h3 style="font-size:15px">${esc(d.obj.name)}</h3>${dept("HR")}<dl class="kv mt"><dt>Employee</dt><dd>${esc(d.obj.emp_id)} · ${esc(d.obj.designation)}</dd><dt>Department</dt><dd>${esc(d.obj.department)}</dd><dt>ERP user</dt><dd class="mono">${esc(d.obj.user_id)}</dd></dl><ul class="facts" style="padding-left:18px">${links}</ul>`;
  if (d.kind === "email" && d.obj) return `<h3 style="font-size:15px">${esc(d.obj.subject)}</h3>${st(d.obj.tier, `risk ${Math.round(d.obj.score * 100)}`)}<p class="small mono mt">${esc(d.obj.from)}</p><ul class="facts" style="padding-left:18px">${links}</ul><p><button class="btn sm" data-action="goto-email" data-id="${esc(d.obj.email_id)}">Open email</button></p>`;
  const n = S.lastGraph?.nodes.find((x) => x.id === S.graphSel);
  return `<h3 style="font-size:15px">Shared identifier</h3><p class="mono small">${esc(n?.label || "")}</p><ul class="facts" style="padding-left:18px">${links}</ul>`;
}

// ---------------------------------------------------------------------------------------------
// Mailbox
// ---------------------------------------------------------------------------------------------
function highlight(text, cues) {
  let h = esc(text);
  const hits = cues.flatMap((c) => c.hits.map((x) => [x, c.k])).sort((a, b) => b[0].length - a[0].length);
  hits.forEach(([x], n) => { const e = esc(x); if (e.length > 1) h = h.split(e).join(`\u0001${n}\u0002`); });
  hits.forEach(([x, k], n) => { h = h.split(`\u0001${n}\u0002`).join(`<mark class="${k}" title="${esc(cues.find((c) => c.k === k).label)}">${esc(x)}</mark>`); });
  return h;
}
function domainDiff(a, b) {
  let p = 0; while (p < a.length && p < b.length && a[p] === b[p]) p++;
  let s = 0; while (s < a.length - p && s < b.length - p && a[a.length - 1 - s] === b[b.length - 1 - s]) s++;
  const mk = (x) => `${esc(x.slice(0, p))}<span class="diff">${esc(x.slice(p, x.length - s) || "∅")}</span>${esc(x.slice(x.length - s))}`;
  return `<div class="domaincmp"><span class="k">Sender</span>${mk(a)}<br><span class="k">On file</span>${mk(b)}</div>`;
}
const mailTier = (t) => (t === "block" ? ["hold", "Malicious"] : t === "review" ? ["review", "Suspicious"] : ["ok", "Clean"]);
const FLAG_LABEL = { lookalike: "Look-alike sender domain", reply_to: "Reply-To goes elsewhere", exec_impersonation: "Impersonates an executive", freemail: "Sent from free webmail" };
function mailSummary(A) {
  const tiers = [["block", "Malicious", COL.hold], ["review", "Suspicious", COL.review], ["clear", "Clean", COL.release]];
  const n = (t) => A.emails.filter((e) => e.tier === t).length;
  const ring = donut(tiers.map(([t, l, c]) => ({ value: n(t), color: c, tip: `${l}\n${n(t)} of ${A.emails.length} emails` })), { size: 132, width: 18, center: String(A.emails.length), sub: "emails", label: `Mailbox: ${tiers.map(([t, l]) => `${l} ${n(t)}`).join(", ")}` });
  const cues = {};
  for (const e of A.emails) { for (const c of e.cues) cues[c.label] = (cues[c.label] || 0) + 1; for (const f of e.flags) if (FLAG_LABEL[f.k]) cues[FLAG_LABEL[f.k]] = (cues[FLAG_LABEL[f.k]] || 0) + 1; }
  const top = Object.entries(cues).sort((a, b) => b[1] - a[1]).slice(0, 6), max = Math.max(1, ...top.map((x) => x[1]));
  return `<div class="dwrap" style="grid-template-columns:132px minmax(0,1fr)">${ring}<div><div class="small muted" style="margin-bottom:8px">Warning signs found</div><div class="hbars">${top.map(([l, v]) => `<div class="row" style="grid-template-columns:minmax(0,1fr) 1fr 28px" data-tip="${esc(l)}\nFound in ${v} email${v > 1 ? "s" : ""}"><span class="small">${esc(l)}</span><div class="track"><i style="width:${(v / max) * 100}%;background:${COL.hold}"></i></div><span class="right small">${v}</span></div>`).join("") || `<p class="small muted">None found.</p>`}</div></div></div>`;
}
function vInbox(A) {
  const list = [...A.emails].sort((a, b) => b.score - a.score || b.received_at - a.received_at);
  const x = A.emails.find((e) => e.email_id === S.arg) || list[0];
  if (!x) return ph("Mailbox", "") + `<div class="card empty">No mailbox data loaded.</div>`;
  const realDomain = x.impersonates?.email ? x.impersonates.email.split("@")[1] : "";
  const look = x.flags.find((f) => f.k === "lookalike");
  const linkedCase = A.cases.find((c) => c.emailIds.includes(x.email_id));
  const [tc, tl] = mailTier(x.tier);
  return ph("Mailbox screening", `${A.emails.length} emails · ${A.kpis.emailsFlagged} flagged`)
  + `<div class="card" id="mail-summary" style="margin-bottom:14px"><div class="bd">${mailSummary(A)}</div></div>
  <div class="split"><div class="clist">${list.map((e) => { const [c, l] = mailTier(e.tier); return `<button class="citem ${e.tier === "block" ? "sev-critical" : e.tier === "review" ? "sev-high" : ""} ${e === x ? "on" : ""}" data-action="email" data-id="${esc(e.email_id)}"><div class="top">${st(c, l)}<span style="margin-left:auto">${fmtDate(e.received_at)}</span></div><div class="t">${esc(e.subject)}</div><div class="m"><span class="mono">${esc(e.from)}</span></div></button>`; }).join("")}</div>
  <div><section class="card"><div class="bd"><div class="chead"><div class="scorebox ${x.tier}"><b>${Math.round(x.score * 100)}</b><span>risk</span></div><div style="flex:1"><div>${st(tc, tl)}</div><h2>${esc(x.subject)}</h2></div>${linkedCase ? `<a class="btn sm primary" href="#/app/cases/${linkedCase.id}">Case ${linkedCase.id}</a>` : ""}</div>
    <dl class="mhead mt"><dt>From</dt><dd>${esc(x.from_name)} &lt;${esc(x.from)}&gt;</dd>${x.reply_to ? `<dt>Reply-To</dt><dd>${esc(x.reply_to)}</dd>` : ""}<dt>To</dt><dd>${esc(x.to)}</dd><dt>Received</dt><dd>${fmtDateTime(x.received_at)}</dd>${x.attachments ? `<dt>Attachments</dt><dd>${esc(x.attachments)}</dd>` : ""}</dl>
    ${look && realDomain ? domainDiff(x.domain, realDomain) : ""}
    ${x.flags.length ? x.flags.map((f) => `<div class="flag">${icon("alert", 16)}<span>${esc(f.text)}</span></div>`).join("") : x.trusted ? `<div class="okline">${icon("check", 16)}<span>Sender verified against ${x.vendor ? "the vendor master" : "the company domain"}.</span></div>` : ""}
    <div class="mbody mt">${highlight(x.body, x.cues)}</div></div></section>
  <div class="grid g2 mt">${card("Message analysis", `<div class="small" style="display:flex;justify-content:space-between"><span>Fraud intent</span><b>${Math.round(x.nb.p * 100)}%</b></div><div class="wbar"><i style="width:${x.nb.p * 100}%;background:${x.nb.p > 0.6 ? "var(--hold)" : "var(--b-600)"}"></i></div>
      ${x.cues.length ? `<div class="mt">${x.cues.map((c) => `<mark class="${c.k}" style="display:inline-block;margin:0 4px 4px 0;font-size:12px">${esc(c.label)}</mark>`).join("")}</div>` : `<p class="small muted mt">No payment-instruction language.</p>`}`)}
    ${card("Linked records", `${x.vendor ? `<p class="small">${x.trusted ? "Supplier" : "Impersonates"}: <a href="#" data-action="vendor" data-id="${esc(x.vendor.vendor_id)}">${esc(x.vendor.vendor_name)}</a></p>` : ""}
      ${x.impersonatesEmployee ? `<p class="small">Impersonates: <b>${esc(x.impersonatesEmployee.name)}</b>, ${esc(x.impersonatesEmployee.designation)}</p>` : ""}
      ${x.changeGroups.map((g) => `<p class="small" style="color:var(--hold)">Bank details changed ${fmtDateTime(g.at)} by ${esc(userName(g.changed_by))}</p>`).join("")}
      ${x.amount ? `<p class="small">Amount requested: <b>${money(x.amount)}</b></p>` : ""}${!x.vendor && !x.impersonatesEmployee && !x.changeGroups.length && !x.amount ? `<p class="small muted">None.</p>` : ""}`)}</div></div></div>`;
}

// ---------------------------------------------------------------------------------------------
// Vendors
// ---------------------------------------------------------------------------------------------
function vVendors(A) {
  const q = S.vq.toLowerCase();
  const list = sortRows("vendors", A.vendors.filter((v) => !v.synthetic && (!q || `${v.vendor_name} ${v.vendor_id} ${v.gstin || ""}`.toLowerCase().includes(q))), { risk: (v) => v.risk, vendor: (v) => v.vendor_name, spend: (v) => v.spend, count: (v) => v.invoiceCount, run: (v) => v.scheduled });
  return ph("Vendors", `${list.length} suppliers`)
  + `<div class="card" style="margin-bottom:14px"><div class="hd"><h3>Spend and risk</h3><div class="r">Bubble size is the number of invoices</div></div><div class="bd"><div class="chartbox">${vendorMap(list)}</div>
    <div class="legend"><span><i style="background:${COL.hold};border-radius:50%"></i>Hold</span><span><i style="background:${COL.review};border-radius:50%"></i>Review</span><span><i style="background:${COL.release};border-radius:50%"></i>Clear</span><span>Select a bubble to open the supplier</span></div></div></div>
  <div class="toolbar"><div class="search">${icon("search")}<input class="field" type="search" placeholder="Search supplier, ID or GSTIN" value="${esc(S.vq)}" data-input="vq" aria-label="Search suppliers"></div></div>
  <section class="card"><div class="tblwrap"><table class="tbl"><thead><tr>${th("vendors", "risk", "Score")}${th("vendors", "vendor", "Supplier")}${th("vendors", "spend", "Billed, 12 mo", "num")}${th("vendors", "count", "Invoices", "num")}${th("vendors", "run", "In run", "num")}<th>Alerts</th></tr></thead><tbody>
  ${list.map((v) => `<tr class="click" data-vendor="${esc(v.vendor_id)}"><td>${scoreChip(v)}</td><td><b>${esc(v.vendor_name)}</b><div class="sub">${esc(v.vendor_id)} · since ${fmtDate(v.created_on)}</div></td><td class="num">${m(v.spend)}</td><td class="num">${v.invoiceCount}</td><td class="num">${v.scheduled ? m(v.scheduled) : "—"}</td>
    <td>${v.signals.slice(0, 2).map((s) => `<span class="tag">${esc(SIGNALS[s.code]?.label)}</span>`).join("") || `<span class="faint small">—</span>`}${v.signals.length > 2 ? `<span class="sub"> +${v.signals.length - 2}</span>` : ""}</td></tr>`).join("")}</tbody></table></div></section>`;
}
function vendorMap(list) {
  const xs = list.filter((v) => v.spend > 0);
  if (xs.length < 2) return `<p class="small muted">Not enough suppliers to plot.</p>`;
  const lo = 10 ** Math.floor(Math.log10(Math.min(...xs.map((v) => v.spend)))), hi = 10 ** Math.ceil(Math.log10(Math.max(...xs.map((v) => v.spend))));
  const maxN = Math.max(...xs.map((v) => v.invoiceCount), 1);
  const pts = [...xs].sort((a, b) => b.invoiceCount - a.invoiceCount).map((v) => ({
    x: v.spend, y: v.risk, r: 4.5 + Math.sqrt(v.invoiceCount / maxN) * 12, color: TIER_COL[v.tier],
    tip: `${v.vendor_name}\n${m(v.spend)} billed · ${v.invoiceCount} invoices\nScore ${v.risk}${v.signals.length ? ` · ${v.signals.length} alert${v.signals.length > 1 ? "s" : ""}` : ""}`,
    attrs: `data-vendor="${esc(v.vendor_id)}" tabindex="0" role="button" aria-label="${esc(v.vendor_name)}, score ${v.risk}, ${m(v.spend)} billed"`,
  }));
  return scatter(pts, {
    W: 900, H: 280, cls: "vmap", label: "Suppliers by amount billed and risk score",
    x: { min: lo, max: hi, log: true, ticks: logTicks(lo, hi), fmt: m, title: "Billed, 12 months (log scale)" },
    y: { min: 0, max: 100, ticks: [0, 25, 50, 75, 100], title: "Risk score" },
    under: (sx, sy, b) => `<line class="thr" x1="${b.L}" x2="${b.R}" y1="${sy(S.settings.blockAt).toFixed(1)}" y2="${sy(S.settings.blockAt).toFixed(1)}" stroke="${COL.hold}"/><text class="thrl" x="${b.R - 4}" y="${(sy(S.settings.blockAt) - 5).toFixed(1)}" text-anchor="end" fill="${COL.hold}">Hold ${S.settings.blockAt}</text><line class="thr" x1="${b.L}" x2="${b.R}" y1="${sy(S.settings.reviewAt).toFixed(1)}" y2="${sy(S.settings.reviewAt).toFixed(1)}" stroke="${COL.review}"/><text class="thrl" x="${b.R - 4}" y="${(sy(S.settings.reviewAt) - 5).toFixed(1)}" text-anchor="end" fill="#b54708">Review ${S.settings.reviewAt}</text>`,
  });
}
function timelineChart(v, A) {
  const invs = A.invoices.filter((i) => i.vendor_id === v.vendor_id && i.invoice_date).sort((a, b) => a.invoice_date - b.invoice_date);
  if (invs.length < 2) return `<p class="small muted">Not enough invoices.</p>`;
  const W = 580, H = 200, P = 52;
  const t0 = +invs[0].invoice_date, t1 = +invs[invs.length - 1].invoice_date || t0 + 1;
  const maxA = Math.max(...invs.map((i) => i.amount)) * 1.15;
  const limits = [...new Map(A.employees.filter((e) => e.approval_limit > 0 && e.approval_limit <= maxA && e.approval_limit >= maxA * 0.25).map((e) => [e.approval_limit, e])).values()];
  const x = (t) => P + ((t - t0) / Math.max(t1 - t0, 1)) * (W - P - 14), y = (a) => H - 26 - (a / maxA) * (H - 40);
  const col = { block: "#b42318", review: "#e08a2d", clear: "#2f9e6e" };
  return `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Invoice amounts over time"><line x1="${P}" y1="${H - 26}" x2="${W - 10}" y2="${H - 26}" stroke="#dde3ec"/>
    ${[0.5, 1].map((f) => `<line x1="${P}" x2="${W - 10}" y1="${y((maxA * f) / 1.15)}" y2="${y((maxA * f) / 1.15)}" stroke="#edf0f6"/><text class="axis" x="${P - 6}" y="${y((maxA * f) / 1.15) + 3}" text-anchor="end">${esc(m((maxA * f) / 1.15))}</text>`).join("")}
    ${limits.map((e) => `<line x1="${P}" x2="${W - 10}" y1="${y(e.approval_limit)}" y2="${y(e.approval_limit)}" stroke="#6d28d9" stroke-dasharray="5 4"/><text class="axis" x="${W - 12}" y="${y(e.approval_limit) - 4}" text-anchor="end" fill="#6d28d9">Approval limit ${esc(m(e.approval_limit))}</text>`).join("")}
    ${invs.map((i) => `<circle class="tl-pt" cx="${x(+i.invoice_date).toFixed(1)}" cy="${y(i.amount).toFixed(1)}" r="4.5" fill="${col[i.tier]}" opacity=".9" data-tip="${esc(i.invoice_no)} · ${money(i.amount)}\n${fmtDate(i.invoice_date)} · score ${i.risk}"/>`).join("")}
    <text class="axis" x="${P}" y="${H - 8}">${fmtDate(invs[0].invoice_date)}</text><text class="axis" x="${W - 10}" y="${H - 8}" text-anchor="end">${fmtDate(invs[invs.length - 1].invoice_date)}</text></svg>`;
}
function benfordChart(amounts) {
  const b = benford(amounts);
  const W = 300, H = 130, bw = 24;
  const maxP = Math.max(...b.obs.slice(1), ...BENFORD.slice(1)) * 1.1;
  const y = (p) => H - 20 - (p / maxP) * (H - 30);
  const pts = BENFORD.slice(1).map((p, d) => `${18 + d * 31 + bw / 2},${y(p).toFixed(1)}`).join(" ");
  return `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="First-digit distribution">${b.obs.slice(1).map((p, d) => `<rect x="${18 + d * 31}" y="${y(p)}" width="${bw}" height="${H - 20 - y(p)}" rx="2" fill="#b8c3d9" data-tip="First digit ${d + 1}\nObserved ${(p * 100).toFixed(1)}% · Benford ${(BENFORD[d + 1] * 100).toFixed(1)}%"/><text class="axis" x="${18 + d * 31 + bw / 2}" y="${H - 6}" text-anchor="middle">${d + 1}</text>`).join("")}
    <polyline points="${pts}" fill="none" stroke="#1f3a8a" stroke-width="2"/></svg><div class="tiny muted">${b.n} invoices · ${b.n < 50 ? "sample too small for a reliable test" : b.conformity}</div>`;
}
function vendorDrawer(v) {
  const A = S.A;
  const gst = parseGSTIN(v.gstin), pan = parsePAN(v.pan) || (gst?.format ? parsePAN(gst.pan) : null);
  const invs = A.invoices.filter((i) => i.vendor_id === v.vendor_id).sort((a, b) => b.invoice_date - a.invoice_date);
  const cases = A.cases.filter((c) => c.vendorIds.includes(v.vendor_id));
  const head = `<div class="scorebox ${v.tier}"><b>${v.risk}</b><span>score</span></div><div><div class="sub mono">${esc(v.vendor_id)}</div><h2 style="font-size:17px;margin:2px 0">${esc(v.vendor_name)}</h2><div class="small muted">${m(v.spend)} billed · ${v.invoiceCount} invoices${v.scheduled ? ` · ${m(v.scheduled)} in run` : ""}</div></div>`;
  const body = `<dl class="kv"><dt>GSTIN</dt><dd class="mono">${esc(v.gstin || "—")} ${gst ? (gst.valid ? st("ok", "Valid") : st("hold", "Invalid")) : ""}</dd>
    <dt>PAN</dt><dd class="mono">${esc(pan?.pan || "—")}${pan ? ` <span class="muted">(${esc(pan.type)})</span>` : ""}</dd><dt>Address</dt><dd>${esc(v.address || "—")}</dd><dt>Contact</dt><dd>${esc(v.phone || "—")} · ${esc(v.email || "—")}</dd>
    <dt>Bank account</dt><dd class="mono">${esc(v.bank_account || "—")} · ${esc(v.ifsc || "")}</dd><dt>Account name</dt><dd>${esc(v.account_name || "—")}</dd><dt>Onboarded</dt><dd>${fmtDate(v.created_on)} · ${esc(userName(v.created_by))}</dd></dl>
    ${v.signals.length ? `<h3>Alerts</h3><div class="card"><div class="bd flush">${v.signals.map(sigRow).join("")}</div></div>` : ""}
    ${cases.length ? `<p class="mt">${cases.map((c) => `<a class="btn sm primary" href="#/app/cases/${c.id}">${c.id} · ${esc(statusLabel(statusOf(c)))}</a>`).join(" ")}</p>` : ""}
    <h3>Invoice history</h3><div class="chartbox">${timelineChart(v, A)}</div>
    <h3>First-digit profile</h3><div class="chartbox" style="max-width:340px">${benfordChart(invs.map((i) => i.amount))}</div>
    <h3>Recent invoices</h3><div class="card"><div class="tblwrap"><table class="tbl"><tbody>${invs.slice(0, 12).map((i) => `<tr class="click" data-inv="${esc(i.doc_id)}"><td>${scoreChip(i)}</td><td class="mono">${esc(i.invoice_no)}</td><td class="nowrap small">${fmtDate(i.invoice_date)}</td><td class="num">${money(i.amount)}</td><td class="small">${esc(i.status)}</td></tr>`).join("")}</tbody></table></div></div>`;
  return [head, body];
}

// ---------------------------------------------------------------------------------------------
// Assistant
// ---------------------------------------------------------------------------------------------
const SUGGEST = ["What is on hold this run?", "Which cases need action first?", "Explain C-01", "Feedstock variances", "Which emails are fraudulent?", "What can we recover?"];
const usesOwnKey = () => !!OWN_KEY[S.llm.provider];
function modelBar() {
  const own = usesOwnKey();
  return `<div class="modelbar">${icon("assistant", 16)}<span>Answers from <b>${esc(llmLabel(S.llm))}</b></span><span class="mb-act">
    ${own && S.server.configured ? `<button class="btn sm ghost" data-action="use-site-model">Use this site's AI</button>` : ""}
    <button class="btn sm" data-action="own-key" aria-expanded="${S.ownKeyForm}">${icon("key", 14)}${own ? "Change my key" : "Use my own key"}</button></span></div>`;
}
function ownKeyForm() {
  const p = usesOwnKey() ? S.llm.provider : "gemini", d = OWN_KEY[p];
  return `<form class="ownkey" data-form="own-key">
    <div class="ok-grid"><label>Provider<select class="field" id="ok-provider">${Object.entries(OWN_KEY).map(([k, v]) => `<option value="${k}" ${k === p ? "selected" : ""}>${v.name}</option>`).join("")}</select></label>
      <label>API key<input class="field" type="password" id="ok-key" autocomplete="off" spellcheck="false" placeholder="${usesOwnKey() && S.llm.api_key ? `Saved key ending ${esc(S.llm.api_key.slice(-4))}; paste a new one to replace it` : "Paste your API key"}"></label>
      <label>Model<input class="field" id="ok-model" value="${esc(usesOwnKey() ? S.llm.model || d.model : d.model)}" spellcheck="false"></label></div>
    <p class="tiny muted" style="margin:8px 0 0">Your key is kept only in this browser and sent straight to the provider, never to HaltPay's server. <a id="ok-link" href="${d.keyUrl}" target="_blank" rel="noopener">Get a ${d.name} key</a></p>
    <div class="ok-act"><span class="small" id="ok-result" aria-live="polite"></span>${usesOwnKey() ? `<button class="btn sm ghost" type="button" data-action="forget-key">Forget my key</button>` : ""}<button class="btn sm ghost" type="button" data-action="own-key-cancel">Cancel</button><button class="btn sm primary" type="submit">Save and test</button></div></form>`;
}
function aiCallout() {
  const i = S.aiIssue;
  if (!i) return "";
  return i.kind === "shared"
    ? `<div class="ai-callout" role="status">${icon("alert", 16)}<span><b>This site's AI is busy or has used its quota for now.</b> Answers are coming from the built-in engine. Add your own Gemini or OpenAI key to keep using a language model.</span><button class="btn sm primary" data-action="own-key">Use my own key</button></div>`
    : `<div class="ai-callout" role="status">${icon("alert", 16)}<span><b>Your key could not be used.</b> ${esc(i.error)}</span><button class="btn sm" data-action="own-key">Change my key</button></div>`;
}
function vAssistant() {
  const ext = llmEnabled(S.llm);
  const msgs = [{ role: "bot", text: `Hello ${me().name.split(" ")[0]}. Ask about payments, cases, suppliers or employees.` }, ...S.chat];
  return ph("Assistant", "Questions about payments, cases, suppliers or people, answered only from the screening results")
  + `<section class="card chat">${modelBar()}${S.ownKeyForm ? ownKeyForm() : ""}${aiCallout()}<div class="msgs" role="log" aria-label="Conversation" tabindex="0">${msgs.map((x) => `<div class="msg ${x.role}">${x.role === "bot" ? md(x.text) : esc(x.text)}${x.role === "bot" && (ext || x.failed) && x.source ? `<div class="src">${esc(x.source)}</div>` : ""}</div>`).join("")}${S.busy ? `<div class="msg bot typing">Working…</div>` : ""}</div>
    <div class="suggest">${SUGGEST.map((q) => `<button data-action="ask" data-q="${esc(q)}">${esc(q)}</button>`).join("")}</div>
    <form class="composer" data-form="ask"><input class="field" id="q" placeholder="Ask a question" autocomplete="off" aria-label="Question"><button class="btn primary" type="submit">${icon("send", 15)}Ask</button></form></section>`;
}
async function ask(q) {
  q = q.trim(); if (!q || S.busy) return;
  const history = S.chat.map((x) => ({ role: x.role === "bot" ? "assistant" : "user", content: x.text }));
  S.chat.push({ role: "user", text: q }); S.busy = true; render();
  const r = await answer(S.A, q, S.llm, history);
  S.busy = false; S.chat.push({ role: "bot", text: r.text, source: r.source, failed: r.failed });
  S.aiIssue = r.failed ? { kind: r.failed, error: r.error } : null;
  if (S.view === "assistant") { render(); $("#q")?.focus(); }
}
async function saveOwnKey() {
  const provider = $("#ok-provider").value, d = OWN_KEY[provider];
  const key = $("#ok-key").value.trim() || (S.llm.provider === provider ? S.llm.api_key : "");
  const out = $("#ok-result"), btn = $('[data-form="own-key"] [type="submit"]');
  if (!key) { out.textContent = "Paste your API key first."; out.style.color = "var(--hold)"; $("#ok-key").focus(); return; }
  const next = { ...S.llm, provider, api_key: key, model: $("#ok-model").value.trim() || d.model, base_url: "" };
  out.textContent = "Testing your key…"; out.style.color = ""; btn.disabled = true;
  const r = await testConnection(next);
  btn.disabled = false;
  if (!r.ok) { out.textContent = r.message; out.style.color = "var(--hold)"; return; }
  S.llm = next; saveLLM(next); S.ownKeyForm = false; S.aiIssue = null;
  render(); toast(`Your ${d.name} key works. The assistant and memos now use it.`);
}

// ---------------------------------------------------------------------------------------------
// Value
// ---------------------------------------------------------------------------------------------
const MODEL_DEFAULT = { spend: 4000000000, invoices: 30000, leakage: 0.5, caught: 70, rate: 900, sample: 10, minutes: 6, flagged: 1.5, reviewMin: 15, cost: 1200000 };
function valueCalc(A) {
  const p = { ...MODEL_DEFAULT, ...(S.model || {}) };
  const prevented = p.spend * (p.leakage / 100) * (p.caught / 100);
  const labourToday = p.invoices * (p.sample / 100) * (p.minutes / 60) * p.rate;
  const labourWith = p.invoices * (p.flagged / 100) * (p.reviewMin / 60) * p.rate;
  const labourSaved = labourToday - labourWith;
  const annualBenefit = prevented + labourSaved;
  return { p, prevented, labourToday, labourWith, labourSaved, annualBenefit, roi: p.cost > 0 ? annualBenefit / p.cost : 0, payback: annualBenefit > 0 ? (p.cost / annualBenefit) * 12 : null, net: annualBenefit - p.cost };
}
const WI_MODEL = [["leakage", "Loss rate", 0, 3, 0.1, (v) => `${(+v).toFixed(1)}% of spend`], ["caught", "Losses prevented", 0, 100, 1, (v) => `${Math.round(v)}%`], ["flagged", "Payments flagged for review", 0.1, 10, 0.1, (v) => `${(+v).toFixed(1)}%`], ["cost", "Platform cost per year", 0, 10000000, 100000, (v) => m(v)]];
function bizBody(v) {
  const p = v.p, ben = v.annualBenefit / 12;
  const maxBar = Math.max(v.prevented, Math.abs(v.labourSaved), p.cost, 1);
  const bar = (label, val, color, tip) => `<div class="row" style="grid-template-columns:150px 1fr 90px" data-tip="${esc(tip)}"><span>${label}</span><div class="track"><i style="width:${(Math.abs(val) / maxBar) * 100}%;background:${color}"></i></div><span class="right small">${val < 0 ? "−" : ""}${m(Math.abs(val))}</span></div>`;
  const months = Array.from({ length: 25 }, (_, k) => ben * k - p.cost * (k >= 12 ? 2 : 1));
  return `<div style="display:flex;gap:32px;flex-wrap:wrap;margin-bottom:14px"><div><div class="small muted">Return on cost</div><div class="bigfig pos">${v.roi.toFixed(1)}×</div></div><div><div class="small muted">Net benefit / year</div><div class="bigfig">${m(v.net)}</div></div><div><div class="small muted">Payback</div><div class="bigfig">${v.payback !== null ? `${v.payback.toFixed(1)} mo` : "—"}</div></div></div>
    <div class="hbars">${bar("Losses prevented", v.prevented, "var(--release)", `Losses prevented\n${m(p.spend)} spend × ${p.leakage}% loss rate × ${p.caught}% prevented`)}${bar("Review time saved", v.labourSaved, v.labourSaved >= 0 ? "var(--info)" : "var(--hold)", `Review time saved\nManual checks ${m(v.labourToday)} → flagged reviews ${m(v.labourWith)} a year`)}${bar("Platform cost", -p.cost, "var(--hold)", `Platform cost\n${m(p.cost)} a year`)}</div>
    <h4 class="small" style="margin:16px 0 6px">Cumulative net benefit, first 24 months</h4>
    <div class="chartbox">${netLine(months, { fmt: m, label: "Cumulative net benefit over 24 months", marker: v.payback !== null && v.payback <= 24 ? { at: v.payback, label: `Pays back in ${v.payback.toFixed(1)} months` } : null, tip: (val, k) => `Month ${k}\n${val >= 0 ? "Net gain" : "Net cost"} ${m(Math.abs(val))}` })}</div>`;
}
function valueDonut(byType) {
  const rows = Object.entries(byType).sort((a, b) => b[1] - a[1]), total = sum(rows.map((r) => r[1]));
  const ring = donut(rows.map(([k, val], i) => ({ value: val, color: PALETTE[i % PALETTE.length], tip: `${k}\n${m(val)} · ${pctOf(val, total)} of value` })), { center: m(total), sub: "identified", label: `Value by risk type: ${rows.map(([k, val]) => `${k} ${m(val)}`).join(", ")}` });
  return `<div class="dwrap">${ring}<ul class="dlegend">${rows.map(([k, val], i) => `<li><span data-tip="${esc(k)}\n${pctOf(val, total)} of identified value"><i style="background:${PALETTE[i % PALETTE.length]}"></i>${esc(k)}<span class="v">${m(val)}</span></span></li>`).join("")}</ul></div>`;
}
function vValue(A) {
  const v = valueCalc(A), p = v.p, k = A.kpis, t = runTotals(A);
  S.valueCalc = v;
  const field = (key, label, step = "any") => `<label>${label}<input class="field" type="number" step="${step}" min="0" value="${p[key]}" data-model="${key}"></label>`;
  const byType = {};
  for (const c of A.cases) { const key = { shell_vendor: "Conflict of interest", bank_change_fraud: "Bank-detail fraud", impersonation_email: "Email fraud", duplicate_invoice: "Duplicate billing", duplicate_vendor: "Duplicate billing", feedstock_overbilling: "Feedstock over-billing", new_vendor: "Vendor onboarding", amount_error: "Billing errors", split_invoice: "Approval breaches", control_breach: "Approval breaches" }[c.type] || "Other"; byType[key] = (byType[key] || 0) + (recoveredOf(c) || atStake(c)); }
  return ph("Value", "", `<button class="btn" data-action="pdf">${icon("file", 15)}Report</button>`)
  + `<div class="grid g4">
      <div class="kpi hold"><div class="l">Held this run</div><div class="v">${m(t.hold.a)}</div><div class="s">${t.hold.n} payments</div></div>
      <div class="kpi release"><div class="l">Recovered</div><div class="v">${m(recoveredYTD(A))}</div><div class="s">this financial year</div></div>
      <div class="kpi"><div class="l">Recoverable</div><div class="v">${m(recoverableOpen(A))}</div><div class="s">open cases</div></div>
      <div class="kpi"><div class="l">Fraud attempts blocked</div><div class="v">${m(k.attempted)}</div><div class="s">email</div></div></div>
  <div class="grid g2 mt">
    <div class="grid" style="align-content:start">
      ${card("Value by risk type", valueDonut(byType))}
      ${card("Try different assumptions", `<div class="wi">${WI_MODEL.map(([key, label, min, max, step, fmt]) => `<label><span class="lh">${label}<b id="wv-${key}">${esc(fmt(p[key]))}</b></span><input type="range" min="${min}" max="${max}" step="${step}" value="${p[key]}" data-wi-model="${key}"></label>`).join("")}</div>`, { right: `<button class="btn sm ghost" data-action="model-reset">Reset</button>` })}
    </div>
    ${card("Business case", bizBody(v), { id: "biz" })}
  </div>
  <div class="mt">${card("Assumptions", `<div class="form" style="grid-template-columns:repeat(5,minmax(0,1fr))">${field("spend", `Annual spend (${currency()})`)}${field("invoices", "Invoices / year")}${field("leakage", "Loss rate (%)", "0.1")}${field("caught", "Prevented (%)", "1")}${field("cost", `Platform cost (${currency()})`)}
      ${field("rate", `Analyst cost / hr (${currency()})`)}${field("sample", "Checked manually (%)")}${field("minutes", "Min / manual check")}${field("flagged", "Flagged (%)", "0.1")}${field("reviewMin", "Min / flagged review")}</div>`, { right: `<button class="btn sm ghost" data-action="model-reset">Reset</button>` })}</div>`;
}

// ---------------------------------------------------------------------------------------------
// Methodology
// ---------------------------------------------------------------------------------------------
const SIM_CODES = ["ROUND_AMOUNT", "OFF_HOURS", "NO_PO", "ML_ANOMALY", "BANK_CHANGE_RECENT", "NEW_VENDOR", "LIMIT_CLUSTER", "SOD_SELF_APPROVAL", "WEIGHT_GAP", "GRADE_MISMATCH", "DUP_FUZZY", "EMP_PAN"];
function simResult() {
  const ws = SIM_CODES.filter((c) => S.sim.has(c)).map((c) => sigW({ code: c }));
  const p = 1 - ws.reduce((a, w) => a * (1 - w), 1), score = Math.round(p * 100);
  const tier = score >= S.settings.blockAt ? "block" : score >= S.settings.reviewAt ? "review" : "clear";
  return { score, tier, formula: ws.length ? `1 − ${ws.map((w) => `(1 − ${w.toFixed(2)})`).join(" × ")} = ${p.toFixed(2)}` : "No exceptions selected, so the score is 0" };
}
const simDecision = (r) => `${st(TIER_DEC[r.tier], DEC_LABEL[TIER_DEC[r.tier]])} <span class="small muted">at score ${r.score}</span>`;
function updateSim() {
  const r = simResult(), svg = $("#sim-out .gauge");
  if (!svg) return;
  svg.querySelector(".needle").style.setProperty("--a", `${-90 + (r.score / 100) * 180}deg`);
  svg.querySelector(".gv").textContent = r.score;
  svg.setAttribute("aria-label", `Example score ${r.score} of 100`);
  $("#sim-dec").innerHTML = simDecision(r);
  $("#sim-f").textContent = r.formula;
}
function vMethod(A) {
  const fam = { employee_link: "Conflict of interest", bank_change: "Bank details", duplicate: "Duplicate billing", feedstock: "Feedstock", amount: "Amounts", control: "Process", split: "Process", vendor_master: "Vendor master", pattern: "Patterns", ml: "Anomaly", new_vendor: "Vendor master" };
  const r = simResult();
  return ph("Methodology", "")
  + card("Try the scoring", `<div class="sim"><div><p class="small muted" style="margin-top:0">Tick the exceptions found on an imaginary payment. Each one closes part of the remaining gap to 100, so strong evidence counts more and weak signals alone stay low.</p>
      <div class="simchips">${SIM_CODES.map((c) => `<label class="simchip"><input type="checkbox" data-sim="${c}"${S.sim.has(c) ? " checked" : ""}>${esc(SIGNALS[c].label)}<span class="w">${Math.round(sigW({ code: c }) * 100)}</span></label>`).join("")}</div></div>
    <div class="simout" id="sim-out">${gauge(r.score, { review: S.settings.reviewAt, block: S.settings.blockAt, label: "Example score" })}<div id="sim-dec" aria-live="polite">${simDecision(r)}</div><span class="formula" id="sim-f">${esc(r.formula)}</span></div></div>`, { right: `<button class="btn sm ghost" data-action="sim-clear">Clear</button>` })
  + `<div class="grid g3 mt">
    ${card("Scoring", `<p class="small" style="margin-top:0"><span class="formula">score = 100 × (1 − Π(1 − wᵢ))</span></p><dl class="kv"><dt>Hold</dt><dd>${S.settings.blockAt} and above</dd><dt>Review</dt><dd>${S.settings.reviewAt} to ${S.settings.blockAt - 1}</dd><dt>Release</dt><dd>below ${S.settings.reviewAt}</dd><dt>Learning</dt><dd>Weights update from case outcomes</dd></dl>`)}
    ${card("Techniques", `<ul class="plain"><li>Entity resolution across functions</li><li>Weighbridge and assay reconciliation</li><li>Approval-limit bunching test</li><li>Isolation-forest anomaly model</li><li>Email header and language analysis</li></ul>`)}
    ${card("Governance", `<ul class="plain"><li>Hold or release stays with the Finance Controller</li><li>Exceptions are indicators, not findings</li><li>Overrides and case actions are logged</li><li>Processing runs in the browser</li></ul>`)}
  </div>
  <div class="grid g-main mt">
    ${card(`Checks <span class="muted small" style="font-weight:400">${Object.keys(SIGNALS).length}</span>`, `<div class="tblwrap"><table class="tbl"><thead><tr><th>Check</th><th>Group</th><th>Control</th><th>Data</th><th class="num">Weight</th></tr></thead><tbody>
      ${Object.entries(SIGNALS).map(([code, s]) => `<tr><td>${esc(s.label)}</td><td class="small">${esc(fam[s.family] || s.family)}</td><td class="mono small">${controlOf(code)?.id || "—"}</td><td>${s.src.map(dept).join("")}</td><td class="num">${Math.round((S.learned.weights[code] ?? s.w) * 100)}</td></tr>`).join("")}</tbody></table></div>`, { flush: true })}
    <div class="grid" style="align-content:start">
      ${card("Controls", `<div class="tblwrap"><table class="tbl"><tbody>${CONTROLS.map((c) => `<tr><td class="mono">${c.id}</td><td>${esc(c.name)}</td><td>${dept(c.owner)}</td></tr>`).join("")}</tbody></table></div>`, { flush: true })}
      ${card("Industry context", `<ul class="plain"><li>5% of revenue lost to occupational fraud; 12-month median detection · <a href="https://www.acfe.com/-/media/files/acfe/pdfs/rttn/2024/2024-report-to-the-nations.pdf" target="_blank" rel="noopener">ACFE 2024</a></li><li>$2.77B reported business-email-compromise losses · <a href="https://www.ic3.gov/AnnualReport/Reports/2024_IC3Report.pdf" target="_blank" rel="noopener">FBI IC3 2024</a></li></ul>`)}
    </div>
  </div>`;
}

// ---------------------------------------------------------------------------------------------
// Product tour
// ---------------------------------------------------------------------------------------------
// each stop: the tab it opens (view), the element it points at (sel, widened to the closest `up`), and what to say
function tourSteps(A) {
  const topInvoice = () => A.invoices.filter((i) => i.status === "Scheduled").sort((a, b) => b.risk - a.risk)[0];
  const stop = (tab, view, sel, title, body, extra = {}) => ({ tab, view, sel, title, body, ...extra });
  return [
    stop("Welcome", "overview", null, "Welcome to HaltPay", "HaltPay checks every supplier payment before Finance releases it, using records from accounts payable, procurement, HR, operations and IT. This tour visits each tab in about two minutes. Use the <kbd>←</kbd> and <kbd>→</kbd> keys or the buttons below."),
    stop("Overview", "overview", ".grid.g5", "Headline figures", "What is on hold in this week's run, what has been recovered and what is still recoverable, each with its trend. Hover a card for details."),
    stop("Overview", "overview", ".dwrap", "This week's payment run", "Every scheduled payment is marked hold, review or release. Select a segment or a row to open those payments.", { up: ".card" }),
    stop("Overview", "overview", ".heat", "Exceptions by control", "Each row is an internal control and each column a month. Darker cells mean more exceptions; hover a cell for the count.", { up: ".card" }),
    stop("Payment run", "run", ".riskmap", "Risk map", "Every payment in the run, plotted by risk score and amount. Select a dot to see why it scored the way it did.", { up: ".card" }),
    stop("Payment run", "run", ".wi", "Try other thresholds", "Drag the sliders to see which payments would be held or reviewed at other scores, and how the amount held changes. Apply them when you are happy."),
    stop("Payment run", "run", "tr[data-inv] .seg", "Decide each payment", "Accept the suggested decision or override it. Overrides are recorded, and the hold list for the bank downloads from the top of the page."),
    stop("Payment run", "run", '[data-action="approve-run"]', "Approve the run", "Once nothing is left in review, the Finance Controller approves the run. Decisions are then locked until the run is reopened."),
    stop("Payment run", "run", ".drawer .scorepanel", "Why a payment is held", "Each exception moves the score closer to the review and hold lines. The gauge shows the final score, and every exception is listed with the records behind it.",
      { before: () => { const i = topInvoice(); if (i) openDrawer(...invoiceDrawer(i)); }, after: () => closeDrawer() }),
    stop("Cases", "cases", ".pipe", "Case pipeline", "Exceptions that belong together become a case. Select a stage to see the cases in it."),
    stop("Cases", "cases", ".chead", "A case file", "The evidence, the amount at stake, the owner and the activity timeline. Confirming or dismissing a case teaches HaltPay which checks to trust.", { up: ".card" }),
    stop("Cases", "cases", "#memo-card", "Investigation memo", "Draft a memo for the CFO and Internal Audit in one click. Google Gemini writes it from the case evidence."),
    stop("Feedstock", "feedstock", ".feedmap", "Weighbridge check", "Each battery lot billed against what the weighbridge recorded. Lots below the green band were billed for more weight than arrived.", { up: ".card" }),
    stop("Feedstock", "feedstock", ".flows", "Chemistry check", "Billed battery chemistry against the lab result. Red ribbons are lots billed as a more valuable chemistry than the lab found.", { up: ".card" }),
    stop("Entity links", "graph", "svg.graph", "Who is connected to whom", "Suppliers, employees and the identifiers they share, such as a PAN or a bank account. Drag nodes to rearrange them and hover one to trace its links.", { up: ".card" }),
    stop("Mailbox", "inbox", "#mail-summary", "Mailbox screening", "Payment-instruction emails are checked for look-alike sender domains, impersonation and pressure tactics."),
    stop("Mailbox", "inbox", ".mbody", "Warning signs in the email", "Suspicious phrases are highlighted in the message, and a spoofed sender domain is shown next to the real one on file.", { up: ".card" }),
    stop("Vendors", "vendors", ".vmap", "Supplier risk map", "Each bubble is a supplier: how much it billed and how risky it looks. Select a bubble for its full profile.", { up: ".card" }),
    stop("Assistant", "assistant", ".modelbar", "Ask in plain English", "Google Gemini answers from the screening results, citing case and invoice IDs. If the site's quota runs out, you can use your own Gemini or OpenAI key."),
    stop("Assistant", "assistant", ".suggest", "Not sure what to ask?", "Start with one of these questions."),
    stop("Value", "value", "#biz", "The business case", "Losses prevented, review time saved and platform cost, with the return on cost and the month the platform pays for itself."),
    stop("Value", "value", "[data-wi-model]", "Try your own assumptions", "Drag a slider and the business case updates as you go.", { up: ".card" }),
    stop("Methodology", "method", ".sim", "How the score works", "Tick exceptions on an imaginary payment and watch the gauge. Strong evidence counts for more; weak signals alone stay low.", { up: ".card" }),
    stop("Data & settings", "data", "#drop", "Bring your own data", "Drop CSV, Excel or email files exported from any ERP. Columns are recognised automatically, and the files never leave your browser.", { up: ".card" }),
    stop("Data & settings", "data", '[data-setting="blockAt"]', "Thresholds", "Set the hold and review scores and the tolerances behind each check. The card beside it chooses which AI model answers.", { up: ".card" }),
    stop("Everywhere", null, ".gsearch", "Search anything", "Press <kbd>Ctrl</kbd> <kbd>K</kbd> (or <kbd>⌘</kbd> <kbd>K</kbd>) to jump straight to a case, supplier, invoice or email."),
    stop("Everywhere", null, ".role", "Switch role", "Each team has its own workspace. Switch user to see HaltPay as Procurement, HR, Operations, IT Security or Internal Audit."),
    stop("Done", null, null, "That's the tour", "Start with this week's payment run, or open any tab from the menu. You can take the tour again from <b>Product tour</b> in the menu."),
  ];
}
// open a tab for the tour and resolve once it has rendered (false when already there)
function tourGo(view) {
  return new Promise((resolve) => {
    if (S.view === view && location.hash.startsWith(`#/app/${view}`)) return resolve(false);
    location.hash = `#/app/${view}`;
    const t0 = Date.now();
    const check = () => ((S.view === view && !$("#workspace").hidden) || Date.now() - t0 > 2500 ? resolve(true) : setTimeout(check, 30));
    setTimeout(check, 30);
  });
}
function beginTour(start = 0) {
  startTour(tourSteps(S.A), {
    navigate: tourGo, start,
    onEnd: ({ quiet, completed }) => {
      store.set("tourDone", true);
      if (completed && !quiet) toast("Tour complete. Take it again any time from Product tour in the menu.");
      $("#view")?.focus({ preventScroll: true });
    },
  });
}
function vTour(A) {
  const steps = tourSteps(A), groups = [];
  steps.forEach((s, n) => {
    if (n === 0 || n === steps.length - 1) return;
    let g = groups.find((x) => x.tab === s.tab);
    if (!g) groups.push((g = { tab: s.tab, items: [] }));
    g.items.push([n, s.title]);
  });
  return ph("Product tour", "A guided walk through every tab, in about two minutes")
  + `<section class="card"><div class="bd tourhero"><div><h2>See what HaltPay does, one feature at a time</h2>
      <p>The tour opens each tab in turn and points at the feature it describes. The page stays live, so you can try things as you go.</p>
      <div class="tourkeys"><span><kbd>→</kbd> or <kbd>Enter</kbd> next</span><span><kbd>←</kbd> back</span><span><kbd>Esc</kbd> close</span></div></div>
    <button class="btn primary" data-action="tour-start" data-step="0">${icon("tour", 16)}Start the tour</button></div></section>
  <div class="mt">${card(`Stops <span class="muted small" style="font-weight:400">${steps.length - 2}</span>`, `<div class="tourstops">${groups.map((g) => `<div class="tourstop"><h4>${esc(g.tab)}</h4><ol>${g.items.map(([n, t]) => `<li><button data-action="tour-start" data-step="${n}"><span class="n">${n}</span>${esc(t)}</button></li>`).join("")}</ol></div>`).join("")}</div>`, { right: "Select a stop to start there" })}</div>`;
}

// ---------------------------------------------------------------------------------------------
// Data & settings
// ---------------------------------------------------------------------------------------------
function vData(A) {
  const counts = S.data ? Object.entries(TABLES).map(([t, spec]) => `<tr><td>${esc(spec.label)}</td><td>${dept(spec.dept)}</td><td class="num">${(S.data[t] || []).length}</td></tr>`).join("") : "";
  const tableOpts = (sel) => `<option value="">Ignore</option>${Object.entries(TABLES).map(([t, s]) => `<option value="${t}" ${t === sel ? "selected" : ""}>${esc(s.label)}</option>`).join("")}`;
  const L = S.llm, set = S.settings;
  const num = (key, label) => `<label>${label}<input class="field" type="number" value="${set[key]}" data-setting="${key}"></label>`;
  return ph("Data & settings", "", `<button class="btn" data-action="restore-default">${icon("refresh", 15)}Restore default data</button>${S.data && !S.isDefault ? `<button class="btn" data-action="clear-data">Remove imported data</button>` : ""}`)
  + `<div class="grid g2">
    ${card("Import", `<label class="drop" id="drop">${icon("upload", 26)}<b>Drop CSV, Excel or .eml files</b><span class="small muted">AP invoices and vendor master required</span><input type="file" id="file" multiple accept=".csv,.tsv,.txt,.xlsx,.xls,.eml" class="sr"></label>
      ${S.pending.map((s, n) => `<div class="srcrow"><div class="top"><b class="small">${esc(s.name)}</b><span class="tiny muted">${s.records ? s.records.length : s.rows.length} rows</span><select class="field" data-src="${n}" aria-label="Table for ${esc(s.name)}" style="margin-left:auto;padding:4px 8px">${tableOpts(s.table)}</select><button class="btn sm ghost" data-action="src-remove" data-n="${n}" aria-label="Remove">${icon("x", 14)}</button></div>
        ${s.table && !s.records ? `<details><summary class="small muted" style="cursor:pointer;margin-top:6px">${Object.keys(s.mapping).length} of ${Object.keys(TABLES[s.table].fields).length} columns mapped</summary><div class="mapgrid">${Object.keys(TABLES[s.table].fields).map((f) => `<label>${f}<select class="field" style="padding:4px 6px" data-map="${n}" data-field="${f}"><option value="">—</option>${s.headers.map((h) => `<option ${s.mapping[f] === h ? "selected" : ""}>${esc(h)}</option>`).join("")}</select></label>`).join("")}</div></details>` : ""}</div>`).join("")}
      ${S.pending.length ? `<p class="mt"><button class="btn primary" data-action="analyse-uploads">Screen ${S.pending.length} file${S.pending.length > 1 ? "s" : ""}</button></p>` : ""}
      <p class="small muted mt">Templates: ${DATA_FILES.map((f) => `<a href="data/${f}" download>${f.replace(".csv", "")}</a>`).join(" · ")}</p>`)}
    ${card("Current data", `${counts ? `<div class="card"><div class="tblwrap"><table class="tbl"><tbody>${counts}</tbody></table></div></div>` : `<p class="muted small">None</p>`}
      <ul class="checks mt">${(A?.checks || []).map((c) => `<li class="${c.on ? "on" : "off"}">${icon(c.on ? "check" : "x", 16)}${esc(c.name)}</li>`).join("")}</ul>`, { right: esc(S.name) })}
  </div>
  <div class="grid g2 mt">
    ${card("Thresholds", `<div class="form">${num("blockAt", "Hold at score")}${num("reviewAt", "Review at score")}${num("bankChangeWindowDays", "Bank-change look-back (days)")}${num("newVendorDays", "New-vendor window (days)")}
        ${num("splitWindowDays", "Split window (days)")}${num("weightTolerancePct", "Weighbridge tolerance (%)")}${num("outlierZ", "Outlier threshold (z)")}
        <label>Anomaly model<select class="field" data-setting="mlEnabled"><option value="true" ${set.mlEnabled ? "selected" : ""}>On</option><option value="false" ${!set.mlEnabled ? "selected" : ""}>Off</option></select></label>
        <label>Currency<select class="field" data-action-change="currency">${["₹", "$", "€", "£"].map((c) => `<option ${currency() === c ? "selected" : ""}>${c}</option>`).join("")}</select></label></div>`, { right: `<button class="btn sm ghost" data-action="settings-reset">Defaults</button>` })}
    ${card("Assistant model", `<div class="form">
        <label class="full">Provider<select class="field" data-llm="provider">${[["builtin", "Built-in engine (no external AI)"], ["proxy", "This site's AI (/api/ai)"], ["gemini", "Google Gemini, my own key"], ["openai", "OpenAI or compatible, my own key"], ["ollama", "Ollama on this computer"]].map(([v, l]) => `<option value="${v}" ${L.provider === v ? "selected" : ""}>${l}</option>`).join("")}</select></label>
        ${L.provider === "openai" || L.provider === "ollama" ? `<label class="full">Base URL<input class="field" data-llm="base_url" value="${esc(L.base_url)}" placeholder="${L.provider === "ollama" ? "http://localhost:11434" : "https://api.openai.com/v1"}"></label>` : ""}
        ${L.provider === "openai" || L.provider === "gemini" ? `<label>API key<input class="field" type="password" data-llm="api_key" value="${esc(L.api_key)}" autocomplete="off" spellcheck="false"></label>` : ""}
        ${L.provider === "openai" || L.provider === "ollama" || L.provider === "gemini" ? `<label>Model<input class="field" data-llm="model" value="${esc(L.model)}" placeholder="${esc(OWN_KEY[L.provider]?.model || "llama3.1")}"></label>` : ""}
        ${L.provider === "proxy" ? `<label class="full">Access code<input class="field" type="password" data-llm="access_code" value="${esc(L.access_code)}"><span class="hint" id="proxy-status"></span></label>` : ""}</div>
      ${OWN_KEY[L.provider] ? `<p class="small muted mt" style="margin-bottom:0">Your key is kept only in this browser and sent straight to ${OWN_KEY[L.provider].name}, never to HaltPay's server. <a href="${OWN_KEY[L.provider].keyUrl}" target="_blank" rel="noopener">Get a key</a></p>` : ""}
      <p class="mt"><button class="btn" data-action="llm-test">Test</button>${L.api_key ? ` <button class="btn ghost" data-action="forget-key">Forget my key</button>` : ""} <span class="small" id="llm-result"></span></p>`)}
  </div>
  ${S.learned.changes.length ? `<div class="mt">${card("Learned weights", `<div class="tblwrap"><table class="tbl"><thead><tr><th>Check</th><th class="num">Confirmed</th><th class="num">Dismissed</th><th class="num">Weight</th></tr></thead><tbody>${S.learned.changes.map((c) => `<tr><td>${esc(c.label)}</td><td class="num">${c.confirmed}</td><td class="num">${c.dismissed}</td><td class="num">${Math.round(c.from * 100)} → <b>${Math.round(c.to * 100)}</b></td></tr>`).join("")}</tbody></table></div>`, { flush: true, right: `<button class="btn sm" data-action="learn-reset">Reset</button>` })}</div>` : ""}`;
}

// ---------------------------------------------------------------------------------------------
// notifications
// ---------------------------------------------------------------------------------------------
function notifications() {
  const items = allActivity().slice(0, 14);
  if (items[0]) store.set(`seen.${S.id}`, +items[0].date);
  renderTopbar();
  openDrawer(`<div><h2 style="font-size:17px;margin:0">Notifications</h2><div class="small muted">Case activity</div></div>`, `<ul class="tl">${items.map((r) => actRow(r)).join("")}</ul>`);
}

// ---------------------------------------------------------------------------------------------
// events
// ---------------------------------------------------------------------------------------------
function setRole(r) { if (!ROLES[r]) return; S.role = r; store.set("role", r); renderTopbar(); }
const addNote = (c, action, note) => {
  S.notes[c.key] = [...(S.notes[c.key] || []), { at: new Date().toISOString().slice(0, 16).replace("T", " "), user_id: me().user, action, note, status: "" }];
  store.set(`notes.${S.id}`, S.notes);
};
document.addEventListener("click", async (e) => {
  if (e.target.closest("#bell")) { notifications(); return; }
  const res = e.target.closest("[data-res]");
  if (res) { openResult(+res.dataset.res); return; }
  if (!e.target.closest(".gsearch")) $("#gresults").hidden = true;
  const tile = e.target.closest("[data-role]");
  if (tile) setRole(tile.dataset.role);
  const a = e.target.closest("[data-action]");
  if (a) { if (a.tagName === "A") e.preventDefault(); return onAction(a.dataset.action, a); }
  const node = e.target.closest("[data-node]");
  if (node) { S.graphSel = node.dataset.node; document.querySelectorAll(".graph .node.sel").forEach((n) => n.classList.remove("sel")); node.classList.add("sel"); const d = $("#graph-detail .bd"); if (d) d.innerHTML = graphDetail(S.A); return; }
  const cs = e.target.closest("[data-case]");
  if (cs) { location.hash = `#/app/cases/${cs.dataset.case}`; return; }
  const inv = e.target.closest("[data-inv]");
  if (inv && inv.dataset.inv) { const i = S.A.invoices.find((x) => x.doc_id === inv.dataset.inv); if (i) openDrawer(...invoiceDrawer(i)); return; }
  const ven = e.target.closest("[data-vendor]");
  if (ven) { const v = S.A.vendors.find((x) => x.vendor_id === ven.dataset.vendor); if (v) openDrawer(...vendorDrawer(v)); }
});

async function onAction(act, el) {
  const A = S.A;
  const curCase = () => A.cases.find((c) => c.id === S.arg) || caseList(A)[0];
  switch (act) {
    case "close-drawer": closeDrawer(); break;
    case "runfilter": S.runFilter = el.dataset.f; render(); break;
    case "run-go": closeDrawer(); S.runFilter = el.dataset.f || "all"; if (S.view === "run" && location.hash.startsWith("#/app/run")) render(); else location.hash = "#/app/run"; break;
    case "cases-go": S.caseFilter = el.dataset.f || "open"; S.caseStage = null; location.hash = "#/app/cases"; break;
    case "casefilter": S.caseFilter = el.dataset.f; S.caseStage = null; S.arg = null; history.replaceState(null, "", "#/app/cases"); render(); break;
    case "stage": S.caseStage = S.caseStage === el.dataset.s ? null : el.dataset.s; S.arg = null; history.replaceState(null, "", "#/app/cases"); render(); break;
    case "feed-sup": {
      S.feedSup = el.dataset.v || null;
      document.querySelectorAll(".feedmap .pt").forEach((p) => p.classList.toggle("dim", !!S.feedSup && p.dataset.sup !== S.feedSup));
      document.querySelectorAll('[data-action="feed-sup"]').forEach((b) => { const on = (b.dataset.v || null) === S.feedSup; b.classList.toggle("on", on); b.setAttribute("aria-pressed", on); });
      break;
    }
    case "graph-reset": S.graphSel = null; render(); break;
    case "wi-reset": S.wi = { hold: S.settings.blockAt, review: S.settings.reviewAt }; document.querySelector('[data-wi="hold"]').value = S.wi.hold; document.querySelector('[data-wi="review"]').value = S.wi.review; updateWhatIf(); break;
    case "wi-apply": {
      const { hold, review } = S.wi;
      if (!(await confirmBox(`Hold payments scoring ${hold} or more and review from ${review}? This changes screening for every payment.`, "Apply thresholds"))) break;
      S.settings.blockAt = hold; S.settings.reviewAt = review;
      store.set("settings", Object.fromEntries(Object.entries(S.settings).filter(([kk, v]) => DEFAULTS[kk] !== v)));
      analyzeNow(); render(); renderTopbar(); toast(`Thresholds applied: hold at ${hold}, review at ${review}`);
      break;
    }
    case "approve-run": {
      if (S.role !== "controller") { toast(`Only the Finance Controller can approve the run. Switch user to ${ROLES.controller.name}.`); break; }
      const t = runTotals(A);
      if (t.review.n) { S.runFilter = "review"; render(); toast(`Decide the ${t.review.n} payment${t.review.n > 1 ? "s" : ""} in review first.`); break; }
      if (!(await confirmBox(`Release ${t.release.n} payments (${money(t.release.a)}) and hold ${t.hold.n} (${money(t.hold.a)})?`, "Approve run"))) break;
      S.approved = { at: new Date().toISOString(), by: me().user, release: t.release, hold: t.hold };
      store.set(`approved.${S.id}`, S.approved); S.runFilter = "all"; render();
      const r = $(".banner")?.getBoundingClientRect();
      confetti(r ? r.left + Math.min(r.width / 2, 260) : undefined, r ? r.top + 10 : undefined);
      toast("Payment run approved. The hold list is ready for the bank.");
      break;
    }
    case "unapprove": S.approved = null; store.del(`approved.${S.id}`); render(); toast("Run reopened for changes"); break;
    case "tour-start": closeDrawer(); beginTour(+(el.dataset.step || 0)); break;
    case "sim-clear": S.sim.clear(); document.querySelectorAll("[data-sim]").forEach((b) => { b.checked = false; }); updateSim(); break;
    case "graphscope": S.graphScope = el.dataset.f; S.graphSel = null; render(); break;
    case "rundec": {
      const i = A.invoices.find((x) => x.doc_id === el.dataset.id);
      if (el.dataset.d === TIER_DEC[i.tier]) delete S.runDec[i.doc_id]; else S.runDec[i.doc_id] = el.dataset.d;
      store.set(`run.${S.id}`, S.runDec); render(); break;
    }
    case "run-reset": if (!(await confirmBox("Clear all manual decisions for this payment run?", "Clear overrides"))) break; S.runDec = {}; store.set(`run.${S.id}`, {}); render(); toast("Overrides cleared"); break;
    case "sort": { const s = S.sort[el.dataset.t]; S.sort[el.dataset.t] = { key: el.dataset.k, dir: s.key === el.dataset.k ? -s.dir : el.dataset.k === "vendor" ? 1 : -1 }; render(); break; }
    case "reload": location.reload(); break;
    case "skip": $("#view")?.focus(); break;
    case "decide": {
      const c = curCase(); if (!c) break;
      const d = el.dataset.d;
      if (d === "reset") { delete S.decisions[c.key]; addNote(c, "Reopened", ""); } else { S.decisions[c.key] = d; addNote(c, d === "confirmed" ? "Confirmed fraud" : "Closed as not an issue", ""); }
      store.set(`dec.${S.id}`, S.decisions); analyzeNow();
      const nc = S.A.cases.find((x) => x.key === c.key);
      if (nc) location.hash = `#/app/cases/${nc.id}`;
      render(); renderTopbar();
      toast(d === "reset" ? "Case reopened" : d === "confirmed" ? "Marked as confirmed fraud. Scores updated." : "Closed as not an issue. Scores updated.");
      break;
    }
    case "memo": { const c = curCase(); if (!c) break; el.disabled = true; el.textContent = "Drafting…"; S.memo[c.key] = await memo(c, A, S.llm); S.aiIssue = S.memo[c.key].failed ? { kind: S.memo[c.key].failed, error: S.memo[c.key].error } : null; render(); break; }
    case "own-key":
      if (S.view !== "assistant") { S.ownKeyForm = true; location.hash = "#/app/assistant"; setTimeout(() => $("#ok-key")?.focus(), 60); break; }
      S.ownKeyForm = !S.ownKeyForm; render(); if (S.ownKeyForm) $("#ok-key")?.focus();
      break;
    case "own-key-cancel": S.ownKeyForm = false; render(); break;
    case "use-site-model": S.llm = { ...S.llm, provider: "proxy", model: S.server.model || "" }; saveLLM(S.llm); S.aiIssue = null; S.ownKeyForm = false; render(); toast("The assistant now uses this site's AI"); break;
    case "forget-key": S.llm = { ...S.llm, api_key: "", provider: S.server.configured ? "proxy" : "builtin", model: S.server.configured ? S.server.model || "" : "" }; saveLLM(S.llm); S.ownKeyForm = false; S.aiIssue = null; render(); toast("Your key was removed from this browser"); break;
    case "memo-dl": { const c = curCase(); if (c && S.memo[c.key]) download(`${c.id}-memo.md`, S.memo[c.key].text, "text/markdown"); break; }
    case "memo-copy": { const c = curCase(); if (c && S.memo[c.key]) { await navigator.clipboard?.writeText(S.memo[c.key].text); toast("Copied"); } break; }
    case "goto-email": closeDrawer(); location.hash = `#/app/inbox/${el.dataset.id}`; break;
    case "email": location.hash = `#/app/inbox/${el.dataset.id}`; break;
    case "vendor": { const v = A.vendors.find((x) => x.vendor_id === el.dataset.id); if (v) openDrawer(...vendorDrawer(v)); break; }
    case "ask": ask(el.dataset.q); break;
    case "csv-hold": download(`hold-list-${new Date().toISOString().slice(0, 10)}.csv`, holdListCSV(A, decisionOf), "text/csv"); break;
    case "csv-register": download("risk-register.csv", riskRegisterCSV(A), "text/csv"); break;
    case "pdf": {
      if (!A) break;
      toast("Preparing report…");
      try { const blob = await pdfReport(A, { company: "Reverra Materials Pvt Ltd", decisionOf, value: S.valueCalc || valueCalc(A) }); download(`Reverra-Payment-Assurance-${new Date().toISOString().slice(0, 10)}.pdf`, blob); }
      catch (err) { toast("PDF unavailable; JSON exported instead."); download("payment-assurance.json", findingsJSON(A), "application/json"); }
      break;
    }
    case "restore-default": if (!S.isDefault && !(await confirmBox("Replace the imported data with the default dataset?", "Restore"))) break; await useDefault(); renderTopbar(); toast("Default data restored"); location.hash = "#/app/overview"; break;
    case "clear-data": if (!(await confirmBox("Remove the imported data from this browser? This cannot be undone.", "Remove"))) break; await clearDataset(); Object.assign(S, { data: null, A: null, name: "", id: "", isDefault: false }); render(); toast("Imported data removed"); break;
    case "src-remove": S.pending.splice(+el.dataset.n, 1); render(); break;
    case "analyse-uploads": {
      const data = buildDataset(S.pending);
      if (!data.invoices.length) { toast("An AP invoice extract is required."); break; }
      Object.assign(S, { data, id: datasetId(data), name: `Imported · ${S.pending.length} file${S.pending.length > 1 ? "s" : ""}`, isDefault: false, chat: [], memo: {} });
      await saveDataset({ data, name: S.name, id: S.id, isDefault: false });
      analyzeNow(); S.pending = []; renderTopbar();
      location.hash = "#/app/overview"; toast(`${data.invoices.length} invoices screened`); break;
    }
    case "llm-test": { $("#llm-result").textContent = "Testing…"; const r = await testConnection(S.llm); $("#llm-result").textContent = r.message; $("#llm-result").style.color = r.ok ? "var(--release)" : "var(--hold)"; break; }
    case "settings-reset": S.settings = { ...DEFAULTS }; store.set("settings", {}); analyzeNow(); render(); toast("Defaults restored"); break;
    case "learn-reset": if (!(await confirmBox("Reset learned weights and clear all case decisions?", "Reset"))) break; S.decisions = {}; store.set(`dec.${S.id}`, {}); analyzeNow(); render(); toast("Weights reset"); break;
    case "model-reset": S.model = null; store.del("model"); render(); break;
    default: break;
  }
}

document.addEventListener("change", (e) => {
  const t = e.target;
  if (t.id === "role-select") { setRole(t.value); location.hash = `#/app/${ROLES[t.value].home}`; return; }
  if (t.matches("[data-done]")) {
    if (t.checked) S.done[t.dataset.done] = 1; else delete S.done[t.dataset.done];
    store.set(`done.${S.id}`, S.done); t.closest("li")?.classList.toggle("done", t.checked);
    const boxes = [...document.querySelectorAll(".actions-list input[data-done]")];
    if (t.checked && boxes.length && boxes.every((b) => b.checked)) {
      const c = S.A.cases.find((x) => t.dataset.done.startsWith(`${x.key}|`)), r = t.getBoundingClientRect();
      confetti(r.left + 8, r.top); toast(`All next steps complete${c ? ` for ${c.id}` : ""}`);
    }
    return;
  }
  if (t.matches("[data-sim]")) { if (t.checked) S.sim.add(t.dataset.sim); else S.sim.delete(t.dataset.sim); updateSim(); return; }
  if (t.id === "file") { addFiles(t.files); return; }
  if (t.matches("[data-src]")) { remap(S.pending[+t.dataset.src], t.value); render(); return; }
  if (t.matches("[data-map]")) { const s = S.pending[+t.dataset.map]; if (t.value) s.mapping[t.dataset.field] = t.value; else delete s.mapping[t.dataset.field]; return; }
  if (t.matches("[data-setting]")) {
    const k = t.dataset.setting; S.settings[k] = k === "mlEnabled" ? t.value === "true" : Number(t.value);
    store.set("settings", Object.fromEntries(Object.entries(S.settings).filter(([kk, v]) => DEFAULTS[kk] !== v)));
    analyzeNow(); render(); toast("Thresholds applied"); return;
  }
  if (t.matches('[data-action-change="currency"]')) { setCurrency(t.value); store.set("currency", t.value); render(); return; }
  if (t.id === "ok-provider") { const d = OWN_KEY[t.value]; $("#ok-model").value = d.model; const a = $("#ok-link"); a.href = d.keyUrl; a.textContent = `Get a ${d.name} key`; return; }
  if (t.matches("[data-llm]")) {
    S.llm[t.dataset.llm] = t.value.trim();
    if (t.dataset.llm === "provider") {
      // each provider starts from its own default model
      S.llm.model = t.value === "proxy" ? S.server.model || "" : OWN_KEY[t.value]?.model || (t.value === "ollama" ? S.llm.model : "");
      S.aiIssue = null;
    }
    saveLLM(S.llm); if (t.dataset.llm === "provider") render(); return;
  }
  if (t.matches("[data-model]")) { S.model = { ...(S.model || {}), [t.dataset.model]: Number(t.value) }; store.set("model", S.model); render(); }
});
document.addEventListener("input", (e) => {
  if (e.target.id === "gsearch") { searchSel = 0; renderSearch(); return; }
  if (e.target.matches("[data-wi]")) {
    const k = e.target.dataset.wi, v = Number(e.target.value);
    S.wi[k] = v;
    if (k === "hold" && S.wi.review >= v) { S.wi.review = Math.max(1, v - 1); $('[data-wi="review"]').value = S.wi.review; }
    if (k === "review" && S.wi.hold <= v) { S.wi.hold = Math.min(100, v + 1); $('[data-wi="hold"]').value = S.wi.hold; }
    updateWhatIf(); return;
  }
  if (e.target.matches("[data-wi-model]")) {
    const k = e.target.dataset.wiModel, v = Number(e.target.value), cfg = WI_MODEL.find((x) => x[0] === k);
    S.model = { ...(S.model || {}), [k]: v }; store.set("model", S.model);
    const num = $(`[data-model="${k}"]`); if (num) num.value = v;
    $(`#wv-${k}`).textContent = cfg[5](v);
    const vc = valueCalc(S.A); S.valueCalc = vc; $("#biz .bd").innerHTML = bizBody(vc);
    return;
  }
  if (e.target.matches('[data-input="vq"]')) { S.vq = e.target.value; const pos = e.target.selectionStart; render(); const el = $('[data-input="vq"]'); el.focus(); el.setSelectionRange(pos, pos); }
});
document.addEventListener("submit", (e) => {
  if (e.target.matches('[data-form="ask"]')) { e.preventDefault(); const q = $("#q").value; $("#q").value = ""; ask(q); }
  if (e.target.matches('[data-form="own-key"]')) { e.preventDefault(); saveOwnKey(); }
  if (e.target.matches('[data-form="note"]')) {
    e.preventDefault();
    const txt = $("#note").value.trim(); if (!txt) return;
    const c = S.A.cases.find((x) => x.id === S.arg) || S.A.cases.filter((x) => !isClosed(x))[0];
    if (c) { addNote(c, "Note", txt); render(); renderTopbar(); }
  }
});
document.addEventListener("keydown", (e) => {
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") { e.preventDefault(); $("#gsearch").focus(); $("#gsearch").select(); return; }
  if (e.target.id === "gsearch") {
    if (e.key === "ArrowDown") { e.preventDefault(); searchSel = Math.min(searchSel + 1, searchList.length - 1); renderSearch(); }
    else if (e.key === "ArrowUp") { e.preventDefault(); searchSel = Math.max(searchSel - 1, 0); renderSearch(); }
    else if (e.key === "Enter") { e.preventDefault(); openResult(searchSel); }
    else if (e.key === "Escape") { $("#gresults").hidden = true; e.target.blur(); }
    return;
  }
  if (e.key === "Escape") closeDrawer();
  if ((e.key === "Enter" || e.key === " ") && e.target.matches?.(".graph .node, svg [role='button']")) { e.preventDefault(); e.target.dispatchEvent(new MouseEvent("click", { bubbles: true })); }
});
document.addEventListener("dragover", (e) => { const d = e.target.closest?.("#drop"); if (d) { e.preventDefault(); d.classList.add("over"); } });
document.addEventListener("dragleave", (e) => { e.target.closest?.("#drop")?.classList.remove("over"); });
document.addEventListener("drop", (e) => { const d = e.target.closest?.("#drop"); if (d) { e.preventDefault(); d.classList.remove("over"); addFiles(e.dataTransfer.files); } });

async function addFiles(files) {
  for (const f of files) { try { S.pending.push(...(await readFile(f))); } catch (err) { toast(`${f.name}: ${err.message}`); } }
  render();
}
async function checkProxy() {
  const s = await proxyStatus();
  const el = $("#proxy-status");
  if (el) el.textContent = s.configured ? `Connected (${s.model})` : "Not configured on this deployment";
}

window.addEventListener("hashchange", route);
initTips();
initGraphInteraction();
// use this deployment's model unless the user has chosen a provider in Data & settings
proxyStatus().then((s) => {
  S.server = s;
  if (!s.configured || localStorage.getItem("haltpay.llm")) { if (S.view === "assistant" && location.hash.startsWith("#/app")) render(); return; }
  S.llm = { ...S.llm, provider: "proxy", model: s.model || "" };
  if (S.view === "assistant" && location.hash.startsWith("#/app")) render();
});
route();
