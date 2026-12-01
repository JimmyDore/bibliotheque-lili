// Routes de l'onglet À découvrir, pour le compte connecté.
//   GET  /api/suggestions                 les 3 du jour (tirées au premier appel, puis les mêmes toute la journée)
//   POST /api/suggestions/encore          3 de plus, sans répétition dans la journée
//   PUT  /api/suggestions/:id/reaction    { reaction: 'tente' | 'pas-pour-moi' } ; rend { id, etat }
// Chaque suggestion : la fiche courte du livre (resumeListe), `resume` court,
// `raison`, `critere`, `rang` et `etat`.
import { Hono } from 'hono';
import { livreParId, resumeListe } from './livres.mjs';
import { classementDuLivre } from './classements.mjs';
import { avecEtat } from './etat-compte.mjs';
import { serieDuJour, encore } from './tirage.mjs';
import { reagir, REACTIONS } from './reactions.mjs';

const MESSAGE_VIDE = 'Je prépare tes premières suggestions. Reviens demain matin, elles t’attendront.';
const MESSAGE_EPUISE = 'C’est tout pour aujourd’hui ! De nouvelles idées arrivent demain.';
const LONGUEUR_RESUME = 320;

/** Les premières phrases d'un résumé, sans dépasser LONGUEUR_RESUME caractères. */
export function resumeCourt(texte) {
  if (!texte) return null;
  const propre = texte.replace(/\s+/g, ' ').trim();
  if (propre.length <= LONGUEUR_RESUME) return propre;
  const phrases = propre.match(/[^.!?…]+[.!?…]+["»”]?\s*/g) ?? [];
  let court = '';
  for (const p of phrases) {
    if ((court + p).length > LONGUEUR_RESUME) break;
    court += p;
  }
  if (court.trim()) return court.trim();
  return `${propre.slice(0, LONGUEUR_RESUME).replace(/\s+\S*$/, '')}…`;
}

export function routesSuggestions({ db, maintenant }) {
  const app = new Hono();

  const enCartes = (compteId, tirees) => {
    const cartes = tirees.map((s) => {
      const livre = livreParId(db, s.livre_id);
      return {
        ...resumeListe(livre),
        resume: resumeCourt(classementDuLivre(db, s.livre_id)?.resume ?? livre.resume),
        raison: s.raison,
        critere: s.critere,
        rang: s.rang,
      };
    });
    return avecEtat(db, compteId, cartes);
  };

  app.get('/', (c) => {
    const compteId = c.get('compte').id;
    const { jour, suggestions } = serieDuJour(db, compteId, maintenant());
    // Un livre écarté par « Pas pour moi » disparaît aussitôt.
    const cartes = enCartes(compteId, suggestions).filter((s) => s.etat.reaction !== 'pas-pour-moi');
    return c.json({ jour, suggestions: cartes, ...(suggestions.length ? {} : { message: MESSAGE_VIDE }) });
  });

  app.post('/encore', (c) => {
    const compteId = c.get('compte').id;
    const { jour, suggestions } = encore(db, compteId, maintenant());
    return c.json({ jour, suggestions: enCartes(compteId, suggestions), ...(suggestions.length ? {} : { message: MESSAGE_EPUISE }) });
  });

  app.put('/:id/reaction', async (c) => {
    const id = Number(c.req.param('id'));
    if (!Number.isInteger(id) || id <= 0 || !livreParId(db, id)) return c.json({ erreur: 'Livre introuvable' }, 404);
    const { reaction } = (await c.req.json().catch(() => ({}))) ?? {};
    if (!REACTIONS.includes(reaction)) return c.json({ erreur: 'Réaction inconnue' }, 400);
    const compteId = c.get('compte').id;
    reagir(db, compteId, id, reaction, maintenant().toISOString());
    return c.json({ id, etat: avecEtat(db, compteId, [{ id }])[0].etat });
  });
  return app;
}
