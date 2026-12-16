// Link map: vendors, employees, shared identifiers (PAN, bank account, phone, address) and emails as a graph.
// Small deterministic force-directed layout rendered as SVG; no external libraries.
import { addressKey, emailDomain, esc, money, normAccount, normPhone, parseGSTIN, parsePAN, rng } from "./util.js";

const pan = (v) => (parsePAN(v.pan) || (parseGSTIN(v.gstin)?.format ? parsePAN(parseGSTIN(v.gstin).pan) : null))?.pan || "";
const pin = (s) => (String(s || "").match(/\b\d{6}\b/) || [])[0] || "";

// scope: "suspicious" (flagged clusters) | "case" (one case) | "all" (every shared identifier)
export function buildGraph(A, { scope = "suspicious", caseObj = null } = {}) {
  const nodes = new Map(), edges = [];
  const node = (id, o) => { if (!nodes.has(id)) nodes.set(id, { id, ...o }); return nodes.get(id); };
  const edge = (a, b, label, kind = "link") => { if (a !== b && !edges.some((e) => (e.a === a && e.b === b) || (e.a === b && e.b === a))) edges.push({ a, b, label, kind }); };

  // identifier index across vendors and employees
  const attrs = new Map();
  const put = (key, label, kind, owner) => { if (!key) return; if (!attrs.has(key)) attrs.set(key, { label, kind, owners: [] }); attrs.get(key).owners.push(owner); };
  for (const v of A.vendors) {
    if (v.synthetic) continue;
    const o = `v:${v.vendor_id}`;
    put(pan(v) && `pan:${pan(v)}`, `PAN ${pan(v)}`, "pan", o);
    put(normAccount(v.bank_account).length >= 6 && `bank:${normAccount(v.bank_account)}`, `A/c ${v.bank_account}`, "bank", o);
    put(normPhone(v.phone).length >= 10 && `phone:${normPhone(v.phone)}`, `Phone ${normPhone(v.phone)}`, "phone", o);
    if (pin(v.address)) put(`addr:${addressKey(v.address).slice(0, 22)}`, v.address, "address", o);
  }
  for (const e of A.employees) {
    const o = `e:${e.emp_id}`;
    put(parsePAN(e.pan) && `pan:${parsePAN(e.pan).pan}`, `PAN ${parsePAN(e.pan)?.pan}`, "pan", o);
    put(normAccount(e.bank_account).length >= 6 && `bank:${normAccount(e.bank_account)}`, `A/c ${e.bank_account}`, "bank", o);
    put(normPhone(e.phone).length >= 10 && `phone:${normPhone(e.phone)}`, `Phone ${normPhone(e.phone)}`, "phone", o);
    if (pin(e.address)) put(`addr:${addressKey(e.address).slice(0, 22)}`, e.address, "address", o);
  }
  // connect near-identical addresses that were written differently
  for (const v of A.vendors) for (const s of v.signals || []) if (s.code === "EMP_ADDRESS" && s.employee) {
    const k = `addrmatch:${v.vendor_id}:${s.employee}`;
    attrs.set(k, { label: "Same address", kind: "address", owners: [`v:${v.vendor_id}`, `e:${s.employee}`] });
  }

  const vendorById = new Map(A.vendors.map((v) => [v.vendor_id, v]));
  const empById = new Map(A.employees.map((e) => [e.emp_id, e]));
  const addOwner = (o) => {
    if (o.startsWith("v:")) {
      const v = vendorById.get(o.slice(2));
      return node(o, { type: "vendor", label: v.vendor_name, sub: `${v.vendor_id} · ${money(v.spend || 0, { compact: true })}`, risk: v.risk || 0, tier: v.tier, ref: v.vendor_id });
    }
    const e = empById.get(o.slice(2));
    return node(o, { type: "employee", label: e.name, sub: `${e.emp_id} · ${e.designation || e.department}`, ref: e.emp_id });
  };

  let focusVendors = null;
  if (scope === "case" && caseObj) focusVendors = new Set(caseObj.vendorIds);
  else if (scope === "suspicious") focusVendors = new Set(A.vendors.filter((v) => !v.synthetic && (v.tier !== "clear" || (v.signals || []).length)).map((v) => v.vendor_id));

  for (const [key, a] of attrs) {
    const owners = [...new Set(a.owners)];
    if (owners.length < 2) continue;
    if (focusVendors && !owners.some((o) => o.startsWith("v:") && focusVendors.has(o.slice(2)))) continue;
    if (scope !== "all" && owners.every((o) => o.startsWith("e:"))) continue; // two employees sharing a flat is not our business
    const an = node(`a:${key}`, { type: "attr", kind: a.kind, label: a.label });
    for (const o of owners) { addOwner(o); edge(an.id, o, a.kind === "pan" ? "same PAN" : a.kind === "bank" ? "same bank account" : a.kind === "phone" ? "same phone" : "same address", a.kind); }
  }
  // focus vendors always shown, even if isolated
  if (focusVendors) for (const vid of focusVendors) if (vendorById.has(vid)) addOwner(`v:${vid}`);

  // emails: impersonation and bank-change requests
  const emailScope = scope === "case" && caseObj ? new Set(caseObj.emailIds) : null;
  for (const m of A.emails) {
    if (m.tier === "clear" && !(emailScope && emailScope.has(m.email_id))) continue;
    if (emailScope && !emailScope.has(m.email_id)) continue;
    const en = node(`m:${m.email_id}`, { type: "email", label: m.from, sub: m.subject, risk: Math.round(m.score * 100), ref: m.email_id });
    if (m.vendor) { addOwner(`v:${m.vendor.vendor_id}`); edge(en.id, `v:${m.vendor.vendor_id}`, m.trusted ? "sent by" : "impersonates", "email"); }
    if (m.impersonatesEmployee) { addOwner(`e:${m.impersonatesEmployee.emp_id}`); edge(en.id, `e:${m.impersonatesEmployee.emp_id}`, "impersonates", "email"); }
    for (const g of m.changeGroups) { addOwner(`v:${g.vendor_id}`); edge(en.id, `v:${g.vendor_id}`, "triggered bank change", "email"); }
  }
  // people named in the case that have no identifier edge yet
  if (scope === "case" && caseObj) for (const eid of caseObj.employeeIds) if (empById.has(eid)) addOwner(`e:${eid}`);
  return layout({ nodes: [...nodes.values()], edges: edges.filter((e) => nodes.has(e.a) && nodes.has(e.b)) });
}

