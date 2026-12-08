// Checks the admissions arithmetic and the advisor's grouping against hand-computed values.
// Run: node --test "tests/*.test.mjs"
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { ClaimCode } from "../shared/claim-code.js";
import { Admissions } from "../university-template/js/admissions.js";
import { ClaimWallet, FieldSuggester, GradeConverter, Planner, StudentProfile } from "../advisor-template/js/advisor.js";

const load = async id => new Admissions(JSON.parse(await readFile(new URL(`../profiles/${id}.json`, import.meta.url), "utf8")));
const student = { applicant_type: "domestic", grades: { high_school: 92, gat: 78, saat: 81 }, language_tests: { IELTS: 6 } };

test("weighted score follows S = 100 * sum(w * s / m)", async () => {
  const bisha = await load("bisha");
  // 0.3*92 + 0.3*78 + 0.4*81 = 27.6 + 23.4 + 32.4 = 83.4
  assert.equal(bisha.weightedScore("sa_science", student.grades).score, 83.4);
  // 0.5*92 + 0.5*78 = 85
  assert.equal(bisha.weightedScore("sa_general", student.grades).score, 85);
});

test("missing test scores give missing_information, never a guess", async () => {
  const bisha = await load("bisha");
  const r = bisha.checkEligibility({ grades: { high_school: 92 } }, "bsc-cs").results[0];
  assert.equal(r.status, "missing_information");
  assert.equal(r.score, null);
});

test("Bisha: eligible with exact gaps", async () => {
  const out = (await load("bisha")).checkEligibility(student);
  const by = Object.fromEntries(out.results.map(r => [r.program_id, r]));
  assert.deepEqual([by["bsc-cs"].status, by["bsc-cs"].gap], ["eligible", 3.4]);
  assert.deepEqual([by["bsc-business"].status, by["bsc-business"].gap], ["eligible", 15]);
  assert.deepEqual([by["dip-cs"].status, by["dip-cs"].gap], ["eligible", 22]);
  assert.equal(out.status, "demo");
  assert.ok(by["bsc-cs"].to_confirm.includes("Required subject: mathematics"));
});

test("Cyberjaya: percentage converted to GPA/4 is labelled an estimate", async () => {
  const r = (await load("cyberjaya")).checkEligibility(student, "bsc-cs").results[0];
  assert.equal(r.score, 3.68); // 92/100*4
  assert.equal(r.status, "eligible");
  assert.match(r.checks.join(" "), /estimate/);
});

test("Northbridge: grade met but IELTS below the minimum is not_eligible", async () => {
  const r = (await load("northbridge")).checkEligibility(student, "bsc-cs").results[0];
  assert.equal(r.gap, 7);
  assert.equal(r.status, "not_eligible");
  assert.match(r.checks.join(" "), /below 6.5/);
});

test("any one listed language test is enough", async () => {
  const r = (await load("lakeside")).checkEligibility({ grades: { gpa: { value: 3.5, scale_max: 4 } }, language_tests: { TOEFL_iBT: 85 } }, "bs-cs").results[0];
  assert.equal(r.status, "eligible");
  assert.equal(r.gap, 0.2);
});

test("unknown program ids are refused with a reason", async () => {
  const out = (await load("bisha")).checkEligibility(student, "nope");
  assert.equal(out.ok, false);
  assert.match(out.reason, /list_programs/);
});

test("deadline windows are flagged against today", async () => {
  const d = (await load("northbridge")).deadlinesAndFees("international", undefined, "2026-12-08");
  assert.equal(d.deadlines[0].window, "open now");
  const late = (await load("northbridge")).deadlinesAndFees("international", undefined, "2027-02-01");
  assert.equal(late.deadlines[0].window, "closed");
  assert.equal(d.fees.find(f => f.program_id === "bsc-cs").tuition[0].amount, 24500);
});

test("grade conversion is linear and refuses out-of-range values", () => {
  assert.equal(GradeConverter.convert(92, 100, 4).value, 3.68);
  assert.equal(GradeConverter.convert(4.5, 5, 4).value, 3.6);
  assert.equal(GradeConverter.convert(120, 100, 4).ok, false);
});

test("planner groups by status and margin", () => {
  const g = Planner.group([
    { university: "A", program: "p1", status: "eligible", score: 85, minimum: 70, gap: 15, closes: "2027-03-31" },
    { university: "A", program: "p2", status: "eligible", score: 83.4, minimum: 80, gap: 3.4, closes: "2027-01-29" },
    { university: "B", program: "p3", status: "not_eligible", score: 87, minimum: 90, gap: -3 },
    { university: "B", program: "p4", status: "not_eligible", score: 60, minimum: 85, gap: -25 },
    { university: "C", program: "p5", status: "missing_information" },
  ]).groups;
  assert.deepEqual([g.safe.length, g.match.length, g.reach.length, g.unlikely.length, g.needs_information.length], [1, 1, 1, 1, 1]);
});

