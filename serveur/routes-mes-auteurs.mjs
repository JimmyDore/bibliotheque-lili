// Routes de la page « Mes auteurs » (app/mes-auteurs.html), pour le compte connecté.
//   GET    /api/mes-auteurs                         { auteurs, reponses } ; 404 si rien n'est préparé pour lui
//   GET    /api/mes-auteurs/couvertures/:auteur     planche de couvertures (JPEG)
//   PUT    /api/mes-auteurs/reponses/:sorte/:cle    garde une réponse (livres, genres, ajouts, auteurs)
//   DELETE /api/mes-auteurs/reponses/:sorte/:cle    la retire
import { Hono } from 'hono';
import { auteursDuCompte, plancheDeLAuteur, reponseValable, reponsesDuCompte, garderReponse, oterReponse } from './mes-auteurs.mjs';

export function routesMesAuteurs({ db, maintenant, dossierMesAuteurs = null }) {
  const app = new Hono();
  const absent = (c) => c.json({ erreur: 'Introuvable' }, 404);

  app.get('/', async (c) => {
    const { id } = c.get('compte');
    const auteurs = await auteursDuCompte(dossierMesAuteurs, id);
    if (!auteurs) return absent(c);
    return c.json({ auteurs, reponses: reponsesDuCompte(db, id) }, 200, { 'Cache-Control': 'no-store' });
  });

  app.get('/couvertures/:auteur', async (c) => {
    const planche = await plancheDeLAuteur(dossierMesAuteurs, c.get('compte').id, c.req.param('auteur'));
    if (!planche) return absent(c);
    return c.body(planche, 200, { 'Content-Type': 'image/jpeg', 'Cache-Control': 'private, max-age=86400' });
  });

  app.put('/reponses/:sorte/:cle', async (c) => {
    const { id } = c.get('compte');
    const { sorte, cle } = c.req.param();
    const auteurs = await auteursDuCompte(dossierMesAuteurs, id);
    if (!auteurs) return absent(c);
    const contenu = reponseValable(auteurs, sorte, cle, await c.req.json().catch(() => null));
    if (!contenu) return c.json({ erreur: 'Réponse invalide' }, 400);
    if (!garderReponse(db, id, sorte, cle, contenu, maintenant().toISOString())) return c.json({ erreur: 'Trop d’ajouts' }, 400);
    return c.json({ ok: true });
  });

  app.delete('/reponses/:sorte/:cle', (c) => {
    oterReponse(db, c.get('compte').id, c.req.param('sorte'), c.req.param('cle'));
    return c.json({ ok: true });
  });

  return app;
}
