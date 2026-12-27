// Import depuis les noms de fichiers Kindle : décodage, recherche avec une
// confiance, livres posés sur la liseuse, livres inconnus, idempotence et reprise.
// Les noms de fichiers sont une douzaine de titres publics, jamais la liste
// entière ; les sources sont rejouées depuis de vraies réponses enregistrées.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { banc } from './banc.mjs';
import { ajouterALaReserve } from './reserve.mjs';
import { rejouer } from './enregistrements/rejouer.mjs';

async function bancImport({ enregistrements = [], app } = {}) {
  const sources = rejouer(...enregistrements);
  const b = banc({ fetch: sources, app });
  const lili = await b.compteConnecte('Lili');
  const appeler = async (methode, chemin, corps, cookie = lili.cookie) => {
    const res = await b.requete(chemin, { method: methode, cookie, accept: 'application/json', corps });
    return { statut: res.status, corps: await res.json() };
  };
  const decoder = async (lignes) => {
    const r = await appeler('POST', '/api/import/decoder', { lignes });
    assert.equal(r.statut, 200);
    return r.corps.livres;
  };
  return { b, sources, lili, appeler, decoder };
}

const sansLigne = ({ titre, auteur, serie, tome }) => ({ titre, auteur, serie, tome });

test('le décodage lit titre, auteur, série et tome dans les noms de fichiers réels', async () => {
  const { decoder } = await bancImport();
  const cas = [
    ["affaire Paola, L' - Donna Leon.mobi", { titre: "L'affaire Paola", auteur: 'Donna Leon', serie: null, tome: null }],
    ['Commissaire Dupin T11 _ Les fantomes du Finistere - Jean-Luc Bannalec.mobi',
      { titre: 'Les fantomes du Finistere', auteur: 'Jean-Luc Bannalec', serie: 'Commissaire Dupin', tome: 11 }],
    ['Enquetes en Bretagne - 03 - Meurtres a la Brasserie Celtique - Alex Nicol.mobi',
      { titre: 'Meurtres a la Brasserie Celtique', auteur: 'Alex Nicol', serie: 'Enquetes en Bretagne', tome: 3 }],
    ['Death Club (La serie de thrillers Warriors t. 9) (French Edition) - Ty Patterson.mobi',
      { titre: 'Death Club', auteur: 'Ty Patterson', serie: 'La serie de thrillers Warriors', tome: 9 }],
    ['Code Mortel (Un thriller FBI Remi Laurent - Livre 1) (French Edition) - Ava Strong.azw3',
      { titre: 'Code Mortel', auteur: 'Ava Strong', serie: 'Thriller FBI Remi Laurent', tome: 1 }],
    ['Code Trompeur (Un thriller FBI Remi Laurent - Livre 5) (French Edition), Le - Ava Strong.azw3',
      { titre: 'Le Code Trompeur', auteur: 'Ava Strong', serie: 'Thriller FBI Remi Laurent', tome: 5 }],
    ['Carantec a corps perdu - Jean-Louis Kerguillec.mobi',
      { titre: 'Carantec a corps perdu', auteur: 'Jean-Louis Kerguillec', serie: null, tome: null }],
    ['Harry Hole 03 Rouge-Gorge - Nesbo,Jo.mobi', { titre: 'Rouge-Gorge', auteur: 'Jo Nesbo', serie: 'Harry Hole', tome: 3 }],
    ['Bras de fer - Beaton M.C_.mobi', { titre: 'Bras de fer', auteur: 'M.C. Beaton', serie: null, tome: null }],
    ['Hamish Macbeth T22 _ Coup de balai - M. C. Beaton & M.C. Beaton.mobi',
      { titre: 'Coup de balai', auteur: 'M.C. Beaton', serie: 'Hamish Macbeth', tome: 22 }],
    ['Hamish Macbeth 14 - Sous le feu des projecteurs - M. C. Beaton.pdf',
      { titre: 'Sous le feu des projecteurs', auteur: 'M.C. Beaton', serie: 'Hamish Macbeth', tome: 14 }],
    ['Dictionnaire francais Cordial (French Edition) - Synapse Developpement.azw',
      { titre: 'Dictionnaire francais Cordial', auteur: 'Synapse Developpement', serie: null, tome: null }],
    ["enquetes de l'inspectrice Josie Quinn T3 _ La tombe de sa mere, Les - Lisa Regan.mobi",
      { titre: 'La tombe de sa mere', auteur: 'Lisa Regan', serie: "Les enquetes de l'inspectrice Josie Quinn", tome: 3 }],
    // Les autres formes acceptées : « Titre - Auteur » et le titre seul.
    ['Nymphéas noirs - Michel Bussi', { titre: 'Nymphéas noirs', auteur: 'Michel Bussi', serie: null, tome: null }],
    ["D'autres printemps", { titre: "D'autres printemps", auteur: '', serie: null, tome: null }],
  ];
  const livres = await decoder(cas.map(([ligne]) => ligne));
  assert.deepEqual(
    livres.map((l) => [l.ligne, sansLigne(l)]),
    cas,
  );
  assert.ok(livres.every((l) => l.importe === null));
});

