// À découvrir : la réserve remplie par la collecte, le score et le tirage des
// suggestions du jour, les réactions. Les livres viennent des vraies réponses
// des sources, rejouées (catalogues de cinq auteurs, un par sous-genre).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { banc } from './banc.mjs';
import { rejouer } from './enregistrements/rejouer.mjs';
import { ajouterALaReserve, candidatsDuCompte } from './reserve.mjs';

const AUTEURS = ['M.C. Beaton', 'D.K. Hood', 'Donna Leon', 'Jean-Luc Bannalec', 'Virginie Grimaldi'];
const ENREGISTREMENTS = ['auteur-mc-beaton', 'auteur-dk-hood', 'auteur-donna-leon', 'auteur-jean-luc-bannalec', 'auteur-virginie-grimaldi'];

/** Un banc dont le fetch rejoue les catalogues des cinq auteurs. */
async function bancDecouvrir({ fetch = rejouer(...ENREGISTREMENTS), cleGoogle = 'cle-google-de-test', le } = {}) {
  // Seule la famille « auteurs lus » : les autres ont leurs tests (collecte-nocturne.test.mjs).
  const b = banc({ fetch, le, app: { cleGoogle, famillesCollecte: ['auteurs-lus'] } });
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
      /** Les livres d'un auteur, par la route Chercher (même enregistrement que la collecte). */
      livresDe: async (auteur) => (await lire(`/api/chercher?${new URLSearchParams({ auteur })}`)).livres,
      lu: (id, avis) => appeler(`/api/lus/${id}`, { method: 'PUT', corps: avis ? { avis } : undefined }),
      duJour: () => lire('/api/suggestions'),
      encore: () => lire('/api/suggestions/encore', { method: 'POST' }),
      reagir: (id, reaction) => appeler(`/api/suggestions/${id}/reaction`, { method: 'PUT', corps: { reaction } }),
    };
  };
  return { b, lecteur, collecte: (o) => b.app.collecte(o) };
}

test('la collecte remplit la réserve depuis les auteurs lus ; les 3 suggestions du jour restent les mêmes toute la journée', async () => {
  const { b, lecteur, collecte } = await bancDecouvrir();
  const lili = await lecteur('Lili');
  const [beaton1, beaton2] = await lili.livresDe('M.C. Beaton');
  const [leon] = await lili.livresDe('Donna Leon');
  const [bannalec] = await lili.livresDe('Jean-Luc Bannalec');
  await lili.lu(beaton1.id, 'aime');
  await lili.lu(beaton2.id, 'aime');
  await lili.lu(leon.id);
  await lili.lu(bannalec.id);

  // Avant la collecte, la réserve est vide : une réponse douce.
  const vide = await lili.duJour();
  assert.deepEqual(vide.suggestions, []);
  assert.ok(vide.message);

  const bilan = await collecte();
  assert.deepEqual(bilan.faites.sort(), ['Donna Leon', 'Jean-Luc Bannalec', 'M.C. Beaton']);
  assert.ok(bilan.nouveaux > 30, `${bilan.nouveaux} livres ajoutés`);
  assert.equal(bilan.arret, null);

  b.regler('2026-12-12T10:00:00Z');
  const matin = await lili.duJour();
  assert.equal(matin.jour, '2026-12-12');
  assert.equal(matin.suggestions.length, 3);
  for (const s of matin.suggestions) {
    assert.ok(s.titre && s.auteur && s.raison, JSON.stringify(s));
    assert.equal(s.couverture, `/api/livres/${s.id}/couverture`);
    assert.ok('resume' in s);
    assert.deepEqual(s.etat.lu, null);
  }
  assert.equal(new Set(matin.suggestions.map((s) => s.auteur)).size, 3, 'trois auteurs différents');

  b.regler('2026-12-12T21:30:00Z'); // 22 h 30 à Paris : toujours le 12
  const soir = await lili.duJour();
  assert.deepEqual(soir.suggestions.map((s) => s.id), matin.suggestions.map((s) => s.id));
  assert.deepEqual(soir.suggestions.map((s) => s.raison), matin.suggestions.map((s) => s.raison));

  b.regler('2026-12-12T23:30:00Z'); // 0 h 30 à Paris : le 13
  const lendemain = await lili.duJour();
  assert.equal(lendemain.jour, '2026-12-13');
  assert.equal(lendemain.suggestions.length, 3);
  assert.notDeepEqual(lendemain.suggestions.map((s) => s.id).sort(), matin.suggestions.map((s) => s.id).sort());
});

