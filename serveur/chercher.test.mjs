// Onglet Chercher : recherche dans la BnF, Apple Books et Google Books, livres
// regroupés, fiche, couvertures. Les sources sont rejouées depuis de vraies
// réponses enregistrées (serveur/enregistrements/).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { banc } from './banc.mjs';
import { rejouer } from './enregistrements/rejouer.mjs';

const CLE_TEST = 'cle-google-de-test';

/** Un banc dont les sources rejouent les enregistrements nommés, avec une clé Google factice. */
async function bancAvec(enregistrements, { cleGoogle = CLE_TEST } = {}) {
  const sources = rejouer(...enregistrements);
  const b = banc({ fetch: sources, app: { cleGoogle } });
  const lili = await b.compteConnecte('Lili');
  const chercher = async (params) => {
    const res = await b.requete(`/api/chercher?${new URLSearchParams(params)}`, { cookie: lili.cookie, accept: 'application/json' });
    assert.equal(res.status, 200);
    return res.json();
  };
  const fiche = async (id, cookie = lili.cookie) => b.requete(`/api/livres/${id}`, { cookie, accept: 'application/json' });
  return { b, sources, lili, chercher, fiche };
}

const titres = (livres) => livres.map((l) => l.titre);

test('les éditions d’un même roman de Bussi donnent un seul livre, avec couverture, auteur et année', async () => {
  const { chercher } = await bancAvec(['michel-bussi']);
  const { livres } = await chercher({ q: 'Michel Bussi' });
  assert.ok(livres.length >= 5, `seulement ${livres.length} livres`);
  const nympheas = livres.filter((l) => l.titre === 'Nymphéas noirs');
  assert.equal(nympheas.length, 1);
  assert.equal(nympheas[0].auteur, 'Michel Bussi');
  assert.equal(nympheas[0].annee, 2011); // la plus ancienne édition connue des sources
  assert.match(nympheas[0].couverture, new RegExp(`^/api/livres/${nympheas[0].id}/couverture`));
  // Un livre par œuvre : aucun titre en double chez le même auteur.
  const cles = livres.map((l) => `${l.titre.toLowerCase()}|${l.auteur}`);
  assert.equal(new Set(cles).size, cles.length);
});

test('accents et majuscules ne changent rien : « NYMPHEAS NOIRS » trouve Nymphéas noirs', async () => {
  const { chercher } = await bancAvec(['nympheas-noirs']);
  const sans = await chercher({ q: 'NYMPHEAS NOIRS' });
  const avec = await chercher({ q: 'Nymphéas Noirs' });
  assert.equal(sans.livres[0].titre, 'Nymphéas noirs');
  assert.equal(sans.livres[0].auteur, 'Michel Bussi');
  assert.deepEqual(titres(avec.livres), titres(sans.livres));
});

test('le bruit est écarté : disque, livre audio, gros caractères, club et BD ne sont pas des livres à part', async () => {
  const { chercher, fiche } = await bancAvec(['nympheas-noirs']);
  const { livres } = await chercher({ q: 'nympheas noirs' });
  // La BnF renvoie un disque EMI, la lecture Audiolib, l'édition À vue d'œil,
  // France Loisirs et l'adaptation en BD chez Dupuis : il reste le roman.
  const romans = livres.filter((l) => /nymph/i.test(l.titre) && l.auteur !== 'Blanche Simiz');
  assert.deepEqual(romans.map((l) => `${l.titre} | ${l.auteur}`), ['Nymphéas noirs | Michel Bussi']);
  assert.ok(!livres.some((l) => /djangology|reinhardt|cassegrain/i.test(`${l.titre} ${l.auteur}`)));
  const f = await (await fiche(romans[0].id)).json();
  const raisons = f.editions.map((e) => e.ecartee).filter(Boolean);
  for (const r of ['audio', 'gros caractères', 'club']) assert.ok(raisons.includes(r), r);
});

test('D’autres printemps reçoit le résumé de son édition en gros caractères, nettoyé', async () => {
  const { chercher, fiche } = await bancAvec(['d-autres-printemps']);
  const { livres } = await chercher({ q: "d'autres printemps" });
  assert.equal(livres[0].titre, "D'autres printemps");
  assert.equal(livres[0].auteur, 'Virginie Grimaldi');
  const f = await (await fiche(livres[0].id)).json();
  // Seule l'édition Libra Diffusio (gros caractères) porte une 4e de couverture à la BnF.
  assert.match(f.resume, /^Quand Line, quatre-vingt-dix printemps/);
  assert.match(f.resume, /de l’arracher à l’hôpital/);
  assert.equal(f.provenance, 'BnF');
  assert.equal(f.annee, 2026);
});

