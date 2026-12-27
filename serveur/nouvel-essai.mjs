// Nouvel essai des livres sans source : un livre importé que ni la BnF, ni
// Apple, ni Google ne connaissaient est recherché à nouveau, quelques-uns par
// nuit et à tour de rôle (table `essais`). Seul un résultat sûr, au sens de
// l'import, est rattaché ; les autres ne laissent rien au catalogue.
//
//   await essayerSansSource({ db, catalogue, enrichisseur, maintenant })  // { essayes, retrouves }
//
// La collecte nocturne (serveur/collecte-nocturne.mjs) l'appelle après sa nuit.
import { chercherPourImport, confiance } from './import.mjs';
import { rattacherSource, SQL_LIVRE_CONNU } from './livres.mjs';

// Un livre coûte au plus quatre appels à Google Books.
const PAR_NUIT = 5;

/**
 * Les prochains livres à essayer : jamais essayés d'abord, puis le plus ancien
 * essai. Sans auteur, aucun résultat ne peut être sûr ; et un livre que
 * personne n'a lu, ni mis dans sa liste, ni sur sa liseuse, n'intéresse plus personne.
 */
const prochains = (db, max) =>
  db
    .prepare(
      `SELECT id, titre, auteur, tome FROM livres LEFT JOIN essais ON essais.livre_id = livres.id
       WHERE NOT ${SQL_LIVRE_CONNU} AND auteur != ''
         AND id IN (SELECT livre_id FROM lectures UNION SELECT livre_id FROM envies UNION SELECT livre_id FROM liseuse)
       ORDER BY coalesce(essaye_le, ''), id LIMIT ?`,
    )
    .all(max);

/**
 * @param {object} o
 * @param {import('node:sqlite').DatabaseSync} o.db
 * @param {ReturnType<import('./catalogue/index.mjs').creerCatalogue>} o.catalogue
 * @param {{ planifier: (ids: number[]) => void }} o.enrichisseur
 * @param {() => Date} o.maintenant
 * @param {number} [o.max]
 * @returns {Promise<{ essayes: number, retrouves: number }>}
 */
export async function essayerSansSource({ db, catalogue, enrichisseur, maintenant, max = PAR_NUIT }) {
  const bilan = { essayes: 0, retrouves: 0 };
  const noter = db.prepare(
    `INSERT INTO essais (livre_id, essaye_le) SELECT id, ? FROM livres WHERE id = ?
     ON CONFLICT (livre_id) DO UPDATE SET essaye_le = excluded.essaye_le`,
  );
  for (const inconnu of prochains(db, max)) {
    // Noté avant de chercher : un livre qui fait échouer sa recherche passe
    // quand même son tour, et ne bloque pas les suivants chaque nuit.
    noter.run(maintenant().toISOString(), inconnu.id);
    bilan.essayes += 1;
    const { livres, erreurs } = await chercherPourImport(catalogue, inconnu);
    const juge = confiance(inconnu, livres.map((l) => l.livre), erreurs);
    // Une source en panne ou à court de quota : inutile d'insister cette nuit.
    if (juge.confiance === 'indisponible') break;
    if (juge.confiance !== 'sure') continue;
    const id = rattacherSource(db, inconnu.id, livres.find((l) => l.livre === juge.livre), maintenant);
    if (!id) continue;
    enrichisseur.planifier([id]);
    bilan.retrouves += 1;
  }
  return bilan;
}
