// Écran de tri : les lectures importées « à trier », rangées par auteur, et
// les choix de Lili (❤️, 😐, 📥, « Passer », « J'arrête pour aujourd'hui »).
// Les lectures viennent de la vraie route d'import, sur des livres inconnus :
// aucun appel aux sources.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { banc } from './banc.mjs';

const IMPORTES = [
  { ligne: 'a.mobi', titre: 'Acqua alta', auteur: 'Donna Leon', serie: 'Brunetti', tome: 5 },
  { ligne: 'b.mobi', titre: 'Qui prend la mouche', auteur: 'M.C. Beaton', serie: 'Hamish Macbeth', tome: 1 },
  { ligne: 'c.mobi', titre: 'Mort à la Fenice', auteur: 'Donna Leon', serie: 'Brunetti', tome: 1 },
  { ligne: 'd.mobi', titre: 'Les fantômes du Finistère', auteur: 'Jean-Luc Bannalec', serie: 'Commissaire Dupin', tome: 11 },
  { ligne: 'e.mobi', titre: 'Le Bal des sirènes', auteur: 'Donna Leon', serie: null, tome: null },
  { ligne: 'f.mobi', titre: 'Qui va à la chasse', auteur: 'M.C. Beaton', serie: 'Hamish Macbeth', tome: 2 },
];

async function bancTri() {
  const b = banc();
  const lili = await b.compteConnecte('Lili');
  const appeler = async (methode, chemin, corps, cookie = lili.cookie) => {
    const res = await b.requete(chemin, { method: methode, cookie, accept: 'application/json', corps });
    return { statut: res.status, corps: await res.json() };
  };
  const ids = {};
  for (const l of IMPORTES) {
    const r = await appeler('PUT', '/api/import/lecture', l);
    assert.equal(r.statut, 200);
    ids[l.titre] = r.corps.livre.id;
  }
  const tri = async (cookie) => {
    const r = await appeler('GET', '/api/tri', undefined, cookie);
    assert.equal(r.statut, 200);
    return r.corps;
  };
  const titres = async (cookie) => (await tri(cookie)).livres.map((l) => l.titre);
  return { b, lili, appeler, ids, tri, titres };
}

test('la liste à trier montre chaque livre importé, les auteurs regroupés et les séries dans l’ordre des tomes', async () => {
  const { tri } = await bancTri();
  const { reste, livres } = await tri();
  assert.equal(reste, 6);
  assert.deepEqual(
    livres.map((l) => [l.auteur, l.titre]),
    [
      ['Donna Leon', 'Le Bal des sirènes'],
      ['Donna Leon', 'Mort à la Fenice'],
      ['Donna Leon', 'Acqua alta'],
      ['Jean-Luc Bannalec', 'Les fantômes du Finistère'],
      ['M.C. Beaton', 'Qui prend la mouche'],
      ['M.C. Beaton', 'Qui va à la chasse'],
    ],
  );
  // De quoi l'afficher en grand : couverture (dessinée pour un livre inconnu), série et tome.
  const [, fenice] = livres;
  assert.deepEqual([fenice.serie, fenice.tome], ['Brunetti', 1]);
  assert.equal(fenice.couverture, `/api/livres/${fenice.id}/couverture`);
  assert.equal(fenice.etat.lu.a_trier, true);
});

