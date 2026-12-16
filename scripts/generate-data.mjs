// Builds the bundled dataset for Reverra Materials Pvt Ltd, a lithium-ion battery recycler in Chakan, Pune:
// 12 months of records from six functions, including seeded fraud and error scenarios used by the tests.
// Output: data/*.csv and tests/expected-findings.json.   Run: node scripts/generate-data.mjs
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { gstinChecksum, isoDate, isoDateTime, rng, toCSV, DAY } from "../assets/js/util.js";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const R = rng(20261216);
const pick = (a) => a[Math.floor(R() * a.length)];
const ri = (a, b) => a + Math.floor(R() * (b - a + 1));
const gauss = () => { let u = 0, v = 0; while (!u) u = R(); while (!v) v = R(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); };
const poisson = (l) => { let k = 0, p = 1; const L = Math.exp(-l); do { k++; p *= R(); } while (p > L); return k - 1; };
const weighted = (pairs) => { let x = R() * pairs.reduce((s, p) => s + p[1], 0); for (const [v, w] of pairs) { x -= w; if (x <= 0) return v; } return pairs[0][0]; };
const D = (s) => new Date(Date.UTC(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10), +(s.slice(11, 13) || 0), +(s.slice(14, 16) || 0)));
const at = (d, h, m) => new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), h, m));
const addDays = (d, n) => new Date(+d + n * DAY);
const workday = (d) => (d.getUTCDay() === 0 ? addDays(d, 1) : d);
const nextFriday = (d) => addDays(d, (5 - d.getUTCDay() + 7) % 7);
const officeTime = (d) => at(workday(d), ri(9, 18), pick([0, 5, 10, 15, 20, 25, 30, 35, 40, 45, 50, 55]));
const inr = (n) => Math.round(n).toLocaleString("en-IN");

const START = D("2025-12-01"), AS_OF = D("2026-12-16"), RUN = D("2026-12-19"), LAST_RUN = D("2026-12-12"), RUN_COVERS = D("2026-12-26");
const DOMAIN = "reverra.in";
const L = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
const panOf = (type, initial) => `${L[ri(0, 25)]}${L[ri(0, 25)]}${L[ri(0, 25)]}${type}${initial}${ri(1000, 9999)}${L[ri(0, 25)]}`;
const gstinOf = (state, pan, n = 1) => { const f = `${state}${pan}${n}Z`; return f + gstinChecksum(f); };
const acct = () => `${ri(1, 9)}${Array.from({ length: ri(10, 13) }, () => ri(0, 9)).join("")}`;
const BANKS = ["HDFC0", "ICIC0", "SBIN0", "UTIB0", "KKBK0", "BARB0", "PUNB0", "YESB0", "CNRB0", "IDIB0"];
const ifsc = () => `${pick(BANKS)}${ri(100000, 999999)}`;
const mobile = () => `${pick(["98", "97", "99", "90", "88", "70", "93", "95"])}${ri(10000000, 99999999)}`;

// ---------------------------------------------------------------------------------------------
// HR: employee master
// ---------------------------------------------------------------------------------------------
const LOCALITIES = [["Kothrud", "411038"], ["Baner", "411045"], ["Aundh", "411007"], ["Hadapsar", "411028"], ["Wakad", "411057"], ["Pimple Saudagar", "411027"],
  ["Viman Nagar", "411014"], ["Shivajinagar", "411005"], ["Karve Nagar", "411052"], ["Warje", "411058"], ["Bavdhan", "411021"], ["Chinchwad", "411033"],
  ["Nigdi", "411044"], ["Akurdi", "411035"], ["Bhosari", "411026"], ["Kharadi", "411014"], ["Chakan", "410501"], ["Moshi", "412105"]];
const SOCIETIES = ["Shubham", "Gokul", "Mangalmurti", "Om Shanti", "Ganesh Kripa", "Shree Siddhi", "Anand Vihar", "Saptashrungi", "Vrindavan", "Laxmi Niwas", "Panchavati", "Sukhwani"];
const empAddress = () => { const [loc, pin] = pick(LOCALITIES); return `Flat ${ri(1, 40)}${pick(["", "", "A", "B"])}, ${pick(SOCIETIES)} ${pick(["Apartments", "Residency", "Co-op Housing Society", "Heights"])}, ${loc}, Pune ${pin}`; };
const FIRST = ["Amit", "Priya", "Rahul", "Neha", "Sachin", "Kavita", "Nikhil", "Swati", "Ajay", "Deepa", "Manoj", "Shweta", "Prashant", "Rupali", "Ganesh", "Aarti", "Sandeep", "Vaishali",
  "Mahesh", "Poonam", "Tushar", "Snehal", "Yogesh", "Madhuri", "Abhijit", "Ashwini", "Rajesh", "Pallavi", "Omkar", "Bhakti", "Vinod", "Komal", "Hemant", "Jyoti", "Santosh", "Prachi"];
const LAST = ["Patil", "Deshmukh", "Joshi", "Kulkarni", "Pawar", "Jadhav", "Shinde", "Gaikwad", "More", "Chavan", "Bhosale", "Sawant", "Kale", "Pande", "Thakur", "Wagh", "Gokhale", "Apte", "Sharma", "Gupta"];

const KEY_STAFF = [
  ["meera.iyer", "Meera Iyer", "Finance", "Chief Financial Officer", 10000000],
  ["anita.desai", "Anita Desai", "Finance", "Financial Controller", 500000],
  ["rohit.mehra", "Rohit Mehra", "Finance", "Accounts Payable Executive", 0],
  ["sneha.kulkarni", "Sneha Kulkarni", "Finance", "Accounts Payable Executive", 0],
  ["imran.shaikh", "Imran Shaikh", "Finance", "Accounts Payable Executive", 0],
  ["suresh.nair", "Suresh Nair", "Procurement", "Procurement Manager", 500000],
  ["pooja.verma", "Pooja Verma", "Procurement", "Vendor Master Executive", 0],
  ["rajiv.kapoor", "Rajiv Kapoor", "Procurement", "Head of Feedstock Sourcing", 2000000],
  ["vikram.rao", "Vikram Rao", "Operations", "Plant Head, Chakan", 1000000],
  ["kiran.joshi", "Kiran Joshi", "Operations", "Maintenance Manager", 200000],
  ["farhan.ali", "Farhan Ali", "Operations", "Reverse Logistics Manager", 300000],
  ["priya.sharma", "Priya Sharma", "Quality", "Quality & Lab Manager", 100000],
  ["nisha.menon", "Nisha Menon", "HR", "HR Manager", 100000],
  ["arjun.bhatt", "Arjun Bhatt", "IT", "IT & Security Manager", 150000],
  ["kavya.rao", "Kavya Rao", "Internal Audit", "Head of Internal Audit", 0],
  ["rahul.deshpande", "Rahul Deshpande", "Procurement", "Head of Procurement", 0],
];
const employees = [];
KEY_STAFF.forEach(([uid, name, dept, desig, limit], i) => {
  const last = name.split(" ")[1];
  employees.push({ emp_id: `E${1001 + i}`, user_id: uid, name, department: dept, designation: desig, pan: panOf("P", last[0]), phone: mobile(),
    email: `${uid}@${DOMAIN}`, address: empAddress(), bank_account: acct(), ifsc: ifsc(), approval_limit: limit, joined_on: isoDate(D(`20${ri(12, 23)}-0${ri(1, 9)}-${ri(10, 28)}`)) });
});
const rohit = employees.find((e) => e.user_id === "rohit.mehra");
Object.assign(rohit, { pan: "AQRPM4821K", phone: "9822041736", address: "Flat 12, Sai Krupa Apartments, Paud Road, Kothrud, Pune 411038", joined_on: "2021-08-02" });
const DEPTS = [["Production", 18], ["Quality", 6], ["Stores", 5], ["Maintenance", 6], ["EHS", 3], ["HR", 3], ["IT", 3], ["Sales", 4], ["Process R&D", 5], ["Logistics", 3], ["Finance", 2], ["Procurement", 2]];
let eid = 1001 + employees.length;
for (const [dept, n] of DEPTS) for (let i = 0; i < n; i++) {
  const f = pick(FIRST), l = pick(LAST), uid = `${f}.${l}${ri(1, 99)}`.toLowerCase();
  employees.push({ emp_id: `E${eid++}`, user_id: uid, name: `${f} ${l}`, department: dept, designation: pick(["Engineer", "Senior Engineer", "Executive", "Supervisor", "Officer", "Technician", "Chemist"]),
    pan: panOf("P", l[0]), phone: mobile(), email: `${uid}@${DOMAIN}`, address: empAddress(), bank_account: acct(), ifsc: ifsc(), approval_limit: 0, joined_on: isoDate(D(`20${ri(10, 25)}-0${ri(1, 9)}-${ri(10, 28)}`)) });
}

