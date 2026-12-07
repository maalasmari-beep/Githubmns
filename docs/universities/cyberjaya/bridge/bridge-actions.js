// The reads this site shares with other agent sites, through its action bridge.
// They return only public admissions facts and this institution's own computations on
// an anonymous profile the caller sends, so every site may call them ("*").
import { Admissions } from "../js/admissions.js";
import { ActionDefs } from "../js/action-defs.js";

/**
 * Shares the three admissions reads with partner sites.
 */
class BridgeActions {
  /**
   * Every site on the web: the reads return only what the public page shows, or
   * computations on data the caller itself sends.
   */
  static EVERY_SITE = ["*"];

  /**
   * Register the shared reads. The bridge frame has no page, so load the profile here.
   *
   * :param actions: The runtime registry facade with a register(definition) method.
   */
  static async registerActions(actions) {
    const admissions = await Admissions.load(new URL("../admissions-profile.json", import.meta.url));
    const extra = { availability: "bridge", callerOrigins: BridgeActions.EVERY_SITE };
    for (const definition of ActionDefs.all(admissions, extra)) {
      actions.register(definition);
    }
  }
}

export const registerActions = BridgeActions.registerActions;
