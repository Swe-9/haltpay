// Shared helpers: parsing, normalisation, string similarity, Indian tax-ID checks, formatting.
// Pure functions only (no DOM), so the engine runs both in the browser and in Node tests.

// ---------------------------------------------------------------------------------------------
// Seeded random numbers (reproducible models and test data)
// ---------------------------------------------------------------------------------------------
export function rng(seed = 42) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function hashString(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return (h >>> 0).toString(36);
}

// ---------------------------------------------------------------------------------------------
// CSV
// ---------------------------------------------------------------------------------------------
export function parseCSV(text) {
  text = String(text || "").replace(/^\uFEFF/, "");
  const first = text.split(/\r?\n/, 1)[0] || "";
  const delim = [",", ";", "\t", "|"].map((d) => [d, first.split(d).length]).sort((a, b) => b[1] - a[1])[0][0];
  const rows = [];
  let row = [], field = "", q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"') { if (text[i + 1] === '"') { field += '"'; i++; } else q = false; }
      else field += c;
    } else if (c === '"') q = true;
    else if (c === delim) { row.push(field); field = ""; }
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      row.push(field); field = "";
      if (row.some((v) => v !== "")) rows.push(row);
      row = [];
    } else field += c;
  }
  row.push(field);
  if (row.some((v) => v !== "")) rows.push(row);
  if (!rows.length) return { headers: [], rows: [] };
  const headers = rows[0].map((h) => h.trim());
  return { headers, rows: rows.slice(1).map((r) => Object.fromEntries(headers.map((h, i) => [h, (r[i] ?? "").trim()]))) };
}

export function toCSV(rows, headers) {
  headers = headers || Object.keys(rows[0] || {});
  const esc = (v) => {
    v = v === null || v === undefined ? "" : String(v);
    return /[",\n\r]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v;
  };
  return [headers.join(","), ...rows.map((r) => headers.map((h) => esc(r[h])).join(","))].join("\n") + "\n";
}

// ---------------------------------------------------------------------------------------------
// Numbers and dates
// ---------------------------------------------------------------------------------------------
export function parseNumber(v) {
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  let s = String(v ?? "").trim();
  if (!s) return null;
  const neg = /^\(.*\)$/.test(s) || /^-/.test(s) || /\bCR\b/i.test(s);
  s = s.replace(/[^0-9.]/g, "");
  if (!s) return null;
  const n = Number(s);
  return Number.isFinite(n) ? (neg ? -n : n) : null;
}

const MONTHS = { jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5, jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11 };

// Returns a UTC Date (wall-clock time stored as UTC) or null. Accepts ISO, DD-MM-YYYY, DD/MM/YYYY,
// DD-Mon-YYYY, Excel serial numbers and optional HH:MM[:SS].
export function parseDate(v) {
  if (v instanceof Date) return Number.isNaN(+v) ? null : v;
  if (typeof v === "number" && v > 20000 && v < 80000) return new Date(Math.round((v - 25569) * 86400000));
  const s = String(v ?? "").trim();
  if (!s) return null;
  let m, y, mo, d;
  const t = s.match(/(\d{1,2}):(\d{2})(?::(\d{2}))?\s*(am|pm)?/i);
  let hh = t ? Number(t[1]) : 0;
  const mi = t ? Number(t[2]) : 0;
  if (t && t[4]) { if (/pm/i.test(t[4]) && hh < 12) hh += 12; if (/am/i.test(t[4]) && hh === 12) hh = 0; }
  if ((m = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/))) { y = +m[1]; mo = +m[2] - 1; d = +m[3]; }
  else if ((m = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})/))) { d = +m[1]; mo = +m[2] - 1; y = +m[3]; if (mo > 11 && d <= 12) [d, mo] = [mo + 1, d - 1]; }
  else if ((m = s.match(/^(\d{1,2})[-\s/]([A-Za-z]{3})[A-Za-z]*[-\s/,]+(\d{2,4})/))) { d = +m[1]; mo = MONTHS[m[2].toLowerCase()]; y = +m[3]; }
  else if ((m = s.match(/^([A-Za-z]{3})[A-Za-z]*\s+(\d{1,2}),?\s+(\d{4})/))) { mo = MONTHS[m[1].toLowerCase()]; d = +m[2]; y = +m[3]; }
  else return null;
  if (y < 100) y += 2000;
  if (mo === undefined || mo < 0 || mo > 11 || d < 1 || d > 31) return null;
  return new Date(Date.UTC(y, mo, d, hh, mi));
}

