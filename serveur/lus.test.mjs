// Déjà lus : les lectures d'un compte, leur avis et leur petit mot. Les livres
// arrivent au catalogue par une vraie recherche, rejouée depuis les enregistrements.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { banc } from './banc.mjs';
import { rejouer } from './enregistrements/rejouer.mjs';

/** Un banc avec Lili connectée et les livres d'une recherche rangés au catalogue. */
async function bancLus() {
  const b = banc({ fetch: rejouer('michel-bussi'), app: { cleGoogle: 'cle-google-de-test' } });
  const lili = await b.compteConnecte('Lili');
  const appeler = (chemin, init = {}, cookie = lili.cookie) => b.requete(chemin, { cookie, accept: 'application/json', ...init });
  const lire = async (chemin, cookie = lili.cookie) => {
    const res = await appeler(chemin, {}, cookie);
    assert.equal(res.status, 200, chemin);
    return res.json();
  };
  const { livres } = await lire('/api/chercher?q=Michel+Bussi');
  assert.ok(livres.length >= 4);
  b.regler('2026-12-12T10:00:00Z'); // les pauses de la recherche ont avancé l'horloge
  return {
    b,
    lili,
    livres,
    lire,
    appeler,
    lu: (id, corps, cookie) => appeler(`/api/lus/${id}`, { method: 'PUT', corps }, cookie),
    supprimer: (id, cookie) => appeler(`/api/lus/${id}`, { method: 'DELETE' }, cookie),
    pasEncoreLu: (id, cookie) => appeler(`/api/lus/${id}/pas-encore-lu`, { method: 'POST' }, cookie),
    dejaLus: (q, cookie) => lire(q ? `/api/lus?${new URLSearchParams({ q })}` : '/api/lus', cookie),
    ajouterALaListe: (id, statut) => appeler(`/api/liste/${id}`, { method: 'PUT', corps: statut ? { statut } : undefined }),
    maListe: () => lire('/api/liste'),
  };
}

test('un livre ajouté aux lus depuis sa fiche arrive dans Déjà lus, sans doublon au deuxième ajout', async () => {
  const { b, livres, lu, dejaLus } = await bancLus();
  const livre = livres[0];
  const res = await lu(livre.id);
  assert.equal(res.status, 200);
  assert.deepEqual((await res.json()).etat.lu, { avis: null, mot: null, ajoute_le: '2026-12-12T10:00:00.000Z', a_trier: false });
  b.avancer(60_000);
  assert.equal((await lu(livre.id)).status, 200);
  const { livres: lus } = await dejaLus();
  assert.deepEqual(
    lus.map((l) => [l.id, l.titre, l.etat.lu.ajoute_le]),
    [[livre.id, livre.titre, '2026-12-12T10:00:00.000Z']],
  );
  assert.equal(lus[0].couverture, `/api/livres/${livre.id}/couverture`);
});

test('« Je l’ai lu » sur une envie crée la lecture et retire le livre de Ma liste', async () => {
  const { livres, lu, ajouterALaListe, maListe, dejaLus } = await bancLus();
  const [envie, autre] = livres;
  await ajouterALaListe(envie.id, 'telecharge');
  await ajouterALaListe(autre.id);
  const res = await lu(envie.id);
  assert.equal(res.status, 200);
  const { etat } = await res.json();
  assert.equal(etat.liste, null);
  assert.equal(etat.lu.avis, null);
  assert.deepEqual((await maListe()).livres.map((l) => l.id), [autre.id]);
  assert.deepEqual((await dejaLus()).livres.map((l) => l.id), [envie.id]);
});