function layout(g, W = 900, H = 560) {
  const R = rng(5), n = g.nodes.length;
  g.nodes.forEach((p, i) => { const a = (i / Math.max(n, 1)) * Math.PI * 2; p.x = W / 2 + Math.cos(a) * W * 0.3 + R() * 20; p.y = H / 2 + Math.sin(a) * H * 0.3 + R() * 20; p.vx = 0; p.vy = 0; });
  const idx = new Map(g.nodes.map((p, i) => [p.id, i]));
  const deg = new Map();
  for (const e of g.edges) { deg.set(e.a, (deg.get(e.a) || 0) + 1); deg.set(e.b, (deg.get(e.b) || 0) + 1); }
  const k = Math.sqrt((W * H) / Math.max(n, 1)) * 0.55;
  for (let it = 0; it < 320; it++) {
    const t = 1 - it / 320;
    for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
      const a = g.nodes[i], b = g.nodes[j];
      let dx = a.x - b.x, dy = a.y - b.y, d2 = dx * dx + dy * dy || 0.01;
      const f = (k * k) / d2 * 0.9;
      const d = Math.sqrt(d2); dx /= d; dy /= d;
      a.vx += dx * f; a.vy += dy * f; b.vx -= dx * f; b.vy -= dy * f;
    }
    for (const e of g.edges) {
      const a = g.nodes[idx.get(e.a)], b = g.nodes[idx.get(e.b)];
      const dx = b.x - a.x, dy = b.y - a.y, d = Math.sqrt(dx * dx + dy * dy) || 0.01;
      const f = ((d - k * 0.75) / d) * 0.06;
      a.vx += dx * f; a.vy += dy * f; b.vx -= dx * f; b.vy -= dy * f;
    }
    for (const p of g.nodes) {
      p.vx += (W / 2 - p.x) * (deg.get(p.id) ? 0.004 : 0.012);
      p.vy += (H / 2 - p.y) * (deg.get(p.id) ? 0.004 : 0.012);
      const sp = Math.sqrt(p.vx * p.vx + p.vy * p.vy), cap = 18 * t + 1;
      if (sp > cap) { p.vx *= cap / sp; p.vy *= cap / sp; }
      p.x = Math.max(70, Math.min(W - 70, p.x + p.vx)); p.y = Math.max(40, Math.min(H - 40, p.y + p.vy));
      p.vx *= 0.6; p.vy *= 0.6;
    }
  }
  return { ...g, W, H };
}

const color = (p) => (p.type === "employee" ? "#6d28d9" : p.type === "email" ? (p.risk >= 70 ? "#b42318" : "#e08a2d")
  : p.type === "attr" ? "#94a3b8" : p.tier === "block" ? "#b42318" : p.tier === "review" ? "#e08a2d" : "#2f9e6e");
