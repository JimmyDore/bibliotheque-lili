// Ma liseuse : des livres téléchargés, pas lus. Ils ne pèsent pas dans les
// goûts et ne sont pas suggérés, mais l'app dit qu'ils sont déjà là.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { banc } from './banc.mjs';
import { ouvrirBase } from './base.mjs';
import { profilDuCompte } from './profil.mjs';

const LIVRES = [
  { ligne: 'a.mobi', titre: 'Acqua alta', auteur: 'Donna Leon', serie: 'Brunetti', tome: 5 },
  { ligne: 'b.mobi', titre: 'Qui prend la mouche', auteur: 'M.C. Beaton', serie: 'Hamish Macbeth', tome: 1 },
  { ligne: 'c.mobi', titre: 'Mort à la Fenice', auteur: 'Donna Leon', serie: 'Brunetti', tome: 1 },
];

async function bancLiseuse() {
  const b = banc();
  const lili = await b.compteConnecte('Lili');
  const appeler = async (methode, chemin, corps, cookie = lili.cookie) => {
    const res = await b.requete(chemin, { method: methode, cookie, accept: 'application/json', corps });
    return { statut: res.status, corps: await res.json() };
  };
  const ids = {};
  for (const l of LIVRES) ids[l.titre] = (await appeler('PUT', '/api/import/livre', l)).corps.livre.id;
  const titres = async (chemin, cookie) => (await appeler('GET', chemin, undefined, cookie)).corps.livres.map((l) => l.titre);
  return { b, lili, appeler, ids, titres };
}

test('la liseuse range par auteur et dans l’ordre des tomes, à part de Déjà lus et de Ma liste, pour ce seul compte', async () => {
  const { b, titres } = await bancLiseuse();
  assert.deepEqual(await titres('/api/liseuse'), ['Mort à la Fenice', 'Acqua alta', 'Qui prend la mouche']);
  assert.deepEqual(await titres('/api/lus'), []);
  assert.deepEqual(await titres('/api/liste'), []);
  const autre = await b.compteConnecte('Autre');
  assert.deepEqual(await titres('/api/liseuse', autre.cookie), []);
  assert.equal((await b.requete('/api/liseuse', { accept: 'application/json' })).status, 401);
});

test('« Je l’ai lu » sort le livre de la liseuse ; « Plus sur ma liseuse » le retire sans le dire lu', async () => {
  const { appeler, ids, titres } = await bancLiseuse();
  const lu = await appeler('PUT', `/api/lus/${ids['Acqua alta']}`, { avis: 'aime' });
  assert.deepEqual([lu.corps.etat.liseuse, lu.corps.etat.lu.avis], [false, 'aime']);
  const retire = await appeler('DELETE', `/api/liseuse/${ids['Qui prend la mouche']}`);
  assert.deepEqual(retire.corps.etat, { liste: null, lu: null, liseuse: false, reaction: null });
  assert.deepEqual(await titres('/api/liseuse'), ['Mort à la Fenice']);
  assert.deepEqual(await titres('/api/lus'), ['Acqua alta']);
});

test('un livre de la liseuse ajouté à Ma liste y est « téléchargé », et reste sur la liseuse', async () => {
  const { appeler, ids } = await bancLiseuse();
  const { corps } = await appeler('PUT', `/api/liste/${ids['Acqua alta']}`);
  assert.deepEqual([corps.etat.liste.statut, corps.etat.liseuse], ['telecharge', true]);
});

test('« Téléchargé » et la liseuse vont ensemble, dans les deux sens', async () => {
  const { appeler, ids } = await bancLiseuse();
  const id = ids['Acqua alta'];
  const statut = async (s) => (await appeler('PUT', `/api/liste/${id}`, { statut: s })).corps.etat;
  assert.equal((await statut('a-chercher')).liseuse, false);
  assert.equal((await statut('telecharge')).liseuse, true);
  const { etat } = (await appeler('DELETE', `/api/liseuse/${id}`)).corps;
  assert.deepEqual([etat.liseuse, etat.liste.statut], [false, 'a-chercher']);
  // Lu par erreur : « Pas encore lu » le rend à la liseuse.
  await appeler('PUT', `/api/lus/${id}`);
  const rendu = (await appeler('POST', `/api/lus/${id}/pas-encore-lu`)).corps.etat;
  assert.deepEqual([rendu.liseuse, rendu.liste.statut, rendu.lu], [true, 'telecharge', null]);
});

