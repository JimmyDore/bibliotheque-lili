// Goûts, auteurs suivis, nouveautés, doublons, et l'import des réponses à la
// page « Mes auteurs ». Les livres viennent d'un catalogue écrit ici.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { banc } from './banc.mjs';
import { regrouper } from './catalogue/index.mjs';
import { enregistrerClassement } from './classements.mjs';
import { executer } from './compte.mjs';
import { detecteurDeDoublons } from './doublons.mjs';
import { ajouterALaReserve } from './reserve.mjs';
import { rangerLivres } from './livres.mjs';
import { langueProbable } from './catalogue/texte.mjs';

const LE = '2026-12-28T10:00:00Z';

/** Un banc et une lectrice ; `ranger` met un livre au catalogue et dans la réserve. */
async function bancGouts(options = {}) {
  const b = banc({ le: LE, ...options });
  const lili = await b.compteConnecte('Lili');
  const appeler = async (methode, chemin, corps, cookie = lili.cookie) => {
    const res = await b.requete(chemin, { method: methode, cookie, accept: 'application/json', corps });
    return { statut: res.status, corps: await res.json() };
  };
  let ref = 0;
  const ranger = (titre, auteur, { date, sousGenre = 'romance', jeunesse = false, ...edition } = {}) => {
    const e = { source: 'apple', ref: `r${++ref}`, titre, auteur, auteurs: auteur, langue: 'fre', editeur: 'Éditeur', annee: date ? Number(date.slice(0, 4)) : 2015, resume: 'Un résumé.', infos: date?.length === 10 ? { date } : {}, ...edition };
    const [livre] = rangerLivres(b.db, regrouper([e]), b.maintenant);
    enregistrerClassement(b.db, livre.id, { genre: sousGenre, sousGenre, chats: false, ton: 'mixte', jeunesse, par: 'secours' }, LE);
    ajouterALaReserve(b.db, [livre.id], 'test', LE);
    return livre.id;
  };
  const gout = (genre, avis) => b.db.prepare('INSERT INTO gouts (compte_id, genre, avis) VALUES (?, ?, ?)').run(lili.id, genre, avis);
  return { b, lili, appeler, ranger, gout };
}

test('nouveautés : à paraître puis sortis depuis un an, des seuls auteurs suivis, sans jeunesse, poche ni coffret', async () => {
  const { appeler, ranger, lili, b } = await bancGouts();
  await appeler('PUT', '/api/suivis', { auteur: 'Anne Auteur' });
  ranger('Bientôt', 'Anne Auteur', { date: '2027-03-04' });
  ranger('Plus tard', 'Anne Auteur', { date: '2027-09-01' });
  ranger('En été', 'Anne Auteur', { date: '2026-07-01' });
  ranger('En hiver', 'Anne Auteur', { date: '2026-01-15' });
  ranger('Cette année', 'Anne Auteur', { date: '2026' });
  ranger('Trop vieux', 'Anne Auteur', { date: '2025-12-01' });
  ranger('En poche', 'Anne Auteur', { date: '2026-05-05', editeur: 'Pocket' });
  ranger('Pour les petits', 'Anne Auteur', { date: '2026-05-05', jeunesse: true });
  ranger('Coffret Anne Auteur', 'Anne Auteur', { date: '2026-05-05' });
  ranger('Le désir', 'Anne Auteur', { date: '2026-05-05', infos: { date: '2026-05-05', genres: ['Psychologie', 'Santé et bien-être'] } });
  // Google range un roman en « Social Science », et la BnF le date de l'année seule, avec un numéro.
  ranger('Les chemins, 2', 'Anne Auteur', { date: '2026', source: 'bnf', resume: null });
  ranger('Les chemins', 'Anne Auteur', { source: 'google', date: '2026-05-06', infos: { date: '2026-05-06', genres: ['Social Science'] } });
  ranger('Anne & Lise', 'Anne Auteur', { date: '2025-06-01' });
  ranger('Anne et Lise', 'Anne Auteur', { date: '2026-06-01' });
  ranger('In English', 'Anne Auteur', { date: '2026-05-05', langue: 'eng' });
  ranger('D’un autre', 'Paul Autre', { date: '2026-05-05' });
  const { corps } = await appeler('GET', '/api/nouveautes');
  assert.deepEqual(corps.aParaitre.map((l) => l.titre), ['Bientôt', 'Plus tard']);
  assert.deepEqual(corps.sortis.map((l) => l.titre), ['En été', 'Les chemins', 'En hiver', 'Cette année']);
  assert.deepEqual(corps.sortis.map((l) => l.parution.precise), [true, true, true, false]);
  assert.deepEqual(corps.auteurs, ['Anne Auteur']);
  assert.equal(corps.sortis[0].resume, 'Un résumé.');
  assert.ok('liste' in corps.sortis[0].etat);

  const autre = await b.compteConnecte('Autre');
  assert.deepEqual((await appeler('GET', '/api/nouveautes', undefined, autre.cookie)).corps, { aParaitre: [], sortis: [], auteurs: [] });
  assert.equal((await b.requete('/api/nouveautes', { accept: 'application/json' })).status, 401);
  assert.ok(lili.id);
});

