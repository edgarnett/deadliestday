// Tests for site/letter.js. Run: node --test tests/
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const L = require("../site/letter.js");
const fixture = name => JSON.parse(readFileSync(new URL("./fixtures/" + name, import.meta.url)));

const FILE = {
  usps: "CA", fips: "06", years: [2015, 2016, 2017], metrics: ["all", "ped", "bike", "kids", "kidped"],
  state: { name: "California", y: [[3000, 800, 120, 150, 30], [3100, 850, 130, 140, 25], [3200, 900, 110, 160, 20]] },
  counties: { "06067": { name: "Sacramento", y: [[100, 30, 5, 6, 1], [120, 35, 4, 5, 0], [140, 40, 6, 7, 2]] } },
  federal: [
    { name: "Alex Padilla", last: "Padilla", chamber: "sen", state: "CA" },
    { name: "Adam B. Schiff", last: "Schiff", chamber: "sen", state: "CA" },
    { name: "Doris O. Matsui", last: "Matsui", chamber: "rep", state: "CA", district: 7 },
    { name: "Ami Bera", last: "Bera", chamber: "rep", state: "CA", district: 6 },
  ],
  legislators: [
    { name: "Angelique Ashby", last: "Ashby", chamber: "upper", district: "8" },
    { name: "Maggy Krell", last: "Krell", chamber: "lower", district: "6" },
    { name: "Someone Else", last: "Else", chamber: "lower", district: "16" },
  ],
};

test("parseGeocode reads state, county and districts from a Census response", () => {
  const g = L.parseGeocode(fixture("geocode_sacramento.json"), 119);
  assert.equal(g.usps, "CA");
  assert.equal(g.fips, "06");
  assert.deepEqual(g.county, { geoid: "06067", name: "Sacramento County" });
  assert.equal(g.house, 7);
  assert.equal(g.houseMatches, true);
  assert.equal(g.upper, "8");
  assert.equal(g.lower, "6");
  assert.equal(g.address, "1315 10TH ST, SACRAMENTO, CA, 95814");
});

test("parseGeocode reads the district from GEOID or from a CDnnn field", () => {
  const j = fixture("geocode_sacramento.json");
  const cd = j.result.addressMatches[0].geographies["119th Congressional Districts"][0];
  assert.equal(cd.CD119, undefined);  // the ACS2025 vintage has no CD119 field, only GEOID
  assert.equal(L.parseGeocode(j, 119).house, 7);
  cd.GEOID = "0900"; assert.equal(L.parseGeocode(j, 119).house, 0);  // at large
  cd.CD119 = "05"; assert.equal(L.parseGeocode(j, 119).house, 5);
});

test("parseGeocode flags district lines from a different Congress", () => {
  const g = L.parseGeocode(fixture("geocode_sacramento.json"), 120);
  assert.equal(g.houseMatches, false);
});

test("parseGeocode returns null when nothing matched", () => {
  assert.equal(L.parseGeocode(fixture("geocode_nomatch.json"), 119), null);
  assert.equal(L.parseGeocode({}, 119), null);
});

test("normDistrict reconciles Census and Open States spellings", () => {
  const same = (a, b) => assert.equal(L.normDistrict(a), L.normDistrict(b), `${a} vs ${b}`);
  same("007", "7");
  same("Coos 01", "Coos 1");
  same("Hampden-Hampshire-Worcester", "Hampden, Hampshire and Worcester");
  same("Chittenden South East", "Chittenden-Southeast");
  same("Ward 2", "2");
  same("13th Norfolk", "13th Norfolk");
  assert.notEqual(L.normDistrict("1"), L.normDistrict("10"));
  assert.notEqual(L.normDistrict("10A"), L.normDistrict("10B"));
});

