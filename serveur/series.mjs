// Séries d'un compte : le tome suivant de chaque série qu'il lit.
//
// Une série est un nom normalisé et un auteur (cleSerie : « Une enquête du
// commissaire Dupin » et « Commissaire Dupin » sont la même). Son tome suivant
// est le plus petit tome connu des sources, ni lu, ni sur la liseuse, ni dans Ma liste, ni écarté
// par « Pas pour moi », au-dessus du plus haut tome lu. Une série dont les deux
// derniers tomes lus sont « Bof » ne propose plus rien, pas plus qu'une série
// dont aucune source ne connaît les tomes, ni une série dont tous les tomes lus
// sont classés jeunesse. Un tome jeunesse isolé garde sa place : on ne saute pas
// par-dessus (reserve.mjs l'écarte des suggestions).
import { cleSerie, normaliser } from './catalogue/texte.mjs';
import { SQL_LIVRES_JEUNESSE } from './classements.mjs';
import { SQL_LIVRE_CONNU } from './livres.mjs';

/**
 * @returns {Map<number, { serie: string, tome: number }>} livre_id du tome suivant → sa série et son tome
 */
export function tomesSuivants(db, compteId) {
  const livres = db
    .prepare(
      `SELECT livres.id, livres.serie, livres.tome, livres.auteur, ${SQL_LIVRE_CONNU} AS connu,
              x.livre_id IS NOT NULL AS lu, x.avis, livres.id IN ${SQL_LIVRES_JEUNESSE} AS jeunesse,
              (EXISTS (SELECT 1 FROM envies e WHERE e.compte_id = ? AND e.livre_id = livres.id)
               OR EXISTS (SELECT 1 FROM liseuse e WHERE e.compte_id = ? AND e.livre_id = livres.id)) AS dejaLa,
              EXISTS (SELECT 1 FROM reactions r WHERE r.compte_id = ? AND r.livre_id = livres.id AND r.reaction = 'pas-pour-moi') AS ecarte
       FROM livres LEFT JOIN lectures x ON x.livre_id = livres.id AND x.compte_id = ?
       WHERE livres.serie IS NOT NULL AND livres.tome IS NOT NULL`,
    )
    .all(compteId, compteId, compteId, compteId);

  const parSerie = new Map();
  for (const l of livres) {
    const cle = cleSerie(l.serie, l.auteur);
    if (!cle) continue;
    if (!parSerie.has(cle)) parSerie.set(cle, []);
    parSerie.get(cle).push(l);
  }

  const suivants = new Map();
  for (const tomes of parSerie.values()) {
    const lus = tomes.filter((l) => l.lu).sort((a, b) => a.tome - b.tome);
    if (lus.every((l) => l.jeunesse)) continue; // aucun tome lu, ou une série jeunesse
    // Deux « Bof » de suite : elle n'a plus envie de cette série.
    if (lus.length >= 2 && lus.slice(-2).every((l) => l.avis === 'bof')) continue;
    const plusHaut = lus.at(-1).tome;
    const suivant = tomes
      .filter((l) => !l.lu && l.connu && !l.dejaLa && !l.ecarte && l.tome > plusHaut)
      .sort((a, b) => a.tome - b.tome || a.id - b.id)[0];
    if (suivant) suivants.set(suivant.id, { serie: suivant.serie, tome: suivant.tome });
  }
  return suivants;
}

// « Une enquête du commissaire Dupin », « Les enquêtes de Solène Melchior »,
// « Enquêtes en Bretagne » ; pas « Une enquête à Locmaria », un vrai titre.
const FORME_DE_SERIE = /^(?:une (?:nouvelle )?enquete|(?:les )?(?:nouvelles )?enquetes) (?:de|du|d|des|en) /;

/**
 * Rend `estNomDeSerie(livre)` : le livre n'est que le nom d'une série. Les
 * sources en donnent : la BnF a une notice pour l'ensemble d'une série, sans
 * ISBN ni résumé, et Apple ou Google mettent parfois la série à la place du
 * titre. Porter le nom d'une série de son auteur ne suffit pas : le premier
 * tome le fait souvent (« Graine d'écume »). `livre` porte titre, auteur,
 * resume et editions ({ source, isbn }).
 */
export function detecteurDeSeries(db) {
  const series = new Set(
    db.prepare('SELECT DISTINCT serie, auteur FROM livres WHERE serie IS NOT NULL').all().map((l) => cleSerie(l.serie, l.auteur)),
  );
  return ({ titre, auteur, resume, editions }) => {
    const t = normaliser(titre);
    if (FORME_DE_SERIE.test(t)) return true;
    if (!series.has(cleSerie(titre, auteur))) return false;
    const noticeDEnsemble = !resume && editions.every((e) => e.source === 'fichier' || (e.source === 'bnf' && !e.isbn));
    return noticeDEnsemble || /\benquetes?\b/.test(t);
  };
}

/**
 * « de Hamish Macbeth », « des Enquêtes en Bretagne », « du Club… », « d'Agatha Raisin enquête ».
 */
export function deLaSerie(nom) {
  const m = nom.match(/^(Les|Le|La|L['’])\s*(.*)$/i);
  if (m) {
    const article = m[1].toLowerCase();
    if (article === 'les') return `des ${m[2]}`;
    if (article === 'le') return `du ${m[2]}`;
    if (article === 'la') return `de la ${m[2]}`;
    return `de l’${m[2]}`;
  }
  // « Enquêtes en Bretagne », « Mystères sous les pissenlits » : un pluriel sans
  // article, suivi d'un mot en minuscules (« Thomas Pitt » est un nom).
  const [premier, second] = nom.split(/\s+/);
  if (second && /[sx]$/.test(premier) && /^\p{Ll}/u.test(second)) return `des ${nom}`;
  return /^[aeiouyàâéèêîôû]/i.test(nom) ? `d’${nom}` : `de ${nom}`;
}
