// Import de la liseuse d'un compte depuis des noms de fichiers. Chaque ligne
// importée est notée (table `imports`), ce qui rend l'import idempotent et
// permet de reprendre là où il s'est arrêté.
import { jetons, titrePrincipal, titreCorrespond, cleLivre } from './catalogue/texte.mjs';
import { rangerLivres, livreParId } from './livres.mjs';
import { enTransaction } from './lectures.mjs';
import { poserSurLaLiseuse } from './liseuse.mjs';

/**
 * Importe une ligne pour le compte : le livre choisi (`livreId`), ou à défaut
 * un livre inconnu fait de ce que dit le nom de fichier. Le livre reçoit une
 * édition « fichier » (titre, auteur, série et tome du nom de fichier), et le
 * compte le retrouve dans Ma liseuse, sauf s'il l'a déjà lu. Une ligne déjà
 * importée n'est pas refaite. Rend { id, nouvelle }, ou null si `livreId` n'existe pas.
 */
export function importerLigne(db, compteId, { ligne, livreId, titre, auteur, serie, tome }, maintenant) {
  const quand = maintenant().toISOString();
  return enTransaction(db, () => {
    const deja = lignesImportees(db, compteId, [ligne]).get(ligne);
    if (deja) return { id: deja, nouvelle: false };
    const choisi = livreId ? livreParId(db, livreId) : null;
    if (livreId && !choisi) return null;
    const edition = { source: 'fichier', ref: ligne, titre, auteur, serie, tome, infos: {} };
    const [livre] = rangerLivres(db, [{ cle: choisi?.cle ?? cleLivre(titre, auteur), editions: [edition] }], maintenant);
    poserSurLaLiseuse(db, compteId, livre.id, quand);
    db.prepare('INSERT INTO imports (compte_id, ligne, livre_id, importe_le) VALUES (?, ?, ?, ?)').run(compteId, ligne, livre.id, quand);
    return { id: livre.id, nouvelle: true };
  });
}

/** Les lignes déjà importées par le compte : Map ligne → livre_id. */
export function lignesImportees(db, compteId, lignes) {
  if (!lignes.length) return new Map();
  const rangs = db
    .prepare(`SELECT ligne, livre_id FROM imports WHERE compte_id = ? AND ligne IN (SELECT value FROM json_each(?))`)
    .all(compteId, JSON.stringify(lignes));
  return new Map(rangs.map((r) => [r.ligne, r.livre_id]));
}

/**
 * Cherche un livre décodé dans les sources : par titre et auteur (puis par le
 * titre sans sous-titre s'il ne donne rien), ou par le titre seul faute d'auteur.
 * Rend { livres, erreurs } comme le catalogue.
 */
export async function chercherPourImport(catalogue, { titre, auteur }) {
  if (!auteur) {
    const r = await catalogue.chercher(titre);
    return { livres: r.livres.filter((l) => titreCorrespond(titre, l.livre.titre)), erreurs: r.erreurs };
  }
  const essais = [...new Set([titre, titrePrincipal(titre)])].filter(Boolean);
  let r;
  for (const t of essais) {
    r = await catalogue.chercherLivre({ titre: t, auteur });
    if (r.livres.length) break;
  }
  return r;
}

const memesMots = (a, b) => {
  const x = jetons(titrePrincipal(a));
  const y = new Set(jetons(titrePrincipal(b)));
  return x.length === y.size && x.every((m) => y.has(m));
};

/**
 * La confiance dans une recherche :
 *   'sure'         un seul livre de même titre (aux accents, articles et sous-titre près), de même tome s'il en a un ;
 *   'douteuse'     des livres approchants, à faire choisir ;
 *   'introuvable'  aucune source ne le connaît : il sera gardé comme livre inconnu ;
 *   'indisponible' rien trouvé, mais une source n'a pas répondu : à retenter plus tard.
 * Rend { confiance, livre } où `livre` est le livre retenu quand la confiance est sûre.
 */
export function confiance({ titre, auteur, tome }, livres, erreurs) {
  if (!livres.length) return { confiance: erreurs.length ? 'indisponible' : 'introuvable', livre: null };
  const memeTitre = auteur ? livres.filter((l) => memesMots(titre, l.titre)) : [];
  const [livre] = memeTitre;
  if (memeTitre.length !== 1 || (tome && livre.tome && livre.tome !== tome)) return { confiance: 'douteuse', livre: null };
  return { confiance: 'sure', livre };
}
