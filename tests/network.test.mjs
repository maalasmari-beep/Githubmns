// Checks every generated site with the real runtime and a scripted model (no LLM calls):
// the network validates, the site actions run as tools, the bridge shares the reads, and
// one model call stays within the size budget. Run after tools/make_sites.mjs.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import test from "node:test";

// The page modules load admissions-profile.json with fetch; Node's fetch has no file:.
const realFetch = globalThis.fetch;
globalThis.fetch = async (url, init) => {
  const u = new URL(String(url));
  if (u.protocol === "file:") {
    const body = await readFile(fileURLToPath(u), "utf8");
    return new Response(body, { status: 200, headers: { "content-type": "application/json" } });
  }
  return realFetch(url, init);
};

const SITE = new URL("../docs/", import.meta.url);
const BASE = "http://localhost:8080";
const CALL_BUDGET = 16000;
const UNIS = ["bisha", "cyberjaya", "lakeside", "northbridge"];

/**
 * Builds runtime objects for one generated site.
 */
class SiteHarness {
  /**
   * :param folder: The site folder URL.
   * :param network: The network name.
   */
  constructor(folder, network) {
    this.folder = folder;
    this.networkName = network;
  }

  /**
   * Load the runtime, network, manifest and action registry.
   *
   * :param actionsFile: The actions module to register, relative to the site.
   * :return: This harness.
   */
  async load(actionsFile = "site-actions.js") {
    const rt = name => import(new URL(`runtime/${name}`, this.folder).href);
    this.kernel = await rt("kernel.js");
    this.runner = await rt("runner.js");
    const { ActionRegistry } = await rt("actions.js");
    const { TraceBus } = await rt("trace.js");
    this.config = JSON.parse(await readFile(new URL(`${this.networkName}.network.json`, this.folder), "utf8"));
    this.manifest = JSON.parse(await readFile(new URL("agent-manifest.json", this.folder), "utf8"));
    this.network = new this.kernel.AgentNetwork(this.config, this.networkName);
    this.registry = new ActionRegistry();
    const mod = await import(new URL(actionsFile, this.folder).href);
    await mod.registerActions({ register: this.registry.register.bind(this.registry, { base: BASE, network: this.networkName }) });
    this.TraceBus = TraceBus;
    return this;
  }

  /**
   * Run the front agent on a scripted model.
   *
   * :param steps: The script.
   * :param message: The visitor's message.
   * :return: {result, model}.
   */
  async run(steps, message) {
    const { ScriptedModel } = await import("./scripted_model.mjs");
    const model = new ScriptedModel(steps);
    const ctx = {
      network: this.network, manifest: this.manifest, actions: this.registry, baseOrigin: BASE,
      displayOrigin: new URL(BASE).host, trace: new this.TraceBus(), isTop: true,
      frontMan: this.network.findFrontMan(), history: [], llm: model, confirmWebsiteActions: async () => true,
    };
    const result = await this.runner.runAgent(ctx, ctx.frontMan, message, null, []);
    return { result, model };
  }
}

for (const id of UNIS) {
  test(`${id}: network validates and eligibility runs as a website tool`, async t => {
    const h = await new SiteHarness(new URL(`universities/${id}/`, SITE), "admissions").load();
    assert.deepEqual(h.kernel.validateNetwork(h.network).errors, []);
    const { result, model } = await h.run([
      { tool: "website_check_eligibility", arguments: { applicant: { applicant_type: "international", grades: { high_school: 92, gat: 78, saat: 81 }, language_tests: { IELTS: 6 } } } },
      { text: "Here are your results." },
    ], "High school 92, GAT 78, SAAT 81, IELTS 6. Am I eligible?");
    const names = model.toolNames(0);
    for (const tool of ["website_list_programs", "website_check_eligibility", "website_get_offers", "website_get_deadlines_and_fees"]) assert.ok(names.includes(tool), tool);
    const receipt = model.toolResults(1)[0];
    assert.equal(receipt.status, "succeeded");
    assert.equal(receipt.result.ok, true);
    assert.equal(receipt.result.status, "demo");
    assert.match(result.text, /results/);
    const prompt = model.calls[0].messages[0].content.length;
    const tools = JSON.stringify(model.calls[0].tools).length;
    t.diagnostic(`one call sends ${prompt} chars of prompt and ${tools} of tools`);
    assert.ok(prompt + tools <= CALL_BUDGET, `${prompt + tools} > ${CALL_BUDGET}`);
  });

  test(`${id}: the bridge shares the four reads with every site`, async () => {
    const h = await new SiteHarness(new URL(`universities/${id}/`, SITE), "admissions").load("bridge/bridge-actions.js");
    const entries = [...h.registry.entries.values()];
    assert.deepEqual(entries.map(e => e.name).sort(), ["check_eligibility", "get_deadlines_and_fees", "get_offers", "list_programs"]);
    for (const e of entries) {
      assert.equal(e.effect, "read");
      assert.equal(e.availability, "bridge");
      assert.deepEqual(e.callerOrigins, ["*"]);
    }
  });
}

test("advisor: network validates, offers the four universities and its own tools", async t => {
  const h = await new SiteHarness(new URL("advisor/", SITE), "advisor").load();
  assert.deepEqual(h.kernel.validateNetwork(h.network).errors, []);
  const { model } = await h.run([
    { tool: "website_convert_grade", arguments: { value: 92, from_scale_max: 100, to_scale_max: 4 } },
    { text: "About 3.68 out of 4." },
  ], "Convert 92 out of 100 to a 4-point GPA.");
  const names = model.toolNames(0);
  const { UNIVERSITIES } = await import(new URL("advisor/js/universities.js", SITE).href);
  assert.equal(UNIVERSITIES.length, UNIS.length);
  for (const u of UNIVERSITIES) assert.ok(names.includes(u.tool), u.tool);
  for (const tool of ["website_get_student_profile", "website_save_student_profile", "website_suggest_fields", "website_convert_grade", "website_group_options", "website_create_offer_code", "website_list_offer_codes", "website_list_universities"]) assert.ok(names.includes(tool), tool);
  assert.equal(model.toolResults(1)[0].result.value, 3.68);
  const system = model.calls[0].messages[0].content;
  assert.doesNotMatch(system, /\{\{|TODO/);
  const prompt = system.length;
  const tools = JSON.stringify(model.calls[0].tools).length;
  t.diagnostic(`one call sends ${prompt} chars of prompt and ${tools} of tools`);
  assert.ok(prompt + tools <= CALL_BUDGET, `${prompt + tools} > ${CALL_BUDGET}`);
});

test("advisor: the profile schema refuses a name field", async () => {
  const h = await new SiteHarness(new URL("advisor/", SITE), "advisor").load();
  const { model } = await h.run([
    { tool: "website_save_student_profile", arguments: { name: "Sara", grades: { high_school: 92 } } },
    { text: "I only keep scores." },
  ], "My name is Sara and my high school is 92.");
  const msg = model.calls[1].messages.find(m => m.role === "tool").content;
  assert.match(msg, /Error|refus|additional|not allowed|name/i);
});
