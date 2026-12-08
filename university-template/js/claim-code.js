// Offer claim codes: a pseudonymous code a student's agent makes for one offer at one
// institution, written into the application so the offer can be applied.
//
//   OAAP.<INSTITUTION>.<OFFER>.<XXXX-XXXX>.<C>
//
// XXXX-XXXX comes from HMAC-SHA256(student secret, "institution|offer"), so the same
// student always gets the same code for that offer, two institutions cannot link one
// student's codes, and the student can revoke them all by resetting the secret.
// C is a check character over the whole code, so the institution can tell a mistyped
// or invented code from a real one for its own offer. A code proves nothing about
// grades: the institution still checks official scores when the student applies.

/**
 * Makes, reads and checks offer claim codes.
 */
export class ClaimCode {
  /**
   * Crockford base32 alphabet: no I, L, O or U, so codes survive being typed.
   */
  static ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";

  /**
   * Normalize an institution or offer id for a code.
   *
   * :param id: The id.
   * :return: Upper-case letters, digits and hyphens.
   */
  static part(id) {
    return String(id).toUpperCase().replace(/[^A-Z0-9-]/g, "-");
  }

  /**
   * Check character over the code's body.
   *
   * :param body: "OAAP.INST.OFFER.XXXX-XXXX".
   * :return: One alphabet character.
   */
  static check(body) {
    let sum = 0;
    for (let i = 0; i < body.length; i += 1) sum = (sum * 31 + body.charCodeAt(i)) % 1000003;
    return ClaimCode.ALPHABET[sum % 32];
  }

  /**
   * Make a student's code for one offer.
   *
   * :param secret: The student's secret bytes (Uint8Array, 16 or more).
   * :param institution: The institution id.
   * :param offer: The offer id.
   * :return: A promise of the code.
   */
  static async make(secret, institution, offer) {
    const key = await globalThis.crypto.subtle.importKey("raw", secret, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
    const mac = new Uint8Array(await globalThis.crypto.subtle.sign("HMAC", key, new TextEncoder().encode(`${ClaimCode.part(institution)}|${ClaimCode.part(offer)}`)));
    let chars = "";
    for (let i = 0; i < 8; i += 1) chars += ClaimCode.ALPHABET[mac[i] % 32];
    const body = `OAAP.${ClaimCode.part(institution)}.${ClaimCode.part(offer)}.${chars.slice(0, 4)}-${chars.slice(4)}`;
    return `${body}.${ClaimCode.check(body)}`;
  }

  /**
   * Read and check a code.
   *
   * :param code: The code as typed.
   * :return: {ok, institution, offer} or {ok: false, reason}.
   */
  static parse(code) {
    const text = String(code || "").trim().toUpperCase();
    const m = text.match(/^OAAP\.([A-Z0-9-]+)\.([A-Z0-9-]+)\.([0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4})\.([0-9A-HJKMNP-TV-Z])$/);
    if (!m) return { ok: false, reason: "Not an OAAP offer code. Expected OAAP.INSTITUTION.OFFER.XXXX-XXXX.C" };
    const body = text.slice(0, text.lastIndexOf("."));
    if (ClaimCode.check(body) !== m[4]) return { ok: false, reason: "The check character does not match: the code was mistyped or invented." };
    return { ok: true, institution: m[1], offer: m[2], code: text };
  }
}
