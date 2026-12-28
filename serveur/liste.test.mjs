// Ma liste : les envies d'un compte, avec leur statut. Les livres arrivent au
// catalogue par une vraie recherche, rejouée depuis les enregistrements.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { banc } from './banc.mjs';
import { rejouer } from './enregistrements/rejouer.mjs';

/** Un banc avec Lili connectée et les livres d'une recherche rangés au catalogue. */
async function bancListe(enregistrement = 'michel-bussi', q = 'Michel Bussi') {
  const b = banc({ fetch: rejouer(enregistrement), app: { cleGoogle: 'cle-google-de-test' } });
  const lili = await b.compteConnecte('Lili');
  const json = { accept: 'application/json' };
  const appeler = (chemin, init = {}, cookie = lili.cookie) => b.requete(chemin, { cookie, ...json, ...init });
  const lire = async (chemin, cookie = lili.cookie) => {
    const res = await appeler(chemin, {}, cookie);
    assert.equal(res.status, 200, chemin);
    return res.json();
  };
  const { livres } = await lire(`/api/chercher?${new URLSearchParams({ q })}`);
  assert.ok(livres.length >= 4);
  return {
    b,
    lili,
    livres,
    lire,
    ajouter: (id, cookie) => appeler(`/api/liste/${id}`, { method: 'PUT' }, cookie),
    statut: (id, statut, cookie) => appeler(`/api/liste/${id}`, { method: 'PUT', corps: { statut } }, cookie),
    retirer: (id, cookie) => appeler(`/api/liste/${id}`, { method: 'DELETE' }, cookie),
    maListe: (cookie) => lire('/api/liste', cookie),
  };
}

test('un livre ajouté depuis sa fiche arrive dans Ma liste « à chercher », sans doublon au deuxième ajout', async () => {
  const { livres, ajouter, maListe } = await bancListe();
  const livre = livres[0];
  assert.equal((await ajouter(livre.id)).status, 200);
  assert.equal((await ajouter(livre.id)).status, 200);
  const liste = await maListe();
  assert.deepEqual(
    liste.livres.map((l) => [l.id, l.titre, l.etat.liste.statut]),
    [[livre.id, livre.titre, 'a-chercher']],
  );
  assert.equal(liste.livres[0].couverture, `/api/livres/${livre.id}/couverture`);
});

test('les 3 statuts se choisissent, et Ma liste range « à chercher » en premier', async () => {
  const { b, livres, ajouter, statut, maListe } = await bancListe();
  const [a, c, d, e] = livres;
  for (const l of [a, c, d, e]) {
    assert.equal((await ajouter(l.id)).status, 200);
    b.avancer(60_000);
  }
  for (const [livre, s] of [[a, 'introuvable'], [c, 'telecharge']]) {
    const res = await statut(livre.id, s);
    assert.equal(res.status, 200);
    assert.equal((await res.json()).etat.liste.statut, s);
  }
  // Un nouvel ajout ne remet pas le statut à zéro.
  await ajouter(a.id);
  const liste = await maListe();
  assert.deepEqual(
    liste.livres.map((l) => [l.id, l.etat.liste.statut]),
    [[e.id, 'a-chercher'], [d.id, 'a-chercher'], [c.id, 'telecharge'], [a.id, 'introuvable']],
  );
  // Et l'on revient à « à chercher » ; dans un statut, le dernier ajouté passe devant.
  await statut(a.id, 'a-chercher');
  assert.deepEqual((await maListe()).livres.slice(0, 3).map((l) => [l.id, l.etat.liste.statut]), [[e.id, 'a-chercher'], [d.id, 'a-chercher'], [a.id, 'a-chercher']]);
});

test('un statut inconnu est refusé, un livre inconnu aussi', async () => {
  const { livres, ajouter, statut, maListe } = await bancListe();
  await ajouter(livres[0].id);
  for (const s of ['lu', 'trouve']) assert.equal((await statut(livres[0].id, s)).status, 400);
  assert.equal((await ajouter(99999)).status, 404);
  assert.equal((await ajouter('abc')).status, 404);
  assert.deepEqual((await maListe()).livres.map((l) => l.etat.liste.statut), ['a-chercher']);
});

test('un livre retiré quitte Ma liste ; le retirer deux fois ne gêne pas', async () => {
  const { livres, ajouter, retirer, maListe } = await bancListe();
  await ajouter(livres[0].id);
  await ajouter(livres[1].id);
  const res = await retirer(livres[0].id);
  assert.equal(res.status, 200);
  assert.equal((await res.json()).etat.liste, null);
  assert.equal((await retirer(livres[0].id)).status, 200);
  assert.deepEqual((await maListe()).livres.map((l) => l.id), [livres[1].id]);
});

test('un compte ne voit ni ne touche jamais la liste d’un autre', async () => {
  const { b, livres, lire, ajouter, statut, retirer, maListe } = await bancListe();
  const autre = await b.compteConnecte('Jimmy');
  await ajouter(livres[0].id);
  await statut(livres[0].id, 'telecharge');
  assert.deepEqual((await maListe(autre.cookie)).livres, []);
  assert.equal((await lire(`/api/livres/${livres[0].id}`, autre.cookie)).etat.liste, null);
  // Ce que fait l'autre compte reste chez lui.
  await ajouter(livres[0].id, autre.cookie);
  await statut(livres[0].id, 'introuvable', autre.cookie);
  await retirer(livres[0].id, autre.cookie);
  assert.deepEqual((await maListe()).livres.map((l) => [l.id, l.etat.liste.statut]), [[livres[0].id, 'telecharge']]);
  // Sans cookie, rien.
  for (const [chemin, method] of [['/api/liste', 'GET'], [`/api/liste/${livres[0].id}`, 'PUT'], [`/api/liste/${livres[0].id}`, 'DELETE']]) {
    assert.equal((await b.requete(chemin, { method, accept: 'application/json' })).status, 401, `${method} ${chemin}`);
  }
});

test('la recherche et la fiche disent « dans ma liste » avec le statut', async () => {
  const { livres, lire, ajouter, statut } = await bancListe();
  await ajouter(livres[1].id);
  await statut(livres[1].id, 'telecharge');
  const { livres: resultats } = await lire('/api/chercher?q=Michel+Bussi');
  const etats = new Map(resultats.map((l) => [l.id, l.etat]));
  assert.deepEqual(etats.get(livres[1].id).liste.statut, 'telecharge');
  assert.equal(etats.get(livres[0].id).liste, null);
  assert.equal((await lire(`/api/livres/${livres[1].id}`)).etat.liste.statut, 'telecharge');
  assert.equal((await lire(`/api/livres/${livres[0].id}`)).etat.liste, null);
});
