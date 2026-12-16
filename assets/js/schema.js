// Canonical data model + automatic column mapping. Any ERP export (SAP, Oracle, Tally, Zoho, Excel)
// can be mapped onto these tables; headers are matched by synonyms and fuzzy similarity.
import { jaroWinkler, normEmail, parseDate, parseNumber, clean } from "./util.js";

export const TABLES = {
  invoices: {
    label: "AP invoices / payment run", dept: "Finance", required: true,
    fields: {
      doc_id: ["document no", "doc no", "voucher no", "entry id", "belnr", "transaction id", "document number", "id"],
      vendor_id: ["vendor code", "supplier id", "supplier code", "vendor no", "vendor number", "lifnr", "party code", "creditor id"],
      vendor_name: ["vendor", "supplier", "supplier name", "party name", "payee", "creditor", "vendor name"],
      invoice_no: ["invoice number", "bill no", "bill number", "supplier invoice", "inv no", "invoice ref", "reference", "xblnr"],
      invoice_date: ["bill date", "document date", "inv date", "invoice dt"],
      posting_date: ["posted on", "entry date", "created at", "posting date", "booked on", "entered on"],
      amount: ["gross amount", "invoice amount", "total amount", "net payable", "amount inr", "value", "invoice value", "total", "amt"],
      po_number: ["po", "purchase order", "po no", "po number", "order no", "ebeln"],
      description: ["narration", "text", "particulars", "memo", "line description", "item description", "remarks"],
      entered_by: ["created by", "posted by", "prepared by", "maker", "entered user", "keyed by"],
      approved_by: ["approver", "authorised by", "authorized by", "checker", "approved user"],
      approved_at: ["approval date", "approved on", "authorised on", "authorized on", "approval time"],
      due_date: ["due on", "net due date", "payment due"],
      status: ["payment status", "state", "invoice status"],
      payment_date: ["paid on", "payment run date", "scheduled date", "pay date", "value date", "payment run"],
      payment_account: ["paid to account", "beneficiary account", "bank account", "remit to account", "payee account"],
    },
  },
  vendors: {
    label: "Vendor master", dept: "Procurement", required: true,
    fields: {
      vendor_id: ["vendor code", "supplier id", "supplier code", "vendor no", "lifnr", "party code", "id"],
      vendor_name: ["vendor", "supplier", "supplier name", "name", "party name", "legal name", "vendor name"],
      gstin: ["gst", "gst no", "gstin uin", "gst number", "gst registration", "tax id", "vat", "vat number"],
      pan: ["pan no", "pan number", "income tax id"],
      address: ["address line", "street", "registered address", "addr", "address1"],
      city: ["town"],
      state_code: ["state", "region"],
      phone: ["mobile", "contact no", "telephone", "tel", "phone number", "contact number"],
      email: ["e mail", "mail", "email id", "email address"],
      bank_account: ["account number", "bank account no", "a c no", "acct", "iban", "account no", "bank account"],
      ifsc: ["ifsc code", "swift", "routing", "sort code", "bank code", "bic"],
      account_name: ["beneficiary name", "account holder", "bank account name", "beneficiary", "account holder name"],
      created_on: ["created date", "creation date", "date created", "onboarded on", "created at"],
      created_by: ["created user", "creator", "entered by", "created by"],
      status: ["active", "blocked", "vendor status"],
    },
  },
  purchase_orders: {
    label: "Purchase orders", dept: "Procurement",
    fields: {
      po_number: ["po", "purchase order", "po no", "order no", "ebeln", "po number"],
      vendor_id: ["vendor code", "supplier id", "supplier code", "vendor no", "lifnr"],
      po_date: ["order date", "document date", "created on", "date"],
      po_amount: ["amount", "value", "total", "order value", "net value", "po value"],
      requested_by: ["requester", "requisitioner", "indenter", "raised by"],
      approved_by: ["approver", "released by", "authorised by"],
      description: ["item", "text", "material", "short text"],
    },
  },
  goods_receipts: {
    label: "Goods receipts (weighbridge + lab)", dept: "Operations",
    fields: {
      grn_no: ["grn", "grn number", "receipt no", "mrn", "goods receipt", "receipt number"],
      vendor_id: ["vendor code", "supplier id", "supplier code", "vendor no", "lifnr"],
      po_number: ["po", "purchase order", "po no", "order no", "ebeln"],
      invoice_no: ["invoice number", "bill no", "supplier invoice", "inv no", "invoice ref"],
      received_on: ["receipt date", "grn date", "date received", "gate in date", "received date"],
      material: ["item", "material description", "description", "material name"],
      declared_grade: ["grade", "declared chemistry", "chemistry", "billed grade", "declared"],
      assay_grade: ["lab grade", "assay chemistry", "lims grade", "tested grade", "assay result", "assay"],
      invoiced_kg: ["invoice qty", "billed kg", "invoice quantity", "billed weight", "invoiced weight"],
      weighbridge_kg: ["net weight", "weighbridge net", "received kg", "actual kg", "weighbridge weight"],
      rate_per_kg: ["rate", "unit price", "price per kg", "rate kg"],
      lab_ref: ["lims ref", "sample id", "lab report", "lims", "lab reference"],
    },
  },
  employees: {
    label: "Employee master", dept: "HR",
    fields: {
      emp_id: ["employee id", "emp code", "staff id", "employee no", "employee number", "personnel no"],
      user_id: ["login", "username", "user", "erp user", "sap user", "user name", "system id"],
      name: ["employee name", "full name", "employee"],
      department: ["dept", "function", "division"],
      designation: ["title", "role", "position", "job title"],
      pan: ["pan no", "pan number"],
      phone: ["mobile", "contact no", "telephone", "phone number"],
      email: ["e mail", "mail", "email id", "work email"],
      address: ["home address", "residential address", "addr"],
      bank_account: ["salary account", "account number", "bank account no", "account no"],
      ifsc: ["ifsc code", "bank code"],
      approval_limit: ["limit", "authority limit", "doa limit", "approval authority", "delegation limit"],
      joined_on: ["date of joining", "doj", "joining date"],
    },
  },
  vendor_changes: {
    label: "Vendor change log", dept: "Procurement",
    fields: {
      change_id: ["id", "change no", "change number"],
      vendor_id: ["vendor code", "supplier id", "vendor no", "lifnr", "object id"],
      changed_at: ["date", "timestamp", "change date", "changed on", "date time"],
      field: ["field name", "attribute", "changed field", "fname"],
      old_value: ["old", "from", "previous value", "value old"],
      new_value: ["new", "to", "value new"],
      requested_via: ["channel", "source", "request channel", "via"],
      requested_by: ["requester", "request from", "requested by email"],
      changed_by: ["user", "changed user", "username"],
      approved_by: ["approver", "verified by"],
      callback_verified: ["verified", "callback", "verification", "call back"],
      reference: ["ref", "ticket", "email ref", "request ref"],
    },
  },
  emails: {
    label: "AP inbox (emails)", dept: "IT / Security",
    fields: {
      email_id: ["id", "message id", "msg id"],
      received_at: ["date", "received", "sent", "timestamp", "received date"],
      from_name: ["sender name", "display name"],
      from_address: ["from", "sender", "from email", "sender email"],
      reply_to: ["reply to", "replyto"],
      to: ["recipient", "to address"],
      subject: ["title", "topic"],
      body: ["content", "text", "message", "body text"],
      attachments: ["attachment", "files"],
    },
  },
};

