// Apple Books, par l'API publique iTunes Search (sans clé, environ 20 appels
// par minute). Livres numériques de la boutique française.
import { normaliser, choisirAuteur, langueProbable } from './texte.mjs';

const BASE = 'https://itunes.apple.com/search';

function url(terme, { auteur = false, limite = 25 } = {}) {
  const params = new URLSearchParams({ term: normaliser(terme), media: 'ebook', country: 'fr', limit: String(limite) });
  if (auteur) params.set('attribute', 'authorTerm');
  return `${BASE}?${params}`;
}

/**
 * @param {string} json réponse brute
 * @param {string} [demande] le texte cherché, pour choisir l'auteur parmi « auteur & traducteurs »
 */
function lire(json, demande) {
  const { results = [] } = typeof json === 'string' ? JSON.parse(json) : json;
  return results
    .filter((r) => r.trackId && r.trackName)
    .map((r) => ({
      source: 'apple',
      ref: String(r.trackId),
      titre: r.trackName.trim(),
      auteur: choisirAuteur(r.artistName ?? '', demande),
      auteurs: r.artistName ?? '',
      auteurBnf: null,
      isbn: null,
      editeur: null,
      collection: null,
      annee: r.releaseDate ? Number(r.releaseDate.slice(0, 4)) : null,
      // Apple ne dit pas la langue : la boutique française vend aussi des traductions néerlandaises, allemandes…
      langue: langueProbable(r.trackName, r.description),
      resume: r.description ?? null,
      couverture: r.artworkUrl100?.replace(/\/\d+x\d+bb\.(\w+)$/, '/600x600bb.$1') ?? null,
      infos: {
        // Le jour de sortie (AAAA-MM-JJ), pour compter les 18 mois d'une nouveauté.
        date: /^\d{4}-\d\d-\d\d/.test(r.releaseDate ?? '') ? r.releaseDate.slice(0, 10) : null,
        genres: (r.genres ?? []).filter((g) => g !== 'Livres'),
        note: r.averageUserRating ?? null,
        nbNotes: r.userRatingCount ?? null,
      },
      ecartee: /\(audio\)|livre audio|gros caract/i.test(r.trackName) ? 'audio' : null,
    }));
}

export const apple = {
  recherche: (terme, limite = 25) => url(terme, { limite }),
  catalogueAuteur: (auteur) => url(auteur, { auteur: true, limite: 200 }),
  lire,
};
