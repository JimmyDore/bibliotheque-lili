// Les livres importés sans source sont recherchés à nouveau, quelques-uns par
// nuit, après la collecte. Ce que Lili en a dit (lecture, avis, petit mot,
// liste) et la ligne importée restent attachés au livre, sans doublon.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { banc } from './banc.mjs';
import { rejouer } from './enregistrements/rejouer.mjs';
import { regrouper } from './catalogue/index.mjs';
import { TABLES_DU_LIVRE } from './livres.mjs';

const HUB = 'https://hub.example.test';
const TOMBE = { ligne: 'La tombe de sa mere - Lisa Regan.mobi', titre: 'La tombe de sa mere', auteur: 'Lisa Regan' };

const edition = (ref, titre, auteur, autres = {}) => ({
  source: 'bnf', ref, titre, auteur, auteurs: auteur, langue: 'fre', annee: 2020, resume: 'Un résumé.', infos: {}, ...autres,
});

/** Un catalogue dont `trouver({ titre, auteur })` rend les éditions, ou lève ; `demandes` note les titres cherchés. */
function fauxCatalogue(trouver = () => []) {
  const demandes = [];
  const c = {
    demandes,
    trouver,
    erreurs: [],
    async chercherLivre(livre) {
      demandes.push(livre.titre);
      return { livres: regrouper(await c.trouver(livre)), erreurs: c.erreurs };
    },
    chercher: async () => ({ livres: regrouper(await c.trouver({})), erreurs: [] }),
  };
  return c;
}

/** Une lectrice, et des nuits qui ne collectent rien : il ne reste que les nouveaux essais. */
async function bancEssais({ fetch, app = {} } = {}) {
  const b = banc({ fetch, app: { cleGoogle: 'cle-google-de-test', famillesCollecte: [], ...app } });
  const lili = await b.compteConnecte('Lili');
  const appeler = async (methode, chemin, corps, cookie = lili.cookie) => {
    const res = await b.requete(chemin, { method: methode, cookie, accept: 'application/json', corps });
    return { statut: res.status, corps: await res.json() };
  };
  let jour = 13;
  return {
    b,
    lili,
    appeler,
    importer: async (livre, cookie) => (await appeler('PUT', '/api/import/livre', livre, cookie)).corps.livre.id,
    inconnu: (titre, auteur = 'Anne Auteur') => appeler('PUT', '/api/import/livre', { ligne: `${titre} - ${auteur}.mobi`, titre, auteur }),
    fiche: async (id) => (await appeler('GET', `/api/livres/${id}`)).corps,
    liseuse: async (cookie) => (await appeler('GET', '/api/liseuse', undefined, cookie)).corps.livres,
    lus: async (cookie) => (await appeler('GET', '/api/lus', undefined, cookie)).corps.livres,
    nuit: () => {
      b.regler(`2026-12-${jour++}T02:30:00Z`);
      return b.app.collecteNocturne.passer();
    },
  };
}

test('un livre importé sans source, retrouvé la nuit, garde sa lecture, son avis, son mot et sa ligne', async () => {
  const n = await bancEssais({ fetch: rejouer('livre-la-tombe-de-sa-mere') });
  const id = await n.importer(TOMBE);
  await n.appeler('PUT', `/api/lus/${id}`, { avis: 'aime', mot: 'Prêté par Anne' });
  const avant = (await n.lus())[0].etat;
  assert.equal((await n.fiche(id)).connu, false);

  const bilan = await n.nuit();
  assert.deepEqual(bilan.essais, { essayes: 1, retrouves: 1 });
  const fiche = await n.fiche(id);
  assert.equal(fiche.connu, true);
  assert.equal(fiche.titre.toLowerCase(), 'la tombe de sa mère');
  const lus = await n.lus();
  assert.deepEqual(lus.map((l) => l.id), [id]);
  assert.deepEqual(lus[0].etat, avant);
  // La ligne reste importée : relancer l'import ne refait rien.
  const { corps } = await n.appeler('POST', '/api/import/decoder', { lignes: [TOMBE.ligne] });
  assert.equal(corps.livres[0].importe, id);
  // Connu, il n'est plus recherché.
  assert.deepEqual((await n.nuit()).essais, { essayes: 0, retrouves: 0 });
});