test('un résultat Apple dont ni l’auteur ni le titre ne correspondent est rejeté : pas de Dumas pour « hood »', async () => {
  const { chercher } = await bancAvec(['hood']);
  const { livres } = await chercher({ q: 'hood' });
  // Apple renvoie « Robin Hood le proscrit » d'Alexandre Dumas : un mot du titre seulement.
  assert.ok(!livres.some((l) => /dumas/i.test(l.auteur)), titres(livres).join(', '));
  assert.ok(livres.some((l) => l.auteur === 'Ann Hood'));
});

test('le catalogue d’un auteur ne garde que cet auteur : D.K. Hood sans Jeffery Deaver ni Philip K. Dick', async () => {
  const { chercher } = await bancAvec(['auteur-dk-hood']);
  const { livres } = await chercher({ auteur: 'D.K. Hood' });
  assert.ok(livres.length >= 20, `seulement ${livres.length} livres`);
  assert.deepEqual([...new Set(livres.map((l) => l.auteur))], ['D.K. Hood']);
});

test('un livre précis exige le titre et l’auteur : le roman estonien de Romain Gary n’est pas « L’élu »', async () => {
  const { chercher } = await bancAvec(['livre-l-elu-romain-gary']);
  const { livres, message } = await chercher({ titre: "L'elu", auteur: 'Romain Gary' });
  // Google Books renvoie « Elu alles ees » (La vie devant soi, en estonien).
  assert.deepEqual(titres(livres), []);
  assert.match(message, /nom de l’auteur/);
});

test('le résumé d’origine est nettoyé : apostrophes perdues et « cSur »', async () => {
  const { chercher, fiche } = await bancAvec(['elea-voyage']);
  const { livres } = await chercher({ q: 'elea voyage' });
  const f = await (await fiche(livres[0].id)).json();
  assert.equal(f.titre, 'Éléa voyage');
  assert.match(f.resume, /livres d’occasion/);
  assert.match(f.resume, /lorsqu’il le referme/);
  assert.match(f.resume, /de cœur en cœur/);
  assert.doesNotMatch(f.resume, /cSur|\bd occasion/);
});

test('le résumé d’origine est nettoyé : « & » en guise de points de suspension', async () => {
  const { chercher, fiche } = await bancAvec(['un-homme-au-grand-coeur']);
  const { livres } = await chercher({ q: 'un homme au grand coeur' });
  const livre = livres.find((l) => l.auteur === 'MJS Liberty');
  const f = await (await fiche(livre.id)).json();
  assert.match(f.resume, /^Ce livre est un souffle\. Celui de l’amour, de la peur, du corps qui vacille… mais du cœur qui résiste\. C’est/);
  assert.doesNotMatch(f.resume, /&|cSur/);
});

test('une recherche sans résultat répond avec douceur et suggère le nom de l’auteur', async () => {
  const { chercher } = await bancAvec(['introuvable']);
  const r = await chercher({ q: 'xqzw plouf' });
  assert.deepEqual(r.livres, []);
  assert.match(r.message, /rien trouvé pour « xqzw plouf »/);
  assert.match(r.message, /nom de l’auteur/);
  const vide = await chercher({ q: '   ' });
  assert.deepEqual(vide.livres, []);
  assert.match(vide.message, /titre ou le nom d’un auteur/);
});

