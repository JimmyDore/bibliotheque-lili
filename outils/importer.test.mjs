// La commande d'import, jouée contre le serveur démarré en mémoire : elle se
// connecte par le code du compte et n'emploie que les routes de l'API.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { banc } from '../serveur/banc.mjs';
import { rejouer } from '../serveur/enregistrements/rejouer.mjs';
import { importer } from './importer.mjs';

const BASE = 'http://localhost';

const LIGNES = [
  'Commissaire Dupin T11 _ Les fantomes du Finistere - Jean-Luc Bannalec.mobi',
  "enquetes de l'inspectrice Josie Quinn T3 _ La tombe de sa mere, Les - Lisa Regan.mobi",
  "D'autres printemps",
  'Meurtres a la Brasserie Celtique - Aklex Nicol.mobi',
  // Pas d'enregistrement : les sources « ne répondent pas ».
  'Le Mystere de la chambre jaune - Gaston Leroux.mobi',
];

async function bancCommande() {
  const b = banc({ fetch: rejouer('import-fichiers', 'd-autres-printemps') });
  const lili = b.creerCompte('Lili');
  // La commande parle HTTP ; ici, à l'app en mémoire.
  const fetch = (url, init) => b.app.request(url, init);
  const lus = async () => {
    const cookie = await b.connecter(lili.code);
    return (await (await b.requete('/api/lus', { cookie, accept: 'application/json' })).json()).livres;
  };
  return { b, lili, fetch, lus };
}

test('la commande importe tout « à trier », fait choisir les lignes douteuses et reprend sans doublon', async () => {
  const { lili, fetch, lus } = await bancCommande();
  const questions = [];
  // Jimmy : il choisit le bon candidat, garde l'introuvable comme inconnu, corrige la coquille.
  const decider = async (livre, resultat) => {
    questions.push([livre.ligne, resultat.confiance]);
    if (resultat.confiance === 'douteuse') return { livreId: resultat.candidats.find((l) => l.titre === "D'autres printemps").id };
    if (livre.auteur === 'Aklex Nicol') return { corriger: 'Meurtres a la Brasserie Celtique - Alex Nicol' };
    return { inconnu: true };
  };
  const bilan = await importer({ base: BASE, code: lili.code, lignes: LIGNES, fetch, decider, journal: () => {} });
  assert.deepEqual(questions, [
    [LIGNES[1], 'introuvable'],
    [LIGNES[2], 'douteuse'],
    [LIGNES[3], 'introuvable'],
  ]);
  assert.deepEqual(bilan, { importes: 4, inconnus: 1, aRetenter: [LIGNES[4]], passes: [], dejaFaits: 0 });
  const livres = await lus();
  assert.deepEqual(
    livres.map((l) => l.titre).sort(),
    ["D'autres printemps", 'La tombe de sa mere', 'Les fantômes du Finistère', 'Meurtres à la brasserie celtique'],
  );
  assert.ok(livres.every((l) => l.etat.lu.a_trier && l.etat.lu.avis === null));

  // Relance : rien n'est redemandé ni recréé ; seule la ligne en attente est retentée.
  const relance = await importer({ base: BASE, code: lili.code, lignes: LIGNES, fetch, decider: () => assert.fail('aucune question'), journal: () => {} });
  assert.deepEqual(relance, { importes: 0, inconnus: 0, aRetenter: [LIGNES[4]], passes: [], dejaFaits: 4 });
  assert.equal((await lus()).length, 4);
});

test('une ligne passée en revue reste pour la prochaine fois', async () => {
  const { lili, fetch, lus } = await bancCommande();
  const lignes = LIGNES.slice(0, 3);
  const bilan = await importer({ base: BASE, code: lili.code, lignes, fetch, decider: async () => null, journal: () => {} });
  assert.deepEqual(bilan, { importes: 1, inconnus: 0, aRetenter: [], passes: [lignes[1], lignes[2]], dejaFaits: 0 });
  assert.equal((await lus()).length, 1);
});

test('sans revue, une ligne douteuse ou introuvable est importée comme livre inconnu, jamais abandonnée', async () => {
  const { lili, fetch, lus } = await bancCommande();
  const lignes = LIGNES.slice(0, 3);
  const bilan = await importer({ base: BASE, code: lili.code, lignes, fetch, journal: () => {} });
  assert.deepEqual(bilan, { importes: 3, inconnus: 2, aRetenter: [], passes: [], dejaFaits: 0 });
  const livres = await lus();
  assert.deepEqual(livres.map((l) => l.titre).sort(), ["D'autres printemps", 'La tombe de sa mere', 'Les fantômes du Finistère']);
  assert.ok(livres.every((l) => l.etat.lu.a_trier));

  // Relance : rien n'est recréé.
  const relance = await importer({ base: BASE, code: lili.code, lignes, fetch, journal: () => {} });
  assert.deepEqual(relance, { importes: 0, inconnus: 0, aRetenter: [], passes: [], dejaFaits: 3 });
  assert.equal((await lus()).length, 3);
});

test('un mauvais code est refusé avant tout import', async () => {
  const { fetch } = await bancCommande();
  await assert.rejects(importer({ base: BASE, code: 'mauvais-code', lignes: LIGNES, fetch, journal: () => {} }), /code refusé/i);
});