// ---------------------------------------------------------------------------------------------
// Procurement: vendor master
// ---------------------------------------------------------------------------------------------
const CATS = {
  feedstock: { terms: 15 },
  chemicals: { mean: 520000, sd: 0.3, pm: 2.2, terms: 45, desc: ["Sulphuric acid 98% - tanker load", "Hydrogen peroxide 50% - IBC", "Caustic soda lye 48% - tanker load", "Soda ash dense - 50 kg bags", "Organic extractant - drums"] },
  hazmat: { mean: 72000, sd: 0.45, pm: 3.0, terms: 30, desc: ["Class 9 DG transport UN3480 - Bengaluru to Chakan", "Class 9 DG transport UN3171 - Hosur to Chakan", "Reverse logistics - dealer pickups, Pune region", "Black mass dispatch - Chakan to JNPT"] },
  shredder: { mean: 115000, sd: 0.45, pm: 1.3, terms: 45, desc: ["Shredder knives - hardened, set of 12", "Hammer mill liners", "Granulator screens 8 mm"] },
  filtration: { mean: 210000, sd: 0.4, pm: 1.2, terms: 45, desc: ["Filter press cloths - polypropylene", "Filter press plates - recessed", "Cartridge filters - acid service"] },
  pumps: { mean: 160000, sd: 0.45, pm: 0.8, terms: 45, desc: ["PVDF acid-resistant pumps", "Diaphragm valves - PTFE lined", "Leach tank agitator seals"] },
  automation: { mean: 265000, sd: 0.45, pm: 0.5, terms: 45, desc: ["PLC and HMI upgrade - leach section", "pH and ORP analysers", "Servo drives and sensors - sorting line"] },
  electricals: { mean: 58000, sd: 0.5, pm: 1.0, terms: 30, desc: ["Electrical maintenance - MCC panel", "Cables and lugs", "Flameproof LED fittings - battery store"] },
  maintenance: { mean: 46000, sd: 0.5, pm: 1.2, terms: 30, desc: ["Preventive maintenance - scrubber blowers", "Crystalliser descaling", "Dryer burner servicing"] },
  lab: { mean: 68000, sd: 0.35, pm: 1.6, terms: 30, desc: ["ICP-OES assay - black mass samples", "Moisture and carbon analysis - black mass", "Electrolyte residue testing"] },
  labinst: { mean: 85000, sd: 0.5, pm: 0.6, terms: 45, desc: ["Lab consumables - ICP standards", "Moisture analyser servicing", "Glassware and crucibles"] },
  packaging: { mean: 52000, sd: 0.22, pm: 2.6, terms: 30, desc: ["UN-rated FIBC jumbo bags - black mass", "Antistatic liners", "Pallet wrap and strapping"] },
  drums: { mean: 64000, sd: 0.3, pm: 1.4, terms: 30, desc: ["UN-certified HDPE drums - electrolyte", "Steel drums with sand - damaged cells"] },
  firesafety: { mean: 88000, sd: 0.4, pm: 0.8, terms: 30, desc: ["Lithium fire suppression - aerosol units refill", "Thermal imaging camera AMC", "Fire blankets and sand buckets"] },
  waste: { mean: 92000, sd: 0.3, pm: 1.0, terms: 30, desc: ["Hazardous waste disposal - ETP sludge (TSDF)", "Plastic casing scrap removal"] },
  etp: { fixed: 285000, terms: 30, desc: ["ZLD plant operation and maintenance - monthly"] },
  it: { mean: 145000, sd: 0.3, pm: 1.0, terms: 30, desc: ["ERP and LIMS support - monthly AMC", "Network and firewall support", "Laptop lease rentals"] },
  security: { fixed: 360000, terms: 30, desc: ["Security services - monthly"] },
  housekeeping: { fixed: 242000, terms: 30, desc: ["Facility management services - monthly"] },
  canteen: { mean: 305000, sd: 0.08, monthly: true, terms: 15, desc: ["Canteen services - monthly"] },
  utilities: { mean: 2480000, sd: 0.1, monthly: true, terms: 15, noPO: true, desc: ["Electricity charges - HT connection, Chakan"] },
  rent: { fixed: 450000, terms: 7, noPO: true, desc: ["Warehouse rent - Chakan feedstock yard"] },
  weighbridge: { mean: 38000, sd: 0.3, pm: 0.35, terms: 30, desc: ["Weighbridge calibration and stamping"] },
  consultants: { mean: 175000, sd: 0.2, pm: 0.34, terms: 30, desc: ["EPR compliance and CPCB filings - quarterly", "Statutory audit support"] },
  courier: { mean: 11500, sd: 0.4, pm: 3.0, terms: 30, desc: ["Courier charges"] },
  gases: { mean: 37000, sd: 0.3, pm: 2.0, terms: 30, desc: ["Nitrogen for inerting - shredder", "Argon and calibration gases"] },
  travel: { mean: 72000, sd: 0.5, pm: 1.0, terms: 30, desc: ["Air tickets - supplier audits", "Hotel bookings - OEM visits"] },
  stationery: { mean: 14500, sd: 0.4, pm: 1.0, terms: 30, desc: ["Office stationery and printing"] },
  water: { mean: 9800, sd: 0.2, pm: 2.0, terms: 15, noPO: true, desc: ["Water tanker supply"] },
};
const CITIES = { Pune: ["27", "Plot {n}, MIDC Bhosari, Pune 411026", "Gat No {n}, Chakan Industrial Area, Pune 410501", "Unit {n}, Hadapsar Industrial Estate, Pune 411013"],
  Mumbai: ["27", "Gala {n}, Andheri East, Mumbai 400093", "Unit {n}, Turbhe MIDC, Navi Mumbai 400705"], Nashik: ["27", "Plot {n}, Ambad MIDC, Nashik 422010"],
  Ahmedabad: ["24", "Plot {n}, GIDC Vatva, Ahmedabad 382445"], Bengaluru: ["29", "No {n}, Peenya Industrial Area, Bengaluru 560058"], Hosur: ["33", "No {n}, SIPCOT Phase II, Hosur 635109"],
  Vapi: ["24", "Plot {n}, GIDC Vapi 396195"] };
