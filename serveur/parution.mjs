// La date de première parution d'un livre, d'après toutes ses éditions.
import { normaliser } from './catalogue/texte.mjs';

// Collections et éditeurs de poche : une édition de poche reprend un livre
// déjà paru en grand format, souvent des années plus tôt.
const POCHE = /\b(poche|pocket|points|folio|j ai lu|10 18|babel|libretto|archipoche|totem)\b/;
const enPoche = (e) => POCHE.test(normaliser(`${e.editeur ?? ''} ${e.collection ?? ''}`));

/**
 * Le jour de première parution (AAAA-MM-JJ) : la plus ancienne date de toutes
 * les éditions, au jour près quand une source le donne (Apple, Google). Une
 * année seule compte pour son 1er janvier, sauf si une date précise de la même
 * année la remplace. Rend { date, precise }, ou null sans aucune date.
 */
export function premiereParution(livre, editions) {
  const precises = editions
    .map((e) => e.infos?.date)
    .filter((d) => /^\d{4}-\d\d/.test(d ?? ''))
    .map((d) => (d.length === 7 ? `${d}-01` : d.slice(0, 10)));
  const annees = [livre.annee, ...editions.map((e) => e.annee)].filter((a) => Number.isInteger(a) && a > 1400);
  const dates = [
    ...precises.map((date) => ({ date, precise: true })),
    ...annees.filter((a) => !precises.some((d) => d.startsWith(`${a}-`))).map((a) => ({ date: `${a}-01-01`, precise: false })),
  ];
  return dates.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0))[0] ?? null;
}

/**
 * La parution d'un livre qui peut être une nouveauté, ou null. Un livre connu
 * par une édition de poche n'est nouveau que si une édition grand format
 * (éditeur connu, hors poche) le confirme : la BnF, interrogée sur ses notices
 * récentes, ne rend souvent que le poche d'un vieux roman.
 */
export function parutionNouvelle(livre) {
  const editions = (livre.editions ?? []).filter((e) => e.source !== 'fichier');
  if (editions.some(enPoche) && !editions.some((e) => e.editeur && !enPoche(e))) return null;
  return premiereParution(livre, editions);
}