/**
 * Lili a lu deux Beaton (aimés), un Leon et un Bannalec ; la collecte est passée.
 * Avec `jimmy`, un second compte a lu D.K. Hood et Virginie Grimaldi : la
 * réserve partagée a aussi des auteurs que Lili n'a jamais lus. Les
 * `jumelles` ont exactement les mêmes lectures que Lili : des témoins.
 */
async function liliAvecReserve({ jimmy = false, jumelles = [], ...options } = {}) {
  const d = await bancDecouvrir(options);
  if (jimmy) {
    const j = await d.lecteur('Jimmy');
    for (const auteur of ['D.K. Hood', 'Virginie Grimaldi']) await j.lu((await j.livresDe(auteur))[0].id, 'aime');
  }
  const lili = await d.lecteur('Lili');
  const enSousGenre = async (auteur, sg) => {
    const livres = [];
    for (const l of await lili.livresDe(auteur)) if ((await sousGenre(lili, l)) === sg) livres.push(l);
    return livres;
  };
  // Deux cosy aimés, un polar étranger et un polar régional non notés.
  const beaton = await enSousGenre('M.C. Beaton', 'cosy');
  const leon = await enSousGenre('Donna Leon', 'polar étranger');
  const bannalec = await enSousGenre('Jean-Luc Bannalec', 'polar régional');
  const lus = [beaton[0], beaton[1], leon[0], bannalec[0]];
  const lectrices = { Lili: lili };
  for (const prenom of jumelles) lectrices[prenom] = await d.lecteur(prenom);
  for (const l of Object.values(lectrices)) {
    await l.lu(beaton[0].id, 'aime');
    await l.lu(beaton[1].id, 'aime');
    await l.lu(leon[0].id);
    await l.lu(bannalec[0].id);
  }
  await d.collecte();
  d.b.regler('2026-12-12T10:00:00Z');
  return { ...d, lili, lectrices, lus, beaton, leon, bannalec };
}

/** Le sous-genre d'un livre, lu sur sa fiche. */
const sousGenre = async (lecteur, livre) => (await lecteur.lire(`/api/livres/${livre.id}`)).classement.sousGenre;

test('« Encore » donne 3 autres suggestions, sans répétition dans la journée ; la série du jour ne bouge pas', async () => {
  const { lili } = await liliAvecReserve();
  const jour = await lili.duJour();
  const vues = new Set(jour.suggestions.map((s) => s.id));
  for (let i = 0; i < 8; i++) {
    const { suggestions } = await lili.encore();
    assert.equal(suggestions.length, 3, `série ${i + 2}`);
    for (const s of suggestions) {
      assert.ok(!vues.has(s.id), `${s.titre} revient`);
      vues.add(s.id);
      assert.ok(s.raison);
    }
    assert.deepEqual(suggestions.map((s) => s.rang), [4 + 3 * i, 5 + 3 * i, 6 + 3 * i]);
  }
  assert.deepEqual((await lili.duJour()).suggestions.map((s) => s.id), jour.suggestions.map((s) => s.id));
});

