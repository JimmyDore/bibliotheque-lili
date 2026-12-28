// Normalisation des titres et des noms, clés de regroupement, correspondance
// d'un résultat avec ce que Lili a tapé, nettoyage des résumés d'origine.

const LETTRES = { ø: 'o', Ø: 'o', œ: 'oe', Œ: 'oe', æ: 'ae', Æ: 'ae', ß: 'ss', ł: 'l', Ł: 'l', đ: 'd', Đ: 'd' };

// Mots qui ne disent rien d'un titre ou d'un nom.
const VIDES = new Set([
  'l', 'le', 'la', 'les', 'un', 'une', 'des', 'de', 'du', 'd', 'et', 'a', 'au', 'aux', 'en', 'ou',
  'the', 'of', 'and',
]);

/** Minuscules, sans accents ni ponctuation ; les initiales « D. K. » deviennent « dk ». */
export function normaliser(texte = '') {
  const simple = String(texte)
    .replace(/[øØœŒæÆßłŁđĐ]/g, (c) => LETTRES[c])
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
  // Deux initiales ou plus à la suite se recollent : « d k hood » → « dk hood ».
  return simple.replace(/\b([a-z])((?: [a-z]\b)+)/g, (tout) => tout.replace(/ /g, ''));
}

/** Mots significatifs, sans doublon. */
export function jetons(texte) {
  return [...new Set(normaliser(texte).split(' ').filter((m) => m && !VIDES.has(m)))];
}

/** Mots significatifs tels que tapés (accents gardés), pour les sources qui ne les ignorent pas. */
export function motsBruts(texte = '') {
  const vus = new Set();
  return String(texte)
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter((m) => {
      const n = normaliser(m);
      if (!n || VIDES.has(n) || vus.has(n)) return false;
      vus.add(n);
      return true;
    });
}

