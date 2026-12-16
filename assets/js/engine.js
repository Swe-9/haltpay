// Detection engine. Joins accounts payable, the vendor master and change log, purchase orders, goods receipts,
// the employee master and the AP mailbox, and produces explainable risk scores, cases and payment-run decisions.
// Pure ES module (no DOM) so it runs in the browser and in Node tests.
import {
  addressSimilarity, clamp, daysBetween, emailDomain, fmtDate, groupBy, levenshtein, lookalike, median, money, nameSimilarity,
  normAccount, normEmail, normInvoiceNo, normName, normPhone, parseGSTIN, parsePAN, sum, tokenSetSim, uniq, parseNumber,
} from "./util.js";
import { IsolationForest, featureStats, emailModel, benford, binomTail } from "./ml.js";

const FIN = "Finance", PROC = "Procurement", HR = "HR", IT = "IT / Security", OPS = "Operations";

// ---------------------------------------------------------------------------------------------
// Signal catalogue: default weight = prior probability that the signal alone means a bad payment
// ---------------------------------------------------------------------------------------------
export const SIGNALS = {
  EMP_PAN: { label: "Vendor's PAN belongs to an employee", w: 0.95, family: "employee_link", src: [PROC, HR] },
  EMP_BANK: { label: "Vendor bank account is an employee's account", w: 0.95, family: "employee_link", src: [PROC, HR] },
  EMP_PHONE: { label: "Vendor phone matches an employee", w: 0.7, family: "employee_link", src: [PROC, HR] },
  EMP_ADDRESS: { label: "Vendor address matches an employee's home", w: 0.6, family: "employee_link", src: [PROC, HR] },
  PAY_TO_EMPLOYEE: { label: "Payment goes to an employee's bank account", w: 0.95, family: "employee_link", src: [FIN, HR] },
  BANK_SHARED: { label: "Bank account shared with an unrelated vendor", w: 0.55, family: "vendor_master", src: [PROC] },
  DUP_VENDOR: { label: "Duplicate vendor record (same PAN or bank account)", w: 0.3, family: "vendor_master", src: [PROC] },
  GSTIN_INVALID: { label: "GSTIN fails the checksum (likely made up)", w: 0.45, family: "vendor_master", src: [PROC] },
  NO_GSTIN: { label: "No GSTIN or PAN on file", w: 0.2, family: "vendor_master", src: [PROC] },
  PAN_TYPE: { label: "Tax-ID holder type doesn't match the legal name", w: 0.35, family: "vendor_master", src: [PROC] },
  FREEMAIL: { label: "Vendor uses a free webmail address", w: 0.12, family: "vendor_master", src: [PROC] },
  ACCT_NAME_MISMATCH: { label: "Bank account holder name doesn't match the vendor", w: 0.55, family: "bank_change", src: [PROC] },
  NEW_VENDOR: { label: "Invoice arrived days after the vendor was created", w: 0.35, family: "new_vendor", src: [PROC, FIN] },
  NON_PO_VENDOR: { label: "New vendor with high spend and no purchase orders", w: 0.3, family: "pattern", src: [PROC, FIN] },
  SEQUENTIAL: { label: "Sequential invoice numbers: you may be its only customer", w: 0.4, family: "pattern", src: [FIN] },
  LIMIT_CLUSTER: { label: "Amounts cluster just under the approval limit", w: 0.4, family: "pattern", src: [FIN, HR] },
  BENFORD: { label: "Amounts break Benford's law", w: 0.2, family: "pattern", src: [FIN] },
  DUP_EXACT: { label: "Duplicate invoice (same number and amount)", w: 0.95, family: "duplicate", src: [FIN] },
  DUP_FUZZY: { label: "Same invoice re-keyed with a different number format", w: 0.9, family: "duplicate", src: [FIN] },
  DUP_CROSS_VENDOR: { label: "Same invoice billed under a duplicate vendor record", w: 0.92, family: "duplicate", src: [FIN, PROC] },
  DUP_AMOUNT_DATE: { label: "Same amount and date as another invoice", w: 0.45, family: "duplicate", src: [FIN] },
  PO_OVERBILLED: { label: "Billing exceeds the purchase order", w: 0.55, family: "amount", src: [FIN, PROC] },
  AMOUNT_OUTLIER: { label: "Amount far outside this vendor's normal range", w: 0.5, family: "amount", src: [FIN] },
  PO_AFTER_INVOICE: { label: "Purchase order raised after the invoice", w: 0.4, family: "control", src: [PROC, FIN] },
  PO_VENDOR_MISMATCH: { label: "PO belongs to a different vendor", w: 0.5, family: "control", src: [PROC, FIN] },
  NO_PO: { label: "No purchase order, though this vendor normally has one", w: 0.25, family: "control", src: [PROC, FIN] },
  SPLIT: { label: "Split into invoices that each stay under the approval limit", w: 0.6, family: "split", src: [FIN, HR] },
  OVER_LIMIT: { label: "Approved above the approver's authority", w: 0.45, family: "control", src: [FIN, HR] },
  SOD_CREATOR_APPROVER: { label: "Approver also created this vendor", w: 0.5, family: "control", src: [PROC, FIN] },
  SOD_CREATOR_ENTRY: { label: "Invoice keyed by the person who created the vendor", w: 0.45, family: "control", src: [PROC, FIN] },
  SOD_SELF_APPROVAL: { label: "Same person entered and approved the invoice", w: 0.5, family: "control", src: [FIN] },
  OFF_HOURS: { label: "Approved late at night or on a Sunday", w: 0.12, family: "pattern", src: [FIN] },
  ROUND_AMOUNT: { label: "Round-figure amount", w: 0.06, family: "pattern", src: [FIN] },
  BANK_CHANGE_RECENT: { label: "Paying to bank details changed shortly before", w: 0.3, family: "bank_change", src: [FIN, PROC] },
  BANK_CHANGE_UNVERIFIED: { label: "Bank change requested by email or phone, no call-back", w: 0.4, family: "bank_change", src: [PROC] },
  BANK_CHANGE_SELF_APPROVED: { label: "Bank change made and approved by the same person", w: 0.4, family: "bank_change", src: [PROC] },
  BEC_EMAIL: { label: "Bank change traced to a suspicious email", w: 0.9, family: "bank_change", src: [IT, PROC] },
  PAY_ACCOUNT_UNKNOWN: { label: "Paying to an account that isn't on the vendor master", w: 0.6, family: "bank_change", src: [FIN, PROC] },
  ML_ANOMALY: { label: "Unusual payment pattern", w: 0.25, family: "ml", src: [FIN] },
  WEIGHT_GAP: { label: "Invoiced weight exceeds the weighbridge record", w: 0.55, family: "feedstock", src: [OPS, FIN] },
  GRADE_MISMATCH: { label: "Billed battery chemistry differs from the lab assay", w: 0.75, family: "feedstock", src: [OPS, FIN] },
  NO_RECEIPT: { label: "Feedstock invoice without a goods receipt", w: 0.45, family: "feedstock", src: [OPS, FIN] },
};

export const DEFAULTS = {
  bankChangeWindowDays: 45, newVendorDays: 30, splitWindowDays: 7, outlierZ: 4, noPoMinAmount: 25000, roundMin: 50000,
  blockAt: 70, reviewAt: 35, mlEnabled: true, nightFrom: 21, nightTo: 7, weightTolerancePct: 1,
};

// Control library: each internal control maps to the signals that test it.
export const CONTROLS = [
  { id: "AP-01", name: "Duplicate invoice prevention", owner: "Finance", codes: ["DUP_EXACT", "DUP_FUZZY", "DUP_CROSS_VENDOR", "DUP_AMOUNT_DATE"] },
  { id: "AP-02", name: "Three-way match: PO, goods receipt, invoice", owner: "Finance", codes: ["NO_PO", "PO_AFTER_INVOICE", "PO_OVERBILLED", "PO_VENDOR_MISMATCH", "NO_RECEIPT"] },
  { id: "AP-03", name: "Delegation of financial authority", owner: "Finance", codes: ["OVER_LIMIT", "SPLIT", "LIMIT_CLUSTER"] },
  { id: "AP-04", name: "Segregation of duties", owner: "Finance", codes: ["SOD_CREATOR_APPROVER", "SOD_CREATOR_ENTRY", "SOD_SELF_APPROVAL"] },
  { id: "VM-01", name: "Vendor master integrity", owner: "Procurement", codes: ["GSTIN_INVALID", "NO_GSTIN", "PAN_TYPE", "DUP_VENDOR", "BANK_SHARED", "FREEMAIL", "NEW_VENDOR"] },
  { id: "VM-02", name: "Bank-detail change verification", owner: "Procurement", codes: ["BANK_CHANGE_RECENT", "BANK_CHANGE_UNVERIFIED", "BANK_CHANGE_SELF_APPROVED", "ACCT_NAME_MISMATCH", "PAY_ACCOUNT_UNKNOWN"] },
  { id: "HR-01", name: "Employee-vendor conflict of interest", owner: "HR", codes: ["EMP_PAN", "EMP_BANK", "EMP_PHONE", "EMP_ADDRESS", "PAY_TO_EMPLOYEE"] },
  { id: "OP-01", name: "Feedstock weight and chemistry reconciliation", owner: "Operations", codes: ["WEIGHT_GAP", "GRADE_MISMATCH"] },
  { id: "IT-01", name: "Payment-instruction email screening", owner: "IT / Security", codes: ["BEC_EMAIL"], emails: true },
  { id: "IA-01", name: "Behavioural anomaly monitoring", owner: "Internal Audit", codes: ["ML_ANOMALY", "AMOUNT_OUTLIER", "BENFORD", "SEQUENTIAL", "OFF_HOURS", "ROUND_AMOUNT", "NON_PO_VENDOR"] },
];
export function controlStats(A) {
  return CONTROLS.map((c) => {
    const hit = (i) => i.signals.some((s) => c.codes.includes(s.code) && (s.w === undefined || s.w > 0.1));
    const all = A.invoices.filter(hit), run = all.filter((i) => i.status === "Scheduled" && i.tier !== "clear");
    const mails = c.emails ? A.emails.filter((m) => m.tier !== "clear") : [];
    return { ...c, exceptions: all.length + mails.length, inRun: run.length + (c.emails ? mails.filter((m) => !m.changeGroups.length).length : 0), value: run.reduce((s, i) => s + i.amount, 0) };
  });
}

