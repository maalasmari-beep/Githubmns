// The student advisor's own logic: the anonymous profile kept in this browser, linear
// grade conversion and grouping of university answers. Pure functions plus one small
// storage wrapper, so the page, the assistant's actions and the tests share it.

/**
 * The anonymous academic profile, stored only in this browser.
 */
export class StudentProfile {
  /**
   * The localStorage key.
   */
  static KEY = "oaap-advisor-profile-v1";

  /**
   * The fields a profile may hold. Nothing that identifies a person.
   */
  static FIELDS = ["applicant_type", "home_country", "grades", "language_tests", "interests", "preferred_countries", "level"];

  /**
   * In-memory fallback when browser storage is unavailable.
   */
  static memory = null;

  /**
   * Read the saved profile.
   *
   * :return: The profile object, empty when nothing is saved.
   */
  static load() {
    try {
      const raw = globalThis.localStorage && globalThis.localStorage.getItem(StudentProfile.KEY);
      if (raw) return JSON.parse(raw);
    } catch (error) {
      // Storage can be blocked; fall back to memory.
    }
    return StudentProfile.memory ? structuredClone(StudentProfile.memory) : {};
  }

  /**
   * Merge an update into the saved profile, keeping only known fields.
   *
   * :param update: Fields to add or change.
   * :return: {ok, profile} or {ok: false, reason}.
   */
  static save(update = {}) {
    const unknown = Object.keys(update).filter(k => !StudentProfile.FIELDS.includes(k));
    if (unknown.length) {
      return { ok: false, reason: `Not stored: ${unknown.join(", ")}. Only scores, tests, interests and preferences are kept.` };
    }
    const current = StudentProfile.load();
    const next = { ...current, ...update };
    for (const key of ["grades", "language_tests"]) {
      if (update[key]) next[key] = { ...(current[key] || {}), ...update[key] };
    }
    StudentProfile.memory = structuredClone(next);
    try {
      if (globalThis.localStorage) globalThis.localStorage.setItem(StudentProfile.KEY, JSON.stringify(next));
    } catch (error) {
      // Memory copy still holds it for this tab.
    }
    return { ok: true, profile: next, stored: "this browser only" };
  }

  /**
   * Delete the saved profile.
   *
   * :return: {ok: true}.
   */
  static clear() {
    StudentProfile.memory = null;
    try {
      if (globalThis.localStorage) globalThis.localStorage.removeItem(StudentProfile.KEY);
    } catch (error) {
      // Nothing to remove.
    }
    return { ok: true };
  }
}

/**
 * Converts grades between scales.
 */
export class GradeConverter {
  /**
   * Convert a grade linearly between two scales.
   *
   * :param value: The grade.
   * :param fromMax: Its scale maximum, such as 100 or 5.
   * :param toMax: The target scale maximum, such as 4.
   * :return: {ok, value, method} or {ok: false, reason}.
   */
  static convert(value, fromMax, toMax) {
    if (!(fromMax > 0) || !(toMax > 0)) return { ok: false, reason: "Scale maximums must be positive." };
    if (value < 0 || value > fromMax) return { ok: false, reason: `The grade must be between 0 and ${fromMax}.` };
    return {
      ok: true,
      value: Math.round((value / fromMax) * toMax * 100) / 100,
      from: `${value}/${fromMax}`,
      to_scale: toMax,
      method: "linear estimate; each university's own conversion rules decide",
    };
  }
}

/**
 * Groups university answers into safe, match, reach and other.
 */
export class Planner {
  /**
   * Points above or below a minimum that separate the groups.
   */
  static MARGIN = 5;

  /**
   * Group program results reported by universities.
   *
   * :param options: [{university, program, status, score, minimum, gap, closes}].
   * :return: Groups, each sorted by gap, plus the rule used.
   */
  static group(options = []) {
    const groups = { safe: [], match: [], reach: [], unlikely: [], needs_information: [] };
    for (const o of options) {
      const gap = typeof o.gap === "number" ? o.gap : null;
      if (o.status === "missing_information" || gap === null && o.status !== "not_eligible") groups.needs_information.push(o);
      else if (o.status === "eligible" && gap >= Planner.MARGIN) groups.safe.push(o);
      else if (o.status === "eligible") groups.match.push(o);
      else if (gap !== null && gap >= -Planner.MARGIN) groups.reach.push(o);
      else groups.unlikely.push(o);
    }
    for (const list of Object.values(groups)) list.sort((a, b) => (b.gap ?? -1e9) - (a.gap ?? -1e9));
    const closing = options.filter(o => o.closes).map(o => ({ university: o.university, program: o.program, closes: o.closes })).sort((a, b) => a.closes.localeCompare(b.closes));
    return {
      ok: true,
      groups: groups,
      deadlines_soonest_first: closing,
      rule: `safe: eligible with ${Planner.MARGIN}+ points to spare; match: eligible by less; reach: below the minimum by up to ${Planner.MARGIN}; unlikely: further below; needs_information: a score or test is missing.`,
    };
  }
}
