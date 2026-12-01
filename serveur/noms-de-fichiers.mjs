// Décodage des noms de fichiers Kindle pour l'import : titre, auteur, série et
// tome. Une ligne est un nom de fichier (« Titre - Auteur.mobi », à la manière
// de Calibre), « Titre - Auteur », ou le titre seul.
import { cleAuteur, normaliser } from './catalogue/texte.mjs';

const EXTENSION = /\.(?:mobi|azw3?|pdf|epub|kfx)$/i;
// Parenthèses qui ne disent rien du livre.
const BRUIT = /\s*\((?:French Edition|Edition française|Francais|Français|Grand Format)\)/gi;
// Article déplacé en fin de titre par Calibre : « affaire Paola, L' ».
const ARTICLE_DEPLACE = /,\s*(?:n\.\s*ed\.\s*,\s*)?(L'|Le|La|Les|Un|Une|Des|De|Du|The|A)\s*$/i;
const TOME = String.raw`(\d{1,3})`;

// Entre le nom de la série et son numéro : « t. 9 », « - Livre 1 », « -- tome 3 », « 3 ».
const AVANT_TOME = String.raw`(?:\s*[-–—,:]+\s*|\s+)(?:(?:t\.|tome|livre|vol\.?)\s*)?`;
// Formes de série, essayées dans l'ordre sur le titre sans extension ni article déplacé.
const FORMES = [
  // « Commissaire Dupin T11 : Les fantomes du Finistere »
  { re: new RegExp(String.raw`^(.+?)\s+T${TOME}\s*:\s+(.+)$`), serie: 1, tome: 2, titre: 3 },
  // « Enquetes en Bretagne - 03 - Meurtres… », « Harry Potter - T01 - … », « Tracers - Tome 2 - … »,
  // « Une saison au bord de l'eau, Tome 2- Une rencontre… »
  { re: new RegExp(String.raw`^(.+?)(?:\s+[-–—]|,)\s*(?:T|Tome\s*)?${TOME}\s*[-–—]\s+(.+)$`, 'i'), serie: 1, tome: 2, titre: 3 },
  // « Hamish Macbeth 14 - Sous le feu des projecteurs »
  { re: new RegExp(String.raw`^(.+?)\s+${TOME}\s+[-–—]\s+(.+)$`), serie: 1, tome: 2, titre: 3 },
  // « Titre (La serie de thrillers Warriors t. 9) », « (Un thriller FBI Remi Laurent - Livre 1) »,
  // « (Un thriller de Sloane Riddle -- tome 3) », « (Les Mysteres sous les Pissenlits 3) »
  { re: new RegExp(String.raw`^(.+?)\s*\((.+?)${AVANT_TOME}${TOME}\)(.*)$`, 'i'), titre: 1, serie: 2, tome: 3, reste: 4 },
  // « FEUX PURIFICATEURS : Un thriller de l'inspecteur Garrick - tome 5 »,
  // « Alpaca Lies : Les Mysteres sous les Pissenlits 5 »
  { re: new RegExp(String.raw`^(.+?)\s+:\s+(.+?)${AVANT_TOME}${TOME}$`, 'i'), titre: 1, serie: 2, tome: 3 },
  // « Harry Hole 03 Rouge-Gorge », « FBI Remi Laurent 3 Code Malsain »
  { re: new RegExp(String.raw`^(\S+(?:\s+\S+)+?)\s+(\d{1,2})\s+(\p{Lu}.*)$`, 'u'), serie: 1, tome: 2, titre: 3 },
  // « Le grand saut T3 », « Le Grand Saut 2 » : le titre garde son numéro.
  { re: /^((.+?)\s+T?(\d{1,2}))$/, titre: 1, serie: 2, tome: 3 },
];

const majuscule = (s) => s.charAt(0).toUpperCase() + s.slice(1);

/** Nom de série tel qu'on le range : sans « Un »/« Une » de tête, comme dans les titres des sources. */
function nomSerie(brut) {
  return majuscule(brut.replace(/^(?:un|une)\s+/i, '').replace(/[\s,:;-]+$/, '').trim());
}

/** « Beaton M.C_ » → « M.C. Beaton », « Nesbo,Jo » → « Jo Nesbo », « M. C. Beaton » → « M.C. Beaton ». */
export function nomAuteur(brut) {
  let n = String(brut).replace(/_/g, '.').replace(/\s+/g, ' ').trim();
  const virgule = n.match(/^([^,]+),\s*([^,]+)$/);
  if (virgule) n = `${virgule[2]} ${virgule[1]}`;
  // Initiales collées : « M. C. » → « M.C. », « J. T. » → « J.T. ».
  n = n.replace(/\b(\p{Lu})\.\s+(?=\p{Lu}\.)/gu, '$1.');
  // Nom suivi des initiales : « Beaton M.C. » → « M.C. Beaton ».
  const initialesFin = n.match(/^(\S+)\s+((?:\p{Lu}\.)+\p{Lu}?\.?)$/u);
  if (initialesFin) n = `${initialesFin[2]} ${initialesFin[1]}`;
  // « M.C » sans point final.
  n = n.replace(/\b((?:\p{Lu}\.)+\p{Lu})(?=\s)/gu, '$1.');
  // Tout en capitales : « DAVID DETSMER » → « David Detsmer ».
  if (n === n.toUpperCase() && /\p{Lu}{3}/u.test(n)) n = n.toLowerCase().replace(/(^|[\s-])(\p{L})/gu, (_, a, l) => a + l.toUpperCase());
  return n;
}

/** Les noms d'une mention « M. C. Beaton & M.C. Beaton », sans doublon. */
function nomsAuteurs(brut) {
  const vus = new Set();
  return String(brut)
    .split(/\s+&\s+/)
    .map(nomAuteur)
    .filter((n) => {
      const cle = cleAuteur(n);
      if (!n || vus.has(cle)) return false;
      vus.add(cle);
      return true;
    });
}

/** Décode une ligne seule. */
export function decoderLigne(ligne) {
  let reste = String(ligne).trim().replace(EXTENSION, '').replace(BRUIT, '').trim();
  // « Roman - 2008 - Titre » : une année de classement, pas un tome.
  reste = reste.replace(/^Roman\s*-\s*\d{4}\s*-\s*/i, '');
  // Coupe l'auteur sur le dernier « - » entouré d'espaces (« Jean-Louis » n'en a pas).
  const coupure = reste.lastIndexOf(' - ');
  let titre = coupure > 0 ? reste.slice(0, coupure) : reste;
  const noms = coupure > 0 ? nomsAuteurs(reste.slice(coupure + 3)) : [];
  titre = titre
    .replace(/^[a-z]{1,4}_(?=\p{Lu})/u, '') // « det_Cruelle rencontre… »
    .replace(/\s+_\s+|_\s+/g, ' : ')
    .replace(/_\./g, '…')
    .replace(/_/g, ' ')
    .trim();
  const article = titre.match(ARTICLE_DEPLACE);
  if (article) titre = `${article[1]}${article[1].endsWith("'") ? '' : ' '}${titre.slice(0, article.index).trim()}`;
  titre = titre.replace(/,\s*$/, '');

  let serie = null;
  let tome = null;
  for (const f of FORMES) {
    const m = titre.match(f.re);
    if (!m) continue;
    serie = nomSerie(m[f.serie]);
    tome = Number(m[f.tome]);
    titre = `${m[f.titre]}${f.reste ? m[f.reste] : ''}`;
    break;
  }
  // Les autres parenthèses ne sont pas le titre : « (Suspense Crime) », « (J'ai lu pour elle) ».
  titre = titre.replace(/\s*\([^()]*\)/g, '').replace(/\s+/g, ' ').trim();
  return { ligne, titre, auteur: noms[0] ?? '', serie, tome };
}

/** Les graphies rencontrées pour chaque clé ; `meilleure` rend la plus fréquente (la première vue à égalité). */
function graphies(entrees) {
  const parCle = new Map();
  for (const [valeur, cle] of entrees) {
    const compte = parCle.get(cle) ?? new Map();
    compte.set(valeur, (compte.get(valeur) ?? 0) + 1);
    parCle.set(cle, compte);
  }
  return {
    cles: () => [...parCle.keys()],
    connue: (cle) => parCle.has(cle),
    meilleure: (cle, defaut) => {
      const compte = parCle.get(cle);
      return compte ? [...compte.entries()].reduce((m, e) => (e[1] > m[1] ? e : m))[0] : defaut;
    },
  };
}

/**
 * Décode une liste de lignes et harmonise les graphies sur l'ensemble :
 * un auteur prend sa graphie la plus fréquente (« Leon Donna » → « Donna Leon »),
 * un nom seul devient l'auteur qui le porte (« Leon » → « Donna Leon »), une
 * ligne « Auteur - Titre » est remise dans l'ordre quand l'auteur est connu
 * ailleurs, et une série prend sa graphie la plus fréquente chez son auteur.
 */
export function decoderLignes(lignes) {
  const decodes = lignes.map(decoderLigne);
  const auteurs = graphies(decodes.filter((l) => l.auteur).map((l) => [l.auteur, cleAuteur(l.auteur)]));
  const lignesDe = (nom) => decodes.filter((x) => x.auteur && cleAuteur(x.auteur) === cleAuteur(nom)).length;
  const harmoniser = (nom) => {
    const cle = cleAuteur(nom);
    if (cle.includes(' ')) return auteurs.meilleure(cle, nom);
    const porteurs = auteurs.cles().filter((k) => k.split(' ').length > 1 && k.split(' ').includes(cle));
    return porteurs.length === 1 ? auteurs.meilleure(porteurs[0], nom) : nom;
  };
  const remis = decodes.map((l) => {
    if (!l.auteur) return l;
    // « Donna Leon - La femme au masque de chair » : le « titre » est un auteur connu ailleurs, l'« auteur » non.
    const inverse = !l.serie && cleAuteur(l.titre) !== cleAuteur(l.auteur) && auteurs.connue(cleAuteur(l.titre)) && lignesDe(l.auteur) === 1;
    if (inverse) return { ...l, titre: l.auteur, auteur: harmoniser(l.titre) };
    return { ...l, auteur: harmoniser(l.auteur) };
  });
  const cleSerie = (l) => `${normaliser(l.serie)}|${cleAuteur(l.auteur)}`;
  const series = graphies(remis.filter((l) => l.serie).map((l) => [l.serie, cleSerie(l)]));
  return remis.map((l) => (l.serie ? { ...l, serie: series.meilleure(cleSerie(l), l.serie) } : l));
}