test('jamais un livre lu, dans Ma liste, écarté par « Pas pour moi » ou inconnu des sources', async () => {
  const { b, lecteur, lili, lus, beaton, leon } = await liliAvecReserve();
  // Un livre de Ma liste, un autre lu après la collecte.
  await lili.appeler(`/api/liste/${beaton[2].id}`, { method: 'PUT' });
  await lili.lu(leon[1].id, 'aime');
  // Un livre inconnu (sans source), comme ceux que l'import garde, glissé dans la réserve.
  const { lastInsertRowid } = b.db
    .prepare("INSERT INTO livres (cle, titre, auteur, cree_le, maj_le) VALUES ('inconnu|beaton', 'Le chat inconnu', 'M.C. Beaton', ?, ?)")
    .run('2026-12-12', '2026-12-12');
  const inconnu = Number(lastInsertRowid);
  ajouterALaReserve(b.db, [inconnu], 'test', '2026-12-12');
  // Un livre inconnu gardé par l'import d'un autre compte : il n'a qu'une
  // édition « fichier », il reste inconnu (SQL_LIVRE_CONNU) et n'est jamais suggéré.
  const jimmy = await lecteur('Jimmy');
  const importe = await jimmy.appeler('/api/import/lecture', {
    method: 'PUT',
    corps: { ligne: 'Agatha Raisin T99 _ Le chat du fichier - M.C. Beaton.mobi', titre: 'Le chat du fichier', auteur: 'M.C. Beaton', serie: 'Agatha Raisin', tome: 99 },
  });
  assert.equal(importe.status, 200);
  const inconnuImporte = (await importe.json()).livre.id;
  assert.equal((await lili.lire(`/api/livres/${inconnuImporte}`)).connu, false);
  ajouterALaReserve(b.db, [inconnuImporte], 'test', '2026-12-12');
  const candidats = candidatsDuCompte(b.db, lili.id).map((l) => l.id);
  assert.ok(candidats.length > 0);
  assert.ok(!candidats.includes(inconnu) && !candidats.includes(inconnuImporte), 'livre inconnu candidat');

  const premiere = (await lili.duJour()).suggestions;
  const ecarte = premiere[0];
  assert.equal((await lili.reagir(ecarte.id, 'pas-pour-moi')).status, 200);
  // Il disparaît aussitôt de la série du jour.
  assert.ok(!(await lili.duJour()).suggestions.some((s) => s.id === ecarte.id));

  const interdits = new Set([...lus.map((l) => l.id), beaton[2].id, leon[1].id, inconnu, inconnuImporte, ecarte.id]);
  const vues = premiere.slice(1).map((s) => s.id);
  for (let jour = 13; jour <= 16; jour++) {
    for (let i = 0; i < 6; i++) vues.push(...(await lili.encore()).suggestions.map((s) => s.id));
    b.regler(`2026-12-${jour}T10:00:00Z`);
    vues.push(...(await lili.duJour()).suggestions.map((s) => s.id));
  }
  assert.ok(vues.length > 60);
  for (const id of vues) assert.ok(!interdits.has(id), `livre ${id} suggéré`);
});

test('diversité : un auteur par série de 3, des sous-genres qui alternent, une place sur dix pour un auteur jamais lu', async () => {
  const { lili } = await liliAvecReserve({ jimmy: true });
  const series = [(await lili.duJour()).suggestions];
  for (let i = 0; i < 9; i++) series.push((await lili.encore()).suggestions);
  const toutes = series.flat();
  assert.equal(toutes.length, 30);
  for (const serie of series) assert.equal(new Set(serie.map((s) => s.auteur)).size, 3, serie.map((s) => s.auteur).join(', '));

  const sousGenres = [];
  for (const s of toutes) sousGenres.push(await sousGenre(lili, s));
  assert.ok(new Set(sousGenres).size >= 3, sousGenres.join(', '));
  for (let i = 0; i < 30; i += 3) assert.ok(new Set(sousGenres.slice(i, i + 3)).size >= 2, `série ${i / 3 + 1} : ${sousGenres.slice(i, i + 3)}`);

  const jamaisLus = ['D.K. Hood', 'Virginie Grimaldi'];
  for (let i = 0; i < 30; i += 10) {
    const dix = toutes.slice(i, i + 10);
    assert.ok(dix.some((s) => jamaisLus.includes(s.auteur)), dix.map((s) => s.auteur).join(', '));
  }
  const decouvertes = toutes.filter((s) => jamaisLus.includes(s.auteur));
  assert.ok(decouvertes.length < 15, `${decouvertes.length} découvertes sur 30 : les auteurs lus restent en tête`);
});

/** Les auteurs des `n` premières suggestions d'un compte : la série du jour puis « Encore ». */
async function auteursTires(lecteur, n = 15) {
  const tires = (await lecteur.duJour()).suggestions;
  while (tires.length < n) tires.push(...(await lecteur.encore()).suggestions);
  return tires.slice(0, n).map((s) => s.auteur);
}
const combien = (liste, auteur) => liste.filter((a) => a === auteur).length;

