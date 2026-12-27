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

/** Le livre du catalogue où ranger un groupe d'éditions : même clé, ou une de ses éditions déjà connue. */
function livreDuGroupe(db, { cle, editions }) {
  const parRef = db.prepare('SELECT livre_id FROM editions WHERE source = ? AND ref = ?');
  return (
    db.prepare('SELECT id FROM livres WHERE cle = ?').get(cle)?.id ??
    editions.map((e) => parRef.get(e.source, e.ref)?.livre_id).find(Boolean)
  );
}

function rangerGroupe(db, { cle, editions }, quand) {
  let id = livreDuGroupe(db, { cle, editions });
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

// Le plus récent des deux avis (ou statuts) l'emporte ; deux petits mots
// différents sont gardés.
const FUSION_LECTURES = `
  avis = CASE WHEN lectures.avis IS NULL OR (excluded.avis IS NOT NULL AND excluded.maj_le > lectures.maj_le)
              THEN excluded.avis ELSE lectures.avis END,
  mot = CASE WHEN lectures.mot IS NULL OR lectures.mot = excluded.mot THEN excluded.mot
             WHEN excluded.mot IS NULL THEN lectures.mot
             ELSE lectures.mot || char(10) || excluded.mot END,
  ajoute_le = min(lectures.ajoute_le, excluded.ajoute_le),
  maj_le = max(lectures.maj_le, excluded.maj_le)`;

/**
 * Toutes les tables qui pointent vers un livre, et ce que devient leur ligne
 * quand il est fusionné dans un autre : `deplacer` (aucun conflit possible),
 * `fusion` (les colonnes, et que faire si le compte a déjà une ligne pour
 * l'autre livre), ou null (ce que l'autre livre a déjà ou refera : perdu).
 */
export const TABLES_DU_LIVRE = {
  editions: 'deplacer',
  imports: 'deplacer',
  suggestions: 'deplacer',
  lectures: { colonnes: 'avis, mot, ajoute_le, maj_le', fusion: FUSION_LECTURES },
  envies: {
    colonnes: 'statut, ajoute_le, maj_le',
    fusion: `statut = CASE WHEN excluded.maj_le > envies.maj_le THEN excluded.statut ELSE envies.statut END,
      ajoute_le = min(envies.ajoute_le, excluded.ajoute_le), maj_le = max(envies.maj_le, excluded.maj_le)`,
  },
  reactions: {
    colonnes: 'reaction, le',
    fusion: `reaction = CASE WHEN excluded.le > reactions.le THEN excluded.reaction ELSE reactions.reaction END,
      le = max(reactions.le, excluded.le)`,
  },
  liseuse: { colonnes: 'ajoute_le', fusion: 'ajoute_le = min(liseuse.ajoute_le, excluded.ajoute_le)' },
  couvertures: null,
  classements: null,
  reserve: null,
  essais: null,
};

/** Fusionne un livre dans un autre : tout ce que les comptes en ont dit suit, puis il disparaît. */
function fusionnerLivres(db, id, dans) {
  for (const [table, regle] of Object.entries(TABLES_DU_LIVRE)) {
    if (regle === 'deplacer') db.prepare(`UPDATE ${table} SET livre_id = ? WHERE livre_id = ?`).run(dans, id);
    else if (regle) {
      db.prepare(
        `INSERT INTO ${table} (compte_id, livre_id, ${regle.colonnes})
         SELECT compte_id, ?, ${regle.colonnes} FROM ${table} WHERE livre_id = ?
         ON CONFLICT (compte_id, livre_id) DO UPDATE SET ${regle.fusion}`,
      ).run(dans, id);
    }
  }
  // Lu sous l'un des deux noms : il n'est plus à lire sur la liseuse.
  db.prepare('DELETE FROM liseuse WHERE livre_id = ? AND compte_id IN (SELECT compte_id FROM lectures WHERE livre_id = ?)').run(dans, dans);
  db.prepare('DELETE FROM livres WHERE id = ?').run(id);
}

/**
 * Rattache à un livre inconnu le groupe d'éditions qu'une source en donne.
 * Le livre garde son id et prend la clé du groupe, pour que les recherches
 * suivantes le retrouvent ; si le catalogue a déjà un livre pour ce groupe,
 * l'inconnu y est fusionné. Rend l'id du livre, ou null (rien n'est touché)
 * si le livre a disparu ou est devenu connu entre-temps.
 */
export function rattacherSource(db, id, groupe, maintenant) {
  return enTransaction(db, () => {
    if (!livreParId(db, id) || estConnu(db, id)) return null;
    const existant = livreDuGroupe(db, groupe);
    if (!existant) db.prepare('UPDATE livres SET cle = ? WHERE id = ?').run(groupe.cle, id);
    else if (existant !== id) fusionnerLivres(db, id, existant);
    const [livre] = rangerLivres(db, [groupe], maintenant);
    return livre.id;
  });
}

/**
 * Condition SQL « le livre est connu » : au moins une édition d'une source
 * (BnF, Apple, Google). Un livre inconnu n'a qu'une édition « fichier », venue
 * de l'import. S'emploie sur une requête où la table `livres` est visible.
 */
export const SQL_LIVRE_CONNU = `EXISTS (SELECT 1 FROM editions WHERE editions.livre_id = livres.id AND editions.source != 'fichier')`;

export const estConnu = (db, id) => Boolean(db.prepare(`SELECT ${SQL_LIVRE_CONNU} AS connu FROM livres WHERE id = ?`).get(id)?.connu);

/**
 * Les livres de la bibliothèque d'un compte (Déjà lus, Ma liste et la
 * liseuse, livres inconnus compris) qui correspondent à une recherche : chaque mot cherché
 * apparaît dans le titre, l'auteur ou la série, sans égard aux accents ni aux
 * majuscules.
 */
export function deSaBibliotheque(db, compteId, demande) {
  const mots = normaliser(demande).split(' ').filter(Boolean);
  if (!mots.length) return [];
  return db
    .prepare(
      `SELECT * FROM livres WHERE id IN (SELECT livre_id FROM lectures WHERE compte_id = ?
                                       UNION SELECT livre_id FROM envies WHERE compte_id = ?
                                       UNION SELECT livre_id FROM liseuse WHERE compte_id = ?)
       ORDER BY titre`,
    )
    .all(compteId, compteId, compteId)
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
