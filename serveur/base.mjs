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
`;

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
  return db;
}
