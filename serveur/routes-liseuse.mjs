// Routes de Ma liseuse, toujours pour le compte connecté.
//   GET    /api/liseuse        les livres de la liseuse, par auteur
//   DELETE /api/liseuse/:id    « Plus sur ma liseuse » : retire le livre
// « Je l'ai lu » (PUT /api/lus/:id) retire aussi le livre de la liseuse.
import { Hono } from 'hono';
import { livresDeLaLiseuse, plusSurLaLiseuse } from './liseuse.mjs';
import { resumeListe } from './livres.mjs';
import { avecEtat } from './etat-compte.mjs';

export function routesLiseuse({ db, maintenant }) {
  const app = new Hono();

  app.get('/', (c) => {
    const compteId = c.get('compte').id;
    return c.json({ livres: avecEtat(db, compteId, livresDeLaLiseuse(db, compteId).map(resumeListe)) });
  });

  app.delete('/:id', (c) => {
    const compteId = c.get('compte').id;
    const id = Number(c.req.param('id'));
    if (!Number.isInteger(id) || id <= 0) return c.json({ erreur: 'Livre introuvable' }, 404);
    plusSurLaLiseuse(db, compteId, id, maintenant().toISOString());
    return c.json({ id, etat: avecEtat(db, compteId, [{ id }])[0].etat });
  });

  return app;
}
