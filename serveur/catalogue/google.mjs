// Google Books API v1, avec clé (sans clé, Google répond 429 à tout). Quota
// d'environ 1 000 requêtes par jour : la recherche ne l'appelle qu'en renfort.
import { motsBruts, choisirAuteur } from './texte.mjs';

const BASE = 'https://www.googleapis.com/books/v1/volumes';
// Seulement les champs lus : des réponses plus petites.
const CHAMPS =
  'items(id,volumeInfo(title,subtitle,authors,publisher,publishedDate,description,industryIdentifiers,categories,averageRating,ratingsCount,imageLinks/thumbnail,language))';

// Google ne confond pas « nympheas » et « nymphéas » : les mots partent tels que tapés.
const prefixer = (prefixe, texte) => motsBruts(texte).map((m) => `${prefixe}:${m}`).join(' ');

function url({ titre, auteur, libre }, cle) {
  const q = libre ?? [titre && prefixer('intitle', titre), auteur && prefixer('inauthor', auteur)].filter(Boolean).join(' ');
  const params = new URLSearchParams({ q, printType: 'books', maxResults: '20', fields: CHAMPS });
  // La clé passe en dernier : les enregistrements la retirent de l'adresse.
  params.set('key', cle);
  return `${BASE}?${params}`;
}

function lire(json, demande) {
  const { items = [] } = typeof json === 'string' ? JSON.parse(json) : json;
  return items
    .filter((i) => i.id && i.volumeInfo?.title)
    .map(({ id, volumeInfo: v }) => {
      const auteurs = (v.authors ?? []).join(' & ');
      const isbn = (v.industryIdentifiers ?? []).find((x) => x.type === 'ISBN_13')?.identifier ?? null;
      return {
        source: 'google',
        ref: id,
        titre: v.title.trim(),
        auteur: choisirAuteur(auteurs, demande),
        auteurs,
        auteurBnf: null,
        isbn,
        editeur: v.publisher ?? null,
        collection: null,
        annee: v.publishedDate ? Number(v.publishedDate.slice(0, 4)) || null : null,
        langue: v.language ?? null,
        resume: v.description ?? null,
        couverture: v.imageLinks?.thumbnail?.replace(/^http:/, 'https:').replace(/&edge=curl/, '') ?? null,
        infos: {
          sousTitre: v.subtitle ?? null,
          // AAAA, AAAA-MM ou AAAA-MM-JJ : la date la plus précise que Google donne.
          date: /^\d{4}(-\d\d){0,2}$/.test(v.publishedDate ?? '') ? v.publishedDate : null,
          genres: v.categories ?? [],
          note: v.averageRating ?? null,
          nbNotes: v.ratingsCount ?? null,
        },
        // Lili lit en français ; une fiche dans une autre langue parle d'un autre livre.
        ecartee: v.language && v.language !== 'fr' ? 'langue' : null,
      };
    });
}

export const google = {
  parTitre: (titre, cle) => url({ titre }, cle),
  parAuteur: (auteur, cle) => url({ auteur }, cle),
  parTitreEtAuteur: (titre, auteur, cle) => url({ titre, auteur }, cle),
  // Sans préfixe, Google retrouve « La Tombe de sa mère » depuis « tombe de sa
  // mere » ; les réponses sont plus larges, à vérifier par titre et auteur.
  // Le texte part tel quel : sans ses petits mots et ses initiales, « Pas un
  // doute D.K. Hood » ne donne plus rien.
  libre: (texte, cle) => url({ libre: texte }, cle),
  lire,
};
