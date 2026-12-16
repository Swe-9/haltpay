// Chart builders. Each function returns SVG or HTML markup; hover and focus details come from data-tip.
import { esc } from "./util.js";

export const COL = {
  hold: "#b42318", review: "#e08a2d", release: "#2f9e6e", blue: "#2748b3", blueL: "#a9bcf0", copper: "#c2652a",
  violet: "#6d28d9", teal: "#0f766e", slate: "#64748b", grid: "#edf0f6", axis: "#dde3ec", ink: "#111a2e",
};
export const PALETTE = ["#2748b3", "#c2652a", "#0f766e", "#6d28d9", "#e08a2d", "#be123c", "#64748b", "#2f9e6e"];

const n1 = (v) => String(Math.round(v * 10) / 10);
const tipAttr = (t) => (t ? ` data-tip="${esc(t)}"` : "");

// rounds a maximum up to 1, 2, 2.5 or 5 × 10^n so gridlines land on readable values
export function niceMax(v) {
  if (!(v > 0)) return 1;
  const p = 10 ** Math.floor(Math.log10(v)), f = v / p;
  return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10) * p;
}

// 1-2-5 ticks for a log axis between lo and hi
export function logTicks(lo, hi) {
  const out = [];
  for (let e = Math.floor(Math.log10(lo)); e <= Math.ceil(Math.log10(hi)); e++) for (const m of [1, 2, 5]) { const v = m * 10 ** e; if (v >= lo && v <= hi) out.push(v); }
  return out.length > 7 ? out.filter((v) => /^1/.test(String(v))) : out;
}

export function scale(axis, p0, p1) {
  if (axis.log) {
    const l0 = Math.log10(axis.min), l1 = Math.log10(axis.max);
    return (v) => p0 + ((Math.log10(Math.max(v, axis.min)) - l0) / (l1 - l0 || 1)) * (p1 - p0);
  }
  return (v) => p0 + ((v - axis.min) / (axis.max - axis.min || 1)) * (p1 - p0);
}

// ring chart; segments: [{ value, color, tip, attrs }]
export function donut(segs, { size = 150, width = 20, center = "", sub = "", label = "", group = false } = {}) {
  const total = segs.reduce((s, x) => s + Math.max(0, x.value), 0);
  const m = size / 2, r = (size - width) / 2 - 4, c = 2 * Math.PI * r;
  let off = 0;
  const live = segs.filter((s) => s.value > 0);
  const arcs = live.map((s, k) => {
    const len = (s.value / total) * c, gap = live.length > 1 ? Math.min(1.6, len / 4) : 0;
    const el = `<circle class="arc" cx="${m}" cy="${m}" r="${n1(r)}" fill="none" stroke="${s.color}" stroke-width="${width}" stroke-dasharray="${n1(Math.max(len - gap, 0.1))} ${n1(c)}" stroke-dashoffset="${n1(-off)}" transform="rotate(-90 ${m} ${m})" style="--i:${k};--w:${width}px"${tipAttr(s.tip)}${s.attrs ? ` ${s.attrs}` : ""}/>`;
    off += len;
    return el;
  }).join("");
  return `<svg class="donut" viewBox="0 0 ${size} ${size}" role="${group ? "group" : "img"}" aria-label="${esc(label)}">
    <circle cx="${m}" cy="${m}" r="${n1(r)}" fill="none" stroke="${COL.grid}" stroke-width="${width}"/>${arcs}
    ${center ? `<text class="dc" x="${m}" y="${n1(m + (sub ? 3 : 7))}">${esc(center)}</text>` : ""}${sub ? `<text class="ds" x="${m}" y="${n1(m + 20)}">${esc(sub)}</text>` : ""}</svg>`;
}

