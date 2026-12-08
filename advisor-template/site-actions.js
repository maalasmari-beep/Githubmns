// Registers the advisor page's actions with the agent runtime. Only the names in
// "actions.agentTools" become model tools, called website_<name>.
import { App } from "./script.js";
import { StudentProfile, GradeConverter, Planner, FieldSuggester, ClaimWallet } from "./js/advisor.js";
import { UNIVERSITIES } from "./js/universities.js";

/**
 * The advisor's own actions: the anonymous profile, grade conversion, grouping and the
 * list of connected universities.
 */
class SiteActions {
  /**
   * Grades and tests a profile may hold.
   */
  static PROFILE_SCHEMA = {
    type: "object",
    additionalProperties: false,
    properties: {
      applicant_type: { type: "string", enum: ["domestic", "international"], description: "Relative to home_country." },
      home_country: { type: "string", minLength: 2, maxLength: 2, description: "ISO 3166 code of the student's home country, such as SA." },
      level: { type: "string", enum: ["diploma", "bachelor", "master"] },
      grades: {
        type: "object",
        additionalProperties: false,
        properties: {
          high_school: { type: "number", minimum: 0, maximum: 100 },
          gat: { type: "number", minimum: 0, maximum: 100 },
          saat: { type: "number", minimum: 0, maximum: 100 },
          gpa: {
            type: "object",
            additionalProperties: false,
            required: ["value", "scale_max"],
            properties: { value: { type: "number", minimum: 0, maximum: 10 }, scale_max: { type: "number", enum: [4, 5, 10] } },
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
      interests: { type: "array", maxItems: 6, items: { type: "string", maxLength: 40 } },
      preferred_countries: { type: "array", maxItems: 6, items: { type: "string", minLength: 2, maxLength: 2, description: "ISO 3166 code, such as MY." } },
    },
  };

  /**
   * Register every action.
   *
   * :param actions: The runtime registry facade.
   */
  static registerActions(actions) {
    actions.register({
      name: "get_student_profile",
      description: "Read the student's saved anonymous profile (scores, tests, interests, preferred countries) from this browser. Call it at the start of each turn that needs the student's scores; the student can also edit it on the page.",
      effect: "read",
      inputSchema: { type: "object", additionalProperties: false, properties: {} },
      execute: () => ({ ok: true, profile: StudentProfile.load() }),
    });
    actions.register({
      name: "save_student_profile",
      description: "Save scores, tests, interests or preferences the student just gave into the page's profile form, in this browser only. Call it only with values the student stated. Never store names, IDs or contact details.",
      effect: "write",
      inputSchema: SiteActions.PROFILE_SCHEMA,
      execute: args => App.page.saveProfile(args),
    });
    actions.register({
      name: "convert_grade",
      description: "Convert a grade linearly between scales, such as 92 out of 100 to a 4-point GPA. Use it whenever you mention a converted grade; never convert in your head. Each university applies its own rules.",
      effect: "read",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["value", "from_scale_max", "to_scale_max"],
        properties: {
          value: { type: "number", minimum: 0 },
          from_scale_max: { type: "number", minimum: 0.01 },
          to_scale_max: { type: "number", minimum: 0.01 },
        },
      },
      execute: args => GradeConverter.convert(args.value, args.from_scale_max, args.to_scale_max),
    });
    actions.register({
      name: "suggest_fields",
      description: "Suggest up to three fields of study, with example majors and search keywords, from the student's interests in their own words (Arabic or English). Call it after the student answers what they enjoy, before asking universities.",
      effect: "read",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["interests"],
        properties: { interests: { type: "array", minItems: 1, maxItems: 6, items: { type: "string", maxLength: 120 }, description: "The student's own phrases, unchanged." } },
      },
      execute: args => FieldSuggester.suggest(args.interests),
    });
    actions.register({
      name: "group_options",
      description: "Group the programs that universities reported into safe, match, reach, unlikely and needs_information, with deadlines soonest first. Call it once after the universities answer, copying each program's status, score, minimum, gap and closing date exactly as reported.",
      effect: "read",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["options"],
        properties: {
          options: {
            type: "array",
            maxItems: 40,
            items: {
              type: "object",
              additionalProperties: false,
              required: ["university", "program", "status"],
              properties: {
                university: { type: "string", maxLength: 80 },
                program: { type: "string", maxLength: 120 },
                status: { type: "string", enum: ["eligible", "not_eligible", "missing_information"] },
                score: { type: "number" },
                minimum: { type: "number" },
                gap: { type: "number" },
                closes: { type: "string", format: "date" },
              },
            },
          },
        },
      },
      execute: args => Planner.group(args.options),
    });
    actions.register({
      name: "create_offer_code",
      description: "Make the student's private claim code for one offer that a university reported, to write in that application. Same student and offer always give the same code; no other university can link it. Call it only when the student asks for an offer or its code. The offer_id is the id in the university's reply.",
      effect: "write",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["institution_id", "offer_id"],
        properties: {
          institution_id: { type: "string", enum: UNIVERSITIES.map(u => u.id), description: "The university's id from list_universities." },
          offer_id: { type: "string", minLength: 1, maxLength: 40 },
          offer: { type: "string", maxLength: 120, description: "The offer's name, for the student's list." },
        },
      },
      execute: args => App.page.createCode(args),
    });
    actions.register({
      name: "list_offer_codes",
      description: "Read the claim codes this student has made, with university and offer.",
      effect: "read",
      inputSchema: { type: "object", additionalProperties: false, properties: {} },
      execute: () => ({ ok: true, codes: ClaimWallet.list() }),
    });
    actions.register({
      name: "list_universities",
      description: "List the universities this advisor can consult: name, country, admissions page link and the tool that asks each one. Call it to choose which universities to ask and to give their links.",
      effect: "read",
      inputSchema: { type: "object", additionalProperties: false, properties: {} },
      execute: () => ({ ok: true, universities: UNIVERSITIES }),
    });
  }
}

export const registerActions = SiteActions.registerActions;