// [name, category, city, PAN type (C company / F firm / P proprietor), email domain]
const VENDORS = [
  ["Shreeji Chemicals & Acids", "chemicals", "Vapi", "F", "shreejichem.com"], ["Deccan Peroxides Pvt Ltd", "chemicals", "Pune", "C", "deccanperoxides.in"],
  ["Western Alkalies Ltd", "chemicals", "Mumbai", "C", "westernalkalies.com"], ["Indus Process Chemicals", "chemicals", "Ahmedabad", "F", "indusprocesschem.in"],
  ["Kaveri E-Waste Aggregators", "feedstock", "Bengaluru", "F", "kaveriewaste.in"], ["Sahyadri E-Cycle LLP", "feedstock", "Pune", "F", "sahyadriecycle.in"],
  ["Voltwise Cell Manufacturing Pvt Ltd", "feedstock", "Hosur", "C", "voltwisecells.com"], ["Mobilis EV Service Network Pvt Ltd", "feedstock", "Pune", "C", "mobilisev.in"],
  ["Sai Shakti E-Waste Traders", "feedstock", "Nashik", "F", "saishaktiewaste.in"],
  ["Sterling Blades & Spares", "shredder", "Mumbai", "F", "sterlingblades.co.in"], ["Deccan Filtration Systems Pvt Ltd", "filtration", "Pune", "C", "deccanfiltration.com"],
  ["Hindustan Pumps & Valves", "pumps", "Ahmedabad", "F", "hindpumps.in"], ["Optimus Process Automation Pvt Ltd", "automation", "Bengaluru", "C", "optimusprocess.com"],
  ["Patel Hazmat Logistics", "hazmat", "Ahmedabad", "F", "patelhazmat.com"], ["Safeline DG Movers Pvt Ltd", "hazmat", "Mumbai", "C", "safelinedg.com"],
  ["Sahyadri Roadways", "hazmat", "Pune", "F", "sahyadriroadways.in"], ["Om Sai Electricals", "electricals", "Pune", "P", "omsaielectricals.in"],
  ["Gurukrupa Engineering Services", "maintenance", "Pune", "P", "gurukrupaengg.com"], ["Techno Mech Services Pvt Ltd", "maintenance", "Pune", "C", "technomech.co.in"],
  ["Accurate Analytical Labs", "lab", "Pune", "F", "accuratelabs.in"], ["Metro Lab Instruments", "labinst", "Mumbai", "F", "metrolabinst.in"],
  ["Bharat Polysacks", "packaging", "Pune", "F", "bharatpolysacks.in"], ["Supreme Drums & Containers", "drums", "Nashik", "F", "supremedrums.in"],
  ["Safeguard Fire & Safety Systems", "firesafety", "Mumbai", "F", "safeguardfire.com"], ["Green Earth Waste Management", "waste", "Pune", "F", "greenearthwm.in"],
  ["AquaPure ETP Services Pvt Ltd", "etp", "Pune", "C", "aquapureetp.com"], ["Cloudnine Infotech Pvt Ltd", "it", "Pune", "C", "cloudnineinfotech.com"],
  ["Shield Security Services Pvt Ltd", "security", "Pune", "C", "shieldsecurity.in"], ["Sparkle Facility Management Pvt Ltd", "housekeeping", "Pune", "C", "sparklefm.com"],
  ["Annapurna Caterers", "canteen", "Pune", "P", "annapurnacaterers.in"], ["Pune Power Distribution Co Ltd", "utilities", "Pune", "C", "punepower.co.in"],
  ["Lakshmi Estates", "rent", "Pune", "F", "lakshmiestates.in"], ["Precise Weighbridge Services", "weighbridge", "Pune", "F", "preciseweigh.in"],
  ["KPS & Associates", "consultants", "Pune", "F", "kpsassociates.in"], ["Blue Arrow Couriers", "courier", "Pune", "F", "bluearrowcouriers.in"],
  ["Pune Industrial Gases", "gases", "Pune", "F", "puneindgases.com"], ["Skyway Travels", "travel", "Pune", "F", "skywaytravels.in"],
  ["Saraswati Stationers", "stationery", "Pune", "P", "saraswatistationers.in"], ["Sai Seva Water Suppliers", "water", "Pune", "P", "saisevawater.in"],
  ["Nilkanth Plastics Pvt Ltd", "drums", "Ahmedabad", "C", "nilkanthplastics.com"],
];
const vendors = [];
const vendorCat = new Map(), vendorDomain = new Map();
VENDORS.forEach(([name, cat, city, type, domain], i) => {
  const [state, ...addrs] = CITIES[city];
  const words = name.replace(/&/g, "").split(/\s+/).filter((w) => !/^(pvt|ltd|llp|co)$/i.test(w));
  const pan = panOf(type, (type === "P" ? pick(LAST) : words[0])[0].toUpperCase());
  const id = `V${String(i + 1).padStart(3, "0")}`;
  vendors.push({ vendor_id: id, vendor_name: name, gstin: gstinOf(state, pan), pan, address: pick(addrs).replace("{n}", ri(2, 240)), city, state_code: state,
    phone: R() < 0.5 ? mobile() : `020${ri(20000000, 29999999)}`, email: `${pick(["accounts", "finance", "billing", "sales"])}@${domain}`,
    bank_account: acct(), ifsc: ifsc(), account_name: name, created_on: isoDate(D(`20${ri(19, 24)}-${String(ri(1, 12)).padStart(2, "0")}-${ri(10, 28)}`)),
    created_by: name === "Nilkanth Plastics Pvt Ltd" ? "suresh.nair" : "pooja.verma", status: "Active" }); // one legacy SoD breach
  vendorCat.set(id, cat); vendorDomain.set(id, domain);
});
const V = (name) => vendors.find((v) => v.vendor_name === name);
const shreeji = V("Shreeji Chemicals & Acids"), patel = V("Patel Hazmat Logistics"), western = V("Western Alkalies Ltd"), saiShakti = V("Sai Shakti E-Waste Traders");
Object.assign(shreeji, { bank_account: "50200012345678", ifsc: "HDFC0001234", email: "accounts@shreejichem.com", phone: "02602431566" });
Object.assign(patel, { email: "billing@patelhazmat.com", phone: "9824512277" });
Object.assign(saiShakti, { created_on: "2025-09-18" });

const nv = VENDORS.length;
const patelDup = { ...patel, vendor_id: `V${String(nv + 1).padStart(3, "0")}`, vendor_name: "Patel Hazmat Logistic Services", gstin: gstinOf("27", patel.pan), address: "Office 14, Transport Nagar, Nigdi, Pune 411044",
  city: "Pune", state_code: "27", email: "accounts@patelhazmat.com", created_on: "2026-03-04", created_by: "pooja.verma" };
const shell = { vendor_id: `V${String(nv + 2).padStart(3, "0")}`, vendor_name: "Nexgen Collection Services", gstin: gstinOf("27", rohit.pan), pan: rohit.pan,
  address: "12 Saikrupa Apts, Paud Rd, Kothrud, Pune - 411038", city: "Pune", state_code: "27", phone: "+91 98220 41736", email: "nexgen.collection@gmail.com",
  bank_account: "032101558904", ifsc: "ICIC0000321", account_name: "Nexgen Collection Services", created_on: "2026-05-10", created_by: "rohit.mehra", status: "Active" };
const ghost = { vendor_id: `V${String(nv + 3).padStart(3, "0")}`, vendor_name: "Quickfix Industrial Solutions", gstin: "", pan: "", address: "Shop 4, Gala No 7, Sector 10, Bhosari, Pune 411026",
  city: "Pune", state_code: "27", phone: "7741902263", email: "quickfix.industrial@outlook.com", bank_account: "40118822903", ifsc: "BARB0BHOSAR",
  account_name: "Quickfix Industrial Solutions", created_on: "2026-12-08", created_by: "suresh.nair", status: "Active" };
vendors.push(patelDup, shell, ghost);
vendorCat.set(patelDup.vendor_id, "hazmat");

// ---------------------------------------------------------------------------------------------
// Vendor change log: routine edits, a properly verified bank change, and the seeded BEC change
// ---------------------------------------------------------------------------------------------
const changes = [];
let chn = 1;
const change = (o) => changes.push({ change_id: `CH-${String(chn++).padStart(4, "0")}`, ...o });
for (const [vid, field] of [["V003", "address"], ["V017", "email"], ["V012", "phone"], ["V026", "address"], ["V020", "phone"], ["V035", "email"], ["V009", "address"]]) {
  const v = vendors.find((x) => x.vendor_id === vid);
  const when = officeTime(D(`2026-${String(ri(1, 10)).padStart(2, "0")}-${ri(10, 27)}`));
  change({ vendor_id: vid, changed_at: isoDateTime(when), field, old_value: field === "phone" ? mobile() : field === "email" ? `info@${vendorDomain.get(vid)}` : "Old premises",
    new_value: field === "email" ? v.email : field === "phone" ? v.phone : v.address, requested_via: "vendor portal", requested_by: v.email, changed_by: "pooja.verma", approved_by: "suresh.nair", callback_verified: "Not required", reference: "" });
}
const westernOld = { acct: western.bank_account, ifsc: western.ifsc };
western.bank_account = acct(); western.ifsc = "SBIN0001789";
const westernWhen = "2026-07-14 11:20";
for (const [field, o, n] of [["bank_account", westernOld.acct, western.bank_account], ["ifsc", westernOld.ifsc, western.ifsc]]) {
  change({ vendor_id: western.vendor_id, changed_at: westernWhen, field, old_value: o, new_value: n, requested_via: "vendor portal + signed letter", requested_by: western.email,
    changed_by: "pooja.verma", approved_by: "anita.desai", callback_verified: "Yes - called 022-26251190 (number on file), confirmed with finance head", reference: "E-005" });
}
const BEC = { acct: "917020045612398", ifsc: "UTIB0003345", name: "SC Trading Enterprises", when: "2026-12-12 10:42" };
for (const [field, o, n] of [["bank_account", shreeji.bank_account, BEC.acct], ["ifsc", shreeji.ifsc, BEC.ifsc], ["account_name", shreeji.account_name, BEC.name]]) {
  change({ vendor_id: shreeji.vendor_id, changed_at: BEC.when, field, old_value: o, new_value: n, requested_via: "email", requested_by: "accounts@shreejichern.com",
    changed_by: "sneha.kulkarni", approved_by: "sneha.kulkarni", callback_verified: "No", reference: "E-014" });
}
const shreejiOld = { acct: shreeji.bank_account };
Object.assign(shreeji, { bank_account: BEC.acct, ifsc: BEC.ifsc, account_name: BEC.name });
changes.sort((a, b) => a.changed_at.localeCompare(b.changed_at));
function accountAt(v, date) {
  if (v.vendor_id === shreeji.vendor_id) return date >= D(BEC.when) ? BEC.acct : shreejiOld.acct;
  if (v.vendor_id === western.vendor_id) return date >= D(westernWhen) ? western.bank_account : westernOld.acct;
  return v.bank_account;
}