test("student profile keeps only academic fields", () => {
  StudentProfile.clear();
  assert.equal(StudentProfile.save({ name: "x" }).ok, false);
  assert.equal(StudentProfile.save({ grades: { high_school: 92 } }).ok, true);
  assert.equal(StudentProfile.save({ grades: { gat: 78 } }).profile.grades.high_school, 92);
  StudentProfile.clear();
});

test("offers: a strong international applicant qualifies, a domestic one does not see international-only offers", async () => {
  const strong = { applicant_type: "international", grades: { high_school: 97 }, language_tests: { IELTS: 7 } };
  const bisha = (await load("bisha")).getOffers(strong, "2026-12-09");
  assert.deepEqual(bisha.qualifies.map(o => o.offer_id), ["intl-merit"]);
  assert.equal(bisha.qualifies[0].gap, 7);
  const domestic = (await load("bisha")).getOffers({ ...strong, applicant_type: "domestic" }, "2026-12-09");
  assert.equal(domestic.qualifies.length, 0);
});

test("offers: honours programme needs every condition, close misses are within reach", async () => {
  const north = await load("northbridge");
  const r = north.getOffers({ applicant_type: "international", grades: { high_school: 92 }, language_tests: { IELTS: 7 } }, "2026-12-09");
  assert.deepEqual(r.qualifies.map(o => o.offer_id), ["global-futures"]);
  assert.deepEqual(r.within_reach.map(o => [o.offer_id, o.gap]), [["ai-scholars", -3]]);
});

test("offers: expired offers are left out", async () => {
  const r = (await load("lakeside")).getOffers({ applicant_type: "international", grades: { gpa: { value: 3.9, scale_max: 4 } }, language_tests: { TOEFL_iBT: 105 } }, "2027-02-01");
  assert.equal(r.qualifies.length + r.within_reach.length, 0);
});

test("field suggestions understand Arabic and English and avoid false matches", () => {
  assert.equal(FieldSuggester.suggest(["أحب البرمجة والذكاء الاصطناعي"]).suggestions[0].field, "06 ICT");
  assert.equal(FieldSuggester.suggest(["I love coding games"]).suggestions[0].field, "06 ICT");
  assert.equal(FieldSuggester.suggest(["drawing and multimedia"]).suggestions[0].field, "02 Arts and humanities");
  assert.equal(FieldSuggester.suggest(["I want to start something smart"]).suggestions.length, 0);
});

test("claim codes: same student and offer give the same code; other offers and students differ", async () => {
  const a = new Uint8Array(16).fill(7);
  const b = new Uint8Array(16).fill(9);
  const one = await ClaimCode.make(a, "bisha", "intl-merit");
  assert.equal(await ClaimCode.make(a, "bisha", "intl-merit"), one);
  assert.notEqual(await ClaimCode.make(a, "lakeside", "intl-merit"), one);
  assert.notEqual(await ClaimCode.make(b, "bisha", "intl-merit"), one);
  assert.match(one, /^OAAP\.BISHA\.INTL-MERIT\.[0-9A-Z]{4}-[0-9A-Z]{4}\.[0-9A-Z]$/);
});

test("claim codes: the institution accepts its own code and refuses typos and other institutions' codes", async () => {
  const secret = new Uint8Array(16).fill(3);
  const bisha = await load("bisha");
  const code = await ClaimCode.make(secret, "bisha", "intl-merit");
  const ok = bisha.verifyClaimCode(code.toLowerCase(), "2026-12-09");
  assert.equal(ok.ok, true);
  assert.equal(ok.expired, false);
  const chars = code.split("");
  const i = code.lastIndexOf("-") + 1;
  chars[i] = chars[i] === "A" ? "B" : "A";
  assert.equal(bisha.verifyClaimCode(chars.join("")).ok, false);
  const other = await ClaimCode.make(secret, "lakeside", "intl-merit");
  assert.match(bisha.verifyClaimCode(other).reason, /not this institution/);
  assert.match(bisha.verifyClaimCode(await ClaimCode.make(secret, "bisha", "nope")).reason, /No offer/);
});

test("claim wallet keeps one entry per code and revokes all on reset", async () => {
  ClaimWallet.reset();
  const first = await ClaimWallet.create({ institution_id: "cyberjaya", offer_id: "early-cs", offer: "Early offer" });
  const again = await ClaimWallet.create({ institution_id: "cyberjaya", offer_id: "early-cs", offer: "Early offer" });
  assert.equal(first.code, again.code);
  assert.equal(ClaimWallet.list().length, 1);
  ClaimWallet.reset();
  const after = await ClaimWallet.create({ institution_id: "cyberjaya", offer_id: "early-cs" });
  assert.notEqual(after.code, first.code);
  ClaimWallet.reset();
});

test("template copies of claim-code.js match the shared module", async () => {
  const shared = await readFile(new URL("../shared/claim-code.js", import.meta.url), "utf8");
  for (const t of ["university-template", "advisor-template"]) {
    assert.equal(await readFile(new URL(`../${t}/js/claim-code.js`, import.meta.url), "utf8"), shared, t);
  }
});
