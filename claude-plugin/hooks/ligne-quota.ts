// La ligne du quota dans Claude Code (18/10/2026) : la lecture que le mod vient de faire, dite là où l'on écrit à
// Claude — « Claude · Session 42 % · Semaine 18 % » (« 5 h » et « semaine » jusqu'au 21/10/2026) —, avec les MÊMES règles et les MÊMES mots que le pied du panneau
// de l'extension (`shared/core/quota-claude.js`, `sidepanel/render/pied-quota.js`, `shared/i18n/misc.js`) :
//  · seules les fenêtres qu'on sait nommer, dans l'ordre du pied (semaine, dépenses d'une passerelle) — la session de cinq
//    heures n'est plus DESSINÉE (B78, 22/11/2026 : sur Claude il ne reste que la semaine) ; sa donnée reste lue (`FENETRES`) ;
//  · le pourcentage AFFICHÉ est arrondi par défaut : 99,6 % se lit « 99 % », jamais « plein » avant de l'être ;
//  · le seuil se dit en MOTS : « presque plein » dès 80 %, « plein » à 100 % ;
//  · dans la langue de la conversation (`language` des réglages de Claude Code), l'anglais sinon — comme la vue des
//    agents (`agents.ts`, `langueDe`).
// Le mod ne voit pas le bundle de l'extension : ce module n'importe rien, et `tests/claude-plugin-ligne-quota.test.js`
// (racine) le confronte à l'original, cas par cas et mot par mot — deux copies d'une règle divergeraient en silence.

export const FENETRES = ['five_hour', 'seven_day', 'spend_limit'] as const;
/** Ce que la ligne MONTRE : `FENETRES` sans la session de cinq heures. */
export const AFFICHEES = FENETRES.filter((k) => k !== 'five_hour');
export const PRESQUE = 80;
export const PLEIN = 100;

type Fenetre = (typeof FENETRES)[number];
export type MotsQuota = Record<Fenetre, string> & { presque: string; plein: string; pct: string };

/** Les mots du pied (`quota.fenetre.*`, `quota.presque`, `quota.plein`, `quota.pct` de `shared/i18n/misc.js`). */
export const MOTS: Readonly<Record<string, MotsQuota>> = {
  fr: {
    five_hour: 'Session',
    seven_day: 'Semaine',
    spend_limit: 'dépenses',
    presque: 'presque plein',
    plein: 'plein',
    pct: '{n} %',
  },
  en: {
    five_hour: 'Session',
    seven_day: 'Week',
    spend_limit: 'spend',
    presque: 'almost full',
    plein: 'full',
    pct: '{n}%',
  },
  es: {
    five_hour: 'Sesión',
    seven_day: 'Semana',
    spend_limit: 'gasto',
    presque: 'casi lleno',
    plein: 'lleno',
    pct: '{n} %',
  },
  de: {
    five_hour: 'Sitzung',
    seven_day: 'Woche',
    spend_limit: 'Ausgaben',
    presque: 'fast voll',
    plein: 'voll',
    pct: '{n} %',
  },
  it: {
    five_hour: 'Sessione',
    seven_day: 'Settimana',
    spend_limit: 'spesa',
    presque: 'quasi pieno',
    plein: 'pieno',
    pct: '{n}%',
  },
  pt: {
    five_hour: 'Sessão',
    seven_day: 'Semana',
    spend_limit: 'gastos',
    presque: 'quase cheio',
    plein: 'cheio',
    pct: '{n}%',
  },
  nl: {
    five_hour: 'Sessie',
    seven_day: 'Week',
    spend_limit: 'uitgaven',
    presque: 'bijna vol',
    plein: 'vol',
    pct: '{n}%',
  },
};

/** Le pourcentage affiché : borné à 0-100, arrondi par défaut ; un nombre qui n'en est pas un vaut 0. */
export function pourcent(p: number): number {
  const v = typeof p === 'number' && Number.isFinite(p) ? p : 0;
  return Math.floor(Math.min(100, Math.max(0, v)));
}

export function niveau(p: number): 'ok' | 'presque' | 'plein' {
  const n = pourcent(p);
  return n >= PLEIN ? 'plein' : n >= PRESQUE ? 'presque' : 'ok';
}

/** La ligne, ou '' quand aucune fenêtre n'est nommable (rien à dire : on ne dit rien). */
export function ligneQuota(
  fenetres: readonly { kind: string; percentUsed: number }[],
  langue = 'en',
): string {
  const m = MOTS[langue] ?? MOTS.en!;
  const morceaux: string[] = [];
  for (const k of AFFICHEES) {
    const f = fenetres.find((x) => x.kind === k);
    if (!f) continue;
    const n = niveau(f.percentUsed);
    morceaux.push(
      `${m[k]} ${m.pct.replace('{n}', String(pourcent(f.percentUsed)))}${n === 'ok' ? '' : ', ' + m[n]}`,
    );
  }
  return morceaux.length ? ['Claude', ...morceaux].join(' · ') : '';
}
