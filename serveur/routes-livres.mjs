// Routes de l'onglet Chercher et de la fiche livre.
//   GET /api/chercher?q=…                 recherche libre (titre, auteur ou les deux) ; les livres
//                                         de sa bibliothèque qui correspondent sortent en tête
//   GET /api/chercher?titre=…&auteur=…    un livre précis (utilisé par l'import)
//   GET /api/chercher?auteur=…            tout ce que les sources connaissent d'un auteur
//   GET /api/livres/:id                   fiche, avec `auteurSuivi`
// Chaque livre renvoyé porte `etat`, l'état du compte connecté (serveur/etat-compte.mjs).
//   GET /api/livres/:id/couverture        image téléchargée une fois, ou couverture dessinée
import { Hono } from 'hono';
import { rangerLivres, deSaBibliotheque, resumeListe, fiche, livreParId, adressesCouverture, couvertureEnregistree, enregistrerCouverture } from './livres.mjs';
import { couvertureDessinee } from './couverture-dessinee.mjs';
import { avecEtat } from './etat-compte.mjs';
import { estSuivi } from './suivis.mjs';

const MAX_RESULTATS = 30;

const messageVide = (demande) =>
  demande
    ? `Je n’ai rien trouvé pour « ${demande} ». Essaie avec le nom de l’auteur, tout simplement ?`
    : 'Tape un titre ou le nom d’un auteur.';
const MESSAGE_PANNE = 'Les catalogues ne répondent pas pour l’instant. Réessaie dans un moment.';

export function routesChercher({ db, maintenant, catalogue, enrichisseur }) {
  const app = new Hono();
  app.get('/', async (c) => {
    const q = (c.req.query('q') ?? '').trim().slice(0, 200);
    const titre = (c.req.query('titre') ?? '').trim().slice(0, 200);
    const auteur = (c.req.query('auteur') ?? '').trim().slice(0, 200);
    const demande = q || [titre, auteur].filter(Boolean).join(' ');
    let trouve;
    if (q) trouve = await catalogue.chercher(q);
    else if (titre && auteur) trouve = await catalogue.chercherLivre({ titre, auteur });
    else if (auteur) trouve = await catalogue.catalogueAuteur(auteur);
    else if (titre) trouve = await catalogue.chercher(titre);
    else return c.json({ q: '', livres: [], message: messageVide('') });

    const compteId = c.get('compte').id;
    const ranges = rangerLivres(db, trouve.livres.slice(0, MAX_RESULTATS), maintenant);
    // Classement et résumé réécrit en tâche de fond : la réponse n'attend pas Haiku.
    enrichisseur.planifier(ranges.map((l) => l.id));
    // Une recherche libre montre d'abord les livres de sa bibliothèque qui correspondent.
    const siens = q ? deSaBibliotheque(db, compteId, q) : [];
    const ids = new Set(siens.map((l) => l.id));
    const tous = [...siens, ...ranges.filter((l) => !ids.has(l.id))];
    const livres = avecEtat(db, compteId, tous.map(resumeListe));
    const reponse = { q: demande, livres, erreurs: trouve.erreurs };
    if (!livres.length) reponse.message = ['bnf', 'apple'].every((src) => trouve.erreurs.includes(src)) ? MESSAGE_PANNE : messageVide(demande);
    return c.json(reponse);
  });
  return app;
}

export function routesLivres({ db, maintenant, catalogue }) {
  const app = new Hono();
  const idDe = (c) => {
    const id = Number(c.req.param('id'));
    return Number.isInteger(id) && id > 0 ? id : null;
  };

  app.get('/:id', (c) => {
    const id = idDe(c);
    const f = id && fiche(db, id);
    if (!f) return c.json({ erreur: 'Livre introuvable' }, 404);
    const compteId = c.get('compte').id;
    return c.json({ ...avecEtat(db, compteId, [f])[0], auteurSuivi: estSuivi(db, compteId, f.auteur) });
  });

  app.get('/:id/couverture', async (c) => {
    const id = idDe(c);
    const livre = id && livreParId(db, id);
    if (!livre) return c.json({ erreur: 'Livre introuvable' }, 404);
    let image = couvertureEnregistree(db, id);
    if (!image) {
      const trouvee = await catalogue.telechargerCouverture(adressesCouverture(db, id));
      enregistrerCouverture(db, id, trouvee, maintenant().toISOString());
      image = trouvee;
    }
    const entetes = { 'Cache-Control': 'private, max-age=86400' };
    if (image?.octets) return c.body(Buffer.from(image.octets), 200, { ...entetes, 'Content-Type': image.type });
    return c.body(couvertureDessinee(livre), 200, { ...entetes, 'Content-Type': 'image/svg+xml; charset=utf-8' });
  });
  return app;
}