test('une liste harmonise les graphies : auteur inversé ou abrégé, ligne « Auteur - Titre », série', async () => {
  const { decoder } = await bancImport();
  const livres = await decoder([
    'Acqua alta - Donna Leon.mobi',
    'Brunetti passe a table - Leon Donna.mobi',
    'Fatal remede (Suspense Crime) (French Edition) - Leon,Donna.mobi',
    'Feu a volonte - Leon.mobi',
    'Donna Leon - Les Ombres de Venise.mobi',
    'Hamish Macbeth T1 _ Qui prend la mouche - M.C. Beaton.mobi',
    'Hamish Macbeth T2 _ Qui va a la chasse - M.C. Beaton.mobi',
    "Hamish MacBeth - 03 - Qui s'y frotte s'y pique - M.C. Beaton.mobi",
    'chat du rabbin T5, Le - Joann Sfar.mobi',
  ]);
  assert.deepEqual(livres.map(sansLigne), [
    { titre: 'Acqua alta', auteur: 'Donna Leon', serie: null, tome: null },
    { titre: 'Brunetti passe a table', auteur: 'Donna Leon', serie: null, tome: null },
    { titre: 'Fatal remede', auteur: 'Donna Leon', serie: null, tome: null },
    { titre: 'Feu a volonte', auteur: 'Donna Leon', serie: null, tome: null },
    { titre: 'Les Ombres de Venise', auteur: 'Donna Leon', serie: null, tome: null },
    { titre: 'Qui prend la mouche', auteur: 'M.C. Beaton', serie: 'Hamish Macbeth', tome: 1 },
    { titre: 'Qui va a la chasse', auteur: 'M.C. Beaton', serie: 'Hamish Macbeth', tome: 2 },
    { titre: "Qui s'y frotte s'y pique", auteur: 'M.C. Beaton', serie: 'Hamish Macbeth', tome: 3 },
    { titre: 'Le chat du rabbin T5', auteur: 'Joann Sfar', serie: 'Le chat du rabbin', tome: 5 },
  ]);
});

test('chaque livre reçoit une confiance : sûr, douteux, introuvable, ou à retenter si une source manque', async () => {
  const { decoder, appeler } = await bancImport({ enregistrements: ['import-fichiers', 'd-autres-printemps'] });
  const chercher = async (ligne) => {
    const [livre] = await decoder([ligne]);
    const r = await appeler('POST', '/api/import/chercher', livre);
    assert.equal(r.statut, 200);
    return r.corps;
  };

  // Trouvés à coup sûr, malgré les accents perdus, l'article déplacé et les graphies d'auteur.
  const dupin = await chercher('Commissaire Dupin T11 _ Les fantomes du Finistere - Jean-Luc Bannalec.mobi');
  assert.equal(dupin.confiance, 'sure');
  assert.equal(dupin.livre.titre, 'Les fantômes du Finistère');
  assert.equal(dupin.livre.auteur, 'Jean-Luc Bannalec');
  assert.match(dupin.livre.couverture, /^\/api\/livres\/\d+\/couverture$/);
  assert.equal((await chercher("affaire Paola, L' - Donna Leon.mobi")).livre.titre, "L'affaire Paola");
  assert.equal((await chercher('Harry Hole 03 Rouge-Gorge - Nesbo,Jo.mobi')).livre.auteur, 'Jo Nesbø');
  const balai = await chercher('Hamish Macbeth T22 _ Coup de balai - M. C. Beaton & M.C. Beaton.mobi');
  assert.equal(balai.confiance, 'sure');
  assert.equal(balai.livre.tome, 22);
  assert.equal((await chercher('Bras de fer - Beaton M.C_.mobi')).confiance, 'sure');
  assert.equal((await chercher('Carantec a corps perdu - Jean-Louis Kerguillec.mobi')).confiance, 'sure');

  // Aucune source ne le connaît : il sera gardé comme livre inconnu.
  const regan = await chercher("enquetes de l'inspectrice Josie Quinn T3 _ La tombe de sa mere, Les - Lisa Regan.mobi");
  assert.deepEqual([regan.confiance, regan.livre, regan.candidats], ['introuvable', null, []]);

  // Un titre seul : des candidats à faire choisir, jamais un choix sûr.
  const printemps = await chercher("D'autres printemps");
  assert.equal(printemps.confiance, 'douteuse');
  assert.equal(printemps.livre, null);
  assert.ok(printemps.candidats.some((l) => l.titre === "D'autres printemps"));

  // Les sources ne répondent pas (pas d'enregistrement) : on retentera plus tard.
  const panne = await chercher('Le Mystere de la chambre jaune - Gaston Leroux.mobi');
  assert.equal(panne.confiance, 'indisponible');
  assert.deepEqual(panne.erreurs.sort(), ['apple', 'bnf']);
});

