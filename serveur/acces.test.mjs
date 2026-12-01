// Accès : comptes, cookie, page d'accueil douce, non-indexation.
// Seam : de vraies requêtes HTTP sur le serveur démarré en mémoire.
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { banc } from './banc.mjs';
import { regenererCode } from './comptes.mjs';

let b;
beforeEach(() => {
  b = banc();
});

test('la route de santé répond sans authentification', async () => {
  const res = await b.requete('/health', { accept: 'application/json' });
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { ok: true });
});

test('/c/<code> dépose un cookie signé de 400 jours et redirige vers l’accueil sans le code', async () => {
  const { code } = b.creerCompte('Lili');
  const res = await b.requete(`/c/${code}`);
  assert.equal(res.status, 302);
  assert.equal(res.headers.get('location'), '/');
  const cookie = res.headers.get('set-cookie');
  assert.match(cookie, /HttpOnly/i);
  assert.match(cookie, /;\s*Secure/i);
  assert.match(cookie, /SameSite=Lax/i);
  assert.match(cookie, /Path=\//);
  assert.equal(Number(cookie.match(/Max-Age=(\d+)/)[1]), 400 * 24 * 3600);
  assert.ok(!cookie.includes(code), 'le code ne doit jamais figurer dans le cookie');
});

test('avec le cookie, l’API reconnaît le compte', async () => {
  const lili = await b.compteConnecte('Lili');
  const res = await b.requete('/api/moi', { cookie: lili.cookie, accept: 'application/json' });
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { id: lili.id, prenom: 'Lili' });
});

test('sans cookie, l’API répond 401', async () => {
  const res = await b.requete('/api/moi', { accept: 'application/json' });
  assert.equal(res.status, 401);
  assert.ok((await res.json()).erreur);
});

test('un mauvais code est refusé sans cookie, avec une page douce', async () => {
  b.creerCompte('Lili');
  const res = await b.requete('/c/pasleboncode');
  assert.equal(res.status, 404);
  assert.equal(res.headers.get('set-cookie'), null);
  assert.match(res.headers.get('content-type'), /text\/html/);
});

test('les échecs répétés depuis une même IP sont limités, puis la limite retombe', async () => {
  const { code } = b.creerCompte('Lili');
  const ip = '198.51.100.9';
  let statuts = [];
  for (let i = 0; i < 12; i++) statuts.push((await b.requete(`/c/mauvais${i}`, { ip })).status);
  assert.ok(statuts.slice(0, 10).every((s) => s === 404), `premiers essais : ${statuts}`);
  assert.equal(statuts.at(-1), 429);
  // Même le bon code est bloqué depuis cette IP pendant la fenêtre…
  assert.equal((await b.requete(`/c/${code}`, { ip })).status, 429);
  // … mais pas depuis une autre IP.
  assert.equal((await b.requete(`/c/${code}`, { ip: '198.51.100.10' })).status, 302);
  // Un quart d'heure plus tard, la limite retombe.
  b.avancer(15 * 60 * 1000);
  assert.equal((await b.requete(`/c/${code}`, { ip })).status, 302);
});

test('un bon code ne compte pas dans la limite', async () => {
  const { code } = b.creerCompte('Lili');
  const ip = '198.51.100.11';
  for (let i = 0; i < 30; i++) assert.equal((await b.requete(`/c/${code}`, { ip })).status, 302);
});

test('régénérer le code invalide l’ancien code et les anciens cookies', async () => {
  const lili = await b.compteConnecte('Lili');
  const { code: nouveau } = regenererCode(b.db, lili.id);
  assert.equal((await b.requete('/api/moi', { cookie: lili.cookie, accept: 'application/json' })).status, 401);
  assert.equal((await b.requete(`/c/${lili.code}`)).status, 404);
  const cookie = await b.connecter(nouveau);
  assert.equal((await b.requete('/api/moi', { cookie, accept: 'application/json' })).status, 200);
});

test('toutes les réponses portent X-Robots-Tag: noindex, nofollow', async () => {
  const lili = await b.compteConnecte('Lili');
  const reponses = await Promise.all([
    b.requete('/health'),
    b.requete('/robots.txt'),
    b.requete('/'),
    b.requete('/', { cookie: lili.cookie }),
    b.requete('/api/moi', { accept: 'application/json' }),
    b.requete('/api/moi', { cookie: lili.cookie, accept: 'application/json' }),
    b.requete(`/c/${lili.code}`),
    b.requete('/c/mauvais'),
    b.requete('/nexiste-pas.html', { cookie: lili.cookie }),
  ]);
  for (const res of reponses) assert.equal(res.headers.get('x-robots-tag'), 'noindex, nofollow', res.url);
});

test('robots.txt bloque tout', async () => {
  const res = await b.requete('/robots.txt', { accept: 'text/plain' });
  assert.equal(res.status, 200);
  assert.match(await res.text(), /User-agent: \*\s+Disallow: \/\s*$/);
});

test('un cookie falsifié est refusé', async () => {
  const lili = await b.compteConnecte('Lili');
  const [nom, valeur] = lili.cookie.split('=');
  const [charge] = valeur.split('.');
  const faux = `${nom}=${charge}.${'A'.repeat(43)}`;
  const res = await b.requete('/api/moi', { cookie: faux, accept: 'application/json' });
  assert.equal(res.status, 401);
});
