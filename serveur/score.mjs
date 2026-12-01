// Score d'un livre pour un compte, entre 0 et 1 : la somme pondérée des
// critères de la spec. La raison affichée vient du critère qui pèse le plus.
//
// Un critère : { nom, poids, valeur(livre, profil, ctx) → number | { valeur, detail },
//   raison(livre, detail, ctx) → texte | null, plafond? }. `valeur` va de -1 à 1.
// Un critère sans raison à dire (le sous-genre « autre ») compte dans le
// score, mais la raison vient alors du critère suivant.
// `plafond` limite le nombre de livres dominés par ce critère dans une série
// de 3 (tirage.mjs).
//
// `ctx` porte ce qui se calcule une fois par tirage : `tomesSuivants`, les
// tomes suivants des séries du compte (series.mjs).
import { deLaSerie } from './series.mjs';
import { normaliser } from './catalogue/texte.mjs';

// Un livre paru dans les 18 derniers mois est une nouveauté.
const MOIS_NOUVEAUTE = 18;

const SOUS_GENRE_EN_MOTS = {
  'polar régional': 'Un polar de nos régions',
  cosy: 'Un cosy mystery',
  thriller: 'Un thriller',
  'polar étranger': 'Un polar venu d’ailleurs',
  'feel-good': 'Un feel-good',
};

export const RAISON_DECOUVERTE = 'Une découverte';

// Collections et éditeurs de poche : une édition de poche reprend un livre
// déjà paru en grand format, souvent des années plus tôt.
const POCHE = /\b(poche|pocket|points|folio|j ai lu|10 18|babel|libretto|archipoche|totem)\b/;
const enPoche = (e) => POCHE.test(normaliser(`${e.editeur ?? ''} ${e.collection ?? ''}`));

/**
 * Le jour de première parution (AAAA-MM-JJ) : la plus ancienne date de toutes
 * les éditions, au jour près quand une source le donne (Apple, Google). Une
 * année seule compte pour son 1er janvier, sauf si une date précise de la même
 * année la remplace.
 */
function premiereParution(livre, editions) {
  const precises = editions
    .map((e) => e.infos?.date)
    .filter((d) => /^\d{4}-\d\d/.test(d ?? ''))
    .map((d) => (d.length === 7 ? `${d}-01` : d.slice(0, 10)));
  const annees = [livre.annee, ...editions.map((e) => e.annee)].filter((a) => Number.isInteger(a) && a > 1400);
  const dates = [...precises, ...annees.filter((a) => !precises.some((d) => d.startsWith(`${a}-`))).map((a) => `${a}-01-01`)];
  return dates.length ? dates.sort()[0] : null;
}

const jourIso = (date) => date.toISOString().slice(0, 10);

/**
 * Un livre paru dans les 18 derniers mois (ou annoncé pour l'année à venir).
 * Un livre connu par une édition de poche n'est nouveau que si une édition
 * grand format (éditeur connu, hors poche) le confirme : la BnF, interrogée sur
 * ses notices récentes, ne rend souvent que le poche d'un vieux roman.
 */
function estNouveau(livre, ctx) {
  const editions = (livre.editions ?? []).filter((e) => e.source !== 'fichier');
  if (editions.some(enPoche) && !editions.some((e) => e.editeur && !enPoche(e))) return false;
  const premiere = premiereParution(livre, editions);
  if (!premiere) return false;
  const depuis = new Date(ctx.maintenant);
  depuis.setUTCMonth(depuis.getUTCMonth() - MOIS_NOUVEAUTE);
  const jusqua = new Date(ctx.maintenant);
  jusqua.setUTCFullYear(jusqua.getUTCFullYear() + 1);
  return premiere >= jourIso(depuis) && premiere <= jourIso(jusqua);
}

function popularite(livre) {
  let meilleure = 0;
  for (const { infos } of livre.editions) {
    const nb = Number(infos?.nbNotes) || 0;
    if (!nb) continue;
    const note = Number(infos?.note) || 0;
    const p = Math.min(1, Math.log10(1 + nb) / 3) * (note ? note / 5 : 1);
    meilleure = Math.max(meilleure, p);
  }
  return meilleure;
}

export const CRITERES = [
  {
    // Au plus un tome suivant par série de 3 suggestions : de la place pour les découvertes.
    nom: 'tome-suivant',
    poids: 0.3,
    plafond: 1,
    valeur: (l, _, ctx) => (ctx.tomesSuivants?.has(l.id) ? 1 : 0),
    raison: (l) => `Tome ${l.tome} ${deLaSerie(l.serie)}`,
  },
  {
    nom: 'auteur',
    poids: 0.25,
    valeur: (l, p) => p.affinite(l.auteur),
    raison: (l, _, ctx) => (estNouveau(l, ctx) ? `Le nouveau ${l.auteur}` : `Encore un ${l.auteur}`),
  },
  {
    nom: 'proche',
    poids: 0.15,
    valeur: (l, p) => {
      const proche = p.procheDe(l);
      return proche ? { valeur: proche.force, detail: proche.auteur } : 0;
    },
    raison: (_, auteur) => `Dans la veine de ${auteur}`,
  },
  {
    nom: 'sous-genre',
    poids: 0.15,
    valeur: (l, p) => (l.sousGenre ? p.partSousGenre(l.sousGenre) : 0),
    raison: (l) => SOUS_GENRE_EN_MOTS[l.sousGenre] ?? null,
  },
  {
    nom: 'nouveaute',
    poids: 0.07,
    valeur: (l, _, ctx) => (estNouveau(l, ctx) ? 1 : 0),
    raison: () => 'Une nouveauté',
  },
  {
    nom: 'chats',
    poids: 0.05,
    valeur: (l) => (l.chats ? 1 : 0),
    raison: () => 'Avec un chat',
  },
  {
    nom: 'popularite',
    poids: 0.03,
    valeur: popularite,
    raison: () => 'Très apprécié des lecteurs',
  },
];

/**
 * @param {object} livre candidat (reserve.mjs : candidatsDuCompte)
 * @param {object} profil profilDuCompte
 * @param {{ maintenant: Date }} ctx
 * @param {object[]} [criteres]
 * @returns {{ score: number, critere: string, raison: string, contributions: Record<string, number> }}
 */
export function scorer(livre, profil, ctx, criteres = CRITERES) {
  let somme = 0;
  const parts = [];
  const contributions = {};
  for (const c of criteres) {
    const v = c.valeur(livre, profil, ctx);
    const { valeur, detail } = typeof v === 'number' ? { valeur: v, detail: null } : v;
    const part = c.poids * valeur;
    contributions[c.nom] = part;
    somme += part;
    if (part > 0) parts.push({ c, part, detail });
  }
  parts.sort((a, b) => b.part - a.part);
  let dominant = null;
  let raison = null;
  for (const p of parts) {
    raison = p.c.raison(livre, p.detail, ctx);
    if (raison) {
      dominant = p;
      break;
    }
  }
  return {
    score: Math.min(1, Math.max(0, somme)),
    critere: dominant?.c.nom ?? 'decouverte',
    raison: dominant ? raison : RAISON_DECOUVERTE,
    plafond: dominant?.c.plafond ?? null,
    contributions,
  };
}
