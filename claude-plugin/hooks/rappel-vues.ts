// Feedzy.ai pour Claude Code — le RAPPEL DES VUES SOURCÉES (FZ-221 « La CI relue chez la forge, et la promesse de
// « source » d'une vue »).
//
// Une vue posée par `feedzy_view` avec une `source` (« GitHub · acme/shop ») montre les MR ou la CI d'un dépôt. Feedzy ne
// relit jamais la forge (GitHub et GitLab ont quitté l'extension le 18/10/2026) : c'est l'agent qui la tient à jour, et la
// règle (description de `feedzy_view` et de `feedzy_plan`, compétence `feedzy-vues`) dit QUAND — à chaque étape cochée de
// son plan, il relit la forge et renvoie chaque vue sourcée, même clé. Une règle qu'on lit une fois s'oublie au milieu d'un
// long travail : ce mod la rappelle là où elle s'applique.
//
//  · Il RETIENT chaque vue sourcée que la conversation a posée et que le serveur a acceptée : un appel `feedzy_view`
//    (de n'importe quel serveur Feedzy : le local, le relais) dont la vue porte `source`, sa clé, sa forge, son dépôt.
//  · Après un appel `feedzy_plan` accepté dont une étape est cochée (`done: true`), il ajoute au résultat une ligne que le
//    MODÈLE lit (le `context` du résultat ; l'humain ne la voit pas) : les vues à renvoyer, nommées — celles du Feed du
//    plan, et celles posées sans `id` (le Feed lié). Rien sinon.
//  · RIEN QUI JUGE : le résultat de l'outil passe tel quel, seul `context` s'allonge ; une erreur du mod laisse le résultat
//    intact.
//
// Ce qu'il retient vit dans le module : la session et pas au-delà (un rechargement du mod l'oublie, et la vue suivante le
// réapprend). Gardé par tests/rappel-vues.test.ts.
import type { On } from 'claude-code';

type Sourcee = { id: string; cle: string; forge: string; depot: string };

/** Les vues sourcées de la session, par Feed et par clé : la dernière posée gagne. */
const sourcees = new Map<string, Sourcee>();

const FORGES: Record<string, string> = { github: 'GitHub', gitlab: 'GitLab' };

const texte = (v: unknown): string => (typeof v === 'string' ? v.trim() : '');

/** Une vue sourcée lue dans les arguments d'un `feedzy_view`, ou rien. */
function sourceeDe(args: { id?: unknown; view?: unknown }): Sourcee | null {
  const vue = args.view as { key?: unknown; source?: { forge?: unknown; repo?: unknown } } | undefined;
  if (!vue || typeof vue !== 'object' || !vue.source || typeof vue.source !== 'object') return null;
  const cle = texte(vue.key);
  const depot = texte(vue.source.repo);
  if (!cle || !depot) return null;
  const forge = texte(vue.source.forge);
  return { id: texte(args.id), cle, forge: FORGES[forge] ?? forge, depot };
}

/** Une étape cochée dans les arguments d'un `feedzy_plan` (une chaîne nue est une étape pas faite). */
function uneEtapeCochee(steps: unknown): boolean {
  return (
    Array.isArray(steps) &&
    steps.some((s) => !!s && typeof s === 'object' && (s as { done?: unknown }).done === true)
  );
}

/** La ligne que le modèle lit après le plan. */
export function rappel(vues: readonly Sourcee[]): string {
  const noms = vues.map(
    (v) => '`' + v.cle + '` (' + (v.forge ? v.forge + ' ' : '') + v.depot + (v.id ? ', ' + v.id : '') + ')',
  );
  return (
    'Feedzy: you ticked a step. Feedzy never re-reads the forge — read it again and send these sourced views again ' +
    'with feedzy_view, same key: ' +
    noms.join(', ') +
    '.'
  );
}

export function rappelerLesVues(on: On): void {
  on('tool.call', { tool: /^mcp__.+__feedzy_view$/ }, async ($, e, next) => {
    const r = await next(e);
    try {
      if (r.deny !== undefined || r.isError) return r;
      const v = sourceeDe(e as { id?: unknown; view?: unknown });
      if (v) sourcees.set(v.id + '\u0000' + v.cle, v);
    } catch {
      // ignore : une vue mal formée n'est pas retenue, le résultat passe tel quel.
    }
    return r;
  });

  on('tool.call', { tool: /^mcp__.+__feedzy_plan$/ }, async ($, e, next) => {
    const r = await next(e);
    try {
      if (r.deny !== undefined || r.isError || sourcees.size === 0) return r;
      const args = e as { id?: unknown; steps?: unknown };
      if (!uneEtapeCochee(args.steps)) return r;
      // Les vues de CE Feed, et celles posées sans `id` (le Feed lié à la conversation) : pas celles d'un autre Feed.
      const id = texte(args.id);
      const vues = [...sourcees.values()].filter((v) => !v.id || !id || v.id === id);
      if (vues.length === 0) return r;
      return { ...r, context: [...(r.context ?? []), rappel(vues)] };
    } catch {
      return r;
    }
  });
}
