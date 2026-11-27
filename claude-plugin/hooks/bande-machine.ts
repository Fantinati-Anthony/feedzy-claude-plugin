// LE BLOC « MACHINE » DE LA BANDE (lot « La bande de Claude Code », É4, 23/11/2026) — processeur, mémoire, carte graphique,
// mémoire vidéo, CI locale. Le mod n'a ni `os` ni processus : il LIT `~/.feedzy/charge.json` (`FEEDZY_CHARGE_FILE` le
// remplace), que le serveur MCP écrit toutes les 15 s depuis la mesure qu'il fait déjà pour le panneau
// (`mcp/src/charge-fichier.js`, la carte graphique par `mcp/src/gpu.js`, la CI par l'état de `scripts/ci-local.mjs`) :
//
//   { v: 1, at, cpu?, ram?, gpu?, vram?, vramGo?, vramTotalGo?, gpuNom?, ci?: { etat, fait?, total?, at }, plafonds?: { cpu, ram } }
//
// Les règles :
//  · un champ absent ou illisible n'a PAS de ligne — jamais « 0 », jamais « ? » ;
//  · l'état : contre TES plafonds (`plafonds`, le réglage « Ta machine » du panneau) — rouge au-delà, ambre dans les 10
//    points en dessous, vert sinon ; sans plafond, les seuils de la bande (ok < 70, ambre 70-89, rouge ≥ 90) ; la CI : en
//    cours = bleu, rouge = rouge, verte = vert ;
//  · un fichier de plus de 2 min : les infos restent, GRISÉES (atténuées, état neutre — jamais rouges : on ne sait plus) ;
//    plus de 10 min, absent ou illisible : aucune ligne, le bloc disparaît ;
//  · sept langues, aucun mot en dur hors de `MOTS_MACHINE`.
import type { Etat, Info } from './bande';
import { SEUIL_ATT, SEUIL_ROUGE } from './bande';
import { MOTS as MOTS_QUOTA, pourcent } from './ligne-quota';

/** Au-delà, les infos se grisent (la fraîcheur du panneau, `shared/core/charge-machine.js` `FRAICHEUR_MS`). */
export const GRISE_MS = 2 * 60_000;
/** Au-delà, plus aucune ligne. */
export const OUBLIE_MS = 10 * 60_000;
/** Sous le plafond, l'ambre commence à ce nombre de points. */
export const APPROCHE = 10;
/** Une CI rouge reste rouge pendant ça, puis neutre avec son âge ; plus de 12 h : plus de ligne (comme `CI_FINIE_MS` du serveur). */
export const CI_ROUGE_MS = 3600_000;
export const CI_OUBLIEE_MS = 12 * 3600_000;

export type Charge = {
  at: number;
  cpu?: number;
  ram?: number;
  gpu?: number;
  vram?: number;
  vramGo?: number;
  vramTotalGo?: number;
  ci?: { etat: 'cours' | 'ok' | 'rouge'; fait?: number; total?: number; at?: number };
  plafonds?: { cpu: number; ram: number };
};

type MotsMachine = {
  cpu: string;
  ram: string;
  gpu: string;
  vram: string;
  ci: string;
  ciCours: string;
  ciOk: string;
  ciRouge: string;
  /** « il y a {n} h » : l'âge d'une CI finie, en heures pleines. */
  ilYA: string;
  go: string;
  virgule: string;
};

