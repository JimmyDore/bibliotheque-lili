// Des auteurs reconnus dans chaque genre, traduits ou français. Quand un compte
// aime un genre, la collecte passe prendre leurs livres : c'est là que les
// suggestions trouvent des auteurs qu'il n'a jamais lus (score.mjs, tirage.mjs).
import { cleAuteur } from './catalogue/texte.mjs';

export const VOISINS = {
  'saga-familiale': [
    'Françoise Bourdin', 'Marie-Bernadette Dupuy', 'Christian Signol', 'Kate Morton', 'Santa Montefiore', 'Karine Lebert',
    'Jean-Paul Malaval', 'Anne Jacobs', 'Sarah Lark', 'Corina Bomann', 'Barbara Taylor Bradford', 'Elena Ferrante',
    'Tatiana de Rosnay', 'Valérie Perrin', 'Colleen McCullough', 'Carmen Korn', 'Soraya Lane',
  ],
  romance: [
    'Danielle Steel', 'Nora Roberts', 'Nicholas Sparks', 'Jojo Moyes', 'Cecelia Ahern', 'Jenny Colgan', 'Carène Ponte',
    'Sophie Tal Men', 'Emily Blaine', 'Colleen Hoover', 'Marie Vareille',
  ],
  'feel-good': [
    'Aurélie Valognes', 'Mélissa Da Costa', 'Raphaëlle Giordano', 'Gilles Legardinier', 'Valérie Perrin', 'Carène Ponte',
    'Lorraine Fouchet', 'Serena Giuliano', 'Maud Ankaoua', 'Marie Vareille',
  ],
  polar: [
    'Valentin Musso', 'Olivier Norek', 'Barbara Abel', 'Jacques Expert', 'Nicolas Beuglet', 'Camilla Läckberg', 'Viveca Sten',
    'Elizabeth George', 'Harlan Coben', 'Joël Dicker', 'Pierre Lemaitre', 'Sandrine Destombes', 'Fred Vargas',
  ],
  thriller: ['Franck Thilliez', 'Bernard Minier', 'Karine Giebel', 'Maxime Chattam', 'Harlan Coben', 'Mary Higgins Clark'],
  historique: ['Ken Follett', 'Kristin Hannah', 'Kate Quinn', 'Marie-Bernadette Dupuy'],
};

const CLES = new Set(Object.values(VOISINS).flat().map(cleAuteur));
export const estVoisin = (auteur) => CLES.has(cleAuteur(auteur ?? ''));
/** Les voisins de ces genres, sans doublon. */
export const voisinsDesGenres = (genres) => [...new Set(genres.flatMap((g) => VOISINS[g] ?? []))];
