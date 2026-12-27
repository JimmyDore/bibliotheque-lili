// La page « Mes auteurs » : lien personnel, livres préparés par compte,
// réponses gardées à part des lectures.
import { test, beforeEach, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { banc } from './banc.mjs';
import { executer } from './compte.mjs';

const AUTEURS = [{ id: 'bussi', nom: 'Michel Bussi', n: 1, livres: [{ id: 'bussi--nympheas-noirs', t: 'Nymphéas noirs', c: 0 }] }];
let dossier, b, lili, autre;

before(async () => {
  dossier = await mkdtemp(join(tmpdir(), 'mes-auteurs-'));
  await mkdir(join(dossier, '1'));
  await writeFile(join(dossier, '1', 'livres.json'), JSON.stringify(AUTEURS));
  await writeFile(join(dossier, '1', 'bussi.jpg'), 'jpeg');
});
after(() => rm(dossier, { recursive: true }));
beforeEach(async () => {
  b = banc({ app: { dossierMesAuteurs: dossier } });
  lili = await b.compteConnecte('Lili');
  autre = await b.compteConnecte('Autre');
});

const appel = (chemin, options = {}) => b.requete(`/api/mes-auteurs${chemin}`, { cookie: lili.cookie, accept: 'application/json', ...options });
const garder = (chemin, corps, options) => appel(`/reponses/${chemin}`, { method: 'PUT', corps, ...options });
const reponses = async () => (await (await appel('')).json()).reponses;

test('le lien personnel connecte et ouvre la page, sans le code dans l’adresse', async () => {
  const res = await b.requete(`/c/${lili.code}/mes-auteurs`);
  assert.equal(res.status, 302);
  assert.equal(res.headers.get('location'), '/mes-auteurs');
  const page = await b.requete('/mes-auteurs', { cookie: res.headers.get('set-cookie').split(';')[0] });
  assert.equal(page.status, 200);
  assert.match(await page.text(), /Mes auteurs/);
  assert.equal((await b.requete('/c/mauvais/mes-auteurs')).status, 404);
});

test('sans cookie, ni page ni données', async () => {
  assert.equal((await b.requete('/mes-auteurs')).status, 401);
  for (const chemin of ['', '/couvertures/bussi']) assert.equal((await appel(chemin, { cookie: undefined })).status, 401);
  assert.equal((await garder('livres/bussi--nympheas-noirs', { choix: 'aime' }, { cookie: undefined })).status, 401);
});

test('les livres ne se montrent qu’au compte pour qui ils sont préparés', async () => {
  assert.deepEqual((await (await appel('')).json()).auteurs, AUTEURS);
  assert.equal((await appel('/couvertures/bussi')).headers.get('content-type'), 'image/jpeg');
  assert.equal((await appel('', { cookie: autre.cookie })).status, 404);
  assert.equal((await appel('/couvertures/bussi', { cookie: autre.cookie })).status, 404);
  assert.equal((await garder('livres/bussi--nympheas-noirs', { choix: 'aime' }, { cookie: autre.cookie })).status, 404);
  assert.equal((await appel('/couvertures/..%2Flivres')).status, 404);
});

test('chaque réponse est gardée, changée ou retirée, sans toucher aux lectures ni à la liste', async () => {
  assert.equal((await garder('livres/bussi--nympheas-noirs', { choix: 'aime' })).status, 200);
  assert.equal((await garder('livres/bussi--nympheas-noirs', { choix: 'liste' })).status, 200);
  await garder('genres/saga-familiale', { choix: 'oui' });
  await garder('ajouts/a1', { titre: ' Un livre ', auteur: 'bussi', choix: 'lu' });
  await garder('auteurs/b1', { nom: 'Mélissa Da Costa' });
  const attendu = {
    livres: { 'bussi--nympheas-noirs': { choix: 'liste' } },
    genres: { 'saga-familiale': { choix: 'oui' } },
    ajouts: { a1: { titre: 'Un livre', auteur: 'bussi', choix: 'lu' } },
    auteurs: { b1: { nom: 'Mélissa Da Costa' } },
  };
  assert.deepEqual(await reponses(), attendu);
  const sortie = [];
  assert.equal(executer(['reponses', '1'], { db: b.db, urlBase: '', sortie: (l) => sortie.push(l) }), 0);
  assert.deepEqual(JSON.parse(sortie.join('\n')), attendu);
  assert.equal((await appel('/reponses/ajouts/a1', { method: 'DELETE' })).status, 200);
  assert.deepEqual((await reponses()).ajouts, {});
  for (const table of ['lectures', 'envies']) assert.equal(b.db.prepare(`SELECT count(*) AS n FROM ${table}`).get().n, 0, table);
});

test('une réponse invalide est refusée', async () => {
  const mauvaises = [
    ['livres/inconnu', { choix: 'aime' }],
    ['livres/bussi--nympheas-noirs', { choix: 'oui' }],
    ['livres/bussi--nympheas-noirs', null],
    ['genres/cuisine', { choix: 'oui' }],
    ['ajouts/a1', { titre: ' ', auteur: 'bussi', choix: 'lu' }],
    ['ajouts/a1', { titre: 'x'.repeat(201), auteur: 'bussi', choix: 'lu' }],
    ['auteurs/b1', { nom: 3 }],
    ['autre/b1', { choix: 'aime' }],
  ];
  for (const [chemin, corps] of mauvaises) assert.equal((await garder(chemin, corps)).status, 400, chemin);
  assert.deepEqual(await reponses(), { livres: {}, genres: {}, ajouts: {}, auteurs: {} });
});
