// Base SQLite (node:sqlite) : ouverture et schéma. Le schéma est rejoué à
// chaque ouverture (CREATE … IF NOT EXISTS) ; chaque ticket y ajoute ses tables.
import { DatabaseSync } from 'node:sqlite';

export const FICHIER_BASE = 'bibliotheque.db';

const SCHEMA = `
-- Un compte : un prénom et l'empreinte (sha256) de son code secret. La version
-- augmente à chaque régénération du code, ce qui rend caducs les anciens cookies.
CREATE TABLE IF NOT EXISTS comptes (
  id        INTEGER PRIMARY KEY,
  prenom    TEXT    NOT NULL,
  hash_code TEXT    NOT NULL UNIQUE,
  version   INTEGER NOT NULL DEFAULT 1,
  cree_le   TEXT    NOT NULL
);

-- Catalogue partagé entre les comptes. Un livre est une œuvre ; sa fiche est
-- recomposée à partir de toutes ses éditions (voir serveur/livres.mjs).
CREATE TABLE IF NOT EXISTS livres (
  id            INTEGER PRIMARY KEY,
  cle           TEXT    NOT NULL UNIQUE,  -- titre normalisé | auteur normalisé
  titre         TEXT    NOT NULL,
  auteur        TEXT    NOT NULL DEFAULT '',
  auteur_bnf    TEXT,                     -- identifiant BnF de l'auteur (700 $3)
  serie         TEXT,
  tome          INTEGER,
  annee         INTEGER,                  -- première parution connue
  resume        TEXT,                     -- résumé d'origine nettoyé
  resume_source TEXT,                     -- bnf | apple | google
  cree_le       TEXT    NOT NULL,
  maj_le        TEXT    NOT NULL
);

-- Une édition : une notice BnF, un livre Apple Books ou un volume Google Books.
-- « ecartee » dit pourquoi elle n'est pas proposée (audio, gros caractères,
-- club, scolaire, bd, jeunesse) ; elle sert quand même au résumé.
CREATE TABLE IF NOT EXISTS editions (
  id          INTEGER PRIMARY KEY,
  livre_id    INTEGER NOT NULL REFERENCES livres(id) ON DELETE CASCADE,
  source      TEXT    NOT NULL,           -- bnf | apple | google
  ref         TEXT    NOT NULL,           -- ARK, trackId ou id du volume
  titre       TEXT    NOT NULL,
  auteur      TEXT    NOT NULL DEFAULT '',
  auteurs     TEXT,                       -- mention complète (auteur & traducteurs)
  auteur_bnf  TEXT,
  isbn        TEXT,
  editeur     TEXT,
  collection  TEXT,
  annee       INTEGER,
  langue      TEXT,
  resume      TEXT,                       -- tel que reçu
  couverture  TEXT,                       -- adresse de l'image à la source
  ecartee     TEXT,
  infos       TEXT,                       -- JSON : genres, note, nombre de notes…
  vue_le      TEXT    NOT NULL,
  UNIQUE (source, ref)
);
CREATE INDEX IF NOT EXISTS editions_livre ON editions(livre_id);

-- Couvertures téléchargées une fois. Sans image trouvée, une ligne sans octets
-- évite de redemander aux sources ; la couverture est alors dessinée.
CREATE TABLE IF NOT EXISTS couvertures (
  livre_id    INTEGER PRIMARY KEY REFERENCES livres(id) ON DELETE CASCADE,
  type        TEXT,
  octets      BLOB,
  source      TEXT,
  cree_le     TEXT    NOT NULL
);

-- Une envie : un livre de Ma liste d'un compte, avec son statut
-- (a-chercher, telecharge, introuvable ; voir serveur/envies.mjs).
CREATE TABLE IF NOT EXISTS envies (
  compte_id INTEGER NOT NULL REFERENCES comptes(id) ON DELETE CASCADE,
  livre_id  INTEGER NOT NULL REFERENCES livres(id) ON DELETE CASCADE,
  statut    TEXT    NOT NULL,
  ajoute_le TEXT    NOT NULL,
  maj_le    TEXT    NOT NULL,
  PRIMARY KEY (compte_id, livre_id)
);

-- Une lecture : un livre lu par un compte (voir serveur/lectures.mjs). L'avis
-- vaut 'aime', 'bof' ou NULL (non noté).
CREATE TABLE IF NOT EXISTS lectures (
  compte_id INTEGER NOT NULL REFERENCES comptes(id) ON DELETE CASCADE,
  livre_id  INTEGER NOT NULL REFERENCES livres(id) ON DELETE CASCADE,
  avis      TEXT    CHECK (avis IN ('aime', 'bof')),
  mot       TEXT,
  ajoute_le TEXT    NOT NULL,
  maj_le    TEXT    NOT NULL,
  PRIMARY KEY (compte_id, livre_id)
);

-- Ma liseuse : un livre téléchargé sur la liseuse d'un compte, pas encore lu
-- (voir serveur/liseuse.mjs).
CREATE TABLE IF NOT EXISTS liseuse (
  compte_id INTEGER NOT NULL REFERENCES comptes(id) ON DELETE CASCADE,
  livre_id  INTEGER NOT NULL REFERENCES livres(id) ON DELETE CASCADE,
  ajoute_le TEXT    NOT NULL,
  PRIMARY KEY (compte_id, livre_id)
);

-- Classement d'un livre (serveur/classements.mjs). « secours » : deviné sur
-- place (éditeur, collection, genres, mots-clés) ; « haiku » : rendu par Claude
-- Haiku, avec le résumé réécrit. Le résumé d'origine reste dans livres.resume.
CREATE TABLE IF NOT EXISTS classements (
  livre_id    INTEGER PRIMARY KEY REFERENCES livres(id) ON DELETE CASCADE,
  genre       TEXT    NOT NULL,           -- polar | feel-good | saga familiale | romance | autre
  sous_genre  TEXT    NOT NULL,           -- polar régional | cosy | thriller | polar étranger | feel-good | saga familiale | romance | autre
  chats       INTEGER NOT NULL,
  ton         TEXT    NOT NULL,           -- léger | mixte | sombre
  jeunesse    INTEGER NOT NULL,
  resume      TEXT,                       -- résumé réécrit (null : afficher livres.resume)
  resume_lu   TEXT,                       -- résumé d'origine envoyé à Haiku
  par         TEXT    NOT NULL,           -- haiku | secours
  classe_le   TEXT    NOT NULL,
  consigne    INTEGER NOT NULL DEFAULT 1  -- version de la consigne de Haiku (haiku.mjs)
);
CREATE INDEX IF NOT EXISTS classements_sous_genre ON classements(sous_genre);

-- Réserve : les livres candidats aux suggestions, remplie par la collecte
-- (serveur/collecte.mjs). « origine » dit quelle famille de requêtes l'a apporté.
CREATE TABLE IF NOT EXISTS reserve (
  livre_id  INTEGER PRIMARY KEY REFERENCES livres(id) ON DELETE CASCADE,
  origine   TEXT    NOT NULL,
  ajoute_le TEXT    NOT NULL
);

-- État de la collecte : une ligne par requête faite (« auteur:dk hood »…).
-- Une requête faite récemment attend son tour ; une requête en échec n'est
-- pas notée et sera reprise au passage suivant.
CREATE TABLE IF NOT EXISTS collecte (
  cle       TEXT    PRIMARY KEY,
  famille   TEXT    NOT NULL,
  faite_le  TEXT    NOT NULL,
  nb_livres INTEGER NOT NULL
);

-- Tâches planifiées : le dernier jour (de Paris) où chacune a tourné et son
-- bilan (JSON). La collecte nocturne n'y passe qu'une fois par nuit.
CREATE TABLE IF NOT EXISTS taches (
  nom   TEXT PRIMARY KEY,
  jour  TEXT NOT NULL,
  bilan TEXT
);

-- Réaction d'un compte à une suggestion : « ça me tente » ou « pas pour moi »
-- (ce dernier écarte le livre pour toujours).
CREATE TABLE IF NOT EXISTS reactions (
  compte_id INTEGER NOT NULL REFERENCES comptes(id) ON DELETE CASCADE,
  livre_id  INTEGER NOT NULL REFERENCES livres(id) ON DELETE CASCADE,
  reaction  TEXT    NOT NULL CHECK (reaction IN ('tente', 'pas-pour-moi')),
  le        TEXT    NOT NULL,
  PRIMARY KEY (compte_id, livre_id)
);

-- Suggestions tirées pour un compte à une date (jour de Paris). Le rang suit
-- l'ordre du tirage : 1 à 3 pour la série du jour, puis 3 de plus par « Encore ».
CREATE TABLE IF NOT EXISTS suggestions (
  compte_id INTEGER NOT NULL REFERENCES comptes(id) ON DELETE CASCADE,
  jour      TEXT    NOT NULL,
  rang      INTEGER NOT NULL,
  livre_id  INTEGER NOT NULL REFERENCES livres(id) ON DELETE CASCADE,
  critere   TEXT    NOT NULL,
  raison    TEXT    NOT NULL,
  PRIMARY KEY (compte_id, jour, rang)
);
CREATE INDEX IF NOT EXISTS suggestions_livre ON suggestions(compte_id, livre_id);

-- Amorce d'un compte sans lectures : quelques auteurs pour démarrer le profil.
CREATE TABLE IF NOT EXISTS amorces (
  compte_id INTEGER NOT NULL REFERENCES comptes(id) ON DELETE CASCADE,
  auteur    TEXT    NOT NULL,
  PRIMARY KEY (compte_id, auteur)
);

-- Lignes importées par un compte depuis ses noms de fichiers (serveur/import.mjs) :
-- une relance ne refait pas une ligne déjà importée.
CREATE TABLE IF NOT EXISTS imports (
  compte_id  INTEGER NOT NULL REFERENCES comptes(id) ON DELETE CASCADE,
  ligne      TEXT    NOT NULL,
  livre_id   INTEGER NOT NULL REFERENCES livres(id) ON DELETE CASCADE,
  importe_le TEXT    NOT NULL,
  PRIMARY KEY (compte_id, ligne)
);

-- Dernier essai de retrouver un livre importé que les sources ne connaissaient
-- pas (serveur/nouvel-essai.mjs) ; il donne le tour de chaque livre.
CREATE TABLE IF NOT EXISTS essais (
  livre_id  INTEGER PRIMARY KEY REFERENCES livres(id) ON DELETE CASCADE,
  essaye_le TEXT    NOT NULL
);

-- Réponses à la page « Mes auteurs » (serveur/mes-auteurs.mjs), gardées à part
-- des lectures. sorte : livres | genres | ajouts | auteurs ; contenu : JSON.
CREATE TABLE IF NOT EXISTS reponses_auteurs (
  compte_id INTEGER NOT NULL REFERENCES comptes(id) ON DELETE CASCADE,
  sorte     TEXT    NOT NULL,
  cle       TEXT    NOT NULL,
  contenu   TEXT    NOT NULL,
  cree_le   TEXT    NOT NULL,
  maj_le    TEXT    NOT NULL,
  PRIMARY KEY (compte_id, sorte, cle)
);

-- Genres qu'un compte aime ou ne veut pas (serveur/gouts.mjs).
CREATE TABLE IF NOT EXISTS gouts (
  compte_id INTEGER NOT NULL REFERENCES comptes(id) ON DELETE CASCADE,
  genre     TEXT    NOT NULL,
  avis      TEXT    NOT NULL CHECK (avis IN ('oui', 'non')),
  PRIMARY KEY (compte_id, genre)
);

-- Auteurs suivis (serveur/suivis.mjs) ; « cle » est la clé d'auteur.
CREATE TABLE IF NOT EXISTS suivis (
  compte_id INTEGER NOT NULL REFERENCES comptes(id) ON DELETE CASCADE,
  cle       TEXT    NOT NULL,
  auteur    TEXT    NOT NULL,
  depuis    TEXT    NOT NULL,
  PRIMARY KEY (compte_id, cle)
);

-- Dernière visite de l'onglet Nouveautés (serveur/nouveautes.mjs), pour la pastille.
CREATE TABLE IF NOT EXISTS visites_nouveautes (
  compte_id INTEGER PRIMARY KEY REFERENCES comptes(id) ON DELETE CASCADE,
  vue_le    TEXT    NOT NULL
);
`;