test("matchDistrict handles seat-lettered multi-member districts", () => {
  const idaho = [
    { name: "A", chamber: "lower", district: "10A" },
    { name: "B", chamber: "lower", district: "10B" },
    { name: "C", chamber: "lower", district: "1A" },
  ];
  assert.deepEqual(L.matchDistrict(idaho, ["lower"], "10").map(p => p.name), ["A", "B"]);
  // Minnesota keeps the letter in the Census name too: exact match only
  assert.deepEqual(L.matchDistrict(idaho, ["lower"], "10A").map(p => p.name), ["A"]);
  assert.deepEqual(L.matchDistrict(idaho, ["upper"], "10"), []);
  assert.deepEqual(L.matchDistrict(idaho, ["lower"], null), []);
});

test("recipients picks both senators, the House member and state legislators", () => {
  const g = L.parseGeocode(fixture("geocode_sacramento.json"), 119);
  const r = L.recipients(FILE, g);
  assert.deepEqual(r.list.map(p => p.name), ["Alex Padilla", "Adam B. Schiff", "Doris O. Matsui", "Angelique Ashby", "Maggy Krell"]);
  assert.deepEqual(r.list.map(p => p.role), ["U.S. Senator", "U.S. Senator", "U.S. Representative", "State Senator", "Assemblymember"]);
  assert.equal(r.houseFound, true);
  assert.equal(r.stateFound, true);
});

test("recipients leaves out the House member when district lines do not match the data", () => {
  const g = { ...L.parseGeocode(fixture("geocode_sacramento.json"), 120) };
  const r = L.recipients(FILE, g);
  assert.equal(r.houseFound, false);
  assert.ok(!r.list.some(p => p.chamber === "rep"));
});

test("salutation uses the right title", () => {
  assert.equal(L.salutation({ role: "U.S. Senator", last: "Padilla" }), "Dear Senator Padilla");
  assert.equal(L.salutation({ role: "U.S. Representative", last: "Matsui" }), "Dear Representative Matsui");
  assert.equal(L.salutation({ role: "Assemblymember", last: "Krell" }), "Dear Assemblymember Krell");
  assert.equal(L.salutation({ role: L.roleName("MD", "lower"), last: "X" }), "Dear Delegate X");
  assert.equal(L.salutation({ role: L.roleName("NE", "legislature"), last: "Y" }), "Dear Senator Y");
});

test("figures use the county when FARS has it, else the state", () => {
  const f = L.figures(FILE, "06067", "Sacramento County");
  assert.equal(f.kind, "county");
  assert.equal(f.area, "Sacramento County");
  assert.deepEqual(f.total, { all: 360, ped: 105, bike: 15, kids: 18, kidped: 3 });
  assert.equal(f.first.all, 100);
  assert.equal(f.last.all, 140);
  assert.equal(f.stateTotal.all, 9300);
  const s = L.figures(FILE, "06999", "Nowhere County");
  assert.equal(s.kind, "state");
  assert.equal(s.countyMissing, true);
  assert.equal(s.total.all, 9300);
});

// every number in the letter must be a year or a figure from the data
function numbersIn(text) {
  return [...text.matchAll(/\d[\d,]*/g)].map(m => Number(m[0].replace(/,/g, "")));
}

