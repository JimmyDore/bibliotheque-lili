// Les livres jeunesse (classement `jeunesse`) : jamais suggérés, et leurs
// lectures ne disent rien des goûts d'un compte. Ils restent trouvables dans
// Chercher. Les livres viennent des vraies réponses des sources, rejouées ; le
// classement jeunesse est posé à la main, comme Haiku l'aurait fait.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { banc } from './banc.mjs';
import { rejouer } from './enregistrements/rejouer.mjs';
import { classementDuLivre, enregistrerClassement } from './classements.mjs';
import { livreParId } from './livres.mjs';
import { prochesACollecter } from './collecte.mjs';

const ENREGISTREMENTS = ['auteur-mc-beaton', 'auteur-dk-hood', 'auteur-donna-leon', 'auteur-jean-luc-bannalec', 'auteur-virginie-grimaldi'];

async function bancJeunesse() {
  const b = banc({ fetch: rejouer(...ENREGISTREMENTS), app: { cleGoogle: 'cle-google-de-test', famillesCollecte: ['auteurs-lus'] } });
  const lecteur = async (prenom) => {
    const { cookie } = await b.compteConnecte(prenom);
    const appeler = (chemin, init = {}) => b.requete(chemin, { cookie, accept: 'application/json', ...init });
    const lire = async (chemin, init) => {
      const res = await appeler(chemin, init);
      assert.equal(res.status, 200, chemin);
      return res.json();
    };
    return {
      livresDe: async (auteur) => (await lire(`/api/chercher?${new URLSearchParams({ auteur })}`)).livres,
      lu: (id, avis) => appeler(`/api/lus/${id}`, { method: 'PUT', corps: avis ? { avis } : undefined }),
      /** Toutes les suggestions que la réserve peut donner aujourd'hui. */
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
  };
  const enJeunesse = (livres) => {
    for (const { id } of livres) {
      const c = classementDuLivre(b.db, id);
      enregistrerClassement(b.db, id, { ...c, jeunesse: true, par: 'haiku', resumeLu: livreParId(b.db, id).resume }, b.maintenant().toISOString());
    }
  };
  return { b, lecteur, enJeunesse };
}

test('un livre jeunesse n’est jamais suggéré, mais reste dans Chercher', async () => {
  const { b, lecteur, enJeunesse } = await bancJeunesse();
  const lili = await lecteur('Lili');
  const beaton = await lili.livresDe('M.C. Beaton');
  await lili.lu(beaton[0].id, 'aime');
  await b.app.collecte();
  const temoin = await (await lecteur('Témoin')).toutes();
  const jeunes = temoin.filter((s) => s.auteur === 'M.C. Beaton').slice(0, 5);
  assert.equal(jeunes.length, 5);
  enJeunesse(jeunes);

  const tirees = new Set((await lili.toutes()).map((s) => s.id));
  assert.ok(tirees.size > 10);
  for (const j of jeunes) assert.ok(!tirees.has(j.id), `${j.titre} suggéré`);
  const trouves = new Set((await lili.livresDe('M.C. Beaton')).map((l) => l.id));
  assert.ok(jeunes.some((j) => trouves.has(j.id)));
});

test('les lectures jeunesse ne pèsent pas dans le profil : ni auteur, ni « dans la veine de »', async () => {
  const { b, lecteur, enJeunesse } = await bancJeunesse();
  const lili = await lecteur('Lili');
  const leon = (await lili.livresDe('Donna Leon')).slice(0, 8);
  const [beaton] = await lili.livresDe('M.C. Beaton');
  await lili.lu(beaton.id, 'aime');
  for (const l of leon) await lili.lu(l.id, 'aime');
  await b.app.collecte(); // Leon entre dans la réserve tant que ses livres ne sont pas classés jeunesse
  enJeunesse(leon);

  const tirees = await lili.toutes();
  const deLeon = tirees.filter((s) => s.auteur === 'Donna Leon');
  assert.ok(deLeon.length > 0, 'ses livres pour adultes restent des candidats');
  for (const s of deLeon) assert.notEqual(s.critere, 'auteur', s.raison);
  for (const s of tirees) assert.ok(!s.raison.includes('Donna Leon'), s.raison);
});

test('une série lue en jeunesse ne propose pas de tome suivant', async () => {
  const { b, lecteur, enJeunesse } = await bancJeunesse();
  const lili = await lecteur('Lili');
  const [leon] = await lili.livresDe('Donna Leon');
  const [beaton] = await lili.livresDe('M.C. Beaton');
  await lili.lu(leon.id, 'aime');
  await lili.lu(beaton.id, 'aime');
  await b.app.collecte();
  const reserve = await (await lecteur('Témoin')).toutes();
  const macbeth1 = reserve.find((s) => s.titre === 'Qui prend la mouche');
  const raisin1 = reserve.find((s) => s.titre === 'La Quiche fatale');
  await lili.lu(macbeth1.id, 'aime');
  await lili.lu(raisin1.id, 'aime');
  enJeunesse([macbeth1]);

  const suivants = (await lili.toutes()).filter((s) => s.critere === 'tome-suivant').map((s) => s.raison);
  assert.ok(suivants.some((r) => r.includes('Agatha Raisin')), suivants.join(' | '));
  assert.ok(!suivants.some((r) => r.includes('Hamish Macbeth')), suivants.join(' | '));
});

test('un tome classé jeunesse au milieu d’une série pour adultes n’est pas sauté', async () => {
  const { b, lecteur, enJeunesse } = await bancJeunesse();
  const lili = await lecteur('Lili');
  const [beaton] = await lili.livresDe('M.C. Beaton');
  await lili.lu(beaton.id, 'aime');
  await b.app.collecte();
  const reserve = await (await lecteur('Témoin')).toutes();
  await lili.lu(reserve.find((s) => s.titre === 'Qui prend la mouche').id, 'aime'); // Hamish Macbeth 1
  enJeunesse([reserve.find((s) => s.titre === 'Qui va à la chasse')]); // tome 2

  const suivants = (await lili.toutes()).filter((s) => s.raison.includes('Hamish Macbeth'));
  assert.deepEqual(suivants.map((s) => s.raison), []);
});

test('la collecte ne suit ni un auteur lu en jeunesse, ni ses éditeurs', async () => {
  const { b, lecteur, enJeunesse } = await bancJeunesse();
  const lili = await lecteur('Lili');
  const [beaton] = await lili.livresDe('M.C. Beaton');
  const leon = (await lili.livresDe('Donna Leon')).slice(0, 12);
  await lili.lu(beaton.id, 'aime');
  for (const l of leon) await lili.lu(l.id, 'aime');
  assert.ok(prochesACollecter(b.db).some((d) => d.libelle === 'Calmann-Lévy noir'));
  enJeunesse(leon);
  assert.ok(!prochesACollecter(b.db).some((d) => d.libelle === 'Calmann-Lévy noir'));
  assert.deepEqual((await b.app.collecte()).faites, ['M.C. Beaton']);
});

test('un compte qui n’a lu que de la jeunesse repart de l’amorce', async () => {
  const { b, lecteur, enJeunesse } = await bancJeunesse();
  const lili = await lecteur('Lili');
  const [leon] = await lili.livresDe('Donna Leon');
  await lili.lu(leon.id, 'aime');
  enJeunesse([leon]);
  const { faites } = await b.app.collecte();
  assert.deepEqual(faites.sort(), ['D.K. Hood', 'Donna Leon', 'Jean-Luc Bannalec', 'M.C. Beaton', 'Virginie Grimaldi']);
  assert.ok((await lili.toutes()).some((s) => s.critere === 'auteur'));
});
