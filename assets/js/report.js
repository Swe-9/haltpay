// Exports: PDF audit report (jsPDF, loaded on demand), CSV hold list / risk register, JSON findings.
import { fmtDate, isoDate, money, toCSV } from "./util.js";
import { SIGNALS } from "./engine.js";

const JSPDF = "https://cdn.jsdelivr.net/npm/jspdf@2.5.2/dist/jspdf.umd.min.js";
const AUTOTABLE = "https://cdn.jsdelivr.net/npm/jspdf-autotable@3.8.4/dist/jspdf.plugin.autotable.min.js";

function loadScript(src) {
  return new Promise((res, rej) => {
    if (document.querySelector(`script[src="${src}"]`)) return res();
    const s = document.createElement("script");
    s.src = src; s.onload = res; s.onerror = () => rej(new Error(`Could not load ${src}`));
    document.head.appendChild(s);
  });
}

export function download(name, content, type = "text/plain") {
  const blob = content instanceof Blob ? content : new Blob([content], { type });
  const a = Object.assign(document.createElement("a"), { href: URL.createObjectURL(blob), download: name });
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

const byWeight = (a, b) => (b.w ?? SIGNALS[b.code]?.w ?? 0) - (a.w ?? SIGNALS[a.code]?.w ?? 0);
const topReason = (i) => { const s = [...i.signals].sort(byWeight)[0]; return s ? `${SIGNALS[s.code].label}: ${s.detail}` : ""; };
const cut = (s, n) => (s.length > n ? `${s.slice(0, Math.max(s.lastIndexOf(" ", n), n - 20))}...` : s);

export function holdListCSV(A, decisionOf) {
  const rows = A.invoices.filter((i) => i.status === "Scheduled").sort((a, b) => b.risk - a.risk).map((i) => ({
    decision: decisionOf(i), risk: i.risk, tier: i.tier, doc_id: i.doc_id, vendor_id: i.vendor_id, vendor_name: i.vendor_name, invoice_no: i.invoice_no,
    invoice_date: isoDate(i.invoice_date), amount: i.amount.toFixed(2), payment_date: isoDate(i.payment_date), payment_account: i.payment_account, case_id: i.caseId || "", top_reason: topReason(i),
    all_signals: i.signals.map((s) => s.code).join(" "),
  }));
  return toCSV(rows);
}

export function riskRegisterCSV(A) {
  return toCSV(A.invoices.filter((i) => i.signals.length).sort((a, b) => b.risk - a.risk).map((i) => ({
    doc_id: i.doc_id, vendor_name: i.vendor_name, invoice_no: i.invoice_no, amount: i.amount.toFixed(2), status: i.status, risk: i.risk, tier: i.tier, case_id: i.caseId || "",
    signals: i.signals.map((s) => `${s.code}: ${s.detail}`).join(" | "),
  })));
}

export function findingsJSON(A, extra = {}) {
  const strip = (o) => JSON.parse(JSON.stringify(o, (k, v) => (k === "changeGroups" || k === "vendor" || k === "impersonates" || k === "impersonatesEmployee" ? undefined : v)));
  return JSON.stringify({ generated: new Date().toISOString(), kpis: A.kpis, cases: strip(A.cases), payment_run: A.invoices.filter((i) => i.status === "Scheduled").map((i) => ({ doc_id: i.doc_id, vendor: i.vendor_name, amount: i.amount, risk: i.risk, tier: i.tier, signals: i.signals })),
    emails: A.emails.map((m) => ({ id: m.email_id, from: m.from, subject: m.subject, score: m.score, tier: m.tier, flags: m.flags, cues: m.cues })), ...extra }, null, 2);
}

export async function pdfReport(A, { company, decisionOf, value }) {
  if (!window.jspdf) await loadScript(JSPDF);
  if (!window.jspdf.jsPDF.API.autoTable) await loadScript(AUTOTABLE);
  const doc = new window.jspdf.jsPDF({ unit: "pt", format: "a4" });
  const W = doc.internal.pageSize.getWidth(), M = 40;
  const rs = (n) => money(n).replace("₹", "Rs ").replace("−", "-"); // core PDF fonts lack the rupee glyph
  const rsc = (n) => money(n, { compact: true }).replace("₹", "Rs ").replace("−", "-");
  const clean = (s) => String(s ?? "").replace(/₹/g, "Rs ").replace(/[→•]/g, "-").replace(/[“”]/g, '"').replace(/[‘’]/g, "'").replace(/[–—−]/g, "-").replace(/≈/g, "~").replace(/×/g, "x").replace(/[^\x20-\x7E\n]/g, "");
  const k = A.kpis;
  let y = 0;
  const header = () => {
    doc.setFillColor(18, 29, 69); doc.rect(0, 0, W, 64, "F");
    doc.setFillColor(31, 58, 138); doc.roundedRect(M, 18, 28, 28, 5, 5, "F");
    doc.setDrawColor(227, 154, 95); doc.setLineWidth(2); doc.circle(M + 14, 32, 8.5, "S");
    doc.setFillColor(255, 255, 255); doc.roundedRect(M + 11, 27, 6, 10, 1, 1, "F");
    doc.setTextColor(255); doc.setFont("helvetica", "bold"); doc.setFontSize(14); doc.text(clean(company), M + 38, 30);
    doc.setFont("helvetica", "normal"); doc.setFontSize(9); doc.setTextColor(185, 196, 220); doc.text("HaltPay Payment Assurance  |  Group Finance, Controls & Assurance", M + 38, 44);
    doc.text("Internal - Confidential", W - M, 30, { align: "right" }); doc.text(`Prepared ${fmtDate(new Date())}`, W - M, 44, { align: "right" });
    doc.setTextColor(20); y = 88;
  };
  const h2 = (t) => { if (y > 740) { doc.addPage(); header(); } doc.setFont("helvetica", "bold"); doc.setFontSize(12.5); doc.setTextColor(18, 29, 69); doc.text(clean(t), M, y); y += 16; doc.setFont("helvetica", "normal"); doc.setFontSize(9.5); doc.setTextColor(30); };
  const para = (t, size = 9.5) => { doc.setFontSize(size); const lines = doc.splitTextToSize(clean(t), W - 2 * M); for (const l of lines) { if (y > 790) { doc.addPage(); header(); } doc.text(l, M, y); y += size + 3.5; } y += 4; };
  const table = (head, body, opts = {}) => { doc.autoTable({ startY: y, head: [head], body, margin: { left: M, right: M, top: 80 }, styles: { fontSize: 8, cellPadding: 3.5, overflow: "linebreak", lineColor: [221, 227, 236] }, headStyles: { fillColor: [31, 58, 138] }, alternateRowStyles: { fillColor: [244, 246, 251] }, didDrawPage: (d) => { if (d.pageNumber > 1 && d.cursor.y < 90) header(); }, ...opts }); y = doc.lastAutoTable.finalY + 16; };

  header();
  h2("Executive summary");
  para(`Payment Assurance screened ${k.invoices} supplier invoices from ${k.vendors} vendors against ${k.employees} employee records, ${k.pos} purchase orders, ${(A.receipts || []).length} goods receipts with weighbridge and lab results, ${k.changes} vendor-master changes and ${k.emails} AP-mailbox emails (data as of ${fmtDate(k.asOf)}). ${A.cases.length} cases were opened, ${k.cases.critical} of them critical.`);
  table(["Measure", "Value"], [
    [`Payment run ${k.runDate ? fmtDate(k.runDate) : ""}`, `${k.run.count} invoices, ${rs(k.run.total)}`],
    ["Held before payment", `${k.run.block.count} invoices, ${rs(k.run.block.amount)}`],
    ["Sent to review", `${k.run.review.count} invoices, ${rs(k.run.review.amount)}`],
    ["Released", `${k.run.clear.count} invoices, ${rs(k.run.clear.amount)}`],
    ["Recoverable from past payments", rs(k.recoverable)],
    ["Fraud attempts blocked (email)", rs(k.attempted)],
    ...(value ? [["Projected annual benefit (assumptions in app)", rsc(value.annualBenefit)], ["Return on cost", `${value.roi.toFixed(1)}x`]] : []),
  ], { columnStyles: { 0: { cellWidth: 220, fontStyle: "bold" } } });

  h2("Payment-run decisions");
  const run = A.invoices.filter((i) => i.status === "Scheduled" && (i.tier !== "clear" || decisionOf(i) !== "release")).sort((a, b) => b.risk - a.risk);
  table(["Decision", "Score", "Supplier", "Invoice", "Amount", "Main exception"], run.map((i) => [decisionOf(i).toUpperCase(), i.risk, clean(i.vendor_name), clean(i.invoice_no), rs(i.amount), cut(clean(topReason(i)), 150)]),
    { columnStyles: { 0: { cellWidth: 52 }, 1: { cellWidth: 32 }, 4: { cellWidth: 70, halign: "right" }, 5: { cellWidth: 190 } },
      didParseCell: (d) => { if (d.section === "body" && d.column.index === 0) d.cell.styles.textColor = d.cell.raw === "HOLD" ? [200, 30, 40] : d.cell.raw === "REVIEW" ? [180, 110, 0] : [20, 130, 90]; } });

  h2("Cases");
  table(["Case", "Severity", "Subject", "In run", "Recoverable", "Evidence from"], A.cases.map((c) => [c.id, c.severity, clean(c.title), rs(c.exposure), rs(c.recoverable), c.sources.join(", ")]), { columnStyles: { 2: { cellWidth: 190 } } });

  for (const c of A.cases) {
    if (y > 640) { doc.addPage(); header(); }
    h2(`${c.id} - ${c.title}`);
    para(`Severity ${c.severity.toUpperCase()} (score ${c.score}/100). ${c.headline}`);
    const ev = [...new Set([...c.signals].sort(byWeight).map((s) => `${SIGNALS[s.code]?.label || ""}: ${s.detail}`))].slice(0, 8);
    para(`Exceptions:\n${ev.map((e) => `- ${e}`).join("\n")}`, 8.5);
    para(`Recommended actions:\n${c.actions.map((a, n) => `${n + 1}. ${a}`).join("\n")}`, 8.5);
  }

  h2("Method and limitations");
  para("Scores combine independent exceptions as 1 - product(1 - weight); every score can be traced to its exceptions. Techniques: entity resolution across functions (PAN inside GSTIN, bank account, phone, address), duplicate detection on normalised invoice numbers, three-way match with weighbridge and laboratory assay, delegation-of-authority and segregation-of-duties checks, a bunching test at approval limits, an isolation-forest anomaly model, and header analysis with a naive Bayes classifier for payment-instruction emails. Exceptions are risk indicators that justify holding a payment and investigating; they are not findings of wrongdoing against any person.");
  const pages = doc.internal.getNumberOfPages();
  for (let p = 1; p <= pages; p++) { doc.setPage(p); doc.setFontSize(8); doc.setTextColor(120); doc.text(`Reverra Materials Pvt Ltd  |  Payment Assurance report  |  Internal - Confidential  |  Page ${p} of ${pages}`, W / 2, doc.internal.pageSize.getHeight() - 20, { align: "center" }); }
  return doc.output("blob");
}