test('la pastille compte ce qui est entré ou a paru depuis la dernière visite', async () => {
  const { b, appeler, ranger } = await bancGouts();
  await appeler('PUT', '/api/suivis', { auteur: 'Anne Auteur' });
  ranger('En été', 'Anne Auteur', { date: '2026-07-01' });
  ranger('Bientôt', 'Anne Auteur', { date: '2027-01-04' });
  const aVoir = async () => (await appeler('GET', '/api/nouveautes/a-voir')).corps.aVoir;
  assert.equal(await aVoir(), 2);
  await appeler('POST', '/api/nouveautes/vues');
  assert.equal(await aVoir(), 0);
  b.regler('2026-12-29T10:00:00Z');
  ranger('Annoncé', 'Anne Auteur', { date: '2027-06-01' });
  assert.equal(await aVoir(), 1);
  await appeler('POST', '/api/nouveautes/vues');
  b.regler('2027-01-05T10:00:00Z'); // « Bientôt » vient de paraître
  assert.equal(await aVoir(), 1);
});

test('suivre un auteur, ne plus le suivre ; la fiche le dit', async () => {
  const { appeler, ranger } = await bancGouts();
  const id = ranger('Un roman', 'Anne Auteur');
  const suivi = async () => (await appeler('GET', `/api/livres/${id}`)).corps.auteurSuivi;
  assert.equal(await suivi(), false);
  assert.deepEqual((await appeler('PUT', '/api/suivis', { auteur: 'Anne Auteur' })).corps.auteurs, ['Anne Auteur']);
  await appeler('PUT', '/api/suivis', { auteur: 'Auteur Anne' });
  assert.equal(await suivi(), true);
  assert.deepEqual((await appeler('DELETE', '/api/suivis', { auteur: 'Anne Auteur' })).corps.auteurs, []);
  assert.equal((await appeler('PUT', '/api/suivis', { auteur: ' ' })).statut, 400);
});

test('les découvertes restent dans les genres aimés ; un auteur suivi prend la place connue', async () => {
  const { appeler, ranger, gout } = await bancGouts();
  gout('romance', 'oui');
  gout('polar', 'oui');
  gout('feel-good', 'non');
  await appeler('PUT', '/api/suivis', { auteur: 'Anne Auteur' });
  for (let i = 0; i < 4; i++) ranger(`Roman ${'abcd'[i]}`, 'Anne Auteur', { sousGenre: 'thriller' });
  for (let i = 0; i < 6; i++) {
    ranger(`Amour ${'abcdef'[i]}`, `Romancière ${'abcdef'[i]}`);
    ranger(`Enquête ${'abcdef'[i]}`, `Policier ${'abcdef'[i]}`, { sousGenre: 'polar régional' });
    ranger(`Tueur ${'abcdef'[i]}`, `Noir ${'abcdef'[i]}`, { sousGenre: 'thriller' });
    ranger(`Bonheur ${'abcdef'[i]}`, `Doux ${'abcdef'[i]}`, { sousGenre: 'feel-good' });
  }
  const series = [(await appeler('GET', '/api/suggestions')).corps.suggestions];
  for (let i = 0; i < 3; i++) series.push((await appeler('POST', '/api/suggestions/encore')).corps.suggestions);
  for (const [connu, ...nouveaux] of series) {
    assert.equal(connu.auteur, 'Anne Auteur');
    for (const s of nouveaux) assert.match(s.auteur, /^(Romancière|Policier) /);
  }
  assert.ok(series.flat().some((s) => s.raison === 'Une romance'));
});

