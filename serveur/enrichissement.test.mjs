// Enrichissement par Claude Haiku : chaque nouveau livre est classé et son
// résumé réécrit, en tâche de fond. Les sources et l'API Anthropic sont
// rejouées depuis serveur/enregistrements/ (haiku-*.json).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { banc } from './banc.mjs';
import { rejouer } from './enregistrements/rejouer.mjs';

const CLE_ANTHROPIC = 'cle-anthropic-de-test';

async function bancAvec(enregistrements, { cleAnthropic = CLE_ANTHROPIC, fetch } = {}) {
  const sources = rejouer(...enregistrements);
  const b = banc({ fetch: fetch ? fetch(sources) : sources, app: { cleGoogle: 'cle-google-de-test', cleAnthropic } });
  const lili = await b.compteConnecte('Lili');
  const chercher = async (params) => {
    const res = await b.requete(`/api/chercher?${new URLSearchParams(params)}`, { cookie: lili.cookie, accept: 'application/json' });
    assert.equal(res.status, 200);
    return res.json();
  };
  const fiche = async (id) => {
    const res = await b.requete(`/api/livres/${id}`, { cookie: lili.cookie, accept: 'application/json' });
    assert.equal(res.status, 200);
    return res.json();
  };
  const appelsHaiku = () => sources.appels.filter((a) => a.url.startsWith('https://api.anthropic.com/'));
  return { b, sources, chercher, fiche, appelsHaiku };
}

test('un nouveau livre est classé et son résumé réécrit par Haiku, le résumé d’origine reste gardé', async () => {
  const { b, chercher, fiche, appelsHaiku } = await bancAvec(['d-autres-printemps', 'haiku-d-autres-printemps']);
  const { livres } = await chercher({ q: "d'autres printemps" });
  await b.tachesDeFond();
  const grimaldi = await fiche(livres[0].id);
  assert.equal(grimaldi.titre, "D'autres printemps");
  // Les valeurs attendues viennent de l'enregistrement : le ton est laissé à Haiku.
  const { ton, ...classement } = grimaldi.classement;
  assert.deepEqual(classement, { genre: 'feel-good', sousGenre: 'feel-good', chats: false, jeunesse: false, par: 'haiku' });
  assert.ok(['léger', 'mixte'].includes(ton), ton);
  assert.match(grimaldi.resume, /Flora/);
  assert.match(grimaldi.resume, /Toscane/);
  assert.doesNotMatch(grimaldi.resume, /magistrale|^Quand Line/);
  assert.equal(grimaldi.resumeReecrit, true);
  assert.match(grimaldi.resumeOrigine, /^Quand Line, quatre-vingt-dix printemps/);
  assert.match(grimaldi.resumeOrigine, /Une histoire magistrale de transmission !$/);
  assert.equal(grimaldi.provenance, 'BnF');

  // La requête : le modèle Haiku, la clé en en-tête, une sortie JSON contrainte.
  const appel = appelsHaiku().find((a) => JSON.parse(a.corps).messages[0].content.startsWith("Titre : D'autres printemps\n"));
  assert.ok(appel, 'Haiku a été appelé pour ce livre');
  assert.equal(appel.url, 'https://api.anthropic.com/v1/messages');
  assert.equal(appel.headers.get('x-api-key'), CLE_ANTHROPIC);
  assert.ok(appel.headers.get('anthropic-version'));
  assert.equal(appel.headers.get('user-agent'), null, 'rien qui désigne Lili');
  const corps = JSON.parse(appel.corps);
  assert.equal(corps.model, 'claude-haiku-5-5');
  assert.equal(corps.output_config.format.type, 'json_schema');
  assert.match(corps.messages[0].content, /Quand Line, quatre-vingt-dix printemps/);
});

test('la recherche n’attend pas Haiku : la fiche montre d’abord le résumé d’origine nettoyé', async () => {
  const enAttente = [];
  const retenir = (sources) => (url, init) =>
    String(url).startsWith('https://api.anthropic.com/')
      ? new Promise((ok) => enAttente.push(() => ok(sources(url, init))))
      : sources(url, init);
  const { b, chercher, fiche } = await bancAvec(['d-autres-printemps', 'haiku-d-autres-printemps'], { fetch: retenir });
  const { livres } = await chercher({ q: "d'autres printemps" });
  assert.equal(livres[0].titre, "D'autres printemps");
  const avant = await fiche(livres[0].id);
  assert.match(avant.resume, /^Quand Line, quatre-vingt-dix printemps/);
  assert.equal(avant.resumeReecrit, false);
  assert.equal(avant.classement.par, 'secours');
  // Haiku répond enfin, livre après livre.
  while (enAttente.length) {
    enAttente.shift()();
    await new Promise((r) => setImmediate(r));
  }
  await b.tachesDeFond();
  const apres = await fiche(livres[0].id);
  assert.equal(apres.resumeReecrit, true);
  assert.doesNotMatch(apres.resume, /magistrale/);
  assert.equal(apres.classement.par, 'haiku');
});

