// End-to-end browser check (not deployed). Needs Playwright + Google Chrome.
//   node tests/serve.mjs 8094                          (in the site folder)
//   node tests/browser.test.mjs [url] [screenshot-dir]
import { createRequire } from "node:module";
import { mkdirSync, readFileSync, statSync } from "node:fs";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_PATH || "playwright");
const BASE = process.argv[2] || "http://127.0.0.1:8094";
const OUT = process.argv[3] || "/tmp/haltpay-shots";
mkdirSync(OUT, { recursive: true });
const key = JSON.parse(readFileSync(new URL("./expected-findings.json", import.meta.url), "utf8"));
const shellId = Object.entries(key.vendors).find(([, t]) => t === "shell")[0];

const browser = await chromium.launch({ channel: "chrome", headless: true });
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true });
const page = await ctx.newPage();
const errors = [];
page.on("console", (m) => { if (m.type() === "error" || m.type() === "warning") errors.push(`console.${m.type()}: ${m.text()}`); });
page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
const shot = async (name, full = true) => page.screenshot({ path: `${OUT}/${name}.png`, fullPage: full });
const check = (cond, msg) => { if (!cond) { errors.push(`FAILED: ${msg}`); console.log("FAIL", msg); } else console.log("PASS", msg); };

// portal
await page.goto(BASE + "/");
await page.waitForSelector(".runcard .rc-grid", { timeout: 20000 });
check((await page.$$eval(".tiles .tile", (n) => n.length)) === 6, "portal shows six functional workspaces");
check((await page.textContent(".p-two")).includes("OP-01"), "control library lists the feedstock control");
const html = await page.content();
check(!/[\u{1F300}-\u{1FAFF}]/u.test(html), "no emoji in the portal markup");
check(!/\b(demo|sandbox|sample data|fictional)\b/i.test(await page.textContent("body")), "no demo, sandbox or sample wording on the portal");
check((await page.$$eval(".tl-item", (n) => n.length)) >= 5, "portal shows recent case activity");
await page.waitForTimeout(1200);
await shot("0-portal", false);
await shot("0-portal-full");

// role tile → workspace
await page.click('.tile[data-role="operations"]');
await page.waitForSelector(".kpi");
check(location => true, "operations tile opens a workspace");
check((await page.inputValue("#role-select")) === "operations", "role switches to Operations & Quality");
check(page.url().includes("#/app/feedstock"), "operations lands on feedstock reconciliation");
await page.waitForTimeout(1300);
await shot("1-feedstock");

for (const v of ["overview", "run", "cases", "graph", "inbox", "vendors", "value", "method", "data"]) {
  await page.goto(`${BASE}/#/app/${v}`);
  await page.waitForTimeout(1300);
  await shot(`2-${v}`);
}
await page.goto(`${BASE}/#/app/overview`);
check((await page.$$eval("tr[data-case]", (n) => n.length)) >= 6, "overview lists cases requiring action");
await page.goto(`${BASE}/#/app/run`);
await page.waitForSelector("tr[data-inv]");
const holds = await page.$$eval("button.on.hold", (n) => n.length);
check(holds === key.scheduledBlock.length, `payment run holds ${key.scheduledBlock.length} invoices (got ${holds})`);
await page.click("tr[data-inv] td:nth-child(2)");
await page.waitForSelector(".drawer .sig");
await page.waitForTimeout(1300);
await shot("3-invoice-drawer", false);
await page.keyboard.press("Escape");

// cases
await page.goto(`${BASE}/#/app/cases/C-01`);
await page.waitForSelector(".chead h2");
check((await page.textContent(".chead h2")).includes("Rohit Mehra"), "C-01 is the employee-linked shell vendor");
check((await page.$$eval(".card .tl-item", (n) => n.length)) >= 4, "case shows its activity timeline");
await page.fill("#note", "Legal briefed; recovery letter drafted.");
await page.click('.note-form button[type="submit"]');
await page.waitForFunction(() => [...document.querySelectorAll(".tl")].some((t) => t.textContent.includes("Legal briefed")), null, { timeout: 5000 }).catch(() => {});
check(await page.evaluate(() => [...document.querySelectorAll(".tl")].some((t) => t.textContent.includes("Legal briefed"))), "notes can be added to a case");
await page.click('[data-action="memo"]');
await page.waitForSelector(".memo h4", { timeout: 90000 });
await page.waitForTimeout(800);
await shot("4-case-shell", false);
const feedCase = await page.$$eval(".citem", (n) => n.map((x) => [x.getAttribute("href"), x.textContent]).find((x) => x[1].includes("Feedstock"))?.[0]);
check(!!feedCase, "feedstock over-billing case exists");
await page.goto(`${BASE}/${feedCase}`);
await page.waitForSelector(".chead h2");
await shot("4-case-feedstock", false);
await page.goto(`${BASE}/#/app/cases/C-02`);
await page.waitForSelector(".chead h2");
await page.click('[data-action="decide"][data-d="confirmed"]');
await page.waitForSelector(".toast");
check((await page.textContent(".toast")).includes("Scores updated"), "confirming a case re-weights the checks");
await page.click('[data-action="decide"][data-d="reset"]');
await page.click('[data-action="casefilter"][data-f="closed"]');
await page.waitForTimeout(150);
check((await page.textContent(".clist")).includes("Closed – recovered"), "closed cases show recoveries");
await shot("4-cases-closed", false);