// ---------------------------------------------------------------------------------------------
// Finance: invoices + POs;  Operations: goods receipts (weighbridge + lab assay)
// ---------------------------------------------------------------------------------------------
const invoices = [], pos = [], receipts = [];
let docN = 510001, poN = 4500211, grnN = 2611001, labN = 7301;
const approverFor = (amount, cat) => {
  if (cat === "feedstock") return amount <= 2000000 ? "rajiv.kapoor" : "meera.iyer";
  if (["maintenance", "electricals", "weighbridge", "waste", "water", "lab", "labinst"].includes(cat) && amount <= 200000) return cat.startsWith("lab") && amount <= 100000 ? "priya.sharma" : "kiran.joshi";
  if (["hazmat", "courier"].includes(cat) && amount <= 300000) return "farhan.ali";
  if (amount <= 500000) return ["it", "consultants", "rent", "security", "housekeeping", "canteen", "stationery", "travel", "courier", "hazmat"].includes(cat) ? "anita.desai" : "suresh.nair";
  if (amount <= 1000000) return "vikram.rao";
  return "meera.iyer";
};
const requesterFor = (cat) => (["maintenance", "electricals", "shredder", "pumps", "automation", "gases", "filtration", "firesafety", "etp"].includes(cat) ? "kiran.joshi"
  : ["hazmat", "courier", "packaging", "drums"].includes(cat) ? "farhan.ali" : ["lab", "labinst", "weighbridge"].includes(cat) ? "priya.sharma" : cat === "it" ? "arjun.bhatt"
    : ["canteen", "security", "housekeeping"].includes(cat) ? "nisha.menon" : cat === "feedstock" ? "rajiv.kapoor" : "suresh.nair");
const fy = (d) => (d.getUTCMonth() >= 3 ? `${String(d.getUTCFullYear()).slice(2)}-${String(d.getUTCFullYear() + 1).slice(2)}` : `${String(d.getUTCFullYear() - 1).slice(2)}-${String(d.getUTCFullYear()).slice(2)}`);
const FORMATS = [(p, n, d) => `${p}/${fy(d)}/${n}`, (p, n, d) => `${p}-${d.getUTCFullYear()}-${String(n).padStart(4, "0")}`, (p, n) => `INV${n}`, (p, n) => `${p}-${n}`, (p, n, d) => `${n}/${fy(d)}`];
const seqState = new Map();
function nextInvoiceNo(v, d) {
  if (!seqState.has(v.vendor_id)) {
    const prefix = v.vendor_name.replace(/&/g, "").split(/\s+/).filter((w) => !/^(pvt|ltd|llp|co)$/i.test(w)).map((w) => w[0]).join("").toUpperCase();
    seqState.set(v.vendor_id, { prefix, n: ri(300, 4000), fmt: pick(FORMATS) });
  }
  const s = seqState.get(v.vendor_id);
  s.n += ri(4, 70); // a real supplier bills many customers, so our invoice numbers are far apart
  return s.fmt(s.prefix, s.n, d);
}

function addInvoice(v, o) {
  const cat = vendorCat.get(v.vendor_id) || "maintenance";
  const spec = CATS[cat] || CATS.maintenance;
  const invDate = o.invoice_date;
  const posting = o.posting_date || officeTime(addDays(invDate, ri(1, 6)));
  const approvedAt = o.approved_at !== undefined ? o.approved_at : officeTime(addDays(posting, ri(0, 4)));
  const due = addDays(invDate, o.terms ?? spec.terms);
  let status, payDate = null;
  if (!approvedAt || approvedAt > AS_OF) status = "Pending approval";
  else {
    const fri = nextFriday(due < approvedAt ? addDays(approvedAt, 1) : due);
    if (fri <= LAST_RUN) { status = "Paid"; payDate = fri; }
    else if (due <= RUN_COVERS) { status = "Scheduled"; payDate = RUN; }
    else status = "Open";
  }
  let po = o.po_number;
  if (po === undefined) {
    const smallNoPO = o.amount < 50000 && R() < 0.04;
    if (!spec.noPO && !smallNoPO) {
      po = `${poN++}`;
      const approver = approverFor(o.amount, cat);
      pos.push({ po_number: po, vendor_id: v.vendor_id, po_date: isoDate(workday(addDays(invDate, -ri(6, 40)))), po_amount: (o.amount * pick([1, 1, 1, 1.02, 1.05, 1.1, 1.18])).toFixed(2),
        requested_by: requesterFor(cat), approved_by: approver === "kiran.joshi" && o.amount > 200000 ? "vikram.rao" : approver, description: o.description });
    } else po = "";
  }
  const row = { doc_id: `AP${docN++}`, vendor_id: v.vendor_id, vendor_name: v.vendor_name, invoice_no: o.invoice_no || nextInvoiceNo(v, invDate), invoice_date: isoDate(invDate),
    posting_date: isoDateTime(posting), amount: o.amount.toFixed(2), po_number: po, description: o.description || pick(spec.desc),
    entered_by: o.entered_by || pick(["rohit.mehra", "sneha.kulkarni", "imran.shaikh", "sneha.kulkarni", "imran.shaikh"]),
    approved_by: status === "Pending approval" ? "" : o.approved_by || approverFor(o.amount, cat), approved_at: status === "Pending approval" ? "" : isoDateTime(approvedAt),
    due_date: isoDate(due), status, payment_date: payDate ? isoDate(payDate) : "", payment_account: payDate ? o.payment_account || accountAt(v, payDate) : "" };
  invoices.push(row);
  return row;
}

// Feedstock: end-of-life batteries bought per kilogram, priced by chemistry. Every lot is weighed at our
// weighbridge and assayed in the lab (LIMS) before the supplier invoice is paid.
const GRADES = {
  NMC: { rate: 210, material: "Spent Li-ion packs - NMC (2W/3W EV)" }, LFP: { rate: 55, material: "Spent Li-ion packs - LFP (e-bus / ESS)" },
  LCO: { rate: 260, material: "Li-ion cells - LCO (consumer electronics)" }, Mixed: { rate: 140, material: "Mixed Li-ion cells - unsorted" },
  "NMC scrap": { rate: 320, material: "Production scrap - NMC electrode foils" },
};
const FEED = {
  "Kaveri E-Waste Aggregators": { lots: 2.0, grades: [["NMC", 0.45], ["LFP", 0.35], ["Mixed", 0.2]], kg: [1500, 6000] },
  "Sahyadri E-Cycle LLP": { lots: 1.6, grades: [["LFP", 0.55], ["NMC", 0.45]], kg: [1200, 5000] },
  "Voltwise Cell Manufacturing Pvt Ltd": { lots: 1.2, grades: [["NMC scrap", 1]], kg: [800, 3000] },
  "Mobilis EV Service Network Pvt Ltd": { lots: 1.0, grades: [["NMC", 0.8], ["LCO", 0.2]], kg: [1000, 4000] },
};
function addFeedstockLot(v, invDate, grade, invoicedKg, o = {}) {
  const g = GRADES[grade];
  const rate = o.rate ?? Math.round(g.rate * (1 + (R() - 0.5) * 0.08));
  const weighed = o.weighed ?? Math.round(invoicedKg * (1 - R() * 0.006)); // normal moisture/tare loss, within tolerance
  const grn = `GRN-${grnN++}`;
  const amount = Math.round(invoicedKg * rate * 1.18);
  const row = addInvoice(v, { invoice_date: invDate, amount, description: `${g.material}, ${grn}, ${invoicedKg.toLocaleString("en-IN")} kg @ Rs ${rate}/kg`, ...o.inv });
  receipts.push({ grn_no: grn, vendor_id: v.vendor_id, po_number: row.po_number, invoice_no: row.invoice_no, received_on: isoDate(addDays(invDate, -ri(0, 2))), material: g.material,
    declared_grade: grade, assay_grade: o.assay ?? grade, invoiced_kg: invoicedKg, weighbridge_kg: weighed, rate_per_kg: rate, lab_ref: `LIMS-${labN++}` });
  return row;
}