test('un livre sans résumé source reste sans résumé : Haiku le classe mais n’écrit rien', async () => {
  const { b, chercher, fiche, appelsHaiku } = await bancAvec(['d-autres-printemps', 'haiku-d-autres-printemps']);
  const { livres } = await chercher({ q: "d'autres printemps" });
  await b.tachesDeFond();
  const vilella = await fiche(livres.find((l) => l.auteur === 'Suzanne Vilella').id);
  assert.equal(vilella.resume, null);
  assert.equal(vilella.resumeOrigine, null);
  assert.equal(vilella.resumeReecrit, false);
  assert.equal(vilella.classement.par, 'haiku');
  const appel = appelsHaiku().find((a) => JSON.parse(a.corps).messages[0].content.includes('Suzanne Vilella'));
  assert.match(JSON.parse(appel.corps).messages[0].content, /Résumé source : aucun\.$/);
});

test('une description en anglais est traduite en français, sans les avis de lecteurs', async () => {
  const { b, chercher, fiche } = await bancAvec(['auteur-dk-hood', 'haiku-dk-hood']);
  const { livres } = await chercher({ auteur: 'D.K. Hood' });
  await b.tachesDeFond();
  const f = await fiche(livres.find((l) => l.titre === 'Bring Me Flowers').id);
  assert.match(f.resumeOrigine, /^‘WOW WOW WOW!!!!!/);
  assert.match(f.resume, /Felicity Parker/);
  assert.match(f.resume, / (la|le|une|est|dans) /, 'en français');
  assert.doesNotMatch(f.resume, /WOW|Goodreads|Reviewer| the | she /i);
  assert.equal(f.provenance, 'Apple Books');
  const { ton, ...classement } = f.classement;
  assert.deepEqual(classement, { genre: 'polar', sousGenre: 'thriller', chats: false, jeunesse: false, par: 'haiku' });
  assert.equal(ton, 'sombre');
});

test('un livre déjà classé par Haiku ne lui est pas renvoyé à la recherche suivante', async () => {
  const { b, chercher, appelsHaiku } = await bancAvec(['d-autres-printemps', 'haiku-d-autres-printemps']);
  await chercher({ q: "d'autres printemps" });
  await b.tachesDeFond();
  const grimaldi = () => appelsHaiku().filter((a) => JSON.parse(a.corps).messages[0].content.startsWith("Titre : D'autres printemps\n"));
  assert.equal(grimaldi().length, 1);
  await chercher({ q: "d'autres printemps" });
  await b.tachesDeFond();
  assert.equal(grimaldi().length, 1);
});

test('en cas d’erreur de l’API, le classement de secours reste et rien ne casse', async () => {
  const { b, chercher, fiche } = await bancAvec(['d-autres-printemps', 'haiku-panne']);
  const { livres } = await chercher({ q: "d'autres printemps" });
  await b.tachesDeFond();
  const f = await fiche(livres[0].id);
  assert.equal(f.classement.par, 'secours');
  assert.match(f.resume, /^Quand Line, quatre-vingt-dix printemps/);
  assert.ok(b.journal.some((m) => /529 overloaded_error/.test(m)), b.journal.join('\n'));
});

test('sans clé, Haiku n’est jamais appelé et le secours reconnaît un thriller à ses genres et ses mots-clés', async () => {
  const { b, chercher, fiche, appelsHaiku } = await bancAvec(['auteur-dk-hood'], { cleAnthropic: null });
  const { livres } = await chercher({ auteur: 'D.K. Hood' });
  await b.tachesDeFond();
  assert.deepEqual(appelsHaiku(), []);
  const f = await fiche(livres.find((l) => l.titre === 'Bring Me Flowers').id);
  assert.deepEqual(f.classement, { genre: 'polar', sousGenre: 'thriller', chats: false, ton: 'sombre', jeunesse: false, par: 'secours' });
  assert.equal(f.resume, f.resumeOrigine);
  assert.equal(f.resumeReecrit, false);
});

test('le secours reconnaît un cosy à ses genres Apple, et un feel-good à son résumé', async () => {
  const beaton = await bancAvec(['agatha-raisin'], { cleAnthropic: null });
  const { livres } = await beaton.chercher({ q: 'agatha raisin' });
  const hotel = await beaton.fiche(livres.find((l) => l.titre === 'Cache-cache à l’hôtel' || l.titre === "Cache-cache à l'hôtel").id);
  assert.deepEqual(hotel.classement, { genre: 'polar', sousGenre: 'cosy', chats: false, ton: 'léger', jeunesse: false, par: 'secours' });

  const grimaldi = await bancAvec(['d-autres-printemps'], { cleAnthropic: null });
  const r = await grimaldi.chercher({ q: "d'autres printemps" });
  const f = await grimaldi.fiche(r.livres[0].id);
  assert.deepEqual(f.classement, { genre: 'feel-good', sousGenre: 'feel-good', chats: false, ton: 'léger', jeunesse: false, par: 'secours' });
  // Gallimard Jeunesse : un livre pour enfants.
  const poemes = await grimaldi.fiche(r.livres.find((l) => /Joie du printemps/.test(l.titre)).id);
  assert.equal(poemes.classement.jeunesse, true);
});

test('les enregistrements Haiku ne contiennent aucune clé Anthropic', async () => {
  const { readdirSync, readFileSync } = await import('node:fs');
  const dossier = new URL('./enregistrements/', import.meta.url);
  const fichiers = readdirSync(dossier).filter((f) => f.startsWith('haiku-'));
  assert.ok(fichiers.length >= 3);
  for (const f of fichiers) {
    const contenu = readFileSync(new URL(f, dossier), 'utf8');
    assert.doesNotMatch(contenu, /sk-ant-|x-api-key/i, f);
  }
});
