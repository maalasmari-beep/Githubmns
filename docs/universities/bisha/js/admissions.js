// Admissions rules for one institution, computed from its OAAP 0.1 profile.
// Pure logic: no DOM, no network. The page, the page's site actions and the bridge
// (which other agent sites call) all use this one module, so every answer comes from
// the same code.
import { ClaimCode } from "./claim-code.js";

/**
 * Reads an OAAP 0.1 admissions profile and answers questions about it.
 */
export class Admissions {
  /**
   * How close to a minimum, in points, counts as a narrow margin or a narrow gap.
   */
  static NARROW_MARGIN = 5;

  /**
   * :param profile: A parsed OAAP 0.1 profile object.
   */
  constructor(profile) {
    if (!profile || profile.oaap_version !== "0.1" || !Array.isArray(profile.programs)) {
      throw new Error("Not an OAAP 0.1 profile.");
    }
    this.profile = profile;
  }

  /**
   * Load the profile that sits next to this module's site.
   *
   * :param url: The profile's address; defaults to ../admissions-profile.json.
   * :return: A promise of an Admissions object.
   */
  static async load(url = new URL("../admissions-profile.json", import.meta.url)) {
    const response = await fetch(url);
    if (!response.ok) {
      throw new Error(`The admissions profile answered ${response.status}.`);
    }
    return new Admissions(await response.json());
  }

  /**
   * The provenance every answer carries.
   *
   * :return: Status, source URLs, last-verified date and a reminder.
   */
  source() {
    const p = this.profile;
    return {
      status: p.status || "official",
      source_urls: p.source.urls,
      last_verified: p.source.last_verified,
      note: p.status === "demo"
        ? "Demo data: illustrative values, not real requirements. Confirm with the institution."
        : "Confirm with the institution's admissions office before applying.",
    };
  }

  /**
   * Name of the institution in a language, falling back to English.
   *
   * :param names: A localized name object.
   * :param lang: A BCP 47 tag.
   * :return: The name.
   */
  static localized(names, lang = "en") {
    return (names && (names[lang] || names.en)) || "";
  }

  /**
   * Overview of the institution and its programs.
   *
   * :param filter: Optional {level, keywords[]} filter.
   * :return: Institution facts, matching programs and provenance.
   */
  listPrograms(filter = {}) {
    const p = this.profile;
    const words = (filter.keywords || []).map(w => String(w).toLowerCase()).filter(Boolean);
    const programs = p.programs.filter(prog => {
      if (filter.level && prog.level !== filter.level) return false;
      if (!words.length) return true;
      const text = [prog.id, prog.field, ...Object.values(prog.name || {})].join(" ").toLowerCase();
      return words.some(w => text.includes(w));
    }).map(prog => ({
      id: prog.id,
      name_en: Admissions.localized(prog.name, "en"),
      name_ar: Admissions.localized(prog.name, "ar"),
      level: prog.level,
      field: prog.field,
      duration_years: prog.duration_years,
      language: prog.language,
      program_url: prog.program_url,
    }));
    return {
      ok: true,
      institution: {
        name_en: Admissions.localized(p.institution.name, "en"),
        name_ar: Admissions.localized(p.institution.name, "ar"),
        country: p.institution.country,
        city: p.institution.city,
        website: p.institution.website,
        admissions_url: p.institution.admissions_url,
        languages_of_instruction: p.institution.languages_of_instruction,
      },
      admission_cycle: p.admission_cycle.label,
      programs: programs,
      total_programs: p.programs.length,
      ...this.source(),
    };
  }

  /**
   * Find a program by id.
   *
   * :param id: The program id.
   * :return: The program, or undefined.
   */
  program(id) {
    return this.profile.programs.find(prog => prog.id === id);
  }

  /**
   * Apply a weighted-score formula: S = 100 * sum(w * s_t / m).
   *
   * :param formulaId: The formula id.
   * :param grades: Scores keyed by test name.
   * :return: {ok, score, missing[]}; score rounded to two decimals.
   */
  weightedScore(formulaId, grades = {}) {
    const formula = (this.profile.weighted_score_formulas || []).find(f => f.id === formulaId);
    if (!formula) {
      return { ok: false, reason: `Unknown formula ${formulaId}.`, missing: [] };
    }
    const missing = formula.components.filter(c => typeof grades[c.test] !== "number").map(c => c.test);
    if (missing.length) {
      return { ok: false, reason: `Missing scores: ${missing.join(", ")}.`, missing: missing };
    }
    const out = [];
    for (const c of formula.components) {
      const s = grades[c.test];
      if (s < 0 || s > c.scale_max) {
        return { ok: false, reason: `${c.test} must be between 0 and ${c.scale_max}.`, missing: [] };
      }
      out.push(c.weight * (s / c.scale_max));
    }
    const score = Math.round(100 * out.reduce((a, b) => a + b, 0) * 100) / 100;
    return {
      ok: true,
      score: score,
      formula: formula.label || formula.id,
      weights: formula.components.map(c => `${c.test} ${Math.round(c.weight * 100)}%`).join(", "),
      missing: [],
    };
  }