test('les livres de sa bibliothèque, inconnus compris, sortent en tête quand ils correspondent', async () => {
  const { b, lili, chercher } = await bancAvec(['nympheas-noirs']);
  const appeler = (chemin, init = {}) => b.requete(chemin, { cookie: lili.cookie, accept: 'application/json', ...init });
  // Un livre que les sources ne connaissent pas, gardé par l'import.
  const importe = await appeler('/api/import/livre', {
    method: 'PUT',
    corps: { ligne: 'Les Nymphéas noirs de Giverny - Lise Moreau.mobi', titre: 'Les Nymphéas noirs de Giverny', auteur: 'Lise Moreau' },
  });
  assert.equal(importe.status, 200);
  const inconnu = (await importe.json()).livre.id;
  // Un livre connu des sources, mis dans Ma liste.
  const roman = (await chercher({ q: 'nympheas noirs' })).livres.find((l) => l.titre === 'Nymphéas noirs');
  assert.equal((await appeler(`/api/liste/${roman.id}`, { method: 'PUT' })).status, 200);

  const { livres } = await chercher({ q: 'NYMPHEAS NOIRS' });
  assert.deepEqual(new Set(livres.slice(0, 2).map((l) => l.id)), new Set([inconnu, roman.id]));
  assert.equal(livres.filter((l) => l.id === roman.id).length, 1, 'pas de doublon');
  const deLili = livres.find((l) => l.id === inconnu);
  assert.deepEqual([deLili.etat.liseuse, deLili.etat.lu], [true, null]);

  // Les sources en panne : sa bibliothèque répond quand même.
  const seul = await chercher({ q: 'moreau giverny' });
  assert.deepEqual(seul.livres.map((l) => l.id), [inconnu]);
  assert.equal(seul.message, undefined);

  // Un autre compte ne voit jamais la bibliothèque de Lili.
  const paul = await b.compteConnecte('Paul');
  const res = await b.requete('/api/chercher?q=moreau+giverny', { cookie: paul.cookie, accept: 'application/json' });
  assert.deepEqual((await res.json()).livres, []);
});

test('sans clé Google, la recherche n’appelle jamais Google Books', async () => {
  const { chercher, sources } = await bancAvec(['nympheas-noirs'], { cleGoogle: null });
  const { livres } = await chercher({ q: 'nympheas noirs' });
  assert.equal(livres[0].titre, 'Nymphéas noirs');
  assert.ok(!sources.appels.some((a) => a.url.includes('googleapis')));
});

test('avec la clé, Google Books complète une recherche qui donne peu de livres', async () => {
  const { chercher, sources } = await bancAvec(['d-autres-printemps']);
  await chercher({ q: "d'autres printemps" });
  const appelsGoogle = sources.appels.filter((a) => a.url.includes('googleapis'));
  assert.ok(appelsGoogle.length > 0);
  assert.ok(appelsGoogle.every((a) => new URL(a.url).searchParams.get('key') === CLE_TEST));
});

test('l’onglet Chercher retrouve un livre que seul Google connaît : accents oubliés, petits mots, titre et auteur', async () => {
  const { chercher, sources } = await bancAvec(['chercher-titres-google']);
  for (const [q, titre, auteur] of [
    ['la tombe de sa mere', /^la tombe de sa mère$/i, /^Lisa Regan$/],
    ['pas un doute', /^pas un doute$/i, /Hood$/],
    ['pas un doute hood', /^pas un doute$/i, /Hood$/],
  ]) {
    const avant = sources.appels.length;
    const { livres, erreurs } = await chercher({ q });
    assert.deepEqual(erreurs, [], q);
    assert.match(livres[0]?.titre ?? '', titre, q);
    assert.match(livres[0].auteur, auteur, q);
    // Le quota de Google est partagé avec la collecte : deux appels au plus par recherche.
    const google = sources.appels.slice(avant).filter((a) => a.url.includes('googleapis'));
    assert.ok(google.length <= 2, `${google.length} appels à Google pour « ${q} »`);
  }
});

test('la recherche libre de Google ne fait pas remonter de fiches anglaises dans l’onglet Chercher', async () => {
  const livre = { id: 'x', volumeInfo: { title: 'Defending Cain', authors: ['Ty Patterson'], language: 'en', description: 'A thriller.' } };
  const b = banc({
    fetch: async (url) =>
      String(url).includes('googleapis') ? Response.json({ items: [livre] }) : new Response('{"results":[]}', { status: 200 }),
    app: { cleGoogle: CLE_TEST },
  });
  const lili = await b.compteConnecte('Lili');
  const res = await b.requete('/api/chercher?q=defending+cain', { cookie: lili.cookie, accept: 'application/json' });
  assert.deepEqual((await res.json()).livres, []);
});

