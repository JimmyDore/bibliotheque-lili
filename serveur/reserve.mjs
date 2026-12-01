// Réserve : les livres candidats aux suggestions, remplie par la collecte.
// Elle est partagée entre les comptes ; les exclusions propres à un compte
// (lu, en liste, écarté) se font au tirage.

// Lili lit en français : un livre n'entre dans la réserve que si l'une de ses
// éditions gardées est en français, ou d'une langue inconnue (Apple ne la
// donne pas ; elle est devinée sur le résumé, voir langueProbable).
const EN_FRANCAIS = `EXISTS (SELECT 1 FROM editions e WHERE e.livre_id = l.id AND e.ecartee IS NULL
                                AND (e.langue IS NULL OR e.langue IN ('fre', 'fr')))`;

/** Ajoute des livres à la réserve ; rend le nombre de livres qui n'y étaient pas. */
export function ajouterALaReserve(db, livreIds, origine, quand) {
  const ajouter = db.prepare(
    `INSERT INTO reserve (livre_id, origine, ajoute_le)
     SELECT l.id, ?, ? FROM livres l WHERE l.id = ? AND ${EN_FRANCAIS}
     ON CONFLICT (livre_id) DO NOTHING`,
  );
  let nouveaux = 0;
  for (const id of livreIds) nouveaux += ajouter.run(origine, quand, id).changes;
  return nouveaux;
}

/**
 * Les livres de la réserve qu'un compte peut se voir suggérer : connus (au
 * moins une édition d'une source), ni lus, ni dans Ma liste, ni écartés par
 * « Pas pour moi ». Chaque livre porte son classement et, de ses éditions,
 * éditeurs, collections et popularité.
 *
 * `annee` est l'année de première parution : les sources datent parfois un
 * vieux livre de sa réédition numérique (Agatha Raisin 2 « paru » en 2025,
 * après le tome 10 de 2018). Un tome ne peut pas être paru après un tome
 * suivant de la même série : il prend la plus petite année des tomes qui le
 * suivent.
 */
export function candidatsDuCompte(db, compteId) {
  return db
    .prepare(
      `SELECT l.id, l.titre, l.auteur, l.serie, l.tome, l.resume,
              min(l.annee, coalesce((SELECT min(s.annee) FROM livres s
                 WHERE l.serie IS NOT NULL AND l.tome IS NOT NULL AND lower(s.serie) = lower(l.serie)
                   AND lower(s.auteur) = lower(l.auteur) AND s.tome > l.tome), l.annee)) AS annee,
              c.sous_genre AS sousGenre, c.chats, c.jeunesse, c.resume AS resumeReecrit,
              (SELECT json_group_array(json_object('editeur', e.editeur, 'collection', e.collection, 'infos', json(e.infos)))
                 FROM editions e WHERE e.livre_id = l.id) AS editions
       FROM reserve r
       JOIN livres l ON l.id = r.livre_id
       LEFT JOIN classements c ON c.livre_id = l.id
       WHERE EXISTS (SELECT 1 FROM editions e WHERE e.livre_id = l.id)
         AND ${EN_FRANCAIS}
         AND NOT EXISTS (SELECT 1 FROM lectures x WHERE x.compte_id = ? AND x.livre_id = l.id)
         AND NOT EXISTS (SELECT 1 FROM envies x WHERE x.compte_id = ? AND x.livre_id = l.id)
         AND NOT EXISTS (SELECT 1 FROM reactions x WHERE x.compte_id = ? AND x.livre_id = l.id AND x.reaction = 'pas-pour-moi')`,
    )
    .all(compteId, compteId, compteId)
    .map((l) => ({ ...l, chats: Boolean(l.chats), jeunesse: Boolean(l.jeunesse), editions: JSON.parse(l.editions) }));
}