test('à genre égal, un auteur reconnu passe avant un inconnu, présenté par son genre', async () => {
  const { appeler, ranger, gout } = await bancGouts();
  gout('saga-familiale', 'oui');
  for (let i = 0; i < 8; i++) ranger(`Saga ${'abcdefgh'[i]}`, `Inconnue ${'abcdefgh'[i]}`, { sousGenre: 'saga familiale' });
  ranger('Le vent du soir', 'Françoise Bourdin', { sousGenre: 'saga familiale' });
  const { suggestions } = (await appeler('GET', '/api/suggestions')).corps;
  const bourdin = suggestions.find((s) => s.auteur === 'Françoise Bourdin');
  assert.equal(bourdin?.raison, 'Une saga familiale');
});

test('un auteur reconnu ne revient pas tous les jours, et un éditeur de poche ne fait pas un auteur proche', async () => {
  const { b, appeler, ranger, gout } = await bancGouts();
  gout('romance', 'oui');
  const lu = ranger('Le roman aimé', 'Agnès Aimée', { editeur: 'Pocket' });
  await appeler('PUT', `/api/lus/${lu}`, { avis: 'aime' });
  for (const nom of ['Danielle Steel', 'Nora Roberts', 'Nicholas Sparks', 'Jojo Moyes', 'Cecelia Ahern', 'Jenny Colgan', 'Carène Ponte', 'Emily Blaine'])
    for (const x of 'abcd') ranger(`${nom} ${x}`, nom, { editeur: 'Pocket' });
  const vus = [];
  for (let j = 28; j <= 29; j++) {
    b.regler(`2026-12-${j}T10:00:00Z`);
    const { suggestions } = (await appeler('GET', '/api/suggestions')).corps;
    for (const s of suggestions) assert.ok(!s.raison.startsWith('Dans la veine'), s.raison);
    vus.push(...suggestions.map((s) => s.auteur));
  }
  assert.equal(new Set(vus).size, vus.length, vus.join(', '));
});

test('la collecte prend les auteurs suivis, et les auteurs reconnus des genres aimés', async () => {
  const demandes = [];
  const catalogue = { catalogueAuteur: async (a) => (demandes.push(a), { livres: [], erreurs: [] }) };
  const { b, appeler, gout } = await bancGouts({ app: { catalogue, famillesCollecte: ['auteurs-lus', 'auteurs-voisins'] } });
  await appeler('PUT', '/api/suivis', { auteur: 'Françoise Bourdin' });
  await b.app.collecte({ max: 100 });
  assert.ok(demandes.includes('Françoise Bourdin'));
  assert.ok(!demandes.includes('Kate Morton'));
  gout('saga-familiale', 'oui');
  await b.app.collecte({ max: 100 });
  assert.ok(demandes.includes('Kate Morton'));
  assert.equal(demandes.filter((a) => a === 'Françoise Bourdin').length, 1);
});

test('un résumé en roumain n’est pas pris pour du français', () => {
  assert.equal(langueProbable('Altcineva', 'Există trei adevăruri: adevărul meu, adevărul tău și adevărul. În largul stațiunii Cannes, un iaht plutește în derivă printre insule. La bordul lui se află o editoare italiană.'), 'autre');
});

test('doublons : le numéro que l’un des titres tait, ou la même place dans la série ; pas deux tomes différents', () => {
  const siens = detecteurDeDoublons([
    { titre: 'Nos blessures', auteur: 'Anne Auteur', annee: 2026 },
    { titre: 'Muchachas, 1', auteur: 'Anne Auteur', annee: 2014 },
    { titre: 'La tempête', auteur: 'Anne Auteur', serie: 'Les sœurs', tome: 2, annee: 2016 },
  ]);
  const meme = (l) => siens.a({ auteur: 'Anne Auteur', ...l });
  assert.ok(meme({ titre: 'Nos blessures, 1', annee: 2026 }));
  assert.ok(meme({ titre: 'Nos blessures, Tome 5', annee: 2025 }));
  assert.ok(meme({ titre: 'Muchachas', annee: 2014 }));
  assert.ok(meme({ titre: 'La sœur de la tempête', serie: 'Les sœurs', tome: 2, annee: 2016 }));
  assert.ok(!meme({ titre: 'Muchachas, 2', annee: 2014 }));
  assert.ok(!meme({ titre: 'Nos blessures 2', annee: 2030 }));
  assert.ok(!meme({ titre: '7 ans après', annee: 2012 }));
  assert.ok(!siens.a({ titre: 'Nos blessures', auteur: 'Paul Autre', annee: 2026 }));
});