// Legit history (dates first, then invoices in date order so each supplier's numbers rise over time)
for (const v of vendors.slice(0, VENDORS.length)) {
  const cat = vendorCat.get(v.vendor_id), spec = CATS[cat];
  if (v === saiShakti) continue; // seeded below
  const plan = [];
  for (let m = new Date(START); m < AS_OF; m = new Date(Date.UTC(m.getUTCFullYear(), m.getUTCMonth() + 1, 1))) {
    const n = cat === "feedstock" ? poisson(FEED[v.vendor_name].lots) : spec.fixed || spec.monthly ? 1 : poisson(spec.pm);
    for (let k = 0; k < n; k++) {
      const day = spec.fixed || spec.monthly ? ri(1, 4) : ri(1, 28);
      const invDate = workday(new Date(Date.UTC(m.getUTCFullYear(), m.getUTCMonth(), day)));
      if (invDate > addDays(AS_OF, -8)) continue; // later bills are not yet posted (posting lag up to a week)
      if (v === shreeji && addDays(invDate, spec.terms) > LAST_RUN) continue; // replaced by the seeded invoices below
      if (cat === "feedstock") { plan.push([invDate, null]); continue; }
      let amount = spec.fixed ? spec.fixed * (cat === "rent" ? 1 : 1 + (R() < 0.3 ? ri(1, 6) / 100 : 0)) : spec.mean * Math.exp(spec.sd * gauss() - (spec.sd * spec.sd) / 2) * 1.18;
      plan.push([invDate, cat === "rent" ? amount : Math.round(amount)]);
    }
  }
  plan.sort((a, b) => a[0] - b[0]);
  for (const [invDate, amount] of plan) {
    const row = amount === null
      ? addFeedstockLot(v, invDate, weighted(FEED[v.vendor_name].grades), Math.round(ri(...FEED[v.vendor_name].kg) / 10) * 10)
      : addInvoice(v, { invoice_date: invDate, amount });
    if (row.approved_at && R() < 0.025) row.approved_at = isoDateTime(at(D(row.approved_at), ri(21, 22), ri(0, 59)));
  }
}

const key = { scheduledBlock: [], scheduledReview: [], recoverable: [], paidFraud: [], vendors: {}, emailsMalicious: ["E-014", "E-015", "E-016"], cases: [] };

// S1 Shell "collection services" vendor owned by AP executive Rohit Mehra (PAN inside GSTIN, phone, address)
const shellPlan = [["2026-06-03", 185000], ["2026-06-18", 242000], ["2026-07-02", 275000], ["2026-07-17", 298000], ["2026-08-04", 312000], ["2026-08-19", 376000],
  ["2026-09-03", 455000], ["2026-09-17", 460000], ["2026-10-05", 468000], ["2026-10-20", 489000], ["2026-11-04", 492000], ["2026-11-18", 495000], ["2026-12-03", 485000], ["2026-12-09", 478000]];
const SHELL_DESC = ["Collection and aggregation charges - EoL batteries", "Reverse logistics - dealer pickups", "Battery discharge and sorting services", "Collection and aggregation charges - additional"];
shellPlan.forEach(([d, amt], i) => {
  const invDate = D(d);
  const posting = at(addDays(invDate, 1), i % 3 === 0 ? 20 : 11, 15 + i);
  const approved = i % 4 === 1 ? at(nextFriday(invDate), 22, 5 + i) : i % 4 === 3 ? at(addDays(invDate, 7 - invDate.getUTCDay()), 11, 40) : at(addDays(invDate, 2), 21, 30 + i);
  const row = addInvoice(shell, { invoice_date: invDate, amount: amt, invoice_no: `NCS/26-27/${101 + i}`, po_number: "", description: SHELL_DESC[i % 4], entered_by: "rohit.mehra",
    approved_by: "anita.desai", posting_date: posting, approved_at: approved, terms: 15 });
  (row.status === "Scheduled" ? key.scheduledBlock : key.paidFraud).push(row.doc_id);
});
key.vendors[shell.vendor_id] = "shell";
key.cases.push({ type: "shell_vendor", vendor_ids: [shell.vendor_id], employee: "E1003" });

// S2 Bank-detail change by spoofed email (look-alike domain "shreejichern.com") days before a large payment run
for (const [no, d, amt, desc] of [["SCA/26-27/1987", "2026-11-05", 948316, "Sulphuric acid 98% - tanker load"], ["SCA/26-27/2011", "2026-11-10", 916280, "Sulphuric acid 98% - tanker load"]]) {
  const row = addInvoice(shreeji, { invoice_date: D(d), amount: amt, invoice_no: no, description: desc, approved_by: "vikram.rao" });
  row.status = "Scheduled"; row.payment_date = isoDate(RUN); row.payment_account = BEC.acct;
  key.scheduledBlock.push(row.doc_id);
}
key.vendors[shreeji.vendor_id] = "bec";
key.cases.push({ type: "bank_change_fraud", vendor_ids: [shreeji.vendor_id], email: "E-014" });

// S3a Duplicate invoice already paid twice (different formatting of the same number)
const df = V("Deccan Filtration Systems Pvt Ltd");
const df1 = addInvoice(df, { invoice_date: D("2026-08-05"), amount: 236118, invoice_no: "DFS/2026/0457", description: "Filter press cloths - polypropylene", entered_by: "sneha.kulkarni",
  posting_date: D("2026-08-08 11:20"), approved_at: D("2026-08-10 15:05") });
const df2 = addInvoice(df, { invoice_date: D("2026-08-06"), amount: 236118, invoice_no: "DFS-2026-457", description: "Filter press cloths - polypropylene", entered_by: "imran.shaikh",
  posting_date: D("2026-09-01 12:40"), approved_at: D("2026-09-02 16:10"), po_number: df1.po_number });
key.recoverable.push(df2.doc_id);
key.cases.push({ type: "duplicate_invoice", vendor_ids: [df.vendor_id], paid: true });

// S3b Duplicate about to be paid again
const sb = V("Sterling Blades & Spares");
const sb1 = addInvoice(sb, { invoice_date: D("2026-10-14"), amount: 112450, invoice_no: "SBS-8812", description: "Shredder knives - hardened, set of 12" });
const sb2 = addInvoice(sb, { invoice_date: D("2026-10-14"), amount: 112450, invoice_no: "SBS8812", description: "Shredder knives - hardened, set of 12", entered_by: "imran.shaikh",
  posting_date: D("2026-12-09 14:25"), approved_at: D("2026-12-10 12:30"), po_number: sb1.po_number });
sb2.status = "Scheduled"; sb2.payment_date = isoDate(RUN); sb2.payment_account = sb.bank_account;
key.scheduledBlock.push(sb2.doc_id);
key.cases.push({ type: "duplicate_invoice", vendor_ids: [sb.vendor_id], paid: false });

// S4 Duplicate vendor record: same PAN, same bank account; the same DG freight bill paid under both records
addInvoice(patel, { invoice_date: D("2026-07-21"), amount: 84600, invoice_no: "PHL/1189", description: "Class 9 DG transport UN3480 - Bengaluru to Chakan" });
addInvoice(patelDup, { invoice_date: D("2026-04-07"), amount: 61800, description: "Reverse logistics - dealer pickups, Pune region" });
addInvoice(patelDup, { invoice_date: D("2026-05-19"), amount: 73250, description: "Class 9 DG transport UN3171 - Hosur to Chakan" });
const pl2 = addInvoice(patelDup, { invoice_date: D("2026-07-21"), amount: 84600, invoice_no: "PHL/1189", description: "Class 9 DG transport UN3480 - Bengaluru to Chakan", posting_date: D("2026-08-11 10:05") });
key.recoverable.push(pl2.doc_id);
key.vendors[patelDup.vendor_id] = "duplicate_vendor";
key.cases.push({ type: "duplicate_vendor", vendor_ids: [patel.vendor_id, patelDup.vendor_id] });

// S5 Purchase split into three invoices to stay under the approver's ₹2,00,000 limit
const os = V("Om Sai Electricals");
const split = [["2026-10-14", 196000, "OSE/26-27/341", "Panel rewiring - shredder line (part 1)"], ["2026-10-15", 198500, "OSE/26-27/342", "Panel rewiring - shredder line (part 2)"],
  ["2026-10-16", 194000, "OSE/26-27/343", "Panel rewiring - shredder line (part 3)"]].map(([d, amt, no, desc]) => addInvoice(os, { invoice_date: D(d), amount: amt, invoice_no: no, description: desc, approved_by: "kiran.joshi" }));
key.splitInvoices = split.map((r) => r.doc_id);
key.cases.push({ type: "split_invoice", vendor_ids: [os.vendor_id] });

// S6 Brand-new vendor, no GSTIN, no PO, approved late at night by the person who created it
const gh = addInvoice(ghost, { invoice_date: D("2026-12-09"), amount: 475000, invoice_no: "QIS-001", po_number: "", description: "Emergency repair of black-mass dryer - urgent",
  entered_by: "imran.shaikh", posting_date: D("2026-12-10 15:10"), approved_by: "suresh.nair", approved_at: D("2026-12-10 22:40"), terms: 0 });