const normHeader = (h) => String(h || "").toLowerCase().replace(/[_\-/.()#:]+/g, " ").replace(/[^a-z0-9 ]/g, "").replace(/\s+/g, " ").trim();

function headerScore(header, field, synonyms) {
  const h = normHeader(header);
  if (!h) return 0;
  const cands = [field.replace(/_/g, " "), ...synonyms];
  let best = 0;
  for (const c of cands) {
    if (h === c) return 1;
    const hc = h.replace(/ /g, ""), cc = c.replace(/ /g, "");
    if (hc === cc) return 0.99;
    if (h.split(" ").length > 1 && c.length > 3 && (` ${h} `.includes(` ${c} `))) best = Math.max(best, 0.86);
    best = Math.max(best, jaroWinkler(hc, cc) * 0.95);
  }
  return best;
}

// Greedy one-to-one assignment of headers to canonical fields.
export function autoMap(table, headers) {
  const spec = TABLES[table].fields, pairs = [];
  for (const [field, syn] of Object.entries(spec)) for (const h of headers) pairs.push([headerScore(h, field, syn), field, h]);
  pairs.sort((a, b) => b[0] - a[0]);
  const mapping = {}, used = new Set();
  for (const [score, field, h] of pairs) {
    if (score < 0.86 || mapping[field] || used.has(h)) continue;
    mapping[field] = h; used.add(h);
  }
  return mapping;
}

// Guess which table an uploaded sheet is, from its headers and file name.
export function detectTable(headers, filename = "") {
  const f = filename.toLowerCase();
  const hint = /email|inbox|mail|\.eml/.test(f) ? "emails" : /receipt|grn|weigh|lims|assay/.test(f) ? "goods_receipts" : /change|audit|log|history/.test(f) ? "vendor_changes" : /employee|hr|staff|people/.test(f) ? "employees"
    : /purchase|po[_\- ]|orders/.test(f) ? "purchase_orders" : /vendor|supplier|creditor/.test(f) ? "vendors" : /invoice|ap|payable|payment|ledger|bill/.test(f) ? "invoices" : "";
  let best = ["", 0];
  for (const t of Object.keys(TABLES)) {
    const m = autoMap(t, headers);
    const fields = Object.keys(TABLES[t].fields).length;
    const score = Object.keys(m).length / fields + (t === hint ? 0.35 : 0);
    if (score > best[1]) best = [t, score];
  }
  return best[0];
}

// Convert raw rows (header -> string) into canonical, typed records.
export function normalizeRows(table, rows, mapping) {
  const out = [];
  for (const r of rows) {
    const o = {};
    for (const field of Object.keys(TABLES[table].fields)) {
      const raw = mapping[field] ? r[mapping[field]] : "";
      o[field] = field === "body" ? String(raw ?? "").replace(/\r\n/g, "\n").trim() : clean(raw); // keep the email's line breaks
    }
    out.push(o);
  }
  return out.map((o, i) => typeRecord(table, o, i));
}

const user = (s) => clean(s).toLowerCase();
function typeRecord(table, o, i) {
  switch (table) {
    case "invoices":
      return { ...o, doc_id: o.doc_id || `ROW${i + 1}`, amount: parseNumber(o.amount) ?? 0, invoice_date: parseDate(o.invoice_date), posting_date: parseDate(o.posting_date),
        approved_at: parseDate(o.approved_at), due_date: parseDate(o.due_date), payment_date: parseDate(o.payment_date), entered_by: user(o.entered_by), approved_by: user(o.approved_by),
        status: normStatus(o.status, o.payment_date) };
    case "vendors":
      return { ...o, vendor_id: o.vendor_id || o.vendor_name, created_on: parseDate(o.created_on), created_by: user(o.created_by), email: normEmail(o.email) || o.email };
    case "purchase_orders":
      return { ...o, po_date: parseDate(o.po_date), po_amount: parseNumber(o.po_amount), requested_by: user(o.requested_by), approved_by: user(o.approved_by) };
    case "goods_receipts":
      return { ...o, received_on: parseDate(o.received_on), invoiced_kg: parseNumber(o.invoiced_kg), weighbridge_kg: parseNumber(o.weighbridge_kg), rate_per_kg: parseNumber(o.rate_per_kg),
        declared_grade: clean(o.declared_grade).toUpperCase(), assay_grade: clean(o.assay_grade).toUpperCase() };
    case "employees":
      return { ...o, emp_id: o.emp_id || `EMP${i + 1}`, user_id: user(o.user_id), approval_limit: parseNumber(o.approval_limit), joined_on: parseDate(o.joined_on) };
    case "vendor_changes":
      return { ...o, change_id: o.change_id || `CH${i + 1}`, changed_at: parseDate(o.changed_at), changed_by: user(o.changed_by), approved_by: user(o.approved_by) };
    case "emails":
      return { ...o, email_id: o.email_id || `MAIL${i + 1}`, received_at: parseDate(o.received_at), body: String(o.body || "").replace(/\\n/g, "\n") };
    default:
      return o;
  }
}

function normStatus(s, payDate) {
  const x = String(s || "").toLowerCase();
  if (/sched|proposed|due for payment|in run|selected/.test(x)) return "Scheduled";
  if (/paid|cleared|settled|complete/.test(x)) return "Paid";
  if (/pend|await|park|hold/.test(x)) return "Pending approval";
  if (/open|approved|posted|unpaid/.test(x)) return "Open";
  return payDate ? "Paid" : "Open";
}

// Parse one .eml / plain-text email file into an email record.
export function parseEml(text, name = "") {
  const [head, ...rest] = String(text).replace(/\r\n/g, "\n").split(/\n\n/);
  const hdr = {};
  head.replace(/\n[ \t]+/g, " ").split("\n").forEach((line) => { const m = line.match(/^([\w-]+):\s*(.*)$/); if (m) hdr[m[1].toLowerCase()] = m[2]; });
  const from = hdr.from || "";
  const fromName = (from.match(/^"?([^"<]+?)"?\s*</) || [])[1] || "";
  let body = rest.join("\n\n");
  if (/content-transfer-encoding:\s*quoted-printable/i.test(text)) body = body.replace(/=\n/g, "").replace(/=([0-9A-F]{2})/g, (_, h) => String.fromCharCode(parseInt(h, 16)));
  body = body.replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ");
  return { email_id: name.replace(/\.[^.]+$/, "") || hdr["message-id"] || "", received_at: parseDate(hdr.date ? new Date(hdr.date).toISOString() : ""), from_name: clean(fromName),
    from_address: normEmail(from), reply_to: normEmail(hdr["reply-to"] || ""), to: hdr.to || "", subject: hdr.subject || "", body: body.trim(), attachments: "" };
}
