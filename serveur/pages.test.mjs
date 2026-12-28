// Pages servies : accueil doux sans cookie, coquille des 4 onglets avec cookie,
// fichiers publics, et rien d'autre.
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { banc } from './banc.mjs';

let b;
beforeEach(() => {
  b = banc();
});

test('sans cookie, une page mène à l’accueil doux qui explique de scanner la carte', async () => {
  for (const chemin of ['/', '/index.html', '/app.js']) {
    const res = await b.requete(chemin);
    assert.equal(res.status, 401, chemin);
    assert.match(res.headers.get('content-type'), /text\/html/, chemin);
    const html = await res.text();
    assert.match(html, /La bibliothèque de Lili/);
    assert.match(html, /scann/i);
  }
});

test('sans cookie, un fichier demandé hors navigation reçoit un 401 sec', async () => {
  const res = await b.requete('/app.js', { accept: '*/*' });
  assert.equal(res.status, 401);
  assert.doesNotMatch(res.headers.get('content-type'), /html/);
});

test('connectée, Lili reçoit l’app avec les 4 onglets, À découvrir en premier et ouvert', async () => {
  const lili = await b.compteConnecte('Lili');
  const res = await b.requete('/', { cookie: lili.cookie });
  assert.equal(res.status, 200);
  const html = await res.text();
  const onglets = [...html.matchAll(/<a[^>]*data-onglet="([^"]+)"[^>]*>/g)].map((m) => m[1]);
  assert.deepEqual(onglets, ['decouvrir', 'nouveautes', 'chercher', 'mes-livres']);
  const rayons = [...html.matchAll(/<a[^>]*data-rayon="([^"]+)"[^>]*>/g)].map((m) => m[1]);
  assert.deepEqual(rayons, ['liste', 'lus', 'liseuse']);
  for (const libelle of ['À découvrir', 'Nouveautés', 'Chercher', 'Mes livres', 'Ma liste', 'Déjà lus', 'Ma liseuse']) assert.ok(html.includes(libelle), libelle);
  assert.match(html, /<a[^>]*data-onglet="decouvrir"[^>]*aria-current="page"/);
});

test('la page de l’app redépose le cookie, ce qui prolonge la session', async () => {
  const lili = await b.compteConnecte('Lili');
  const res = await b.requete('/', { cookie: lili.cookie });
  assert.match(res.headers.get('set-cookie') ?? '', /Max-Age=34560000/);
});

test('la police et le chat sont servis par le serveur lui-même', async () => {
  const css = await (await b.requete('/theme.css', { accept: 'text/css' })).text();
  const polices = [...css.matchAll(/url\((\/polices\/[^)]+\.woff2)\)/g)].map((m) => m[1]);
  assert.ok(polices.length >= 1, 'au moins une police');
  assert.doesNotMatch(css, /fonts\.googleapis|https?:\/\//);
  for (const p of polices) {
    const res = await b.requete(p, { accept: '*/*' });
    assert.equal(res.status, 200, p);
    assert.equal(res.headers.get('content-type'), 'font/woff2');
  }
  const chat = await b.requete('/chat.svg', { accept: 'image/svg+xml' });
  assert.equal(chat.status, 200);
  assert.match(await chat.text(), /<svg/);
});

test('aucune traversée de dossier ni extension inconnue', async () => {
  const lili = await b.compteConnecte('Lili');
  for (const chemin of ['/polices/..%2fapp.js', '/polices/..%5cchat.svg','/../package.json', '/%E0%A4%A', '/polices/']) {
    const res = await b.requete(chemin, { cookie: lili.cookie, accept: '*/*' });
    assert.equal(res.status, 404, chemin);
  }
});
