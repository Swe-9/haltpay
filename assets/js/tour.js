// Guided product tour: moves through the tabs and explains each feature in a bubble beside it.
// Keys: → or Enter for next, ← for back, Esc to close. The page stays usable; leaving the tour's route ends it.
import { esc } from "./util.js";

const reduced = () => !!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const T = { steps: [], idx: 0, active: false, go: null, onEnd: null, token: 0, navigating: false, target: null, spot: null, bubble: null, live: null };

const visible = (el) => !!el && el.getClientRects().length > 0 && getComputedStyle(el).visibility !== "hidden";
async function waitFor(step, ms = 1800) {
  const t0 = Date.now();
  for (;;) {
    let el = step.sel ? document.querySelector(step.sel) : null;
    if (el && step.up) el = el.closest(step.up) || el;
    if (visible(el)) return el;
    if (Date.now() - t0 > ms) return null;
    await sleep(40);
  }
}

function mount() {
  T.spot = Object.assign(document.createElement("div"), { className: "tour-spot none" });
  T.spot.setAttribute("aria-hidden", "true");
  T.bubble = Object.assign(document.createElement("div"), { className: "tour-bubble", tabIndex: -1 });
  T.bubble.setAttribute("role", "dialog");
  T.bubble.setAttribute("aria-labelledby", "tour-title");
  T.bubble.setAttribute("aria-describedby", "tour-body");
  T.live = Object.assign(document.createElement("div"), { className: "sr" });
  T.live.setAttribute("aria-live", "polite");
  document.body.append(T.spot, T.bubble, T.live);
  document.body.classList.add("touring");
  T.bubble.addEventListener("click", onClick);
  document.addEventListener("keydown", onKey, true);
  window.addEventListener("resize", reposition);
  document.addEventListener("scroll", reposition, { capture: true, passive: true });
  window.addEventListener("hashchange", onHash);
}

function onClick(e) {
  const b = e.target.closest("[data-tour]");
  if (!b) return;
  const a = b.dataset.tour;
  if (a === "next") next(); else if (a === "prev") prev(); else if (a === "close") endTour(); else if (a === "restart") show(0);
}
function onKey(e) {
  if (!T.active) return;
  const t = e.target, typing = t.matches?.("input, textarea, select, [contenteditable]") && !T.bubble.contains(t);
  if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); endTour(); return; }
  if (typing || e.altKey || e.ctrlKey || e.metaKey) return;
  if (e.key === "ArrowRight" || (e.key === "Enter" && t === T.bubble)) { e.preventDefault(); e.stopPropagation(); next(); }
  else if (e.key === "ArrowLeft") { e.preventDefault(); e.stopPropagation(); prev(); }
}
function onHash() { if (!T.navigating && T.active) endTour({ quiet: true }); }

let raf = 0;
function reposition() { cancelAnimationFrame(raf); raf = requestAnimationFrame(() => place(T.target, T.steps[T.idx])); }

// spotlight around the target and a bubble beside it (below, above, right or left, whichever fits)
function place(target, step) {
  if (!T.active || !step) return;
  const pad = 6, gap = 14, m = 12, W = window.innerWidth, H = window.innerHeight;
  const b = T.bubble;
  b.className = "tour-bubble";
  b.style.left = b.style.top = "";
  if (!target || !visible(target)) {
    T.spot.className = "tour-spot none";
    T.spot.removeAttribute("style");
    b.classList.add("center");
    const br = b.getBoundingClientRect();
    b.style.left = `${Math.max(m, (W - br.width) / 2)}px`; b.style.top = `${Math.max(m, (H - br.height) / 2)}px`;
    return;
  }
  const r = target.getBoundingClientRect();
  const top = Math.max(4, r.top - pad), left = Math.max(4, r.left - pad);
  const right = Math.min(W - 4, r.right + pad), bottom = Math.min(H - 4, r.bottom + pad);
  T.spot.className = "tour-spot";
  Object.assign(T.spot.style, { top: `${top}px`, left: `${left}px`, width: `${Math.max(0, right - left)}px`, height: `${Math.max(0, bottom - top)}px` });
  if (W < 640) { b.classList.add("sheet"); return; }
  const br = b.getBoundingClientRect(), bw = br.width, bh = br.height;
  const fits = { below: bottom + gap + bh < H - m, above: top - gap - bh > m, right: right + gap + bw < W - m, left: left - gap - bw > m };
  const order = step.place ? [step.place, "below", "above", "right", "left"] : ["below", "above", "right", "left"];
  const side = order.find((s) => fits[s]) || "inside";
  let x, y;
  if (side === "below" || side === "above" || side === "inside") {
    x = Math.min(Math.max(m, r.left + r.width / 2 - bw / 2), W - bw - m);
    y = side === "below" ? bottom + gap : side === "above" ? top - gap - bh : Math.max(m, Math.min(H - bh - m, bottom - bh - gap));
    b.style.setProperty("--ax", `${Math.min(Math.max(18, r.left + r.width / 2 - x), bw - 18)}px`);
  } else {
    x = side === "right" ? right + gap : left - gap - bw;
    y = Math.min(Math.max(m, r.top + r.height / 2 - bh / 2), H - bh - m);
    b.style.setProperty("--ay", `${Math.min(Math.max(18, r.top + r.height / 2 - y), bh - 18)}px`);
  }
  b.classList.add(side);
  b.style.left = `${x}px`; b.style.top = `${y}px`;
}

