// Routes de Ma liste, toujours pour le compte connecté.
//   GET    /api/liste        les livres de la liste, « à chercher » d'abord
//   PUT    /api/liste/:id    ajoute le livre (« à chercher »), ou change son statut : { statut }
//   DELETE /api/liste/:id    retire le livre
import { Hono } from 'hono';
import { STATUTS, mettreEnvie, retirerEnvie, livresDeLaListe } from './envies.mjs';
import { livreParId, resumeListe } from './livres.mjs';
import { avecEtat } from './etat-compte.mjs';

export function routesListe({ db, maintenant }) {
  const app = new Hono();
  const idDe = (c) => {
    const id = Number(c.req.param('id'));
    return Number.isInteger(id) && id > 0 ? id : null;
  };
  const etatDe = (c, id) => avecEtat(db, c.get('compte').id, [{ id }])[0].etat;

  app.get('/', (c) => {
    const compteId = c.get('compte').id;
    return c.json({ livres: avecEtat(db, compteId, livresDeLaListe(db, compteId).map(resumeListe)) });
  });

  app.put('/:id', async (c) => {
    const id = idDe(c);
    if (!id || !livreParId(db, id)) return c.json({ erreur: 'Livre introuvable' }, 404);
    const corps = await c.req.json().catch(() => ({}));
    const statut = corps?.statut ?? null;
    if (statut !== null && !STATUTS.includes(statut)) return c.json({ erreur: 'Statut inconnu' }, 400);
    mettreEnvie(db, c.get('compte').id, id, statut, maintenant().toISOString());
    return c.json({ id, etat: etatDe(c, id) });
  });

  app.delete('/:id', (c) => {
    const id = idDe(c);
    if (id) retirerEnvie(db, c.get('compte').id, id);
    return c.json({ id, etat: id ? etatDe(c, id) : null });
  });
  return app;
}