test('l’avis aimé ou bof se pose, se change et se retire ; le petit mot s’enregistre et se modifie', async () => {
  const { livres, lu, dejaLus } = await bancLus();
  const livre = livres[0];
  await lu(livre.id);
  const lire = async (res) => {
    assert.equal(res.status, 200);
    return (await res.json()).etat.lu;
  };
  assert.equal((await lire(await lu(livre.id, { avis: 'aime' }))).avis, 'aime');
  assert.equal((await lire(await lu(livre.id, { avis: 'bof' }))).avis, 'bof');
  assert.equal((await lire(await lu(livre.id, { avis: null }))).avis, null);
  await lu(livre.id, { avis: 'aime' });
  // Le mot ne touche pas à l'avis, et inversement.
  const avecMot = await lire(await lu(livre.id, { mot: '  Le chat du voisin est génial.  ' }));
  assert.deepEqual([avecMot.avis, avecMot.mot], ['aime', 'Le chat du voisin est génial.']);
  await lu(livre.id, { mot: 'Relu à Noël.' });
  await lu(livre.id, { avis: 'bof' });
  assert.deepEqual(
    (await dejaLus()).livres.map((l) => [l.etat.lu.avis, l.etat.lu.mot]),
    [['bof', 'Relu à Noël.']],
  );
  // Un mot vide l'efface ; un avis inconnu est refusé.
  assert.equal((await lire(await lu(livre.id, { mot: '   ' }))).mot, null);
  assert.equal((await lu(livre.id, { avis: 'adore' })).status, 400);
  assert.equal((await lu(livre.id, { mot: 42 })).status, 400);
  assert.equal((await dejaLus()).livres[0].etat.lu.avis, 'bof');
});

test('« Pas encore lu » retire la lecture et remet le livre dans Ma liste « téléchargé »', async () => {
  const { livres, lu, pasEncoreLu, ajouterALaListe, maListe, dejaLus } = await bancLus();
  const [livre, autre] = livres;
  await lu(livre.id, { avis: 'aime', mot: 'Super.' });
  await lu(autre.id);
  await ajouterALaListe(livres[2].id);
  const res = await pasEncoreLu(livre.id);
  assert.equal(res.status, 200);
  const { etat } = await res.json();
  assert.equal(etat.lu, null);
  assert.equal(etat.liste.statut, 'telecharge');
  assert.deepEqual((await dejaLus()).livres.map((l) => l.id), [autre.id]);
  assert.deepEqual(
    (await maListe()).livres.map((l) => [l.id, l.etat.liste.statut]),
    [[livres[2].id, 'a-chercher'], [livre.id, 'telecharge']],
  );
  // Sur un livre qui n'est pas lu, rien ne bouge.
  assert.equal((await pasEncoreLu(livres[3].id)).status, 404);
  assert.equal((await maListe()).livres.length, 2);
});

test('une lecture se supprime, sans revenir dans Ma liste ; la supprimer deux fois ne gêne pas', async () => {
  const { livres, lu, supprimer, maListe, dejaLus } = await bancLus();
  await lu(livres[0].id, { avis: 'bof' });
  await lu(livres[1].id);
  const res = await supprimer(livres[0].id);
  assert.equal(res.status, 200);
  assert.deepEqual((await res.json()).etat, { liste: null, lu: null, reaction: null });
  assert.equal((await supprimer(livres[0].id)).status, 200);
  assert.deepEqual((await dejaLus()).livres.map((l) => l.id), [livres[1].id]);
  assert.deepEqual((await maListe()).livres, []);
  // Relu plus tard, il revient sans son ancien avis.
  assert.equal((await (await lu(livres[0].id)).json()).etat.lu.avis, null);
});

test('la recherche et la fiche disent « déjà lu » avec l’avis', async () => {
  const { livres, lire, lu } = await bancLus();
  await lu(livres[1].id, { avis: 'aime' });
  const { livres: resultats } = await lire('/api/chercher?q=Michel+Bussi');
  const etats = new Map(resultats.map((l) => [l.id, l.etat]));
  assert.equal(etats.get(livres[1].id).lu.avis, 'aime');
  assert.equal(etats.get(livres[0].id).lu, null);
  assert.equal((await lire(`/api/livres/${livres[1].id}`)).etat.lu.avis, 'aime');
  assert.equal((await lire(`/api/livres/${livres[0].id}`)).etat.lu, null);
});