/** Les mots du bloc, sept langues (l'anglais pour une langue inconnue). */
export const MOTS_MACHINE: Readonly<Record<string, MotsMachine>> = {
  fr: {
    cpu: 'processeur',
    ram: 'mémoire',
    gpu: 'carte graphique',
    vram: 'mémoire vidéo',
    ci: 'CI',
    ciCours: 'en cours',
    ciOk: 'verte',
    ciRouge: 'rouge',
    ilYA: 'il y a {n} h',
    go: 'Go',
    virgule: ',',
  },
  en: {
    cpu: 'processor',
    ram: 'memory',
    gpu: 'graphics',
    vram: 'video memory',
    ci: 'CI',
    ciCours: 'running',
    ciOk: 'passed',
    ciRouge: 'failed',
    ilYA: '{n} h ago',
    go: 'GB',
    virgule: '.',
  },
  es: {
    cpu: 'procesador',
    ram: 'memoria',
    gpu: 'gráfica',
    vram: 'memoria de vídeo',
    ci: 'CI',
    ciCours: 'en curso',
    ciOk: 'superada',
    ciRouge: 'fallida',
    ilYA: 'hace {n} h',
    go: 'GB',
    virgule: ',',
  },
  de: {
    cpu: 'Prozessor',
    ram: 'Arbeitsspeicher',
    gpu: 'Grafik',
    vram: 'Grafikspeicher',
    ci: 'CI',
    ciCours: 'läuft',
    ciOk: 'grün',
    ciRouge: 'rot',
    ilYA: 'vor {n} Std.',
    go: 'GB',
    virgule: ',',
  },
  it: {
    cpu: 'processore',
    ram: 'memoria',
    gpu: 'grafica',
    vram: 'memoria video',
    ci: 'CI',
    ciCours: 'in corso',
    ciOk: 'superata',
    ciRouge: 'fallita',
    ilYA: '{n} h fa',
    go: 'GB',
    virgule: ',',
  },
  pt: {
    cpu: 'processador',
    ram: 'memória',
    gpu: 'gráfica',
    vram: 'memória de vídeo',
    ci: 'CI',
    ciCours: 'em curso',
    ciOk: 'aprovada',
    ciRouge: 'falhada',
    ilYA: 'há {n} h',
    go: 'GB',
    virgule: ',',
  },
  nl: {
    cpu: 'processor',
    ram: 'geheugen',
    gpu: 'grafisch',
    vram: 'videogeheugen',
    ci: 'CI',
    ciCours: 'bezig',
    ciOk: 'geslaagd',
    ciRouge: 'mislukt',
    ilYA: '{n} u geleden',
    go: 'GB',
    virgule: ',',
  },
};
const motsDe = (langue: string): MotsMachine => MOTS_MACHINE[langue] ?? MOTS_MACHINE.en!;

const pctOk = (v: unknown): number | null =>
  typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 100 ? v : null;
const goOk = (v: unknown): number | null =>
  typeof v === 'number' && Number.isFinite(v) && v >= 0 && v < 1e5 ? v : null;
const entierOk = (v: unknown): number | null =>
  typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.floor(v) : null;

/**
 * Le fichier, lu avec indulgence : `undefined` s'il est à moitié écrit (la lecture d'avant reste), `null` s'il est absent
 * ou d'une autre forme ; sinon la charge, chaque champ illisible jeté.
 */
export function analyserCharge(brut: string): Charge | null | undefined {
  if (!brut) return null;
  let j: unknown;
  try {
    j = JSON.parse(brut);
  } catch {
    return undefined;
  }
  if (!j || typeof j !== 'object' || (j as { v?: unknown }).v !== 1) return null;
  const r = j as Record<string, unknown>;
  if (typeof r.at !== 'number' || !Number.isFinite(r.at)) return null;
  const c: Charge = { at: r.at };
  for (const k of ['cpu', 'ram', 'gpu', 'vram'] as const) {
    const v = pctOk(r[k]);
    if (v !== null) c[k] = v;
  }
  for (const k of ['vramGo', 'vramTotalGo'] as const) {
    const v = goOk(r[k]);
    if (v !== null) c[k] = v;
  }
  const ci = r.ci as Record<string, unknown> | undefined;
  if (ci && typeof ci === 'object' && (ci.etat === 'cours' || ci.etat === 'ok' || ci.etat === 'rouge')) {
    const fait = entierOk(ci.fait);
    const total = entierOk(ci.total);
    const at = typeof ci.at === 'number' && Number.isFinite(ci.at) && ci.at > 0 ? ci.at : null;
    c.ci = {
      etat: ci.etat,
      ...(fait !== null && total ? { fait: Math.min(fait, total), total } : {}),
      ...(at !== null ? { at } : {}),
    };
  }
  const p = r.plafonds as Record<string, unknown> | undefined;
  if (p && typeof p === 'object') {
    const cpu = pctOk(p.cpu);
    const ram = pctOk(p.ram);
    if (cpu !== null && ram !== null && cpu >= 10 && ram >= 10) c.plafonds = { cpu, ram };
  }
  return c;
}

/** L'état d'un pourcentage : contre ton plafond s'il existe, sinon les seuils de la bande. */
export function etatContre(p: number, plafond?: number): Etat {
  const n = pourcent(p);
  if (typeof plafond === 'number') return n > plafond ? 'rouge' : n >= plafond - APPROCHE ? 'att' : 'ok';
  return n >= SEUIL_ROUGE ? 'rouge' : n >= SEUIL_ATT ? 'att' : 'ok';
}

const pct = (n: number, langue: string): string =>
  (MOTS_QUOTA[langue] ?? MOTS_QUOTA.en!).pct.replace('{n}', String(n));
/** « 4,3 » : une décimale, le séparateur de la langue ; « 16 » quand elle est nulle. */
const go = (n: number, m: MotsMachine): string => {
  const x = Math.round(n * 10) / 10;
  return (Number.isInteger(x) ? String(x) : x.toFixed(1)).replace('.', m.virgule);
};

