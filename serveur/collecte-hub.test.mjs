// La collecte nocturne prévient le Hub (hub.jimmydore.fr) : un ping au début
// de la nuit, puis son code de sortie, comme `hub-run` pour les crons du
// serveur. Le Hub alerte si la nuit échoue ou si elle ne se montre pas.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { banc } from './banc.mjs';
import { rejouer } from './enregistrements/rejouer.mjs';
import { ouvrirBase } from './base.mjs';
import { creerCollecteNocturne } from './collecte-nocturne.mjs';

const HUB = 'https://hub.example.test';
const JETON = 'jeton-de-test-du-hub';

/** Un fetch qui rejoue les sources et note les pings au Hub ; `hub.repondre` règle sa réponse. */
function sourcesEtHub(...enregistrements) {
  const sources = rejouer(...enregistrements);
  const hub = { pings: [], repondre: () => new Response('OK') };
  const panne = { source: null };
  const fetch = async (url, init = {}) => {
    if (String(url).startsWith(HUB)) {
      hub.pings.push({
        chemin: String(url).slice(HUB.length),
        methode: init.method,
        autorisation: new Headers(init.headers).get('authorization'),
        corps: String(init.body ?? ''),
      });
      return hub.repondre();
    }
    if (panne.source && String(url).includes(panne.source)) throw new Error(`${panne.source} en panne`);
    return sources(url, init);
  };
  return Object.assign(fetch, { hub, panne });
}

async function bancNuit({ fetch, app = {} }) {
  const b = banc({ fetch, app: { cleGoogle: 'cle-google-de-test', famillesCollecte: ['auteurs-lus'], urlHub: HUB, jetonHub: JETON, ...app } });
  const lili = await b.compteConnecte('Lili');
  const appeler = (chemin, init = {}) => b.requete(chemin, { cookie: lili.cookie, accept: 'application/json', ...init });
  const { livres } = await (await appeler(`/api/chercher?${new URLSearchParams({ auteur: 'M.C. Beaton' })}`)).json();
  await appeler(`/api/lus/${livres[0].id}`, { method: 'PUT', corps: { avis: 'aime' } });
  return b;
}

test('une nuit réussie pingue le Hub : début, puis 0, avec un bilan court et sans nom d’auteur', async () => {
  const fetch = sourcesEtHub('auteur-mc-beaton');
  const b = await bancNuit({ fetch });

  b.regler('2026-12-13T02:29:00Z');
  await b.app.collecteNocturne.passer();
  assert.deepEqual(fetch.hub.pings, [], 'pas de ping avant l’heure');

  b.regler('2026-12-13T02:30:00Z');
  const bilan = await b.app.collecteNocturne.passer();
  assert.equal(bilan.arret, null);
  assert.deepEqual(
    fetch.hub.pings.map((p) => [p.methode, p.chemin]),
    [
      ['POST', '/api/ping/library-collecte/start'],
      ['POST', '/api/ping/library-collecte/0'],
    ],
  );
  for (const p of fetch.hub.pings) assert.equal(p.autorisation, `Bearer ${JETON}`);
  const fin = fetch.hub.pings[1].corps;
  assert.match(fin, /1 requête/);
  assert.match(fin, new RegExp(`${bilan.nouveaux} livres`));
  assert.doesNotMatch(fin, /Beaton/, 'aucun nom d’auteur lu par Lili ne part au Hub');

  // Une seule fois par nuit : pas de nouveau ping à 3 h 31.
  b.regler('2026-12-13T02:31:00Z');
  await b.app.collecteNocturne.passer();
  assert.equal(fetch.hub.pings.length, 2);
});

