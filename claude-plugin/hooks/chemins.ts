// Le dossier personnel, tel que le serveur MCP de Feedzy.ai le lira (`os.homedir()` de Node) : USERPROFILE sous Windows,
// HOME ailleurs. Un USERPROFILE qui n'est pas un chemin Windows (WSL qui l'exporte) cède à HOME.
//
// UNE règle pour les deux fichiers que le mod partage avec le serveur — le quota (`register.ts`, il écrit, le serveur lit)
// et les lancements (`lancer.ts`, le serveur écrit, il lit) : deux règles, et chacun chercherait le fichier de l'autre
// ailleurs.
import type { EngineInterface } from 'claude-code';

/** Le dossier personnel, ou null quand l'environnement n'en donne aucun. */
export async function dossierPersonnel($: EngineInterface): Promise<string | null> {
  const profil = await $.env.get('USERPROFILE');
  const home = await $.env.get('HOME');
  const windows = typeof profil === 'string' && /^([A-Za-z]:[\\/]|\\\\)/.test(profil);
  const racine = windows ? profil : home || profil;
  return racine || null;
}

/** Le dernier morceau d'un chemin (`C:\\…\\mon-depot` → `mon-depot`) : le nom du dossier, pas le chemin entier. */
export function nomDe(chemin: string | null | undefined): string | null {
  if (typeof chemin !== 'string') return null;
  const nom = chemin
    .replace(/[\\/]+$/, '')
    .split(/[\\/]/)
    .pop();
  return nom ? nom.slice(0, 120) : null;
}

/**
 * Le dossier où travaille la conversation, par son NOM : la racine du dépôt (un worktree compte pour son dépôt), sinon
 * le dossier de travail. C'est par ce nom qu'un espace la reconnaît (`depots` de l'espace) — le fil (E3) et le bandeau
 * (E4) le lisent ici, une seule règle.
 */
export async function dossierDeLaSession($: EngineInterface): Promise<string | null> {
  try {
    const repo = await $.session.repo();
    const nom = nomDe(repo?.root);
    if (nom) return nom;
  } catch {
    // ignore : hors d'un dépôt, le dossier de travail
  }
  try {
    return nomDe(await $.session.cwd());
  } catch {
    return null;
  }
}

/** Joint des morceaux à une racine, avec le séparateur de la racine (`\` pour un chemin Windows, `/` sinon). */
export function joindre(racine: string, ...morceaux: string[]): string {
  const sep = racine.includes('\\') && !racine.includes('/') ? '\\' : '/';
  return racine.replace(/[\\/]+$/, '') + sep + morceaux.join(sep);
}

/** Un titre comme le CLI le lit (le même pour le nom posé par `/rename` et pour celui que la bande compare) : contrôles retirés, espaces repliés, 200 CODE POINTS au plus. */
const TITRE_MAX = 200;
export function titreSur(v: unknown): string {
  if (typeof v !== 'string') return '';
  const propre = v
    .replace(/[\u0000-\u001f\u007f-\u009f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return [...propre].slice(0, TITRE_MAX).join('').trim();
}
