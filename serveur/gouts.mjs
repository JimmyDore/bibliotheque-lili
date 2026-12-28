// Les genres qu'un compte aime (« oui ») ou ne veut pas (« non »), tels qu'il
// les a dits sur la page « Mes auteurs ». Un genre dit à une lectrice couvre un
// ou plusieurs sous-genres du classement (serveur/classements.mjs).
export const SOUS_GENRES_DU_GENRE = {
  'saga-familiale': ['saga familiale'],
  'feel-good': ['feel-good'],
  romance: ['romance'],
  polar: ['polar régional', 'polar étranger', 'cosy'],
  thriller: ['thriller'],
  historique: [], // le classement n'a pas ce genre
};

export function reglerGout(db, compteId, genre, avis) {
  db.prepare('INSERT INTO gouts (compte_id, genre, avis) VALUES (?, ?, ?) ON CONFLICT (compte_id, genre) DO UPDATE SET avis = excluded.avis').run(compteId, genre, avis);
}

/** { voulus, refuses } : les sous-genres des genres aimés, et ceux des genres refusés. */
export function goutsDuCompte(db, compteId) {
  const lignes = db.prepare('SELECT genre, avis FROM gouts WHERE compte_id = ?').all(compteId);
  const de = (avis) => new Set(lignes.filter((l) => l.avis === avis).flatMap((l) => SOUS_GENRES_DU_GENRE[l.genre] ?? []));
  return { voulus: de('oui'), refuses: de('non') };
}

/** Les genres aimés par au moins un compte, pour la collecte. */
export const genresAimes = (db) => db.prepare("SELECT DISTINCT genre FROM gouts WHERE avis = 'oui' ORDER BY genre").all().map((l) => l.genre);