test('l’import des réponses range lus, liste, genres et auteurs, sans défaire ce qui est fait dans l’app', async () => {
  const dossier = mkdtempSync(join(tmpdir(), 'reponses-'));
  try {
    const n = await bancGouts({ app: { dossierMesAuteurs: dossier } });
    const { b, lili, appeler, ranger } = n;
    const id = String(lili.id);
    const livres = ['aime', 'liste', 'liseuse', 'fait', 'inconnu', 'ignore'].map((x) => ({ id: `anne--${x}`, t: `Livre ${x}` }));
    mkdirSync(join(dossier, id));
    writeFileSync(join(dossier, id, 'livres.json'), JSON.stringify([{ id: 'anne', nom: 'Anne Auteur', livres }]));
    const ids = Object.fromEntries(['aime', 'liste', 'liseuse', 'fait', 'ignore'].map((x) => [x, ranger(`Titre source ${x}`, 'Anne Auteur', { ref: `src-${x}` })]));
    writeFileSync(
      join(dossier, id, 'import.json'),
      JSON.stringify(Object.fromEntries(livres.map((l) => [l.id, { cle: 'x', refs: [`apple:src-${l.id.slice(6)}`], fichiers: l.id.endsWith('liseuse') ? ['liseuse.mobi'] : [] }]))),
    );
    await appeler('PUT', '/api/import/livre', { ligne: 'liseuse.mobi', titre: 'Livre liseuse sans accents', auteur: 'Anne Auteur' });
    await appeler('PUT', `/api/lus/${ids.fait}`, { avis: 'bof' });
    const repondre = (chemin, corps) => appeler('PUT', `/api/mes-auteurs/reponses/${chemin}`, corps);
    for (const x of ['aime', 'fait', 'inconnu']) assert.equal((await repondre(`livres/anne--${x}`, { choix: 'aime' })).statut, 200);
    for (const x of ['liste', 'liseuse']) await repondre(`livres/anne--${x}`, { choix: 'liste' });
    await repondre('ajouts/a1', { titre: 'Un oublié', auteur: 'anne', choix: 'lu' });
    await repondre('genres/romance', { choix: 'oui' });
    await repondre('auteurs/b1', { nom: 'Mélissa Da Costa' });

    const lancer = (...args) => {
      const sortie = [];
      assert.equal(executer(['importer-reponses', id, ...args], { db: b.db, urlBase: '', dossierMesAuteurs: dossier, maintenant: b.maintenant, sortie: (l) => sortie.push(l), erreur: assert.fail }), 0);
      return JSON.parse(sortie.join('').replace(/^[^{]*/, ''));
    };
    const lus = async () => (await appeler('GET', '/api/lus')).corps.livres.map((l) => [l.titre, l.etat.lu.avis]).sort();
    const essai = lancer('--essai');
    assert.deepEqual(await lus(), [['Titre source fait', 'bof']], 'un essai n’écrit rien');
    const bilan = lancer();
    assert.deepEqual(bilan, essai);
    assert.deepEqual(bilan, { lus: 3, liste: 2, telecharges: 1, dejaFaits: ['Livre fait'], sansSource: ['Livre inconnu', 'Un oublié'], genres: 1, auteurs: 2 });
    assert.deepEqual(await lus(), [['Livre inconnu', 'aime'], ['Titre source aime', 'aime'], ['Titre source fait', 'bof'], ['Un oublié', null]]);
    const liste = (await appeler('GET', '/api/liste')).corps.livres;
    assert.deepEqual(liste.map((l) => [l.id, l.etat.liste.statut]).sort(), [[ids.liste, 'a-chercher'], [ids.liseuse, 'telecharge']].sort());
    assert.deepEqual((await appeler('GET', '/api/nouveautes')).corps.auteurs, ['Anne Auteur', 'Mélissa Da Costa']);

    // Relancé : rien ne se dédouble.
    const encore = lancer();
    assert.deepEqual([encore.liste, encore.dejaFaits.length], [0, 5]);
    assert.equal((await lus()).length, 4);
  } finally {
    rmSync(dossier, { recursive: true });
  }
});