const FREEMAIL = new Set(["gmail.com", "yahoo.com", "yahoo.co.in", "outlook.com", "hotmail.com", "rediffmail.com", "live.com", "icloud.com", "aol.com", "proton.me", "protonmail.com", "zoho.com", "ymail.com", "gmx.com"]);
const BANK_FIELD = /bank|acct|account|a\/c|iban|ifsc|swift|beneficiary|routing/i;
const ACCOUNT_FIELD = /bank_?account|account_?(no|number)|acct|iban|a\/c/i;
const NAME_FIELD = /name|holder|beneficiary/i;
const isVerified = (s) => /^(y|yes|true|verified|done|ok|confirmed)/i.test(String(s || "").trim());
const hasTime = (d) => d && (d.getUTCHours() || d.getUTCMinutes());
const tailNumber = (s) => { const m = String(s || "").match(/(\d+)(?!.*\d)/); return m ? Number(m[1]) : null; };

export function tierOf(score, s = DEFAULTS) { return score >= s.blockAt ? "block" : score >= s.reviewAt ? "review" : "clear"; }

// ---------------------------------------------------------------------------------------------
// Email forensics (IT / Security): header checks + language cues + Naive Bayes model
// ---------------------------------------------------------------------------------------------
const CUES = [
  ["bank_change", 0.35, "Asks to change bank details", /\b(?:chang\w*|updat\w*|revis\w*|new|alternate|different)\s+(?:our\s+)?(?:bank(?:ing)?(?:\s+(?:details|partner|account))?|account(?:\s+details)?|beneficiary|remittance details)\b|ignore\s+(?:the\s+)?previous\s+(?:bank|account)[\w ]*/gi],
  ["payment_details", 0.25, "Contains new payment instructions", /\b(?:a\/c|account(?:\s+(?:no|number))?)\.?[:\s#]*\d{9,18}\b|\b[A-Z]{4}0[A-Z0-9]{6}\b/g],
  ["urgency", 0.2, "Creates urgency", /\b(?:urgent(?:ly)?|immediate(?:ly)?|with immediate effect|asap|right away|today|within 24 hours|before (?:friday|monday|end of day|eod)(?:'s payment run)?|top priority|at the earliest)\b/gi],
  ["secrecy", 0.35, "Asks for secrecy", /\b(?:confidential|strictly between us|between us|do not (?:call|discuss|share)|don't (?:call|discuss)|keep (?:this|it) (?:strictly )?(?:between us|private|quiet)|discreet)\b/gi],
  ["pressure", 0.15, "Threatens consequences", /\b(?:avoid suspension|suspension of services|legal action|penalt\w+|hold the dispatch|stop (?:the )?supply)\b/gi],
  ["pretext", 0.15, "Uses a pretext (audit, frozen account, meeting)", /\b(?:audit|frozen|technical issue|lines are down|under maintenance|board meetings?|acquisition|travelling)\b/gi],
  ["unreachable", 0.2, "Avoids verification by phone", /\b(?:can't take calls|cannot take calls|only reachable by email|sent from my (?:phone|iphone|mobile)|send (?:the )?confirmation to this email|reply once it's done)\b/gi],
];
const MITIGATE = /verify\b.{0,80}\b(?:call|phone)|never ask you to change bank details by email/i;

export function analyzeEmails(emails, ctx) {
  const model = emailModel();
  const { vendors, employees, internalDomain } = ctx;
  const vendorDomains = new Map();
  for (const v of vendors) { const d = emailDomain(v.email); if (d && !FREEMAIL.has(d) && !vendorDomains.has(d)) vendorDomains.set(d, v); }
  const empNames = employees.map((e) => [normName(e.name), e]).filter(([n]) => n.split(" ").length >= 2);
  return emails.map((m) => {
    const from = normEmail(m.from_address), domain = emailDomain(from), reply = normEmail(m.reply_to);
    const text = `${m.subject}\n${m.body}`;
    const flags = [];
    let linked = vendorDomains.get(domain) || null, impersonates = null, impersonatesEmployee = null;
    const internal = domain && domain === internalDomain;
    if (!linked && domain && !internal) {
      let best = [0, null];
      for (const [d, v] of vendorDomains) { const s = lookalike(domain, d); if (s > best[0]) best = [s, v]; }
      const own = internalDomain ? lookalike(domain, internalDomain) : 0;
      if (best[0] >= 0.75) { impersonates = best[1]; flags.push({ k: "lookalike", w: 0.85, text: `Look-alike domain: ${domain} imitates ${emailDomain(best[1].email)} (${best[1].vendor_name})` }); }
      else if (own >= 0.75) flags.push({ k: "lookalike", w: 0.85, text: `Look-alike of your own domain: ${domain} vs ${internalDomain}` });
    }
    if (domain && !internal && m.from_name) {
      const fn = normName(m.from_name);
      const emp = empNames.find(([n]) => n === fn || (fn.length > 6 && nameSimilarity(n, fn) >= 0.95));
      if (emp) { impersonatesEmployee = emp[1]; flags.push({ k: "exec_impersonation", w: 0.85, text: `Display name "${m.from_name}" is an employee (${emp[1].designation || emp[1].department}) but the address is external (${domain})` }); }
      if (!linked && !impersonates) {
        const v = vendors.find((x) => nameSimilarity(x.vendor_name, m.from_name.replace(/\b(accounts?|billing|desk|team|finance|sales)\b/gi, "")) >= 0.86);
        if (v) { impersonates = v; flags.push({ k: "vendor_spoof", w: FREEMAIL.has(domain) ? 0.6 : 0.45, text: `Claims to be ${v.vendor_name} but writes from ${domain}, not ${emailDomain(v.email) || "the address on file"}` }); }
      }
    }
    if (reply && emailDomain(reply) !== domain) flags.push({ k: "reply_to", w: 0.5, text: `Replies are redirected to ${reply}` });
    if (FREEMAIL.has(domain) && (impersonates || impersonatesEmployee)) flags.push({ k: "freemail", w: 0.25, text: `Sent from free webmail (${domain})` });

    const cues = [];
    for (const [k, w, label, re] of CUES) {
      const hits = uniq([...text.matchAll(re)].map((x) => x[0].trim())).slice(0, 4);
      if (hits.length) cues.push({ k, w, label, hits });
    }
    const nb = model.predict(text);
    let score = 1 - [...flags, ...cues].reduce((p, f) => p * (1 - f.w), 1) * (1 - 0.45 * nb.p);
    const trusted = !!linked || internal;
    if (MITIGATE.test(text) && trusted) score *= 0.55;
    if (trusted && !flags.length) score = Math.min(score, 0.55);
    const amounts = [...text.matchAll(/(?:rs\.?|inr|₹)\s?([\d,]+(?:\.\d+)?)/gi)].map((x) => parseNumber(x[1])).filter(Boolean);
    const accounts = uniq([...text.matchAll(/\b(?:a\/c|account(?:\s+(?:no|number))?)\.?[:\s#]*(\d{9,18})\b/gi)].map((x) => normAccount(x[1])));
    return { ...m, from, domain, score, tier: score >= 0.7 ? "block" : score >= 0.4 ? "review" : "clear", flags, cues, nb, vendor: linked || impersonates, trusted, impersonates, impersonatesEmployee,
      amount: amounts.length ? Math.max(...amounts) : 0, accounts, changeGroups: [] };
  });
}

// ---------------------------------------------------------------------------------------------
// Main analysis
// ---------------------------------------------------------------------------------------------
export function analyze(data, opts = {}) {
  const t0 = Date.now();
  const S = { ...DEFAULTS, ...(opts.settings || {}) };
  const W = (code) => (opts.weights && opts.weights[code] !== undefined ? opts.weights[code] : SIGNALS[code].w);
  const invoices = (data.invoices || []).map((i) => ({ ...i }));
  const vendors = (data.vendors || []).map((v) => ({ ...v }));
  const pos = data.purchase_orders || [], employees = data.employees || [], changes = data.vendor_changes || [], rawEmails = data.emails || [], receipts = data.goods_receipts || [];

  // ---- vendor resolution (invoices may carry only a name) ----
  const vendorById = new Map(vendors.map((v) => [v.vendor_id, v]));
  const vendorByName = new Map(vendors.map((v) => [normName(v.vendor_name), v]));
  for (const i of invoices) {
    if (i.vendor_id && vendorById.has(i.vendor_id)) continue;
    const v = vendorByName.get(normName(i.vendor_name));
    if (v) i.vendor_id = v.vendor_id;
    else {
      const id = i.vendor_id || i.vendor_name || "UNKNOWN";
      if (!vendorById.has(id)) { const nv = { vendor_id: id, vendor_name: i.vendor_name || id, synthetic: true }; vendors.push(nv); vendorById.set(id, nv); }
      i.vendor_id = id;
    }
  }
  const invByVendor = groupBy(invoices, (i) => i.vendor_id);

  // ---- people ----
  const empByUser = new Map();
  for (const e of employees) for (const k of [e.user_id, normName(e.name), normEmail(e.email).split("@")[0], e.emp_id?.toLowerCase()]) if (k) empByUser.set(k, e);
  const emp = (u) => (u ? empByUser.get(u) || empByUser.get(normName(u)) || null : null);
  const who = (u) => { const e = emp(u); return e ? e.name : u || "unknown"; };
  const whoLong = (u) => { const e = emp(u); return e ? `${e.name} (${e.designation || e.department})` : u || "unknown"; };
  const limitOf = (u) => { const e = emp(u); return e && Number.isFinite(e.approval_limit) ? e.approval_limit : null; };
  const domains = employees.map((e) => emailDomain(e.email)).filter(Boolean);
  const internalDomain = domains.length ? [...groupBy(domains, (d) => d)].sort((a, b) => b[1].length - a[1].length)[0][0] : "";

  // ---- dates ----
  const allDates = [...invoices.flatMap((i) => [i.posting_date, i.approved_at]), ...changes.map((c) => c.changed_at), ...rawEmails.map((m) => m.received_at)].filter(Boolean);
  const asOf = S.asOf ? new Date(S.asOf) : allDates.length ? new Date(Math.max(...allDates)) : new Date();
  const scheduled = invoices.filter((i) => i.status === "Scheduled");
  const runCounts = groupBy(scheduled.filter((i) => i.payment_date), (i) => +i.payment_date);
  const runDate = runCounts.size ? new Date(+[...runCounts].sort((a, b) => b[1].length - a[1].length)[0][0]) : null;
  const payDateOf = (i) => i.payment_date || (i.status === "Scheduled" ? runDate || asOf : null);

  // ---- signal store ----
  const invSig = new Map(), venSig = new Map();
  const add = (store, id, code, detail, extra = {}) => {
    if (!store.has(id)) store.set(id, []);
    const list = store.get(id);
    const prev = list.find((s) => s.code === code);
    if (prev) { if (extra.w !== undefined && extra.w > (prev.w ?? 0)) Object.assign(prev, extra); return; }
    list.push({ code, detail, ...extra });
  };
  const addInv = (i, code, detail, extra) => add(invSig, i.doc_id, code, detail, extra);
  const addVen = (vid, code, detail, extra) => add(venSig, vid, code, detail, extra);

  // ---- vendor entity resolution (union-find on PAN and bank account) ----
  const parent = new Map(vendors.map((v) => [v.vendor_id, v.vendor_id]));
  const find = (x) => { while (parent.get(x) !== x) { parent.set(x, parent.get(parent.get(x))); x = parent.get(x); } return x; };
  const union = (a, b) => { const ra = find(a), rb = find(b); if (ra !== rb) parent.set(rb, ra); };
  const panOfVendor = (v) => (parsePAN(v.pan) || (parseGSTIN(v.gstin)?.format ? parsePAN(parseGSTIN(v.gstin).pan) : null))?.pan || "";
  const byPan = groupBy(vendors.filter((v) => panOfVendor(v)), panOfVendor);
  const byAcct = groupBy(vendors.filter((v) => normAccount(v.bank_account).length >= 6), (v) => normAccount(v.bank_account));
  for (const g of byPan.values()) for (let k = 1; k < g.length; k++) union(g[0].vendor_id, g[k].vendor_id);
  const panEntityOfAcct = new Map();
  for (const [acct, g] of byAcct) {
    const pans = uniq(g.map(panOfVendor).filter(Boolean));
    const similarNames = g.every((v) => nameSimilarity(v.vendor_name, g[0].vendor_name) >= 0.8);
    if (pans.length <= 1 || similarNames) for (let k = 1; k < g.length; k++) union(g[0].vendor_id, g[k].vendor_id);
    panEntityOfAcct.set(acct, pans.length);
  }
  const entityOf = (vid) => find(vid);
  const entities = groupBy(vendors, (v) => entityOf(v.vendor_id));

  // ---- vendor master + HR cross-checks ----
  const empByPan = new Map(employees.filter((e) => parsePAN(e.pan)).map((e) => [parsePAN(e.pan).pan, e]));
  const empByAcct = new Map(employees.filter((e) => normAccount(e.bank_account).length >= 6).map((e) => [normAccount(e.bank_account), e]));
  const empByPhone = new Map(employees.filter((e) => normPhone(e.phone).length >= 10).map((e) => [normPhone(e.phone), e]));
  const pin = (s) => (String(s || "").match(/\b\d{6}\b/) || [])[0] || "";
  const empByPin = groupBy(employees.filter((e) => pin(e.address)), (e) => pin(e.address));
  const indianData = vendors.some((v) => parseGSTIN(v.gstin)?.format);
  const vendorStats = new Map();

  for (const v of vendors) {
    const id = v.vendor_id, list = invByVendor.get(id) || [];
    const gst = parseGSTIN(v.gstin), pan = panOfVendor(v);
    const panInfo = parsePAN(pan);
    if (gst && gst.gstin.length === 15 && /^\d{2}/.test(gst.gstin) && !gst.valid) addVen(id, "GSTIN_INVALID", `GSTIN ${gst.gstin} fails the GST checksum or format`);
    if (indianData && !v.synthetic && !v.gstin && !v.pan) addVen(id, "NO_GSTIN", "Neither GSTIN nor PAN is recorded in the vendor master");
    if (panInfo && /\b(pvt|private|ltd|limited)\b/i.test(v.vendor_name) && panInfo.typeCode !== "C") addVen(id, "PAN_TYPE", `Named as a company but PAN ${pan} is issued to an ${panInfo.type} (4th character "${panInfo.typeCode}")`);
    const dom = emailDomain(v.email);
    if (dom && FREEMAIL.has(dom)) addVen(id, "FREEMAIL", `Contact email is on ${dom}`);
    if (v.account_name && v.vendor_name && nameSimilarity(v.account_name, v.vendor_name) < 0.75) addVen(id, "ACCT_NAME_MISMATCH", `Bank account is in the name "${v.account_name}", not "${v.vendor_name}"`);

    // HR join: does a vendor look like one of our own employees?
    const empHits = [];
    if (pan && empByPan.has(pan)) { const e = empByPan.get(pan); empHits.push(e); addVen(id, "EMP_PAN", `PAN ${pan}${!v.pan && v.gstin ? " (embedded in GSTIN " + v.gstin + ")" : ""} is the personal PAN of ${e.name}, ${e.designation || e.department} (${e.emp_id})`, { employee: e.emp_id }); }
    const acct = normAccount(v.bank_account);
    if (acct && empByAcct.has(acct)) { const e = empByAcct.get(acct); empHits.push(e); addVen(id, "EMP_BANK", `Bank account ${v.bank_account} is the salary account of ${e.name} (${e.emp_id})`, { employee: e.emp_id }); }
    const ph = normPhone(v.phone);
    if (ph.length >= 10 && empByPhone.has(ph)) { const e = empByPhone.get(ph); empHits.push(e); addVen(id, "EMP_PHONE", `Phone ${v.phone} is ${e.name}'s mobile number in the HR master`, { employee: e.emp_id }); }
    for (const e of empByPin.get(pin(v.address)) || []) {
      const s = addressSimilarity(v.address, e.address);
      if (s >= 0.85) { empHits.push(e); addVen(id, "EMP_ADDRESS", `Address "${v.address}" matches ${e.name}'s home address "${e.address}" (${Math.round(s * 100)}% similar)`, { employee: e.emp_id }); break; }
    }
    v.employees = uniq(empHits.map((e) => e.emp_id));

    // bank account shared with an unrelated vendor
    if (acct && (byAcct.get(acct) || []).length > 1) {
      const others = byAcct.get(acct).filter((o) => o !== v);
      if (others.some((o) => entityOf(o.vendor_id) !== entityOf(id))) addVen(id, "BANK_SHARED", `Same bank account as ${others.map((o) => `${o.vendor_name} (${o.vendor_id})`).join(", ")}`);
    }
    const ent = entities.get(entityOf(id));
    if (ent && ent.length > 1) {
      const others = ent.filter((o) => o !== v);
      const why = others.map((o) => { const r = []; if (panOfVendor(o) && panOfVendor(o) === pan) r.push("same PAN"); if (normAccount(o.bank_account) && normAccount(o.bank_account) === acct) r.push("same bank account"); if (normPhone(o.phone) && normPhone(o.phone) === ph) r.push("same phone"); return `${o.vendor_name} (${o.vendor_id}): ${r.join(", ") || "linked"}`; });
      addVen(id, "DUP_VENDOR", `Also registered as ${why.join("; ")}`);
    }

    // behavioural patterns over the vendor's invoices
    const amounts = list.map((i) => i.amount).filter((a) => a > 0);
    const logs = amounts.map((a) => Math.log(a));
    const st = { n: list.length, median: median(amounts), logMed: median(logs), logMad: median(logs.map((x) => Math.abs(x - median(logs)))), poShare: list.length ? list.filter((i) => i.po_number).length / list.length : 0, spend: sum(amounts) };
    st.cv = amounts.length > 1 ? Math.sqrt(sum(amounts.map((a) => (a - st.spend / amounts.length) ** 2)) / amounts.length) / (st.spend / amounts.length) : 0;
    vendorStats.set(id, st);
    if (v.created_on && list.length >= 3 && daysBetween(v.created_on, asOf) <= 365 && st.poShare <= 0.2 && st.spend >= 1000000)
      addVen(id, "NON_PO_VENDOR", `Created ${fmtDate(v.created_on)}; ${money(st.spend, { compact: true })} billed across ${list.length} invoices, ${Math.round((1 - st.poShare) * 100)}% without a PO`);
    const seq = list.filter((i) => tailNumber(i.invoice_no) !== null).sort((a, b) => a.invoice_date - b.invoice_date || tailNumber(a.invoice_no) - tailNumber(b.invoice_no));
    if (seq.length >= 5) {
      const diffs = seq.slice(1).map((i, k) => tailNumber(i.invoice_no) - tailNumber(seq[k].invoice_no));
      const tight = diffs.filter((d) => d >= 1 && d <= 3).length / diffs.length;
      if (tight >= 0.75) addVen(id, "SEQUENTIAL", `${seq.length} invoices numbered ${seq[0].invoice_no} → ${seq[seq.length - 1].invoice_no} with almost no gaps: a real supplier bills other customers in between`);
    }
    if (amounts.length >= 50) {
      const b = benford(amounts);
      if (b.conformity === "nonconforming" && b.chi2 > 20.09) addVen(id, "BENFORD", `First-digit MAD ${b.mad.toFixed(3)} over ${b.n} invoices (Nigrini: nonconforming)`);
    }
  }

  // Bunching just under an approval limit (needs HR approval limits). A vendor whose bills are naturally
  // large has invoices on both sides of a limit; a manipulated one piles up just below it. Compare the
  // band [0.9L, L] with its neighbours [0.8L, 0.9L) and (L, 1.1L]: with a smooth distribution the first
  // band should hold about a third of the three.
  const limits = uniq(employees.map((e) => e.approval_limit).filter((x) => x > 0));
  for (const [vid, list] of invByVendor) {
    let best = null;
    for (const L of limits) {
      const band = list.filter((i) => i.amount >= 0.9 * L && i.amount <= L);
      const k = band.length;
      const m = list.filter((i) => (i.amount >= 0.8 * L && i.amount < 0.9 * L) || (i.amount > L && i.amount <= 1.1 * L)).length;
      if (k < 4 || new Set(band.map((i) => Math.round(i.amount))).size < 4) continue; // a fixed fee repeating is not bunching
      const p = binomTail(k, k + m, 1 / 3);
      if (p < 0.01 && (!best || p < best.p)) best = { L, k, m, p };
    }
    if (best) {
      const appr = employees.filter((e) => e.approval_limit === best.L).map((e) => e.name);
      addVen(vid, "LIMIT_CLUSTER", `${best.k} of ${list.length} invoices sit within 10% below the ${money(best.L)} approval limit (${appr.slice(0, 2).join(", ")}), against ${best.m} in the neighbouring bands; chance of this by luck ≈ ${best.p.toExponential(1)}`);
    }
  }

  // ---- bank-detail change groups (Procurement change log) ----
  const changeGroups = [];
  for (const [vid, list] of groupBy(changes.filter((c) => BANK_FIELD.test(c.field || "") && c.vendor_id), (c) => c.vendor_id)) {
    const sorted = [...list].sort((a, b) => (a.changed_at || 0) - (b.changed_at || 0));
    let cur = null;
    for (const c of sorted) {
      if (!cur || (c.changed_at && cur.at && c.changed_at - cur.at > 3600000)) { cur = { vendor_id: vid, at: c.changed_at, rows: [] }; changeGroups.push(cur); }
      cur.rows.push(c);
    }
  }
  for (const g of changeGroups) {
    const r0 = g.rows[0];
    Object.assign(g, {
      id: r0.change_id, via: r0.requested_via || "", requested_by: r0.requested_by || "", changed_by: r0.changed_by || "", approved_by: r0.approved_by || "",
      verified: g.rows.some((r) => isVerified(r.callback_verified)), reference: g.rows.map((r) => r.reference).find(Boolean) || "",
      newAccount: (g.rows.find((r) => ACCOUNT_FIELD.test(r.field) && !NAME_FIELD.test(r.field)) || {}).new_value || "",
      oldAccount: (g.rows.find((r) => ACCOUNT_FIELD.test(r.field) && !NAME_FIELD.test(r.field)) || {}).old_value || "",
      newName: (g.rows.find((r) => NAME_FIELD.test(r.field) && !ACCOUNT_FIELD.test(r.field)) || {}).new_value || "",
      ids: g.rows.map((r) => r.change_id),
    });
  }
  const knownAccounts = new Map();
  for (const v of vendors) knownAccounts.set(v.vendor_id, new Set([normAccount(v.bank_account)].filter(Boolean)));
  for (const c of changes) if (ACCOUNT_FIELD.test(c.field || "") && !NAME_FIELD.test(c.field || "") && knownAccounts.has(c.vendor_id)) for (const x of [c.old_value, c.new_value]) if (normAccount(x)) knownAccounts.get(c.vendor_id).add(normAccount(x));

  // ---- emails (IT) and their links to bank changes ----
  const emails = analyzeEmails(rawEmails, { vendors, employees, internalDomain });
  for (const g of changeGroups) {
    const req = normEmail(g.requested_by);
    g.emails = emails.filter((m) => (g.reference && m.email_id === g.reference) || (req && m.from === req) || (g.newAccount && m.accounts.includes(normAccount(g.newAccount))));
    for (const m of g.emails) m.changeGroups.push(g);
  }

  // ---- invoice-level checks ----
  const poByNo = new Map(pos.map((p) => [String(p.po_number).trim(), p]));
  // goods receipts (Operations): weighbridge net weight + lab assay per feedstock lot
  const rcptByInv = groupBy(receipts.filter((r) => r.vendor_id && r.invoice_no), (r) => `${r.vendor_id}|${normInvoiceNo(r.invoice_no)}`);
  const rcptByPO = groupBy(receipts.filter((r) => r.po_number), (r) => String(r.po_number).trim());
  const gradeRate = {};
  for (const [g, rs] of groupBy(receipts.filter((r) => r.declared_grade && r.declared_grade === r.assay_grade && r.rate_per_kg > 0), (r) => r.declared_grade)) gradeRate[g] = median(rs.map((r) => r.rate_per_kg));
  const receiptsOf = (i) => rcptByInv.get(`${i.vendor_id}|${normInvoiceNo(i.invoice_no)}`) || (i.po_number ? rcptByPO.get(String(i.po_number).trim()) : null) || [];
  const receiptShare = new Map([...invByVendor].map(([vid, list]) => [vid, list.length ? list.filter((i) => receiptsOf(i).length).length / list.length : 0]));
  const kg = (n) => `${Math.round(n).toLocaleString("en-IN")} kg`;
  const billedOnPO = new Map();
  const byPosting = [...invoices].sort((a, b) => (a.posting_date || a.invoice_date || 0) - (b.posting_date || b.invoice_date || 0));
  for (const i of byPosting) {
    const v = vendorById.get(i.vendor_id) || {}, st = vendorStats.get(i.vendor_id) || {};
    // purchase-order controls
    const po = i.po_number ? poByNo.get(String(i.po_number).trim()) : null;
    if (!i.po_number) {
      if (st.n >= 4 && st.poShare >= 0.7 && i.amount >= S.noPoMinAmount) addInv(i, "NO_PO", `${Math.round(st.poShare * 100)}% of ${v.vendor_name}'s invoices have a PO; this one (${money(i.amount)}) has none`);
    } else if (po) {
      if (po.vendor_id && po.vendor_id !== i.vendor_id && entityOf(po.vendor_id) !== entityOf(i.vendor_id)) addInv(i, "PO_VENDOR_MISMATCH", `PO ${po.po_number} was raised on vendor ${po.vendor_id}, not ${i.vendor_id}`);
      if (po.po_date && i.invoice_date && daysBetween(i.invoice_date, po.po_date) > 1) addInv(i, "PO_AFTER_INVOICE", `PO ${po.po_number} is dated ${fmtDate(po.po_date)}, ${Math.round(daysBetween(i.invoice_date, po.po_date))} days after the invoice date (${fmtDate(i.invoice_date)})`);
      if (po.po_amount > 0) {
        const before = billedOnPO.get(po.po_number) || 0, after = before + i.amount;
        billedOnPO.set(po.po_number, after);
        if (after > po.po_amount * 1.05 + 100) {
          i.poExcess = Math.min(i.amount, after - po.po_amount);
          addInv(i, "PO_OVERBILLED", before > 0 ? `Cumulative billing on PO ${po.po_number} reaches ${money(after)} against an order of ${money(po.po_amount)}` : `Invoice of ${money(i.amount)} against PO ${po.po_number} worth ${money(po.po_amount)} (${(i.amount / po.po_amount).toFixed(1)}×)`);
        }
      }
    }
    // amount vs the vendor's own history
    if (st.n >= 6 && st.logMed !== null && i.amount > 0) {
      const z = (Math.log(i.amount) - st.logMed) / (1.4826 * st.logMad + 0.05);
      if (z >= S.outlierZ && i.amount >= 2.5 * st.median) addInv(i, "AMOUNT_OUTLIER", `${money(i.amount)} is ${(i.amount / st.median).toFixed(1)}× ${v.vendor_name}'s median invoice of ${money(st.median)}`);
    }
    // approvals and segregation of duties (Finance × HR × Procurement)
    const L = limitOf(i.approved_by);
    if (i.approved_by && L !== null && i.amount > L * 1.001) addInv(i, "OVER_LIMIT", L > 0 ? `${whoLong(i.approved_by)} approved ${money(i.amount)}; their limit is ${money(L)}` : `${whoLong(i.approved_by)} has no approval authority in the HR master`);
    if (v.created_by && i.approved_by && v.created_by === i.approved_by) {
      const fresh = !v.created_on || !i.invoice_date || daysBetween(v.created_on, i.invoice_date) <= 365;
      addInv(i, "SOD_CREATOR_APPROVER", `${who(i.approved_by)} created ${v.vendor_name} in the vendor master${fresh ? "" : ` (${fmtDate(v.created_on)})`} and also approved this invoice`, fresh ? {} : { w: 0.2 });
    }
    if (v.created_by && i.entered_by && v.created_by === i.entered_by) addInv(i, "SOD_CREATOR_ENTRY", `${who(i.entered_by)} created ${v.vendor_name} and also keyed this invoice`);
    if (i.entered_by && i.entered_by === i.approved_by) addInv(i, "SOD_SELF_APPROVAL", `${who(i.entered_by)} both entered and approved the invoice`);
    if (hasTime(i.approved_at)) {
      const h = i.approved_at.getUTCHours();
      if (i.approved_at.getUTCDay() === 0 || h >= S.nightFrom || h < S.nightTo) addInv(i, "OFF_HOURS", `Approved ${fmtDate(i.approved_at)} at ${i.approved_at.toISOString().slice(11, 16)}${i.approved_at.getUTCDay() === 0 ? " (Sunday)" : ""}`);
    }
    if (i.amount >= S.roundMin && i.amount % 1000 === 0 && (st.cv ?? 1) > 0.05) addInv(i, "ROUND_AMOUNT", `${money(i.amount)} is a round figure; tax-inclusive bills rarely are`);
    if (v.created_on && i.invoice_date && daysBetween(v.created_on, i.invoice_date) <= S.newVendorDays && daysBetween(v.created_on, i.invoice_date) >= -1)
      addInv(i, "NEW_VENDOR", `Invoice dated ${Math.max(0, Math.round(daysBetween(v.created_on, i.invoice_date)))} days after ${v.vendor_name} was created (${fmtDate(v.created_on)})`);
    // feedstock reconciliation: pay for what was weighed, at the chemistry the lab found
    const rs = receipts.length ? receiptsOf(i) : [];
    i.overbill = 0;
    if (rs.length) {
      const base = sum(rs.map((r) => (r.invoiced_kg || 0) * (r.rate_per_kg || 0)));
      const taxF = base > 0 ? i.amount / base : 1;
      const invKg = sum(rs.map((r) => r.invoiced_kg || 0)), wKg = sum(rs.map((r) => r.weighbridge_kg || 0));
      if (wKg > 0 && invKg > wKg * (1 + S.weightTolerancePct / 100)) {
        const val = sum(rs.map((r) => Math.max(0, (r.invoiced_kg || 0) - (r.weighbridge_kg || 0)) * (r.rate_per_kg || 0))) * taxF;
        i.overbill += val;
        addInv(i, "WEIGHT_GAP", `Billed ${kg(invKg)}; the weighbridge recorded ${kg(wKg)} (${(((wKg - invKg) / invKg) * 100).toFixed(1)}%) on ${rs.map((r) => r.grn_no).join(", ")}: ${money(val)} over-billed`, { overbill: val });
      }
      for (const r of rs) {
        if (!r.assay_grade || !r.declared_grade || r.assay_grade === r.declared_grade) continue;
        const rateA = gradeRate[r.assay_grade];
        const paidKg = Math.min(r.invoiced_kg || 0, r.weighbridge_kg || r.invoiced_kg || 0);
        const val = rateA !== undefined && rateA < r.rate_per_kg ? paidKg * (r.rate_per_kg - rateA) * taxF : 0;
        i.overbill += val;
        addInv(i, "GRADE_MISMATCH", `Billed as ${r.declared_grade} at ${money(r.rate_per_kg)}/kg; the lab assay (${r.lab_ref || "LIMS"}) found ${r.assay_grade}${rateA !== undefined ? `, worth about ${money(rateA)}/kg` : ""}${val ? `: ${money(val)} over-billed` : ""}`, { overbill: val, w: rateA !== undefined ? undefined : 0.5 });
      }
    } else if (receipts.length && (receiptShare.get(i.vendor_id) || 0) >= 0.7 && (st.n || 0) >= 4) {
      addInv(i, "NO_RECEIPT", `${Math.round(receiptShare.get(i.vendor_id) * 100)}% of ${v.vendor_name}'s invoices have a goods receipt with weighbridge and assay; this one has none`);
    }
    // bank-detail changes before this payment
    const pd = payDateOf(i);
    if (pd && (i.status === "Scheduled" || i.status === "Paid")) {
      const g = changeGroups.filter((x) => x.vendor_id === i.vendor_id && x.at && x.at <= pd && daysBetween(x.at, pd) <= S.bankChangeWindowDays).sort((a, b) => b.at - a.at)[0];
      if (g) {
        const days = Math.max(0, Math.round(daysBetween(g.at, pd)));
        if (g.verified) addInv(i, "BANK_CHANGE_RECENT", `Bank details changed ${days} days before payment, verified by call-back`, { w: 0.06, change: g.id });
        else {
          addInv(i, "BANK_CHANGE_RECENT", `Bank details changed on ${fmtDate(g.at)}, ${days} days before this payment${g.newAccount ? ` (new account ${g.newAccount})` : ""}`, { change: g.id });
          if (/mail|phone|call|whatsapp|sms|letter/i.test(g.via)) addInv(i, "BANK_CHANGE_UNVERIFIED", `Requested via ${g.via}${g.requested_by ? ` by ${g.requested_by}` : ""}; no call-back to a known number recorded`, { change: g.id });
          if (!g.approved_by || g.approved_by === g.changed_by) addInv(i, "BANK_CHANGE_SELF_APPROVED", `${who(g.changed_by)} changed ${g.approved_by ? "and approved " : ""}the bank details${g.approved_by ? "" : " with no second approver"}`, { change: g.id });
          const bad = (g.emails || []).filter((m) => m.score >= 0.4).sort((a, b) => b.score - a.score)[0];
          if (bad) addInv(i, "BEC_EMAIL", `Change came from email ${bad.email_id} "${bad.subject}" sent by ${bad.from}, which the email model scores ${Math.round(bad.score * 100)}/100`, { w: Math.min(0.95, 0.45 + 0.5 * bad.score), email: bad.email_id, change: g.id });
        }
      }
      const pa = normAccount(i.payment_account);
      if (pa) {
        if (empByAcct.has(pa)) addInv(i, "PAY_TO_EMPLOYEE", `Paying into ${empByAcct.get(pa).name}'s salary account (${i.payment_account})`, { employee: empByAcct.get(pa).emp_id });
        else if (knownAccounts.get(i.vendor_id)?.size && !knownAccounts.get(i.vendor_id).has(pa)) addInv(i, "PAY_ACCOUNT_UNKNOWN", `Payment account ${i.payment_account} is neither in the vendor master nor in its change history`);
      }
    }
  }

  // ---- duplicate invoices (within a resolved vendor entity) ----
  const dupPairs = [];
  for (const [, list] of groupBy(invoices, (i) => entityOf(i.vendor_id))) {
    if (list.length < 2) continue;
    const sorted = [...list].sort((a, b) => (a.posting_date || a.invoice_date || 0) - (b.posting_date || b.invoice_date || 0));
    const byNorm = new Map(), byAmt = new Map();
    for (const cur of sorted) {
      const norm = normInvoiceNo(cur.invoice_no), key = Math.round(cur.amount);
      let match = null, kind = null;
      const close = (p) => Math.abs(p.amount - cur.amount) <= Math.max(1, 0.01 * p.amount);
      const prevSame = norm ? (byNorm.get(norm) || []).find(close) : null;
      if (prevSame) {
        match = prevSame;
        kind = prevSame.vendor_id !== cur.vendor_id ? "DUP_CROSS_VENDOR" : String(prevSame.invoice_no).trim().toUpperCase() === String(cur.invoice_no).trim().toUpperCase() ? "DUP_EXACT" : "DUP_FUZZY";
      } else {
        for (const p of [...(byAmt.get(key - 1) || []), ...(byAmt.get(key) || []), ...(byAmt.get(key + 1) || [])]) {
          const dd = p.invoice_date && cur.invoice_date ? Math.abs(daysBetween(p.invoice_date, cur.invoice_date)) : 99;
          const ed = norm ? levenshtein(normInvoiceNo(p.invoice_no), norm, 2) : 9;
          const variable = (vendorStats.get(cur.vendor_id)?.cv ?? 1) > 0.05; // fixed monthly fees repeat by design
          if (ed <= 1 && dd <= 7 && variable) { match = p; kind = p.vendor_id !== cur.vendor_id ? "DUP_CROSS_VENDOR" : "DUP_FUZZY"; break; }
          if (dd <= 3 && cur.amount >= 5000 && variable && tokenSetSim(normName(p.description), normName(cur.description)) >= 0.5) { match = p; kind = "DUP_AMOUNT_DATE"; }
        }
      }
      if (match) {
        dupPairs.push({ original: match, duplicate: cur, kind });
        const paid = match.status === "Paid" ? `, already paid on ${fmtDate(match.payment_date)}` : match.status === "Scheduled" ? ", also in this payment run" : "";
        const vendorNote = match.vendor_id !== cur.vendor_id ? ` under vendor ${match.vendor_name || match.vendor_id} (${match.vendor_id})` : "";
        addInv(cur, kind, `Matches ${match.doc_id}: invoice ${match.invoice_no}${vendorNote}, ${fmtDate(match.invoice_date)}, ${money(match.amount)}${paid}`, { original: match.doc_id });
      }
      if (norm) { if (!byNorm.has(norm)) byNorm.set(norm, []); byNorm.get(norm).push(cur); }
      if (!byAmt.has(key)) byAmt.set(key, []);
      byAmt.get(key).push(cur);
    }
  }

  // ---- split purchases to dodge approval limits ----
  const splitGroups = [];
  for (const [, list] of groupBy(invoices.filter((i) => limitOf(i.approved_by) > 0), (i) => `${entityOf(i.vendor_id)}|${i.approved_by}`)) {
    const L = limitOf(list[0].approved_by);
    const cand = list.filter((i) => i.amount >= 0.75 * L && i.amount <= L && i.invoice_date).sort((a, b) => a.invoice_date - b.invoice_date);
    const used = new Set();
    for (let a = 0; a < cand.length; a++) {
      if (used.has(cand[a].doc_id)) continue;
      const grp = cand.filter((x) => !used.has(x.doc_id) && x.invoice_date >= cand[a].invoice_date && daysBetween(cand[a].invoice_date, x.invoice_date) <= S.splitWindowDays);
      if (grp.length < 2 || sum(grp.map((x) => x.amount)) <= L) continue;
      // splitters cut one purchase into near-equal pieces: consecutive bill numbers, or 3+ look-alike bills of similar size
      const mean = sum(grp.map((x) => x.amount)) / grp.length;
      const even = grp.every((x) => Math.abs(x.amount - mean) <= 0.1 * mean);
      const consecutive = grp.slice(1).every((x, k) => { const p = tailNumber(grp[k].invoice_no), q = tailNumber(x.invoice_no); return p !== null && q !== null && q - p >= 1 && q - p <= 2; });
      const lookalike3 = grp.length >= 3 && grp.every((x) => tokenSetSim(normName(x.description), normName(grp[0].description)) >= 0.6);
      const related = even && (consecutive || lookalike3);
      if (!related) continue;
      grp.forEach((x) => used.add(x.doc_id));
      const total = sum(grp.map((x) => x.amount));
      splitGroups.push({ invoices: grp, total, limit: L, approver: grp[0].approved_by });
      for (const x of grp) addInv(x, "SPLIT", `One of ${grp.length} related invoices in ${Math.round(daysBetween(grp[0].invoice_date, grp[grp.length - 1].invoice_date)) + 1} days, each under ${who(grp[0].approved_by)}'s ${money(L)} limit; together ${money(total)}`, { group: grp.map((g) => g.doc_id) });
    }
  }

  // ---- unsupervised ML: Isolation Forest over behavioural features ----
  let mlInfo = { enabled: false };
  if (S.mlEnabled && invoices.length >= 50) {
    const FEATS = ["amount size", "amount vs vendor's usual", "closeness to approval limit", "night or Sunday approval", "approval speed", "delay before posting", "missing PO", "vendor age", "round figure", "vendor rarely uses POs"];
    const medAge = median(vendors.filter((v) => v.created_on).map((v) => daysBetween(v.created_on, asOf))) || 365;
    const X = invoices.map((i) => {
      const st = vendorStats.get(i.vendor_id) || {}, v = vendorById.get(i.vendor_id) || {}, L = limitOf(i.approved_by);
      const z = st.n >= 3 && i.amount > 0 ? (Math.log(i.amount) - st.logMed) / (1.4826 * st.logMad + 0.05) : 0;
      const night = hasTime(i.approved_at) && (i.approved_at.getUTCDay() === 0 || i.approved_at.getUTCHours() >= S.nightFrom || i.approved_at.getUTCHours() < S.nightTo) ? 1 : 0;
      const lagH = i.approved_at && i.posting_date ? Math.max(0, (i.approved_at - i.posting_date) / 3600000) : 24;
      const postLag = i.posting_date && i.invoice_date ? Math.max(0, daysBetween(i.invoice_date, i.posting_date)) : 3;
      const age = v.created_on && i.invoice_date ? Math.max(0, daysBetween(v.created_on, i.invoice_date)) : medAge;
      return [Math.log10(i.amount + 1), clamp(z, -8, 8), L > 0 ? clamp(i.amount / L, 0, 3) : 0, night, Math.log1p(lagH), Math.log1p(postLag), i.po_number ? 0 : 1, Math.log1p(age), i.amount >= 50000 && i.amount % 1000 === 0 ? 1 : 0, 1 - (st.poShare ?? 1)];
    });
    const forest = new IsolationForest({ trees: 120, sample: 256, seed: 11 }).fit(X);
    const stats = featureStats(X);
    const scores = X.map((x) => forest.score(x));
    const cut = Math.max(0.6, [...scores].sort((a, b) => b - a)[Math.max(0, Math.floor(scores.length * 0.02) - 1)]);
    invoices.forEach((i, k) => {
      i.mlScore = scores[k];
      if (scores[k] >= cut) {
        const why = X[k].map((x, f) => [f, (x - stats[f].med) / (stats[f].scale || 1)]).filter(([, z]) => Math.abs(z) >= 2.5).sort((a, b) => Math.abs(b[1]) - Math.abs(a[1])).slice(0, 3)
          .map(([f, z]) => `${FEATS[f]} ${z > 0 ? (f === 4 || f === 7 ? "unusually high" : "unusually high") : f === 4 ? "unusually fast" : f === 7 ? "very new" : "unusually low"}`);
        addInv(i, "ML_ANOMALY", `In the top ${Math.round((scores.filter((s) => s >= scores[k]).length / scores.length) * 1000) / 10}% of unusual payments (anomaly score ${scores[k].toFixed(2)}): ${why.join(", ") || "rare combination of features"}`);
      }
    });
    mlInfo = { enabled: true, trees: 120, features: FEATS, cut, flagged: invoices.filter((i) => i.mlScore >= cut).length };
  }

  // ---- scoring (noisy-OR over independent evidence, max per signal code) ----
  const weightOf = (s) => (s.w !== undefined ? s.w : W(s.code));
  const noisyOr = (sigs) => 1 - Object.values(sigs.reduce((m, s) => { m[s.code] = Math.max(m[s.code] || 0, weightOf(s)); return m; }, {})).reduce((p, w) => p * (1 - w), 1);
  for (const v of vendors) {
    v.signals = venSig.get(v.vendor_id) || [];
    v.entity = entityOf(v.vendor_id);
  }
  for (const i of invoices) {
    const v = vendorById.get(i.vendor_id);
    i.ownSignals = invSig.get(i.doc_id) || [];
    i.signals = [...i.ownSignals, ...(v?.signals || []).map((s) => ({ ...s, vendorLevel: true }))];
    i.risk = Math.round(noisyOr(i.signals) * 100);
    i.tier = tierOf(i.risk, S);
  }
  for (const v of vendors) {
    const list = invByVendor.get(v.vendor_id) || [];
    v.risk = Math.round(Math.max(noisyOr(v.signals), ...list.map((i) => i.risk / 100), 0) * 100);
    v.tier = tierOf(v.risk, S);
    v.spend = sum(list.map((i) => i.amount));
    v.invoiceCount = list.length;
    v.scheduled = sum(list.filter((i) => i.status === "Scheduled").map((i) => i.amount));
  }

  const ctx = { S, vendors, vendorById, invoices, invByVendor, employees, emp, who, whoLong, limitOf, emails, changeGroups, dupPairs, splitGroups, entityOf, asOf, runDate, internalDomain };
  const cases = buildCases(ctx);
  const caseOf = new Map();
  for (const c of cases) for (const id of c.invoiceIds) if (!caseOf.has(id)) caseOf.set(id, c.id);
  for (const i of invoices) i.caseId = caseOf.get(i.doc_id) || null;

  const run = invoices.filter((i) => i.status === "Scheduled");
  const sumOf = (xs) => sum(xs.map((i) => i.amount));
  const kpis = {
    asOf, runDate, invoices: invoices.length, vendors: vendors.filter((v) => !v.synthetic).length, employees: employees.length, emails: emails.length, changes: changes.length, pos: pos.length,
    spend: sumOf(invoices), paidSpend: sumOf(invoices.filter((i) => i.status === "Paid")),
    run: { count: run.length, total: sumOf(run), block: { count: run.filter((i) => i.tier === "block").length, amount: sumOf(run.filter((i) => i.tier === "block")) },
      review: { count: run.filter((i) => i.tier === "review").length, amount: sumOf(run.filter((i) => i.tier === "review")) }, clear: { count: run.filter((i) => i.tier === "clear").length, amount: sumOf(run.filter((i) => i.tier === "clear")) } },
    recoverable: sum(cases.map((c) => c.recoverable)), attempted: sum(cases.map((c) => c.attempted)),
    cases: { total: cases.length, critical: cases.filter((c) => c.severity === "critical").length, high: cases.filter((c) => c.severity === "high").length, medium: cases.filter((c) => c.severity === "medium").length },
    emailsFlagged: emails.filter((m) => m.tier !== "clear").length, vendorsFlagged: vendors.filter((v) => v.tier !== "clear" && !v.synthetic).length,
    benford: benford(invoices.map((i) => i.amount)), ms: 0,
  };
  const checks = checkCoverage(data);
  kpis.ms = Date.now() - t0;
  return { settings: S, asOf, runDate, invoices, vendors, employees, emails, changeGroups, purchaseOrders: pos, receipts, gradeRate, dupPairs, splitGroups, cases, kpis, checks, ml: mlInfo, internalDomain };
}

// ---------------------------------------------------------------------------------------------
// Cases: group exceptions into investigations
// ---------------------------------------------------------------------------------------------
const SEV = (score) => (score >= 85 ? "critical" : score >= 60 ? "high" : "medium");
const fam = (s) => SIGNALS[s.code]?.family;

function buildCases(ctx) {
  const { vendors, vendorById, invByVendor, emails, dupPairs, splitGroups, entityOf, who, whoLong, S, emp, limitOf, runDate } = ctx;
  const cases = [];
  const taken = new Set();
  const mk = (o) => {
    const invs = uniq(o.invoices || []).filter(Boolean);
    const sigs = uniqBy([...(o.signals || []), ...invs.flatMap((i) => i.signals)], (s) => `${s.code}|${s.detail}`);
    const exposure = sum(invs.filter((i) => i.status === "Scheduled" && i.tier !== "clear").map((i) => i.amount));
    const c = {
      type: o.type, title: o.title, vendorIds: uniq(o.vendorIds || invs.map((i) => i.vendor_id)), employeeIds: uniq(o.employeeIds || []), emailIds: uniq(o.emailIds || []), changeIds: uniq(o.changeIds || []),
      invoiceIds: invs.map((i) => i.doc_id), signals: sigs, exposure, recoverable: o.recoverable || 0, attempted: o.attempted || 0,
      score: Math.round(o.score ?? Math.max(0, ...invs.map((i) => i.risk))), facts: o.facts || [], actions: o.actions || [], headline: o.headline || "",
    };
    c.severity = SEV(c.score);
    c.key = `${o.type}:${c.vendorIds.join("+")}:${c.emailIds.join("+")}:${[...c.invoiceIds].sort()[0] || ""}`; // stable across re-scoring
    c.sources = uniq(sigs.flatMap((s) => SIGNALS[s.code]?.src || []).concat(c.emailIds.length ? ["IT / Security"] : []));
    invs.forEach((i) => taken.add(i.doc_id));
    cases.push(c);
    return c;
  };
  const paidAmt = (xs) => sum(xs.filter((i) => i.status === "Paid").map((i) => i.amount));
  const runAmt = (xs) => sum(xs.filter((i) => i.status === "Scheduled").map((i) => i.amount));
  const runLabel = runDate ? fmtDate(runDate) : "the next";

  // 1. vendor-level schemes, one case per vendor entity
  const byEntity = groupBy(vendors.filter((v) => !v.synthetic), (v) => v.entity);
  for (const [, ents] of byEntity) {
    const vsigs = ents.flatMap((v) => v.signals);
    const invs = ents.flatMap((v) => invByVendor.get(v.vendor_id) || []);
    const bankInv = invs.filter((i) => i.ownSignals.some((s) => fam(s) === "bank_change" && (s.w === undefined || s.w > 0.1)));
    const empLink = vsigs.filter((s) => fam(s) === "employee_link");
    const crossDup = dupPairs.filter((d) => d.kind === "DUP_CROSS_VENDOR" && ents.some((v) => v.vendor_id === d.duplicate.vendor_id));
    const newV = invs.filter((i) => i.ownSignals.some((s) => s.code === "NEW_VENDOR") && i.ownSignals.some((s) => /^SOD_/.test(s.code) || s.code === "NO_PO" || s.code === "OFF_HOURS"));
    const strongVendor = 1 - vsigs.reduce((p, s) => p * (1 - (s.w ?? SIGNALS[s.code].w)), 1);
    const names = ents.map((v) => `${v.vendor_name} (${v.vendor_id})`).join(" / ");
    if (empLink.length) {
      const empIds = uniq(empLink.map((s) => s.employee).filter(Boolean));
      const e = empIds.map((x) => ctx.employees.find((y) => y.emp_id === x)).filter(Boolean);
      const v = ents.find((x) => x.signals.some((s) => fam(s) === "employee_link"));
      const keyed = uniq(invs.map((i) => i.entered_by).filter(Boolean));
      mk({ type: "shell_vendor", title: `Vendor linked to employee ${e.map((x) => x.name).join(", ")}: possible shell company`, invoices: invs, vendorIds: ents.map((x) => x.vendor_id), employeeIds: empIds,
        score: Math.max(strongVendor * 100, ...invs.map((i) => i.risk)), recoverable: paidAmt(invs),
        headline: `${v.vendor_name} shares ${empLink.length > 1 ? "several identifiers" : "an identifier"} with ${e.map((x) => `${x.name}, ${x.designation || x.department}`).join(" and ")}. It has billed ${money(sum(invs.map((i) => i.amount)), { compact: true })} across ${invs.length} invoices${keyed.length === 1 ? `, all keyed by ${who(keyed[0])}` : ""}.`,
        facts: [`Created ${fmtDate(v.created_on)} by ${whoLong(v.created_by)}`, `${invs.filter((i) => !i.po_number).length} of ${invs.length} invoices have no purchase order`, `${money(paidAmt(invs))} already paid; ${money(runAmt(invs))} in the ${runLabel} payment run`],
        actions: [`Hold every scheduled payment to ${v.vendor_name} (${money(runAmt(invs))})`, "Block the vendor in the master data and stop new invoices", "Refer to Internal Audit and HR. Preserve the ERP logs before anyone speaks to the employee",
          "Remove vendor-creation rights from accounts-payable users (segregation of duties)", `Quantify the ${money(paidAmt(invs))} already paid and start recovery with Legal`] });
      continue;
    }
    if (bankInv.length) {
      const sigs = bankInv.flatMap((i) => i.ownSignals);
      const emailIds = uniq(sigs.map((s) => s.email).filter(Boolean)), changeIds = uniq(sigs.map((s) => s.change).filter(Boolean));
      const g = ctx.changeGroups.find((x) => changeIds.includes(x.id));
      const v = vendorById.get(bankInv[0].vendor_id);
      const viaEmail = emailIds.length > 0;
      mk({ type: "bank_change_fraud", title: viaEmail ? `Bank details of ${v.vendor_name} changed after a spoofed email` : `Unverified bank-detail change for ${v.vendor_name}`,
        invoices: bankInv, vendorIds: [v.vendor_id], emailIds, changeIds: g ? g.ids : changeIds, score: Math.max(...bankInv.map((i) => i.risk)),
        headline: `${money(runAmt(bankInv))} for ${v.vendor_name} is about to go to account ${g?.newAccount || v.bank_account}${g?.newName ? ` in the name of "${g.newName}"` : ""}. The details were changed on ${g ? fmtDate(g.at) : "a recent date"}${viaEmail ? " after an email that fails our checks" : ""}.`,
        facts: g ? [`Changed by ${whoLong(g.changed_by)}${g.approved_by ? `, approved by ${whoLong(g.approved_by)}` : ""}`, `Requested via ${g.via || "unknown channel"}${g.requested_by ? ` from ${g.requested_by}` : ""}`, `Previous account: ${g.oldAccount || "not recorded"}`, `Call-back verification: ${g.verified ? "yes" : "none recorded"}`] : [],
        actions: ["Hold the payment and restore the last verified bank account", "Call the vendor on the number in the master data, never the number in the email", viaEmail ? "Report the spoofed domain to IT and block it at the mail gateway" : "Ask the requester for a signed letter and cancelled cheque",
          "If money has already left, ask your bank to recall it at once and report it (India: 1930 helpline / cybercrime.gov.in)", "Make every bank change need two people and a call-back"] });
      continue;
    }
    const feed = invs.filter((i) => i.ownSignals.some((s) => s.code === "WEIGHT_GAP" || s.code === "GRADE_MISMATCH"));
    if (feed.length) {
      const v = vendorById.get(feed[0].vendor_id);
      const lots = invs.filter((i) => i.description && /kg/.test(i.description)).length || invs.length;
      const over = sum(feed.map((i) => i.overbill || 0)), paidOver = sum(feed.filter((i) => i.status === "Paid").map((i) => i.overbill || 0));
      const runOver = sum(feed.filter((i) => i.status === "Scheduled").map((i) => i.overbill || 0));
      const grade = feed.filter((i) => i.ownSignals.some((s) => s.code === "GRADE_MISMATCH")).length, weight = feed.filter((i) => i.ownSignals.some((s) => s.code === "WEIGHT_GAP")).length;
      mk({ type: "feedstock_overbilling", title: `Feedstock over-billing by ${v.vendor_name}`, invoices: feed, vendorIds: [v.vendor_id], score: Math.max(...feed.map((i) => i.risk)), recoverable: paidOver,
        headline: `${feed.length} of ${lots} lots from ${v.vendor_name} were billed above what the weighbridge and the lab recorded (${grade} with a different battery chemistry, ${weight} with excess weight). Over-billing totals ${money(over)}: ${money(paidOver)} already paid and ${money(runOver)} in the ${runLabel} run.`,
        facts: feed.map((i) => `${i.invoice_no} (${fmtDate(i.invoice_date)}): ${i.ownSignals.filter((s) => s.code === "WEIGHT_GAP" || s.code === "GRADE_MISMATCH").map((s) => s.detail).join("; ")}`),
        actions: ["Hold the scheduled invoice and pay only the weighed quantity at the assayed grade", `Raise a debit note for ${money(paidOver)} already over-paid`, "Review weighbridge tickets, CCTV and sampling records for the affected lots with Operations and Quality",
          "Move the supplier to witnessed weighing and pre-shipment sampling", "Suspend new orders until the supplier audit is closed"] });
      continue;
    }
    if (crossDup.length) {
      const invsD = crossDup.map((d) => d.duplicate);
      mk({ type: "duplicate_vendor", title: `Duplicate vendor record: ${names}`, invoices: [...invsD, ...crossDup.map((d) => d.original)], vendorIds: ents.map((x) => x.vendor_id),
        score: Math.max(...invsD.map((i) => i.risk)), recoverable: paidAmt(invsD),
        headline: `${ents.length} vendor records belong to one supplier, and ${crossDup.length === 1 ? "an invoice was" : `${crossDup.length} invoices were`} paid under both of them.`,
        facts: crossDup.map((d) => `${d.original.invoice_no}: ${money(d.original.amount)} paid as ${d.original.doc_id} (${d.original.vendor_id}) and again as ${d.duplicate.doc_id} (${d.duplicate.vendor_id})`),
        actions: [`Recover ${money(paidAmt(invsD))} paid twice (debit note or adjustment against the next bill)`, "Merge the records and block the duplicate", "De-duplicate the vendor master on PAN/GSTIN and bank account"] });
      continue;
    }
    if (newV.length) {
      const v = vendorById.get(newV[0].vendor_id);
      mk({ type: "new_vendor", title: `New vendor ${v.vendor_name} paid without basic controls`, invoices: newV, vendorIds: [v.vendor_id], score: Math.max(...newV.map((i) => i.risk)),
        headline: `${v.vendor_name} was created on ${fmtDate(v.created_on)} and is already due ${money(runAmt(newV))} in the ${runLabel} run, ${v.gstin ? "" : "with no GSTIN, "}approved by ${who(newV[0].approved_by)}.`,
        facts: newV.map((i) => `${i.invoice_no}: ${money(i.amount)}, ${i.po_number ? `PO ${i.po_number}` : "no PO"}, approved ${i.approved_at ? fmtDate(i.approved_at) + " " + i.approved_at.toISOString().slice(11, 16) : "—"}`),
        actions: ["Hold the payment until GSTIN, PAN and bank account are verified (penny-drop test or cancelled cheque)", "Have someone other than the vendor's creator approve it", "Get a PO and a goods or service receipt before release"] });
      continue;
    }
    if (strongVendor >= 0.5) {
      const v = ents[0];
      mk({ type: "vendor_risk", title: `High-risk vendor profile: ${names}`, invoices: invs.filter((i) => i.status === "Scheduled" || i.tier !== "clear"), vendorIds: ents.map((x) => x.vendor_id), signals: vsigs, score: strongVendor * 100,
        headline: `${v.vendor_name} has ${vsigs.length} vendor-master warning${vsigs.length > 1 ? "s" : ""}.`, facts: vsigs.map((s) => s.detail),
        actions: ["Re-verify the vendor's legal identity and bank account", "Review recent payments to this vendor"] });
    }
  }

  // 2. duplicate invoices
  for (const d of dupPairs) {
    if (taken.has(d.duplicate.doc_id) || d.kind === "DUP_AMOUNT_DATE" && d.duplicate.tier === "clear") continue;
    const i = d.duplicate, o = d.original;
    const paid = i.status === "Paid";
    mk({ type: "duplicate_invoice", title: `Duplicate invoice ${i.invoice_no} from ${i.vendor_name || vendorById.get(i.vendor_id)?.vendor_name}`, invoices: [i, o], recoverable: paid && d.kind !== "DUP_AMOUNT_DATE" ? i.amount : 0, score: i.risk,
      headline: paid ? `${money(i.amount)} was paid twice: ${o.invoice_no} (${o.doc_id}) and ${i.invoice_no} (${i.doc_id}).` : `${i.invoice_no} (${money(i.amount)}) repeats ${o.invoice_no}, which was ${o.status === "Paid" ? `paid on ${fmtDate(o.payment_date)}` : "already entered"}.`,
      facts: [`Original ${o.doc_id}: ${o.invoice_no}, dated ${fmtDate(o.invoice_date)}, keyed by ${who(o.entered_by)}`, `Duplicate ${i.doc_id}: ${i.invoice_no}, dated ${fmtDate(i.invoice_date)}, keyed by ${who(i.entered_by)} on ${fmtDate(i.posting_date)}`],
      actions: paid ? [`Recover ${money(i.amount)} from the vendor (debit note or set-off)`, "Add a hard stop on normalised invoice numbers at entry"] : ["Remove the duplicate from the payment run", "Ask the vendor to confirm it was billed once", "Add a hard stop on normalised invoice numbers at entry"] });
  }

  // 3. split purchases
  for (const g of splitGroups) {
    if (g.invoices.every((i) => taken.has(i.doc_id))) continue;
    const higher = ctx.employees.filter((e) => e.approval_limit >= g.total).sort((a, b) => a.approval_limit - b.approval_limit)[0];
    mk({ type: "split_invoice", title: `Purchase split to stay under ${who(g.approver)}'s approval limit`, invoices: g.invoices, score: Math.max(...g.invoices.map((i) => i.risk)),
      headline: `${g.invoices.length} invoices of about ${money(g.total / g.invoices.length, { compact: true })} each add up to ${money(g.total)}, but each one stayed under ${who(g.approver)}'s ${money(g.limit)} limit.`,
      facts: g.invoices.map((i) => `${i.invoice_no} · ${fmtDate(i.invoice_date)} · ${money(i.amount)} · ${i.description}`),
      actions: [`Have ${higher ? whoLong(higher.user_id) : "the next approver"} review the combined ${money(g.total)} purchase`, `Remind ${who(g.approver)} of the delegation-of-authority policy`, "Add up same-vendor invoices over 7 days when routing approvals"] });
  }

  // 4. single-invoice amount / control problems in the payment run or with strong signals
  for (const i of ctx.invoices) {
    if (taken.has(i.doc_id) || i.tier === "clear") continue;
    const own = i.ownSignals;
    const amountSig = own.filter((s) => fam(s) === "amount"), controlSig = own.filter((s) => fam(s) === "control" && s.code !== "NO_PO");
    if (!amountSig.length && !controlSig.length) continue;
    if (i.status !== "Scheduled" && i.risk < 60) continue;
    const v = vendorById.get(i.vendor_id);
    const isAmount = amountSig.length > 0;
    mk({ type: isAmount ? "amount_error" : "control_breach", title: isAmount ? `Abnormal amount: ${i.invoice_no} from ${v?.vendor_name}` : `Control breach: ${SIGNALS[controlSig[0].code].label.toLowerCase()} (${v?.vendor_name})`, recoverable: isAmount && i.status === "Paid" ? i.poExcess || 0 : 0,
      invoices: [i], score: i.risk, headline: `${i.invoice_no} for ${money(i.amount)}: ${(isAmount ? amountSig : controlSig).map((s) => s.detail).join("; ")}.`, facts: own.map((s) => s.detail),
      actions: isAmount ? ["Hold and confirm the amount with the vendor against the PO", "Correct the invoice or raise a revised PO before payment"] : ["Ask the buyer to explain before release", "Track repeat breaches by requester and approver"] });
  }

  // 5. malicious emails not already attached to a bank-change case
  const casedEmails = new Set(cases.flatMap((c) => c.emailIds));
  for (const m of emails) {
    if (m.tier === "clear" || casedEmails.has(m.email_id)) continue;
    if (m.trusted && m.tier !== "block") continue;
    const exec = m.impersonatesEmployee, ven = m.impersonates;
    const noChange = !m.changeGroups.length;
    mk({ type: "impersonation_email", title: exec ? `CEO-style fraud email impersonating ${exec.name}` : ven ? `Email impersonating ${ven.vendor_name}${noChange ? ": stopped before any change" : ""}` : `Suspicious payment email from ${m.domain}`,
      invoices: [], vendorIds: ven ? [ven.vendor_id] : [], employeeIds: exec ? [exec.emp_id] : [], emailIds: [m.email_id], score: m.score * 100, attempted: m.amount,
      signals: m.flags.map((f) => ({ code: "BEC_EMAIL", detail: f.text, w: f.w })),
      headline: `"${m.subject}" from ${m.from} to ${m.to}${m.amount ? ` asks for ${money(m.amount)}` : ""}. ${noChange ? "No master-data change has been made yet, so HaltPay caught it before any money moved." : ""}`,
      facts: [...m.flags.map((f) => f.text), ...m.cues.map((c) => `${c.label}: "${c.hits.join('", "')}"`)],
      actions: ["Do not act on or reply to this email", exec ? `Confirm with ${exec.name} in person or on a known number` : ven ? `Call ${ven.vendor_name} on the number in the vendor master` : "Verify the sender through a known channel",
        `Block ${m.domain}${m.domain && FREEMAIL.has(m.domain) ? ` sender ${m.from}` : ""} at the mail gateway and warn ${m.to || "the recipients"}`, "Share the indicators with IT Security"] });
  }

  cases.sort((a, b) => b.score - a.score || b.exposure + b.recoverable - (a.exposure + a.recoverable));
  cases.forEach((c, k) => { c.id = `C-${String(k + 1).padStart(2, "0")}`; });
  return cases;
}

const uniqBy = (xs, f) => { const seen = new Set(); return xs.filter((x) => { const k = f(x); if (seen.has(k)) return false; seen.add(k); return true; }); };

// Which checks can run with the data that was supplied
export function checkCoverage(data) {
  const has = (t) => (data[t] || []).length > 0;
  return [
    { name: "Duplicate & re-keyed invoices", needs: ["invoices"], on: has("invoices") },
    { name: "Amount anomalies + AI anomaly model", needs: ["invoices"], on: has("invoices") },
    { name: "Vendor master health (GSTIN checksum, PAN type, duplicates)", needs: ["vendors"], on: has("vendors") },
    { name: "Employee ↔ vendor conflicts (shell companies)", needs: ["vendors", "employees"], on: has("vendors") && has("employees") },
    { name: "Approval limits, split invoices, segregation of duties", needs: ["invoices", "employees"], on: has("invoices") && has("employees") },
    { name: "PO controls (missing, late, over-billed)", needs: ["invoices", "purchase_orders"], on: has("purchase_orders") },
    { name: "Bank-detail change fraud", needs: ["vendor_changes"], on: has("vendor_changes") },
    { name: "Phishing / impersonation emails (language AI)", needs: ["emails"], on: has("emails") },
    { name: "Feedstock weight and chemistry reconciliation", needs: ["goods_receipts"], on: has("goods_receipts") },
  ];
}

// ---------------------------------------------------------------------------------------------
// Learning from investigator feedback: Beta-style update of each signal's weight
// ---------------------------------------------------------------------------------------------
export function learnWeights(cases, decisions, K = 4) {
  const counts = {};
  for (const c of cases) {
    const d = decisions[c.key || c.id];
    if (d !== "confirmed" && d !== "dismissed") continue;
    for (const code of uniq(c.signals.map((s) => s.code))) {
      counts[code] = counts[code] || { c: 0, f: 0 };
      counts[code][d === "confirmed" ? "c" : "f"]++;
    }
  }
  const weights = {}, changes = [];
  for (const [code, { c, f }] of Object.entries(counts)) {
    if (!SIGNALS[code]) continue;
    const w0 = SIGNALS[code].w;
    const w = clamp((w0 * K + c) / (K + c + f), 0.02, 0.98);
    weights[code] = w;
    changes.push({ code, label: SIGNALS[code].label, from: w0, to: w, confirmed: c, dismissed: f });
  }
  return { weights, changes };
}
