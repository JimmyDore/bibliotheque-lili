// Ma liseuse : les livres téléchargés sur la liseuse d'un compte, venus de
// l'import des noms de fichiers. Ils ne sont pas lus : ils ne disent rien des
// goûts du compte et ne sont pas suggérés, mais l'app rappelle qu'il les a déjà.
// Un livre lu quitte la liseuse (serveur/lectures.mjs) ; un livre peut y être
// et figurer aussi dans Ma liste, où il est alors « téléchargé » (serveur/envies.mjs).

/** Pose un livre sur la liseuse du compte, sauf s'il l'a déjà lu. */
export const poserSurLaLiseuse = (db, compteId, livreId, quand) =>
  db
    .prepare(
      `INSERT INTO liseuse (compte_id, livre_id, ajoute_le)
       SELECT ?, ?, ? WHERE NOT EXISTS (SELECT 1 FROM lectures WHERE compte_id = ? AND livre_id = ?)
       ON CONFLICT (compte_id, livre_id) DO NOTHING`,
    )
    .run(compteId, livreId, quand, compteId, livreId).changes > 0;

export const retirerDeLaLiseuse = (db, compteId, livreId) =>
  db.prepare('DELETE FROM liseuse WHERE compte_id = ? AND livre_id = ?').run(compteId, livreId).changes > 0;

/** « Plus sur ma liseuse » : le livre la quitte, et redevient « à chercher » s'il est dans Ma liste. */
export function plusSurLaLiseuse(db, compteId, livreId, quand) {
  retirerDeLaLiseuse(db, compteId, livreId);
  db.prepare("UPDATE envies SET statut = 'a-chercher', maj_le = ? WHERE compte_id = ? AND livre_id = ? AND statut = 'telecharge'").run(quand, compteId, livreId);
}

/** Ceux de ces livres qui sont sur la liseuse du compte : Set de livre_id. */
export function surLaLiseuse(db, compteId, livreIds) {
  if (!livreIds.length) return new Set();
  const lignes = db
    .prepare('SELECT livre_id FROM liseuse WHERE compte_id = ? AND livre_id IN (SELECT value FROM json_each(?))')
    .all(compteId, JSON.stringify(livreIds));
  return new Set(lignes.map((l) => l.livre_id));
}

const ordre = new Intl.Collator('fr', { sensitivity: 'base', numeric: true });

/** Les livres de la liseuse du compte, par auteur, puis chaque série dans l'ordre des tomes. */
export const livresDeLaLiseuse = (db, compteId) =>
  db
    .prepare('SELECT livres.* FROM liseuse JOIN livres ON livres.id = liseuse.livre_id WHERE liseuse.compte_id = ?')
    .all(compteId)
    .sort(
      (a, b) =>
        ordre.compare(a.auteur, b.auteur) ||
        ordre.compare(a.serie ?? '', b.serie ?? '') ||
        (a.tome ?? 0) - (b.tome ?? 0) ||
        ordre.compare(a.titre, b.titre) ||
        a.id - b.id,
    );
