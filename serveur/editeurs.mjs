// Éditeurs et collections trop généralistes pour dire quoi que ce soit des
// goûts d'une lectrice : grands éditeurs, poches, clubs et gros caractères. Ils
// ne donnent pas d'auteurs proches, ni à la collecte ni au profil.
import { normaliser } from './catalogue/texte.mjs';

const sansArticle = (nom) => normaliser(nom).replace(/^(?:(?:les?|la|l|editions?|ed)\s+)+/, '').replace(/\s+(?:editions?|ed)$/, '');
const GENERALISTES = new Set(
  [
    'Albin Michel', 'A. Michel', 'Belfond', 'Calmann-Lévy', 'City', 'City poche', 'Fayard', 'Flammarion', 'Folio', 'Gallimard', 'Grasset',
    'Hachette', 'Harlequin', "J'ai lu", 'Le Cherche midi', 'Le Livre de poche', 'Livre de poche', 'LGF', 'Michel Lafon', 'Plon',
    'Pocket', 'Points', 'Presses de la Cité', 'Robert Laffont', 'R. Laffont', 'Laffont', 'Seuil', '10-18', '10/18', 'Actes Sud', 'Rivages',
    'JC Lattès', 'Stock', 'Julliard', 'Mazarine', 'XO', 'Archipel', 'Archipoche', 'Audiolib', 'Libra diffusio',
    'France loisirs', 'le Grand livre du mois', 'Succès du livre', 'FL', 'VDB', 'Noyelles', 'Terres rouges', 'Gabelire', 'Feryane', 'Corps 16', 'Ookilus',
  ].map(sansArticle),
);
// Le score pose la question pour chaque édition de la réserve : la réponse est gardée.
const connus = new Map();
export function generaliste(nom) {
  if (!connus.has(nom)) connus.set(nom, GENERALISTES.has(sansArticle(nom)) || /\bpoche\b/.test(normaliser(nom)));
  return connus.get(nom);
}