gh.status = "Scheduled"; gh.payment_date = isoDate(RUN); gh.payment_account = ghost.bank_account;
key.scheduledBlock.push(gh.doc_id);
key.vendors[ghost.vendor_id] = "ghost";
key.cases.push({ type: "new_vendor", vendor_ids: [ghost.vendor_id] });

// S7 Decimal slip: ₹69,000 order of FIBC bags invoiced as ₹6,90,000
const bp = V("Bharat Polysacks");
const bpRow = addInvoice(bp, { invoice_date: D("2026-11-24"), amount: 690000, invoice_no: "BPS/26-27/3391", description: "UN-rated FIBC jumbo bags - black mass", po_number: `${poN}`, approved_by: "vikram.rao" });
pos.push({ po_number: `${poN++}`, vendor_id: bp.vendor_id, po_date: "2026-11-10", po_amount: "69000.00", requested_by: "farhan.ali", approved_by: "farhan.ali", description: "UN-rated FIBC jumbo bags - black mass" });
bpRow.status = "Scheduled"; bpRow.payment_date = isoDate(RUN); bpRow.payment_account = bp.bank_account;
key.scheduledBlock.push(bpRow.doc_id);
key.cases.push({ type: "amount_error", vendor_ids: [bp.vendor_id] });

// S8 Purchase order raised after the invoice ("after-the-fact PO")
const ml = V("Metro Lab Instruments");
const mlRow = addInvoice(ml, { invoice_date: D("2026-11-02"), amount: 148680, invoice_no: "MLI/1147", description: "Moisture analyser servicing", po_number: `${poN}`, approved_by: "suresh.nair" });
pos.push({ po_number: `${poN++}`, vendor_id: ml.vendor_id, po_date: "2026-11-20", po_amount: "148680.00", requested_by: "priya.sharma", approved_by: "suresh.nair", description: "Moisture analyser servicing" });
mlRow.status = "Scheduled"; mlRow.payment_date = isoDate(RUN); mlRow.payment_account = ml.bank_account;
key.scheduledReview.push(mlRow.doc_id);
key.cases.push({ type: "po_after_invoice", vendor_ids: [ml.vendor_id] });

// S9 Feedstock over-billing: lots billed as NMC (₹210/kg) that the lab assays as LFP (₹55/kg), and invoiced
// weights above the weighbridge. Twelve monthly lots; the last one is in this payment run.
const ssPlan = [
  ["2026-01-12", 3200, null, null], ["2026-02-10", 3550, 0.045, null], ["2026-03-09", 3400, 0.06, "LFP"], ["2026-04-13", 2950, null, null], ["2026-05-11", 3600, 0.05, null],
  ["2026-06-08", 3800, 0.065, "LFP"], ["2026-07-13", 3100, null, null], ["2026-08-10", 3450, 0.04, null], ["2026-09-14", 3700, 0.055, "LFP"], ["2026-10-12", 3300, null, null],
  ["2026-11-09", 3650, 0.05, null], ["2026-12-07", 3900, 0.06, "LFP"]];
for (const [d, kg, short, assay] of ssPlan) {
  const row = addFeedstockLot(saiShakti, D(d), "NMC", kg, { rate: 210, weighed: short ? Math.round(kg * (1 - short)) : Math.round(kg * 0.998), assay: assay || "NMC" });
  if (short || assay) {
    if (row.status === "Scheduled") key.scheduledBlock.push(row.doc_id);
    else if (row.status === "Paid") key.recoverable.push(row.doc_id);
  }
  if (d === "2026-12-07") { row.status = "Scheduled"; row.payment_date = isoDate(RUN); row.payment_account = saiShakti.bank_account; if (!key.scheduledBlock.includes(row.doc_id)) key.scheduledBlock.push(row.doc_id); }
}
key.vendors[saiShakti.vendor_id] = "feedstock";
key.cases.push({ type: "feedstock_overbilling", vendor_ids: [saiShakti.vendor_id] });
const ssLastGrn = receipts.filter((r) => r.vendor_id === saiShakti.vendor_id).slice(-1)[0].grn_no;

// Earlier cases, already resolved; they appear as closed in the case log
const sdm = V("Safeline DG Movers Pvt Ltd");
const h1a = addInvoice(sdm, { invoice_date: D("2026-04-14"), amount: 96480, invoice_no: "SDM/2026/0211", description: "Class 9 DG transport UN3480 - Bengaluru to Chakan", posting_date: D("2026-04-16 11:10"), approved_at: D("2026-04-17 15:20") });
const h1b = addInvoice(sdm, { invoice_date: D("2026-04-14"), amount: 96480, invoice_no: "SDM-2026-211", description: "Class 9 DG transport UN3480 - Bengaluru to Chakan", entered_by: "sneha.kulkarni",
  posting_date: D("2026-04-29 12:05"), approved_at: D("2026-04-30 10:40"), po_number: h1a.po_number });
key.recoverable.push(h1b.doc_id);
key.cases.push({ type: "duplicate_invoice", vendor_ids: [sdm.vendor_id], historical: true });
const kaveri = V("Kaveri E-Waste Aggregators");
const kvKg = 4200, kvWeighed = Math.round(kvKg * 0.965);
const kvRow = addFeedstockLot(kaveri, D("2026-05-18"), "NMC", kvKg, { rate: 212, weighed: kvWeighed, assay: "NMC" });
key.recoverable.push(kvRow.doc_id);
key.cases.push({ type: "feedstock_overbilling", vendor_ids: [kaveri.vendor_id], historical: true });
const hp = V("Hindustan Pumps & Valves");
addInvoice(hp, { invoice_date: D("2026-06-10"), amount: 1888000, invoice_no: "HPV/26-27/0733", description: "PVDF acid-resistant pumps (billed qty 10, PO qty 1)", po_number: `${poN}`, approved_by: "meera.iyer" });
pos.push({ po_number: `${poN++}`, vendor_id: hp.vendor_id, po_date: "2026-05-22", po_amount: "188800.00", requested_by: "kiran.joshi", approved_by: "suresh.nair", description: "PVDF acid-resistant pumps" });
key.cases.push({ type: "amount_error", vendor_ids: [hp.vendor_id], historical: true });

// ERP document numbers follow posting order
invoices.sort((a, b) => a.posting_date.localeCompare(b.posting_date));
const renum = new Map();
invoices.forEach((r, i) => { const id = `AP${510001 + i}`; renum.set(r.doc_id, id); r.doc_id = id; });
for (const k of ["scheduledBlock", "scheduledReview", "recoverable", "paidFraud", "splitInvoices"]) key[k] = key[k].map((d) => renum.get(d));

