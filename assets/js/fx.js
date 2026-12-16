// Motion and hover details: tooltips, entry animation, count-up figures and a short celebration burst.
// Everything here is skipped when the user prefers reduced motion, except tooltips.
import { esc } from "./util.js";

const reduced = () => !!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

// ---- tooltips for any element with data-tip ("Title\nline\nline") ----
let tipEl = null, tipFor = null, shownAt = 0;
function place(x, y) {
  const r = tipEl.getBoundingClientRect();
  let left = x + 14, top = y + 16;
  if (left + r.width > window.innerWidth - 8) left = Math.max(8, x - r.width - 14);
  if (top + r.height > window.innerHeight - 8) top = Math.max(8, y - r.height - 12);
  tipEl.style.left = `${left}px`; tipEl.style.top = `${top}px`;
}
function showTip(el, x, y) {
  const t = el.getAttribute("data-tip"); if (!t) return;
  if (!tipEl) { tipEl = document.createElement("div"); tipEl.className = "tip"; tipEl.setAttribute("aria-hidden", "true"); document.body.appendChild(tipEl); }
  if (tipFor !== el) { const [head, ...rest] = t.split("\n"); tipEl.innerHTML = `<b>${esc(head)}</b>${rest.map((l) => `<span>${esc(l)}</span>`).join("")}`; tipFor = el; shownAt = performance.now(); }
  tipEl.hidden = false;
  place(x, y);
}
export function hideTip() { if (tipEl) tipEl.hidden = true; tipFor = null; }
export function initTips() {
  document.addEventListener("pointerover", (e) => { const el = e.target.closest?.("[data-tip]"); if (el) showTip(el, e.clientX, e.clientY); else if (tipFor) hideTip(); });
  document.addEventListener("pointermove", (e) => { if (tipFor && tipEl && !tipEl.hidden) { if (!tipFor.isConnected) hideTip(); else place(e.clientX, e.clientY); } });
  document.addEventListener("pointerleave", hideTip);
  document.addEventListener("focusin", (e) => { const el = e.target.closest?.("[data-tip]"); if (el) { const r = el.getBoundingClientRect(); showTip(el, r.left + r.width / 2, r.bottom); } else hideTip(); });
  // a scroll that lands just after showing (scrolling an element into view) keeps the tip; later scrolls hide it
  document.addEventListener("scroll", () => { if (performance.now() - shownAt > 250) hideTip(); }, { capture: true, passive: true });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape") hideTip(); });
}

// ---- count-up for headline figures ("₹50.71 L", "40.4×", "735") ----
const NUM = /(\d[\d,]*(?:\.\d+)?)/;
export function countUp(root, sel = ".kpi .v, .bigfig, .p-facts b, .rc-grid .v, .donut .dc") {
  if (reduced()) return;
  const items = [...root.querySelectorAll(sel)].map((el) => {
    if (el.children.length) return null;
    const txt = el.textContent, m = txt.match(NUM);
    if (!m) return null;
    const raw = m[1], target = parseFloat(raw.replace(/,/g, ""));
    if (!Number.isFinite(target) || target === 0) return null;
    return { el, txt, target, dec: (raw.split(".")[1] || "").length, grouped: raw.includes(","), locale: /\d,\d\d,\d{3}/.test(raw) ? "en-IN" : "en-US", pre: txt.slice(0, m.index), post: txt.slice(m.index + raw.length) };
  }).filter(Boolean);
  if (!items.length) return;
  const fmt = (it, v) => (it.grouped ? v.toLocaleString(it.locale, { minimumFractionDigits: it.dec, maximumFractionDigits: it.dec }) : v.toFixed(it.dec));
  const t0 = performance.now(), D = 800;
  const step = (now) => {
    const p = Math.min(1, (now - t0) / D), e = 1 - (1 - p) ** 3;
    for (const it of items) if (it.el.isConnected) it.el.textContent = p >= 1 ? it.txt : `${it.pre}${fmt(it, it.target * e)}${it.post}`;
    if (p < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

// ---- entry animation: CSS animations only run while the container has .anim ----
const timers = new WeakMap();
export function enter(root) {
  if (!root || reduced()) return;
  root.classList.remove("anim"); void root.offsetWidth; root.classList.add("anim");
  clearTimeout(timers.get(root));
  timers.set(root, setTimeout(() => root.classList.remove("anim"), 1900));
  countUp(root);
}

// ---- celebration burst ----
export function confetti(x = window.innerWidth / 2, y = window.innerHeight / 3) {
  if (reduced()) return;
  const box = document.createElement("div");
  box.className = "confetti"; box.setAttribute("aria-hidden", "true");
  const colors = ["#2748b3", "#c2652a", "#2f9e6e", "#e39a5f", "#6d28d9", "#3a5fd0", "#e08a2d"];
  for (let k = 0; k < 80; k++) {
    const i = document.createElement("i"), a = Math.random() * Math.PI * 2, v = 90 + Math.random() * 240;
    i.style.cssText = `left:${x}px;top:${y}px;background:${colors[k % colors.length]};--dx:${Math.round(Math.cos(a) * v)}px;--dy:${Math.round(Math.sin(a) * v * 0.7 - 140)}px;--r:${Math.round(Math.random() * 900 - 450)}deg;animation-delay:${Math.round(Math.random() * 90)}ms;${k % 3 ? "" : "border-radius:50%;width:7px;height:7px;"}`;
    box.appendChild(i);
  }
  document.body.appendChild(box);
  setTimeout(() => box.remove(), 1900);
}
