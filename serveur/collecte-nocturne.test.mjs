// Collecte nocturne : sa planification (heure de Paris), ses familles de
// requêtes, les quotas des sources et la qualité de ce qui entre dans la
// réserve. Tout passe par le déclencheur de l'app et l'API HTTP, avec une
// horloge réglable et un `fetch` qui rejoue de vraies réponses enregistrées.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { banc } from './banc.mjs';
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