test('un titre que la source écrit autrement reste le même livre, aussi pour les recherches suivantes', async () => {
  const catalogue = fauxCatalogue(() => [edition('1', "L'affaire Paola", 'Donna Leon')]);
  const n = await bancEssais({ app: { catalogue } });
  const id = await n.importer({ ligne: 'Affaire Paola - Donna Leon.mobi', titre: 'Affaire Paola', auteur: 'Donna Leon' });
  await n.nuit();
  assert.equal((await n.fiche(id)).titre, "L'affaire Paola");
  // Plus tard, une autre édition du même livre : pas de second livre.
  catalogue.trouver = () => [edition('2', "L'affaire Paola", 'Donna Leon', { source: 'google' })];
  const { corps } = await n.appeler('GET', '/api/chercher?q=affaire+paola');
  assert.deepEqual(corps.livres.map((l) => l.id), [id]);
  assert.equal((await n.fiche(id)).editions.length, 2);
});

test('si la source a déjà son propre livre, les deux n’en font plus qu’un, sans rien perdre d’aucun compte', async () => {
  const catalogue = fauxCatalogue(() => [edition('1', "L'affaire Paola", 'Donna Leon')]);
  const n = await bancEssais({ app: { catalogue } });
  const paul = await n.b.compteConnecte('Paul');
  const ligne = { ligne: 'Affaire Paola - Donna Leon.mobi', titre: 'Affaire Paola', auteur: 'Donna Leon', serie: 'Brunetti', tome: 8 };
  const inconnu = await n.importer(ligne);
  const connu = (await n.appeler('GET', '/api/chercher?q=paola')).corps.livres.find((l) => l.id !== inconnu).id;
  // Lili a noté l'importé, et déjà lu l'autre sans avis ; Paul n'a que l'importé.
  await n.appeler('PUT', `/api/lus/${connu}`, { mot: 'À Venise' });
  n.b.avancer(1000);
  await n.appeler('PUT', `/api/lus/${inconnu}`, { avis: 'aime', mot: 'Très bien' });
  assert.equal(await n.importer(ligne, paul.cookie), inconnu);

  assert.deepEqual((await n.nuit()).essais, { essayes: 1, retrouves: 1 });
  assert.equal((await n.appeler('GET', `/api/livres/${inconnu}`)).statut, 404);
  const [lu, ...autres] = await n.lus();
  assert.deepEqual(autres, []);
  assert.equal(lu.id, connu);
  assert.deepEqual([lu.etat.lu.avis, lu.etat.liseuse], ['aime', false]);
  assert.match(lu.etat.lu.mot, /À Venise/);
  assert.match(lu.etat.lu.mot, /Très bien/);
  assert.deepEqual([lu.serie, lu.tome], ['Brunetti', 8], 'la série du nom de fichier suit');
  assert.deepEqual((await n.liseuse(paul.cookie)).map((l) => [l.id, l.etat.lu]), [[connu, null]]);
  assert.deepEqual(await n.liseuse(), []);
  for (const cookie of [n.lili.cookie, paul.cookie]) {
    const { corps } = await n.appeler('POST', '/api/import/decoder', { lignes: [ligne.ligne] }, cookie);
    assert.equal(corps.livres[0].importe, connu);
  }
});

test('la fusion garde aussi Ma liste, avec le statut le plus récent', async () => {
  const catalogue = fauxCatalogue(() => [edition('1', "L'affaire Paola", 'Donna Leon')]);
  const n = await bancEssais({ app: { catalogue } });
  const { corps } = await n.inconnu('Affaire Paola', 'Donna Leon');
  const connu = (await n.appeler('GET', '/api/chercher?q=paola')).corps.livres.find((l) => l.id !== corps.livre.id).id;
  await n.appeler('PUT', `/api/liste/${connu}`, {});
  n.b.avancer(1000);
  await n.appeler('PUT', `/api/liste/${corps.livre.id}`, {}); // sur la liseuse : « téléchargé »
  await n.nuit();
  const { livres } = (await n.appeler('GET', '/api/liste')).corps;
  assert.deepEqual(livres.map((l) => [l.id, l.etat.liste.statut]), [[connu, 'telecharge']]);
  assert.deepEqual(await n.lus(), []);
});

