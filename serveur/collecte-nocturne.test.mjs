// Collecte nocturne : sa planification (heure de Paris), ses familles de
// requêtes, les quotas des sources et la qualité de ce qui entre dans la
// réserve. Tout passe par le déclencheur de l'app et l'API HTTP, avec une
// horloge réglable et un `fetch` qui rejoue de vraies réponses enregistrées.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { banc } from './banc.mjs';
import { rangerLivres } from './livres.mjs';
import { ajouterALaReserve, candidatsDuCompte } from './reserve.mjs';
import { rejouer } from './enregistrements/rejouer.mjs';

/** Un banc et une lectrice connectée ; `app` part tel quel à creerApp. */
async function bancNuit({ enregistrements = [], fetch = rejouer(...enregistrements), le, app = {} } = {}) {
  const b = banc({ fetch, le, app: { cleGoogle: 'cle-google-de-test', ...app } });
  const lili = await b.compteConnecte('Lili');
  const appeler = (chemin, init = {}) => b.requete(chemin, { cookie: lili.cookie, accept: 'application/json', ...init });
  const lire = async (chemin, init) => {
    const res = await appeler(chemin, init);
    assert.equal(res.status, 200, chemin);
    return res.json();
  };
  return {
    b,
    fetch,
    lire,
    livresDe: async (auteur) => (await lire(`/api/chercher?${new URLSearchParams({ auteur })}`)).livres,
    lu: (id, avis) => appeler(`/api/lus/${id}`, { method: 'PUT', corps: avis ? { avis } : undefined }),
    /** Toutes les suggestions que la réserve peut donner aujourd'hui : la série du jour puis « Encore » jusqu'au bout. */
    async toutes() {
      const tirees = [...(await lire('/api/suggestions')).suggestions];
      for (let i = 0; i < 300; i++) {
        const { suggestions } = await lire('/api/suggestions/encore', { method: 'POST' });
        if (!suggestions.length) break;
        tirees.push(...suggestions);
      }
      return tirees;
    },
  };
}

test('la réserve ne garde que des livres en français, même quand Apple ne dit pas la langue', async () => {
  const n = await bancNuit({ enregistrements: ['auteur-donna-leon'], app: { famillesCollecte: ['auteurs-lus'] } });
  const [leon] = await n.livresDe('Donna Leon');
  await n.lu(leon.id, 'aime');
  const bilan = await n.b.app.collecte();
  assert.equal(bilan.arret, null);

  const titres = (await n.toutes()).map((s) => s.titre);
  assert.ok(titres.length > 20, `${titres.length} suggestions`);
  assert.ok(titres.includes('L’épreuve du feu') || titres.includes("L'épreuve du feu"), titres.join(' / '));
  // Néerlandais, anglais, allemand, espagnol, catalan, suédois : rien de tout ça.
  for (const etranger of ['Ik aanbid je', 'De vuurproef', 'Trace Elements', 'Death at La Fenice', 'Feuerprobe', 'Muerte en La Fenice', 'Sang a les pedres', 'Evigt ung']) {
    assert.ok(!titres.includes(etranger), `${etranger} ne doit pas être suggéré`);
  }
});

test('un nom de série n’est jamais suggéré comme un livre, ses tomes le restent', async () => {
  for (const [auteur, enregistrement, serie] of [
    ['Jean-Luc Bannalec', 'auteur-jean-luc-bannalec', /^une enquête du commissaire dupin$/i],
    ['Donna Leon', 'auteur-donna-leon', /enquêtes? du commissaire brunetti$/i],
    ['M.C. Beaton', 'auteur-mc-beaton', /^agatha raisin enquête$/i],
  ]) {
    const n = await bancNuit({ enregistrements: [enregistrement], app: { famillesCollecte: ['auteurs-lus'] } });
    const livres = await n.livresDe(auteur);
    assert.ok(livres.some((l) => serie.test(l.titre)), `la source donne bien ce faux livre (${auteur})`);
    await n.lu(livres.find((l) => !serie.test(l.titre)).id, 'aime');
    await n.b.app.collecte();
    const titres = (await n.toutes()).map((s) => s.titre);
    assert.ok(titres.length >= 5, `${titres.length} suggestions pour ${auteur}`);
    assert.deepEqual(titres.filter((t) => serie.test(t)), []);
  }
});