  /**
   * Express an applicant's grade on a program's grading system, linearly.
   *
   * :param applicant: The anonymous applicant profile.
   * :param system: "percentage" or "gpa".
   * :param scaleMax: The program's scale maximum.
   * :return: {value, converted} or null when the applicant gave no grade.
   */
  static gradeOn(applicant, system, scaleMax) {
    const g = applicant.grades || {};
    if (system === "percentage") {
      if (typeof g.high_school === "number") return { value: g.high_school, converted: false };
      if (g.gpa && typeof g.gpa.value === "number" && g.gpa.scale_max) {
        return { value: Math.round((g.gpa.value / g.gpa.scale_max) * 100 * 100) / 100, converted: true };
      }
      return null;
    }
    if (system === "gpa") {
      if (g.gpa && typeof g.gpa.value === "number" && g.gpa.scale_max) {
        const same = g.gpa.scale_max === scaleMax;
        return { value: same ? g.gpa.value : Math.round((g.gpa.value / g.gpa.scale_max) * scaleMax * 100) / 100, converted: !same };
      }
      if (typeof g.high_school === "number") {
        return { value: Math.round((g.high_school / 100) * scaleMax * 100) / 100, converted: true };
      }
    }
    return null;
  }

  /**
   * Check language-test requirements; meeting any one listed test is enough.
   *
   * :param required: The program's language_tests list.
   * :param given: The applicant's tests, keyed by test name.
   * :return: {status, detail}; status is met, not_met, missing or not_required.
   */
  static languageCheck(required = [], given = {}) {
    if (!required.length) return { status: "not_required", detail: "No language test listed." };
    const offered = required.filter(r => typeof given[r.test] === "number");
    if (!offered.length) {
      return { status: "missing", detail: `Needs one of: ${required.map(r => `${r.test} ${r.min_score}`).join(" or ")}.` };
    }
    const passed = offered.find(r => given[r.test] >= r.min_score);
    if (passed) return { status: "met", detail: `${passed.test} ${given[passed.test]} meets ${passed.min_score}.` };
    return { status: "not_met", detail: offered.map(r => `${r.test} ${given[r.test]} is below ${r.min_score}`).join("; ") + "." };
  }

  /**
   * Check an anonymous applicant against one program or all programs.
   *
   * :param applicant: {applicant_type, grades{high_school, gat, saat, sat, gpa{value, scale_max}}, language_tests{}}.
   * :param programId: Optional program id.
   * :return: Per-program results with status, score, minimum and gap, plus provenance.
   */
  checkEligibility(applicant = {}, programId) {
    const programs = programId ? [this.program(programId)].filter(Boolean) : this.profile.programs;
    if (programId && !programs.length) {
      return { ok: false, reason: `No program with id ${programId}. Call list_programs for the ids.` };
    }
    const results = programs.map(prog => this.checkProgram(applicant, prog));
    return {
      ok: true,
      institution: Admissions.localized(this.profile.institution.name, "en"),
      results: results,
      ...this.source(),
    };
  }

  /**
   * Check one program.
   *
   * :param applicant: The anonymous applicant profile.
   * :param prog: The program.
   * :return: The program's result.
   */
  checkProgram(applicant, prog) {
    const req = prog.requirements || {};
    const result = {
      program_id: prog.id,
      program: Admissions.localized(prog.name, "en"),
      status: "eligible",
      score: null,
      minimum: null,
      gap: null,
      checks: [],
      to_confirm: [],
    };
    const fail = (status) => {
      // missing_information outranks nothing; not_eligible outranks eligible and missing.
      if (status === "not_eligible") result.status = "not_eligible";
      else if (status === "missing_information" && result.status === "eligible") result.status = "missing_information";
    };
    if (req.weighted_formula) {
      const w = this.weightedScore(req.weighted_formula, applicant.grades || {});
      if (!w.ok) {
        fail("missing_information");
        result.checks.push(`Weighted score: ${w.reason}`);
      } else {
        result.score = w.score;
        result.minimum = req.min_weighted_score ?? null;
        if (result.minimum !== null) {
          result.gap = Math.round((w.score - result.minimum) * 100) / 100;
          if (result.gap < 0) fail("not_eligible");
        }
        result.checks.push(`Weighted score ${w.score} (${w.weights}) against minimum ${result.minimum}.`);
      }
    }
    if (req.min_grade) {
      const g = Admissions.gradeOn(applicant, req.min_grade.system, req.min_grade.scale_max || (req.min_grade.system === "gpa" ? 4 : 100));
      if (!g) {
        fail("missing_information");
        result.checks.push(`Grade: needs a ${req.min_grade.system} grade.`);
      } else {
        const gap = Math.round((g.value - req.min_grade.value) * 100) / 100;
        if (result.score === null) {
          result.score = g.value;
          result.minimum = req.min_grade.value;
          result.gap = gap;
        }
        if (gap < 0) fail("not_eligible");
        result.checks.push(`Grade ${g.value} on ${req.min_grade.system} against minimum ${req.min_grade.value}${g.converted ? " (linear conversion, estimate)" : ""}.`);
      }
    }
    const lang = Admissions.languageCheck(req.language_tests, applicant.language_tests || {});
    if (lang.status === "missing") fail("missing_information");
    if (lang.status === "not_met") fail("not_eligible");
    result.checks.push(`Language: ${lang.detail}`);
    for (const s of req.required_subjects || []) result.to_confirm.push(`Required subject: ${s}`);
    for (const o of req.other || []) result.to_confirm.push(o);
    return result;
  }

