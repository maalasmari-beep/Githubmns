#!/usr/bin/env node
// Builds the OAAP demo network into ./site: one admissions site per profile in
// ./profiles, the student advisor, and a landing page.
//
// Usage:
//   node tools/make_sites.mjs [BASE_URL] [--skill DIR]
//   BASE_URL  where ./site will be served, e.g. http://localhost:8080 (default) or
//             https://<user>.github.io/<repo>
//   --skill   folder of the agentify-website skill (default ../agentic-web/skills/agentify-website)
import { cp, mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const args = process.argv.slice(2);
const skillFlag = args.indexOf("--skill");
const SKILL = path.resolve(skillFlag >= 0 ? args[skillFlag + 1] : path.join(ROOT, "..", "agentic-web", "skills", "agentify-website"));
const BASE = (args.find((a, i) => !a.startsWith("--") && args[i - 1] !== "--skill") || "http://localhost:8080").replace(/\/+$/, "");
const OUT = path.join(ROOT, "docs");
const { parseHocon } = await import(pathToFileURL(path.join(SKILL, "runtime", "hocon.js")).href);

/**
 * Builds every site of the demo network.
 */
class SiteMaker {
  /**
   * The runtime's partner tool name for a network URL (runtime/runner.js safeName).
   *
   * :param url: The network URL.
   * :return: The tool name the model sees.
   */
  static toolName(url) {
    return new URL(url).pathname.replace(/^\//, "").replace(/[^A-Za-z0-9_]/g, "_").replace(/^_+/, "").slice(0, 60);
  }

  /**
   * Replace {{KEY}} markers.
   *
   * :param text: The template text.
   * :param values: Marker values.
   * :return: The filled text.
   */
  static fill(text, values) {
    return text.replace(/\{\{([A-Z_]+)\}\}/g, (m, key) => {
      if (!(key in values)) throw new Error(`No value for ${m}`);
      return values[key];
    });
  }

  /**
   * The page stylesheet: shared base, the skill's assistant styles, the brand color.
   *
   * :param color: The brand color.
   * :return: The CSS text.
   */
  static async styles(color) {
    const base = await readFile(path.join(ROOT, "university-template", "base.css"), "utf8");
    let assistant = await readFile(path.join(SKILL, "templates", "assistant.css"), "utf8");
    assistant = assistant.replace(/--ns-primary: #[0-9a-f]{6};/i, `--ns-primary: ${color};`).replace(/--ns-accent: #[0-9a-f]{6};/i, `--ns-accent: ${color};`);
    return `${base.replace("--brand: #1f4e79;", `--brand: ${color};`)}\n${assistant}`;
  }

  /**
   * site.js from the skill's template, with this site's greeting and no own dialogs:
   * every action here only reads, except the advisor's reversible profile save.
   *
   * :param greeting: The first chat message.
   * :return: The script text.
   */
  static async siteJs(greeting) {
    let text = await readFile(path.join(SKILL, "templates", "site.js"), "utf8");
    text = text.replace(/^import \{ App \} from "\.\/script\.js";\n/m, "");
    text = text.replace(/static GREETING = ".*?";/s, `static GREETING = ${JSON.stringify(greeting)};`);
    text = text.replace(/static DIALOGS = \{[\s\S]*?\n  \};/, "static DIALOGS = {};");
    if (/TODO|<irreversible_action>|App\./.test(text.replace(/\/\/.*$/gm, ""))) {
      throw new Error("site.js template changed: check SiteMaker.siteJs.");
    }
    return text;
  }

  /**
   * The agent manifest for a site.
   *
   * :param o: Options: brand, network, frontMan, description, samples, color, tools, peers, note.
   * :return: The manifest object.
   */
  static manifest(o) {
    return {
      brand: o.brand,
      networks: [{ name: o.network, front_man: o.frontMan, hocon: `./${o.network}.network.json`, description: o.description, tags: ["agentified-website", "oaap", "education"], sample_queries: o.samples }],
      llm_router: { base_url: "https://api.otari.ai/api/v1", mock: false, byok_router: "https://api.otari.ai/api/v1" },
      allowed_peers: o.peers,
      peer_policy: { mode: "closed", deny_origins: [], note: o.note },
      agent_mcp: { protocol: "nsdeploy-agent-mcp/v1", network: o.network, front_man: o.frontMan, available: false, reason: "This is a static bundle; a public MCP facade requires an application host." },
      theme: { primary: o.color },
      linking: { protocol: "nsdeploy-link/v1", exports: [{ network: o.network, front_man: o.frontMan, aliases: [o.network, o.frontMan], url: o.network }], imports: [], link_updates: { mode: "browser-local" } },
      deployment: { mode: "static", self_contained_runtime: true, browser_mock: false, direct_byok: true, direct_mcp_requires_cors: true, public_mcp_facade: false },
      actions: { version: 1, module: "./site-actions.js", bridge: "./bridge/action-bridge.html", agentTools: o.tools },
    };
  }

  /**
   * Copy a template folder and the runtime into a site folder.
   *
   * :param template: The template folder name.
   * :param dest: The site folder.
   */
  static async copyBase(template, dest) {
    await mkdir(dest, { recursive: true });
    await cp(path.join(ROOT, template), dest, { recursive: true });
    await rm(path.join(dest, "base.css"), { force: true });
    await cp(path.join(ROOT, "shared", "claim-code.js"), path.join(dest, "js", "claim-code.js"));
    await cp(path.join(SKILL, "runtime"), path.join(dest, "runtime"), { recursive: true });
  }

  /**
   * Build one university site.
   *
   * :param id: The profile id.
   * :param profile: The OAAP profile.
   * :param color: The brand color.
   * :return: Directory entry for the advisor.
   */
  static async university(id, profile, color) {
    const dest = path.join(OUT, "universities", id);
    await SiteMaker.copyBase("university-template", dest);
    const name = profile.institution.name.en;
    await writeFile(path.join(dest, "admissions-profile.json"), JSON.stringify(profile, null, 2) + "\n");
    for (const file of ["index.html", "admissions.hocon"]) {
      const p = path.join(dest, file);
      await writeFile(p, SiteMaker.fill(await readFile(p, "utf8"), { TITLE: name, SITE_NAME: name }));
    }
    const hocon = parseHocon(await readFile(path.join(dest, "admissions.hocon"), "utf8"));
    await writeFile(path.join(dest, "styles.css"), await SiteMaker.styles(color));
    await writeFile(path.join(dest, "site.js"), await SiteMaker.siteJs(`I can list ${name}'s programs, check your eligibility and offers from your scores with its own rules, and give deadlines and fees. Share only scores, never your name or ID.`));
    await writeFile(path.join(dest, "links.json"), JSON.stringify({ version: 1, networks: { admissions: {} } }, null, 2) + "\n");
    await writeFile(path.join(dest, "agent-manifest.json"), JSON.stringify(SiteMaker.manifest({
      brand: `${name} Admissions Desk`, network: "admissions", frontMan: "admissions_desk",
      description: hocon.metadata.description, samples: hocon.metadata.sample_queries, color: color,
      tools: ["list_programs", "check_eligibility", "get_offers", "get_deadlines_and_fees"], peers: [],
      note: "Local agent and page actions only. Shares its four admissions reads with every site.",
    }), null, 2) + "\n");
    const url = `${BASE}/universities/${id}/admissions`;
    return { id: id, name_en: name, name_ar: profile.institution.name.ar || name, country: profile.institution.country, page_url: `${BASE}/universities/${id}/`, network_url: url, tool: SiteMaker.toolName(url) };
  }

  /**
   * Build the advisor site.
   *
   * :param unis: Directory entries of the universities.
   */
  static async advisor(unis) {
    const dest = path.join(OUT, "advisor");
    await SiteMaker.copyBase("advisor-template", dest);
    await writeFile(path.join(dest, "js", "universities.js"), `// Generated by tools/make_sites.mjs for ${BASE}.\nexport const UNIVERSITIES = ${JSON.stringify(unis, null, 2)};\n`);
    const labels = Object.fromEntries(unis.map(u => [u.network_url, u.name_en]));
    const how = unis.map(u => `${u.tool} (${u.name_en}, ${u.country})`).join("; ");
    const p = path.join(dest, "advisor.hocon");
    await writeFile(p, SiteMaker.fill(await readFile(p, "utf8"), {
      LINK_LABELS: JSON.stringify(labels, null, 8).replace(/\n}/, "\n    }"),
      HOW_TO_UNIS: how,
      PARTNER_TOOLS: JSON.stringify(unis.map(u => u.network_url), null, 16).replace(/\n]/, "\n            ]"),
    }));
    const hocon = parseHocon(await readFile(p, "utf8"));
    const color = "#0f5f7a";
    await writeFile(path.join(dest, "styles.css"), await SiteMaker.styles(color) + "\n" + await readFile(path.join(ROOT, "advisor-template", "advisor.css"), "utf8"));
    await writeFile(path.join(dest, "site.js"), await SiteMaker.siteJs("مرحباً! اكتب درجاتك واهتماماتك وسأسأل الجامعات وأرتب لك الخيارات. Hi! Tell me your scores and interests, and I will ask the universities and rank your options."));
    await writeFile(path.join(dest, "links.json"), JSON.stringify({ version: 1, networks: { advisor: {} } }, null, 2) + "\n");
    await writeFile(path.join(dest, "agent-manifest.json"), JSON.stringify(SiteMaker.manifest({
      brand: "OAAP Admissions Advisor", network: "advisor", frontMan: "advisor",
      description: hocon.metadata.description, samples: hocon.metadata.sample_queries, color: color,
      tools: ["get_student_profile", "save_student_profile", "suggest_fields", "convert_grade", "group_options", "create_offer_code", "list_offer_codes", "list_universities"],
      peers: [...new Set(unis.map(u => new URL(u.network_url).origin))],
      note: "Calls the university admissions networks in allowed_peers after the visitor agrees, with only an anonymous academic profile.",
    }), null, 2) + "\n");
  }

  /**
   * Build the network file and discovery files for a site with the skill's builder.
   *
   * :param dest: The site folder.
   * :param network: The network name.
   */
  static build(dest, network) {
    const out = execFileSync("node", [path.join(SKILL, "scripts", "build_network.mjs"), path.join(dest, `${network}.hocon`), "--manifest", path.join(dest, "agent-manifest.json")], { encoding: "utf8" });
    return out;
  }

  /**
   * Build everything.
   */
  static async main() {
    await rm(OUT, { recursive: true, force: true });
    await mkdir(OUT, { recursive: true });
    const colors = JSON.parse(await readFile(path.join(ROOT, "profiles", "_colors.json"), "utf8"));
    const ids = (await readdir(path.join(ROOT, "profiles"))).filter(f => f.endsWith(".json") && !f.startsWith("_")).map(f => f.slice(0, -5)).sort();
    const unis = [];
    for (const id of ids) {
      const profile = JSON.parse(await readFile(path.join(ROOT, "profiles", `${id}.json`), "utf8"));
      unis.push(await SiteMaker.university(id, profile, colors[id] || "#1f4e79"));
    }
    await SiteMaker.advisor(unis);
    await cp(path.join(ROOT, "landing", "index.html"), path.join(OUT, "index.html"));
    await cp(path.join(ROOT, "admissions-profile.schema.json"), path.join(OUT, "admissions-profile.schema.json"));
    await writeFile(path.join(OUT, ".nojekyll"), "");
    const logs = [];
    for (const id of ids) logs.push(`== ${id}\n` + SiteMaker.build(path.join(OUT, "universities", id), "admissions"));
    logs.push("== advisor\n" + SiteMaker.build(path.join(OUT, "advisor"), "advisor"));
    console.log(logs.join("\n"));
    console.log(`Built ${ids.length} universities and the advisor for ${BASE} into ${OUT}`);
  }
}

await SiteMaker.main();
