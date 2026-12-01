// Réserve : les livres candidats aux suggestions, remplie par la collecte.
// Elle est partagée entre les comptes ; les exclusions propres à un compte
// (lu, en liste, écarté) se font au tirage.

/** Ajoute des livres à la réserve ; rend le nombre de livres qui n'y étaient pas. */
export function ajouterALaReserve(db, livreIds, origine, quand) {
  const ajouter = db.prepare('INSERT INTO reserve (livre_id, origine, ajoute_le) VALUES (?, ?, ?) ON CONFLICT (livre_id) DO NOTHING');
  let nouveaux = 0;
  for (const id of livreIds) nouveaux += ajouter.run(id, origine, quand).changes;
  return nouveaux;
}

/**
 * Les livres de la réserve qu'un compte peut se voir suggérer : connus (au
 * moins une édition d'une source), ni lus, ni dans Ma liste, ni écartés par
 * « Pas pour moi ». Chaque livre porte son classement et, de ses éditions,
 * éditeurs, collections et popularité.
 */
export function candidatsDuCompte(db, compteId) {
  return db
    .prepare(
      `SELECT l.id, l.titre, l.auteur, l.serie, l.tome, l.annee, l.resume,
              c.sous_genre AS sousGenre, c.chats, c.jeunesse, c.resume AS resumeReecrit,
              (SELECT json_group_array(json_object('editeur', e.editeur, 'collection', e.collection, 'infos', json(e.infos)))
                 FROM editions e WHERE e.livre_id = l.id) AS editions
       FROM reserve r
       JOIN livres l ON l.id = r.livre_id
       LEFT JOIN classements c ON c.livre_id = l.id
       WHERE EXISTS (SELECT 1 FROM editions e WHERE e.livre_id = l.id)
         AND NOT EXISTS (SELECT 1 FROM lectures x WHERE x.compte_id = ? AND x.livre_id = l.id)
         AND NOT EXISTS (SELECT 1 FROM envies x WHERE x.compte_id = ? AND x.livre_id = l.id)
         AND NOT EXISTS (SELECT 1 FROM reactions x WHERE x.compte_id = ? AND x.livre_id = l.id AND x.reaction = 'pas-pour-moi')`,
    )
    .all(compteId, compteId, compteId)
    .map((l) => ({ ...l, chats: Boolean(l.chats), jeunesse: Boolean(l.jeunesse), editions: JSON.parse(l.editions) }));
}