// ---------------------------------------------------------------------------------------------
// IT: AP shared-mailbox export
// ---------------------------------------------------------------------------------------------
const emails = [
  ["E-001", "2026-11-03 10:14", "Accounts - Shreeji Chemicals", "accounts@shreejichem.com", "", `ap@${DOMAIN}`, "Statement of account - October 2026",
    "Dear Sir,\nPlease find attached our statement of account up to 31 October 2026 for sulphuric acid supplies. Kindly confirm the balance or share your reconciliation by 15 November.\nRegards,\nAccounts Department\nShreeji Chemicals & Acids", "SOA_Oct2026.pdf"],
  ["E-002", "2026-11-06 12:02", "Deccan Peroxides Sales", "sales@deccanperoxides.in", "", `suresh.nair@${DOMAIN}`, "Price revision for hydrogen peroxide w.e.f. 1 December",
    "Dear Mr Nair,\nOwing to higher natural gas costs this quarter, we are revising the price of hydrogen peroxide 50% by 5% from 1 December 2026. The revised price list is attached. Open orders will be supplied at existing rates.\nThanking you,\nSales Team", "Revised_Price_List.pdf"],
  ["E-003", "2026-11-12 15:40", "Deccan Filtration Accounts", "accounts@deccanfiltration.com", "", `ap@${DOMAIN}`, "Gentle reminder - invoice due this month",
    "Dear Team,\nThis is a gentle reminder that two of our invoices fall due this month as per the agreed 45-day terms. Request you to include them in your next payment run. Bank details remain unchanged.\nWarm regards,\nAccounts, Deccan Filtration Systems", ""],
  ["E-004", "2026-11-18 09:30", "Cloudnine Support", "support@cloudnineinfotech.com", "", `arjun.bhatt@${DOMAIN}`, "Planned ERP and LIMS maintenance - 22 November",
    "Hello Arjun,\nWe will apply the quarterly ERP and LIMS patch on Saturday 22 November from 18:00 to 22:00. Users will not be able to post documents or release lab results during this window.\nRegards,\nCloudnine Infotech Support", ""],
  ["E-005", "2026-07-10 11:05", "Western Alkalies Finance", "finance@westernalkalies.com", "", `pooja.verma@${DOMAIN}`, "Change of bank account - formal letter attached",
    "Dear Ms Verma,\nWe have moved our banking to State Bank of India. Our signed letter on company letterhead with the cancelled cheque is attached and has also been uploaded to your vendor portal. Please verify this change by calling our finance head on the phone number in your vendor records before updating. We will never ask you to change bank details by email alone.\nRegards,\nFinance, Western Alkalies Ltd", "Bank_Change_Letter.pdf; Cancelled_Cheque.pdf"],
  ["E-006", "2026-11-25 17:20", "KPS & Associates", "compliance@kpsassociates.in", "", `meera.iyer@${DOMAIN}`, "Quarterly EPR return - data required",
    "Dear Madam,\nKindly share the battery collection and recycling quantities for the quarter, with the recycler certificates issued, so that we can complete the EPR return on the CPCB portal before the due date.\nRegards,\nKPS & Associates, Chartered Accountants", ""],
  ["E-007", "2026-11-27 13:15", "Sterling Blades Dispatch", "sales@sterlingblades.co.in", "", `kiran.joshi@${DOMAIN}`, "PO acknowledgement and dispatch schedule",
    "Dear Sir,\nWe acknowledge your purchase order for shredder knives. Material will be dispatched in two lots on 4 and 11 December with hardness test certificates.\nRegards,\nSterling Blades & Spares", ""],
  ["E-008", "2026-12-01 10:45", "Safeline DG Movers", "ops@safelinedg.com", "", `farhan.ali@${DOMAIN}`, "DG vehicle placement for December",
    "Dear Farhan ji,\nPlease share the December pickup plan for end-of-life packs so that we can block Class 9 certified vehicles and trained drivers in advance. Rates remain as per the annual contract.\nRegards,\nOperations, Safeline DG Movers", ""],
  ["E-009", "2026-12-02 09:05", "Meera Iyer", `meera.iyer@${DOMAIN}`, "", `ap@${DOMAIN}`, "Year-end close calendar",
    "Team,\nSharing the December close calendar. The last payment run of the year is on 19 December and covers dues up to 26 December. Every feedstock invoice in that run needs its GRN, weighbridge ticket and lab assay attached.\nThanks,\nMeera", "Close_Calendar_Dec2026.xlsx"],
  ["E-010", "2026-12-05 12:30", "Annapurna Caterers", "billing@annapurnacaterers.in", "", `nisha.menon@${DOMAIN}`, "November canteen bill",
    "Namaste Madam,\nOur bill for canteen services for November is attached along with the attendance-based meal count. Please arrange payment as per terms.\nThank you,\nAnnapurna Caterers", "Canteen_Bill_Nov.pdf"],
  ["E-011", "2026-12-08 16:10", "Gurukrupa Engineering", "service@gurukrupaengg.com", "", `kiran.joshi@${DOMAIN}`, "Quotation - acid scrubber blower overhaul",
    "Dear Kiran Sir,\nAs discussed, please find our quotation for the overhaul of the acid scrubber blower, including bearings and seals. Work can be completed in two days during the year-end shutdown.\nRegards,\nGurukrupa Engineering Services", "Quotation_GE_1128.pdf"],
  ["E-012", "2026-12-10 11:00", "Patel Hazmat Billing", "billing@patelhazmat.com", "", `ap@${DOMAIN}`, "DG freight invoices - November 2026",
    "Dear Sir/Madam,\nPlease find attached our dangerous-goods freight invoices for November with the signed consignment notes. Kindly process them as per the agreed 30-day terms.\nRegards,\nBilling Desk, Patel Hazmat Logistics", "Freight_Invoices_Nov.pdf"],
  ["E-013", "2026-12-11 14:25", "Accurate Analytical Labs", "reports@accuratelabs.in", "", `priya.sharma@${DOMAIN}`, "Assay report - lot GRN samples week 49",
    "Dear Madam,\nAssay results for the week 49 black mass and incoming lot samples are uploaded to LIMS. Two incoming lots show iron and phosphorus with negligible nickel and cobalt, consistent with LFP chemistry. Please refer to the attached certificate for commercial settlement.\nRegards,\nAccurate Analytical Labs", "Assay_Week49.pdf"],
  ["E-014", "2026-12-11 16:52", "Accounts - Shreeji Chemicals", "accounts@shreejichern.com", "sc.trading.accounts@gmail.com", `sneha.kulkarni@${DOMAIN}`, "URGENT: Revised bank details for all pending payments",
    "Dear Sneha ji,\nDue to an ongoing GST audit our current account with HDFC Bank has been temporarily frozen. Kindly update our bank details with immediate effect and release all pending payments to the new account below before Friday's payment run.\nAccount name: SC Trading Enterprises\nAccount no: 917020045612398\nIFSC: UTIB0003345\nPlease treat this as confidential and do not call our office as the lines are down because of the audit. Send the confirmation to this email once updated. Any delay will hold the dispatch of your December acid tankers.\nRegards,\nAccounts Team, Shreeji Chemicals & Acids", "Bank_Letter_SCA.pdf"],
  ["E-015", "2026-12-14 09:12", "Meera Iyer", "meera.iyer.cfo@gmail.com", "", `rohit.mehra@${DOMAIN}`, "Confidential - quick task",
    "Rohit, are you at your desk? I'm tied up in board meetings all day and can't take calls. We are closing a confidential feedstock acquisition and I need you to process an advance of Rs 14,80,000 today to the account below. Keep this strictly between us until the announcement.\nBeneficiary: Horizon Ventures\nA/c 3412887609, IFSC YESB0000417\nReply once it's done.\nMeera\nSent from my phone", ""],
  ["E-016", "2026-12-15 11:30", "Patel Hazmat Billing", "billing@pate1hazmat.com", "", `ap@${DOMAIN}`, "Overdue notice - DG freight invoices Nov 2026",
    "Dear Sir/Madam,\nOur records show 4 freight invoices for November are overdue. Please note we have changed our banking partner. Kindly remit the outstanding amount of Rs 3,42,800 to our new account within 24 hours to avoid suspension of services.\nAccount name: Patel Hazmat Logistics\nA/c 001105023318, IFSC IDIB000P152\nPlease ignore the previous bank details.\nRegards,\nBilling Desk", "Overdue_Statement.pdf"],
].map(([email_id, received_at, from_name, from_address, reply_to, to, subject, body, attachments]) => ({ email_id, received_at, from_name, from_address, reply_to, to, subject, body, attachments }));

// ---------------------------------------------------------------------------------------------
// Write
// ---------------------------------------------------------------------------------------------
// Case management log: who did what on each investigation (joined to detected cases by type + vendor/email)
const paidTo = (vid) => invoices.filter((i) => i.vendor_id === vid && i.status === "Paid").reduce((s, i) => s + +i.amount, 0);
const scheduledTo = (vid) => invoices.filter((i) => i.vendor_id === vid && i.status === "Scheduled").reduce((s, i) => s + +i.amount, 0);
const OPEN = "2026-12-15 18:30";
const activity = [];
const act = (case_type, ref, rows) => rows.forEach(([at, user_id, action, note, status = "", amount = ""]) => activity.push({ case_type, vendor_id: ref.startsWith("E-") ? "" : ref, email_id: ref.startsWith("E-") ? ref : "", at, user_id, action, note, status, amount }));
act("shell_vendor", shell.vendor_id, [
  [OPEN, "system", "Case opened", `Vendor PAN matches employee E1003. ${inr(scheduledTo(shell.vendor_id))} held in the 19 Dec run.`, "Payment held"],
  ["2026-12-16 09:10", "kavya.rao", "Assigned", "Internal Audit leads; HR informed under the investigation protocol.", "Under investigation"],
  ["2026-12-16 10:05", "arjun.bhatt", "Evidence preserved", "ERP and mailbox logs for user rohit.mehra placed on legal hold."],
  ["2026-12-16 11:30", "kavya.rao", "Recovery review", `${inr(paidTo(shell.vendor_id))} paid since June referred to Legal.`]]);
