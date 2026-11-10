// LA LIGNE DU MOD SOUS TA SAISIE — une seule par plugin (`$.ui.status`), deux voix : le quota (`register.ts`, 18/10/2026) et
// ce qui t'attend dans ton espace (`bandeau.ts`, E4, 20/10/2026) — « Claude · Session 42 % · Semaine 18 % · 3 à toi ».
// Chacune pose sa part ; la ligne se recompose. Rien à dire (aucune des deux) : la ligne n'est jamais posée vide, et elle
// s'efface seulement si elle avait été posée.

let quota: string | null = null;
let aToi: string | null = null;
let posee = false;

function poser($: { ui: { status: (text: string | undefined) => void } }): void {
  const ligne = [quota, aToi].filter((x): x is string => !!x).join(' · ');
  if (ligne) {
    $.ui.status(ligne);
    posee = true;
  } else if (posee) {
    $.ui.status(undefined);
    posee = false;
  }
}

/** La lecture du quota, dite (`ligneQuota`), ou null. */
export function poserQuota(
  $: { ui: { status: (text: string | undefined) => void } },
  texte: string | null,
): void {
  quota = texte || null;
  poser($);
}

/** Ce qui t'attend (« 3 à toi »), ou null. Rien ne se repose si rien n'a changé. */
export function poserAToi(
  $: { ui: { status: (text: string | undefined) => void } },
  texte: string | null,
): void {
  if ((texte || null) === aToi) return;
  aToi = texte || null;
  poser($);
}
