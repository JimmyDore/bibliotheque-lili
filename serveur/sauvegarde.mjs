// Snapshot cohérent de la base, même pendant que le serveur tourne.
//
//   node serveur/sauvegarde.mjs <destination>
//   docker exec library-web node serveur/sauvegarde.mjs /data/snapshot.db
//
// VACUUM INTO écrit une copie autonome (sans -wal), vérifiée par
// integrity_check, puis renommée atomiquement à la destination.
// Code de sortie : 0 OK, 1 échec, 2 mauvais usage.
import { existsSync, mkdirSync, renameSync, rmSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { FICHIER_BASE } from './base.mjs';

/** @returns {string} résumé : nombre de lignes par table */
export function sauvegarder(source, destination) {
  const src = resolve(source);
  const dest = resolve(destination);
  if (!existsSync(src)) throw new Error(`Base introuvable : ${src}`);
  if (src === dest) throw new Error('La destination doit être différente de la base.');
  mkdirSync(dirname(dest), { recursive: true });
  const tmp = `${dest}.tmp-${process.pid}`;
  rmSync(tmp, { force: true });
  try {
    const db = new DatabaseSync(src, { readOnly: true });
    try {
      db.prepare('VACUUM INTO ?').run(tmp);
    } finally {
      db.close();
    }
    const copie = new DatabaseSync(tmp);
    let resume;
    try {
      const integrite = copie.prepare('PRAGMA integrity_check').get().integrity_check;
      if (integrite !== 'ok') throw new Error(`integrity_check : ${integrite}`);
      const tables = copie
        .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name")
        .all()
        .map((t) => t.name);
      resume = tables
        .map((t) => `${t}: ${copie.prepare(`SELECT COUNT(*) AS n FROM "${t.replaceAll('"', '""')}"`).get().n}`)
        .join(', ');
    } finally {
      copie.close();
    }
    renameSync(tmp, dest);
    return resume;
  } catch (e) {
    rmSync(tmp, { force: true });
    throw e;
  }
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const destination = process.argv[2];
  if (!destination) {
    console.error('Usage : node serveur/sauvegarde.mjs <fichier de destination>');
    process.exit(2);
  }
  const source = join(process.env.DATA_DIR?.trim() || './donnees', FICHIER_BASE);
  try {
    const resume = sauvegarder(source, destination);
    console.log(`[sauvegarde] OK : ${resolve(destination)} (${statSync(destination).size} octets, ${resume})`);
  } catch (e) {
    console.error(`[sauvegarde] Échec : ${e instanceof Error ? e.message : e}`);
    process.exit(1);
  }
}
