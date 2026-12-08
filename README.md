# OAAP Open Admissions Demo Network

An entry for the [Open Agentic Web Challenge](https://cognizant-agenticweb.devpost.com/): universities publish their admissions data as an **Open Admissions Agent Profile (OAAP)** next to a browser-run admissions agent, and a student's own advisor agent asks them, sending only the student's scores.

- **Live demo:** https://maalasmari-beep.github.io/Githubmns/
- **Student advisor:** https://maalasmari-beep.github.io/Githubmns/advisor/
- **Concept preprint:** Alasmari, M. A. M. (2026). *OAAP: An Open Admissions Agent Profile for Interoperable, Privacy-Preserving University Admissions on the Open Agentic Web.* Zenodo. https://doi.org/10.5281/zenodo.24955732

> **Demo data.** The University of Bisha profile is a demo profile with placeholder values. The other three universities are fictional. None of the requirements, dates or fees are real admission rules.

## How it works

| Part | What it is |
| --- | --- |
| `docs/universities/<id>/` | An admissions site per university: a page rendered from `admissions-profile.json`, an eligibility form, and the `admissions` agent network with four reads (`list_programs`, `check_eligibility`, `get_offers`, `get_deadlines_and_fees`) shared with every site through its bridge. |
| `docs/advisor/` | The student's advisor: an Arabic–English page that keeps an anonymous profile in the browser, converts grades, and calls each university's network by URL after the student agrees. |
| `admissions-profile.schema.json` | The OAAP 0.1 JSON Schema. |

Eligibility and weighted scores are computed by each university's own code from its published rules (`university-template/js/admissions.js`), never by the language model. The advisor groups the answers into safe, match and reach with deterministic code (`advisor-template/js/advisor.js`).

**Offers and claim codes.** Universities publish offers (scholarships, early admission, honours programmes) with deterministic conditions; the student's agent pulls the ones they qualify for. For an offer the student wants, the advisor makes a private claim code, `OAAP.<INSTITUTION>.<OFFER>.<XXXX-XXXX>.<C>`, from an HMAC of a secret kept in the browser (`shared/claim-code.js`): the same for that student and offer, different for every other institution, revocable by resetting the secret, and checkable by the institution on its page. A code proves nothing about grades; official scores are checked at application.

Built on the [Worldwide Agentic Web MVP specification](https://github.com/cognizant-ai-labs/agentic-web/blob/main/docs/worldwide_agentic_web_mvp_spec.md) and the browser runtime from its `agentify-website` skill (copied unchanged into each site's `runtime/`).

## Try it

1. Open the advisor link above.
2. In **⚙ AI model settings**, connect a provider (Otari or OpenRouter) or paste your own API key. Use a key with a low spending limit. Keys stay in your browser.
3. Ask, for example: *"My high school is 92%, GAT 78, SAAT 81 and IELTS 6. I like computing. Where can I apply?"*
4. Allow each university on its consent card. Only your scores are sent.

## Rebuild

Requires Node.js 22 and a clone of [cognizant-ai-labs/agentic-web](https://github.com/cognizant-ai-labs/agentic-web) next to this repository.

```shell
node tools/make_sites.mjs https://maalasmari-beep.github.io/Githubmns --skill ../agentic-web/skills/agentify-website
node --test "tests/*.test.mjs"
```

To add a university, put its OAAP profile in `profiles/<id>.json`, add a colour in `profiles/_colors.json`, and rebuild. To serve locally, build with `http://localhost:8080` and run `node ../agentic-web/skills/agentify-website/scripts/serve_site.mjs docs --port 8080`.

## Hosting notes

GitHub Pages serves `docs/` from the `main` branch and sends `Access-Control-Allow-Origin: *` on every file, so other agent sites can read the public agent files. GitHub Pages cannot set custom headers, so `runtime/sandbox-worker.js` is served without the stricter Content-Security-Policy the runtime recommends.

## License

Apache License 2.0. Copyright 2026 Manswr Ali Mohammed Alasmari, University of Bisha. The `runtime/` folders are © Cognizant AI Labs under the Apache License 2.0 (see `runtime/LICENSE.txt`).
