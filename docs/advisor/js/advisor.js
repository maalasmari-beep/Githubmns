// The student advisor's own logic: the anonymous profile kept in this browser, linear
// grade conversion and grouping of university answers. Pure functions plus one small
// storage wrapper, so the page, the assistant's actions and the tests share it.
import { ClaimCode } from "./claim-code.js";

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
 * The student's offer claim codes, made from a random secret kept in this browser.
 */
export class ClaimWallet {
  /**
   * The localStorage keys.
   */
  static SECRET_KEY = "oaap-advisor-secret-v1";
  static CODES_KEY = "oaap-advisor-codes-v1";

  /**
   * In-memory fallback when browser storage is unavailable.
   */
  static memory = { secret: null, codes: [] };

  /**
   * Read a stored value.
   *
   * :param key: The key.
   * :return: The parsed value or null.
   */
  static read(key) {
    try {
      const raw = globalThis.localStorage && globalThis.localStorage.getItem(key);
      return raw ? JSON.parse(raw) : null;
    } catch (error) {
      return null;
    }
  }

  /**
   * Store a value; the memory copy keeps it for this tab if storage fails.
   *
   * :param key: The key.
   * :param value: The value.
   */
  static write(key, value) {
    try {
      if (globalThis.localStorage) globalThis.localStorage.setItem(key, JSON.stringify(value));
    } catch (error) {
      // Memory copy only.
    }
  }

  /**
   * The student's secret, made on first use.
   *
   * :return: 16 random bytes.
   */
  static secret() {
    const stored = ClaimWallet.read(ClaimWallet.SECRET_KEY) || ClaimWallet.memory.secret;
    if (stored) return Uint8Array.from(stored);
    const fresh = Array.from(globalThis.crypto.getRandomValues(new Uint8Array(16)));
    ClaimWallet.memory.secret = fresh;
    ClaimWallet.write(ClaimWallet.SECRET_KEY, fresh);
    return Uint8Array.from(fresh);
  }

  /**
   * Codes made so far.
   *
   * :return: [{code, institution_id, university, offer_id, offer, created}].
   */
  static list() {
    return ClaimWallet.read(ClaimWallet.CODES_KEY) || ClaimWallet.memory.codes.slice();
  }

  /**
   * Make, or find again, the code for one offer.
   *
   * :param entry: {institution_id, university, offer_id, offer}.
   * :return: A promise of {ok, code, ...}.
   */
  static async create(entry) {
    const code = await ClaimCode.make(ClaimWallet.secret(), entry.institution_id, entry.offer_id);
    const codes = ClaimWallet.list().filter(c => c.code !== code);
    const record = { code: code, institution_id: entry.institution_id, university: entry.university || entry.institution_id, offer_id: entry.offer_id, offer: entry.offer || entry.offer_id, created: new Date().toISOString().slice(0, 10) };
    codes.push(record);
    ClaimWallet.memory.codes = codes.slice();
    ClaimWallet.write(ClaimWallet.CODES_KEY, codes);
    return { ok: true, ...record, how_to_use: "Write this code in the application to that university. It does not reveal your name, and no other university can link it to you." };
  }