// small trend line for KPI cards
export function sparkline(vals, { color = COL.blue, w = 160, h = 36 } = {}) {
  if (vals.length < 2) return "";
  const max = Math.max(...vals), min = Math.min(0, ...vals), span = max - min || 1;
  const pts = vals.map((v, k) => [2 + (k / (vals.length - 1)) * (w - 6), h - 4 - ((v - min) / span) * (h - 10)]);
  const d = pts.map((p, k) => `${k ? "L" : "M"}${n1(p[0])} ${n1(p[1])}`).join("");
  const last = pts[pts.length - 1];
  return `<svg class="spark" viewBox="0 0 ${w} ${h}" aria-hidden="true" focusable="false"><path class="sa" d="${d}L${n1(last[0])} ${h}L${n1(pts[0][0])} ${h}Z" fill="${color}"/>
    <path class="sl" d="${d}" pathLength="1" fill="none" stroke="${color}" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round"/><circle class="sd" cx="${n1(last[0])}" cy="${n1(last[1])}" r="2.8" fill="${color}"/></svg>`;
}

// stacked columns; series: [{ key, color }] where color may be a function of the row
export function columns(rows, { series, W = 620, H = 210, label = "", fmt = String, xlab = () => "", tip = () => "", attrs = () => "" } = {}) {
  if (!rows.length) return `<div class="empty">No data.</div>`;
  const P = 50, B = 26, T = 10;
  const tot = (r) => series.reduce((s, x) => s + (r[x.key] || 0), 0);
  const max = niceMax(Math.max(...rows.map(tot), 1));
  const y = (v) => H - B - (v / max) * (H - B - T);
  const step = (W - P - 6) / rows.length, bw = Math.min(30, step * 0.62);
  const grid = [0.5, 1].map((f) => `<line x1="${P}" x2="${W - 4}" y1="${n1(y(max * f))}" y2="${n1(y(max * f))}" stroke="${COL.grid}"/><text class="axis" x="${P - 6}" y="${n1(y(max * f) + 3)}" text-anchor="end">${esc(fmt(max * f))}</text>`).join("");
  const bars = rows.map((r, k) => {
    const x0 = P + 3 + k * step, x = x0 + (step - bw) / 2;
    let acc = 0;
    const segs = series.map((s) => {
      const v = r[s.key] || 0; if (!v) return "";
      const y1 = y(acc + v), y0 = y(acc); acc += v;
      return `<rect x="${n1(x)}" y="${n1(y1)}" width="${n1(bw)}" height="${n1(Math.max(y0 - y1, 0.6))}" rx="2" fill="${typeof s.color === "function" ? s.color(r) : s.color}"/>`;
    }).join("");
    return `<g class="col" style="--i:${k}"${tipAttr(tip(r))}${attrs(r)}><rect class="hit" x="${n1(x0)}" y="${T}" width="${n1(step)}" height="${H - B - T}" rx="3"/>${segs}<text class="axis" x="${n1(x + bw / 2)}" y="${H - 8}" text-anchor="middle">${esc(xlab(r, k))}</text></g>`;
  }).join("");
  return `<svg class="cols" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(label)}">${grid}<line x1="${P}" x2="${W - 4}" y1="${H - B}" y2="${H - B}" stroke="${COL.axis}"/>${bars}</svg>`;
}

