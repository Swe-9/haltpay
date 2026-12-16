<div align="center">

<img src="docs/brand/logo-mark.svg" alt="Reverra logo" width="72" height="72">

# HaltPay

### Stop the wrong payment before it leaves the bank.

HaltPay is the Finance team's payment assurance tool at Reverra Materials, a lithium-ion battery recycler.<br>
Before each payment run it checks every supplier payment against records from accounts payable, procurement,<br>
HR, operations and IT, and holds the payments that don't add up.

**Domain:** Finance (accounts payable) · **Used by:** the Finance Controller, with evidence from five other teams

<p>
  <a href="https://haltpay.vercel.app"><img alt="Live site" src="https://img.shields.io/badge/live%20site-haltpay.vercel.app-1F3A8A?style=for-the-badge&logo=vercel&logoColor=white"></a>
</p>

<p>
  <img alt="JavaScript" src="https://img.shields.io/badge/JavaScript-ES%20modules-1F3A8A?logo=javascript&logoColor=white">
  <img alt="No build step" src="https://img.shields.io/badge/build-none-1F3A8A">
  <img alt="Vercel" src="https://img.shields.io/badge/hosting-Vercel-000000?logo=vercel&logoColor=white">
  <img alt="Machine learning" src="https://img.shields.io/badge/ML-isolation%20forest%20%C2%B7%20naive%20Bayes-C2652A">
  <img alt="Language model" src="https://img.shields.io/badge/LLM-Google%20Gemini-C2652A?logo=googlegemini&logoColor=white">
  <img alt="Accessibility" src="https://img.shields.io/badge/accessibility-axe--core%20clean-1F3A8A">
  <img alt="Tests" src="https://img.shields.io/badge/checks-388%20passing-18794E">
</p>

<p>
  <a href="#links">Links</a> ·
  <a href="#the-business-problem">Problem</a> ·
  <a href="#try-it-in-30-seconds">Try it</a> ·
  <a href="#product-tour">Tour</a> ·
  <a href="#features">Features</a> ·
  <a href="#interactive-charts">Charts</a> ·
  <a href="#how-it-works">How it works</a> ·
  <a href="#architecture">Architecture</a> ·
  <a href="#quick-start">Quick start</a> ·
  <a href="#deployment">Deployment</a> ·
  <a href="#sample-outputs">Sample outputs</a> ·
  <a href="#security-and-privacy">Security</a>
</p>

<img src="docs/screenshots/overview.png" alt="Overview: KPI cards with trend lines, a ring chart of the payment run by decision, open cases by severity, open cases with owners and recent case activity" width="100%">

<sub><i>The Overview: what is on hold in this week's run, trends for each headline figure, open cases by severity, and the latest activity from every team. Every chart shows its figures on hover.</i></sub>

</div>

---

## Links

