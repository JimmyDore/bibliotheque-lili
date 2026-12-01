// BnF SRU (catalogue général), format UNIMARC (`unimarcxchange`), sans clé.
// Chaque notice devient une édition ; celles qui ne sont pas des livres pour
// Lili sont marquées `ecartee` avec la raison.
import { normaliser, jetons } from './texte.mjs';

const SRU = 'https://catalogue.bnf.fr/api/SRU';

const livresDepuis = (depuis) =>
  ` and bib.doctype any "a"${depuis ? ` and bib.lastmodificationdate > "${depuis.replaceAll('-', '')}"` : ''}`;

export const bnf = {
  url(requete, max = 40) {
    const params = new URLSearchParams({
      version: '1.2',
      operation: 'searchRetrieve',
      recordSchema: 'unimarcxchange',
      maximumRecords: String(max),
      query: requete,
    });
    return `${SRU}?${params}`;
  },
  // Les termes passent normalisés : la BnF ignore déjà accents et majuscules,
  // et les guillemets ne peuvent pas casser la requête CQL.
  parAuteur: (auteur) => `bib.author all "${normaliser(auteur)}" and bib.doctype any "a"`,
  parTitre: (titre) => `bib.title all "${normaliser(titre)}"`,
  // Les initiales recollées (« mc » pour M.C. Beaton) ne sont pas dans l'index
  // de la BnF : seulement les mots du nom, l'auteur est revérifié ensuite.
  parTitreEtAuteur: (titre, auteur) =>
    `bib.title all "${normaliser(titre)}" and bib.author all "${normaliser(auteur).split(' ').filter((m) => m.length > 2).join(' ') || normaliser(auteur)}"`,
  // Collecte incrémentale : les notices de livres créées ou modifiées depuis
  // une date (AAAA-MM-JJ), d'un éditeur, d'une collection, ou d'un mot du titre.
  parEditeur: (editeur, depuis) => `bib.publisher all "${jetons(editeur).join(' ')}"${livresDepuis(depuis)}`,
  parCollection: (collection, depuis) => `bib.anywhere all "${normaliser(collection)}"${livresDepuis(depuis)}`,
  parMotDuTitre: (mot, depuis) => `bib.title all "${normaliser(mot)}"${livresDepuis(depuis)}`,
  couverture: (ark) => `https://catalogue.bnf.fr/couverture?&appName=NE&idArk=${ark}&couverture=1`,
  lire: lireNotices,
};

const decoder = (s) =>
  s
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/&amp;/g, '&');

function zones(xml, tag) {
  const re = new RegExp(`<mxc:datafield tag="${tag}"[^>]*>([\\s\\S]*?)</mxc:datafield>`, 'g');
  return [...xml.matchAll(re)].map((m) => {
    const sous = {};
    for (const s of m[1].matchAll(/<mxc:subfield code="(.)">([\s\S]*?)<\/mxc:subfield>/g)) {
      (sous[s[1]] ??= []).push(decoder(s[2]).trim());
    }
    return sous;
  });
}
const sz = (xml, tag, code) => zones(xml, tag).flatMap((z) => z[code] ?? []);
const premier = (xml, tag, code) => sz(xml, tag, code)[0] ?? '';

// Clubs et éditions en gros caractères : pas des livres à proposer, mais leurs
// résumés servent au regroupement.
const GROS_CARACTERES = /gabelire|feryane|vue d.?(?:oe|œ)il|libra diffusio|voir de pr[eè]s|[ée]ditions de la loupe|gros caract/i;
const CLUBS = /france loisirs|fl [ée]ditions|grand livre du mois|[ée]d(?:itions|\.)? de noyelles|club/i;
const AUDIO = /audiolib|lizzie|livraphone|sixtrid|[ée]coutez lire|enregistrement sonore/i;
const SCOLAIRE = /magnard|hatier|belin|bordas|hachette [ée]ducation|nathan|classiques|biblioc(?:ollège|lycée)|folioplus|petits classiques|carrés classiques|étonnants classiques|scolaire/i;
const BD = /bande dessin|\bBD\b|dargaud|dupuis|casterman|gl[ée]nat|delcourt|bamboo|petit à petit|le lombard|futuropolis|vents d.ouest|dessins? de|dessin et couleurs/i;
// 105 $a position 11 : formes littéraires qui ne sont pas des romans.
const PAS_ROMAN = new Set(['b', 'c', 'e', 'g', 'h', 'i', 'y']);

