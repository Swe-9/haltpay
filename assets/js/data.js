// Data loading: bundled dataset, user imports (CSV / Excel / .eml / .txt) and browser persistence.
// Files are parsed in the browser and kept in IndexedDB on the device; nothing is sent to a server.
import { hashString, parseCSV } from "./util.js";
import { autoMap, detectTable, normalizeRows, parseEml, TABLES } from "./schema.js";

export const DATA_FILES = ["invoices.csv", "vendors.csv", "purchase_orders.csv", "goods_receipts.csv", "employees.csv", "vendor_changes.csv", "emails.csv"];
export const DEFAULT_DATASET = "Reverra Materials Pvt Ltd · Chakan";
const XLSX_URL = "https://cdn.sheetjs.com/xlsx-0.20.3/package/xlsx.mjs";
let XLSX = null;

// A "source" is one parsed sheet: { name, table, headers, rows, mapping }
export async function readFile(file) {
  const name = file.name;
  if (/\.(xlsx|xlsm|xls)$/i.test(name)) {
    if (!XLSX) XLSX = await import(XLSX_URL);
    const wb = XLSX.read(await file.arrayBuffer(), { cellDates: false });
    return wb.SheetNames.map((sheet) => {
      const rows = XLSX.utils.sheet_to_json(wb.Sheets[sheet], { defval: "", raw: false });
      const headers = rows.length ? Object.keys(rows[0]) : [];
      return source(`${name} › ${sheet}`, headers, rows);
    }).filter((s) => s.rows.length);
  }
  const text = await file.text();
  if (/\.eml$/i.test(name) || (/\.txt$/i.test(name) && /^(from|subject|date):/im.test(text.slice(0, 2000)))) {
    const rec = parseEml(text, name);
    return [{ name, table: "emails", headers: [], rows: [], mapping: {}, records: [rec] }];
  }
  const { headers, rows } = parseCSV(text);
  return [source(name, headers, rows)];
}

function source(name, headers, rows) {
  const table = detectTable(headers, name);
  return { name, table, headers, rows, mapping: table ? autoMap(table, headers) : {} };
}

export function remap(src, table) {
  src.table = table;
  src.mapping = table ? autoMap(table, src.headers) : {};
  return src;
}

// Combine sources into the canonical dataset (several files may feed the same table)
export function buildDataset(sources) {
  const data = Object.fromEntries(Object.keys(TABLES).map((t) => [t, []]));
  for (const s of sources) {
    if (!s.table) continue;
    if (s.records) data[s.table].push(...s.records);
    else data[s.table].push(...normalizeRows(s.table, s.rows, s.mapping));
  }
  return data;
}

export async function loadDefaultData(base = "data/") {
  const sources = [];
  await Promise.all(DATA_FILES.map(async (f) => {
    const r = await fetch(base + f);
    if (!r.ok) throw new Error(`Could not load ${f} (HTTP ${r.status})`);
    const { headers, rows } = parseCSV(await r.text());
    sources.push(source(f, headers, rows));
  }));
  sources.sort((a, b) => DATA_FILES.indexOf(a.name) - DATA_FILES.indexOf(b.name));
  return sources;
}

// Case-management log (status, owners, actions) shipped with the default dataset
export async function loadActivity(base = "data/") {
  try {
    const r = await fetch(`${base}case_activity.csv`);
    return r.ok ? parseCSV(await r.text()).rows : [];
  } catch (_) { return []; }
}

export const datasetId = (data) => hashString(Object.entries(data).map(([t, rows]) => `${t}:${rows.length}:${rows.slice(0, 3).map((r) => Object.values(r).join("|")).join("~")}`).join("#"));

// ---------------------------------------------------------------------------------------------
// IndexedDB persistence (dates revived on load)
// ---------------------------------------------------------------------------------------------
const DATE_FIELDS = new Set(["invoice_date", "posting_date", "approved_at", "due_date", "payment_date", "created_on", "po_date", "joined_on", "changed_at", "received_at", "received_on"]);
const DB = "haltpay", STORE = "kv";
function db() {
  return new Promise((res, rej) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(STORE);
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
}
export async function saveDataset(payload) {
  try {
    const d = await db();
    await new Promise((res, rej) => { const tx = d.transaction(STORE, "readwrite"); tx.objectStore(STORE).put(JSON.stringify(payload), "dataset"); tx.oncomplete = res; tx.onerror = () => rej(tx.error); });
  } catch (_) { /* private mode: keep in memory only */ }
}
export async function loadDataset() {
  try {
    const d = await db();
    const raw = await new Promise((res, rej) => { const r = d.transaction(STORE).objectStore(STORE).get("dataset"); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
    if (!raw) return null;
    return JSON.parse(raw, (k, v) => (DATE_FIELDS.has(k) && typeof v === "string" && v ? new Date(v) : v));
  } catch (_) { return null; }
}
export async function clearDataset() {
  try { const d = await db(); d.transaction(STORE, "readwrite").objectStore(STORE).delete("dataset"); } catch (_) { /* ignore */ }
}

// small localStorage helpers for decisions, settings and learned weights
export const store = {
  get(k, fallback) { try { const v = localStorage.getItem(`haltpay.${k}`); return v ? JSON.parse(v) : fallback; } catch (_) { return fallback; } },
  set(k, v) { try { localStorage.setItem(`haltpay.${k}`, JSON.stringify(v)); } catch (_) { /* ignore */ } },
  del(k) { try { localStorage.removeItem(`haltpay.${k}`); } catch (_) { /* ignore */ } },
};
