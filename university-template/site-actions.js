// Registers this page's admissions reads with the agent runtime.
// agent-manifest.json loads this module through "actions.module". Only the names in
// "actions.agentTools" become model tools, called website_<name>.
import { App } from "./js/state.js";
import { ActionDefs } from "./js/action-defs.js";

/**
 * Wraps the page's Admissions object as read-only site actions.
 */
class SiteActions {
  /**
   * Register every site action with the runtime.
   *
   * :param actions: The runtime registry facade with a register(definition) method.
   */
  static registerActions(actions) {
    for (const definition of ActionDefs.all(App.page)) {
      actions.register(definition);
    }
  }
}

export const registerActions = SiteActions.registerActions;
