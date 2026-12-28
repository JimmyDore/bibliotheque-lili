// Classement de secours, quand Haiku n'est pas là (pas de clé, API en panne) :
// le genre est deviné par l'éditeur, la collection, les genres Apple Books et
// Google Books, et des mots-clés du titre et du résumé.
import { normaliser } from './catalogue/index.mjs';

const a = (re) => (texte) => re.test(texte);

// Indices tirés des genres Apple/Google, de l'éditeur et de la collection.
const GENRES_POLAR = a(/\b(policier|polar|suspense|thriller|myster|detective|enquete|crime|romans? noirs?|serie noire|rivages noir|masque|mystery)/);
const GENRES_COSY = a(/\b(cozy|cosy)\b/);
const GENRES_THRILLER = a(/\bthriller/);
const GENRES_ROMANCE = a(/\b(romance|comedies? romantiques?|sentimental)/);
const GENRES_FEEL_GOOD = a(/\bfeel good/);
const MOTS_SAGA = a(/\b(saga|secrets? de famille|(?:trois|quatre|plusieurs) generations|de generation en generation)\b/);
const GENRES_JEUNESSE = a(/\b(jeunesse|enfants?|jeunes adultes|juvenile|young adult|junior)\b/);
const EDITEURS_REGIONAUX = a(/\b(palemon|bargain|ouest france|la geste|geste editions|terre de brume|editions du caiman)\b/);

// Mots-clés du titre et du résumé (normalisés : sans accents, minuscules).
const MOTS_POLAR = /\b(enquete|enqueter|enqueteur|enqueteuse|commissaire|inspecteur|inspectrice|meurtre|meurtrier|meurtriere|assassin|assassinat|assassine|crime|criminel|cadavre|corps sans vie|detective|polar|gendarme|policier|murder|killer)\b/g;
const MOTS_THRILLER = a(/\b(thriller|tueur en serie|serial killer|psychopathe|killer)\b/);
const MOTS_COSY = a(/\b(cosy|cozy|cosy mystery|detective amateur)\b/);
const MOTS_REGION = a(/\b(bretagne|breton|bretonne|finistere|morbihan|cotes d armor|normandie|normand|pays basque|provence|corse|alsace|auvergne|camargue|quimper|concarneau|saint malo|vendee|perigord)\b/);
const MOTS_FEEL_GOOD = /\b(bonheur|amitie|tendresse|coeur|sourire|rire|emouvant|lumineux|reconfort|famille|grand mere|petite fille|voyage|road trip|seconde chance|renaissance|feel good|joie|complicite)\b/g;
const MOTS_CHATS = a(/\b(chat|chats|chatte|chaton|chatons|felin|feline|matou|cat|cats|kitten)\b/);

// Quelques mots anglais très courants : un résumé en anglais vient d'un livre étranger.
const enAnglais = (texte) => (texte.match(/\b(the|and|she|her|his|with|was|that)\b/g) ?? []).length >= 8;

/**
 * @param {{ titre: string, resume: string | null }} livre ligne `livres`
 * @param {object[]} editions éditions du livre (editionsDuLivre)
 * @returns {{ genre: string, sousGenre: string, chats: boolean, ton: string, jeunesse: boolean }}
 */
export function classerSecours(livre, editions) {
  const indices = normaliser(
    editions.flatMap((e) => [...(e.infos?.genres ?? []), e.editeur ?? '', e.collection ?? '']).join(' | '),
  );
  const texte = normaliser(`${livre.titre} ${livre.resume ?? ''}`);
  const jeunesse = editions.some((e) => e.ecartee === 'jeunesse') || GENRES_JEUNESSE(indices);
  const chats = MOTS_CHATS(texte);

  const motsPolar = new Set(texte.match(MOTS_POLAR) ?? []).size;
  const polar = GENRES_POLAR(indices) || EDITEURS_REGIONAUX(indices) || motsPolar >= 2;
  if (polar) {
    const traduit =
      editions.some((e) => e.auteurs && /\((du|de l['’]?)\)|tradu/i.test(e.auteurs)) || enAnglais(normaliser(livre.resume ?? ''));
    let sousGenre = 'autre';
    if (EDITEURS_REGIONAUX(indices) || (!traduit && MOTS_REGION(texte))) sousGenre = 'polar régional';
    else if (GENRES_THRILLER(indices) || MOTS_THRILLER(texte)) sousGenre = 'thriller';
    else if (GENRES_COSY(indices) || MOTS_COSY(texte)) sousGenre = 'cosy';
    else if (traduit) sousGenre = 'polar étranger';
    const ton = sousGenre === 'thriller' ? 'sombre' : sousGenre === 'cosy' ? 'léger' : 'mixte';
    return { genre: 'polar', sousGenre, chats, ton, jeunesse };
  }
  if (MOTS_SAGA(texte)) return { genre: 'saga familiale', sousGenre: 'saga familiale', chats, ton: 'mixte', jeunesse };
  if (GENRES_ROMANCE(indices)) return { genre: 'romance', sousGenre: 'romance', chats, ton: 'léger', jeunesse };
  const motsFeelGood = new Set(texte.match(MOTS_FEEL_GOOD) ?? []).size;
  if (GENRES_FEEL_GOOD(indices) || motsFeelGood >= 2) {
    return { genre: 'feel-good', sousGenre: 'feel-good', chats, ton: 'léger', jeunesse };
  }
  return { genre: 'autre', sousGenre: 'autre', chats, ton: 'mixte', jeunesse };
}