test('un vrai livre qui ressemble à un nom de série reste suggéré', async () => {
  const n = await bancNuit();
  const ranger = (titre, autres = {}) => {
    const edition = { source: 'bnf', ref: titre, titre, auteur: 'Anne Auteur', langue: 'fre', infos: {}, ...autres };
    const ids = rangerLivres(n.b.db, [{ cle: titre, editions: [edition] }], n.b.maintenant).map((l) => l.id);
    ajouterALaReserve(n.b.db, ids, 'test', '2026-12-12T09:00:00Z');
  };
  ranger("Le tome deux", { serie: "Graine d'écume", tome: 2, isbn: '1' });
  ranger("Graine d'écume", { isbn: '2' }); // le premier tome porte le nom de la série
  ranger('Vieux roman sans ISBN');
  ranger('Une enquête à Locmaria', { isbn: '3' });
  ranger("La Première Enquête d'Agatha", { isbn: '4' });
  ranger('Autre tome', { serie: 'Les détectives du port', tome: 1, isbn: '5' });
  ranger('Les détectives du port'); // la notice d'ensemble : ni ISBN, ni résumé
  ranger('Les enquêtes de Solène', { isbn: '6' });
  const titres = candidatsDuCompte(n.b.db, 1).map((l) => l.titre);
  assert.deepEqual(titres.sort(), ['Autre tome', "Graine d'écume", "La Première Enquête d'Agatha", 'Le tome deux', 'Une enquête à Locmaria', 'Vieux roman sans ISBN']);
});

test('une réédition ne passe pas pour une nouveauté : l’année retenue est celle de la première parution', async () => {
  const n = await bancNuit({ enregistrements: ['auteur-mc-beaton'], app: { famillesCollecte: ['auteurs-lus'] } });
  const [beaton1, beaton2] = await n.livresDe('M.C. Beaton');
  await n.lu(beaton1.id, 'aime');
  await n.lu(beaton2.id, 'aime');
  await n.b.app.collecte();
  const raisons = new Map((await n.toutes()).map((s) => [s.titre, s.raison]));

  // Le tome 37 d'Agatha Raisin est paru en 2026 : une vraie nouveauté.
  assert.equal(raisons.get("Meurtre à l'heure du thé"), 'Le nouveau M.C. Beaton');
  // Les premiers tomes, rééditions numériques de 2025 (le tome 10 date de 2018), n'en sont pas.
  const reeditions = ['Remède de cheval', 'Pas de pot pour la jardinière', 'Randonnée mortelle', 'Vacances tous risques', 'Coiffeur pour dames'];
  for (const titre of reeditions) {
    assert.ok(raisons.has(titre), `${titre} est suggéré`);
    assert.notEqual(raisons.get(titre), 'Le nouveau M.C. Beaton', titre);
  }
});

test('une nouveauté a paru dans les 18 derniers mois, au jour près quand la source donne la date', async () => {
  const n = await bancNuit({ enregistrements: ['auteur-mc-beaton'], app: { famillesCollecte: ['auteurs-lus'] } });
  const [beaton1, beaton2] = await n.livresDe('M.C. Beaton');
  await n.lu(beaton1.id, 'aime');
  await n.lu(beaton2.id, 'aime');
  await n.b.app.collecte();
  // Apple Books donne le 4 juin 2025 pour le tome 36 d'Agatha Raisin.
  const titre = "Drôles d'oiseaux";
  n.b.regler('2026-11-30T09:00:00Z');
  const fin = new Map((await n.toutes()).map((s) => [s.titre, s.raison]));
  assert.equal(fin.get(titre), 'Le nouveau M.C. Beaton', 'moins de 18 mois le 30 novembre 2026');
  // Le lendemain du jour où les 18 mois sont passés, ce n'est plus une nouveauté (même année 2025).
  n.b.regler('2027-01-05T09:00:00Z');
  const apres = new Map((await n.toutes()).map((s) => [s.titre, s.raison]));
  assert.equal(apres.get(titre), 'Encore un M.C. Beaton');
});

