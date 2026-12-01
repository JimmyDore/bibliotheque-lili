import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, existsSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { ouvrirBase, FICHIER_BASE } from './base.mjs';
import { creerCompte } from './comptes.mjs';
import { sauvegarder } from './sauvegarde.mjs';

test('le snapshot est une base autonome et complète, même base ouverte', (t) => {
  const dossier = mkdtempSync(join(tmpdir(), 'lili-sauvegarde-'));
  t.after(() => rmSync(dossier, { recursive: true, force: true }));
  const source = join(dossier, FICHIER_BASE);
  const db = ouvrirBase(source); // reste ouverte, en WAL, comme le serveur
  creerCompte(db, { prenom: 'Lili' });
  creerCompte(db, { prenom: 'Jimmy' });

  const destination = join(dossier, 'snapshot.db');
  const resume = sauvegarder(source, destination);
  assert.match(resume, /comptes: 2/);
  assert.ok(!existsSync(`${destination}-wal`));
  assert.deepEqual(readdirSync(dossier).filter((f) => f.includes('.tmp-')), []);

  const copie = new DatabaseSync(destination, { readOnly: true });
  assert.equal(copie.prepare('SELECT COUNT(*) AS n FROM comptes').get().n, 2);
  copie.close();
  db.close();
});

test('base absente ou destination identique : échec', (t) => {
  const dossier = mkdtempSync(join(tmpdir(), 'lili-sauvegarde-'));
  t.after(() => rmSync(dossier, { recursive: true, force: true }));
  const source = join(dossier, FICHIER_BASE);
  assert.throws(() => sauvegarder(source, join(dossier, 'x.db')), /introuvable/i);
  ouvrirBase(source).close();
  assert.throws(() => sauvegarder(source, source), /différente/i);
});
