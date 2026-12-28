// Nouveautés : les livres à paraître et parus depuis un an des auteurs suivis,
// en français, sans la jeunesse, les extraits ni les coffrets. Un livre est « à
// voir » s'il est entré au catalogue, ou a paru, depuis la dernière visite.
import { cleAuteur } from './catalogue/texte.mjs';
import { SQL_LIVRES_JEUNESSE } from './classements.mjs';
import { detecteurDeDoublons, estHorsRoman } from './doublons.mjs';
import { SQL_LIVRE_CONNU, editionsDuLivre } from './livres.mjs';
import { jourDe, decaler } from './paris.mjs';
import { parutionNouvelle } from './parution.mjs';
import { SQL_EN_FRANCAIS } from './reserve.mjs';
import { detecteurDeSeries } from './series.mjs';

const JOURS_PASSES = 365;

/**
 * @returns {{ aParaitre: object[], sortis: object[] }} lignes `livres` avec
 *   `parution` ({ date, precise }) et `aVoir` ; à paraître du plus proche au plus
 *   lointain, sortis du plus récent au plus ancien
 */
export function nouveautesDuCompte(db, compteId, maintenant) {
  const suivis = new Set(db.prepare('SELECT cle FROM suivis WHERE compte_id = ?').all(compteId).map((s) => s.cle));
  if (!suivis.size) return { aParaitre: [], sortis: [] };
  const aujourdhui = jourDe(maintenant);
  const depuis = decaler(aujourdhui, -JOURS_PASSES);
  const vueLe = db.prepare('SELECT vue_le FROM visites_nouveautes WHERE compte_id = ?').get(compteId)?.vue_le ?? null;
  const estNomDeSerie = detecteurDeSeries(db);

  const livres = db
    .prepare(`SELECT livres.* FROM livres WHERE ${SQL_LIVRE_CONNU} AND ${SQL_EN_FRANCAIS} AND livres.id NOT IN ${SQL_LIVRES_JEUNESSE}`)
    .all()
    .filter((l) => suivis.has(cleAuteur(l.auteur)))
    .map((l) => ({ ...l, editions: editionsDuLivre(db, l.id) }))
    .filter((l) => !estNomDeSerie(l) && !estHorsRoman(l))
    .map((l) => ({ ...l, parution: parutionNouvelle(l) }));

  const vus = detecteurDeDoublons();
  const retenus = [];
  // D'une année à l'autre, du plus ancien au plus récent : une réédition ne
  // passe pas pour une nouveauté. La même année, la fiche datée au jour près et
  // avec un résumé l'emporte sur son double.
  const cleTri = ({ parution: p, resume, id }) =>
    `${p?.date.slice(0, 4) ?? ''}|${p?.precise ? 0 : 1}|${resume ? 0 : 1}|${p?.date ?? ''}|${String(id).padStart(9, '0')}`;
  for (const l of livres.sort((a, b) => (cleTri(a) < cleTri(b) ? -1 : 1))) {
    const double = vus.a(l);
    vus.noter(l);
    if (double || !l.parution) continue;
    const { date, precise } = l.parution;
    // Une année seule ne dit pas si le livre de cette année est déjà sorti : il est rangé parmi les sortis.
    if (precise ? date < depuis : date.slice(0, 4) < aujourdhui.slice(0, 4)) continue;
    const sorti = date <= aujourdhui;
    const aVoir = !vueLe || l.cree_le > vueLe || (sorti && precise && date > jourDe(new Date(vueLe)));
    retenus.push({ ...l, sorti, aVoir });
  }
  retenus.sort((a, b) => (a.parution.date < b.parution.date ? -1 : a.parution.date > b.parution.date ? 1 : a.id - b.id));
  return { aParaitre: retenus.filter((l) => !l.sorti), sortis: retenus.filter((l) => l.sorti).reverse() };
}

export function noterVisite(db, compteId, quand) {
  db.prepare('INSERT INTO visites_nouveautes (compte_id, vue_le) VALUES (?, ?) ON CONFLICT (compte_id) DO UPDATE SET vue_le = excluded.vue_le').run(compteId, quand);
}