// scatter / bubble chart. axes: { min, max, log, ticks, fmt, title }; points: [{ x, y, r, color, tip, attrs, cls }]
// under(sx, sy, box) returns extra markup drawn beneath the points (bands, threshold lines)
export function scatter(points, { W = 640, H = 300, L = 56, R = 16, T = 14, B = 38, x, y, label = "", cls = "", under = null, data = "" } = {}) {
  const sx = scale(x, L, W - R), sy = scale(y, H - B, T), box = { L, R: W - R, T, B: H - B, W, H };
  const xt = (x.ticks || []).map((v) => `<line x1="${n1(sx(v))}" x2="${n1(sx(v))}" y1="${T}" y2="${H - B}" stroke="${COL.grid}"/><text class="axis" x="${n1(sx(v))}" y="${H - B + 15}" text-anchor="middle">${esc((x.fmt || String)(v))}</text>`).join("");
  const yt = (y.ticks || []).map((v) => `<line x1="${L}" x2="${W - R}" y1="${n1(sy(v))}" y2="${n1(sy(v))}" stroke="${COL.grid}"/><text class="axis" x="${L - 7}" y="${n1(sy(v) + 3)}" text-anchor="end">${esc((y.fmt || String)(v))}</text>`).join("");
  const pts = points.map((p, k) => `<circle class="pt${p.cls ? ` ${p.cls}` : ""}" cx="${n1(sx(p.x))}" cy="${n1(sy(p.y))}" r="${n1(p.r || 5.5)}" fill="${p.color}" style="--i:${k}"${tipAttr(p.tip)}${p.attrs ? ` ${p.attrs}` : ""}/>`).join("");
  return `<svg class="scatter${cls ? ` ${cls}` : ""}" viewBox="0 0 ${W} ${H}" role="group" aria-label="${esc(label)}"${data}>${xt}${yt}
    <line x1="${L}" x2="${W - R}" y1="${H - B}" y2="${H - B}" stroke="${COL.axis}"/><line x1="${L}" x2="${L}" y1="${T}" y2="${H - B}" stroke="${COL.axis}"/>
    ${under ? under(sx, sy, box) : ""}${pts}
    ${x.title ? `<text class="atitle" x="${W - R}" y="${H - 4}" text-anchor="end">${esc(x.title)}</text>` : ""}${y.title ? `<text class="atitle" x="${L + 6}" y="${T + 10}">${esc(y.title)}</text>` : ""}</svg>`;
}

// semicircle gauge 0..100 with review and hold bands
export function gauge(v, { review = 35, block = 70, label = "Score" } = {}) {
  const cx = 90, cy = 90, r = 70;
  const pt = (p) => { const a = Math.PI * (1 - p / 100); return [cx + r * Math.cos(a), cy - r * Math.sin(a)]; };
  const arc = (p0, p1, col) => { const [x0, y0] = pt(p0), [x1, y1] = pt(p1); return `<path d="M${n1(x0)} ${n1(y0)} A${r} ${r} 0 0 1 ${n1(x1)} ${n1(y1)}" stroke="${col}" stroke-width="13" fill="none"/>`; };
  const tick = (p) => { const [x0, y0] = pt(p); const a = Math.PI * (1 - p / 100); return `<text class="gt" x="${n1(x0 - Math.cos(a) * 18)}" y="${n1(y0 + Math.sin(a) * 18 + 4)}">${p}</text>`; };
  return `<svg class="gauge" viewBox="0 0 180 118" role="img" aria-label="${esc(label)} ${v} of 100">
    ${arc(0, review, "#bfe3cf")}${arc(review, block, "#f8d9ad")}${arc(block, 100, "#f4bcb5")}${tick(review)}${tick(block)}
    <g class="needle" style="--a:${n1(-90 + (Math.max(0, Math.min(100, v)) / 100) * 180)}deg"><path d="M${cx - 3.5} ${cy} L${cx} ${cy - r + 6} L${cx + 3.5} ${cy} Z" fill="${COL.ink}"/></g>
    <circle cx="${cx}" cy="${cy}" r="7" fill="${COL.ink}"/><text class="gv" x="${cx}" y="${cy + 26}">${v}</text></svg>`;
}

