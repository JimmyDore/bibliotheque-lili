// Routes de l'écran de tri, toujours pour le compte connecté.
//   GET  /api/tri              { reste, ouvrir, livres } : les lectures « à trier », auteurs
//                              regroupés ; `ouvrir` dit si l'écran s'ouvre tout seul
//   POST /api/tri/:id/passer   le livre reste à trier, en fin de file ; { reste }
//   POST /api/tri/pause        « J'arrête pour aujourd'hui » : plus d'ouverture seule ce jour-là
// Les trois choix passent par les routes de Déjà lus :
//   ❤️ / 😐  PUT  /api/lus/:id { avis }       pose l'avis et trie la lecture
//   📥       POST /api/lus/:id/pas-encore-lu  retire la lecture, envie « téléchargé »
import { Hono } from 'hono';
import { livresATrier, passer, resteATrier, mettreEnPause, ouvrirTri } from './tri.mjs';
import { resumeListe } from './livres.mjs';
import { avecEtat } from './etat-compte.mjs';

export function routesTri({ db, maintenant }) {
  const app = new Hono();

  app.get('/', (c) => {
    const compteId = c.get('compte').id;
    const livres = avecEtat(db, compteId, livresATrier(db, compteId).map(resumeListe));
    const reste = livres.length;
    return c.json({ reste, ouvrir: ouvrirTri(db, compteId, reste, maintenant()), livres });
  });

  app.post('/pause', (c) => {
    mettreEnPause(db, c.get('compte').id, maintenant());
    return c.json({ ouvrir: false });
  });

  app.post('/:id/passer', (c) => {
    const compteId = c.get('compte').id;
    const id = Number(c.req.param('id'));
    if (!Number.isInteger(id) || id <= 0 || !passer(db, compteId, id, maintenant().toISOString())) {
      return c.json({ erreur: 'Ce livre n’est pas à trier' }, 404);
    }
    return c.json({ reste: resteATrier(db, compteId) });
  });

  return app;
}