test('le quota quotidien de Google Books est respecté : au-delà, Google attend le lendemain', async () => {
  const { b, sources, appeler } = await bancImport({
    enregistrements: ['livre-l-elu-romain-gary'],
    app: { cleGoogle: 'cle-google-de-test', quotaGoogle: 2 },
  });
  const appelsGoogle = () => sources.appels.filter((a) => a.url.includes('googleapis')).length;
  const chercher = async () => (await appeler('POST', '/api/import/chercher', { titre: "L'elu", auteur: 'Romain Gary' })).corps;
  // Aucune des trois sources n'a ce livre (Gary n'a pas écrit « L'élu »).
  // Google est demandé deux fois : la requête précise, puis la recherche libre.
  assert.equal((await chercher()).confiance, 'introuvable');
  assert.equal(appelsGoogle(), 2);
  // Quota atteint : la BnF et Apple répondent seules ; sans l'avis de Google,
  // le livre n'est pas déclaré inconnu mais remis à plus tard.
  const sansGoogle = await chercher();
  assert.equal(appelsGoogle(), 2);
  assert.deepEqual(sansGoogle.erreurs, ['google']);
  assert.equal(sansGoogle.confiance, 'indisponible');
  b.avancer(24 * 3600 * 1000);
  assert.equal((await chercher()).confiance, 'introuvable');
  assert.equal(appelsGoogle(), 4);
});

test('un titre sans ses accents, que la requête précise de Google rate, est retrouvé par la recherche libre', async () => {
  const { appeler } = await bancImport({ enregistrements: ['livre-la-tombe-de-sa-mere'], app: { cleGoogle: 'cle-google-de-test' } });
  const { corps } = await appeler('POST', '/api/import/chercher', { titre: 'La tombe de sa mere', auteur: 'Lisa Regan' });
  assert.equal(corps.confiance, 'sure');
  assert.equal(corps.livre.titre.toLowerCase(), 'la tombe de sa mère');
  assert.equal(corps.livre.auteur, 'Lisa Regan');
});

