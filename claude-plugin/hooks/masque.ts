// LE MASQUE DU FIL DES CONVERSATIONS (E3, 20/10/2026) — une COPIE de `shared/scrub.js` (`scrubText`) de l'extension.
//
// Le mod tourne dans le moteur de Claude Code et ne voit pas le bundle de l'extension : les motifs y sont RECOPIÉS, dans
// le même ordre, avec les mêmes étiquettes, et leurs fonctions d'appoint (la clé d'un IBAN, la longueur d'une valeur
// d'URL, la data URL laissée telle quelle) avec eux. `tests/claude-plugin-masque.test.js` (vitest, côté extension)
// confronte la copie à l'original, motif par motif et cas par cas : un jeton que l'extension masque et que le mod
// laisserait passer dans `~/.feedzy/echanges/` serait une fuite que rien ne dirait. Les raisons de chaque motif sont
// écrites UNE fois, dans `shared/scrub.js`.
//
// Ta décision du 19/10 (lot l-ecosysteme ④) : le fil est « masqué (aucune clé, aucun secret) ». Le masque est posé ICI,
// à l'écriture — le fichier local ne porte jamais le secret — et l'extension repasse le sien (`scrubEgress`) avant que
// rien ne sorte vers un artifact.

const EMAIL_RE =
  /(?<=^|[^A-Z0-9._%+\\-]|%(?!(?:25)?(?:2B|2E|2D|5F))[0-9A-F]{2})(?:\\?[A-Z0-9._+-]|%(?:25)?(?:2B|2E|2D|5F)|%(?![0-9A-F]{2}))+(?:@|%40|%2540|&#0*64;|&#x0*40;|\\@)(?:\\?[A-Z0-9.-])+\\?\.[A-Z]{2,}\b/gi;
const IBAN_RE = /\b[A-Z]{2}\d{2}(?: ?[A-Z0-9]{4}){2,7}(?: ?[A-Z0-9]{1,4})?\b/g;
const TOKEN_RE =
  /\b(?:sk-|pk-|sk_live_|sk_test_|rk_live_|rk_test_|pk_live_|pk_test_|whsec_|xox[abprs]-|ghp_|gho_|ghs_|ghu_|ghr_|github_pat_|glpat-|gldt-|hf_|nvapi-|xai-|gsk_)[A-Za-z0-9_\-.]{16,}\b/g;
const CLOUD_KEY_RE =
  /\b(?:AIza[0-9A-Za-z_-]{35}|(?:AKIA|ASIA)[0-9A-Z]{16}|npm_[A-Za-z0-9]{36}|SG\.[A-Za-z0-9_-]{16,}\.[A-Za-z0-9_-]{16,})\b/g;
const BEARER_RE = /\b[Bb]earer\s+(?:(?=[\w.~+/-]*\d)[\w.~+/-]{8,}|[\w.~+/-]{16,})=*/g;
const JWT_RE =
  /(?<![A-Za-z0-9_-])eyJ[A-Za-z0-9_-]{8,}\.(?:eyJ[A-Za-z0-9_-]*|[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,})(?:\.[A-Za-z0-9_-]+)?/g;
const PEM_RE =
  /-----BEGIN [A-Z0-9 ]*PRIVATE KEY(?: BLOCK)?-----[\s\S]*?(?:-----END [A-Z0-9 ]*PRIVATE KEY(?: BLOCK)?-----|$)/g;
const SLACK_HOOK_RE = /(hooks\.slack\.com\/(?:services|workflows|triggers)\/)[A-Za-z0-9_/-]+/gi;
const URL_SECRET_RE =
  /((?:[?&#;]|%3F|%26|%23))([\w.-]*(?:token|secret|password|passwd|signature)|pwd|sig|sid|\w*sess(?:ion)?(?:_?id)?|api[_-]?key|access[_-]?key|key|code|auth)(=|%3D)((?:(?!%26|%23)[^\s&#;?"'<>()[\]{}\\`])+)/gi;
const URL_COURT_RE = /^(?:key|code|auth)$/i;
const URL_COURT_MIN = 16;
const DATA_URL_RE = /^data:[\w.+/-]+(?:;[\w.+=-]+)*;base64,[A-Za-z0-9+/]*={0,2}$/;
const CC_RE = /\b[2-6](?:[ -]?\d){12,18}\b/g;
const PHONE_RE =
  /(?<![\w+/-]|\d[ .-]?)(?:\+[1-9]\d{0,2}(?:[ .-]?\(\d{1,4}\)[ .-]?\d{1,6}(?:[ .-]\d{1,6}){1,5}|(?:[ .-]\d{1,6}){2,6})|\+[1-9]\d{7,14}|(?:1[ .-])?\(\d{3}\)[ .-]?\d{3}[ .-]\d{4}|(?:1[ .-])?\d{3}([.-])\d{3}\1\d{4}|0[1-9]([ .-])\d{2}(?:\2\d{2}){3}|0[67]\d{8})(?![\w/]|[ .,:-]?\d|\s?[€$£%])/g;
// LES NUMÉROS COLLÉS SANS INDICATIF (FZ-342, suite de FZ-340) : un fixe français collé (`0145678912`) et un numéro nord-américain
// collé sans `+` (`5551234567`) ne sont masqués QUE derrière un mot d'appel (tél, tel:, phone, mobile, fixe, appelle, call,
// teléfono, Handy, chiama…) : seuls, ils ont la forme de `"0123456789"` ou d'un numéro de commande. Le mot reste, le numéro
// devient `[phone]`. Appliqué après `PHONE_RE`.
const PHONE_COLLE_RE =
  /(?<![\p{L}\d_])((?:t[eé]l[eé]?(?:phone|fono|efone|efon|efono)?|phone|mobile|m[oó]vil|portable|fixe|handy|cell(?:ulare|ular)?|celular|appell?e[rz]?|call(?:\s+me)?|llama(?:me)?|ruf(?:\s+mich)?\s+an|chiama(?:mi)?|ligue|rappelle|contact)(?:\s+\p{L}{1,9}){0,2}[.:=\s"']{0,4})(0[1-9]\d{8}|[2-9]\d{9})(?![\p{L}\d_/]|[ .,:-]?\d|\s?[€$£%])/giu;

/** Le contrôle de Luhn d'un numéro de carte candidat (chiffres, espaces ou tirets permis). */
export function luhnOk(num: string): boolean {
  const digits = String(num).replace(/[^\d]/g, '');
  if (digits.length < 13 || digits.length > 19) return false;
  let sum = 0;
  let alt = false;
  for (let i = digits.length - 1; i >= 0; i--) {
    let n = Number(digits[i]);
    if (alt) {
      n *= 2;
      if (n > 9) n -= 9;
    }
    sum += n;
    alt = !alt;
  }
  return sum % 10 === 0;
}

/** La clé d'un IBAN (ISO 13616, mod 97 = 1) — `_ibanOk` de `shared/scrub.js`. */
function ibanOk(s: string): boolean {
  const t = String(s).replace(/[ -]/g, '');
  if (t.length < 15 || t.length > 34) return false;
  const r = t.slice(4) + t.slice(0, 4);
  let m = 0;
  for (let i = 0; i < r.length; i++) {
    const c = r.charCodeAt(i);
    const v = c >= 65 && c <= 90 ? String(c - 55) : (r[i] ?? '');
    for (let j = 0; j < v.length; j++) m = (m * 10 + (v.charCodeAt(j) - 48)) % 97;
  }
  return m === 1;
}

/** Combien de caractères d'une prise d'`IBAN_RE` forment un IBAN valide (0 : aucun) — `_ibanLongueur`. */
function ibanLongueur(m: string): number {
  let t = m;
  for (;;) {
    if (ibanOk(t)) return t.length;
    const i = t.lastIndexOf(' ');
    if (i < 0) return 0;
    t = t.slice(0, i);
  }
}

/** Une prise de `PHONE_RE` est-elle un numéro ? 8 à 15 chiffres pour la forme internationale — `_telOk`. */
function telOk(m: string): boolean {
  if (m[0] !== '+') return true;
  const n = m.replace(/\D/g, '').length;
  return n >= 8 && n <= 15;
}

/** La valeur d'un paramètre d'URL au nom secret est-elle à masquer ? — `_valeurSecrete`. */
function valeurSecrete(nom: string, valeur: string): boolean {
  return !URL_COURT_RE.test(nom) || valeur.length >= URL_COURT_MIN;
}

/** Le texte, ses adresses, jetons, clés, IBAN, cartes et téléphones remplacés par leur étiquette — l'ordre de `scrubText`. */
export function masquer(s: string): string {
  if (typeof s !== 'string' || !s) return s;
  if (s.startsWith('data:') && DATA_URL_RE.test(s)) return s;
  // Le texte ENTIER, d'un seul passage par motif — pas de tranches (cf. `scrubText`).
  return s
    .replace(PEM_RE, '[token]')
    .replace(SLACK_HOOK_RE, '$1[token]')
    .replace(URL_SECRET_RE, (m: string, avant: string, nom: string, egal: string, valeur: string) =>
      valeurSecrete(nom, valeur) ? avant + nom + egal + '[token]' : m,
    )
    .replace(EMAIL_RE, '[email]')
    .replace(JWT_RE, '[jwt]')
    .replace(BEARER_RE, '[token]')
    .replace(TOKEN_RE, '[token]')
    .replace(CLOUD_KEY_RE, '[token]')
    .replace(IBAN_RE, (m: string) => {
      const n = ibanLongueur(m);
      return n ? '[iban]' + m.slice(n) : m;
    })
    .replace(CC_RE, (m: string) => (luhnOk(m) ? '[card]' : m))
    .replace(PHONE_RE, (m: string) => (telOk(m) ? '[phone]' : m))
    .replace(PHONE_COLLE_RE, '$1[phone]');
}
