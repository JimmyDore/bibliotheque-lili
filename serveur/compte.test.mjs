// La commande des comptes (npm run compte -- …), appelée comme en ligne de
// commande, puis vérifiée par le serveur en mémoire sur la même base.
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { banc } from './banc.mjs';
import { executer } from './compte.mjs';
import { rejouer } from './enregistrements/rejouer.mjs';

let b, sortie, erreur;
const lancer = (...args) => executer(args, { db: b.db, urlBase: 'https://library.example/', sortie: (l) => sortie.push(l), erreur: (l) => erreur.push(l) });
const urlDe = (lignes) => lignes.join('\n').match(/https:\/\/library\.example\/c\/([a-z2-7]+)/);

beforeEach(() => {
  b = banc();
  sortie = [];
  erreur = [];
});

test('creer affiche une URL /c/<code> qui connecte le compte', async () => {
  assert.equal(lancer('creer', 'Lili'), 0);
  const trouvee = urlDe(sortie);
  assert.ok(trouvee, sortie.join('\n'));
  const cookie = await b.connecter(trouvee[1]);
  const moi = await (await b.requete('/api/moi', { cookie, accept: 'application/json' })).json();
  assert.equal(moi.prenom, 'Lili');
});

test('la base ne garde pas le code en clair', () => {
  lancer('creer', 'Lili');
  const code = urlDe(sortie)[1];
  const lignes = b.db.prepare('SELECT * FROM comptes').all();
  assert.ok(!JSON.stringify(lignes).includes(code));
});

test('liste montre les comptes avec leur version, sans leur code', () => {
  lancer('creer', 'Lili');
  lancer('creer', 'Jimmy');
  const code = urlDe(sortie)[1];
  sortie = [];
  assert.equal(lancer('liste'), 0);
  const texte = sortie.join('\n');
  assert.match(texte, /1\s+Lili.*version 1/);
  assert.match(texte, /2\s+Jimmy.*version 1/);
  assert.ok(!texte.includes(code));
});

test('regenerer donne un nouveau lien, augmente la version et coupe l’ancien cookie', async () => {
  lancer('creer', 'Lili');
  const ancien = urlDe(sortie)[1];
  const cookie = await b.connecter(ancien);
  sortie = [];
  assert.equal(lancer('regenerer', '1'), 0);
  const nouveau = urlDe(sortie)[1];
  assert.notEqual(nouveau, ancien);
  assert.equal((await b.requete('/api/moi', { cookie, accept: 'application/json' })).status, 401);
  assert.equal((await b.requete(`/c/${ancien}`)).status, 404);
  await b.connecter(nouveau);
  sortie = [];
  lancer('liste');
  assert.match(sortie.join('\n'), /Lili.*version 2/);
});

test('mauvais usage, prénom invalide ou compte inconnu : code de sortie non nul et message', () => {
  assert.equal(lancer(), 2);
  assert.equal(lancer('creer'), 2);
  assert.equal(lancer('regenerer', 'abc'), 2);
  assert.equal(lancer('creer', '<script>'), 1);
  assert.equal(lancer('regenerer', '42'), 1);
  assert.ok(erreur.length >= 5);
});

test('amorce règle les auteurs de départ d’un compte sans lectures : la collecte part d’eux', async () => {
  b = banc({ fetch: rejouer('auteur-donna-leon') });
  lancer('creer', 'Lili');
  const cookie = await b.connecter(urlDe(sortie)[1]);
  const { id } = await (await b.requete('/api/moi', { cookie, accept: 'application/json' })).json();
  assert.equal(lancer('amorce', String(id), 'Donna Leon'), 0);
  assert.deepEqual((await b.app.collecte()).faites, ['Donna Leon']);
  const { suggestions } = await (await b.requete('/api/suggestions', { cookie, accept: 'application/json' })).json();
  assert.deepEqual(suggestions.map((s) => s.auteur), ['Donna Leon']);
  assert.equal(lancer('amorce', 'abc'), 2);
  assert.equal(lancer('amorce', '999', 'Donna Leon'), 1);
});