test('un auteur aimé remonte, un auteur « bof » descend', async () => {
  const { lecteur, collecte } = await bancDecouvrir();
  const jimmy = await lecteur('Jimmy');
  for (const auteur of ['D.K. Hood', 'Virginie Grimaldi']) await jimmy.lu((await jimmy.livresDe(auteur))[0].id, 'aime');
  const comptes = {};
  for (const [prenom, avisLeon] of [['Aime', 'aime'], ['Bof', 'bof']]) {
    const c = await lecteur(prenom);
    const [leon] = await c.livresDe('Donna Leon');
    const [bannalec] = await c.livresDe('Jean-Luc Bannalec');
    const [beaton] = await c.livresDe('M.C. Beaton');
    await c.lu(leon.id, avisLeon);
    await c.lu(bannalec.id);
    await c.lu(beaton.id);
    comptes[prenom] = c;
  }
  await collecte();
  const aime = await auteursTires(comptes.Aime);
  const bof = await auteursTires(comptes.Bof);
  assert.ok(combien(aime, 'Donna Leon') > combien(bof, 'Donna Leon'), `aimé : ${aime}\nbof : ${bof}`);
  // Le premier Leon arrive plus tôt quand il est aimé.
  const premier = (l) => (l.includes('Donna Leon') ? l.indexOf('Donna Leon') : l.length);
  assert.ok(premier(aime) < premier(bof));
});

test('« Ça me tente » met le livre dans Ma liste et renforce son auteur', async () => {
  const { lectrices } = await liliAvecReserve({ jimmy: true, jumelles: ['Lila'] });
  const { Lili: lili, Lila: lila } = lectrices;
  // Grimaldi plutôt que D.K. Hood, dont Apple n'a que des livres en anglais (hors réserve).
  const [grimaldi, grimaldi2] = await lili.livresDe('Virginie Grimaldi');
  const res = await lili.reagir(grimaldi.id, 'tente');
  assert.equal(res.status, 200);
  const { etat } = await res.json();
  assert.equal(etat.reaction, 'tente');
  assert.equal(etat.liste.statut, 'a-chercher');
  assert.ok((await lili.lire('/api/liste')).livres.some((l) => l.id === grimaldi.id));
  // Un livre déjà dans la liste garde son statut.
  await lili.appeler(`/api/liste/${grimaldi2.id}`, { method: 'PUT', corps: { statut: 'trouve' } });
  assert.equal((await (await lili.reagir(grimaldi2.id, 'tente')).json()).etat.liste.statut, 'trouve');
  assert.equal((await lili.reagir(grimaldi.id, 'adore')).status, 400);
  assert.equal((await lili.reagir(999999, 'tente')).status, 404);

  // Lila, sans réaction, sert de témoin.
  const deLili = await auteursTires(lili);
  const deLila = await auteursTires(lila);
  assert.ok(combien(deLili, 'Virginie Grimaldi') > combien(deLila, 'Virginie Grimaldi'), `Lili : ${deLili}\nLila : ${deLila}`);
});

test('« Pas pour moi » écarte le livre et affaiblit son auteur', async () => {
  const { lectrices, bannalec } = await liliAvecReserve({ jimmy: true, jumelles: ['Lila'] });
  const { Lili: lili, Lila: lila } = lectrices;
  for (const l of bannalec.slice(-3)) assert.equal((await lili.reagir(l.id, 'pas-pour-moi')).status, 200);
  const deLili = await auteursTires(lili);
  const deLila = await auteursTires(lila);
  assert.ok(combien(deLili, 'Jean-Luc Bannalec') < combien(deLila, 'Jean-Luc Bannalec'), `Lili : ${deLili}\nLila : ${deLila}`);
});

test('un compte sans lectures reçoit des suggestions depuis l’amorce d’auteurs', async () => {
  const { lecteur, collecte } = await bancDecouvrir();
  const nouveau = await lecteur('Nouveau');
  const bilan = await collecte();
  assert.deepEqual(bilan.faites.sort(), ['D.K. Hood', 'Donna Leon', 'Jean-Luc Bannalec', 'M.C. Beaton', 'Virginie Grimaldi']);
  const { suggestions } = await nouveau.duJour();
  assert.equal(suggestions.length, 3);
  assert.equal(new Set(suggestions.map((s) => s.auteur)).size, 3);
  assert.ok(suggestions.some((s) => s.raison.includes(s.auteur)), suggestions.map((s) => s.raison).join(' | '));
});

