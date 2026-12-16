// Engine tests against tests/expected-findings.json (not deployed). Run: node --test tests/engine.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseCSV } from "../assets/js/util.js";
import { autoMap, detectTable, normalizeRows, TABLES } from "../assets/js/schema.js";
import { analyze, learnWeights, SIGNALS } from "../assets/js/engine.js";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const FILES = ["invoices.csv", "vendors.csv", "purchase_orders.csv", "goods_receipts.csv", "employees.csv", "vendor_changes.csv", "emails.csv"];
const key = JSON.parse(readFileSync(join(ROOT, "tests/expected-findings.json"), "utf8"));

function load() {
  const data = {};
  for (const f of FILES) {
    const { headers, rows } = parseCSV(readFileSync(join(ROOT, "data", f), "utf8"));
    const table = detectTable(headers, f);
    const mapping = autoMap(table, headers);
    data[table] = normalizeRows(table, rows, mapping);
  }
  return data;
}
const data = load();
const A = analyze(data);
const inv = new Map(A.invoices.map((i) => [i.doc_id, i]));

test("every sample file is recognised and fully mapped", () => {
  for (const f of FILES) {
    const { headers } = parseCSV(readFileSync(join(ROOT, "data", f), "utf8"));
    const t = detectTable(headers, f);
    assert.ok(t, `table for ${f}`);
    const m = autoMap(t, headers);
    assert.equal(Object.keys(m).length, Object.keys(TABLES[t].fields).length, `${f}: mapped ${Object.keys(m).join(",")}`);
  }
});

test("seeded fraud in the payment run is held (block)", () => {
  for (const id of key.scheduledBlock) {
    const i = inv.get(id);
    assert.equal(i.status, "Scheduled", id);
    assert.equal(i.tier, "block", `${id} ${i.vendor_name} risk ${i.risk}: ${i.signals.map((s) => s.code).join(",")}`);
  }
});

test("seeded control breach goes to review or block", () => {
  for (const id of key.scheduledReview) assert.notEqual(inv.get(id).tier, "clear", id);
});

test("clean invoices in the payment run are not held", () => {
  const seeded = new Set([...key.scheduledBlock, ...key.scheduledReview]);
  const clean = A.invoices.filter((i) => i.status === "Scheduled" && !seeded.has(i.doc_id));
  const blocked = clean.filter((i) => i.tier === "block");
  const review = clean.filter((i) => i.tier === "review");
  assert.equal(blocked.length, 0, blocked.map((i) => `${i.doc_id} ${i.vendor_name} ${i.risk} ${i.signals.map((s) => s.code)}`).join("\n"));
  assert.ok(review.length / clean.length <= 0.1, `review rate ${review.length}/${clean.length}: ${review.map((i) => `${i.doc_id} ${i.signals.map((s) => s.code)}`).join(" | ")}`);
});

test("paid duplicates and over-billed feedstock are reported as recoverable", () => {
  for (const id of key.recoverable) {
    const c = A.cases.find((x) => x.invoiceIds.includes(id));
    const i = inv.get(id);
    const expected = c?.type === "feedstock_overbilling" ? i.overbill : i.amount;
    assert.ok(c && expected > 0 && c.recoverable >= expected - 1, `${id} in case ${c?.id} (${c?.type}) recoverable ${c?.recoverable}`);
  }
});

test("each seeded scheme becomes its own case", () => {
  const TYPE = { po_after_invoice: "control_breach" };
  for (const k of key.cases) {
    const type = TYPE[k.type] || k.type;
    assert.ok(A.cases.some((c) => c.type === type && k.vendor_ids.every((v) => c.vendorIds.includes(v))), `${type} for ${k.vendor_ids}; got ${A.cases.map((c) => `${c.type}:${c.vendorIds}`).join(" ")}`);
  }
  const dups = A.cases.filter((c) => c.type === "duplicate_invoice").flatMap((c) => c.vendorIds);
  const seededDups = key.cases.filter((k) => k.type === "duplicate_invoice").flatMap((k) => k.vendor_ids);
  assert.deepEqual([...new Set(dups)].sort(), seededDups.sort(), "no false duplicate cases (e.g. fixed monthly rent)");
  const seededFeed = key.cases.filter((k) => k.type === "feedstock_overbilling").flatMap((k) => k.vendor_ids).sort();
  assert.deepEqual(A.cases.filter((c) => c.type === "feedstock_overbilling").flatMap((c) => c.vendorIds).sort(), seededFeed, "only the seeded feedstock suppliers");
  const pump = A.cases.find((c) => c.type === "amount_error" && c.recoverable > 0);
  assert.ok(pump && pump.recoverable > 1600000, `paid over-billing is recoverable as the excess over the PO (${pump?.recoverable})`);
  assert.equal(A.cases.filter((c) => c.type === "split_invoice").length, 1, "only the seeded split purchase");
  assert.equal(A.cases.filter((c) => c.severity === "critical").every((c) => c.recoverable + c.exposure + c.attempted > 0), true);
  const shell = A.cases.find((c) => c.type === "shell_vendor");
  assert.deepEqual(shell.employeeIds, ["E1003"]);
});

test("malicious emails are caught, legitimate ones are not", () => {
  for (const m of A.emails) {
    if (key.emailsMalicious.includes(m.email_id)) assert.equal(m.tier, "block", `${m.email_id} score ${m.score.toFixed(2)}`);
    else assert.notEqual(m.tier, "block", `${m.email_id} ${m.subject} score ${m.score.toFixed(2)}`);
  }
  const bec = A.cases.find((c) => c.type === "bank_change_fraud");
  assert.ok(bec.emailIds.includes("E-014"), "BEC email linked to the bank change");
  assert.ok(A.cases.some((c) => c.type === "impersonation_email" && c.emailIds.includes("E-015")), "CEO fraud email case");
  assert.ok(A.cases.some((c) => c.type === "impersonation_email" && c.emailIds.includes("E-016")), "vendor look-alike email case");
});

test("feedback learning lowers weights of dismissed signals", () => {
  const c = A.cases.find((x) => x.type === "control_breach");
  const { weights } = learnWeights(A.cases, { [c.key]: "dismissed" });
  for (const code of new Set(c.signals.map((s) => s.code))) assert.ok(weights[code] < SIGNALS[code].w, `${code} ${weights[code]}`);
  const again = analyze(data, { weights });
  const before = A.invoices.find((i) => i.doc_id === c.invoiceIds[0]).risk, after = again.invoices.find((i) => i.doc_id === c.invoiceIds[0]).risk;
  assert.ok(after < before, `re-scored risk drops after dismissal (${before} → ${after})`);
});

test("summary", () => {
  const k = A.kpis;
  console.log(`analysed ${k.invoices} invoices in ${k.ms} ms; run ${k.run.count} / ${k.run.total.toFixed(0)}; block ${k.run.block.count} ${k.run.block.amount.toFixed(0)}; review ${k.run.review.count} ${k.run.review.amount.toFixed(0)}; recoverable ${k.recoverable.toFixed(0)}; cases ${k.cases.total}`);
  for (const c of A.cases) console.log(`${c.id} ${c.severity.padEnd(8)} ${String(c.score).padStart(3)} ${c.type.padEnd(20)} exp ${c.exposure.toFixed(0).padStart(8)} rec ${c.recoverable.toFixed(0).padStart(8)} att ${c.attempted} | ${c.title}`);
  for (const m of A.emails) console.log(`${m.email_id} ${m.tier.padEnd(6)} ${m.score.toFixed(2)} nb ${m.nb.p.toFixed(2)} ${m.subject}`);
});