test('Déjà lus range du plus récent au plus ancien et cherche dans les lectures, sans accents ni majuscules', async () => {
  const { b, livres, lu, dejaLus } = await bancLus();
  const [a, c, d] = livres.slice(0, 3);
  for (const l of [a, c, d]) {
    await lu(l.id);
    b.avancer(60_000);
  }
  // Noter un livre ne le fait pas remonter : l'ordre suit la date d'ajout.
  await lu(a.id, { avis: 'aime' });
  assert.deepEqual((await dejaLus()).livres.map((l) => l.id), [d.id, c.id, a.id]);

  const nympheas = livres.find((l) => /nymph/i.test(l.titre));
  assert.ok(nympheas, 'Nymphéas noirs dans la recherche Bussi');
  await lu(nympheas.id);
  assert.deepEqual((await dejaLus('NYMPHEAS')).livres.map((l) => l.id), [nympheas.id]);
  assert.deepEqual((await dejaLus('nymphéas bussi')).livres.map((l) => l.id), [nympheas.id]);
  assert.equal((await dejaLus('bussi')).livres.length, 4);
  const vide = await dejaLus('Donna Leon');
  assert.deepEqual(vide.livres, []);
});

test('une lecture importée est « à trier » ; un avis ou « Je l’ai lu » la trie, le petit mot non', async () => {
  const { b, lili, livres, lu, dejaLus } = await bancLus();
  const { ajouterLecture } = await import('./lectures.mjs');
  const quand = b.maintenant().toISOString();
  // L'import (ticket 05) passe par cette fonction : elle ne recrée jamais une lecture.
  for (const l of livres.slice(0, 3)) assert.equal(ajouterLecture(b.db, lili.id, l.id, { quand, aTrier: true }), true);
  await lu(livres[0].id, { avis: 'aime' });
  assert.equal(ajouterLecture(b.db, lili.id, livres[0].id, { quand, aTrier: true }), false);
  await lu(livres[1].id, { mot: 'À relire' });
  const etats = new Map((await dejaLus()).livres.map((l) => [l.id, l.etat.lu]));
  assert.deepEqual(
    livres.slice(0, 3).map((l) => [etats.get(l.id).avis, etats.get(l.id).a_trier]),
    [['aime', false], [null, true], [null, true]],
  );
  // « Je l'ai lu » sans avis : vue, donc triée, et toujours non notée.
  await lu(livres[2].id);
  assert.deepEqual((await dejaLus()).livres.find((l) => l.id === livres[2].id).etat.lu.a_trier, false);
});

test('un compte ne voit ni ne touche jamais les lectures d’un autre', async () => {
  const { b, livres, lire, lu, supprimer, pasEncoreLu, dejaLus } = await bancLus();
  const autre = await b.compteConnecte('Jimmy');
  await lu(livres[0].id, { avis: 'aime', mot: 'Top' });
  assert.deepEqual((await dejaLus(undefined, autre.cookie)).livres, []);
  assert.equal((await lire(`/api/livres/${livres[0].id}`, autre.cookie)).etat.lu, null);
  await lu(livres[0].id, { avis: 'bof', mot: 'Bof' }, autre.cookie);
  await supprimer(livres[0].id, autre.cookie);
  assert.equal((await pasEncoreLu(livres[0].id, autre.cookie)).status, 404);
  assert.deepEqual(
    (await dejaLus()).livres.map((l) => [l.id, l.etat.lu.avis, l.etat.lu.mot]),
    [[livres[0].id, 'aime', 'Top']],
  );
  for (const [chemin, method] of [['/api/lus', 'GET'], [`/api/lus/${livres[0].id}`, 'PUT'], [`/api/lus/${livres[0].id}`, 'DELETE'], [`/api/lus/${livres[0].id}/pas-encore-lu`, 'POST']]) {
    assert.equal((await b.requete(chemin, { method, accept: 'application/json' })).status, 401, `${method} ${chemin}`);
  }
});