test('la fusion connaît toutes les tables qui pointent vers un livre', () => {
  // Une table oubliée serait vidée par la suppression du livre fusionné (ON DELETE CASCADE).
  const { db } = banc();
  const tables = db
    .prepare(`SELECT m.name FROM sqlite_master m JOIN pragma_foreign_key_list(m.name) f WHERE m.type = 'table' AND f."table" = 'livres'`)
    .all()
    .map((t) => t.name);
  assert.deepEqual(tables.sort(), Object.keys(TABLES_DU_LIVRE).sort());
});

test('un résultat douteux n’est ni rattaché ni rangé au catalogue', async () => {
  const catalogue = fauxCatalogue(() => [edition('1', 'Le prix de la chair fraîche', 'Donna Leon')]);
  const n = await bancEssais({ app: { catalogue } });
  const { corps } = await n.inconnu('Le prix de la chair', 'Donna Leon');
  assert.deepEqual((await n.nuit()).essais, { essayes: 1, retrouves: 0 });
  assert.equal((await n.fiche(corps.livre.id)).connu, false);
  assert.equal(n.b.db.prepare('SELECT count(*) AS n FROM livres').get().n, 1);
});

test('cinq livres par nuit, à tour de rôle ; sans auteur ou sans lectrice, un livre n’est pas cherché', async () => {
  const catalogue = fauxCatalogue();
  const n = await bancEssais({ app: { catalogue } });
  const titres = ['Alpha', 'Bravo', 'Charlie', 'Delta', 'Echo', 'Foxtrot', 'Golf'];
  for (const t of titres) await n.inconnu(t);
  await n.inconnu('Sans auteur', '');
  const retire = (await n.inconnu('Retiré')).corps.livre.id;
  await n.appeler('DELETE', `/api/liseuse/${retire}`);

  assert.deepEqual((await n.nuit()).essais, { essayes: 5, retrouves: 0 });
  assert.deepEqual(catalogue.demandes, titres.slice(0, 5));
  await n.nuit();
  assert.deepEqual(catalogue.demandes.slice(5), ['Foxtrot', 'Golf', 'Alpha', 'Bravo', 'Charlie']);
});

test('une source en panne arrête les essais de la nuit, sans bloquer les livres suivants les autres nuits', async () => {
  const catalogue = fauxCatalogue();
  const n = await bancEssais({ app: { catalogue } });
  for (const t of ['Alpha', 'Bravo']) await n.inconnu(t);
  catalogue.erreurs = ['google'];
  assert.deepEqual((await n.nuit()).essais, { essayes: 1, retrouves: 0 });
  await n.nuit();
  assert.deepEqual(catalogue.demandes, ['Alpha', 'Bravo']);
});

test('une exception dans les essais ne change ni la collecte ni son ping au Hub', async () => {
  const pings = [];
  const catalogue = fauxCatalogue(() => {
    throw new Error('imprévu ?key=secret123');
  });
  const n = await bancEssais({
    app: { catalogue, urlHub: HUB, jetonHub: 'jeton' },
    fetch: async (url) => {
      pings.push(String(url).slice(HUB.length));
      return new Response('OK');
    },
  });
  await n.inconnu('Alpha');
  const bilan = await n.nuit();
  assert.equal(bilan.arret, null);
  assert.equal(bilan.essais, null);
  assert.deepEqual(pings, ['/api/ping/library-collecte/start', '/api/ping/library-collecte/0']);
  assert.ok(n.b.journal.some((m) => /sans source/.test(m) && /imprévu/.test(m)), n.b.journal.join('\n'));
  assert.ok(!n.b.journal.join('\n').includes('secret123'));
});

test('un livre devenu connu ou supprimé pendant la recherche n’est pas retouché', async () => {
  const catalogue = fauxCatalogue();
  const n = await bancEssais({ app: { catalogue } });
  const { corps } = await n.inconnu('Alpha');
  catalogue.trouver = () => {
    n.b.db.prepare('DELETE FROM livres WHERE id = ?').run(corps.livre.id);
    return [edition('1', 'Alpha', 'Anne Auteur')];
  };
  assert.deepEqual((await n.nuit()).essais, { essayes: 1, retrouves: 0 });
  assert.equal(n.b.db.prepare('SELECT count(*) AS n FROM livres').get().n, 0);
});
