// Regroupement des éditions en livres (une œuvre = un livre).
import { cleLivre, cleAuteur, decouperTitre, titrePrincipal, nettoyerResume, noms } from './texte.mjs';
import { HORS_LIVRE } from './bnf.mjs';

export const PROVENANCES = { bnf: 'BnF', apple: 'Apple Books', google: 'Google Books' };
const ORDRE_SOURCES = ['bnf', 'apple', 'google'];

/** Clé de regroupement d'une édition. */
export const cleEdition = (e) => cleLivre(e.titre, e.auteur);

/**
 * Compose la fiche d'un livre à partir de toutes ses éditions, même écartées :
 * titre et auteur d'une édition gardée (BnF d'abord), résumé le plus complet
 * (BnF d'abord : c'est la 4e de couverture de l'éditeur),
 * couvertures de la plus récente à la plus ancienne, année de première parution.
 */
export function composerLivre(editions) {
  // Les éditions « fichier » viennent d'un nom de fichier importé : elles ne
  // servent qu'en dernier recours (livre inconnu, série que les sources taisent).
  const sources = editions.filter((e) => e.source !== 'fichier');
  const fichiers = editions.filter((e) => e.source === 'fichier');
  const gardees = sources.filter((e) => !e.ecartee);
  // Le titre et l'auteur viennent de la BnF quand elle connaît le livre, même
  // par une édition écartée : sa typographie est la plus soignée.
  const tri = (a, b) =>
    ORDRE_SOURCES.indexOf(a.source) - ORDRE_SOURCES.indexOf(b.source) ||
    Number(Boolean(a.ecartee)) - Number(Boolean(b.ecartee)) ||
    (a.annee ?? 9999) - (b.annee ?? 9999);
  const reference = [...sources].sort(tri)[0] ?? fichiers[0];
  // Le titre d'un nom de fichier est déjà décodé (serveur/noms-de-fichiers.mjs).
  const decoupe = reference.source === 'fichier' ? { titre: reference.titre, serie: null } : decouperTitre(reference.titre);
  // La série notée par la BnF d'abord, puis celle qu'un titre porte (« Hamish Macbeth 29 - … »),
  // puis celle du nom de fichier.
  const serie =
    sources.find((e) => e.serie) ??
    (decoupe.serie ? decoupe : sources.map((e) => decouperTitre(e.titre)).find((d) => d.serie)) ??
    fichiers.find((e) => e.serie);
  const annees = editions.map((e) => e.annee).filter((a) => a && a > 1400);
  const resumes = editions
    .map((e) => ({ texte: nettoyerResume(e.resume), source: e.source }))
    .filter((r) => r.texte)
    // La 4e de couverture de la BnF d'abord, puis Apple, puis Google ; à source égale, le plus complet.
    .sort((a, b) => ORDRE_SOURCES.indexOf(a.source) - ORDRE_SOURCES.indexOf(b.source) || b.texte.length - a.texte.length);
  const parRecence = (a, b) => (b.annee ?? 0) - (a.annee ?? 0);
  const couvertures = [...[...gardees].sort(parRecence), ...editions.filter((e) => e.ecartee).sort(parRecence)]
    .map((e) => e.couverture)
    .filter(Boolean);
  return {
    cle: cleEdition(reference),
    titre: reference.source === 'fichier' ? decoupe.titre : titrePrincipal(decoupe.titre) || decoupe.titre,
    auteur: reference.auteur,
    auteurBnf: editions.find((e) => e.auteurBnf)?.auteurBnf ?? null,
    serie: serie?.serie ?? null,
    tome: serie?.tome ?? null,
    annee: annees.length ? Math.min(...annees) : null,
    resume: resumes[0]?.texte ?? null,
    resumeSource: resumes[0]?.source ?? null,
    couvertures: [...new Set(couvertures)],
    nbEditions: gardees.length,
  };
}

/**
 * Apple et Google mêlent auteur et traducteurs (« Françoise Sorbier (du) &
 * M.C. Beaton »). L'auteur est le nom qui revient le plus dans le lot ; à
 * égalité, celui déjà choisi.
 */
function avecAuteurPrincipal(editions) {
  const frequence = new Map();
  for (const e of editions) {
    for (const n of new Set(noms(e.auteurs ?? e.auteur).map(cleAuteur))) frequence.set(n, (frequence.get(n) ?? 0) + 1);
  }
  const poids = (n) => frequence.get(cleAuteur(n)) ?? 0;
  return editions.map((e) => {
    const liste = noms(e.auteurs ?? '');
    if (liste.length < 2) return e;
    const meilleur = liste.reduce((m, n) => (poids(n) > poids(m) ? n : m), e.auteur);
    return meilleur === e.auteur ? e : { ...e, auteur: meilleur };
  });
}

/**
 * Regroupe des éditions en livres. Les notices qui ne sont pas des livres
 * (disques, revues, autre langue) sont retirées ; les éditions écartées
 * (audio, gros caractères, clubs…) restent dans leur groupe mais un groupe
 * sans édition gardée ne donne pas de livre.
 * @returns {{ cle: string, editions: object[], livre: object }[]}
 */
export function regrouper(editions) {
  const groupes = new Map();
  for (const e of avecAuteurPrincipal(editions)) {
    // Sans auteur, impossible de savoir de quelle œuvre il s'agit.
    if (HORS_LIVRE.has(e.ecartee) || !e.titre || !cleAuteur(e.auteur)) continue;
    const cle = cleEdition(e);
    if (!groupes.has(cle)) groupes.set(cle, []);
    const liste = groupes.get(cle);
    if (!liste.some((x) => x.source === e.source && x.ref === e.ref)) liste.push(e);
  }
  return [...groupes.entries()]
    .filter(([, liste]) => liste.some((e) => !e.ecartee))
    .map(([cle, liste]) => ({ cle, editions: liste, livre: composerLivre(liste) }));
}
