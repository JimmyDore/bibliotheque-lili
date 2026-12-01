// Catalogue partagé : livres et éditions en base. La fiche d'un livre est
// recomposée à partir de toutes ses éditions connues chaque fois qu'une
// recherche en apporte de nouvelles.
import { composerLivre, PROVENANCES } from './catalogue/index.mjs';
import { normaliser } from './catalogue/texte.mjs';
import { classementDuLivre } from './classements.mjs';
import { enTransaction } from './lectures.mjs';

const enEdition = (r) => ({
  source: r.source,
  ref: r.ref,
  titre: r.titre,
  auteur: r.auteur,
  auteurs: r.auteurs,
  auteurBnf: r.auteur_bnf,
  isbn: r.isbn,
  editeur: r.editeur,
  collection: r.collection,
  annee: r.annee,
  langue: r.langue,
  resume: r.resume,
  couverture: r.couverture,
  ecartee: r.ecartee,
  infos: r.infos ? JSON.parse(r.infos) : {},
  serie: r.infos ? (JSON.parse(r.infos).serie ?? null) : null,
  tome: r.infos ? (JSON.parse(r.infos).tome ?? null) : null,
});

export const editionsDuLivre = (db, id) =>
  db.prepare('SELECT * FROM editions WHERE livre_id = ? ORDER BY id').all(id).map(enEdition);

/**
 * Range des livres regroupés (sortie de catalogue.chercher & co) dans le
 * catalogue. Rend les lignes `livres` dans le même ordre.
 * @param {import('node:sqlite').DatabaseSync} db
 * @param {{ cle: string, editions: object[] }[]} groupes
 * @param {() => Date} maintenant
 */
export function rangerLivres(db, groupes, maintenant) {
  const quand = maintenant().toISOString();
  const ids = enTransaction(db, () => groupes.map((g) => rangerGroupe(db, g, quand)));
  return ids.map((id) => livreParId(db, id));
}

function rangerGroupe(db, { cle, editions }, quand) {
  const parRef = db.prepare('SELECT livre_id FROM editions WHERE source = ? AND ref = ?');
  let id =
    db.prepare('SELECT id FROM livres WHERE cle = ?').get(cle)?.id ??
    editions.map((e) => parRef.get(e.source, e.ref)?.livre_id).find(Boolean);
  if (!id) {
    const { lastInsertRowid } = db
      .prepare('INSERT INTO livres (cle, titre, cree_le, maj_le) VALUES (?, ?, ?, ?)')
      .run(cle, editions[0].titre, quand, quand);
    id = Number(lastInsertRowid);
  }
  const avant = new Set(editionsDuLivre(db, id).map((e) => e.couverture).filter(Boolean));
  const ecrire = db.prepare(`
    INSERT INTO editions (livre_id, source, ref, titre, auteur, auteurs, auteur_bnf, isbn, editeur,
      collection, annee, langue, resume, couverture, ecartee, infos, vue_le)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT (source, ref) DO UPDATE SET
      livre_id = excluded.livre_id, titre = excluded.titre, auteur = excluded.auteur,
      auteurs = excluded.auteurs, auteur_bnf = excluded.auteur_bnf, isbn = excluded.isbn,
      editeur = excluded.editeur, collection = excluded.collection, annee = excluded.annee,
      langue = excluded.langue, resume = excluded.resume, couverture = excluded.couverture,
      ecartee = excluded.ecartee, infos = excluded.infos, vue_le = excluded.vue_le`);
  for (const e of editions) {
    ecrire.run(
      id, e.source, e.ref, e.titre, e.auteur ?? '', e.auteurs ?? null, e.auteurBnf ?? null, e.isbn ?? null,
      e.editeur ?? null, e.collection ?? null, e.annee ?? null, e.langue ?? null, e.resume ?? null,
      e.couverture ?? null, e.ecartee ?? null, JSON.stringify({ ...e.infos, serie: e.serie ?? null, tome: e.tome ?? null }), quand,
    );
  }
  const livre = composerLivre(editionsDuLivre(db, id));
  db.prepare(`
    UPDATE livres SET titre = ?, auteur = ?, auteur_bnf = ?, serie = ?, tome = ?, annee = ?,
      resume = ?, resume_source = ?, maj_le = ? WHERE id = ?`).run(
    livre.titre, livre.auteur, livre.auteurBnf, livre.serie, livre.tome, livre.annee,
    livre.resume, livre.resumeSource, quand, id,
  );
  // Une nouvelle adresse d'image : on retentera la couverture qui manquait.
  if (livre.couvertures.some((u) => !avant.has(u))) {
    db.prepare('DELETE FROM couvertures WHERE livre_id = ? AND octets IS NULL').run(id);
  }
  return id;
}