const ICON = { pan: "PAN", bank: "A/C", phone: "TEL", address: "ADR" };
const initials = (s) => String(s || "").split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0].toUpperCase()).join("");

export function renderGraph(g, { compact = false } = {}) {
  if (!g.nodes.length) return `<div class="empty">No shared identifiers or linked emails to show.</div>`;
  const pos = new Map(g.nodes.map((p) => [p.id, p]));
  const edges = g.edges.map((e) => {
    const a = pos.get(e.a), b = pos.get(e.b);
    const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
    return `<g class="edge ${e.kind}" data-a="${esc(e.a)}" data-b="${esc(e.b)}"><line x1="${a.x.toFixed(1)}" y1="${a.y.toFixed(1)}" x2="${b.x.toFixed(1)}" y2="${b.y.toFixed(1)}"/>${compact ? "" : `<text x="${mx.toFixed(1)}" y="${(my - 4).toFixed(1)}">${esc(e.label)}</text>`}</g>`;
  }).join("");
  // three layers: edges, then labels, then node shapes on top so every shape stays clickable
  const labels = [], shapes = [];
  for (const p of g.nodes) {
    const c = color(p), x = p.x.toFixed(1), y = p.y.toFixed(1);
    const label = esc(p.label.length > 30 ? `${p.label.slice(0, 28)}…` : p.label);
    let shape;
    if (p.type === "attr") shape = `<rect x="${x - 14}" y="${y - 14}" width="28" height="28" rx="4" transform="rotate(45 ${x} ${y})" fill="#fff" stroke="${c}" stroke-width="1.5"/><text class="ico" x="${x}" y="${(+y + 3.5).toFixed(1)}">${ICON[p.kind] || ""}</text>`;
    else if (p.type === "employee") shape = `<circle cx="${x}" cy="${y}" r="17" fill="${c}"/><text class="ico w" x="${x}" y="${(+y + 4).toFixed(1)}">${esc(initials(p.label))}</text>`;
    else if (p.type === "email") shape = `<rect x="${x - 17}" y="${y - 12}" width="34" height="24" rx="4" fill="${c}"/><path d="M${x - 17} ${y - 10} L${x} ${+y + 3} L${+x + 17} ${y - 10}" fill="none" stroke="#fff" stroke-width="2"/>`;
    else shape = `<rect x="${x - 19}" y="${y - 19}" width="38" height="38" rx="9" fill="${c}"/><text class="ico w" x="${x}" y="${(+y + 5).toFixed(1)}">${p.risk ?? ""}</text>`;
    const sub = !compact && p.sub ? `<text class="sub" x="${x}" y="${(+y + (p.type === "attr" ? 34 : 44)).toFixed(1)}">${esc(p.sub.length > 38 ? p.sub.slice(0, 36) + "…" : p.sub)}</text>` : "";
    const at = `data-node="${esc(p.id)}" data-ox="${x}" data-oy="${y}"`;
    if (!(compact && p.type === "attr")) labels.push(`<g class="nlabel" ${at}><text class="lbl" x="${x}" y="${(+y + (p.type === "attr" ? 24 : 32)).toFixed(1)}">${label}</text>${sub}</g>`);
    shapes.push(`<g class="node ${p.type}" ${at} data-x="${x}" data-y="${y}" tabindex="0" role="button" aria-label="${esc(p.label)}${p.sub ? `, ${esc(p.sub)}` : ""}" data-tip="${esc(p.label)}${p.sub ? `\n${esc(p.sub)}` : ""}">${shape}</g>`);
  }
  const nodes = labels.join("") + shapes.join("");
  // fit the view to the nodes so small clusters are readable
  const xs = g.nodes.map((p) => p.x), ys = g.nodes.map((p) => p.y);
  let x0 = Math.min(...xs) - 110, x1 = Math.max(...xs) + 110, y0 = Math.min(...ys) - 50, y1 = Math.max(...ys) + 70;
  const minW = 520, minH = 300;
  if (x1 - x0 < minW) { const c = (x0 + x1) / 2; x0 = c - minW / 2; x1 = c + minW / 2; }
  if (y1 - y0 < minH) { const c = (y0 + y1) / 2; y0 = c - minH / 2; y1 = c + minH / 2; }
  return `<svg class="graph" viewBox="${x0.toFixed(0)} ${y0.toFixed(0)} ${(x1 - x0).toFixed(0)} ${(y1 - y0).toFixed(0)}" role="group" aria-label="Entity links between suppliers, employees, shared identifiers and emails">${edges}${nodes}</svg>`;
}