test('un vieux roman réédité en poche n’est pas une nouveauté, même catalogué cette année', async () => {
  const fetch = rejouer('auteur-donna-leon', 'collecte-familles');
  const n = await bancNuit({ fetch });
  for (const l of (await n.livresDe('Donna Leon')).slice(0, 12)) await n.lu(l.id, 'aime');
  n.b.regler('2026-12-13T02:30:00Z');
  await n.b.app.collecteNocturne.passer();
  n.b.regler('2026-12-13T08:00:00Z');
  const suggestions = await n.toutes();
  const poche = /poche|^points$|^10-18$/i;
  // La bibliothèque ambulante des Appalaches (paru en 2019) chez Charleston
  // poche : la BnF, interrogée sur ses notices récentes, n'en connaît que
  // l'édition de 2026. Pareil pour un 10/18 de 2026.
  for (const [titre, editeur] of [
    ['La bibliothèque ambulante des Appalaches', 'Charleston poche'],
    ['Nos âmes sombres', '10-18'],
  ]) {
    const s = suggestions.find((x) => x.titre === titre);
    assert.ok(s, `${titre} est suggéré`);
    const f = await n.lire(`/api/livres/${s.id}`);
    assert.deepEqual(f.editions.map((e) => [e.editeur, e.annee]), [[editeur, 2026]]);
    assert.notEqual(s.critere, 'nouveaute', `${titre} : ${s.raison}`);
  }
  // Aucun poche n'est présenté comme une nouveauté.
  const nouveautes = suggestions.filter((x) => x.critere === 'nouveaute');
  for (const s of nouveautes) {
    const f = await n.lire(`/api/livres/${s.id}`);
    assert.ok(!f.editions.some((e) => poche.test(e.editeur ?? '')), `${s.titre} : ${JSON.stringify(f.editions)}`);
  }
  // Une vraie nouveauté en grand format le reste.
  assert.equal(suggestions.find((s) => s.titre === 'Le chat de Montaigne')?.critere, 'nouveaute');
});

test('la collecte se lance seule chaque nuit à l’heure de Paris, une fois par nuit, été comme hiver', async () => {
  const n = await bancNuit({ enregistrements: ['auteur-mc-beaton'], app: { famillesCollecte: ['auteurs-lus'], heureCollecte: '03:30' } });
  const [beaton] = await n.livresDe('M.C. Beaton');
  await n.lu(beaton.id, 'aime');
  const nuit = () => n.b.app.collecteNocturne.passer();
  const appelsAvant = n.fetch.appels.length;

  n.b.regler('2026-12-13T02:29:00Z'); // 3 h 29 à Paris (heure d'hiver)
  assert.equal(await nuit(), null);
  assert.equal(n.fetch.appels.length, appelsAvant, 'rien avant l’heure');

  n.b.regler('2026-12-13T02:30:00Z'); // 3 h 30 à Paris
  const bilan = await nuit();
  assert.deepEqual(bilan.faites, ['M.C. Beaton']);
  assert.ok(bilan.nouveaux > 30);
  assert.ok(n.fetch.appels.length > appelsAvant);

  n.b.regler('2026-12-13T03:10:00Z');
  assert.equal(await nuit(), null, 'une seule fois par nuit');
  n.b.regler('2026-12-13T13:00:00Z');
  assert.equal(await nuit(), null, 'pas en journée');
  // Les suggestions du jour viennent de la collecte de la nuit (un seul auteur : une par série).
  assert.equal((await n.lire('/api/suggestions')).suggestions[0].auteur, 'M.C. Beaton');

  n.b.regler('2026-12-14T02:31:00Z'); // la nuit suivante, elle repasse (rien à refaire cette semaine)
  assert.deepEqual((await nuit()).faites, []);

  n.b.regler('2027-07-01T00:45:00Z'); // 2 h 45 à Paris (heure d'été)
  assert.equal(await nuit(), null);
  n.b.regler('2027-07-01T01:30:00Z'); // 3 h 30 à Paris
  assert.deepEqual((await nuit()).faites, ['M.C. Beaton']);
});