export const DAY = 86400000;
export const isoDate = (d) => (d ? d.toISOString().slice(0, 10) : "");
export const isoDateTime = (d) => (d ? d.toISOString().slice(0, 16).replace("T", " ") : "");
export const daysBetween = (a, b) => (a && b ? (b - a) / DAY : null);
const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
export function fmtDate(d) {
  if (!d || Number.isNaN(+d)) return "—";
  return `${String(d.getUTCDate()).padStart(2, "0")} ${MON[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
}
export function fmtDateTime(d) {
  if (!d) return "—";
  return `${fmtDate(d)} ${d.toISOString().slice(11, 16)}`;
}

// ---------------------------------------------------------------------------------------------
// Money formatting (Indian lakh/crore for ₹, international otherwise)
// ---------------------------------------------------------------------------------------------
let CURRENCY = "₹";
export const setCurrency = (c) => { CURRENCY = c || "₹"; };
export const currency = () => CURRENCY;

export function money(n, { compact = false, decimals } = {}) {
  if (n === null || n === undefined || Number.isNaN(n)) return "—";
  const neg = n < 0; n = Math.abs(n);
  let out;
  if (CURRENCY === "₹") {
    if (compact && n >= 1e7) out = `${(n / 1e7).toFixed(decimals ?? 2)} Cr`;
    else if (compact && n >= 1e5) out = `${(n / 1e5).toFixed(decimals ?? 2)} L`;
    else out = Math.round(n).toLocaleString("en-IN");
  } else if (compact && n >= 1e6) out = `${(n / 1e6).toFixed(decimals ?? 2)}M`;
  else if (compact && n >= 1e4) out = `${(n / 1e3).toFixed(decimals ?? 1)}K`;
  else out = Math.round(n).toLocaleString("en-US");
  return `${neg ? "−" : ""}${CURRENCY}${out}`;
}
export const pct = (x, d = 0) => (x === null || x === undefined || Number.isNaN(x) ? "—" : `${(x * 100).toFixed(d)}%`);

// ---------------------------------------------------------------------------------------------
// Text normalisation
// ---------------------------------------------------------------------------------------------
export const clean = (s) => String(s ?? "").replace(/\s+/g, " ").trim();
export const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

const LEGAL = /\b(private|pvt|limited|ltd|llp|inc|incorporated|corp|corporation|co|company|plc|gmbh|the|m\/s|ms|and|&)\b/g;
export function normName(s) {
  return clean(String(s ?? "").toLowerCase().replace(/[.,()'"\-/]/g, " ").replace(LEGAL, " ").replace(/[^a-z0-9 ]/g, " "));
}

const ADDR_ABBR = [[/\bapartments?\b|\bapts?\b/g, "apt"], [/\broad\b|\brd\b/g, "rd"], [/\bstreet\b|\bst\b/g, "st"], [/\bflat\b|\bfl\b/g, ""],
  [/\bno\b|\bnumber\b/g, ""], [/\bsociety\b|\bsoc\b/g, "soc"], [/\bnagar\b/g, "ngr"], [/\bopposite\b|\bopp\b/g, "opp"], [/\bnear\b|\bnr\b/g, "nr"],
  [/\bbuilding\b|\bbldg\b/g, "bldg"], [/\bindustrial\b|\bind\b/g, "ind"], [/\bestate\b|\best\b/g, "est"]];
export function normAddress(s) {
  let a = String(s ?? "").toLowerCase().replace(/[.,#()'"\-/:]/g, " ");
  for (const [re, rep] of ADDR_ABBR) a = a.replace(re, rep);
  a = a.replace(/(\d+)\s*([a-z])\b/g, "$1$2");
  // join split words commonly written both ways ("sai krupa" vs "saikrupa")
  return clean(a.replace(/[^a-z0-9 ]/g, " "));
}
export const addressKey = (s) => normAddress(s).replace(/\s+/g, "");

export function normPhone(s) {
  const d = String(s ?? "").replace(/\D/g, "");
  return d.length >= 10 ? d.slice(-10) : d.length >= 6 ? d : "";
}
export const normAccount = (s) => String(s ?? "").replace(/[^0-9A-Za-z]/g, "").toUpperCase().replace(/^0+/, "");
export const normEmail = (s) => { const m = String(s ?? "").toLowerCase().match(/[a-z0-9._%+\-]+@[a-z0-9.\-]+\.[a-z]{2,}/); return m ? m[0] : ""; };
export const emailDomain = (s) => (normEmail(s).split("@")[1] || "");

// Invoice number canonical form: strip separators, common prefixes and leading zeros; fold look-alike characters.
export function normInvoiceNo(s) {
  let x = String(s ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "");
  x = x.replace(/^(INVOICE|INV|BILL|TAXINV|TI|NO)+/, "");
  // strip leading zeros inside every numeric run ("0457" == "457"), then fold look-alike letters
  x = (x.match(/[A-Z]+|\d+/g) || []).map((r) => (/^\d/.test(r) ? r.replace(/^0+(?=\d)/, "") : r)).join("");
  return x.replace(/O/g, "0").replace(/[IL]/g, "1").replace(/S/g, "5").replace(/B/g, "8");
}
export const digitsOf = (s) => String(s ?? "").replace(/\D/g, "");

// ---------------------------------------------------------------------------------------------
// String similarity
// ---------------------------------------------------------------------------------------------
export function levenshtein(a, b, max = 99) {
  a = String(a); b = String(b);
  if (a === b) return 0;
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    let best = i;
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (cur[j] < best) best = cur[j];
    }
    if (best > max) return max + 1;
    prev = cur;
  }
  return prev[b.length];
}

export function jaroWinkler(a, b) {
  a = String(a); b = String(b);
  if (!a.length || !b.length) return 0;
  if (a === b) return 1;
  const range = Math.max(0, Math.floor(Math.max(a.length, b.length) / 2) - 1);
  const am = new Array(a.length).fill(false), bm = new Array(b.length).fill(false);
  let m = 0;
  for (let i = 0; i < a.length; i++) {
    for (let j = Math.max(0, i - range); j < Math.min(b.length, i + range + 1); j++) {
      if (!bm[j] && a[i] === b[j]) { am[i] = bm[j] = true; m++; break; }
    }
  }
  if (!m) return 0;
  let t = 0, k = 0;
  for (let i = 0; i < a.length; i++) if (am[i]) { while (!bm[k]) k++; if (a[i] !== b[k]) t++; k++; }
  const jaro = (m / a.length + m / b.length + (m - t / 2) / m) / 3;
  let p = 0;
  while (p < 4 && a[p] === b[p]) p++;
  return jaro + p * 0.1 * (1 - jaro);
}

export function tokenSetSim(a, b) {
  const A = new Set(String(a).split(" ").filter(Boolean)), B = new Set(String(b).split(" ").filter(Boolean));
  if (!A.size || !B.size) return 0;
  let inter = 0;
  for (const x of A) if (B.has(x)) inter++;
  return inter / Math.min(A.size, B.size) * 0.5 + inter / new Set([...A, ...B]).size * 0.5;
}

export function nameSimilarity(a, b) {
  const x = normName(a), y = normName(b);
  if (!x || !y) return 0;
  if (x === y) return 1;
  const compactA = x.replace(/ /g, ""), compactB = y.replace(/ /g, "");
  // stem trailing s ("logistic" vs "logistics")
  const stem = (s) => s.split(" ").map((w) => w.replace(/s$/, "")).join(" ");
  return Math.max(jaroWinkler(compactA, compactB) * 0.95, tokenSetSim(stem(x), stem(y)));
}

export function addressSimilarity(a, b) {
  const x = normAddress(a), y = normAddress(b);
  if (!x || !y) return 0;
  const pinA = (x.match(/\b\d{6}\b/) || [])[0], pinB = (y.match(/\b\d{6}\b/) || [])[0];
  if (pinA && pinB && pinA !== pinB) return 0;
  const ka = x.replace(/\s+/g, ""), kb = y.replace(/\s+/g, "");
  const numsA = (x.match(/\d+/g) || []).filter((n) => n.length < 6).join(","), numsB = (y.match(/\d+/g) || []).filter((n) => n.length < 6).join(",");
  const numPenalty = numsA && numsB && numsA !== numsB ? 0.25 : 0;
  return Math.max(0, Math.max(jaroWinkler(ka, kb), tokenSetSim(x, y)) - numPenalty);
}

// Look-alike domain detection: digit/letter swaps, extra hyphens, TLD swaps.
const HOMO = [[/0/g, "o"], [/1/g, "l"], [/rn/g, "m"], [/vv/g, "w"], [/5/g, "s"], [/i/g, "l"]];
export function skeleton(domain) {
  let d = String(domain || "").toLowerCase().replace(/-/g, "");
  for (const [re, rep] of HOMO) d = d.replace(re, rep);
  return d.replace(/\.(co\.in|in|com|net|org|co|biz|info)$/, "");
}
export function lookalike(domain, known) {
  if (!domain || !known || domain === known) return 0;
  const a = skeleton(domain), b = skeleton(known);
  if (a === b) return 1;
  const base = (d) => d.toLowerCase().replace(/\.(co\.in|in|com|net|org|co|biz|info)$/, "");
  const dist = levenshtein(base(domain), base(known), 3);
  const len = Math.max(base(known).length, 1);
  if (dist <= 2 && len >= 6) return dist === 1 ? 0.9 : 0.75;
  return 0;
}

// ---------------------------------------------------------------------------------------------
// Indian tax identifiers
// ---------------------------------------------------------------------------------------------
const GST_CHARS = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ";
export function gstinChecksum(first14) {
  let sum = 0;
  for (let i = 0; i < 14; i++) {
    const v = GST_CHARS.indexOf(first14[i]);
    if (v < 0) return null;
    const p = v * (i % 2 === 0 ? 1 : 2);
    sum += Math.floor(p / 36) + (p % 36);
  }
  return GST_CHARS[(36 - (sum % 36)) % 36];
}
export function parseGSTIN(g) {
  const s = String(g ?? "").toUpperCase().replace(/\s/g, "");
  if (!s) return null;
  const ok = /^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/.test(s);
  return { gstin: s, valid: ok && gstinChecksum(s.slice(0, 14)) === s[14], format: ok, state: s.slice(0, 2), pan: ok ? s.slice(2, 12) : "" };
}
export const PAN_TYPES = { P: "individual", C: "company", F: "firm/LLP", H: "HUF", A: "association", T: "trust", B: "body of individuals", L: "local authority", J: "artificial juridical person", G: "government" };
export function parsePAN(p) {
  const s = String(p ?? "").toUpperCase().replace(/\s/g, "");
  if (!/^[A-Z]{5}\d{4}[A-Z]$/.test(s)) return null;
  return { pan: s, type: PAN_TYPES[s[3]] || "unknown", typeCode: s[3] };
}

// ---------------------------------------------------------------------------------------------
// Statistics
// ---------------------------------------------------------------------------------------------
export function median(xs) {
  const a = xs.filter((x) => Number.isFinite(x)).sort((p, q) => p - q);
  if (!a.length) return null;
  const m = a.length >> 1;
  return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2;
}
export function mad(xs) {
  const m = median(xs);
  return m === null ? null : median(xs.map((x) => Math.abs(x - m)));
}
export const sum = (xs) => xs.reduce((s, x) => s + (Number(x) || 0), 0);
export const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
export const groupBy = (xs, f) => xs.reduce((m, x) => { const k = f(x); (m.get(k) || m.set(k, []).get(k)).push(x); return m; }, new Map());
export const uniq = (xs) => [...new Set(xs)];
