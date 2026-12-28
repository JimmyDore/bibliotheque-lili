// Réserve : les livres candidats aux suggestions, remplie par la collecte.
// Elle est partagée entre les comptes ; les exclusions propres à un compte
// (lu, en liste, écarté) se font au tirage.

import { SQL_LIVRES_JEUNESSE } from './classements.mjs';
import { SQL_LIVRE_CONNU } from './livres.mjs';
import { detecteurDeSeries } from './series.mjs';
import { detecteurDeDoublons, estHorsRoman } from './doublons.mjs';

// Lili lit en français : un livre n'entre dans la réserve que si l'une de ses
// éditions gardées est en français, ou d'une langue inconnue (Apple ne la
// donne pas ; elle est devinée sur le résumé, voir langueProbable).
export const SQL_EN_FRANCAIS = `EXISTS (SELECT 1 FROM editions f WHERE f.livre_id = livres.id AND f.source != 'fichier' AND f.ecartee IS NULL
                                AND (f.langue IS NULL OR f.langue IN ('fre', 'fr')))`;

/** Ajoute des livres à la réserve ; rend le nombre de livres qui n'y étaient pas. */
export function ajouterALaReserve(db, livreIds, origine, quand) {
  const ajouter = db.prepare(
    `INSERT INTO reserve (livre_id, origine, ajoute_le)
     SELECT livres.id, ?, ? FROM livres WHERE livres.id = ? AND ${SQL_EN_FRANCAIS}
     ON CONFLICT (livre_id) DO NOTHING`,
  );
  let nouveaux = 0;
  for (const id of livreIds) nouveaux += ajouter.run(origine, quand, id).changes;
  return nouveaux;
}

/**
 * Les livres de la réserve qu'un compte peut se voir suggérer : connus (au
 * moins une édition d'une source, pas seulement le nom de fichier d'un
 * import : SQL_LIVRE_CONNU), ni lus, ni sur la liseuse, ni dans Ma liste, ni écartés par
 * « Pas pour moi », ni livres jeunesse, ni simples noms de série
 * (detecteurDeSeries), ni extraits ou coffrets, ni l'autre fiche d'un livre qu'il
 * a déjà (doublons.mjs). Chaque livre porte son classement et, de ses éditions,
 * éditeurs, collections et popularité.
 *
 * `annee` est l'année de première parution : les sources datent parfois un
 * vieux livre de sa réédition numérique (Agatha Raisin 2 « paru » en 2025,
 * après le tome 10 de 2018). Un tome ne peut pas être paru après un tome
 * suivant de la même série : il prend la plus petite année des tomes qui le
 * suivent.
 */
export function candidatsDuCompte(db, compteId) {
  const estNomDeSerie = detecteurDeSeries(db);
  const siens = detecteurDeDoublons(
    db
      .prepare(
        `SELECT titre, auteur, serie, tome, annee FROM livres WHERE id IN (
           SELECT livre_id FROM lectures WHERE compte_id = ? UNION SELECT livre_id FROM envies WHERE compte_id = ?
           UNION SELECT livre_id FROM liseuse WHERE compte_id = ?
           UNION SELECT livre_id FROM reactions WHERE compte_id = ? AND reaction = 'pas-pour-moi')`,
      )
      .all(compteId, compteId, compteId, compteId),
  );
  return db
    .prepare(
      `SELECT livres.id, livres.titre, livres.auteur, livres.serie, livres.tome, livres.resume,
              min(livres.annee, coalesce((SELECT min(s.annee) FROM livres s
                 WHERE livres.serie IS NOT NULL AND livres.tome IS NOT NULL AND lower(s.serie) = lower(livres.serie)
                   AND lower(s.auteur) = lower(livres.auteur) AND s.tome > livres.tome), livres.annee)) AS annee,
              c.sous_genre AS sousGenre, c.chats, c.resume AS resumeReecrit,
              (SELECT json_group_array(json_object('source', e.source, 'editeur', e.editeur, 'collection', e.collection,
                                                   'annee', e.annee, 'isbn', e.isbn, 'infos', json(e.infos)))
                 FROM editions e WHERE e.livre_id = livres.id) AS editions
       FROM reserve r
       JOIN livres ON livres.id = r.livre_id
       LEFT JOIN classements c ON c.livre_id = livres.id
       WHERE ${SQL_LIVRE_CONNU}
         AND ${SQL_EN_FRANCAIS}
         AND livres.id NOT IN ${SQL_LIVRES_JEUNESSE}
         AND NOT EXISTS (SELECT 1 FROM lectures x WHERE x.compte_id = ? AND x.livre_id = livres.id)
         AND NOT EXISTS (SELECT 1 FROM liseuse x WHERE x.compte_id = ? AND x.livre_id = livres.id)
         AND NOT EXISTS (SELECT 1 FROM envies x WHERE x.compte_id = ? AND x.livre_id = livres.id)
         AND NOT EXISTS (SELECT 1 FROM reactions x WHERE x.compte_id = ? AND x.livre_id = livres.id AND x.reaction = 'pas-pour-moi')`,
    )
    .all(compteId, compteId, compteId, compteId)
    .map((l) => ({ ...l, chats: Boolean(l.chats), editions: JSON.parse(l.editions) }))
    .filter((l) => !estNomDeSerie(l) && !estHorsRoman(l) && !siens.a(l));
}
