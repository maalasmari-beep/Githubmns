// Action definitions shared by the page's site actions and the bridge, so a partner's
// agent and this page's agent see the same names, inputs and descriptions.

/**
 * Builds the three read actions over an Admissions object.
 */
export class ActionDefs {
  /**
   * The anonymous applicant profile. No names, IDs or contact details.
   */
  static APPLICANT = {
    type: "object",
    additionalProperties: false,
    description: "Anonymous academic profile only. Never names, IDs, emails or phone numbers.",
    properties: {
      applicant_type: { type: "string", enum: ["domestic", "international"] },
      grades: {
        type: "object",
        additionalProperties: false,
        properties: {
          high_school: { type: "number", minimum: 0, maximum: 100, description: "High-school percentage." },
          gat: { type: "number", minimum: 0, maximum: 100, description: "Saudi General Aptitude Test (Qudrat)." },
          saat: { type: "number", minimum: 0, maximum: 100, description: "Saudi Achievement Test (Tahsili)." },
          sat: { type: "number", minimum: 400, maximum: 1600 },
          gpa: {
            type: "object",
            additionalProperties: false,
            required: ["value", "scale_max"],
            properties: {
              value: { type: "number", minimum: 0, maximum: 10 },
              scale_max: { type: "number", enum: [4, 5, 10] },
            },
          },
        },
      },
      language_tests: {
        type: "object",
        additionalProperties: false,
        properties: {
          IELTS: { type: "number", minimum: 0, maximum: 9 },
          TOEFL_iBT: { type: "number", minimum: 0, maximum: 120 },
          STEP: { type: "number", minimum: 0, maximum: 100 },
        },
      },
    },
  };

  /**
   * :param admissions: An Admissions object.
   * :param extra: Fields to add to every definition, such as availability and callerOrigins.
   * :return: The three action definitions.
   */
  static all(admissions, extra = {}) {
    return [
      {
        name: "list_programs",
        description: "Read this institution's facts and programs (ids, names, level, field, language, links), with source and last-verified date. Call it before answering about programs, and to get program ids.",
        effect: "read",
        inputSchema: {
          type: "object",
          additionalProperties: false,
          properties: {
            level: { type: "string", enum: ["diploma", "bachelor", "master", "doctorate"] },
            keywords: { type: "array", maxItems: 5, items: { type: "string", maxLength: 40 }, description: "English words to match program names or fields, such as computer, engineering." },
          },
        },
        execute: args => admissions.listPrograms(args || {}),
        ...extra,
      },
      {
        name: "check_eligibility",
        description: "Check an anonymous applicant's grades and tests against this institution's published requirements, with this institution's own weighted-score formula. Returns per program: eligible, not_eligible or missing_information, the score, the minimum and the gap, plus source. Call it whenever the visitor gives grades or asks about their chances.",
        effect: "read",
        inputSchema: {
          type: "object",
          additionalProperties: false,
          required: ["applicant"],
          properties: {
            applicant: ActionDefs.APPLICANT,
            program_id: { type: "string", enum: admissions.profile.programs.map(p => p.id), description: "Optional; omit to check every program." },
          },
        },
        execute: args => admissions.checkEligibility(args.applicant, args.program_id),
        ...extra,
      },
      {
        name: "get_offers",
        description: "Find this institution's offers (scholarships, early admission, honours programmes, fee discounts) that an anonymous applicant qualifies for or is within 5 points of, with benefits, seats, deadline and how to claim. Call it whenever the visitor gives scores or asks about scholarships or offers.",
        effect: "read",
        inputSchema: {
          type: "object",
          additionalProperties: false,
          required: ["applicant"],
          properties: { applicant: ActionDefs.APPLICANT },
        },
        execute: args => admissions.getOffers(args.applicant),
        ...extra,
      },
      {
        name: "get_deadlines_and_fees",
        description: "Read application windows (with open, closed or not yet open today), tuition per program and scholarships, with source. Call it before answering about dates, costs or funding.",
        effect: "read",
        inputSchema: {
          type: "object",
          additionalProperties: false,
          properties: {
            applicant_type: { type: "string", enum: ["domestic", "international"] },
            program_id: { type: "string", enum: admissions.profile.programs.map(p => p.id) },
          },
        },
        execute: args => admissions.deadlinesAndFees((args || {}).applicant_type, (args || {}).program_id),
        ...extra,
      },
    ];
  }
}