test("draftLetter cites only numbers from the data", () => {
  const f = L.figures(FILE, "06067", "Sacramento County");
  const hal = { kids: 80, next: 43, from: 2000, to: 2024 };
  const text = L.draftLetter({ fig: f, recipient: { role: "U.S. Senator", last: "Padilla", level: "federal" }, halloween: hal, name: "Pat Doe", address: "1 MAIN ST" });
  const allowed = new Set([
    ...Object.values(f.total), ...Object.values(f.first), ...Object.values(f.last),
    f.stateTotal.all, f.stateTotal.ped, f.from, f.to, f.to - f.from + 1,
    hal.kids, hal.next, hal.from, hal.to, 18, 30, 1,
    ...numbersIn(L.askFor({ level: "federal" })),  // bill numbers and dates in the fixed ask, checked by hand against govinfo.gov
  ]);
  for (const n of numbersIn(text)) assert.ok(allowed.has(n), `unexpected number ${n} in letter`);
  assert.match(text, /^Dear Senator Padilla,/);
  assert.match(text, /360 people were killed in traffic crashes in Sacramento County from 2015 to 2017, including 105 people on foot and 15 people on bicycles\./);
  assert.match(text, /18 of those killed were children under 18, 3 of them on foot\./);
  assert.match(text, /In 2017 alone, 140 people died on the county's roads, up from 100 in 2015\./);
  assert.match(text, /Across California, 9,300 people were killed/);
  assert.match(text, /80 children were killed as pedestrians on Halloween from 2000 to 2024/);
  assert.match(text, /Pat Doe\n1 MAIN ST/);
});

test("draftLetter drops clauses for zero counts and handles singulars", () => {
  const file = { ...FILE, counties: { "06001": { name: "Tiny", y: [[1, 0, 0, 0, 0], [0, 0, 0, 0, 0], [1, 1, 0, 1, 1]] } } };
  const f = L.figures(file, "06001", "Tiny County");
  const text = L.draftLetter({ fig: f, recipient: null, halloween: null });
  assert.match(text, /^Dear \[name\],/);
  assert.match(text, /2 people were killed in traffic crashes in Tiny County from 2015 to 2017, including 1 person on foot\./);
  assert.match(text, /1 of those killed was a child under 18, 1 of them on foot\./);
  assert.doesNotMatch(text, /bicycle/);
  assert.doesNotMatch(text, /up from|down from/);  // first year under 10: no trend claim
  assert.doesNotMatch(text, /Halloween/);
  assert.match(text, /\[Your name\]\n\[Your address\]/);
});

test("halloweenFigures reads the site's own calendar data and refuses to overclaim", () => {
  const years = [{ year: 2000 }, { year: 2024 }];
  assert.deepEqual(L.halloweenFigures([{ md: "10-31", kids: 80 }, { md: "10-25", kids: 43 }, { md: "12-04", kids: 43 }], years),
    { kids: 80, next: 43, from: 2000, to: 2024 });
  assert.equal(L.halloweenFigures([{ md: "10-31", kids: 40 }, { md: "07-04", kids: 43 }], years), null);
});

test("generated state files work end to end (California)", () => {
  const ca = JSON.parse(readFileSync(new URL("../site/letter/CA.json", import.meta.url)));
  const g = L.parseGeocode(fixture("geocode_sacramento.json"), 119);
  const r = L.recipients(ca, g);
  assert.equal(r.list.filter(p => p.role === "U.S. Senator").length, 2);
  assert.equal(r.houseFound, true);
  assert.ok(r.list.some(p => p.role === "State Senator"));
  assert.ok(r.list.some(p => p.role === "Assemblymember"));
  const f = L.figures(ca, g.county.geoid, g.county.name);
  assert.equal(f.kind, "county");
  assert.equal(f.total.all, ca.counties["06067"].y.reduce((s, y) => s + y[0], 0));
});

test("the ask depends on who the letter is to", () => {
  const f = L.figures(FILE, "06067", "Sacramento County");
  const fed = L.draftLetter({ fig: f, recipient: { role: "U.S. Senator", last: "Padilla", level: "federal" } });
  const st = L.draftLetter({ fig: f, recipient: { role: "State Senator", last: "Ashby", level: "state" } });
  const none = L.draftLetter({ fig: f, recipient: null });
  assert.match(fed, /Complete Streets Act of 2025 \(S\. 1953 in the Senate, H\.R\. 3712 in the House\)/);
  assert.doesNotMatch(fed, /Intelligent Speed Assistance/);
  assert.match(st, /model Intelligent Speed Assistance Act/);
  assert.doesNotMatch(st, /Complete Streets Act/);
  assert.equal(L.askFor(null), L.ASKS.general);
  assert.match(fed, /https:\/\/www\.congress\.gov\/bill\/119th-congress\/senate-bill\/1953/);
  assert.match(st, /https:\/\/aamva\.org\/getmedia\/.*Model-Intelligent-Speed-Assistance-Act-2026\.pdf/);
  assert.match(none, /speed-limiting devices/);
});
