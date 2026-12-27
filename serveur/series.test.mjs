// Séries et tome suivant : la série et le tome d'un livre viennent des
// sources (titres Apple, collections BnF) et des noms de fichiers importés ;
// le tome suivant d'une série lue passe en tête des suggestions. Les livres
// viennent des vraies réponses des sources, rejouées.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { banc } from './banc.mjs';
import { rejouer } from './enregistrements/rejouer.mjs';

const ENREGISTREMENTS = ['auteur-mc-beaton', 'auteur-dk-hood', 'auteur-donna-leon', 'auteur-jean-luc-bannalec', 'auteur-virginie-grimaldi'];

/** Un banc dont le fetch rejoue les catalogues des cinq auteurs de la réserve. */
async function bancSeries() {
  const b = banc({ fetch: rejouer(...ENREGISTREMENTS), app: { cleGoogle: 'cle-google-de-test' } });
  const lecteur = async (prenom) => {
    const compte = await b.compteConnecte(prenom);
    const appeler = (chemin, init = {}) => b.requete(chemin, { cookie: compte.cookie, accept: 'application/json', ...init });
    const lire = async (chemin, init) => {
      const res = await appeler(chemin, init);
      assert.equal(res.status, 200, chemin);
      return res.json();
    };
    return {
      ...compte,
      appeler,
      lire,
      fiche: (id) => lire(`/api/livres/${id}`),
      catalogue: (auteur) => lire(`/api/chercher?${new URLSearchParams({ auteur })}`),
      lu: (id, avis) => appeler(`/api/lus/${id}`, { method: 'PUT', corps: avis ? { avis } : undefined }),
      enListe: (id) => appeler(`/api/liste/${id}`, { method: 'PUT' }),
      importer: (corps) => lire('/api/import/livre', { method: 'PUT', corps }),
      duJour: () => lire('/api/suggestions'),
      encore: () => lire('/api/suggestions/encore', { method: 'POST' }),
      reagir: (id, reaction) => appeler(`/api/suggestions/${id}/reaction`, { method: 'PUT', corps: { reaction } }),
    };
  };
  // Les livres rangés par la collecte, lus par l'API : un compte témoin tire
  // toutes les suggestions que la réserve peut lui donner.
  const ids = new Map();
  const collecte = async () => {
    const bilan = await b.app.collecte();
    const temoin = await lecteur('Témoin');
    const tires = [...(await temoin.duJour()).suggestions];
    for (let i = 0; i < 300; i++) {
      const { suggestions } = await temoin.encore();
      if (!suggestions.length) break;
      tires.push(...suggestions);
    }
    for (const s of tires) ids.set(s.titre, s.id);
    return bilan;
  };
  /** L'identifiant du livre de la réserve qui porte ce titre (pour préparer les lectures). */
  const idDe = (titre) => {
    assert.ok(ids.has(titre), `« ${titre} » n'est pas dans la réserve`);
    return ids.get(titre);
  };
  return { b, lecteur, idDe, collecte };
}

test('la fiche montre la série et le tome lus dans les titres Apple', async () => {
  const { lecteur, idDe, collecte } = await bancSeries();
  const lili = await lecteur('Lili');
  await collecte();
  const eaux = await lili.fiche(idDe('Eaux troubles'));
  assert.equal(eaux.serie, 'Hamish Macbeth');
  assert.equal(eaux.tome, 15);
  // « Les Enquêtes de Lady Rose - tome 3 - Raison et châtiments »
  const raison = await lili.fiche(idDe('Raison et châtiments'));
  assert.equal(raison.serie, 'Les Enquêtes de Lady Rose');
  assert.equal(raison.tome, 3);
});

test('un nom de fichier complète le tome que les sources taisent, même quand il nomme la série autrement', async () => {
  const { lecteur, idDe, collecte } = await bancSeries();
  const lili = await lecteur('Lili');
  await collecte();
  // La BnF range ce livre dans « Une enquête du commissaire Dupin », sans numéro.
  const id = idDe('Les fantômes du Finistère');
  const avant = await lili.fiche(id);
  assert.equal(avant.serie, 'Une enquête du commissaire Dupin');
  assert.equal(avant.tome, null);
  await lili.importer({
    ligne: 'Commissaire Dupin T11 _ Les fantomes du Finistere - Jean-Luc Bannalec.mobi',
    livreId: id,
    titre: 'Les fantomes du Finistere',
    auteur: 'Jean-Luc Bannalec',
    serie: 'Commissaire Dupin',
    tome: 11,
  });
  const apres = await lili.fiche(id);
  assert.equal(apres.serie, 'Une enquête du commissaire Dupin');
  assert.equal(apres.tome, 11);
});

test('le tome suivant : le plus petit tome connu non lu, non en liste et non écarté, au-dessus du plus haut tome lu ; il passe en tête', async () => {
  const { b, lecteur, idDe, collecte } = await bancSeries();
  const lili = await lecteur('Lili');
  await collecte();
  // Hamish Macbeth : tomes 1, 2, 3 et 9 lus (les tomes 4 à 8 sont derrière elle).
  for (const titre of ['Qui prend la mouche', 'Qui va à la chasse', "Qui s'y frotte s'y pique"]) await lili.lu(idDe(titre), 'aime');
  await lili.lu(idDe('Petits crimes entre voisins'));
  // Le tome 10 est déjà dans sa liste, le tome 11 écarté : le suivant est le 12.
  await lili.enListe(idDe('Bourreau des coeurs'));
  await lili.reagir(idDe('La Paix des ménages'), 'pas-pour-moi');

  b.regler('2026-12-12T10:00:00Z');
  const [premiere] = (await lili.duJour()).suggestions;
  assert.equal(premiere.titre, 'Bras de fer');
  assert.equal(premiere.serie, 'Hamish Macbeth');
  assert.equal(premiere.tome, 12);
  assert.equal(premiere.critere, 'tome-suivant');
  assert.equal(premiere.raison, 'Tome 12 de Hamish Macbeth');
});

