// The advisor page: the anonymous profile form, the grade converter and the list of
// connected universities. It works without the assistant.
import { StudentProfile, GradeConverter, ClaimWallet } from "./js/advisor.js";
import { UNIVERSITIES } from "./js/universities.js";

/**
 * The page object the assistant's actions share with the page's own form.
 */
class AdvisorPage {
  /**
   * Save fields into the profile and show them in the form.
   *
   * :param update: Profile fields.
   * :return: The storage receipt.
   */
  saveProfile(update) {
    const receipt = StudentProfile.save(update);
    if (receipt.ok && typeof document !== "undefined") AdvisorPage.fillForm(receipt.profile);
    return receipt;
  }

  /**
   * Make an offer code and show it in the page's list.
   *
   * :param args: {institution_id, offer_id, offer}.
   * :return: A promise of the receipt.
   */
  async createCode(args) {
    const u = UNIVERSITIES.find(x => x.id === args.institution_id);
    const receipt = await ClaimWallet.create({ ...args, university: u ? u.name_en : args.institution_id });
    if (typeof document !== "undefined") AdvisorPage.renderCodes();
    return receipt;
  }

  /**
   * Show the student's offer codes.
   */
  static renderCodes() {
    const list = document.querySelector("#codes");
    if (!list) return;
    const codes = ClaimWallet.list();
    list.replaceChildren(...codes.map(c => {
      const item = document.createElement("li");
      const code = document.createElement("code");
      code.textContent = c.code;
      item.append(code, document.createTextNode(` — ${c.offer} · ${c.university}`));
      return item;
    }));
    if (!codes.length) {
      const empty = document.createElement("li");
      empty.textContent = "No codes yet. Ask your advisor for an offer's code. · لا توجد رموز بعد.";
      list.append(empty);
    }
  }

  /**
   * Put a profile's values into the form.
   *
   * :param profile: The profile.
   */
  static fillForm(profile) {
    const form = document.querySelector("#profile-form");
    if (!form) return;
    const g = profile.grades || {};
    const t = profile.language_tests || {};
    const set = (name, value) => {
      const field = form.elements.namedItem(name);
      if (field && value !== undefined && value !== null) field.value = value;
    };
    set("applicant_type", profile.applicant_type);
    set("home_country", profile.home_country);
    set("level", profile.level);
    set("high_school", g.high_school);
    set("gat", g.gat);
    set("saat", g.saat);
    set("gpa", g.gpa && g.gpa.value);
    set("gpa_scale", g.gpa && g.gpa.scale_max);
    set("IELTS", t.IELTS);
    set("TOEFL_iBT", t.TOEFL_iBT);
    set("STEP", t.STEP);
    set("interests", (profile.interests || []).join(", "));
    for (const box of form.querySelectorAll('input[name="preferred_countries"]')) {
      box.checked = (profile.preferred_countries || []).includes(box.value);
    }
    document.querySelector("#profile-status").textContent = Object.keys(profile).length ? "Saved in this browser only · محفوظ في هذا المتصفح فقط" : "";
  }

  /**
   * Read the form into profile fields.
   *
   * :param form: The form.
   * :return: The profile update.
   */
  static readForm(form) {
    const data = new FormData(form);
    const num = name => (data.get(name) === "" || data.get(name) === null ? undefined : Number(data.get(name)));
    const clean = obj => Object.fromEntries(Object.entries(obj).filter(([, v]) => v !== undefined && v !== ""));
    const grades = clean({ high_school: num("high_school"), gat: num("gat"), saat: num("saat") });
    if (num("gpa") !== undefined) grades.gpa = { value: num("gpa"), scale_max: num("gpa_scale") || 4 };
    return clean({
      applicant_type: data.get("applicant_type") || undefined,
      home_country: (data.get("home_country") || "").toUpperCase() || undefined,
      level: data.get("level") || undefined,
      grades: grades,
      language_tests: clean({ IELTS: num("IELTS"), TOEFL_iBT: num("TOEFL_iBT"), STEP: num("STEP") }),
      interests: String(data.get("interests") || "").split(",").map(s => s.trim()).filter(Boolean).slice(0, 6),
      preferred_countries: data.getAll("preferred_countries"),
    });
  }

  /**
   * Render the university list and wire the forms.
   */
  static start() {
    const list = document.querySelector("#universities");
    for (const u of UNIVERSITIES) {
      const item = document.createElement("li");
      const link = document.createElement("a");
      link.href = u.page_url;
      link.textContent = u.name_en;
      const ar = document.createElement("span");
      ar.lang = "ar";
      ar.textContent = ` · ${u.name_ar} · ${u.country}`;
      item.append(link, ar);
      list.append(item);
    }
    const countries = document.querySelector("#country-boxes");
    for (const code of [...new Set(UNIVERSITIES.map(u => u.country))]) {
      const label = document.createElement("label");
      label.className = "inline";
      const box = document.createElement("input");
      box.type = "checkbox";
      box.name = "preferred_countries";
      box.value = code;
      label.append(box, document.createTextNode(` ${code}`));
      countries.append(label);
    }
    AdvisorPage.fillForm(StudentProfile.load());
    AdvisorPage.renderCodes();
    document.querySelector("#codes-reset").addEventListener("click", () => {
      ClaimWallet.reset();
      AdvisorPage.renderCodes();
    });
    document.querySelector("#profile-form").addEventListener("submit", event => {
      event.preventDefault();
      StudentProfile.clear();
      App.page.saveProfile(AdvisorPage.readForm(event.target));
    });
    document.querySelector("#profile-clear").addEventListener("click", () => {
      StudentProfile.clear();
      document.querySelector("#profile-form").reset();
      document.querySelector("#profile-status").textContent = "Deleted · تم الحذف";
    });
    document.querySelector("#convert-form").addEventListener("submit", event => {
      event.preventDefault();
      const d = new FormData(event.target);
      const r = GradeConverter.convert(Number(d.get("value")), Number(d.get("from")), Number(d.get("to")));
      document.querySelector("#convert-result").textContent = r.ok ? `≈ ${r.value} / ${r.to_scale} (${r.method})` : r.reason;
    });
  }
}

/**
 * Holds the page object.
 */
export class App {
  static page = new AdvisorPage();
}

if (typeof document !== "undefined" && document.querySelector("#profile-form")) {
  AdvisorPage.start();
}