// how a noisy-OR score builds up, one exception at a time (HTML)
export function buildUp(steps, { review, block, total, tier }) {
  const marks = `<b class="bu-m" style="left:${review}%"></b><b class="bu-m h" style="left:${block}%"></b>`;
  return `<div class="bu">${steps.map((s, k) => `<div class="bu-row" style="--i:${k}"${tipAttr(s.tip)}><span class="bu-l">${esc(s.label)}</span><span class="bu-v">+${Math.round(s.to) - Math.round(s.from)}</span><span class="bu-t"><i class="bu-prev" style="width:${n1(s.from)}%"></i><i class="bu-add" style="left:${n1(s.from)}%;width:${n1(Math.max(s.to - s.from, 0.6))}%"></i>${marks}</span></div>`).join("")}
    <div class="bu-row tot" style="--i:${steps.length}"><span class="bu-l">Score</span><span class="bu-v">${total}</span><span class="bu-t"><i class="bu-fin ${tier}" style="width:${total}%"></i>${marks}</span></div>
    <div class="bu-row bu-keyrow" aria-hidden="true"><span class="bu-key"><span style="left:0">0</span><span class="r" style="left:${review}%">${review}</span><span class="h" style="left:${block}%">${block}</span><span style="left:100%">100</span></span></div></div>`;
}

// two-column flow chart (left category to right category); links: [{ from, to, value, tip, bad }]
export function flows(links, { W = 560, H = 240, label = "", fmt = String, unit = "" } = {}) {
  const tot = (xs, k) => [...new Set(links.map((l) => l[k]))].map((n) => ({ n, v: links.filter((l) => l[k] === n).reduce((s, l) => s + l.value, 0) })).sort((a, b) => b.v - a.v);
  const left = tot(links, "from"), right = tot(links, "to");
  const total = left.reduce((s, x) => s + x.v, 0) || 1;
  const gap = 12, T = 10, nodeW = 12, LX = 132, RX = W - 132 - nodeW;
  const k = (H - 2 * T - gap * (Math.max(left.length, right.length) - 1)) / total;
  const place = (nodes) => { let y = T; return new Map(nodes.map((d) => { const o = { ...d, y, h: Math.max(d.v * k, 2), off: 0 }; y += o.h + gap; return [d.n, o]; })); };
  const Lm = place(left), Rm = place(right);
  const order = [...links].sort((a, b) => [...Rm.keys()].indexOf(a.to) - [...Rm.keys()].indexOf(b.to));
  const ribbons = order.map((l, i) => {
    const a = Lm.get(l.from), b = Rm.get(l.to), h = Math.max(l.value * k, 1.5);
    const y0 = a.y + a.off, y1 = b.y + b.off; a.off += h; b.off += h;
    const x0 = LX + nodeW, x1 = RX, xm = (x0 + x1) / 2;
    return `<path class="rib${l.bad ? " bad" : ""}" style="--i:${i}" d="M${x0} ${n1(y0)}C${xm} ${n1(y0)} ${xm} ${n1(y1)} ${x1} ${n1(y1)}L${x1} ${n1(y1 + h)}C${xm} ${n1(y1 + h)} ${xm} ${n1(y0 + h)} ${x0} ${n1(y0 + h)}Z"${tipAttr(l.tip)}/>`;
  }).join("");
  const node = (d, x, side) => `<rect class="fnode" x="${x}" y="${n1(d.y)}" width="${nodeW}" height="${n1(d.h)}" rx="2"/><text class="flab" x="${side === "l" ? x - 8 : x + nodeW + 8}" y="${n1(d.y + d.h / 2 + 4)}" text-anchor="${side === "l" ? "end" : "start"}">${esc(d.n)} <tspan class="fsub">${esc(fmt(d.v))}${unit}</tspan></text>`;
  return `<svg class="flows" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(label)}">${ribbons}${[...Lm.values()].map((d) => node(d, LX, "l")).join("")}${[...Rm.values()].map((d) => node(d, RX, "r")).join("")}</svg>`;
}