test('au plus un tome suivant par série de 3 : la seconde série attend « Encore »', async () => {
  const { b, lecteur, idDe, collecte } = await bancSeries();
  const lili = await lecteur('Lili');
  await collecte();
  await lili.lu(idDe('Qui prend la mouche'), 'aime'); // Hamish Macbeth 1
  await lili.lu(idDe('La Quiche fatale'), 'aime'); // Agatha Raisin enquête 1
  b.regler('2026-12-12T10:00:00Z');
  const series = [(await lili.duJour()).suggestions];
  for (let i = 0; i < 3; i++) series.push((await lili.encore()).suggestions);
  for (const serie of series) assert.ok(serie.filter((s) => s.critere === 'tome-suivant').length <= 1, serie.map((s) => s.raison).join(' | '));
  const suivants = series.flat().filter((s) => s.critere === 'tome-suivant');
  assert.deepEqual(new Set(suivants.map((s) => s.raison)), new Set(['Tome 2 d’Agatha Raisin enquête', 'Tome 2 de Hamish Macbeth']));
  assert.equal(suivants.length, 2);
  assert.equal(series[0][0].critere, 'tome-suivant');
});

test('deux « Bof » de suite dans une série coupent ses tomes suivants', async () => {
  const { b, lecteur, idDe, collecte } = await bancSeries();
  const [coupee, reprise] = [await lecteur('Lili'), await lecteur('Lila')];
  await collecte();
  // Lili : tomes 1 aimé, 2 et 3 « Bof ». Lila : 2 « Bof », 3 aimé, 4 « Bof » ; elle continue.
  await coupee.lu(idDe('Qui prend la mouche'), 'aime');
  await coupee.lu(idDe('Qui va à la chasse'), 'bof');
  await coupee.lu(idDe("Qui s'y frotte s'y pique"), 'bof');
  await reprise.lu(idDe('Qui va à la chasse'), 'bof');
  await reprise.lu(idDe("Qui s'y frotte s'y pique"), 'aime');
  await reprise.lu(idDe('Qui a une taille de guêpe'), 'bof');
  b.regler('2026-12-12T10:00:00Z');
  const tires = async (l) => {
    const t = (await l.duJour()).suggestions;
    for (let i = 0; i < 4; i++) t.push(...(await l.encore()).suggestions);
    return t;
  };
  assert.deepEqual((await tires(coupee)).filter((s) => s.critere === 'tome-suivant'), []);
  const [premiere] = await tires(reprise);
  assert.equal(premiere.raison, 'Tome 5 de Hamish Macbeth');
});

test('une série dont aucune source ne connaît les tomes ne propose rien', async () => {
  const { b, lecteur, idDe, collecte } = await bancSeries();
  const lili = await lecteur('Lili');
  await collecte();
  // Le tome 11 du commissaire Dupin, d'après son nom de fichier ; les sources ne numérotent pas les autres.
  await lili.importer({
    ligne: 'Commissaire Dupin T11 _ Les fantomes du Finistere - Jean-Luc Bannalec.mobi',
    livreId: idDe('Les fantômes du Finistère'),
    titre: 'Les fantomes du Finistere',
    auteur: 'Jean-Luc Bannalec',
    serie: 'Commissaire Dupin',
    tome: 11,
  });
  await lili.lu(idDe('Les fantômes du Finistère'), 'aime');
  b.regler('2026-12-12T10:00:00Z');
  const tires = (await lili.duJour()).suggestions;
  for (let i = 0; i < 4; i++) tires.push(...(await lili.encore()).suggestions);
  assert.ok(tires.some((s) => s.auteur === 'Jean-Luc Bannalec'), 'Bannalec reste suggéré');
  assert.deepEqual(tires.filter((s) => s.critere === 'tome-suivant'), []);
});

test('un livre lu que les sources ignorent compte dans sa série, nommée autrement par son fichier', async () => {
  const { b, lecteur, collecte } = await bancSeries();
  const lili = await lecteur('Lili');
  await collecte();
  // Un livre inconnu : « Agatha Raisin » dans le nom de fichier, « Agatha Raisin enquête » chez Apple.
  const { livre } = await lili.importer({
    ligne: 'Agatha Raisin T5 _ Un titre que personne ne connait - M.C. Beaton.mobi',
    titre: 'Un titre que personne ne connait',
    auteur: 'M.C. Beaton',
    serie: 'Agatha Raisin',
    tome: 5,
  });
  await lili.lu(livre.id);
  b.regler('2026-12-12T10:00:00Z');
  const [premiere] = (await lili.duJour()).suggestions;
  assert.equal(premiere.titre, 'Vacances tous risques');
  assert.equal(premiere.raison, 'Tome 6 d’Agatha Raisin enquête');
});