test('une source en panne n’empêche pas les autres de répondre', async () => {
  const { b, lili } = await bancAvec(['nympheas-noirs']);
  const sources = rejouer('nympheas-noirs');
  const enPanne = banc({ fetch: (url, init) => (String(url).includes('itunes') ? Promise.reject(new Error('panne')) : sources(url, init)) });
  void b;
  void lili;
  const moi = await enPanne.compteConnecte('Lili');
  const res = await enPanne.requete('/api/chercher?q=nympheas+noirs', { cookie: moi.cookie, accept: 'application/json' });
  const { livres, erreurs } = await res.json();
  assert.equal(livres[0].titre, 'Nymphéas noirs');
  assert.deepEqual(erreurs, ['apple']);
});

test('les livres trouvés entrent dans le catalogue partagé : un autre compte ouvre la même fiche', async () => {
  const { b, chercher, fiche } = await bancAvec(['d-autres-printemps']);
  const premiere = await chercher({ q: "d'autres printemps" });
  const seconde = await chercher({ q: "d'autres printemps" });
  assert.deepEqual(seconde.livres.map((l) => l.id), premiere.livres.map((l) => l.id), 'pas de doublon');
  const autre = await b.compteConnecte('Paul');
  const res = await fiche(premiere.livres[0].id, autre.cookie);
  assert.equal(res.status, 200);
  const f = await res.json();
  assert.equal(f.titre, "D'autres printemps");
  // Ses éditions sont gardées avec lui : BnF, Apple Books et Google Books.
  assert.deepEqual([...new Set(f.editions.map((e) => e.source))].sort(), ['Apple Books', 'BnF', 'Google Books']);
  assert.ok(f.editions.some((e) => e.editeur === 'Flammarion' && e.annee === 2026));
});

test('la couverture est téléchargée une fois, puis servie par le serveur', async () => {
  const { b, lili, chercher, sources } = await bancAvec(['d-autres-printemps', 'couvertures-d-autres-printemps']);
  const { livres } = await chercher({ q: "d'autres printemps" });
  const grimaldi = livres[0];
  const premiere = await b.requete(grimaldi.couverture, { cookie: lili.cookie, accept: 'image/*' });
  assert.equal(premiere.status, 200);
  assert.equal(premiere.headers.get('content-type'), 'image/jpeg');
  const octets = Buffer.from(await premiere.arrayBuffer());
  assert.ok(octets.length > 1000);
  const appels = sources.appels.length;
  const seconde = await b.requete(grimaldi.couverture, { cookie: lili.cookie, accept: 'image/*' });
  assert.deepEqual(Buffer.from(await seconde.arrayBuffer()), octets);
  assert.equal(sources.appels.length, appels, 'aucun nouvel appel aux sources');
});

test('un livre sans couverture reçoit une couverture dessinée, couleur tirée de l’auteur', async () => {
  const { b, lili, chercher } = await bancAvec(['d-autres-printemps', 'couvertures-d-autres-printemps']);
  const { livres } = await chercher({ q: "d'autres printemps" });
  // La BnF répond 500 pour la couverture de ce livre de 1956.
  const vieux = livres.find((l) => l.auteur === 'Suzanne Vilella');
  const res = await b.requete(vieux.couverture, { cookie: lili.cookie, accept: 'image/*' });
  assert.equal(res.status, 200);
  assert.match(res.headers.get('content-type'), /^image\/svg\+xml/);
  const svg = await res.text();
  assert.match(svg, /D'autres peignent/);
  assert.match(svg, /Suzanne Vilella/);
  const couleur = svg.match(/<rect width="300" height="450" fill="([^"]+)"/)[1];
  // Même auteur, même couleur ; autre auteur, autre couleur.
  const encore = await (await b.requete(vieux.couverture, { cookie: lili.cookie, accept: 'image/*' })).text();
  assert.equal(encore.match(/fill="([^"]+)"/)[1], couleur);
  const autre = livres.find((l) => l.auteur !== 'Suzanne Vilella' && l.auteur !== 'Virginie Grimaldi');
  const svgAutre = await (await b.requete(autre.couverture, { cookie: lili.cookie, accept: 'image/*' })).text();
  if (svgAutre.startsWith('<svg')) assert.notEqual(svgAutre.match(/fill="([^"]+)"/)[1], couleur);
});

