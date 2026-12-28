// Routes de l'onglet Nouveautés, toujours pour le compte connecté.
//   GET    /api/nouveautes          { aParaitre, sortis, auteurs } ; chaque livre porte `parution`, `aVoir`, `resume`
//   GET    /api/nouveautes/a-voir   { aVoir } : combien de livres depuis la dernière visite (la pastille)
//   POST   /api/nouveautes/vues     l'onglet a été vu
//   PUT    /api/suivis { auteur }   « Suivre cet auteur » ; DELETE pour ne plus le suivre ; { auteurs }
import { Hono } from 'hono';
import { classementDuLivre } from './classements.mjs';
import { avecEtat } from './etat-compte.mjs';
import { resumeListe } from './livres.mjs';
import { nouveautesDuCompte, noterVisite } from './nouveautes.mjs';
import { resumeCourt } from './routes-suggestions.mjs';
import { auteursSuivis, nePlusSuivre, suivre } from './suivis.mjs';

export function routesNouveautes({ db, maintenant }) {
  const app = new Hono();

  app.get('/', (c) => {
    const compteId = c.get('compte').id;
    const { aParaitre, sortis } = nouveautesDuCompte(db, compteId, maintenant());
    const cartes = (livres) =>
      avecEtat(
        db,
        compteId,
        livres.map((l) => ({
          ...resumeListe(l),
          parution: l.parution,
          aVoir: l.aVoir,
          resume: resumeCourt(classementDuLivre(db, l.id)?.resume ?? l.resume),
        })),
      );
    return c.json({ aParaitre: cartes(aParaitre), sortis: cartes(sortis), auteurs: auteursSuivis(db, compteId) });
  });

  app.get('/a-voir', (c) => {
    const { aParaitre, sortis } = nouveautesDuCompte(db, c.get('compte').id, maintenant());
    return c.json({ aVoir: [...aParaitre, ...sortis].filter((l) => l.aVoir).length });
  });

  app.post('/vues', (c) => {
    noterVisite(db, c.get('compte').id, maintenant().toISOString());
    return c.json({ aVoir: 0 });
  });
  return app;
}

export function routesSuivis({ db, maintenant }) {
  const app = new Hono();
  const regler = (faire) => async (c) => {
    const { auteur } = (await c.req.json().catch(() => null)) ?? {};
    if (typeof auteur !== 'string' || !auteur.trim() || auteur.length > 200) return c.json({ erreur: 'Auteur attendu' }, 400);
    const compteId = c.get('compte').id;
    faire(compteId, auteur);
    return c.json({ auteurs: auteursSuivis(db, compteId) });
  };
  app.put('/', regler((compteId, auteur) => suivre(db, compteId, auteur, maintenant().toISOString())));
  app.delete('/', regler((compteId, auteur) => nePlusSuivre(db, compteId, auteur)));
  return app;
}
