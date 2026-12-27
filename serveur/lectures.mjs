// Lectures : les livres lus d'un compte, avec un avis (aime, bof ou non noté),
// un petit mot facultatif et une date d'ajout.
// Toutes les fonctions prennent le compte : un compte ne touche jamais aux
// lectures d'un autre.
import { mettreEnvie, retirerEnvie } from './envies.mjs';
import { retirerDeLaLiseuse } from './liseuse.mjs';
import { normaliser } from './catalogue/texte.mjs';

export const AVIS = ['aime', 'bof'];

/** Exécute `faire()` tout ou rien. Un SAVEPOINT s'imbrique dans une transaction déjà ouverte. */
export function enTransaction(db, faire) {
  db.exec('SAVEPOINT lectures');
  try {
    const resultat = faire();
    db.exec('RELEASE lectures');
    return resultat;
  } catch (e) {
    db.exec('ROLLBACK TO lectures');
    db.exec('RELEASE lectures');
    throw e;
  }
}

/**
 * « Je l'ai lu » : le livre passe dans les lectures du compte (sans doublon)
 * et quitte Ma liste et la liseuse.
 */
export const marquerLu = (db, compteId, livreId, quand) =>
  enTransaction(db, () => {
    db.prepare(
      `INSERT INTO lectures (compte_id, livre_id, ajoute_le, maj_le) VALUES (?, ?, ?, ?)
       ON CONFLICT (compte_id, livre_id) DO NOTHING`,
    ).run(compteId, livreId, quand, quand);
    retirerEnvie(db, compteId, livreId);
    retirerDeLaLiseuse(db, compteId, livreId);
  });

/** Supprime une lecture ; rend vrai si le livre était lu. */
export const supprimerLecture = (db, compteId, livreId) =>
  db.prepare('DELETE FROM lectures WHERE compte_id = ? AND livre_id = ?').run(compteId, livreId).changes > 0;

/**
 * « Pas encore lu » (fiche) : retire la lecture et remet le
 * livre dans Ma liste « téléchargé ». Rend faux, sans rien changer, si le
 * livre n'était pas lu.
 */
export const pasEncoreLu = (db, compteId, livreId, quand) =>
  enTransaction(db, () => {
    if (!supprimerLecture(db, compteId, livreId)) return false;
    mettreEnvie(db, compteId, livreId, 'telecharge', quand);
    return true;
  });

/**
 * Règle l'avis et/ou le petit mot d'une lecture existante. Une clé absente
 * n'est pas touchée ; `avis: null` retire l'avis, un mot vide l'efface.
 * Rend faux si le livre n'est pas lu.
 */
export function noterLecture(db, compteId, livreId, { avis, mot }, quand) {
  const champs = [];
  const valeurs = [];
  if (avis !== undefined) {
    champs.push('avis = ?');
    valeurs.push(avis);
  }
  if (mot !== undefined) {
    champs.push('mot = ?');
    valeurs.push(mot?.trim() || null);
  }
  if (!champs.length) return true;
  return (
    db
      .prepare(`UPDATE lectures SET ${champs.join(', ')}, maj_le = ? WHERE compte_id = ? AND livre_id = ?`)
      .run(...valeurs, quand, compteId, livreId).changes > 0
  );
}

/** Les lectures du compte pour ces livres : Map livre_id → { avis, mot, ajoute_le }. */
export function lecturesPour(db, compteId, livreIds) {
  if (!livreIds.length) return new Map();
  const lignes = db
    .prepare(
      `SELECT livre_id, avis, mot, ajoute_le FROM lectures
       WHERE compte_id = ? AND livre_id IN (SELECT value FROM json_each(?))`,
    )
    .all(compteId, JSON.stringify(livreIds));
  return new Map(lignes.map((l) => [l.livre_id, { avis: l.avis, mot: l.mot, ajoute_le: l.ajoute_le }]));
}

/**
 * Les livres lus du compte, du plus récent au plus ancien. Avec `q`, seulement
 * ceux dont le titre, l'auteur ou la série contiennent chaque mot tapé, sans
 * tenir compte des accents ni des majuscules.
 */
export function livresLus(db, compteId, q = '') {
  const livres = db
    .prepare(
      `SELECT livres.* FROM lectures JOIN livres ON livres.id = lectures.livre_id
       WHERE lectures.compte_id = ? ORDER BY lectures.ajoute_le DESC, livres.id DESC`,
    )
    .all(compteId);
  const mots = normaliser(q).split(' ').filter(Boolean);
  if (!mots.length) return livres;
  return livres.filter((l) => {
    const texte = ` ${normaliser([l.titre, l.auteur, l.serie].filter(Boolean).join(' '))}`;
    return mots.every((m) => texte.includes(` ${m}`));
  });
}
