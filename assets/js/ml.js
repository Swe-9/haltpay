// Machine-learning and statistics primitives that run in the browser with no dependencies:
//  - Isolation Forest (unsupervised anomaly detection over invoice features)
//  - Multinomial Naive Bayes text classifier for payment-fraud emails, trained on an embedded corpus
//  - Benford first-digit test and binomial tail probabilities
import { rng } from "./util.js";

// ---------------------------------------------------------------------------------------------
// Isolation Forest (Liu, Ting & Zhou, 2008)
// ---------------------------------------------------------------------------------------------
const cFactor = (n) => (n > 2 ? 2 * (Math.log(n - 1) + 0.5772156649) - (2 * (n - 1)) / n : n === 2 ? 1 : 0);

export class IsolationForest {
  constructor({ trees = 120, sample = 256, seed = 7 } = {}) {
    Object.assign(this, { nTrees: trees, sample, seed, trees: [] });
  }
  fit(X) {
    const rand = rng(this.seed);
    this.psi = Math.min(this.sample, X.length);
    const limit = Math.ceil(Math.log2(Math.max(this.psi, 2)));
    const build = (rows, depth) => {
      if (depth >= limit || rows.length <= 1) return { size: rows.length };
      const dims = [];
      for (let f = 0; f < rows[0].length; f++) {
        let lo = Infinity, hi = -Infinity;
        for (const r of rows) { if (r[f] < lo) lo = r[f]; if (r[f] > hi) hi = r[f]; }
        if (hi > lo) dims.push([f, lo, hi]);
      }
      if (!dims.length) return { size: rows.length };
      const [f, lo, hi] = dims[Math.floor(rand() * dims.length)];
      const split = lo + rand() * (hi - lo);
      const left = [], right = [];
      for (const r of rows) (r[f] < split ? left : right).push(r);
      return { f, split, left: build(left, depth + 1), right: build(right, depth + 1) };
    };
    this.trees = [];
    for (let t = 0; t < this.nTrees; t++) {
      const idx = new Set();
      while (idx.size < this.psi) idx.add(Math.floor(rand() * X.length));
      this.trees.push(build([...idx].map((i) => X[i]), 0));
    }
    return this;
  }
  score(x) {
    let total = 0;
    for (const tree of this.trees) {
      let node = tree, depth = 0;
      while (node.f !== undefined) { node = x[node.f] < node.split ? node.left : node.right; depth++; }
      total += depth + cFactor(node.size);
    }
    return 2 ** (-(total / this.trees.length) / cFactor(this.psi));
  }
}

// Per-feature robust z-scores to explain *why* a row is anomalous.
export function featureStats(X) {
  const d = X[0]?.length || 0, stats = [];
  for (let f = 0; f < d; f++) {
    const col = X.map((r) => r[f]).sort((a, b) => a - b);
    const med = col[col.length >> 1];
    const mad = col.map((v) => Math.abs(v - med)).sort((a, b) => a - b)[col.length >> 1] || 0;
    const std = Math.sqrt(col.reduce((s, v) => s + (v - med) ** 2, 0) / col.length) || 1;
    stats.push({ med, scale: mad > 0 ? 1.4826 * mad : std });
  }
  return stats;
}