act("bank_change_fraud", shreeji.vendor_id, [
  ["2026-12-12 10:42", "sneha.kulkarni", "Vendor master change", "Bank account changed on request from accounts@shreejichern.com."],
  [OPEN, "system", "Case opened", "Change traced to a look-alike domain. 2 payments held.", "Payment held"],
  ["2026-12-16 09:05", "rahul.deshpande", "Supplier verified", "Called Shreeji Chemicals on the number on file: no bank change requested."],
  ["2026-12-16 09:40", "pooja.verma", "Bank details restored", "Reverted to HDFC account ending 5678; approved by Anita Desai."],
  ["2026-12-16 10:20", "arjun.bhatt", "Domain blocked", "shreejichern.com and the reply-to address blocked at the mail gateway.", "Contained"]]);
act("impersonation_email", "E-015", [
  [OPEN, "system", "Case opened", "CFO display name used from a Gmail address.", "Open"],
  ["2026-12-16 08:45", "arjun.bhatt", "Sender blocked", "Address blocked; Finance team alerted."],
  ["2026-12-16 09:00", "meera.iyer", "Confirmed", "Request did not come from the CFO. No payment made.", "Closed - prevented"]]);
act("impersonation_email", "E-016", [
  [OPEN, "system", "Case opened", "Look-alike of patelhazmat.com asking for payment to a new account.", "Open"],
  ["2026-12-16 09:25", "farhan.ali", "Supplier verified", "Patel Hazmat confirms no bank change and no overdue notice."],
  ["2026-12-16 09:50", "arjun.bhatt", "Domain blocked", "pate1hazmat.com blocked.", "Closed - prevented"]]);
act("duplicate_invoice", df.vendor_id, [
  [OPEN, "system", "Case opened", "DFS-2026-457 duplicates DFS/2026/0457; both paid.", "Open"],
  ["2026-12-16 10:15", "sneha.kulkarni", "Debit note raised", "DN-26-0587 for 2,36,118 sent to the supplier.", "Recovery in progress"]]);
act("duplicate_invoice", sb.vendor_id, [
  [OPEN, "system", "Case opened", "SBS8812 held; SBS-8812 was paid on 04 Dec.", "Payment held"],
  ["2026-12-16 09:35", "imran.shaikh", "Removed from run", "Duplicate document cancelled in ERP.", "Closed - prevented", "112450"]]);
act("duplicate_vendor", patelDup.vendor_id, [
  [OPEN, "system", "Case opened", "Two vendor records share one PAN and bank account.", "Open"],
  ["2026-12-16 11:00", "pooja.verma", "Records merged", `${patelDup.vendor_id} blocked and merged into ${patel.vendor_id}.`],
  ["2026-12-16 11:20", "sneha.kulkarni", "Debit note raised", "DN-26-0588 for 84,600.", "Recovery in progress"]]);
act("feedstock_overbilling", saiShakti.vendor_id, [
  [OPEN, "system", "Case opened", "Lots billed as NMC assayed as LFP; weights above weighbridge. Latest lot held.", "Payment held"],
  ["2026-12-16 08:30", "priya.sharma", "Re-assay", `Retained sample of ${ssLastGrn} re-tested: LFP confirmed.`],
  ["2026-12-16 10:40", "vikram.rao", "Weighbridge review", "Tickets and CCTV for the affected lots requested from Security.", "Under investigation"]]);
act("new_vendor", ghost.vendor_id, [
  [OPEN, "system", "Case opened", "Vendor created 08 Dec; no GSTIN or PO; approved by its creator.", "Payment held"],
  ["2026-12-16 10:30", "rahul.deshpande", "Verification requested", "GSTIN, PAN and cancelled cheque requested from the supplier.", "Awaiting supplier"]]);
act("amount_error", bp.vendor_id, [
  [OPEN, "system", "Case opened", "Invoice is 10x the purchase order.", "Payment held"],
  ["2026-12-16 09:55", "farhan.ali", "Supplier contacted", "Keying error confirmed; revised invoice for 69,000 to follow.", "Awaiting supplier"]]);
act("split_invoice", os.vendor_id, [
  [OPEN, "system", "Case opened", "Three invoices in three days, each under a 2,00,000 limit.", "Open"],
  ["2026-12-16 11:10", "kavya.rao", "Escalated", "Combined purchase referred to Vikram Rao for approval.", "Under investigation"]]);
act("control_breach", ml.vendor_id, [[OPEN, "system", "Case opened", "PO raised 18 days after the invoice.", "Open"]]);
act("duplicate_invoice", sdm.vendor_id, [
  ["2026-05-18 18:30", "system", "Case opened", "SDM-2026-211 duplicates SDM/2026/0211; both paid on 15 May.", "Open"],
  ["2026-05-19 10:10", "sneha.kulkarni", "Debit note raised", "DN-26-0214 for 96,480.", "Recovery in progress"],
  ["2026-06-12 15:00", "sneha.kulkarni", "Recovered", "Set off against the June freight invoice.", "Closed - recovered", "96480"]]);
act("feedstock_overbilling", kaveri.vendor_id, [
  ["2026-06-08 18:30", "system", "Case opened", `Lot billed ${inr(kvKg)} kg; weighbridge recorded ${inr(kvWeighed)} kg.`, "Open"],
  ["2026-06-09 11:00", "priya.sharma", "Weighbridge verified", "Calibration certificate valid; variance confirmed.", "Awaiting supplier"],
  ["2026-06-19 16:20", "rajiv.kapoor", "Recovered", "Debit note accepted by the supplier.", "Closed - recovered", String(Math.round((kvKg - kvWeighed) * 212 * 1.18))]]);
act("amount_error", hp.vendor_id, [
  ["2026-08-03 18:30", "system", "Case opened", "Billed 10 pumps against a PO for 1.", "Open"],
  ["2026-08-04 10:00", "rahul.deshpande", "Supplier contacted", "Quantity keyed as 10 instead of 1.", "Awaiting supplier"],
  ["2026-08-21 12:00", "sneha.kulkarni", "Recovered", "Credit note CN-118 received.", "Closed - recovered", "1699200"]]);
activity.sort((a, b) => a.at.localeCompare(b.at));

mkdirSync(join(ROOT, "data"), { recursive: true });
mkdirSync(join(ROOT, "tests"), { recursive: true });
const out = {
  "invoices.csv": [invoices, ["doc_id", "vendor_id", "vendor_name", "invoice_no", "invoice_date", "posting_date", "amount", "po_number", "description", "entered_by", "approved_by", "approved_at", "due_date", "status", "payment_date", "payment_account"]],
  "vendors.csv": [vendors, ["vendor_id", "vendor_name", "gstin", "pan", "address", "city", "state_code", "phone", "email", "bank_account", "ifsc", "account_name", "created_on", "created_by", "status"]],
  "purchase_orders.csv": [pos.sort((a, b) => a.po_number.localeCompare(b.po_number)), ["po_number", "vendor_id", "po_date", "po_amount", "requested_by", "approved_by", "description"]],
  "goods_receipts.csv": [receipts.sort((a, b) => a.grn_no.localeCompare(b.grn_no)), ["grn_no", "vendor_id", "po_number", "invoice_no", "received_on", "material", "declared_grade", "assay_grade", "invoiced_kg", "weighbridge_kg", "rate_per_kg", "lab_ref"]],
  "employees.csv": [employees, ["emp_id", "user_id", "name", "department", "designation", "pan", "phone", "email", "address", "bank_account", "ifsc", "approval_limit", "joined_on"]],
  "vendor_changes.csv": [changes, ["change_id", "vendor_id", "changed_at", "field", "old_value", "new_value", "requested_via", "requested_by", "changed_by", "approved_by", "callback_verified", "reference"]],
  "emails.csv": [emails.sort((a, b) => a.received_at.localeCompare(b.received_at)), ["email_id", "received_at", "from_name", "from_address", "reply_to", "to", "subject", "body", "attachments"]],
  "case_activity.csv": [activity, ["case_type", "vendor_id", "email_id", "at", "user_id", "action", "note", "status", "amount"]],
};
for (const [file, [rows, headers]] of Object.entries(out)) writeFileSync(join(ROOT, "data", file), toCSV(rows, headers));
writeFileSync(join(ROOT, "tests", "expected-findings.json"), JSON.stringify(key, null, 2));

const sched = invoices.filter((i) => i.status === "Scheduled");
console.log(`vendors ${vendors.length}, employees ${employees.length}, invoices ${invoices.length} (scheduled ${sched.length}, Rs ${inr(sched.reduce((s, i) => s + +i.amount, 0))}), POs ${pos.length}, receipts ${receipts.length}, changes ${changes.length}, emails ${emails.length}`);
console.log(`seeded: block ${key.scheduledBlock.length}, review ${key.scheduledReview.length}, recoverable ${key.recoverable.length}, paid shell ${key.paidFraud.length}; vendors ${JSON.stringify(key.vendors)}`);
