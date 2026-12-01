// Module catalogue : le seul qui parle aux sources externes (BnF SRU, Apple
// Books, Google Books). Il reçoit `fetch`, l'horloge et `attendre` par
// injection ; les tests rejouent des réponses enregistrées.
//
//   const catalogue = creerCatalogue({ fetch, maintenant, attendre, cleGoogle });
//   await catalogue.chercher('bussi')                         // recherche libre
//   await catalogue.chercherLivre({ titre, auteur })          // un livre précis (import)
//   await catalogue.catalogueAuteur('M.C. Beaton')            // tout un auteur (collecte, séries)
//   await catalogue.parutions({ editeur, collections, depuis }) // nouvelles notices BnF d'un éditeur ou d'une collection
//   await catalogue.parMotDuTitre('chat', { depuis })          // nouvelles notices BnF dont le titre a ce mot
//   await catalogue.rechercheApple(terme, { genres, motDuTitre }) // recherche Apple filtrée (genres, mot du titre)
//   await catalogue.telechargerCouverture(urls)               // { type, octets } | null
//
// Les trois recherches rendent { livres, erreurs } : `livres` vient de
// regrouper() (chaque entrée porte `cle`, `editions` et la fiche `livre`),
// `erreurs` liste les sources qui n'ont pas répondu.
import { bnf } from './bnf.mjs';
import { apple } from './apple.mjs';
import { google } from './google.mjs';
import { creerFile } from './file.mjs';
import { regrouper } from './regrouper.mjs';
import { correspondance, titreCorrespond, auteurCorrespond, jetons, normaliser, titrePrincipal } from './texte.mjs';

export { regrouper, composerLivre, PROVENANCES } from './regrouper.mjs';
export { normaliser, jetons, cleLivre, decouperTitre, nettoyerResume } from './texte.mjs';

// Un User-Agent générique : rien qui désigne Lili ni Jimmy.
export const USER_AGENT = 'BibliothequePerso/0.1';
const DELAI_MAX_MS = 15_000;
// En dessous de ce nombre de livres, la recherche demande renfort à Google Books.
const PEU_DE_RESULTATS = 8;

// Google Books permet environ 1 000 requêtes par jour : au-delà, le catalogue
// s'en passe jusqu'au lendemain (jour de Paris), comme sans clé.
const QUOTA_GOOGLE_PAR_JOUR = 1000;
const jourParis = new Intl.DateTimeFormat('fr-CA', { timeZone: 'Europe/Paris', year: 'numeric', month: '2-digit', day: '2-digit' });

/** Le titre porte-t-il ce mot, au singulier ou au pluriel ? */
const aLeMot = (titre, mot) => {
  const m = normaliser(mot);
  return jetons(titre).some((t) => t === m || t === `${m}s` || t === `${m}x`);
};

const attendreVraiment = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * @param {object} o
 * @param {typeof fetch} o.fetch
 * @param {() => Date} [o.maintenant]
 * @param {(ms: number) => Promise<void>} [o.attendre]
 * @param {string} [o.cleGoogle] sans clé, Google Books n'est jamais appelé
 * @param {number} [o.quotaGoogle] appels à Google Books par jour au plus
 */