test('les tranches tiennent les quotas : Google plafonné sur 24 h, Apple à 20 appels par minute', async () => {
  const vrai = rejouer('auteur-mc-beaton', 'auteur-donna-leon', 'auteur-jean-luc-bannalec');
  const horloge = { maintenant: () => new Date(0) };
  const appelsApple = [];
  const fetch = async (url, init) => {
    if (String(url).includes('itunes.apple.com')) appelsApple.push(horloge.maintenant().getTime());
    return vrai(url, init);
  };
  const n = await bancNuit({ fetch, app: { famillesCollecte: ['auteurs-lus'], quotaGoogle: 5 } });
  horloge.maintenant = n.b.maintenant;
  const google = () => vrai.appels.filter((a) => a.url.includes('googleapis.com')).length;
  // Trois recherches dans la journée du 12 : 3 appels à Google sur 5.
  for (const auteur of ['M.C. Beaton', 'Donna Leon', 'Jean-Luc Bannalec']) await n.lu((await n.livresDe(auteur))[0].id, 'aime');
  assert.equal(google(), 3);

  n.b.regler('2026-12-13T02:30:00Z');
  const nuit = await n.b.app.collecteNocturne.passer();
  assert.equal(nuit.faites.length, 3);
  assert.equal(nuit.arret, null, 'Google à court de quota n’arrête pas la collecte');
  assert.equal(google(), 5, 'pas plus de 5 appels à Google sur 24 h');
  // Le quota atteint vaut aussi pour la recherche.
  await n.livresDe('M.C. Beaton');
  assert.equal(google(), 5);

  n.b.regler('2026-12-14T02:30:00Z'); // 24 h plus tard, le quota est revenu
  await n.b.app.collecte({ forcer: true });
  assert.equal(google(), 8, 'le quota revient au bout de 24 h');

  // Apple : jamais plus de 20 appels sur une minute glissante (horloge du banc).
  for (const t of appelsApple) assert.ok(appelsApple.filter((u) => u > t - 60_000 && u <= t).length <= 20);
});

/** Un fetch qui rejoue les enregistrements, avec une panne qu'on allume et des réponses qu'on retouche. */
function sourcesReglables(...enregistrements) {
  const vrai = rejouer(...enregistrements);
  const etat = { panne: null, retoucher: (url, texte) => texte };
  const fetch = async (url, init) => {
    if (etat.panne && String(url).includes(etat.panne)) throw new Error(`${etat.panne} en panne`);
    const res = await vrai(url, init);
    if (!/itunes\.apple\.com|\/api\/SRU|googleapis\.com/.test(String(url))) return res;
    return new Response(etat.retoucher(String(url), await res.text()), { status: res.status, headers: res.headers });
  };
  return Object.assign(fetch, { appels: vrai.appels, etat });
}

test('une source en panne arrête la nuit proprement ; la nuit suivante reprend où elle s’était arrêtée', async () => {
  const fetch = sourcesReglables('auteur-mc-beaton', 'auteur-donna-leon');
  const n = await bancNuit({ fetch, app: { famillesCollecte: ['auteurs-lus'] } });
  await n.lu((await n.livresDe('M.C. Beaton'))[0].id, 'aime');
  await n.lu((await n.livresDe('Donna Leon'))[0].id);

  fetch.etat.panne = 'itunes.apple.com';
  n.b.regler('2026-12-13T02:30:00Z');
  const premiere = await n.b.app.collecteNocturne.passer();
  assert.deepEqual(premiere.faites, []);
  assert.deepEqual(premiere.arret, { demande: 'M.C. Beaton', sources: ['apple'] });
  assert.ok(n.b.journal.some((m) => m.includes('Collecte de la nuit') && m.includes('M.C. Beaton')));

  fetch.etat.panne = null;
  n.b.regler('2026-12-14T02:30:00Z');
  const seconde = await n.b.app.collecteNocturne.passer();
  assert.deepEqual(seconde.faites, ['M.C. Beaton', 'Donna Leon']);
  assert.equal(seconde.arret, null);
});