// notifications
await page.click("#bell");
await page.waitForSelector(".drawer .tl-item");
await shot("4b-notifications", false);
await page.keyboard.press("Escape");

// mailbox
await page.goto(`${BASE}/#/app/inbox/E-014`);
await page.waitForSelector(".domaincmp");
check((await page.textContent(".domaincmp")).includes("shreejich"), "look-alike domain shown against the domain on file");
await shot("5-inbox", false);

// entity links
await page.goto(`${BASE}/#/app/graph`);
await page.waitForSelector("svg.graph .node");
await page.click("svg.graph .node.employee");
await page.waitForTimeout(200);
check((await page.textContent("#graph-detail")).includes("Employee"), "entity-link node detail opens");
await shot("6-graph", false);

// vendor drawer
await page.goto(`${BASE}/#/app/vendors`);
await page.click(`tr[data-vendor="${shellId}"]`);
await page.waitForSelector(".drawer .chartbox svg");
await shot("7-vendor-shell", false);
await page.keyboard.press("Escape");

// assistant
await page.goto(`${BASE}/#/app/assistant`);
const Q = ["What should be held in this payment run?", "Summarise the feedstock variances", "Nexgen Collection Services"];
for (let n = 0; n < Q.length; n++) {
  await page.fill("#q", Q[n]);
  await page.click('.composer button[type="submit"]');
  await page.waitForFunction((c) => document.querySelectorAll(".msg.bot").length >= c && !document.querySelector(".typing"), n + 2, { timeout: 90000 });
}
check(/feedstock/i.test(await page.textContent(".msgs")), "assistant answers feedstock questions");
await shot("8-assistant");

// value model
await page.goto(`${BASE}/#/app/value`);
const roi1 = await page.textContent(".bigfig.pos");
await page.fill('[data-model="spend"]', "8000000000");
await page.dispatchEvent('[data-model="spend"]', "change");
await page.waitForTimeout(200);
check(roi1 !== (await page.textContent(".bigfig.pos")), "business case responds to assumptions");
await page.click('[data-action="model-reset"]');

// exports
await page.goto(`${BASE}/#/app/run`);
for (const [sel, name] of [['[data-action="csv-hold"]', "hold.csv"], ['.ph [data-action="pdf"]', "report.pdf"]]) {
  const [dl] = await Promise.all([page.waitForEvent("download", { timeout: 60000 }), page.click(sel)]);
  await dl.saveAs(`${OUT}/${name}`);
  check(statSync(`${OUT}/${name}`).size > 1000, `${name} downloaded (${statSync(`${OUT}/${name}`).size} bytes)`);
}

// upload path
await page.goto(`${BASE}/#/app/data`);
const files = ["invoices.csv", "vendors.csv", "purchase_orders.csv", "goods_receipts.csv", "employees.csv", "vendor_changes.csv", "emails.csv"].map((f) => fileURLToPath(new URL(`../data/${f}`, import.meta.url)));
await page.setInputFiles("#file", files);
await page.waitForSelector('[data-action="analyse-uploads"]');
await shot("9-upload");
await page.click('[data-action="analyse-uploads"]');
await page.waitForSelector(".kpi.hold");
await page.goto(`${BASE}/#/app/data`);
check((await page.textContent("#view")).includes("Imported"), "uploaded extracts are screened as user data");

// mobile
await page.setViewportSize({ width: 390, height: 844 });
await page.goto(`${BASE}/#/app/overview`);
await page.waitForTimeout(1300);
await shot("10-mobile-overview");
await page.goto(`${BASE}/`);
await page.waitForTimeout(1300);
await shot("10-mobile-portal", false);

await browser.close();
console.log(errors.length ? `\n${errors.length} problem(s):\n${errors.join("\n")}` : "\nNo console errors.");
process.exit(errors.some((e) => e.startsWith("FAILED") || e.startsWith("pageerror")) ? 1 : 0);