/**
 * Condition SQL « le livre est connu » : au moins une édition d'une source
 * (BnF, Apple, Google). Un livre inconnu n'a qu'une édition « fichier », venue
 * de l'import. S'emploie sur une requête où la table `livres` est visible.
 */
export const SQL_LIVRE_CONNU = `EXISTS (SELECT 1 FROM editions WHERE editions.livre_id = livres.id AND editions.source != 'fichier')`;

export const estConnu = (db, id) => Boolean(db.prepare(`SELECT ${SQL_LIVRE_CONNU} AS connu FROM livres WHERE id = ?`).get(id)?.connu);

/**
 * Les livres de la bibliothèque d'un compte (Déjà lus et Ma liste, livres
 * inconnus compris) qui correspondent à une recherche : chaque mot cherché
 * apparaît dans le titre, l'auteur ou la série, sans égard aux accents ni aux
 * majuscules.
 */
export function deSaBibliotheque(db, compteId, demande) {
  const mots = normaliser(demande).split(' ').filter(Boolean);
  if (!mots.length) return [];
  return db
    .prepare(
      `SELECT * FROM livres WHERE id IN (SELECT livre_id FROM lectures WHERE compte_id = ?
                                       UNION SELECT livre_id FROM envies WHERE compte_id = ?)
       ORDER BY titre`,
    )
    .all(compteId, compteId)
    .filter((l) => {
      const texte = ` ${normaliser([l.titre, l.auteur, l.serie].filter(Boolean).join(' '))} `;
      return mots.every((m) => texte.includes(m));
    });
}

/** La ligne d'un livre, ou undefined. */
export const livreParId = (db, id) => db.prepare('SELECT * FROM livres WHERE id = ?').get(id);

/** Ce que la liste de résultats montre d'un livre. */
export const resumeListe = (l) => ({
  id: l.id,
  titre: l.titre,
  auteur: l.auteur,
  serie: l.serie,
  tome: l.tome,
  annee: l.annee,
  couverture: `/api/livres/${l.id}/couverture`,
});

/**
 * La fiche complète d'un livre. `resume` est le résumé réécrit par Haiku s'il
 * existe, sinon le résumé d'origine nettoyé ; `resumeOrigine` est toujours ce
 * dernier, et `provenance` dit d'où il vient.
 */
export function fiche(db, id) {
  const l = livreParId(db, id);
  if (!l) return null;
  const c = classementDuLivre(db, id);
  return {
    ...resumeListe(l),
    resume: c?.resume ?? l.resume,
    resumeOrigine: l.resume,
    resumeReecrit: Boolean(c?.resume),
    provenance: l.resume_source ? PROVENANCES[l.resume_source] : null,
    // Un livre inconnu ne vient que d'un nom de fichier importé : aucune source ne le connaît.
    connu: estConnu(db, id),
    classement: c && { genre: c.genre, sousGenre: c.sousGenre, chats: c.chats, ton: c.ton, jeunesse: c.jeunesse, par: c.par },
    editions: editionsDuLivre(db, id).filter((e) => e.source !== 'fichier').map((e) => ({
      source: PROVENANCES[e.source],
      editeur: e.editeur,
      annee: e.annee,
      isbn: e.isbn,
      ecartee: e.ecartee,
    })),
  };
}

/** Adresses d'images à essayer, de l'édition gardée la plus récente à la plus ancienne. */
export const adressesCouverture = (db, id) => composerLivre(editionsDuLivre(db, id)).couvertures;

export const couvertureEnregistree = (db, id) => db.prepare('SELECT type, octets FROM couvertures WHERE livre_id = ?').get(id);

export function enregistrerCouverture(db, id, image, quand) {
  db.prepare(
    `INSERT INTO couvertures (livre_id, type, octets, source, cree_le) VALUES (?, ?, ?, ?, ?)
     ON CONFLICT (livre_id) DO UPDATE SET type = excluded.type, octets = excluded.octets,
       source = excluded.source, cree_le = excluded.cree_le`,
  ).run(id, image?.type ?? null, image?.octets ?? null, image?.url ?? null, quand);
}