test('la nouveauté d’un auteur lu entre dans la réserve à la collecte suivante, sans doublon', async () => {
  // La première semaine, Apple ne connaît pas encore le tome 37 d'Agatha Raisin.
  const fetch = sourcesReglables('auteur-mc-beaton');
  fetch.etat.retoucher = (url, texte) => {
    if (!url.includes('itunes.apple.com')) return texte;
    const j = JSON.parse(texte);
    j.results = j.results.filter((r) => !r.trackName.includes("Meurtre à l'heure du thé"));
    return JSON.stringify(j);
  };
  const n = await bancNuit({ fetch, app: { famillesCollecte: ['auteurs-lus'] } });
  const [beaton1, beaton2] = await n.livresDe('M.C. Beaton');
  await n.lu(beaton1.id, 'aime');
  await n.lu(beaton2.id, 'aime');
  n.b.regler('2026-12-13T02:30:00Z');
  const avant = await n.b.app.collecteNocturne.passer();
  assert.ok(avant.nouveaux > 30);

  fetch.etat.retoucher = (url, texte) => texte;
  n.b.regler('2026-12-20T02:30:00Z'); // une semaine plus tard, l'auteur est refait
  const apres = await n.b.app.collecteNocturne.passer();
  assert.deepEqual(apres.faites, ['M.C. Beaton']);
  assert.equal(apres.nouveaux, 1, 'seul le nouveau livre entre : les autres y sont déjà');

  n.b.regler('2026-12-20T08:00:00Z');
  const suggestions = await n.toutes();
  const nouveau = suggestions.filter((s) => s.titre === "Meurtre à l'heure du thé");
  assert.equal(nouveau.length, 1);
  assert.equal(nouveau[0].raison, 'Le nouveau M.C. Beaton');
  assert.equal(new Set(suggestions.map((s) => s.id)).size, suggestions.length, 'aucun livre en double');
});

test('une nuit couvre toutes les familles de la spec : auteurs lus, auteurs proches, liste blanche, genres Apple, « chat »', async () => {
  const fetch = rejouer('auteur-donna-leon', 'collecte-familles');
  const n = await bancNuit({ fetch });
  // Lili a aimé une dizaine de Donna Leon.
  for (const l of (await n.livresDe('Donna Leon')).slice(0, 12)) await n.lu(l.id, 'aime');

  n.b.regler('2026-12-13T02:30:00Z');
  const bilan = await n.b.app.collecteNocturne.passer();
  assert.deepEqual(fetch.manquants, []);
  assert.equal(bilan.arret, null);
  assert.deepEqual(bilan.faites, [
    // Le catalogue des auteurs lus.
    'Donna Leon',
    // Auteurs proches : éditeur et collection de ses livres aimés (pas la
    // collection « Une enquête du commissaire Brunetti », qui n'est que la sienne,
    // ni les éditeurs généralistes comme Calmann-Lévy ou Points).
    'Calmann-Lévy noir',
    'Points Policier',
    // Liste blanche d'éditeurs et de collections, à la BnF.
    'Éditions du Palémon',
    'Éditions Alain Bargain',
    'Presses de la Cité, Terres de France',
    '10/18, polar',
    'Charleston',
    // Genres Apple.
    'Mystères cozy (« cosy mystery »)',
    'Mystères cozy (« polar cosy »)',
    'Détectives féminins (« enquêtrice »)',
    'Détectives féminins (« détective »)',
    // Le mot-clé « chat ».
    '« chat » à la BnF',
    '« chat enquête » chez Apple',
    '« chat roman » chez Apple',
  ]);
  // Les requêtes BnF sont incrémentales : les notices modifiées depuis le 1er juin.
  for (const { url } of fetch.appels.filter((a) => a.url.includes('bib.publisher'))) {
    assert.match(decodeURIComponent(url), /bib\.lastmodificationdate\+>\+"20260601"/);
  }

  n.b.regler('2026-12-13T08:00:00Z');
  const suggestions = await n.toutes();
  const de = (auteur) => suggestions.filter((s) => s.auteur === auteur).map((s) => s.titre);
  // Un auteur proche, présenté comme tel.
  assert.ok(suggestions.some((s) => s.auteur !== 'Donna Leon' && s.raison === 'Dans la veine de Donna Leon'));
  // Un polar breton du Palémon, dont l'auteur n'est noté qu'en zone 702 de la notice.
  assert.ok(de('Christian Blanchard').includes('Sombres passés'));
  // Des « Mystères cozy » d'Apple.
  assert.ok(de('Fiona Grace').length > 0);
  // Des romans avec un chat.
  assert.ok(suggestions.filter((s) => s.raison === 'Avec un chat').length >= 10);
  // Aucun livre sans auteur.
  assert.ok(suggestions.every((s) => s.auteur));
});