function raison({ leader, f182, langue, forme, public: pub, editeur, collection, mentions }) {
  const type = leader[6];
  const niveau = leader[7];
  if (type === 'i' || AUDIO.test(`${editeur} ${mentions}`)) return 'audio';
  if (type !== 'a') return 'non textuel';
  if (niveau && niveau !== 'm') return 'non textuel';
  if (f182 === 'c') return 'non textuel';
  if (langue && langue !== 'fre') return 'langue';
  if (PAS_ROMAN.has(forme)) return 'pas un roman';
  if (BD.test(`${editeur} ${collection} ${mentions}`)) return 'bd';
  if (GROS_CARACTERES.test(`${editeur} ${collection}`)) return 'gros caractères';
  if (CLUBS.test(editeur)) return 'club';
  if (SCOLAIRE.test(`${editeur} ${collection}`)) return 'scolaire';
  if (['a', 'b', 'c', 'd'].includes(pub)) return 'jeunesse';
  return null;
}

/** Raisons qui sortent une notice du regroupement : elle ne parle pas du même livre. */
export const HORS_LIVRE = new Set(['non textuel', 'langue', 'pas un roman']);

const annee = (date) => {
  const m = String(date).match(/\b(1[4-9]\d\d|20\d\d)\b/);
  return m ? Number(m[1]) : null;
};

function lireNotice(xml) {
  const leader = (xml.match(/<mxc:leader>([^<]*)</)?.[1] ?? '').padEnd(24, ' ');
  const ark =
    xml.match(/tag="003">[^<]*?(ark:\/12148\/[a-z0-9]+)/)?.[1] ??
    xml.match(/<srw:recordIdentifier>(ark:\/12148\/[a-z0-9]+)/)?.[1];
  if (!ark || !xml.includes('<mxc:datafield')) return null;
  const f100 = premier(xml, '100', 'a');
  const f105 = premier(xml, '105', 'a');
  // L'auteur principal (700), sinon un coauteur (701), sinon, sur les notices
  // récentes du dépôt légal, l'« auteur du texte » noté en 702 (jamais un
  // traducteur ou un illustrateur).
  const z700 =
    zones(xml, '700')[0] ??
    zones(xml, '701')[0] ??
    zones(xml, '702').find((z) => /auteur du texte/i.test(z.c?.[0] ?? '') || z['4']?.includes('070'));
  const auteur = z700
    ? [z700.b?.[0], z700.a?.[0]].filter(Boolean).join(' ')
    : premier(xml, '200', 'f').replace(/^(?:par|de)\s+/i, '').split(/[;,]/)[0];
  const editeur = premier(xml, '214', 'c') || premier(xml, '210', 'c');
  const date = premier(xml, '214', 'd') || premier(xml, '210', 'd');
  const collection = premier(xml, '225', 'a');
  const z200 = zones(xml, '200')[0] ?? {};
  const mentions = ['b', 'e', 'f', 'g'].flatMap((c) => z200[c] ?? []).join(' ');
  // Série : la collection liée (461 $t, tome en $v), ou un titre en parties
  // (200 $a « Agatha Raisin enquête », $h « 33 », $i titre de la partie).
  const z461 = zones(xml, '461')[0];
  const enParties = z200.i?.[0];
  const titre = (enParties ?? [z200.a?.[0], z200.h?.[0]].filter(Boolean).join(', ')).replace(/\s+([,.;:])/g, '$1');
  const serie = z461?.t?.[0] ?? (enParties ? z200.a?.[0] : null);
  const numero = Number(String(z461?.v?.[0] ?? (enParties ? z200.h?.[0] : '')).match(/\d+/)?.[0]);
  const notice = {
    leader,
    f182: premier(xml, '182', 'c'),
    langue: premier(xml, '101', 'a'),
    forme: f105[11],
    public: f100[17],
    editeur,
    collection,
    mentions,
  };
  return {
    source: 'bnf',
    ref: ark,
    titre,
    auteur: auteur.replace(/\s+/g, ' ').trim(),
    serie: serie || null,
    tome: serie && Number.isInteger(numero) ? numero : null,
    auteurBnf: z700?.['3']?.[0] ?? null,
    isbn: premier(xml, '010', 'a') || null,
    editeur: editeur || null,
    collection: collection || null,
    annee: annee(date),
    langue: notice.langue || null,
    resume: premier(xml, '330', 'a') || null,
    couverture: bnf.couverture(ark),
    infos: { tomeCollection: premier(xml, '225', 'v') || null },
    ecartee: raison(notice),
  };
}

function lireNotices(xml) {
  return String(xml)
    .split('<srw:record>')
    .slice(1)
    .map(lireNotice)
    .filter(Boolean);
}
