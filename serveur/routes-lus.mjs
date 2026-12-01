// Routes de Déjà lus, toujours pour le compte connecté.
//   GET    /api/lus?q=…                 les lectures, de la plus récente à la plus ancienne
//   PUT    /api/lus/:id                 « Je l'ai lu » ; règle aussi { avis, mot }
//   DELETE /api/lus/:id                 supprime la lecture
//   POST   /api/lus/:id/pas-encore-lu   retire la lecture, remet le livre dans Ma liste « téléchargé »
import { Hono } from 'hono';
import { AVIS, enTransaction, marquerLu, noterLecture, supprimerLecture, pasEncoreLu, livresLus, lecturesPour } from './lectures.mjs';
import { livreParId, resumeListe } from './livres.mjs';
import { avecEtat } from './etat-compte.mjs';

const MOT_MAX = 2000;

export function routesLus({ db, maintenant }) {
  const app = new Hono();
  const idDe = (c) => {
    const id = Number(c.req.param('id'));
    return Number.isInteger(id) && id > 0 ? id : null;
  };
  const etatDe = (c, id) => avecEtat(db, c.get('compte').id, [{ id }])[0].etat;

  app.get('/', (c) => {
    const compteId = c.get('compte').id;
    const q = (c.req.query('q') ?? '').trim().slice(0, 200);
    return c.json({ livres: avecEtat(db, compteId, livresLus(db, compteId, q).map(resumeListe)) });
  });

  app.put('/:id', async (c) => {
    const id = idDe(c);
    if (!id || !livreParId(db, id)) return c.json({ erreur: 'Livre introuvable' }, 404);
    const corps = (await c.req.json().catch(() => null)) ?? {};
    const { avis, mot } = corps;
    if (avis !== undefined && avis !== null && !AVIS.includes(avis)) return c.json({ erreur: 'Avis inconnu' }, 400);
    if (mot !== undefined && mot !== null && (typeof mot !== 'string' || mot.length > MOT_MAX)) return c.json({ erreur: 'Petit mot invalide' }, 400);
    const compteId = c.get('compte').id;
    const quand = maintenant().toISOString();
    enTransaction(db, () => {
      // Sans avis ni mot, c'est « Je l'ai lu » ; sinon on note une lecture,
      // créée au besoin (le petit mot seul ne trie pas une lecture importée).
      const seulementLu = avis === undefined && mot === undefined;
      if (seulementLu || !lecturesPour(db, compteId, [id]).has(id)) marquerLu(db, compteId, id, quand);
      noterLecture(db, compteId, id, { avis, mot }, quand);
    });
    return c.json({ id, etat: etatDe(c, id) });
  });

  app.delete('/:id', (c) => {
    const id = idDe(c);
    if (id) supprimerLecture(db, c.get('compte').id, id);
    return c.json({ id, etat: id ? etatDe(c, id) : null });
  });

  app.post('/:id/pas-encore-lu', (c) => {
    const id = idDe(c);
    if (!id || !pasEncoreLu(db, c.get('compte').id, id, maintenant().toISOString())) return c.json({ erreur: 'Ce livre n’est pas dans tes lectures' }, 404);
    return c.json({ id, etat: etatDe(c, id) });
  });
  return app;
}
