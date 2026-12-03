// Profil d'un compte, tiré de ses lectures et de ses réactions : le poids de
// chaque auteur, la répartition des sous-genres, et les éditeurs et
// collections des livres aimés (pour les auteurs proches). Un compte sans
// lectures part d'une amorce d'auteurs. Les livres jeunesse n'y comptent pas.
import { cleAuteur, normaliser } from './catalogue/texte.mjs';
import { SQL_LIVRES_JEUNESSE } from './classements.mjs';

/** Amorce d'un compte sans lectures ni amorce à lui : des auteurs connus des sources. */
export const AMORCE_PAR_DEFAUT = ['M.C. Beaton', 'Donna Leon', 'Jean-Luc Bannalec', 'D.K. Hood', 'Virginie Grimaldi'];

// Ce que pèse une lecture ou une réaction pour l'auteur et pour le sous-genre.
const POIDS_AUTEUR = { aime: 1, bof: -0.75, nonNote: 0.4, tente: 0.6, pasPourMoi: -0.3, amorce: 1 };
const POIDS_SOUS_GENRE = { aime: 1.5, bof: 0.3, nonNote: 1, tente: 1, pasPourMoi: -0.5 };

export const cleDAuteur = (nom) => cleAuteur(nom ?? '');

/** Les auteurs de l'amorce du compte (la sienne, sinon celle par défaut). */
export function amorceDuCompte(db, compteId) {
  const siens = db.prepare('SELECT auteur FROM amorces WHERE compte_id = ? ORDER BY auteur').all(compteId).map((r) => r.auteur);
  return siens.length ? siens : AMORCE_PAR_DEFAUT;
}

/** Remplace l'amorce d'un compte (commande `compte`). */
export function reglerAmorce(db, compteId, auteurs) {
  db.prepare('DELETE FROM amorces WHERE compte_id = ?').run(compteId);
  const ajouter = db.prepare('INSERT OR IGNORE INTO amorces (compte_id, auteur) VALUES (?, ?)');
  for (const a of auteurs) if (a.trim()) ajouter.run(compteId, a.trim());
}

const nomsDe = (editions, champ) => [...new Set(editions.map((e) => e[champ]).filter(Boolean).map(normaliser))];

/**
 * @returns {{
 *   affinite: (auteur: string) => number,      // entre -1 et 1
 *   auteurConnu: (auteur: string) => boolean,  // lu, ou dans l'amorce
 *   partSousGenre: (sg: string) => number,     // 0 à 1, le sous-genre dominant vaut 1
 *   proportions: Map<string, number>,          // somme 1 (vide sans lectures)
 *   procheDe: (livre) => { auteur: string, force: number } | null, // l'auteur aimé dont il partage collection (1) ou éditeur (0,5)
 *   amorce: boolean,
 * }}
 */
export function profilDuCompte(db, compteId) {
  const lectures = db
    .prepare(
      `SELECT l.id, l.auteur, x.avis, c.sous_genre AS sousGenre,
              (SELECT json_group_array(json_object('editeur', e.editeur, 'collection', e.collection))
                 FROM editions e WHERE e.livre_id = l.id) AS editions
       FROM lectures x JOIN livres l ON l.id = x.livre_id LEFT JOIN classements c ON c.livre_id = l.id
       WHERE x.compte_id = ? AND x.livre_id NOT IN ${SQL_LIVRES_JEUNESSE}`,
    )
    .all(compteId);
  const reactions = db
    .prepare(
      `SELECT l.auteur, x.reaction, c.sous_genre AS sousGenre
       FROM reactions x JOIN livres l ON l.id = x.livre_id LEFT JOIN classements c ON c.livre_id = l.id
       WHERE x.compte_id = ? AND x.livre_id NOT IN ${SQL_LIVRES_JEUNESSE}`,
    )
    .all(compteId);

  const auteurs = new Map(); // cle → { nom, poids, lu }
  const sousGenres = new Map();
  const ajouterAuteur = (nom, poids, lu) => {
    const cle = cleDAuteur(nom);
    if (!cle) return;
    const a = auteurs.get(cle) ?? { nom, poids: 0, lu: false };
    a.poids += poids;
    a.lu ||= lu;
    auteurs.set(cle, a);
  };
  const ajouterSousGenre = (sg, poids) => {
    if (sg) sousGenres.set(sg, (sousGenres.get(sg) ?? 0) + poids);
  };

  for (const l of lectures) {
    const sorte = l.avis === 'aime' ? 'aime' : l.avis === 'bof' ? 'bof' : 'nonNote';
    ajouterAuteur(l.auteur, POIDS_AUTEUR[sorte], true);
    ajouterSousGenre(l.sousGenre, POIDS_SOUS_GENRE[sorte]);
  }
  const amorce = lectures.length === 0;
  if (amorce) for (const nom of amorceDuCompte(db, compteId)) ajouterAuteur(nom, POIDS_AUTEUR.amorce, true);
  for (const r of reactions) {
    const sorte = r.reaction === 'tente' ? 'tente' : 'pasPourMoi';
    ajouterAuteur(r.auteur, POIDS_AUTEUR[sorte], false);
    ajouterSousGenre(r.sousGenre, POIDS_SOUS_GENRE[sorte]);
  }

  // Proportions des sous-genres (les poids négatifs ne comptent pas).
  const total = [...sousGenres.values()].reduce((s, p) => s + Math.max(0, p), 0);
  const proportions = new Map(total > 0 ? [...sousGenres].map(([sg, p]) => [sg, Math.max(0, p) / total]) : []);
  const plusGrande = Math.max(0, ...proportions.values());

  // Auteurs proches : éditeurs et collections des livres aimés (à défaut, des
  // lectures qui ne sont pas « bof »).
  const aimes = lectures.filter((l) => l.avis === 'aime');
  const references = aimes.length ? aimes : lectures.filter((l) => l.avis !== 'bof');
  const collections = new Map();
  const editeurs = new Map();
  for (const l of references) {
    const editions = JSON.parse(l.editions);
    for (const c of nomsDe(editions, 'collection')) if (!collections.has(c)) collections.set(c, l.auteur);
    for (const e of nomsDe(editions, 'editeur')) if (!editeurs.has(e)) editeurs.set(e, l.auteur);
  }

  return {
    amorce,
    proportions,
    affinite: (nom) => Math.tanh(auteurs.get(cleDAuteur(nom))?.poids ?? 0),
    auteurConnu: (nom) => Boolean(auteurs.get(cleDAuteur(nom))?.lu),
    partSousGenre: (sg) => (plusGrande > 0 ? (proportions.get(sg) ?? 0) / plusGrande : 0),
    /** Collection partagée d'abord (1), sinon éditeur partagé (0,5) ; jamais l'auteur lui-même. */
    procheDe(livre) {
      const soi = cleDAuteur(livre.auteur);
      const autre = (nom) => nom && cleDAuteur(nom) !== soi;
      for (const c of nomsDe(livre.editions, 'collection')) if (autre(collections.get(c))) return { auteur: collections.get(c), force: 1 };
      for (const e of nomsDe(livre.editions, 'editeur')) if (autre(editeurs.get(e))) return { auteur: editeurs.get(e), force: 0.5 };
      return null;
    },
  };
}