// ---------------------------------------------------------------------------------------------
// Naive Bayes text classifier: "payment fraud / impersonation" vs "normal business email".
// Training set: labelled examples of payment-fraud and routine supplier emails.
// ---------------------------------------------------------------------------------------------
const FRAUD = [
  "please update our bank details with immediate effect and release all pending payments to the new account",
  "our account has been frozen due to audit kindly remit the payment to the account mentioned below",
  "urgent change of beneficiary account please do not use the old bank account any more",
  "keep this confidential i am in a meeting and cannot talk process the transfer today",
  "i need you to make an urgent wire transfer for a confidential acquisition reply once done",
  "do not call our office the phone lines are down send confirmation to this email",
  "we have changed our banking partner kindly remit outstanding amount to new account within 24 hours",
  "ignore the previous bank details all future payments must go to the account below",
  "kindly treat as top priority and process payment before end of day to avoid penalty",
  "this is the ceo i need a favour buy gift cards and send me the codes quickly",
  "the director has approved this payment please process immediately and keep it between us",
  "attached is the revised bank letter please update vendor master and confirm by email only",
  "your services will be suspended if payment is not received to our new account today",
  "due to a technical issue with our bank please hold payments to the old account and use this one",
  "can you handle a quick task for me i am travelling and only reachable by email",
  "new account name is different because of a change in our group company please process anyway",
  "kindly share the payment confirmation screenshot once the funds are transferred to the new account",
  "the invoice is overdue and our bank account has changed please wire the full amount urgently",
  "advance payment required urgently to secure the deal do not discuss with anyone else",
  "please process this out of cycle payment right away the approvals will follow later",
  "our regular account is under maintenance transfer to the alternate account provided",
  "i am in a board meeting and can't take calls process the advance now and keep it confidential",
  "update the remittance details for all open invoices and pay before friday's payment run",
  "send the payment to this account instead legal action will follow if you delay",
];
const NORMAL = [
  "please find attached our statement of account kindly confirm the balance at your earliest convenience",
  "we acknowledge receipt of your purchase order and will dispatch the material next week",
  "gentle reminder that the invoice falls due this month as per agreed payment terms bank details unchanged",
  "sharing the revised price list effective next quarter existing orders will be supplied at old rates",
  "the quarterly maintenance window is planned for saturday evening users cannot post documents",
  "please share the sales register so that the gst return can be filed before the due date",
  "attached are the freight invoices with signed lorry receipts kindly process as per terms",
  "our quotation for the pump overhaul is attached work can be completed during the shutdown",
  "minutes of the vendor review meeting are attached please send your comments by friday",
  "test certificates for the supplied lot are attached for your quality records",
  "please confirm the delivery schedule for next month so we can plan vehicles",
  "the year end close calendar is attached make sure every invoice has po grn and approvals",
  "we have moved our banking please verify this change by calling our finance head on the number in your records",
  "kindly arrange the gate pass for our service engineer visiting on monday",
  "thank you for the payment received yesterday we have updated our ledger accordingly",
  "please find our credit note for the rejected material against last month's invoice",
  "requesting a copy of the tds certificate for the last quarter for our records",
  "our rates will be revised from january as per the minimum wages notification working sheet attached",
  "the audit team will visit your plant next week to review the calibration records",
  "please share your feedback on the trial samples so we can start bulk production",
  "the annual rate contract is attached for signature please return a scanned copy",
  "canteen bill for the month is attached along with the meal count",
  "kindly update the contact person for our account the new sales manager is copied here",
  "invoice copy resent as requested the original was couriered last week",
];
const tokenize = (t) => {
  const w = String(t).toLowerCase().replace(/[^a-z0-9' ]+/g, " ").split(/\s+/).filter((x) => x.length > 1 && !STOP.has(x));
  const out = [...w];
  for (let i = 0; i < w.length - 1; i++) out.push(`${w[i]}_${w[i + 1]}`);
  return out;
};
const STOP = new Set("the a an and or of to in for on at by is are be as it this that with from our your we you i me my us all any has have will can please kindly dear sir madam regards".split(" "));

export class NaiveBayes {
  constructor() { this.counts = { 1: new Map(), 0: new Map() }; this.totals = { 1: 0, 0: 0 }; this.docs = { 1: 0, 0: 0 }; this.vocab = new Set(); }
  learn(text, label) {
    this.docs[label]++;
    for (const t of tokenize(text)) {
      this.counts[label].set(t, (this.counts[label].get(t) || 0) + 1);
      this.totals[label]++;
      this.vocab.add(t);
    }
  }
  // returns P(fraud | text) and the tokens that pushed hardest towards fraud
  predict(text) {
    const toks = tokenize(text), V = this.vocab.size;
    let lp1 = Math.log(this.docs[1] / (this.docs[1] + this.docs[0])), lp0 = Math.log(this.docs[0] / (this.docs[1] + this.docs[0]));
    const contrib = [];
    for (const t of toks) {
      if (!this.vocab.has(t)) continue;
      const a = Math.log(((this.counts[1].get(t) || 0) + 1) / (this.totals[1] + V));
      const b = Math.log(((this.counts[0].get(t) || 0) + 1) / (this.totals[0] + V));
      lp1 += a; lp0 += b;
      contrib.push([t, a - b]);
    }
    const p = 1 / (1 + Math.exp(lp0 - lp1));
    const top = [...new Set(contrib.filter((c) => c[1] > 0.4).sort((x, y) => y[1] - x[1]).map((c) => c[0].replace(/_/g, " ")))];
    return { p, top: top.filter((t) => !top.some((o) => o !== t && o.includes(t) && o.includes(" "))).slice(0, 6) }; // prefer "new account" over "account"
  }
}

let MODEL = null;
export function emailModel() {
  if (!MODEL) {
    MODEL = new NaiveBayes();
    FRAUD.forEach((t) => MODEL.learn(t, 1));
    NORMAL.forEach((t) => MODEL.learn(t, 0));
  }
  return MODEL;
}
export const corpusSize = () => FRAUD.length + NORMAL.length;

// ---------------------------------------------------------------------------------------------
// Digit and frequency statistics
// ---------------------------------------------------------------------------------------------
export const BENFORD = [0, ...Array.from({ length: 9 }, (_, i) => Math.log10(1 + 1 / (i + 1)))];
export const firstDigit = (x) => { const s = String(Math.abs(Math.floor(x))).replace(/^0+/, ""); return s ? Number(s[0]) : 0; };

export function benford(amounts) {
  const xs = amounts.filter((a) => a >= 10);
  const counts = Array(10).fill(0);
  for (const a of xs) counts[firstDigit(a)]++;
  const n = xs.length;
  const obs = counts.map((c) => (n ? c / n : 0));
  let madv = 0, chi = 0;
  for (let d = 1; d <= 9; d++) { madv += Math.abs(obs[d] - BENFORD[d]); chi += n ? (counts[d] - n * BENFORD[d]) ** 2 / (n * BENFORD[d]) : 0; }
  madv /= 9;
  // Nigrini first-digit MAD bands
  const conformity = madv <= 0.006 ? "close" : madv <= 0.012 ? "acceptable" : madv <= 0.015 ? "marginal" : "nonconforming";
  return { n, counts, obs, mad: madv, chi2: chi, conformity };
}

const lnFact = (() => { const c = [0]; return (n) => { for (let i = c.length; i <= n; i++) c[i] = c[i - 1] + Math.log(i); return c[n]; }; })();
// P(X >= k) for X ~ Binomial(n, p)
export function binomTail(k, n, p) {
  if (k <= 0) return 1;
  if (p <= 0) return 0;
  let s = 0;
  for (let i = k; i <= n; i++) s += Math.exp(lnFact(n) - lnFact(i) - lnFact(n - i) + i * Math.log(p) + (n - i) * Math.log(1 - p));
  return Math.min(1, s);
}
