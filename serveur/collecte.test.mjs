// Collecte de la réserve, par son déclencheur (app.collecte, celui de la
// commande `npm run collecte` et de la planification nocturne). Les sources
// sont rejouées depuis les enregistrements.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { banc } from './banc.mjs';
import { rejouer } from './enregistrements/rejouer.mjs';

const ENREGISTREMENTS = ['auteur-mc-beaton', 'auteur-donna-leon', 'auteur-jean-luc-bannalec'];

/** Lili a aimé deux Beaton, lu un Leon et mis « bof » à un Bannalec. */
async function bancCollecte({ fetch = rejouer(...ENREGISTREMENTS), cleGoogle = 'cle-google-de-test' } = {}) {
  // Seule la famille « auteurs lus » : les autres ont leurs tests (collecte-nocturne.test.mjs).
  const b = banc({ fetch, app: { cleGoogle, famillesCollecte: ['auteurs-lus'] } });
  const lili = await b.compteConnecte('Lili');
  const appeler = (chemin, init = {}) => b.requete(chemin, { cookie: lili.cookie, accept: 'application/json', ...init });
  const livresDe = async (auteur) => (await (await appeler(`/api/chercher?${new URLSearchParams({ auteur })}`)).json()).livres;
  const lu = (id, avis) => appeler(`/api/lus/${id}`, { method: 'PUT', corps: avis ? { avis } : undefined });
  const [leon] = await livresDe('Donna Leon');
  const [bannalec] = await livresDe('Jean-Luc Bannalec');
  const [beaton1, beaton2] = await livresDe('M.C. Beaton');
  await lu(leon.id);
  await lu(bannalec.id, 'bof');
  await lu(beaton1.id, 'aime');
  await lu(beaton2.id, 'aime');
  const duJour = async () => (await (await appeler('/api/suggestions')).json()).suggestions;
  return { b, appeler, duJour, collecte: (o) => b.app.collecte(o) };
}

test('la collecte passe par tranches, les auteurs les plus aimés d’abord, et ne refait pas un auteur vu dans la semaine', async () => {
  const { b, collecte } = await bancCollecte();
  const premiere = await collecte({ max: 1 });
  assert.deepEqual(premiere.faites, ['M.C. Beaton']);
  assert.equal(premiere.restantes, 2);
  const deuxieme = await collecte({ max: 2 });
  assert.deepEqual(deuxieme.faites, ['Donna Leon', 'Jean-Luc Bannalec']);
  assert.equal(deuxieme.restantes, 0);
  assert.deepEqual((await collecte()).faites, []);
  b.avancer(8 * 24 * 3600 * 1000);
  assert.deepEqual((await collecte()).faites, ['M.C. Beaton', 'Donna Leon', 'Jean-Luc Bannalec']);
});

test('la collecte ne duplique pas un livre déjà connu', async () => {
  const { collecte } = await bancCollecte();
  const premiere = await collecte();
  assert.ok(premiere.nouveaux > 50);
  const encore = await collecte({ forcer: true });
  assert.equal(encore.faites.length, 3);
  assert.equal(encore.nouveaux, 0);
});

test('une source en panne arrête proprement la collecte, qui reprend au passage suivant', async () => {
  const vrai = rejouer(...ENREGISTREMENTS);
  let panne = false;
  const fetch = async (url, init) => {
    if (panne && String(url).includes('itunes.apple.com')) throw new Error('Apple en panne');
    return vrai(url, init);
  };
  const { b, collecte, duJour } = await bancCollecte({ fetch });
  panne = true;
  const bilan = await collecte();
  assert.deepEqual(bilan.faites, []);
  assert.deepEqual(bilan.arret, { demande: 'M.C. Beaton', sources: ['apple'] });
  assert.ok(b.journal.some((m) => m.includes('M.C. Beaton')));
  assert.deepEqual(await duJour(), []);

  panne = false;
  const reprise = await collecte();
  assert.deepEqual(reprise.faites, ['M.C. Beaton', 'Donna Leon', 'Jean-Luc Bannalec']);
  assert.equal(reprise.arret, null);
  assert.equal((await duJour()).length, 3);
});

test('sans clé Google ni clé Anthropic, la collecte se fait avec la BnF et Apple', async () => {
  const fetch = rejouer(...ENREGISTREMENTS);
  const { collecte, duJour } = await bancCollecte({ fetch, cleGoogle: null });
  const bilan = await collecte();
  assert.equal(bilan.faites.length, 3);
  assert.equal(bilan.arret, null);
  assert.ok(!fetch.appels.some((a) => a.url.includes('googleapis.com')));
  assert.ok(!fetch.appels.some((a) => a.url.includes('anthropic.com')));
  assert.equal((await duJour()).length, 3);
});