  /**
   * Offers this applicant qualifies for, or is close to, before applying.
   * Each offer's conditions are checked with the same code as program requirements.
   *
   * :param applicant: The anonymous applicant profile.
   * :param today: ISO date; offers past valid_until are left out.
   * :return: Qualifying offers, offers within reach, and provenance.
   */
  getOffers(applicant = {}, today = new Date().toISOString().slice(0, 10)) {
    const qualifies = [];
    const close = [];
    const needs = [];
    for (const offer of this.profile.offers || []) {
      if (offer.valid_until && today > offer.valid_until) continue;
      if (offer.applicant_types && applicant.applicant_type && !offer.applicant_types.includes(applicant.applicant_type)) continue;
      const check = this.checkProgram(applicant, { id: offer.id, name: offer.name, requirements: offer.conditions || {} });
      const summary = {
        offer_id: offer.id,
        offer: Admissions.localized(offer.name, "en"),
        offer_ar: Admissions.localized(offer.name, "ar"),
        type: offer.type,
        programs: offer.programs && offer.programs.length
          ? offer.programs.map(id => Admissions.localized((this.program(id) || {}).name, "en") || id)
          : ["All programs"],
        benefits: offer.benefits,
        seats: offer.seats ?? null,
        valid_until: offer.valid_until ?? null,
        how_to_claim: offer.how_to_claim ?? null,
        url: offer.url ?? null,
        score: check.score,
        minimum: check.minimum,
        gap: check.gap,
        checks: check.checks,
      };
      if (check.status === "eligible") qualifies.push(summary);
      else if (check.status === "missing_information") needs.push(summary);
      else if (check.gap !== null && check.gap >= -Admissions.NARROW_MARGIN) close.push(summary);
    }
    return {
      ok: true,
      institution: Admissions.localized(this.profile.institution.name, "en"),
      qualifies: qualifies,
      within_reach: close,
      needs_information: needs.map(o => ({ offer_id: o.offer_id, offer: o.offer, checks: o.checks })),
      privacy: "Computed in the visitor's browser from the scores sent; this institution learns nothing until the student applies.",
      ...this.source(),
    };
  }

  /**
   * Check an offer claim code a student wrote in an application.
   *
   * :param code: The code as typed.
   * :param today: ISO date, to flag expired offers.
   * :return: The offer the code claims, or {ok: false, reason}.
   */
  verifyClaimCode(code, today = new Date().toISOString().slice(0, 10)) {
    const parsed = ClaimCode.parse(code);
    if (!parsed.ok) return parsed;
    const mine = ClaimCode.part(this.profile.institution.id || "");
    if (!mine || parsed.institution !== mine) {
      return { ok: false, reason: `This code is for ${parsed.institution}, not this institution.` };
    }
    const offer = (this.profile.offers || []).find(o => ClaimCode.part(o.id) === parsed.offer);
    if (!offer) return { ok: false, reason: `No offer ${parsed.offer} is published here.` };
    return {
      ok: true,
      code: parsed.code,
      offer: Admissions.localized(offer.name, "en"),
      benefits: offer.benefits,
      expired: Boolean(offer.valid_until && today > offer.valid_until),
      valid_until: offer.valid_until ?? null,
      next_step: "Genuine code for this offer. Confirm the applicant meets its conditions from official scores before granting it.",
    };
  }

  /**
   * Application windows, fees and scholarships.
   *
   * :param applicantType: "domestic" or "international"; both when omitted.
   * :param programId: Optional program id for fees.
   * :param today: ISO date used to flag closed windows.
   * :return: Deadlines, fees, scholarships and provenance.
   */
  deadlinesAndFees(applicantType, programId, today = new Date().toISOString().slice(0, 10)) {
    const p = this.profile;
    const forType = row => !applicantType || row.applicant_type === applicantType || row.applicant_type === "all";
    const deadlines = p.admission_cycle.deadlines.filter(forType).map(d => ({
      ...d,
      window: today < d.opens ? "not yet open" : today > d.closes ? "closed" : "open now",
    }));
    const programs = programId ? [this.program(programId)].filter(Boolean) : p.programs;
    if (programId && !programs.length) {
      return { ok: false, reason: `No program with id ${programId}. Call list_programs for the ids.` };
    }
    const fees = programs.map(prog => ({
      program_id: prog.id,
      program: Admissions.localized(prog.name, "en"),
      tuition: (prog.tuition || []).filter(forType),
    }));
    return {
      ok: true,
      institution: Admissions.localized(p.institution.name, "en"),
      admission_cycle: p.admission_cycle.label,
      today: today,
      deadlines: deadlines,
      fees: fees,
      scholarships: p.scholarships || [],
      ...this.source(),
    };
  }
}
