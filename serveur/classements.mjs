// Classement d'un livre : genre, sous-genre, chats, ton, jeunesse, et le
// résumé réécrit par Haiku. Une ligne par livre dans la table `classements`,
// écrite par l'enrichissement (serveur/enrichissement.mjs).
//
// Pour le score et le profil : `classementDuLivre(db, id)`, ou une jointure
// sur `classements.sous_genre` (valeurs de SOUS_GENRES).

export const GENRES = ['polar', 'feel-good', 'saga familiale', 'romance', 'autre'];
export const SOUS_GENRES = ['polar régional', 'cosy', 'thriller', 'polar étranger', 'feel-good', 'saga familiale', 'romance', 'autre'];
export const SOUS_GENRES_POLAR = ['polar régional', 'cosy', 'thriller', 'polar étranger'];
export const TONS = ['léger', 'mixte', 'sombre'];

/**
 * Les livres jeunesse, en sous-requête SQL (`livre_id NOT IN …`). Les
 * suggestions les ignorent : ni candidats (reserve.mjs), ni comptés dans le
 * profil, les tomes suivants et la collecte quand ils sont lus.
 */
export const SQL_LIVRES_JEUNESSE = '(SELECT livre_id FROM classements WHERE jeunesse = 1)';

/**
 * Le classement d'un livre, ou null s'il n'a pas encore été classé.
 * @returns {{ genre: string, sousGenre: string, chats: boolean, ton: string, jeunesse: boolean,
 *   par: 'haiku' | 'secours', resume: string | null, resumeLu: string | null, consigne: number } | null}
 */
export function classementDuLivre(db, id) {
  const c = db.prepare('SELECT * FROM classements WHERE livre_id = ?').get(id);
  if (!c) return null;
  return {
    genre: c.genre,
    sousGenre: c.sous_genre,
    chats: Boolean(c.chats),
    ton: c.ton,
    jeunesse: Boolean(c.jeunesse),
    par: c.par,
    resume: c.resume,
    resumeLu: c.resume_lu,
    consigne: c.consigne,
  };
}

/** Écrit (ou remplace) le classement d'un livre. */
export function enregistrerClassement(db, id, c, quand) {
  db.prepare(
    `INSERT INTO classements (livre_id, genre, sous_genre, chats, ton, jeunesse, resume, resume_lu, par, classe_le, consigne)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT (livre_id) DO UPDATE SET genre = excluded.genre, sous_genre = excluded.sous_genre,
       chats = excluded.chats, ton = excluded.ton, jeunesse = excluded.jeunesse, resume = excluded.resume,
       resume_lu = excluded.resume_lu, par = excluded.par, classe_le = excluded.classe_le,
       consigne = excluded.consigne`,
  ).run(id, c.genre, c.sousGenre, c.chats ? 1 : 0, c.ton, c.jeunesse ? 1 : 0, c.resume ?? null, c.resumeLu ?? null, c.par, quand, c.consigne ?? 1);
}