test('un seul livre aimé suffit : ses autres livres sont présentés par le nom de l’auteur', async () => {
  const { lecteur, collecte } = await bancDecouvrir();
  const lili = await lecteur('Lili');
  for (const auteur of ['M.C. Beaton', 'Donna Leon']) await lili.lu((await lili.livresDe(auteur))[0].id, 'aime');
  await collecte();
  const tires = (await lili.duJour()).suggestions;
  for (let i = 0; i < 3; i++) tires.push(...(await lili.encore()).suggestions);
  assert.ok(tires.length >= 6);
  for (const s of tires) assert.ok(s.raison.endsWith(s.auteur), `${s.auteur} : ${s.raison}`);
});

test('la raison affichée correspond au critère dominant', async () => {
  const { lili } = await liliAvecReserve({ jimmy: true });
  const tires = (await lili.duJour()).suggestions;
  for (let i = 0; i < 6; i++) tires.push(...(await lili.encore()).suggestions);
  const parAuteur = (a) => tires.filter((s) => s.auteur === a);
  // Un auteur aimé : son nom, et « Le nouveau » pour un livre paru depuis 18 mois (l'horloge est en décembre 2026,
  // le détail des 18 mois est dans collecte-nocturne.test.mjs), sauf pour le tome suivant d'une série qu'elle lit
  // (series.test.mjs).
  assert.ok(parAuteur('M.C. Beaton').length > 0);
  for (const s of parAuteur('M.C. Beaton').filter((x) => x.critere !== 'tome-suivant')) {
    assert.equal(s.critere, 'auteur');
    if (s.annee >= 2026) assert.equal(s.raison, 'Le nouveau M.C. Beaton');
    else if (s.annee < 2025) assert.equal(s.raison, 'Encore un M.C. Beaton');
    else assert.match(s.raison, /^(Le nouveau|Encore un) M\.C\. Beaton$/);
  }
  // Un auteur jamais lu : jamais présenté comme un auteur qu'elle connaît.
  const inconnus = [...parAuteur('D.K. Hood'), ...parAuteur('Virginie Grimaldi')];
  assert.ok(inconnus.length > 0);
  for (const s of inconnus) {
    assert.notEqual(s.critere, 'auteur');
    assert.ok(!s.raison.includes(s.auteur), s.raison);
  }
  const textes = {
    decouverte: /^Une découverte$/,
    proche: /^Dans la veine de (M\.C\. Beaton|Donna Leon|Jean-Luc Bannalec)$/,
    'sous-genre': /^Un (polar de nos régions|cosy mystery|thriller|polar venu d’ailleurs|feel-good)$/,
    nouveaute: /^Une nouveauté$/,
    chats: /^Avec un chat$/,
    popularite: /^Très apprécié des lecteurs$/,
    'tome-suivant': /^Tome \d+ d/,
  };
  for (const s of tires.filter((x) => x.critere !== 'auteur')) assert.match(s.raison, textes[s.critere], `${s.critere} : ${s.raison}`);
});

test('la place d’un auteur jamais lu garde la raison de son critère dominant : un Grimaldi très noté n’est pas « Une découverte »', async () => {
  const { lili } = await liliAvecReserve({ jimmy: true });
  const tires = (await lili.duJour()).suggestions;
  for (let i = 0; i < 9; i++) tires.push(...(await lili.encore()).suggestions);
  // Les places 10, 20 et 30 vont à un auteur qu'elle n'a jamais lu. Les
  // romans de Virginie Grimaldi qui les prennent sont très notés sur Apple
  // Books : c'est ce qui est dit, pas « Une découverte ».
  const places = [tires[9], tires[19], tires[29]];
  for (const s of places) {
    assert.ok(['D.K. Hood', 'Virginie Grimaldi'].includes(s.auteur), s.auteur);
    assert.equal(s.critere, 'popularite', `${s.titre} : ${s.raison}`);
    assert.equal(s.raison, 'Très apprécié des lecteurs');
  }
  for (const s of tires.filter((x) => x.critere === 'decouverte')) assert.equal(s.raison, 'Une découverte');
});