| | |
| :--- | :--- |
| Live application | [haltpay.vercel.app](https://haltpay.vercel.app) |
| Product tour | [haltpay.vercel.app/#/app/tour](https://haltpay.vercel.app/#/app/tour) |
| AI assistant (Google Gemini) | [haltpay.vercel.app/#/app/assistant](https://haltpay.vercel.app/#/app/assistant) |
| Source code | [github.com/Swe-9/haltpay](https://github.com/Swe-9/haltpay) |
| Technical architecture | [Architecture](#architecture) |
| Deployment instructions | [Quick start](#quick-start) and [Deployment](#deployment) |
| Sample outputs | [docs/sample-outputs](docs/sample-outputs) |
| Screenshots of every page | [docs/screenshots](docs/screenshots) |

## The business problem

**Finance: accounts payable.** Finance releases supplier payments every week and is accountable for every rupee that leaves the bank, but the evidence that a payment is wrong is spread across other teams. The vendor master sits with Procurement, employee records with HR, weighbridge tickets and lab assays with Operations, and payment-instruction emails with IT. Each team checks its own records, so frauds and errors that only show up when records are joined get paid. Organisations lose an estimated 5% of revenue to occupational fraud, typically found only after about 12 months ([ACFE, 2024](https://www.acfe.com/-/media/files/acfe/pdfs/rttn/2024/2024-report-to-the-nations.pdf)), and business email compromise alone caused $2.77 billion of reported losses in 2024 ([FBI IC3, 2024](https://www.ic3.gov/AnnualReport/Reports/2024_IC3Report.pdf)).

HaltPay gives Finance one control point before the payment run. It joins those records, scores every payment and holds the ones that don't add up, so money is stopped before it leaves the bank instead of being chased afterwards. The other teams act as sources of evidence and investigate the cases routed to them; the hold or release decision stays with the Finance Controller.

| Team | Evidence it supplies to Finance | What it catches |
| :--- | :--- | :--- |
| Finance (accounts payable) | Invoices, payments and approvals | Duplicate and split invoices, approval-limit breaches |
| Procurement | Vendor master, bank-detail changes, purchase orders | Shell and duplicate vendors, unverified bank changes |
| HR | Employee master | Vendors that share a PAN, bank account, phone or address with an employee |
| Operations | Weighbridge tickets and lab assays | Over-billed feedstock weight and battery chemistry |
| IT Security | Accounts-payable mailbox | Spoofed bank-change and payment emails |

**Business value on the bundled dataset:** ₹50.7 L held in this week's run (8 of 40 payments), ₹18.3 L recovered this financial year, ₹70.8 L recoverable in open cases and ₹18.2 L of email fraud attempts blocked. The *Value* page turns these into a business case with return on cost and payback.

## Try it in 30 seconds

1. **Open the site.** The portal shows the next payment run, its cut-off and six workspaces, one per function.
2. **Review the run.** Open *Payment run*. Eight of the 40 payments (₹50.7 L) are on hold. Drag the threshold sliders on the risk map to see what else would be held, then select a dot to see how its score adds up.
3. **Open case C-01.** A collection-services vendor shares its PAN, phone number and address with an accounts-payable executive. The activity timeline shows Internal Audit and IT at work on it.
4. **Check the feedstock.** *Feedstock* shows a supplier billing LFP batteries as nickel-rich NMC (the red ribbon) and inflating weighbridge weights.
5. **Approve the run.** Decide the payments in review, then select *Approve run* as Anita Desai, the Finance Controller.
6. **Bring your own data.** *Data & settings* takes CSV, Excel or `.eml` exports from any ERP and maps the columns automatically.

Use **Ctrl K** (or **⌘K**) at any time to jump to a case, supplier, invoice or email.

### Product tour

Prefer to be shown around? Open **Product tour** in the menu, or select *Take the product tour* on the home page. The tour opens each tab in turn and points at 26 features with a short explanation beside each one. Move with **←** and **→** (or Enter), close with **Esc**, or start from any stop. The page stays live, so you can try things as you go, and on a phone the explanation docks at the bottom of the screen.

<div align="center"><img src="docs/screenshots/product-tour.png" alt="Product tour bubble pointing at the payment-run ring on the Overview, with step counter, progress bar, Back and Next buttons and keyboard hints" width="90%"></div>

## Features

<table>
<tr>
<td width="50%" valign="top">

### Payment-run gate
Every scheduled payment gets a score from 0 to 100 and a decision: **Hold**, **Review** or **Release**. The score can be traced to each exception and its weight. Overrides are recorded, and only the Finance Controller can approve the run once nothing is left in review.

### Cases and workflow
Exceptions become cases with an owner, a due date, a status and an activity timeline. A stage pipeline (open, investigating, payment held, recovery, closed) filters the list. Teams add notes, tick off next steps and draft a memo for the CFO.

### Feedstock reconciliation
End-of-life batteries are bought per kilogram and priced by chemistry. Each invoice is matched to its weighbridge ticket and lab assay. Over-billing is valued at the weighed quantity and the assayed grade.

### Entity links
A map of suppliers, employees and shared PANs, bank accounts, phone numbers and addresses. Drag nodes to rearrange it and hover one to trace its links. It shows a shell vendor at a glance.

### Mailbox screening
Look-alike domains, display-name impersonation, reply-to redirection and bank-change requests are flagged. Each message gets a fraud-intent score, with suspicious phrases highlighted in place.

</td>
<td width="50%" valign="top">

### Vendor master
GSTIN checksum, PAN holder type, duplicate records, shared bank accounts and each supplier's billing history plotted against approval limits.

### Assistant
Plain-English questions about the run, a case, a supplier or a person, answered by Google Gemini from the screening results, with case and document IDs. Gemini also drafts the investigation memos. If the site's Gemini quota runs out, the built-in engine answers and the page offers **Use my own key**: paste a Gemini or OpenAI key, which is tested, kept only in your browser and sent straight to the provider.

### Value
Value held, recovered and still recoverable, broken down by risk type. A business case model with sliders for the key assumptions shows return on cost, payback and 24 months of cumulative net benefit.

### Import any ERP extract
Drop CSV, Excel workbooks (every sheet) or `.eml` files. Tables are recognised and columns mapped from SAP, Oracle, Tally or Zoho-style headers. You can correct the mapping before screening.

### Reports
A PDF assurance report, a CSV hold list for the bank, a CSV risk register and Markdown investigation memos.

</td>
</tr>
</table>

<div align="center">

| Payment run | Case |
| :---: | :---: |
| <img src="docs/screenshots/payment-run.png" alt="Payment-run risk map: every payment plotted by risk score and amount, with draggable hold and review thresholds and a summary of what would be held" width="100%"> | <img src="docs/screenshots/case.png" alt="Case C-01 with the stage pipeline, score, status, owner, exceptions, activity timeline and next steps" width="100%"> |
| **Feedstock reconciliation** | **Mailbox screening** |
| <img src="docs/screenshots/feedstock.png" alt="Feedstock: weighbridge variance for every lot with the tolerance band, and a flow chart of billed chemistry against lab assay" width="100%"> | <img src="docs/screenshots/mailbox.png" alt="Mailbox summary ring and warning signs, and a spoofed email with the look-alike domain compared to the domain on file" width="100%"> |

</div>

## Interactive charts

Every chart is drawn in the browser as SVG with no chart library. Hovering or focusing any bar, dot, ribbon or cell shows its figures, and figures count up and charts draw in when a page opens. All motion is skipped for people who turn on reduced motion in their system settings.

| Page | Chart | What you can do |
| :--- | :--- | :--- |
| Overview | Trend lines in KPI cards, payment-run ring, severity ring, weekly runs, control heat map | Select a ring segment to open those payments or cases; hover a month to see exceptions per control |
| Payment run | Risk map (score against amount) | Drag the hold and review thresholds to see what would change, then apply them; select a dot to open the invoice |
| Invoice | Score gauge and build-up | See how each exception moves the score towards the hold line |
| Cases | Stage pipeline | Select a stage to filter the case list |
| Feedstock | Weighbridge variance plot, chemistry flow | Highlight one supplier's lots; trace billed chemistry to the lab result |
| Entity links | Link map | Drag nodes, hover to trace links, reset the layout |
| Vendors | Spend against risk bubble chart | Select a bubble to open the supplier profile |
| Value | Value ring, payback chart | Drag assumption sliders and watch the business case update |
| Methodology | Scoring simulator | Tick exceptions on an imaginary payment and watch the gauge |

<div align="center">

| Score build-up | Scoring simulator |
| :---: | :---: |
| <img src="docs/screenshots/score-build-up.png" alt="Invoice drawer with a score gauge and a build-up chart showing how each exception adds to the score" width="100%"> | <img src="docs/screenshots/scoring.png" alt="Methodology scoring simulator with exception checkboxes, a gauge and the noisy-OR formula" width="100%"> |
| **Spend and risk** | **Business case** |
| <img src="docs/screenshots/vendors.png" alt="Bubble chart of suppliers by amount billed and risk score, sized by number of invoices" width="100%"> | <img src="docs/screenshots/value.png" alt="Value page with a ring chart by risk type, assumption sliders and a cumulative net benefit chart with the payback month marked" width="100%"> |
| **Assistant (Google Gemini)** | **Data & settings** |
| <img src="docs/screenshots/assistant.png" alt="Assistant answering which cases need action first, with a table of cases, amounts and actions, answered by Google Gemini" width="100%"> | <img src="docs/screenshots/data-settings.png" alt="Data and settings page with file import, current data, thresholds and the choice of AI model" width="100%"> |

</div>

## How it works

```mermaid
flowchart LR
  A[Accounts payable] --> R
  V[Vendor master and change log] --> R
  P[Purchase orders] --> R
  G[Weighbridge and lab assays] --> R
  H[Employee master] --> R
  M[AP mailbox] --> R
  R[Resolve entities] --> C[42 checks across 10 controls]
  C --> S[Score each payment]
  S --> D{Hold, review or release}
  S --> K[Cases with owners and timelines]
  K --> L[Outcomes update the weights]
  L --> S
```

1. **Resolve.** Suppliers, employees and bank accounts are linked across sources by PAN (including the PAN inside a GSTIN), bank account, phone number and address. Names and addresses are compared with fuzzy matching.
2. **Check.** 42 checks map to 10 internal controls, such as duplicate prevention, three-way match, delegation of authority, segregation of duties, bank-change verification, conflict of interest and feedstock reconciliation.
3. **Score.** Exceptions combine as `score = 100 × (1 − Π(1 − wᵢ))`. A score of 70 or more is held and 35 to 69 goes to review. Every score lists its exceptions.
4. **Learn.** When a case is confirmed or dismissed, the weights of its checks are updated and every payment is re-scored.

<details>
<summary><b>The analytics behind a score</b></summary>

<br>

| Question | Method |
| :--- | :--- |
| Is this supplier one of our employees? | PAN, bank account, phone and address matching against the employee master |
| Is this invoice a duplicate? | Normalised invoice numbers (separators, prefixes and leading zeros removed); duplicate vendor records resolved first |
| Is the billing manipulated? | Bunching test just below approval limits (binomial against neighbouring bands), robust z-scores on log amounts, Benford first-digit test, sequential invoice numbers |
| Is the payment unusual overall? | Isolation forest (120 trees) over ten behavioural features, with the features that drove each outlier |
| Is the feedstock billed correctly? | Invoiced kilograms against weighbridge net weight (1% tolerance), billed chemistry against the lab assay, valued at reference rates from clean lots |
| Is the email genuine? | Look-alike domains (homoglyph and edit distance), display-name impersonation, reply-to mismatch, and a naive Bayes text classifier |

</details>

<details>
<summary><b>Control library</b></summary>

<br>

| ID | Control | Owner |
| :--- | :--- | :--- |
| AP-01 | Duplicate invoice prevention | Finance |
| AP-02 | Three-way match: PO, goods receipt, invoice | Finance |
| AP-03 | Delegation of financial authority | Finance |
| AP-04 | Segregation of duties | Finance |
| VM-01 | Vendor master integrity | Procurement |
| VM-02 | Bank-detail change verification | Procurement |
| HR-01 | Employee-vendor conflict of interest | HR |
| OP-01 | Feedstock weight and chemistry reconciliation | Operations |
| IT-01 | Payment-instruction email screening | IT Security |
| IA-01 | Behavioural anomaly monitoring | Internal Audit |

</details>

## Architecture

HaltPay is a single-page web application. All screening runs in the browser; Vercel serves the static files and one optional serverless function.

```mermaid
flowchart LR
  F[ERP extracts<br>CSV, Excel, .eml] --> I
  subgraph B[Browser]
    I[Import and column mapping<br>schema.js, data.js] --> E[Detection engine<br>engine.js, ml.js, graph.js]
    E --> U[Views and charts<br>app.js, charts.js, fx.js]
    E <--> S[(IndexedDB and<br>localStorage)]
    U --> R[Reports<br>report.js]
    U --> AI[Assistant and memos<br>ai.js]
  end
  subgraph V[Vercel]
    H[Static hosting and CDN<br>security headers]
    P[Serverless function<br>/api/ai]
  end
  H --> U
  R --> O[PDF, CSV, Markdown]
  AI -. optional, summarised findings only .-> P -.-> L[OpenAI-compatible model]
```

| Layer | What it does |
| :--- | :--- |
| Import (`schema.js`, `data.js`) | Recognises each table, maps ERP column names, parses Excel through SheetJS and emails from `.eml`, and keeps the dataset in IndexedDB |
| Detection engine (`engine.js`) | Entity resolution, 42 checks across 10 controls, noisy-OR scoring, case grouping and weight learning from case outcomes |
| Machine learning (`ml.js`) | Isolation forest for unusual payments, naive Bayes classifier for email intent, Benford and binomial tests |
| Interface (`app.js`, `charts.js`, `fx.js`, `graph.js`) | Role-based workspaces, interactive SVG charts and the entity-link map, with no framework or chart library |
| Assistant (`ai.js`, `api/ai.js`) | Answers questions and drafts memos with Google Gemini through the serverless proxy, which keeps the key on the server, accepts requests only from the site, limits each visitor and falls back to a second model when one is busy. Visitors can instead use their own Gemini or OpenAI key, called straight from the browser. Without any model, the built-in engine answers |
| Reports (`report.js`) | PDF assurance report (jsPDF), CSV hold list and risk register, Markdown memos |

<details>
<summary><b>Where the AI is</b></summary>

<br>

| Technique | Used for |
| :--- | :--- |
| Unsupervised anomaly detection (isolation forest, 120 trees, 10 behavioural features) | Flags payments unlike anything else, with the features that made each one unusual |
| Text classification (naive Bayes) and look-alike domain detection | Scores payment-instruction emails for fraud intent and spots spoofed sender domains |
| Fuzzy entity resolution (Jaro-Winkler, token similarity, PAN, GSTIN, bank and phone keys) | Links suppliers, employees and bank accounts across functions even when written differently |
| Statistical tests (Benford's law, binomial bunching test, robust z-scores) | Detects billing manipulated to stay under approval limits |
| Learning from outcomes | Confirmed and dismissed cases update the weight of each check, and every payment is re-scored |
| Large language model (Google Gemini `gemini-3.1-flash-lite`, falling back to `gemini-3.5-flash-lite`) | Plain-English questions and investigation memos, grounded in the screening results with case and document IDs |

</details>

**Design decisions**

- **Processing in the browser.** Ledgers, bank details and salary accounts never leave the device, and there is no database to secure.
- **No build step and no framework.** The deployed site is about 0.5 MB, loads quickly and is easy to review.
- **Explainable scoring.** Every hold lists the exceptions and source records behind it. The software recommends; the Finance Controller decides.

**Why a web app rather than a mobile or desktop app**

- **One link, no install.** Every role opens the same URL on a laptop or phone; there is nothing to download and no app-store review.
- **Fits how finance teams work.** Accounts payable already works in browser-based ERP and banking portals.
- **Instant updates.** A fix or new check reaches every user on the next page load, with free global hosting, HTTPS and security headers on Vercel.
- **Still private.** Files are processed on the device, as a native app would do, without separate builds for Windows, macOS, Android and iOS. The layout is tested at phone width.

## Quick start

The site is plain HTML, CSS and JavaScript modules. There is nothing to install or build.

```bash
cd haltpay-website
node tests/serve.mjs 8094        # then open http://127.0.0.1:8094
```

Any static file server works. `tests/serve.mjs` also applies the production security headers from `vercel.json`.

<details>
<summary><b>All commands</b></summary>

<br>

| Command | What it does |
| :--- | :--- |
| `node tests/serve.mjs 8094` | Serve the site locally with production headers |
| `node --test tests/engine.test.mjs tests/api.test.mjs` | Detection engine and AI proxy tests (16) |
| `node tests/browser.test.mjs http://127.0.0.1:8094` | End-to-end journeys in Chrome (23 checks, needs Playwright) |
| `node tests/audit.test.mjs http://127.0.0.1:8094 <fixtures> <axe.min.js>` | Every page, control, chart interaction, upload, export and setting, the AI model fallback and own-key flow, the product tour, plus axe accessibility (349 checks) |
| `node scripts/generate-data.mjs` | Rebuild the bundled dataset in `data/` and `tests/expected-findings.json` |

</details>

## Deployment

**Vercel CLI**

```bash
npm i -g vercel
cd haltpay-website
vercel deploy --prod
```

**From GitHub.** Import the repository in Vercel with framework preset **Other**, no build command, and this folder as the root directory.

The site works without environment variables; the Assistant then uses its built-in engine. To connect a language model, set these and redeploy. The live site uses Google Gemini through its OpenAI-compatible endpoint (`OPENAI_BASE_URL=https://generativelanguage.googleapis.com/v1beta/openai`, `OPENAI_MODEL=gemini-3.1-flash-lite,gemini-3.5-flash-lite`).

| Variable | Purpose |
| :--- | :--- |
| `OPENAI_API_KEY` | Enables `/api/ai` (an OpenAI key, or a Google AI Studio key for Gemini) |
| `OPENAI_BASE_URL` | Any OpenAI-compatible endpoint (default `https://api.openai.com/v1`) |
| `OPENAI_MODEL` | Default `gpt-4o-mini`; a comma-separated list is tried in order when a model is busy or over quota |
| `ACCESS_CODE` | Optional code that users must enter before the hosted model is used |
| `ALLOW_MODEL_OVERRIDE` | `true` lets users choose the model name |
| `ALLOWED_ORIGINS` | Optional extra sites allowed to call `/api/ai`; the site itself is always allowed |
| `RATE_LIMIT` | Questions per visitor per 10 minutes (default 40) |

The deployed site is about 0.5 MB. `tests/`, `scripts/` and `docs/` are excluded by `.vercelignore`.

## Sample outputs

Exported from the live application with the bundled dataset, in [`docs/sample-outputs`](docs/sample-outputs):

| File | What it is |
| :--- | :--- |
| [`payment-assurance-report.pdf`](docs/sample-outputs/payment-assurance-report.pdf) | The PDF assurance report: executive summary with value and return on cost, payment-run decisions, cases, and method and limitations |
| [`hold-list.csv`](docs/sample-outputs/hold-list.csv) | Every payment in the run with its decision, score, case and reasons, ready for the bank |
| [`risk-register.csv`](docs/sample-outputs/risk-register.csv) | Every flagged invoice with its score, case and the evidence behind each exception |
| [`investigation-memo-C-01.md`](docs/sample-outputs/investigation-memo-C-01.md) | The memo for case C-01, a supplier linked to an accounts-payable employee, drafted by Google Gemini from the case evidence |

Screenshots of every page, including the home page, the Assistant and the product tour, are in [`docs/screenshots`](docs/screenshots).

## Security and privacy

- **Processing stays in the browser.** Imported files are parsed on the device and stored in IndexedDB. There is no application database.
- **Minimal data to models.** Gemini receives summarised findings, never raw ledgers or salary accounts. The API key stays on the server, the function answers only requests from this site, and each visitor is limited to 40 questions per 10 minutes. A visitor's own key is stored only in their browser and sent directly to Google or OpenAI, never to HaltPay's server; *Forget my key* removes it.
- **Security headers.** The site sends a strict Content-Security-Policy, HSTS, `X-Frame-Options: DENY`, `nosniff` and a restrictive Permissions-Policy. It is also excluded from search engines (`robots.txt` and `noindex`).
- **Explainable decisions.** Every hold lists its exceptions and source records, overrides are logged, and the final hold or release decision stays with the Finance Controller.

<details>
<summary><b>Project structure</b></summary>

<br>

```
index.html            application shell
404.html              not-found page
assets/app.css        design system
assets/js/app.js      routing, roles, views and interactions
assets/js/engine.js   checks, controls, entity resolution, scoring, cases, learning
assets/js/ml.js       isolation forest, naive Bayes, Benford, binomial tail
assets/js/schema.js   tables, column mapping, .eml parsing
assets/js/data.js     file import, bundled dataset, browser storage
assets/js/graph.js    entity-link map, dragging and link tracing
assets/js/charts.js   SVG charts: rings, trend lines, columns, scatter, gauge, flows, heat map
assets/js/fx.js       tooltips, count-up figures, entry motion
assets/js/tour.js     guided product tour: spotlight, bubbles, arrow-key navigation
assets/js/ai.js       assistant and memo drafting
assets/js/report.js   PDF and CSV exports
api/ai.js             optional hosted-model proxy (Vercel function)
data/                 bundled dataset and import templates
tests/                engine, API, browser and audit tests
scripts/              dataset builder
```

</details>

## Known limitations

- Exceptions are risk indicators. They justify holding a payment and investigating; they are not findings against any person.
- Links through relatives or third parties are invisible unless they share an identifier.
- GSTIN and PAN checks apply to Indian records; other tax IDs are not validated.
- Feedstock reference rates come from the dataset's clean lots, not live market prices.
- Browser storage belongs to one device; there is no multi-user server.
- The assistant has no sign-in: anyone with the link can ask questions. The per-visitor limit is kept in memory for each function instance, so it slows misuse rather than enforcing a strict quota. Set `ACCESS_CODE` to require a code.
- Reverra Materials, its people, suppliers and figures are illustrative.
