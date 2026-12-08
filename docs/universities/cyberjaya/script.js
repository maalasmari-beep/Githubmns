// Renders the admissions page from the page object. The page works without the assistant.
import { App } from "./js/state.js";
import { Admissions } from "./js/admissions.js";

/**
 * Fills the page from the profile and runs the eligibility form.
 */
class AdmissionsPage {
  /**
   * Create an element with text.
   *
   * :param tag: The tag name.
   * :param text: The text content.
   * :return: The element.
   */
  static el(tag, text = "") {
    const node = document.createElement(tag);
    node.textContent = text;
    return node;
  }

  /**
   * Describe a program's requirements in one line.
   *
   * :param prog: The program.
   * :return: The text.
   */
  static requirementText(prog) {
    const r = prog.requirements || {};
    const parts = [];
    if (r.weighted_formula) parts.push(`weighted score ≥ ${r.min_weighted_score}`);
    if (r.min_grade) parts.push(`${r.min_grade.system} ≥ ${r.min_grade.value}`);
    for (const t of r.language_tests || []) parts.push(`${t.test} ≥ ${t.min_score}`);
    for (const s of r.required_subjects || []) parts.push(`subject: ${s}`);
    for (const o of r.other || []) parts.push(o);
    return parts.join("; ") || "See the program page";
  }

  /**
   * Render every section.
   */
  static render() {
    const a = App.page;
    const p = a.profile;
    document.title = `${Admissions.localized(p.institution.name)} — Admissions`;
    document.querySelector("#inst-name").textContent = Admissions.localized(p.institution.name, "en");
    document.querySelector("#inst-name-ar").textContent = p.institution.name.ar || "";
    document.querySelector("#inst-meta").textContent = `${p.institution.city || ""}${p.institution.city ? ", " : ""}${p.institution.country} · ${p.admission_cycle.label}`;
    document.querySelector("#demo-badge").hidden = p.status !== "demo";

    const body = document.querySelector("#programs-table tbody");
    body.replaceChildren();
    for (const prog of p.programs) {
      const row = document.createElement("tr");
      const name = document.createElement("td");
      if (prog.program_url) {
        const link = AdmissionsPage.el("a", Admissions.localized(prog.name, "en"));
        link.href = prog.program_url;
        name.append(link);
      } else {
        name.textContent = Admissions.localized(prog.name, "en");
      }
      if (prog.name.ar) {
        const ar = AdmissionsPage.el("span", ` · ${prog.name.ar}`);
        ar.lang = "ar";
        name.append(ar);
      }
      row.append(name, AdmissionsPage.el("td", prog.level), AdmissionsPage.el("td", prog.field), AdmissionsPage.el("td", prog.language || ""), AdmissionsPage.el("td", AdmissionsPage.requirementText(prog)));
      body.append(row);
    }

    const info = a.deadlinesAndFees();
    const deadlines = document.querySelector("#deadlines");
    deadlines.replaceChildren(...info.deadlines.map(d => AdmissionsPage.el("li", `${d.applicant_type}: ${d.opens} to ${d.closes} (${d.window})${d.note ? ` — ${d.note}` : ""}`)));
    const fees = document.querySelector("#fees");
    fees.replaceChildren(...info.fees.filter(f => f.tuition.length).map(f => AdmissionsPage.el("li", `${f.program}: ${f.tuition.map(t => `${t.applicant_type} ${t.amount.toLocaleString("en")} ${t.currency} per ${t.per}`).join("; ")}`)));
    const offers = document.querySelector("#offers");
    offers.replaceChildren(...(p.offers || []).map(o => {
      const item = AdmissionsPage.el("li", `${Admissions.localized(o.name, "en")} (${o.type.replace("_", " ")}): ${AdmissionsPage.requirementText({ requirements: o.conditions })}${o.applicant_types ? ` · ${o.applicant_types.join(", ")} applicants` : ""} → ${o.benefits.join("; ")}${o.valid_until ? ` · until ${o.valid_until}` : ""}${o.seats ? ` · ${o.seats} seats` : ""}`);
      return item;
    }));
    if (!offers.children.length) offers.append(AdmissionsPage.el("li", "No offers published."));

    const src = a.source();
    const source = document.querySelector("#source");
    source.replaceChildren(AdmissionsPage.el("span", `Source: `));
    for (const url of src.source_urls) {
      const link = AdmissionsPage.el("a", url);
      link.href = url;
      source.append(link, AdmissionsPage.el("span", " "));
    }
    source.append(AdmissionsPage.el("span", `· last verified ${src.last_verified}. ${src.note}`));
  }

  /**
   * Read the form into an anonymous applicant profile.
   *
   * :param form: The form element.
   * :return: The applicant profile.
   */
  static applicantFrom(form) {
    const data = new FormData(form);
    const num = name => (data.get(name) === "" || data.get(name) === null ? undefined : Number(data.get(name)));
    const clean = obj => Object.fromEntries(Object.entries(obj).filter(([, v]) => v !== undefined));
    return {
      applicant_type: data.get("applicant_type"),
      grades: clean({ high_school: num("high_school"), gat: num("gat"), saat: num("saat") }),
      language_tests: clean({ IELTS: num("IELTS"), TOEFL_iBT: num("TOEFL_iBT") }),
    };
  }

  /**
   * Run the eligibility check from the form.
   *
   * :param event: The submit event.
   */
  static onCheck(event) {
    event.preventDefault();
    const out = App.page.checkEligibility(AdmissionsPage.applicantFrom(event.target));
    const list = document.createElement("ul");
    for (const r of out.results) {
      const label = { eligible: "Eligible", not_eligible: "Not eligible", missing_information: "Missing information" }[r.status];
      const gap = r.gap === null ? "" : ` (score ${r.score}, minimum ${r.minimum}, gap ${r.gap > 0 ? "+" : ""}${r.gap})`;
      list.append(AdmissionsPage.el("li", `${r.program}: ${label}${gap}. ${r.checks.join(" ")}`));
    }
    document.querySelector("#check-result").replaceChildren(list);
    const found = App.page.getOffers(AdmissionsPage.applicantFrom(event.target));
    const lines = [...found.qualifies.map(o => `You qualify: ${o.offer} → ${o.benefits.join("; ")}. ${o.how_to_claim || ""}`), ...found.within_reach.map(o => `Within reach (gap ${o.gap}): ${o.offer}`)];
    document.querySelector("#offer-result").replaceChildren(...(lines.length ? lines : ["No offers for these scores."]).map(line => AdmissionsPage.el("p", line)));
  }

  /**
   * Render and wire the form.
   */
  static start() {
    AdmissionsPage.render();
    document.querySelector("#check-form").addEventListener("submit", AdmissionsPage.onCheck);
    document.querySelector("#verify-form").addEventListener("submit", event => {
      event.preventDefault();
      const r = App.page.verifyClaimCode(new FormData(event.target).get("code"));
      document.querySelector("#verify-result").textContent = r.ok
        ? `Valid: ${r.offer} → ${r.benefits.join("; ")}${r.expired ? " (offer has expired)" : ""}. ${r.next_step}`
        : `Not valid: ${r.reason}`;
    });
  }
}

AdmissionsPage.start();