/**
 * LES INFOS DU BLOC, dans l'ordre (processeur, mémoire, carte graphique, mémoire vidéo, CI) ; [] quand le fichier est
 * absent, illisible ou plus vieux que 10 min. Entre 2 et 10 min : les mêmes, grisées.
 */
export function infosMachine(
  c: Charge | null | undefined,
  maintenant: number | undefined,
  langue: string,
): Info[] {
  if (!c || typeof maintenant !== 'number') return [];
  const age = maintenant - c.at;
  // Une date dans l'avenir (plus d'une minute) : une horloge qui ment, on ne dit rien.
  if (age > OUBLIE_MS || age < -60_000) return [];
  const grise = age > GRISE_MS;
  const m = motsDe(langue);
  const out: Info[] = [];
  const pousser = (i: Omit<Info, 'etat'> & { etat: Etat }): void => {
    out.push(grise ? { ...i, etat: 'neutre', estompe: true } : i);
  };
  const lim = c.plafonds;
  if (typeof c.cpu === 'number')
    pousser({
      id: 'cpu',
      picto: 'cpu',
      valeur: pct(pourcent(c.cpu), langue),
      mot: m.cpu,
      etat: etatContre(c.cpu, lim?.cpu),
      pct: pourcent(c.cpu),
    });
  if (typeof c.ram === 'number')
    pousser({
      id: 'ram',
      picto: 'ram',
      valeur: pct(pourcent(c.ram), langue),
      mot: m.ram,
      etat: etatContre(c.ram, lim?.ram),
      pct: pourcent(c.ram),
    });
  if (typeof c.gpu === 'number')
    pousser({
      id: 'gpu',
      picto: 'gpu',
      valeur: pct(pourcent(c.gpu), langue),
      mot: m.gpu,
      etat: etatContre(c.gpu),
      pct: pourcent(c.gpu),
    });
  // La mémoire vidéo : « 4,3 / 15,9 Go » avec un total sûr, « 6,2 Go » sans total, sinon le % seul (rocm-smi).
  const vPct = typeof c.vram === 'number' ? c.vram : null;
  // Une mémoire dédiée à 0 Go n'est pas une mesure (une carte intégrée) : pas de ligne, jamais « 0 Go ».
  const vGo = typeof c.vramGo === 'number' && c.vramGo > 0 ? c.vramGo : null;
  if (vGo !== null || vPct !== null) {
    const valeur =
      vGo !== null
        ? typeof c.vramTotalGo === 'number' && c.vramTotalGo > 0
          ? go(vGo, m) + ' / ' + go(c.vramTotalGo, m) + ' ' + m.go
          : go(vGo, m) + ' ' + m.go
        : pct(pourcent(vPct!), langue);
    pousser({
      id: 'vram',
      picto: 'vram',
      valeur,
      mot: m.vram,
      etat: vPct !== null ? etatContre(vPct) : 'neutre',
      ...(vPct !== null ? { pct: pourcent(vPct) } : {}),
    });
  }
  // Une CI FINIE a un âge (`ci.at` : sa fin) : rouge pendant 1 h, puis neutre avec son âge (« rouge il y a 3 h » — elle ne tient plus
  // le bloc en rouge, ni en tête, toute la nuit) ; au-delà de 12 h, plus de ligne (le serveur, lui, ne l'écrit déjà plus).
  const ci = c.ci;
  const ciAge = ci && ci.etat !== 'cours' && typeof ci.at === 'number' ? maintenant - ci.at : 0;
  if (ci && ciAge <= CI_OUBLIEE_MS) {
    const enCours = ci.etat === 'cours';
    const vieille = ci.etat === 'rouge' && ciAge > CI_ROUGE_MS;
    pousser({
      id: 'ci',
      picto: 'ci',
      valeur:
        enCours && ci.total
          ? ci.fait + '/' + ci.total
          : enCours
            ? m.ciCours
            : ci.etat === 'ok'
              ? m.ciOk
              : vieille
                ? m.ciRouge + ' ' + m.ilYA.replace('{n}', String(Math.max(1, Math.floor(ciAge / 3600_000))))
                : m.ciRouge,
      mot: m.ci,
      etat: enCours ? 'cours' : ci.etat === 'ok' ? 'ok' : vieille ? 'neutre' : 'rouge',
      ...(enCours && ci.total ? { pct: Math.round(((ci.fait ?? 0) / ci.total) * 100) } : {}),
    });
  }
  return out;
}

export default { analyserCharge, infosMachine, etatContre, MOTS_MACHINE, GRISE_MS, OUBLIE_MS, APPROCHE };