test('❤️ et 😐 posent l’avis et sortent le livre du tri ; 📥 le remet dans Ma liste « téléchargé »', async () => {
  const { appeler, ids, tri, titres } = await bancTri();
  const aime = await appeler('PUT', `/api/lus/${ids['Mort à la Fenice']}`, { avis: 'aime' });
  assert.deepEqual([aime.statut, aime.corps.etat.lu.avis, aime.corps.etat.lu.a_trier], [200, 'aime', false]);
  const bof = await appeler('PUT', `/api/lus/${ids['Qui prend la mouche']}`, { avis: 'bof' });
  assert.deepEqual([bof.corps.etat.lu.avis, bof.corps.etat.lu.a_trier], ['bof', false]);
  const pasLu = await appeler('POST', `/api/lus/${ids['Acqua alta']}/pas-encore-lu`);
  assert.equal(pasLu.statut, 200);
  assert.equal(pasLu.corps.etat.lu, null);
  assert.equal(pasLu.corps.etat.liste.statut, 'telecharge');

  assert.deepEqual(await titres(), ['Le Bal des sirènes', 'Les fantômes du Finistère', 'Qui va à la chasse']);
  assert.equal((await tri()).reste, 3);
  // Les deux notés restent dans Déjà lus ; le 📥 est dans Ma liste.
  const lus = (await appeler('GET', '/api/lus')).corps.livres.map((l) => l.titre);
  assert.ok(lus.includes('Mort à la Fenice') && lus.includes('Qui prend la mouche') && !lus.includes('Acqua alta'));
  assert.deepEqual((await appeler('GET', '/api/liste')).corps.livres.map((l) => l.titre), ['Acqua alta']);
});

test('« Passer » laisse le livre à trier mais le remet en fin de file : la reprise commence au suivant', async () => {
  const { b, appeler, ids, tri, titres } = await bancTri();
  const passer = (titre) => appeler('POST', `/api/tri/${ids[titre]}/passer`);
  const r = await passer('Le Bal des sirènes');
  assert.equal(r.statut, 200);
  assert.equal(r.corps.reste, 6);
  b.avancer(1000);
  await passer('Mort à la Fenice');
  assert.deepEqual(await titres(), [
    'Acqua alta',
    'Les fantômes du Finistère',
    'Qui prend la mouche',
    'Qui va à la chasse',
    'Le Bal des sirènes',
    'Mort à la Fenice',
  ]);
  assert.equal((await tri()).reste, 6);
  // Passé puis noté : il quitte le tri comme les autres.
  await appeler('PUT', `/api/lus/${ids['Le Bal des sirènes']}`, { avis: 'aime' });
  assert.equal((await tri()).livres.at(-1).titre, 'Mort à la Fenice');
  // On ne passe qu'un livre à trier.
  assert.equal((await passer('Le Bal des sirènes')).statut, 404);
  assert.equal((await appeler('POST', '/api/tri/999999/passer')).statut, 404);
});

test('l’écran s’ouvre tout seul tant qu’il reste des livres, sauf le jour où elle a dit « J’arrête pour aujourd’hui »', async () => {
  const { b, appeler, ids, tri } = await bancTri();
  assert.equal((await tri()).ouvrir, true);
  b.regler('2026-12-12T22:30:00Z'); // 23 h 30 à Paris
  const r = await appeler('POST', '/api/tri/pause');
  assert.equal(r.statut, 200);
  const apres = await tri();
  assert.deepEqual([apres.ouvrir, apres.reste], [false, 6]);
  b.regler('2026-12-13T06:00:00Z'); // le lendemain matin
  assert.equal((await tri()).ouvrir, true);
  // Tout trié : plus rien à ouvrir.
  for (const id of Object.values(ids)) await appeler('PUT', `/api/lus/${id}`, { avis: 'aime' });
  assert.deepEqual(await tri(), { reste: 0, ouvrir: false, livres: [] });
});

test('une lecture ajoutée à la main n’est jamais à trier, et chaque compte a son propre tri', async () => {
  const { b, appeler, ids, tri } = await bancTri();
  const jimmy = await b.compteConnecte('Jimmy');
  assert.equal((await tri(jimmy.cookie)).reste, 0);
  await appeler('PUT', `/api/lus/${ids['Acqua alta']}`, undefined, jimmy.cookie);
  assert.equal((await tri(jimmy.cookie)).reste, 0);
  assert.equal((await tri()).reste, 6);
});