test('un livre d’une série reçoit sa série et son tome, aussi sur la couverture dessinée', async () => {
  const { b, lili, chercher } = await bancAvec(['auteur-mc-beaton']);
  const { livres } = await chercher({ auteur: 'M.C. Beaton' });
  const hamish = livres.find((l) => l.serie === 'Hamish Macbeth' && l.tome === 29);
  assert.equal(hamish?.titre, 'Panique en cuisine !');
  assert.equal(hamish.auteur, 'M.C. Beaton');
  // Pas d'enregistrement pour l'image Apple : la couverture est dessinée.
  const svg = await (await b.requete(hamish.couverture, { cookie: lili.cookie, accept: 'image/*' })).text();
  assert.match(svg, /Hamish Macbeth · tome 29/);
});

test('chercher une série trouve ses tomes, notés par la BnF et par Apple, sous l’auteur et non le traducteur', async () => {
  const { chercher } = await bancAvec(['agatha-raisin']);
  const { livres } = await chercher({ q: 'agatha raisin' });
  // La BnF range « Vacances tous risques » dans « Agatha Raisin enquête », tome 6 (zone 461).
  const vacances = livres.filter((l) => l.titre === 'Vacances tous risques');
  assert.equal(vacances.length, 1);
  assert.equal(vacances[0].serie, 'Agatha Raisin enquête');
  assert.equal(vacances[0].tome, 6);
  // Apple écrit « Françoise Sorbier (du) & M.C. Beaton » : l'autrice reste M.C. Beaton.
  const auteurs = new Set(livres.filter((l) => l.serie === 'Agatha Raisin enquête').map((l) => l.auteur.replace(/\s/g, '')));
  assert.ok(!auteurs.has('FrançoiseSorbier(du)'), [...auteurs].join(', '));
  assert.ok(auteurs.has('M.C.Beaton'));
});

test('les appels aux sources sont espacés, avec un User-Agent générique, et Apple reste sous 20 appels par minute', async () => {
  const instants = [];
  const sources = rejouer('hood');
  let b;
  b = banc({
    fetch: (url, init) => {
      instants.push({ url: String(url), t: b.maintenant().getTime(), headers: new Headers(init?.headers) });
      return sources(url, init);
    },
  });
  const lili = await b.compteConnecte('Lili');
  for (let i = 0; i < 25; i++) {
    const res = await b.requete('/api/chercher?q=hood', { cookie: lili.cookie, accept: 'application/json' });
    assert.equal(res.status, 200);
  }
  const apple = instants.filter((a) => a.url.includes('itunes')).map((a) => a.t);
  assert.equal(apple.length, 25);
  for (let i = 20; i < apple.length; i++) assert.ok(apple[i] - apple[i - 20] >= 60_000, `appel Apple n°${i + 1} trop tôt`);
  const bnf = instants.filter((a) => a.url.includes('bnf')).map((a) => a.t);
  for (let i = 1; i < bnf.length; i++) assert.ok(bnf[i] - bnf[i - 1] >= 500, 'BnF : 500 ms entre deux appels');
  for (const { headers } of instants) {
    assert.equal(headers.get('user-agent'), 'BibliothequePerso/0.1');
    assert.equal(headers.get('cookie'), null);
  }
});

test('les enregistrements ne contiennent ni clé Google ni autre secret', async () => {
  const { readdirSync, readFileSync } = await import('node:fs');
  const dossier = new URL('./enregistrements/', import.meta.url);
  const fichiers = readdirSync(dossier).filter((f) => f.endsWith('.json'));
  assert.ok(fichiers.length >= 10);
  for (const f of fichiers) {
    const contenu = readFileSync(new URL(f, dossier), 'utf8');
    // (Un en-tête de cookie, pas les cookies des cosy mysteries.)
    assert.doesNotMatch(contenu, /AIza[0-9A-Za-z_-]{20,}|[?&]key=|set-cookie|"cookie"\s*:/i, f);
  }
});

test('sans cookie, ni recherche ni fiche', async () => {
  const b = banc();
  for (const chemin of ['/api/chercher?q=bussi', '/api/livres/1', '/api/livres/1/couverture']) {
    const res = await b.requete(chemin, { accept: 'application/json' });
    assert.equal(res.status, 401, chemin);
  }
  assert.deepEqual(b.appelsFetch, []);
});

test('une fiche inconnue répond 404', async () => {
  const { fiche } = await bancAvec([]);
  assert.equal((await fiche(999)).status, 404);
  assert.equal((await fiche('abc')).status, 404);
});