test('l’import pose les livres sur la liseuse sans les dire lus, garde les livres inconnus et ne fait jamais de doublon', async () => {
  const { b, lili, decoder, appeler } = await bancImport({ enregistrements: ['import-fichiers'] });
  const lignes = [
    'Commissaire Dupin T11 _ Les fantomes du Finistere - Jean-Luc Bannalec.mobi',
    'Death Club (La serie de thrillers Warriors t. 9) (French Edition) - Ty Patterson.mobi',
    "enquetes de l'inspectrice Josie Quinn T3 _ La tombe de sa mere, Les - Lisa Regan.mobi",
  ];
  const [dupin, death, regan] = await decoder(lignes);
  const trouve = async (l) => (await appeler('POST', '/api/import/chercher', l)).corps.livre;
  const importer = (corps) => appeler('PUT', '/api/import/livre', corps);

  const r1 = await importer({ ...dupin, livreId: (await trouve(dupin)).id });
  assert.equal(r1.statut, 200);
  assert.equal(r1.corps.nouvelle, true);
  assert.deepEqual([r1.corps.livre.etat.liseuse, r1.corps.livre.etat.lu], [true, null]);
  const r2 = await importer({ ...death, livreId: (await trouve(death)).id });
  // Livre introuvable : gardé comme livre inconnu, avec ce que dit son nom de fichier.
  const r3 = await importer(regan);
  assert.equal(r3.statut, 200);

  const fiche = async (id) => (await appeler('GET', `/api/livres/${id}`)).corps;
  const inconnu = await fiche(r3.corps.livre.id);
  assert.deepEqual(
    [inconnu.titre, inconnu.auteur, inconnu.serie, inconnu.tome, inconnu.resume, inconnu.connu],
    ['La tombe de sa mere', 'Lisa Regan', "Les enquetes de l'inspectrice Josie Quinn", 3, null, false],
  );
  const couverture = await b.requete(inconnu.couverture, { cookie: lili.cookie });
  assert.match(couverture.headers.get('content-type'), /^image\/svg\+xml/);
  const svg = await couverture.text();
  assert.match(svg, /La tombe de sa mere/);
  assert.match(svg, /Lisa Regan/);
  // Un livre connu garde ses sources ; la série vient du nom de fichier quand elles n'en disent rien.
  const club = await fiche(r2.corps.livre.id);
  assert.deepEqual([club.titre, club.serie, club.tome, club.connu], ['Death Club', 'La serie de thrillers Warriors', 9, true]);
  assert.ok(club.editions.every((e) => e.source === 'Apple Books' || e.source === 'BnF'));
  const dupinFiche = await fiche(r1.corps.livre.id);
  assert.deepEqual([dupinFiche.titre, dupinFiche.connu], ['Les fantômes du Finistère', true]);

  // Relancer l'import ne crée rien de plus, et ne touche pas un avis posé entre-temps.
  await appeler('PUT', `/api/lus/${r1.corps.livre.id}`, { avis: 'aime' });
  const encore = await importer({ ...dupin, livreId: r1.corps.livre.id });
  assert.equal(encore.corps.nouvelle, false);
  assert.equal(encore.corps.livre.etat.lu.avis, 'aime');
  assert.equal((await importer(regan)).corps.livre.id, r3.corps.livre.id);
  assert.deepEqual((await appeler('GET', '/api/lus')).corps.livres.map((l) => l.id), [r1.corps.livre.id]);
  const surLiseuse = (await appeler('GET', '/api/liseuse')).corps.livres.map((l) => l.id);
  assert.deepEqual(new Set(surLiseuse), new Set([r2.corps.livre.id, r3.corps.livre.id]), 'un livre lu n’y revient pas');
  assert.deepEqual(
    (await decoder(lignes)).map((l) => l.importe),
    [r1.corps.livre.id, r2.corps.livre.id, r3.corps.livre.id],
  );
  // Un livre gardé comme inconnu devient connu quand une source le trouve : c'est le même livre.
  const [carantec] = await decoder(['Carantec a corps perdu - Jean-Louis Kerguillec.mobi']);
  const garde = (await importer(carantec)).corps.livre;
  assert.equal((await fiche(garde.id)).connu, false);
  const plusTard = await trouve(carantec);
  assert.equal(plusTard.id, garde.id);
  assert.deepEqual([(await fiche(garde.id)).titre, (await fiche(garde.id)).connu], ['Carantec à corps perdu', true]);

  // Un autre compte ne voit pas ces lignes comme importées.
  const autre = await b.compteConnecte('Jimmy');
  const r = await appeler('POST', '/api/import/decoder', { lignes }, autre.cookie);
  assert.ok(r.corps.livres.every((l) => l.importe === null));
});

test('un livre connu seulement en anglais est retenu avec son résumé à traduire, mais n’entre jamais dans la réserve', async () => {
  const { b, appeler } = await bancImport({ enregistrements: ['livre-defending-cain'], app: { cleGoogle: 'cle-google-de-test' } });
  const { corps } = await appeler('POST', '/api/import/chercher', { titre: 'Defending Cain', auteur: 'Ty Patterson' });
  assert.equal(corps.confiance, 'sure');
  assert.equal(corps.livre.titre, 'Defending Cain');
  const { corps: fiche } = await appeler('GET', `/api/livres/${corps.livre.id}`);
  assert.equal(fiche.provenance, 'Google Books');
  assert.ok(fiche.resumeOrigine, 'un résumé que Haiku traduira');
  assert.equal(ajouterALaReserve(b.db, [corps.livre.id], 'test', '2026-12-12T09:00:00Z'), 0);
});

test('la recherche libre garde les petits mots et les initiales : « Pas un doute » de D.K. Hood est retrouvé', async () => {
  const { appeler } = await bancImport({ enregistrements: ['livre-pas-un-doute'], app: { cleGoogle: 'cle-google-de-test' } });
  const { corps } = await appeler('POST', '/api/import/chercher', { titre: 'Pas un doute', auteur: 'D.K. Hood' });
  assert.equal(corps.confiance, 'sure');
  assert.equal(corps.livre.titre, 'Pas un doute');
});
