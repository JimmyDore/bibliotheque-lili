// Lectures : les livres lus d'un compte, avec un avis (aime, bof ou non noté),
// un petit mot facultatif, une date d'ajout et l'indicateur « à trier » des
// lectures importées que le compte n'a pas encore vues sur l'écran de tri.
// Toutes les fonctions prennent le compte : un compte ne touche jamais aux
// lectures d'un autre.
import { mettreEnvie, retirerEnvie } from './envies.mjs';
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
 * et quitte Ma liste. Une lecture « à trier » devient triée : le compte l'a vue.
 */
export const marquerLu = (db, compteId, livreId, quand) =>
  enTransaction(db, () => {
    ajouterLecture(db, compteId, livreId, { quand });
    db.prepare('UPDATE lectures SET a_trier = 0 WHERE compte_id = ? AND livre_id = ?').run(compteId, livreId);
    retirerEnvie(db, compteId, livreId);
  });

/** Supprime une lecture ; rend vrai si le livre était lu. */
export const supprimerLecture = (db, compteId, livreId) =>
  db.prepare('DELETE FROM lectures WHERE compte_id = ? AND livre_id = ?').run(compteId, livreId).changes > 0;

/**
 * « Pas encore lu » (fiche et écran de tri) : retire la lecture et remet le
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
 * Ajoute un livre aux lectures du compte s'il n'y est pas encore ; une lecture
 * existante n'est pas touchée. Rend vrai si la lecture a été créée.
 * L'import (ticket 05) l'appelle avec `aTrier: true`.
 */
export const ajouterLecture = (db, compteId, livreId, { quand, aTrier = false }) =>
  db
    .prepare(
      `INSERT INTO lectures (compte_id, livre_id, a_trier, ajoute_le, maj_le) VALUES (?, ?, ?, ?, ?)
       ON CONFLICT (compte_id, livre_id) DO NOTHING`,
    )
    .run(compteId, livreId, aTrier ? 1 : 0, quand, quand).changes > 0;

/**
 * Règle l'avis et/ou le petit mot d'une lecture existante. Une clé absente
 * n'est pas touchée ; `avis: null` retire l'avis, un mot vide l'efface.
 * Poser un avis trie la lecture. Rend faux si le livre n'est pas lu.
 */
export function noterLecture(db, compteId, livreId, { avis, mot }, quand) {
  const champs = [];
  const valeurs = [];
  if (avis !== undefined) {
    champs.push('avis = ?');
    valeurs.push(avis);
    if (avis !== null) champs.push('a_trier = 0');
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

/** Les lectures du compte pour ces livres : Map livre_id → { avis, mot, ajoute_le, a_trier }. */
export function lecturesPour(db, compteId, livreIds) {
  if (!livreIds.length) return new Map();
  const lignes = db
    .prepare(
      `SELECT livre_id, avis, mot, ajoute_le, a_trier FROM lectures
       WHERE compte_id = ? AND livre_id IN (SELECT value FROM json_each(?))`,
    )
    .all(compteId, JSON.stringify(livreIds));
  return new Map(lignes.map((l) => [l.livre_id, { avis: l.avis, mot: l.mot, ajoute_le: l.ajoute_le, a_trier: l.a_trier === 1 }]));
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
