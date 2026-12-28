// Envies : les livres de Ma liste d'un compte, chacun avec un statut.
// Toutes les fonctions prennent le compte : un compte ne touche jamais aux
// envies d'un autre.
//
// « Téléchargé » veut dire « sur la liseuse » : choisir ce statut y pose le livre
// (serveur/liseuse.mjs), en choisir un autre l'en retire.
import { poserSurLaLiseuse, retirerDeLaLiseuse, surLaLiseuse } from './liseuse.mjs';

/** Les statuts, dans l'ordre où Ma liste les range (« à chercher » d'abord). */
export const STATUTS = ['a-chercher', 'telecharge', 'introuvable'];
export const STATUT_PAR_DEFAUT = 'a-chercher';

/**
 * Met un livre dans la liste du compte. Sans statut, un livre déjà présent
 * garde le sien ; un livre nouveau arrive « à chercher », ou « téléchargé » s'il
 * est déjà sur la liseuse.
 */
export function mettreEnvie(db, compteId, livreId, statut, quand) {
  const parDefaut = surLaLiseuse(db, compteId, [livreId]).has(livreId) ? 'telecharge' : STATUT_PAR_DEFAUT;
  db.prepare(
    `INSERT INTO envies (compte_id, livre_id, statut, ajoute_le, maj_le) VALUES (?, ?, ?, ?, ?)
     ON CONFLICT (compte_id, livre_id) DO UPDATE SET
       statut = coalesce(?, statut),
       maj_le = CASE WHEN ? IS NULL THEN maj_le ELSE excluded.maj_le END`,
  ).run(compteId, livreId, statut ?? parDefaut, quand, quand, statut ?? null, statut ?? null);
  if (statut === 'telecharge') poserSurLaLiseuse(db, compteId, livreId, quand);
  else if (statut) retirerDeLaLiseuse(db, compteId, livreId);
}

/** Retire un livre de la liste du compte ; rend vrai s'il y était. */
export const retirerEnvie = (db, compteId, livreId) =>
  db.prepare('DELETE FROM envies WHERE compte_id = ? AND livre_id = ?').run(compteId, livreId).changes > 0;

/** Les envies du compte pour ces livres : Map livre_id → { statut, ajoute_le }. */
export function enviesPour(db, compteId, livreIds) {
  if (!livreIds.length) return new Map();
  const lignes = db
    .prepare(
      `SELECT livre_id, statut, ajoute_le FROM envies
       WHERE compte_id = ? AND livre_id IN (SELECT value FROM json_each(?))`,
    )
    .all(compteId, JSON.stringify(livreIds));
  return new Map(lignes.map((l) => [l.livre_id, { statut: l.statut, ajoute_le: l.ajoute_le }]));
}

/** Les livres de la liste du compte, rangés par statut puis du plus récent au plus ancien. */
export const livresDeLaListe = (db, compteId) =>
  db
    .prepare(
      `SELECT livres.* FROM envies JOIN livres ON livres.id = envies.livre_id
       WHERE envies.compte_id = ?
       ORDER BY CASE envies.statut ${STATUTS.map((s, i) => `WHEN '${s}' THEN ${i}`).join(' ')} END,
                envies.ajoute_le DESC, livres.id DESC`,
    )
    .all(compteId);
