// The page object: this institution's admissions rules, loaded once from
// admissions-profile.json. The page (script.js) and the assistant's site actions
// (site-actions.js) both import it by this same URL, so they share one copy.
import { Admissions } from "./admissions.js";

const loaded = await Admissions.load();

/**
 * Holds the page's single Admissions object.
 */
export class App {
  /**
   * The loaded admissions rules for this page.
   */
  static page = loaded;
}