export function nodeDetail(A, id) {
  const [t, ref] = [id.slice(0, 1), id.slice(2)];
  if (t === "v") return { kind: "vendor", obj: A.vendors.find((v) => v.vendor_id === ref) };
  if (t === "e") return { kind: "employee", obj: A.employees.find((e) => e.emp_id === ref) };
  if (t === "m") return { kind: "email", obj: A.emails.find((m) => m.email_id === ref) };
  return { kind: "attr", obj: { key: ref } };
}

// Drag nodes to rearrange the map; hovering or focusing a node fades everything it is not linked to.
export function initGraphInteraction() {
  let drag = null, suppressClick = false;
  const svgPoint = (svg, e) => { const p = svg.createSVGPoint(); p.x = e.clientX; p.y = e.clientY; return p.matrixTransform(svg.getScreenCTM().inverse()); };
  const sel = (id) => CSS.escape(id);
  const moveTo = (svg, id, x, y) => {
    for (const g of svg.querySelectorAll(`[data-node="${sel(id)}"]`)) g.setAttribute("transform", `translate(${(x - +g.dataset.ox).toFixed(1)} ${(y - +g.dataset.oy).toFixed(1)})`);
    for (const ed of svg.querySelectorAll(`.edge[data-a="${sel(id)}"], .edge[data-b="${sel(id)}"]`)) {
      const l = ed.querySelector("line"), end = ed.dataset.a === id ? 1 : 2;
      l.setAttribute(`x${end}`, x.toFixed(1)); l.setAttribute(`y${end}`, y.toFixed(1));
      const t = ed.querySelector("text");
      if (t) { t.setAttribute("x", ((+l.getAttribute("x1") + +l.getAttribute("x2")) / 2).toFixed(1)); t.setAttribute("y", ((+l.getAttribute("y1") + +l.getAttribute("y2")) / 2 - 4).toFixed(1)); }
    }
  };
  const clear = (svg) => { svg.classList.remove("focusing"); svg.querySelectorAll(".hl").forEach((n) => n.classList.remove("hl")); };
  const trace = (svg, id) => {
    clear(svg);
    const near = new Set([id]);
    for (const ed of svg.querySelectorAll(".edge")) if (ed.dataset.a === id || ed.dataset.b === id) { ed.classList.add("hl"); near.add(ed.dataset.a); near.add(ed.dataset.b); }
    for (const g of svg.querySelectorAll("[data-node]")) if (near.has(g.dataset.node)) g.classList.add("hl");
    svg.classList.add("focusing");
  };
  document.addEventListener("pointerdown", (e) => {
    const n = e.target.closest?.("svg.graph .node");
    if (!n || e.button !== 0) return;
    const svg = n.ownerSVGElement, p = svgPoint(svg, e);
    drag = { svg, n, id: n.dataset.node, sx: p.x, sy: p.y, x: +n.dataset.x, y: +n.dataset.y, moved: false };
  });
  document.addEventListener("pointermove", (e) => {
    if (!drag) return;
    const p = svgPoint(drag.svg, e), dx = p.x - drag.sx, dy = p.y - drag.sy;
    if (!drag.moved && Math.hypot(dx, dy) < 4) return;
    if (!drag.moved) { drag.moved = true; drag.svg.classList.add("dragging"); try { drag.n.setPointerCapture(e.pointerId); } catch { /* pointer already released */ } }
    const x = drag.x + dx, y = drag.y + dy;
    moveTo(drag.svg, drag.id, x, y);
    drag.n.dataset.x = x.toFixed(1); drag.n.dataset.y = y.toFixed(1);
  });
  const end = () => {
    if (drag?.moved) { suppressClick = true; setTimeout(() => { suppressClick = false; }, 0); drag.svg.classList.remove("dragging"); }
    drag = null;
  };
  document.addEventListener("pointerup", end);
  document.addEventListener("pointercancel", end);
  document.addEventListener("click", (e) => { if (suppressClick && e.target.closest?.("svg.graph")) { e.stopPropagation(); e.preventDefault(); suppressClick = false; } }, true);
  document.addEventListener("pointerover", (e) => {
    const svg = e.target.closest?.("svg.graph");
    if (!svg || drag?.moved) return;
    const n = e.target.closest("[data-node]");
    if (n) trace(svg, n.dataset.node); else clear(svg);
  });
  document.addEventListener("pointerout", (e) => { const svg = e.target.closest?.("svg.graph"); if (svg && !svg.contains(e.relatedTarget) && !drag) clear(svg); });
  document.addEventListener("focusin", (e) => { const n = e.target.closest?.("svg.graph .node"); if (n) trace(n.ownerSVGElement, n.dataset.node); });
  document.addEventListener("focusout", (e) => { const n = e.target.closest?.("svg.graph .node"); if (n) clear(n.ownerSVGElement); });
}
export { emailDomain };