export function creerCatalogue({
  fetch,
  maintenant = () => new Date(),
  attendre = attendreVraiment,
  cleGoogle = null,
  quotaGoogle = QUOTA_GOOGLE_PAR_JOUR,
}) {
  if (!fetch) throw new Error('fetch est obligatoire');
  // Appels à Google du jour. Rend vrai et les compte s'il en reste `n`.
  const compteGoogle = { jour: null, appels: 0 };
  const googlePermet = (n) => {
    if (!cleGoogle) return false;
    const jour = jourParis.format(maintenant());
    if (compteGoogle.jour !== jour) Object.assign(compteGoogle, { jour, appels: 0 });
    if (compteGoogle.appels + n > quotaGoogle) return false;
    compteGoogle.appels += n;
    return true;
  };
  const files = {
    bnf: creerFile({ espacementMs: 500, maintenant, attendre }),
    // Apple coupe au-delà d'une vingtaine d'appels par minute.
    apple: creerFile({ espacementMs: 300, parMinute: 20, maintenant, attendre }),
    google: creerFile({ espacementMs: 200, maintenant, attendre }),
    images: creerFile({ espacementMs: 100, maintenant, attendre }),
  };
  const fileDe = (url) => {
    const hote = new URL(url).hostname;
    if (hote === 'catalogue.bnf.fr') return files.bnf;
    if (hote === 'itunes.apple.com') return files.apple;
    if (hote === 'www.googleapis.com') return files.google;
    return files.images;
  };

  // Aucun cookie, aucun référent : seulement un User-Agent générique.
  const appeler = (url) =>
    fileDe(url)(async () => {
      const res = await fetch(url, {
        headers: { 'user-agent': USER_AGENT, accept: '*/*' },
        redirect: 'follow',
        signal: AbortSignal.timeout(DELAI_MAX_MS),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status} pour ${new URL(url).hostname}`);
      return res;
    });
  const texte = async (url) => (await appeler(url)).text();

  // Interroge plusieurs sources en parallèle ; une source en panne n'empêche pas les autres.
  async function interroger(demandes) {
    const erreurs = new Set();
    const lots = await Promise.all(
      demandes.map(async ({ source, url, lire }) => {
        try {
          return lire(await texte(url));
        } catch {
          erreurs.add(source);
          return [];
        }
      }),
    );
    return { editions: lots.flat(), erreurs };
  }

  const resultat = (editions, erreurs) => ({ livres: regrouper(editions), erreurs: [...erreurs] });

  return {
    /** Recherche libre : Lili tape un titre, un auteur, ou les deux. */
    async chercher(q) {
      if (!jetons(q).length) return { livres: [], erreurs: [] };
      const garder = (e) => correspondance(q, { ...e, auteur: e.auteurs ?? e.auteur }) !== null;
      const premiere = await interroger([
        { source: 'bnf', url: bnf.url(bnf.parAuteur(q), 40), lire: bnf.lire },
        { source: 'bnf', url: bnf.url(bnf.parTitre(q), 40), lire: bnf.lire },
        { source: 'apple', url: apple.recherche(q), lire: (j) => apple.lire(j, q) },
      ]);
      let editions = premiere.editions.filter(garder);
      const erreurs = premiere.erreurs;
      if (regrouper(editions).length < PEU_DE_RESULTATS && googlePermet(2)) {
        const renfort = await interroger([
          { source: 'google', url: google.parTitre(q, cleGoogle), lire: (j) => google.lire(j, q) },
          { source: 'google', url: google.parAuteur(q, cleGoogle), lire: (j) => google.lire(j, q) },
        ]);
        editions = editions.concat(renfort.editions.filter(garder));
        for (const s of renfort.erreurs) erreurs.add(s);
      }
      const { livres } = resultat(editions, erreurs);
      // Le titre exact d'abord, puis les œuvres aux nombreuses éditions, puis les plus récentes.
      const exact = (l) => (normaliser(l.livre.titre) === normaliser(q) ? 0 : 1);
      livres.sort((a, b) => exact(a) - exact(b) || b.livre.nbEditions - a.livre.nbEditions || (b.livre.annee ?? 0) - (a.livre.annee ?? 0));
      return { livres, erreurs: [...erreurs] };
    },

    /** Un livre précis, par titre et auteur : un résultat n'est gardé que si les deux correspondent. */
    async chercherLivre({ titre, auteur }) {
      const garder = (e) => titreCorrespond(titre, e.titre) && auteurCorrespond(auteur, e.auteurs ?? e.auteur);
      const demandes = [
        { source: 'bnf', url: bnf.url(bnf.parTitreEtAuteur(titrePrincipal(titre), auteur), 30), lire: bnf.lire },
        { source: 'apple', url: apple.recherche(`${titrePrincipal(titre)} ${auteur}`), lire: (j) => apple.lire(j, auteur) },
      ];
      if (googlePermet(1)) {
        demandes.push({ source: 'google', url: google.parTitreEtAuteur(titrePrincipal(titre), auteur, cleGoogle), lire: (j) => google.lire(j, auteur) });
      }
      const { editions, erreurs } = await interroger(demandes);
      return resultat(editions.filter(garder), erreurs);
    },

    /** Tout ce que la BnF et Apple Books connaissent d'un auteur (et Google si la clé existe). */
    async catalogueAuteur(auteur) {
      const garder = (e) => auteurCorrespond(auteur, e.auteurs ?? e.auteur);
      const demandes = [
        { source: 'bnf', url: bnf.url(bnf.parAuteur(auteur), 50), lire: bnf.lire },
        { source: 'apple', url: apple.catalogueAuteur(auteur), lire: (j) => apple.lire(j, auteur) },
      ];
      if (googlePermet(1)) demandes.push({ source: 'google', url: google.parAuteur(auteur, cleGoogle), lire: (j) => google.lire(j, auteur) });
      const { editions, erreurs } = await interroger(demandes);
      return resultat(editions.filter(garder), erreurs);
    },

    /**
     * Les notices BnF d'un éditeur (ou, sans éditeur, de la première
     * collection), créées ou modifiées depuis `depuis` (AAAA-MM-JJ). Avec
     * `collections`, seules les éditions de ces collections sont gardées.
     */
    async parutions({ editeur = null, collections = [], depuis = null }) {
      const requete = editeur ? bnf.parEditeur(editeur, depuis) : bnf.parCollection(collections[0], depuis);
      const voulues = new Set(collections.map(normaliser));
      const garder = (e) => !voulues.size || voulues.has(normaliser(e.collection ?? ''));
      const { editions, erreurs } = await interroger([{ source: 'bnf', url: bnf.url(requete, 50), lire: bnf.lire }]);
      return resultat(editions.filter(garder), erreurs);
    },

    /** Les notices BnF dont le titre porte ce mot (ou son pluriel), créées ou modifiées depuis `depuis`. */
    async parMotDuTitre(mot, { depuis = null } = {}) {
      const { editions, erreurs } = await interroger([{ source: 'bnf', url: bnf.url(bnf.parMotDuTitre(mot, depuis), 50), lire: bnf.lire }]);
      return resultat(editions.filter((e) => aLeMot(e.titre, mot)), erreurs);
    },

    /**
     * Une recherche Apple Books, dont on ne garde que les livres d'un des
     * `genres` Apple (« Mystères cozy »…) et, avec `motDuTitre`, ceux dont le
     * titre porte ce mot.
     */
    async rechercheApple(terme, { genres = [], motDuTitre = null } = {}) {
      const garder = (e) =>
        (!genres.length || e.infos.genres.some((g) => genres.includes(g))) && (!motDuTitre || aLeMot(e.titre, motDuTitre));
      const { editions, erreurs } = await interroger([{ source: 'apple', url: apple.recherche(terme, 50), lire: (j) => apple.lire(j) }]);
      return resultat(editions.filter(garder), erreurs);
    },

    /** Essaie les adresses dans l'ordre ; rend la première vraie image. */
    async telechargerCouverture(urls) {
      for (const url of urls) {
        try {
          const res = await appeler(url);
          const type = (res.headers.get('content-type') ?? '').split(';')[0].trim();
          const octets = new Uint8Array(await res.arrayBuffer());
          // Une image de quelques octets est un pixel ou un « pas de couverture ».
          if (type.startsWith('image/') && octets.length > 1000) return { type, octets, url };
        } catch {
          // source suivante
        }
      }
      return null;
    },
  };
}