// cumulative line around zero (loss red, gain green) with an optional marker; vals[k] is month k
export function netLine(vals, { W = 560, H = 200, fmt = String, marker = null, label = "", tip = () => "" } = {}) {
  const L = 58, R = 12, T = 14, B = 26, n = vals.length - 1;
  const lo = Math.min(0, ...vals), hi = Math.max(0, ...vals), span = hi - lo || 1;
  const x = (k) => L + (k / n) * (W - L - R), y = (v) => T + ((hi - v) / span) * (H - T - B), z = y(0);
  const line = vals.map((v, k) => `${k ? "L" : "M"}${n1(x(k))} ${n1(y(v))}`).join("");
  const area = `${line}L${n1(x(n))} ${n1(z)}L${n1(x(0))} ${n1(z)}Z`;
  const yt = [...new Set([hi, 0, lo])].map((v) => `<line x1="${L}" x2="${W - R}" y1="${n1(y(v))}" y2="${n1(y(v))}" stroke="${v === 0 ? COL.axis : COL.grid}"/><text class="axis" x="${L - 6}" y="${n1(y(v) + 3)}" text-anchor="end">${esc(fmt(v))}</text>`).join("");
  const xt = vals.map((_, k) => (k % 6 === 0 ? `<text class="axis" x="${n1(x(k))}" y="${H - 8}" text-anchor="middle">${k === n ? `${k} mo` : k}</text>` : "")).join("");
  const hits = vals.map((v, k) => `<rect class="hit" x="${n1(x(k) - (W - L - R) / n / 2)}" y="${T}" width="${n1((W - L - R) / n)}" height="${H - T - B}"${tipAttr(tip(v, k))}/>`).join("");
  const mk = marker && marker.at >= 0 && marker.at <= n ? `<line x1="${n1(x(marker.at))}" x2="${n1(x(marker.at))}" y1="${T}" y2="${H - B}" stroke="${COL.ink}" stroke-dasharray="4 3"/><circle cx="${n1(x(marker.at))}" cy="${n1(z)}" r="4.5" fill="#fff" stroke="${COL.ink}" stroke-width="2"/><text class="mk" x="${n1(x(marker.at) + (marker.at > n * 0.7 ? -6 : 6))}" y="${T + 10}" text-anchor="${marker.at > n * 0.7 ? "end" : "start"}">${esc(marker.label)}</text>` : "";
  return `<svg class="netline" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(label)}"><defs><clipPath id="nl-up"><rect x="0" y="0" width="${W}" height="${n1(z)}"/></clipPath><clipPath id="nl-down"><rect x="0" y="${n1(z)}" width="${W}" height="${n1(H - z)}"/></clipPath></defs>
    ${yt}${xt}<path d="${area}" fill="${COL.release}" opacity=".16" clip-path="url(#nl-up)"/><path d="${area}" fill="${COL.hold}" opacity=".13" clip-path="url(#nl-down)"/>
    <path class="nl" d="${line}" pathLength="1" fill="none" stroke="${COL.blue}" stroke-width="2.2" stroke-linejoin="round"/>${mk}${hits}</svg>`;
}

// heat table; rows: [{ label, cells: [{ v, tip }], total }]
export function heat(rows, cols, { caption = "", totalLabel = "Total" } = {}) {
  const max = Math.max(1, ...rows.flatMap((r) => r.cells.map((c) => c.v)));
  const lvl = (v) => (!v ? 0 : v / max > 0.7 ? 4 : v / max > 0.4 ? 3 : v / max > 0.15 ? 2 : 1);
  return `<table class="heat"><caption class="sr">${esc(caption)}</caption><thead><tr><th scope="col">Control</th>${cols.map((c) => `<th scope="col" class="hcol">${esc(c)}</th>`).join("")}<th scope="col" class="num">${esc(totalLabel)}</th></tr></thead>
    <tbody>${rows.map((r, ri) => `<tr><th scope="row">${r.label}</th>${r.cells.map((c, ci) => `<td class="hc h${lvl(c.v)}" style="--i:${ri + ci}"${tipAttr(c.tip)}>${c.v || ""}</td>`).join("")}<td class="num"><b>${r.total}</b></td></tr>`).join("")}</tbody></table>`;
}
