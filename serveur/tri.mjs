// Écran de tri : les lectures importées « à trier » d'un compte, dans l'ordre
// où l'écran les montre. Les livres d'un même auteur se suivent (tous les
// Donna Leon à la suite), chaque série dans l'ordre de ses tomes. Un livre
// « passé » reste à trier mais va en fin de file, du plus anciennement passé
// au plus récent : la reprise commence au livre suivant.
// Les choix eux-mêmes passent par serveur/lectures.mjs (noterLecture, pasEncoreLu).
import { normaliser } from './catalogue/texte.mjs';
import { jourDe } from './tirage.mjs';

const comparer = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

/** Clé de rangement : jamais passé d'abord, puis date de passage, auteur, série, tome, titre. */
const cle = (l) => [
  l.passe_le ?? '',
  normaliser(l.auteur ?? ''),
  normaliser(l.serie ?? ''),
  l.tome ?? 0,
  normaliser(l.titre),
  l.id,
];

/** Les livres à trier du compte, dans l'ordre de l'écran de tri. */
export function livresATrier(db, compteId) {
  const livres = db
    .prepare(
      `SELECT livres.*, tri_passes.passe_le FROM lectures
       JOIN livres ON livres.id = lectures.livre_id
       LEFT JOIN tri_passes ON tri_passes.compte_id = lectures.compte_id AND tri_passes.livre_id = lectures.livre_id
       WHERE lectures.compte_id = ? AND lectures.a_trier = 1`,
    )
    .all(compteId);
  const cles = new Map(livres.map((l) => [l.id, cle(l)]));
  return livres.sort((a, b) => {
    const [x, y] = [cles.get(a.id), cles.get(b.id)];
    for (let i = 0; i < x.length; i++) {
      const c = comparer(x[i], y[i]);
      if (c) return c;
    }
    return 0;
  });
}

/** Nombre de lectures encore à trier. */
export const resteATrier = (db, compteId) =>
  db.prepare('SELECT count(*) AS n FROM lectures WHERE compte_id = ? AND a_trier = 1').get(compteId).n;

/** « J'arrête pour aujourd'hui » : l'écran ne s'ouvre plus tout seul de la journée (heure de Paris). */
export function mettreEnPause(db, compteId, maintenant) {
  db.prepare(
    `INSERT INTO tri_pauses (compte_id, jour) VALUES (?, ?)
     ON CONFLICT (compte_id) DO UPDATE SET jour = excluded.jour`,
  ).run(compteId, jourDe(maintenant));
}

/** L'écran s'ouvre-t-il tout seul : il reste des livres et le compte ne l'a pas fermé aujourd'hui. */
export function ouvrirTri(db, compteId, reste, maintenant) {
  if (!reste) return false;
  const pause = db.prepare('SELECT jour FROM tri_pauses WHERE compte_id = ?').get(compteId);
  return pause?.jour !== jourDe(maintenant);
}

/** « Passer » : le livre reste à trier, en fin de file. Rend faux s'il n'est pas à trier. */
export function passer(db, compteId, livreId, quand) {
  const aTrier = db.prepare('SELECT 1 FROM lectures WHERE compte_id = ? AND livre_id = ? AND a_trier = 1').get(compteId, livreId);
  if (!aTrier) return false;
  db.prepare(
    `INSERT INTO tri_passes (compte_id, livre_id, passe_le) VALUES (?, ?, ?)
     ON CONFLICT (compte_id, livre_id) DO UPDATE SET passe_le = excluded.passe_le`,
  ).run(compteId, livreId, quand);
  return true;
}