/** Titre sans sous-titre (« Code 612 : qui a tué… », « Nymphéas noirs - un roman policier… »). */
export function titrePrincipal(titre = '') {
  return String(titre).split(/\s*[:;]\s+|\s+[-–—]\s+|\s+\(|\s*\.\s+(?=[A-ZÀ-Ý])/)[0].trim();
}

// « Hamish Macbeth 29 - Panique en cuisine ! », « Titre (Série, tome 3) »,
// « Titre (Un thriller FBI Remi Laurent – Livre 5) », « Série - tome 3 ».
const FORMES_SERIE = [
  { re: /^(.+?)\s+(\d{1,3})\s+[-–—]\s+(.+)$/, serie: 1, tome: 2, titre: 3 },
  { re: /^(.+?)\s*\((.+?)[,\s]*[-–—]?\s*(?:tome|t\.|livre|vol\.?|volume|n°)\s*(\d{1,3})\)\s*(?:\(.*\))?$/i, titre: 1, serie: 2, tome: 3 },
];
// « N.E.O. - tome 2 Les deux châteaux », « Les Chroniques de Bond Street - tome 3 ».
const SERIE_TOME = /^(.+?)\s+[-–—]\s+tome\s+(\d{1,3})\b\s*(.*)$/i;

/** Sépare le titre, la série et le tome quand le titre les porte. */
export function decouperTitre(brut = '') {
  const titre = String(brut).replace(/\s*\((?:French Edition|édition française)\)\s*$/i, '').trim();
  for (const f of FORMES_SERIE) {
    const m = titre.match(f.re);
    if (m) {
      // « Les Enquêtes de Lady Rose - tome 1 - … » : le mot « tome » n'est pas la série.
      const serie = m[f.serie]
        .replace(/^(?:un|une)\s+/i, '')
        .replace(/[\s,]*[-–—]?\s*(?:tome|t\.|livre|vol\.?|volume|n°)$/i, '')
        .trim();
      return { titre: m[f.titre].trim(), serie, tome: Number(m[f.tome]) };
    }
  }
  const m = titre.match(SERIE_TOME);
  if (m) {
    const [, serie, tome, reste] = m;
    return { titre: titrePrincipal(reste) || `${serie.trim()} ${tome}`, serie: serie.trim(), tome: Number(tome) };
  }
  return { titre, serie: null, tome: null };
}

/** Noms d'une mention « M.C. Beaton & Marina Boraso » ou « A, B ». */
export function noms(mention = '') {
  return String(mention)
    .split(/\s+&\s+|\s*,\s+|\s+et\s+/)
    .map((n) => n.trim())
    .filter(Boolean);
}

/** Clé d'auteur : les mots du nom, triés (« Bussi Michel » = « Michel Bussi »). */
export function cleAuteur(nom) {
  return jetons(nom).sort().join(' ');
}

// Mots qui habillent un nom de série sans le désigner : les sources et les noms
// de fichiers disent « Une enquête du commissaire Dupin » et « Commissaire Dupin »,
// « Agatha Raisin enquête » et « Agatha Raisin », « Un thriller FBI Remi Laurent »
// et « FBI Remi Laurent », « La série de thrillers Warriors » et « Warriors ».
const HABILLAGE_SERIE = new Set([
  'enquete', 'enquetes', 'thriller', 'thrillers', 'serie', 'series', 'saga', 'tome', 'tomes', 't',
  'livre', 'livres', 'vol', 'volume', 'roman', 'romans', 'polar', 'polars', 'nouvelle', 'nouvelles',
]);

/**
 * Clé d'une série : son nom sans articles ni habillage (« enquête », « thriller »…),
 * et la clé de son auteur. Deux noms d'une même série chez un même auteur
 * donnent la même clé ; null sans nom.
 */
export function cleSerie(nom, auteur) {
  const mots = normaliser(nom ?? '').split(' ').filter((m) => m && !VIDES.has(m) && !HABILLAGE_SERIE.has(m));
  return mots.length ? `${mots.join(' ')}|${cleAuteur(auteur ?? '')}` : null;
}

/** Clé d'un livre : titre principal normalisé + auteur principal. */
export function cleLivre(titre, auteur) {
  return `${normaliser(titrePrincipal(decouperTitre(titre).titre))}|${cleAuteur(auteur)}`;
}

const inclus = (petit, grand) => petit.every((m) => grand.includes(m));
const part = (q, t) => (t.length ? q.filter((m) => t.includes(m)).length / t.length : 0);

/** Le titre correspond assez : tous les mots demandés y sont, et ils en font au moins la moitié. */
export function titreCorrespond(demande, titre) {
  const q = jetons(demande);
  // « Hamish Macbeth 22 - Coup de balai » : le titre est après la série.
  const t = jetons(titrePrincipal(decouperTitre(titre).titre));
  return q.length > 0 && inclus(q, t) && part(q, t) >= 0.5;
}

/** L'auteur correspond : tous les mots du nom demandé sont dans l'un des noms. */
export function auteurCorrespond(demande, mention) {
  const q = jetons(demande);
  return q.length > 0 && noms(mention).some((n) => inclus(q, jetons(n)));
}

/** Dans une mention à plusieurs noms (auteur et traducteurs), celui qui correspond. */
export function choisirAuteur(mention, demande) {
  const liste = noms(mention);
  if (demande) {
    const q = jetons(demande);
    const trouve = liste.find((n) => q.some((m) => jetons(n).includes(m)));
    if (trouve) return trouve;
  }
  return liste[0] ?? '';
}

/**
 * Un résultat correspond-il à une recherche libre ? Lili a tapé un auteur, un
 * titre, une série, ou un peu des deux. Rend 'auteur', 'titre', 'serie' ou null.
 */
export function correspondance(q, { titre, auteur, serie }) {
  const mots = jetons(q);
  if (!mots.length) return null;
  const listeNoms = noms(auteur).map(jetons);
  if (listeNoms.some((n) => inclus(mots, n))) return 'auteur';
  const decoupe = decouperTitre(titre);
  const t = jetons(titrePrincipal(decoupe.titre));
  const s = jetons(serie ?? decoupe.serie ?? '');
  const ts = [...new Set([...t, ...s])];
  if (inclus(mots, t) && part(mots, t) >= 0.5) return 'titre';
  if (s.length && inclus(mots, s) && part(mots, s) >= 0.5) return 'serie';
  // Une expression d'au moins deux mots dans le titre complet : « commissaire dupin »
  // dans « L'Inconnu de Port Bélon : une enquête du commissaire Dupin ».
  if (mots.length >= 2 && ` ${normaliser(titre)} `.includes(` ${normaliser(q)} `)) return 'titre';
  // Un peu des deux : « bussi nympheas noirs ».
  for (const n of listeNoms) {
    const reste = mots.filter((m) => !n.includes(m));
    if (reste.length < mots.length && reste.length && inclus(reste, ts) && part(reste, t) >= 0.5) return 'titre';
  }
  return null;
}

// Apostrophes perdues à l'encodage : « l arracher », « qu il », « aujourd hui ».
// (Sans \\b : en JavaScript, « prêt à » y verrait un « t » isolé.)
const ELISIONS = /(?<!\p{L})([cdjlmnst]|qu|jusqu|lorsqu|puisqu|quoiqu|presqu|aujourd)\s(?=[aeiouyhàâäéèêëîïôöùûü])/giu;

/** Nettoie un résumé d'origine : HTML, apostrophes perdues, œ disparus, « & » pour « … », mentions parasites. */
export function nettoyerResume(texte) {
  if (!texte) return null;
  let t = String(texte)
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/p>\s*<p[^>]*>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/&nbsp;/g, ' ')
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');
  // Le « œ » mangé devient « S » : cSur, sSur, Suvre, vSu, nSud, mSurs.
  t = t
    .replace(/(?<!\p{L})([cs])S(urs?)\b/gu, '$1œ$2')
    .replace(/(?<!\p{L})([CS])S(urs?)\b/gu, (_, l, fin) => `${l}œ${fin}`)
    .replace(/\bSuvres?\b/g, (m) => m.replace('Su', 'œu'))
    .replace(/\bmSurs\b/g, 'mœurs')
    .replace(/\bvSux?\b/g, (m) => m.replace('S', 'œ'))
    .replace(/\bnSuds?\b/g, (m) => m.replace('S', 'œ'));
  // « & » collé à un mot en guise de points de suspension. Si le texte en a,
  // les « & » isolés en sont aussi ; sinon « Brodard & Taupin » reste tel quel.
  if (/[\p{L}.!?]&(?=\s|$)/u.test(t)) t = t.replace(/(?<=\S)&(?=\s|$)/g, '…').replace(/\s&(?=\s)/g, '…');
  t = t.replace(ELISIONS, (_, mot) => `${mot}’`);
  // Mentions parasites.
  t = t
    .replace(/\b(?:Interprétation humaine|Voix de synthèse|Texte intégral|Livre audio)\b\s*[.:!-]?/gi, '')
    .replace(/[ \t]+/g, ' ')
    .replace(/ ?\n ?/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .replace(/\s+([.,])/g, '$1')
    .trim();
  return t || null;
}

// Mots outils de quelques langues : un texte est en français si ses mots
// outils français l'emportent. Les lettres que le français n'emploie pas
// (ñ, ø, å, ß, ț…) suffisent à juger un titre seul.
const MOTS_OUTILS = Object.fromEntries(
  Object.entries({
    fre: 'le la les un une des du de et est dans pour qui que sur avec pas son sa ses il elle au aux ce cette ces mais plus nous vous leur sont était être où comme ne se lui',
    eng: 'the and of to in is was his her with that for on he she it at by from this an are be have who their when',
    ger: 'der die das und ist nicht mit sich ein eine den dem auf für von zu im sie er es auch wie als wird',
    dut: 'de het een en van is niet met op zijn voor dat die wordt naar hij ze maar ook bij aan zich te',
    spa: 'el los las y es por con para su del se lo al como más pero una un la que en',
    cat: 'els i és amb per seu seva dels als també però la el que un una del les',
    ita: 'il lo gli e è di che per con non della sono nel una un la le',
    por: 'o os as e é do da dos das que um uma com não para no na',
    rum: 'și în cu pe care mai din nu este lui un o la să a de al ale sau dar ce fi au se',
    swe: 'och att det som en är på för med av den till har inte han hon',
  }).map(([langue, mots]) => [langue, new Set(mots.split(' '))]),
);
const LETTRES_ETRANGERES = /[ñáíóúãõåøæßłąęśźżčřšžőűğıìățșţş]/i;

/**
 * La langue d'un texte, devinée par ses mots outils : 'fre', 'autre', ou
 * null quand le texte est trop court pour en juger. Pour Apple Books, qui ne
 * donne pas la langue de ses livres.
 */
export function langueProbable(...textes) {
  const texte = nettoyerResume(textes.filter(Boolean).join('\n')) ?? '';
  const mots = texte
    .toLowerCase()
    .replace(/[’']/g, ' ')
    .split(/[^\p{L}]+/u)
    .filter(Boolean);
  if (mots.length < 8) return LETTRES_ETRANGERES.test(texte) ? 'autre' : null;
  const score = (langue) => mots.filter((m) => MOTS_OUTILS[langue].has(m)).length;
  const francais = score('fre');
  const meilleurAutre = Math.max(...Object.keys(MOTS_OUTILS).filter((l) => l !== 'fre').map(score));
  return francais > meilleurAutre && francais >= mots.length * 0.08 ? 'fre' : 'autre';
}