  /**
   * Revoke every code: new secret, empty list.
   *
   * :return: {ok: true}.
   */
  static reset() {
    ClaimWallet.memory = { secret: null, codes: [] };
    try {
      if (globalThis.localStorage) {
        globalThis.localStorage.removeItem(ClaimWallet.SECRET_KEY);
        globalThis.localStorage.removeItem(ClaimWallet.CODES_KEY);
      }
    } catch (error) {
      // Nothing stored.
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
 * Maps a student's interests, in Arabic or English, to fields of study.
 */
export class FieldSuggester {
  /**
   * ISCED-F 2013 broad fields with bilingual cue words, example majors and the search
   * keywords universities' list_programs understands.
   */
  static FIELDS = [
    { field: "06 ICT", name_en: "Information and communication technologies", name_ar: "تقنية المعلومات والاتصالات",
      cues: ["comput", "program", "coding", "code", "software", "app", "game", "ai", "artificial", "robot", "cyber", "network", "data", "حاسب", "حاسوب", "برمج", "تطبيق", "ألعاب", "العاب", "ذكاء", "روبوت", "أمن سيبراني", "سيبران", "شبكات", "بيانات", "تقنية"],
      majors: ["Computer Science", "Artificial Intelligence", "Cybersecurity", "Information Technology", "Data Science"], keywords: ["computer", "information", "artificial", "data"] },
    { field: "07 Engineering", name_en: "Engineering, manufacturing and construction", name_ar: "الهندسة والتصنيع والبناء",
      cues: ["engineer", "build", "machine", "electric", "mechanic", "design structures", "هندس", "آلات", "كهرب", "ميكانيك", "بناء", "تصميم"],
      majors: ["Electrical Engineering", "Mechanical Engineering", "Civil Engineering"], keywords: ["engineering"] },
    { field: "05 Natural sciences, mathematics and statistics", name_en: "Natural sciences, mathematics and statistics", name_ar: "العلوم الطبيعية والرياضيات والإحصاء",
      cues: ["math", "statistic", "physics", "chemistry", "biology", "science", "رياضيات", "إحصاء", "احصاء", "فيزياء", "كيمياء", "أحياء", "احياء", "علوم"],
      majors: ["Mathematics", "Statistics and Data Science", "Physics", "Chemistry"], keywords: ["data", "science", "mathematics"] },
    { field: "09 Health and welfare", name_en: "Health and welfare", name_ar: "الصحة والرعاية",
      cues: ["medic", "doctor", "nurs", "health", "pharma", "patient", "طب", "طبيب", "تمريض", "صحة", "صيدل", "مرضى"],
      majors: ["Medicine", "Nursing", "Pharmacy", "Public Health"], keywords: ["health", "medicine", "nursing"] },
    { field: "04 Business, administration and law", name_en: "Business, administration and law", name_ar: "الأعمال والإدارة والقانون",
      cues: ["business", "manage", "market", "finance", "account", "trade", "law", "lead", "أعمال", "اعمال", "إدارة", "ادارة", "تسويق", "مالية", "محاسب", "تجارة", "قانون", "ريادة", "قيادة"],
      majors: ["Business Administration", "Finance", "Marketing", "Law"], keywords: ["business", "management"] },
    { field: "02 Arts and humanities", name_en: "Arts and humanities", name_ar: "الفنون والعلوم الإنسانية",
      cues: ["art", "draw", "design", "multimedia", "film", "music", "language", "history", "write", "فن", "رسم", "تصميم", "وسائط", "أفلام", "لغة", "لغات", "تاريخ", "كتابة"],
      majors: ["Creative Multimedia", "Graphic Design", "Languages and Translation"], keywords: ["multimedia", "design", "arts"] },
    { field: "03 Social sciences, journalism and information", name_en: "Social sciences, journalism and information", name_ar: "العلوم الاجتماعية والإعلام",
      cues: ["psych", "people", "society", "media", "journal", "econom", "نفس", "مجتمع", "اجتماع", "إعلام", "اعلام", "صحاف", "اقتصاد"],
      majors: ["Psychology", "Economics", "Media and Communication"], keywords: ["psychology", "economics", "media"] },
    { field: "01 Education", name_en: "Education", name_ar: "التربية والتعليم",
      cues: ["teach", "education", "children", "تدريس", "تعليم", "معلم", "أطفال", "اطفال"],
      majors: ["Education", "Early Childhood Education"], keywords: ["education"] },
  ];

  /**
   * Suggest fields from interest phrases by cue words.
   *
   * :param interests: Phrases in Arabic or English.
   * :return: Fields ranked by matches, each with the cue words that matched.
   */
  static suggest(interests = []) {
    const text = interests.join(" ").toLowerCase();
    // Latin cues match at the start of a word ("art" in "arts", not in "start");
    // the two-letter "ai" must be a whole word; Arabic cues match anywhere.
    const hit = cue => {
      if (!/^[a-z ]+$/.test(cue)) return text.includes(cue);
      return new RegExp(cue === "ai" ? "\\bai\\b" : `\\b${cue}`).test(text);
    };
    const ranked = FieldSuggester.FIELDS.map(f => {
      const matched = f.cues.filter(hit);
      return { field: f.field, name_en: f.name_en, name_ar: f.name_ar, example_majors: f.majors, search_keywords: f.keywords, matched_cues: matched, score: matched.length };
    }).filter(f => f.score > 0).sort((a, b) => b.score - a.score).slice(0, 3);
    return {
      ok: true,
      suggestions: ranked,
      note: ranked.length
        ? "A starting point from the student's own words, not a decision. Confirm with the student."
        : "No field matched these words. Ask the student what they enjoy doing, in their own words.",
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