/**
 * Une base d'avant Ma liseuse rangeait les livres importés parmi les lectures,
 * « à trier ». Ils n'étaient pas lus : ils passent sur la liseuse, sauf ceux
 * qui portent un avis ou un petit mot. La colonne et les tables de l'écran de
 * tri disparaissent ensuite, donc ce passage n'a lieu qu'une fois.
 */
function migrerLeTri(db) {
  const aTrier = () => db.prepare("SELECT 1 FROM pragma_table_info('lectures') WHERE name = 'a_trier'").get();
  if (!aTrier()) return;
  db.exec('BEGIN IMMEDIATE');
  try {
    // Un autre processus (npm run compte) a pu passer entre-temps.
    if (aTrier()) {
      db.exec(`
        INSERT OR IGNORE INTO liseuse (compte_id, livre_id, ajoute_le)
          SELECT compte_id, livre_id, ajoute_le FROM lectures WHERE a_trier = 1 AND avis IS NULL AND mot IS NULL;
        DELETE FROM lectures WHERE a_trier = 1 AND avis IS NULL AND mot IS NULL;
        ALTER TABLE lectures DROP COLUMN a_trier;
        DROP TABLE IF EXISTS tri_passes;
        DROP TABLE IF EXISTS tri_pauses;
      `);
    }
    db.exec('COMMIT');
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
}

/** Une base d'avant la saga familiale et la romance : ses classements sont de la première consigne. */
function ajouterConsigne(db) {
  if (db.prepare("SELECT 1 FROM pragma_table_info('classements') WHERE name = 'consigne'").get()) return;
  try {
    db.exec('ALTER TABLE classements ADD COLUMN consigne INTEGER NOT NULL DEFAULT 1');
  } catch (e) {
    // Un autre processus vient de l'ajouter.
    if (!/duplicate column/i.test(e.message)) throw e;
  }
}

/**
 * Le statut « trouvé » n'existe plus : ces livres sont « à chercher ». Et un
 * livre « téléchargé » est sur la liseuse. Sans effet une fois fait.
 */
function accorderLesStatuts(db) {
  db.exec(`
    UPDATE envies SET statut = 'a-chercher' WHERE statut = 'trouve';
    INSERT OR IGNORE INTO liseuse (compte_id, livre_id, ajoute_le)
      SELECT compte_id, livre_id, ajoute_le FROM envies e WHERE statut = 'telecharge'
        AND NOT EXISTS (SELECT 1 FROM lectures x WHERE x.compte_id = e.compte_id AND x.livre_id = e.livre_id);
  `);
}

/** @param {string} chemin fichier de la base, ou ':memory:' pour les tests */
export function ouvrirBase(chemin) {
  const db = new DatabaseSync(chemin);
  if (chemin !== ':memory:') {
    // WAL : le serveur et la commande `npm run compte` écrivent en même temps.
    db.exec('PRAGMA journal_mode = WAL');
    db.exec('PRAGMA busy_timeout = 5000');
  }
  db.exec('PRAGMA foreign_keys = ON');
  db.exec(SCHEMA);
  migrerLeTri(db);
  ajouterConsigne(db);
  accorderLesStatuts(db);
  return db;
}