test('une source en panne finit la nuit en échec pour le Hub : code 1 et la source en cause', async () => {
  const fetch = sourcesEtHub('auteur-mc-beaton');
  const b = await bancNuit({ fetch });
  fetch.panne.source = 'itunes.apple.com';

  b.regler('2026-12-13T02:30:00Z');
  const bilan = await b.app.collecteNocturne.passer();
  assert.deepEqual(bilan.arret?.sources, ['apple']);
  assert.deepEqual(
    fetch.hub.pings.map((p) => p.chemin),
    ['/api/ping/library-collecte/start', '/api/ping/library-collecte/1'],
  );
  assert.match(fetch.hub.pings[1].corps, /apple/);
  assert.doesNotMatch(fetch.hub.pings[1].corps, /Beaton/);
});

test('une exception pendant la nuit finit en échec pour le Hub, sans jamais lever', async () => {
  const db = ouvrirBase(':memory:');
  const pings = [];
  const fetch = async (url, init) => {
    pings.push({ url: String(url), corps: String(init.body ?? '') });
    return new Response('OK');
  };
  const journal = [];
  const nuit = creerCollecteNocturne({
    db,
    collecte: async () => {
      throw new Error('base verrouillée ?key=secret123&x=1');
    },
    maintenant: () => new Date('2026-12-13T02:30:00Z'),
    hub: { url: HUB, jeton: JETON, fetch },
    journal: (m) => journal.push(m),
  });
  assert.equal(await nuit.passer(), null);
  assert.deepEqual(
    pings.map((p) => p.url),
    [`${HUB}/api/ping/library-collecte/start`, `${HUB}/api/ping/library-collecte/2`],
  );
  assert.match(pings[1].corps, /base verrouillée/);
  assert.doesNotMatch(pings[1].corps, /secret123/, 'une clé dans une adresse ne part pas au Hub');
  assert.ok(journal.some((m) => m.includes('en échec')));
});

test('le Hub en panne ou injoignable ne casse jamais la collecte, et le dit une fois au journal', async () => {
  for (const repondre of [
    () => new Response('boom', { status: 503 }),
    () => {
      throw new Error('getaddrinfo ENOTFOUND');
    },
  ]) {
    const fetch = sourcesEtHub('auteur-mc-beaton');
    fetch.hub.repondre = repondre;
    const b = await bancNuit({ fetch });
    b.regler('2026-12-13T02:30:00Z');
    const bilan = await b.app.collecteNocturne.passer();
    assert.deepEqual(bilan.faites, ['M.C. Beaton'], 'la collecte a fait sa nuit');
    assert.ok(bilan.nouveaux > 30);
    assert.ok(fetch.hub.pings.length >= 2, 'le ping de fin est tenté malgré l’échec du début');
    assert.equal(b.journal.filter((m) => m.includes('Hub')).length, 1, b.journal.join('\n'));
  }
});

test('sans jeton du Hub, aucun ping ne part', async () => {
  const fetch = sourcesEtHub('auteur-mc-beaton');
  const b = await bancNuit({ fetch, app: { jetonHub: null } });
  b.regler('2026-12-13T02:30:00Z');
  const bilan = await b.app.collecteNocturne.passer();
  assert.deepEqual(bilan.faites, ['M.C. Beaton']);
  assert.deepEqual(fetch.hub.pings, []);
});

test('le passage de la nuit se lance aussi à la main, en pleine journée, et pingue le Hub', async () => {
  const fetch = sourcesEtHub('auteur-mc-beaton');
  const b = await bancNuit({ fetch });
  b.regler('2026-12-13T13:00:00Z');
  assert.equal(await b.app.collecteNocturne.passer(), null, 'pas tout seul en journée');
  const bilan = await b.app.collecteNocturne.passer({ aLaMain: true });
  assert.deepEqual(bilan.faites, ['M.C. Beaton']);
  assert.deepEqual(
    fetch.hub.pings.map((p) => p.chemin),
    ['/api/ping/library-collecte/start', '/api/ping/library-collecte/0'],
  );
  // La nuit suivante passe quand même à son heure.
  b.regler('2026-12-14T02:30:00Z');
  assert.ok(await b.app.collecteNocturne.passer());
});