test('une base d’avant : « trouvé » redevient « à chercher », « téléchargé » arrive sur la liseuse', () => {
  const dossier = mkdtempSync(join(tmpdir(), 'statuts-'));
  try {
    const chemin = join(dossier, 'b.db');
    const avant = ouvrirBase(chemin);
    avant.exec(`
      INSERT INTO comptes (id, prenom, hash_code, cree_le) VALUES (1, 'Lili', 'x', '');
      INSERT INTO livres (id, cle, titre, cree_le, maj_le) VALUES (1,'1','a','',''), (2,'2','b','','');
      INSERT INTO envies VALUES (1, 1, 'trouve', '', ''), (1, 2, 'telecharge', '2026-12-26', '');
    `);
    avant.close();
    const db = ouvrirBase(chemin);
    assert.deepEqual(db.prepare('SELECT statut FROM envies ORDER BY livre_id').all().map((l) => l.statut), ['a-chercher', 'telecharge']);
    assert.deepEqual(db.prepare('SELECT livre_id FROM liseuse').all().map((l) => l.livre_id), [2]);
    db.close();
  } finally {
    rmSync(dossier, { recursive: true });
  }
});

test('la liseuse ne dit rien des goûts du compte', async () => {
  const { b, lili } = await bancLiseuse();
  const profil = profilDuCompte(b.db, lili.id);
  assert.equal(profil.amorce, true);
  assert.equal(profil.proportions.size, 0);
});

test('une base d’avant la liseuse : les livres « à trier » sans avis ni mot y passent, une seule fois', () => {
  const dossier = mkdtempSync(join(tmpdir(), 'liseuse-'));
  try {
    const chemin = join(dossier, 'b.db');
    ouvrirBase(chemin).close();
    const ancienne = new DatabaseSync(chemin);
    ancienne.exec(`
      DROP TABLE liseuse;
      ALTER TABLE lectures ADD COLUMN a_trier INTEGER NOT NULL DEFAULT 0;
      CREATE TABLE tri_passes (compte_id INTEGER, livre_id INTEGER REFERENCES livres(id), passe_le TEXT);
      CREATE TABLE tri_pauses (compte_id INTEGER, jour TEXT);
      INSERT INTO comptes (id, prenom, hash_code, cree_le) VALUES (1, 'Lili', 'x', '');
      INSERT INTO livres (id, cle, titre, cree_le, maj_le) VALUES (1,'1','a trier','',''), (2,'2','aime','',''), (3,'3','mot','',''), (4,'4','lu','','');
      INSERT INTO lectures (compte_id, livre_id, avis, mot, a_trier, ajoute_le, maj_le) VALUES
        (1, 1, NULL, NULL, 1, '2026-12-03', ''), (1, 2, 'aime', NULL, 0, '', ''), (1, 3, NULL, 'Prêté', 1, '', ''), (1, 4, NULL, NULL, 0, '', '');
      INSERT INTO tri_passes VALUES (1, 1, '');
    `);
    ancienne.close();
    for (let i = 0; i < 2; i++) {
      const db = ouvrirBase(chemin);
      assert.deepEqual(db.prepare('SELECT livre_id AS id, ajoute_le AS le FROM liseuse').all().map((l) => ({ ...l })), [{ id: 1, le: '2026-12-03' }]);
      assert.deepEqual(db.prepare('SELECT livre_id AS id FROM lectures ORDER BY id').all().map((l) => l.id), [2, 3, 4]);
      assert.equal(db.prepare("SELECT count(*) AS n FROM sqlite_master WHERE name LIKE 'tri_%'").get().n, 0);
      db.close();
    }
  } finally {
    rmSync(dossier, { recursive: true });
  }
});