function render(step, n) {
  const last = n === T.steps.length - 1, total = T.steps.length;
  T.bubble.innerHTML = `<button class="tb-x" data-tour="close" aria-label="Close the tour">×</button>
    <div class="tb-step">${esc(step.tab || "")}${step.tab ? " · " : ""}${n + 1} of ${total}</div>
    <div class="tb-bar" aria-hidden="true"><i style="width:${((n + 1) / total) * 100}%"></i></div>
    <h3 id="tour-title">${esc(step.title)}</h3><p id="tour-body">${step.body}</p>
    <div class="tb-act"><span class="tb-keys"><kbd>←</kbd> <kbd>→</kbd> to move · <kbd>Esc</kbd> to close</span>
      ${n > 0 ? `<button class="btn sm" data-tour="prev">Back</button>` : ""}
      ${last ? `<button class="btn sm" data-tour="restart">Start again</button><button class="btn sm primary" data-tour="close">Done</button>` : `<button class="btn sm primary" data-tour="next">${n === 0 ? "Start" : "Next"}</button>`}</div>`;
  T.live.textContent = `Step ${n + 1} of ${total}: ${step.title}`;
}

async function show(n) {
  n = Math.max(0, Math.min(T.steps.length - 1, n));
  const my = ++T.token, prevStep = T.steps[T.idx];
  if (prevStep?.after && T.idx !== n) prevStep.after();
  T.idx = n;
  const step = T.steps[n];
  T.bubble.setAttribute("aria-busy", "true");
  if (step.view) {
    T.navigating = true;
    const moved = await T.go(step.view);
    T.navigating = false;
    if (moved) await sleep(reduced() ? 60 : 520); // let the page's entry motion settle before measuring
  }
  if (my !== T.token) return;
  if (step.before) { await step.before(); await sleep(reduced() ? 40 : 300); }
  const target = await waitFor(step);
  if (my !== T.token) return;
  if (target) {
    target.scrollIntoView({ block: "center", inline: "nearest", behavior: reduced() ? "auto" : "smooth" });
    await sleep(reduced() ? 30 : 380);
    if (my !== T.token) return;
  }
  T.target = target;
  render(step, n);
  place(target, step);
  T.bubble.removeAttribute("aria-busy");
  T.bubble.dataset.step = String(n);
  T.bubble.focus({ preventScroll: true });
}
const next = () => { if (T.idx < T.steps.length - 1) show(T.idx + 1); else endTour(); };
const prev = () => { if (T.idx > 0) show(T.idx - 1); };

export const tourActive = () => T.active;
export function startTour(steps, { navigate, start = 0, onEnd } = {}) {
  if (T.active) endTour({ quiet: true });
  Object.assign(T, { steps, go: navigate, onEnd, active: true, idx: start, token: 0 });
  mount();
  show(start);
}
export function endTour({ quiet = false } = {}) {
  if (!T.active) return;
  T.steps[T.idx]?.after?.();
  T.active = false; T.token++;
  document.removeEventListener("keydown", onKey, true);
  window.removeEventListener("resize", reposition);
  document.removeEventListener("scroll", reposition, { capture: true });
  window.removeEventListener("hashchange", onHash);
  document.body.classList.remove("touring");
  for (const el of [T.spot, T.bubble, T.live]) el?.remove();
  T.target = null;
  T.onEnd?.({ quiet, step: T.idx, completed: T.idx === T.steps.length - 1 });
}
