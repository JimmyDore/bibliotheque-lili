// Routes de l'import depuis les noms de fichiers Kindle, appelées par la
// commande `npm run import` (outils/importer.mjs), toujours pour le compte
// connecté.
//   POST /api/import/decoder { lignes }   titre, auteur, série, tome de chaque ligne, et si elle est déjà importée
//   POST /api/import/chercher { titre, auteur, serie, tome }
//                                         { confiance, livre, candidats, erreurs } (voir confiance() dans import.mjs)
//   PUT  /api/import/lecture { ligne, livreId?, titre, auteur, serie, tome }
//                                         lecture « à trier » sur le livre choisi, ou sur un livre inconnu ; { livre, nouvelle }
import { Hono } from 'hono';
import { decoderLignes } from './noms-de-fichiers.mjs';
import { lignesImportees, chercherPourImport, confiance, importerLigne } from './import.mjs';
import { rangerLivres, resumeListe, livreParId } from './livres.mjs';
import { avecEtat } from './etat-compte.mjs';

const MAX_LIGNES = 2000;
const MAX_TEXTE = 500;
const MAX_CANDIDATS = 8;

const texte = (v) => (typeof v === 'string' ? v.trim().slice(0, MAX_TEXTE) : '');
const tomeDe = (v) => (Number.isInteger(v) && v > 0 && v < 1000 ? v : null);

/** Le livre décodé d'un corps de requête : { titre, auteur, serie, tome }. */
const livreDecode = (corps) => ({
  titre: texte(corps?.titre),
  auteur: texte(corps?.auteur),
  serie: texte(corps?.serie) || null,
  tome: tomeDe(corps?.tome),
});

export function routesImport({ db, maintenant, catalogue, enrichisseur }) {
  const app = new Hono();

  app.post('/decoder', async (c) => {
    const { lignes } = (await c.req.json().catch(() => null)) ?? {};
    if (!Array.isArray(lignes) || lignes.length > MAX_LIGNES) return c.json({ erreur: 'Liste de lignes attendue' }, 400);
    const propres = lignes.map(texte).filter(Boolean);
    const importees = lignesImportees(db, c.get('compte').id, propres);
    return c.json({ livres: decoderLignes(propres).map((l) => ({ ...l, importe: importees.get(l.ligne) ?? null })) });
  });

  app.post('/chercher', async (c) => {
    const decode = livreDecode(await c.req.json().catch(() => null));
    if (!decode.titre) return c.json({ erreur: 'Titre manquant' }, 400);
    const { livres, erreurs } = await chercherPourImport(catalogue, decode);
    const ranges = rangerLivres(db, livres.slice(0, MAX_CANDIDATS), maintenant);
    enrichisseur.planifier(ranges.map((l) => l.id));
    const juge = confiance(decode, ranges, erreurs);
    const candidats = avecEtat(db, c.get('compte').id, ranges.map(resumeListe));
    const livre = juge.livre ? candidats.find((l) => l.id === juge.livre.id) : null;
    return c.json({ confiance: juge.confiance, livre, candidats, erreurs });
  });

  app.put('/lecture', async (c) => {
    const corps = await c.req.json().catch(() => null);
    const ligne = texte(corps?.ligne);
    const decode = livreDecode(corps);
    const livreId = corps?.livreId ?? null;
    if (!ligne || !decode.titre) return c.json({ erreur: 'Ligne et titre attendus' }, 400);
    if (livreId !== null && !(Number.isInteger(livreId) && livreId > 0)) return c.json({ erreur: 'Livre invalide' }, 400);
    const compteId = c.get('compte').id;
    const fait = importerLigne(db, compteId, { ligne, livreId, ...decode }, maintenant);
    if (!fait) return c.json({ erreur: 'Livre introuvable' }, 404);
    if (fait.nouvelle) enrichisseur.planifier([fait.id]);
    const [livre] = avecEtat(db, compteId, [resumeListe(livreParId(db, fait.id))]);
    return c.json({ livre, nouvelle: fait.nouvelle });
  });

  return app;
}
