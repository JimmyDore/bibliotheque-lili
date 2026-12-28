// Un même livre arrive parfois deux fois au catalogue, sous deux titres : « Nos
// blessures souterraines » chez Google, « Nos blessures souterraines, 1 » à la
// BnF. Les suggestions et les nouveautés ne montrent pas le second.
import { cleAuteur, cleSerie, normaliser } from './catalogue/texte.mjs';

const NUMERO = /^(.*?[^\s,])\s*(?:,\s*|\s+)(?:tome\s+|t\.\s*)?(\d{1,2})$/i;
// Les sources datent parfois un même livre à un an ou deux d'écart.
const ECART_ANNEES = 2;

function decouper({ titre: brut, auteur, annee }) {
  const titre = String(brut).replace(/\s*&\s*/g, ' et ').trim(); // « Stella & Hortense », « Stella et Hortense »
  const m = titre.match(NUMERO);
  return { cle: `${cleAuteur(auteur ?? '')}|${normaliser(m ? m[1] : titre)}`, numero: m ? Number(m[2]) : null, annee };
}

/**
 * Rend { a(livre), noter(livre) } : `a` dit si un livre déjà noté est le même,
 * au numéro de tome près que l'un des deux titres ne porte pas, ou par la même
 * place dans la même série.
 */
export function detecteurDeDoublons(livres = []) {
  const parTitre = new Map();
  const places = new Set();
  const placeDe = (l) => (l.serie && l.tome ? `${cleSerie(l.serie, l.auteur)}#${l.tome}` : null);
  const noter = (l) => {
    const d = decouper(l);
    if (!parTitre.has(d.cle)) parTitre.set(d.cle, []);
    parTitre.get(d.cle).push(d);
    const place = placeDe(l);
    if (place) places.add(place);
  };
  for (const l of livres) noter(l);
  return {
    noter,
    a(livre) {
      const place = placeDe(livre);
      if (place && places.has(place)) return true;
      const d = decouper(livre);
      return (parTitre.get(d.cle) ?? []).some(
        (x) =>
          (x.numero === null || d.numero === null || x.numero === d.numero) &&
          (!x.annee || !d.annee || Math.abs(x.annee - d.annee) <= ECART_ANNEES),
      );
    },
  };
}

// Ce qui n'est pas un roman à lire : extraits, coffrets, recueils collectifs, et
// les essais d'un homonyme (un Marc Levy écrit de la psychanalyse).
const HORS_ROMAN = /\b(coffret|extraits?|integrale|(?:edition|version) complete|n ed|13 a table)\b/;
const ESSAIS = /\b(psychologie|sociologie|sante|essais?|sciences?|professionnel|histoire|religion|politique|cuisine|philosophie)\b/;
const ROMANS = /\b(romans?|fiction|policier|suspense|mysteres?|detectives?|romance|thrillers?|fantasy|litterature|nouvelles)\b/;

export function estHorsRoman({ titre, editions = [] }) {
  if (HORS_ROMAN.test(normaliser(titre))) return true;
  // Seulement les genres d'Apple : Google range des romans en « Social Science ».
  const genres = editions.filter((e) => e.source === 'apple').flatMap((e) => e.infos?.genres ?? []).map(normaliser);
  return genres.some((g) => ESSAIS.test(g)) && !genres.some((g) => ROMANS.test(g));
}
