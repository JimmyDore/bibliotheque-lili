// Tirage des suggestions du jour. Chaque tirage est enregistré : les 3 du
// jour restent les mêmes toute la journée (jour de Paris), et « Encore » tire
// les 3 suivantes dans le même classement, sans répétition.
//
// Règles d'une série de 3 :
//   - pas deux livres du même auteur ; un auteur montré dans la semaine passe
//     après ceux de score voisin ;
//   - un critère à `plafond` (le tome suivant) ne domine pas plus
//     de `plafond` livres ;
//   - les sous-genres alternent selon les proportions du profil ;
//   - deux places sur trois vont à un auteur que le compte ne connaît pas (ni
//     lu, ni suivi), dans les genres qu'il aime s'il les a dits ; la première
//     va à un auteur qu'il connaît (ou au tome suivant). Faute de candidat, l'autre sorte la prend.
import { candidatsDuCompte } from './reserve.mjs';
import { profilDuCompte, cleDAuteur } from './profil.mjs';
import { scorer, CRITERES } from './score.mjs';
import { tomesSuivants } from './series.mjs';
import { jourDe, decaler } from './paris.mjs';

export const PAR_SERIE = 3;
const PLACE_CONNUE = 0; // la première de chaque série de 3
// Un livre déjà suggéré ces derniers jours passe après les autres.
const JOURS_SANS_REVENIR = 30;
// Un auteur montré ces derniers jours laisse la place, à score voisin.
const JOURS_MEME_AUTEUR = 7;
const MALUS_MEME_AUTEUR = 0.15;
// Poids des règles de diversité face au score (qui va de 0 à 1).
const BONUS_ALTERNANCE = 0.08;
const MALUS_MEME_SOUS_GENRE = 0.06;
// Un léger aléa, fixe pour un compte, un jour et un livre, varie les tirages.
const ALEA = 0.03;

// Hachage FNV-1a : un nombre entre 0 et 1, stable pour un même texte.
function hasard(texte) {
  let h = 0x811c9dc5;
  for (let i = 0; i < texte.length; i++) h = Math.imul(h ^ texte.charCodeAt(i), 0x01000193);
  return (h >>> 0) / 0xffffffff;
}

/** Les suggestions déjà tirées ce jour-là, dans l'ordre. */
export const suggestionsTirees = (db, compteId, jour) =>
  db.prepare('SELECT rang, livre_id, critere, raison FROM suggestions WHERE compte_id = ? AND jour = ? ORDER BY rang').all(compteId, jour);

/**
 * Tire une série de `n` suggestions de plus pour ce compte et ce jour, les
 * enregistre et les rend ({ rang, livre_id, critere, raison }). Rend moins si
 * la réserve s'épuise. Avec `completer`, les suggestions déjà tirées
 * aujourd'hui font partie de la série (la série du jour, complétée).
 */
export function tirer(db, compteId, maintenant, { n = PAR_SERIE, completer = false, criteres = CRITERES } = {}) {
  const jour = jourDe(maintenant);
  const profil = profilDuCompte(db, compteId);
  const ctx = { maintenant, db, compteId, profil, tomesSuivants: tomesSuivants(db, compteId) };
  const tirees = db
    .prepare(
      `SELECT s.rang, s.livre_id, s.critere, l.auteur, c.sous_genre AS sousGenre
       FROM suggestions s JOIN livres l ON l.id = s.livre_id LEFT JOIN classements c ON c.livre_id = s.livre_id
       WHERE s.compte_id = ? AND s.jour = ? ORDER BY s.rang`,
    )
    .all(compteId, jour)
    .map((s) => ({ ...s, cleAuteur: cleDAuteur(s.auteur) }));
  const dejaAujourdhui = new Set(tirees.map((s) => s.livre_id));
  const recents = new Set(
    db
      .prepare('SELECT livre_id FROM suggestions WHERE compte_id = ? AND jour < ? AND jour >= ?')
      .all(compteId, jour, decaler(jour, -JOURS_SANS_REVENIR))
      .map((r) => r.livre_id),
  );

  const auteursRecents = new Set(
    db
      .prepare(
        `SELECT DISTINCT l.auteur FROM suggestions s JOIN livres l ON l.id = s.livre_id
         WHERE s.compte_id = ? AND s.jour <= ? AND s.jour >= ?`,
      )
      .all(compteId, jour, decaler(jour, -JOURS_MEME_AUTEUR))
      .map((r) => cleDAuteur(r.auteur)),
  );

  const candidats = candidatsDuCompte(db, compteId)
    .filter((l) => !dejaAujourdhui.has(l.id))
    .map((l) => {
      const s = scorer(l, profil, ctx, criteres);
      const cleAuteur = cleDAuteur(l.auteur);
      return {
        livre: l,
        ...s,
        cleAuteur,
        inconnu: !profil.auteurConnu(l.auteur),
        rangement:
          s.score +
          ALEA * hasard(`${compteId}|${jour}|${l.id}`) -
          (recents.has(l.id) ? 1 : 0) -
          (auteursRecents.has(cleAuteur) ? MALUS_MEME_AUTEUR : 0),
      };
    })
    .sort((a, b) => b.rangement - a.rangement);

  // Sous-genres déjà tirés aujourd'hui, pour l'alternance.
  const parSousGenre = new Map();
  for (const { sousGenre } of tirees) parSousGenre.set(sousGenre, (parSousGenre.get(sousGenre) ?? 0) + 1);
  let nbAujourdhui = tirees.length;
  let rang = tirees.at(-1)?.rang ?? 0;

  const pris = new Set();
  const nouvelles = [];
  const ecrire = db.prepare('INSERT INTO suggestions (compte_id, jour, rang, livre_id, critere, raison) VALUES (?, ?, ?, ?, ?, ?)');
  while (nouvelles.length < n) {
    const serie = completer ? [...tirees, ...nouvelles] : nouvelles;
    const auteursSerie = new Set(serie.map((s) => s.cleAuteur));
    const criteresSerie = serie.map((s) => s.critere);
    const sousGenresSerie = serie.map((s) => s.sousGenre);
    const decouverte = serie.length % PAR_SERIE !== PLACE_CONNUE;

    const permis = (c) =>
      !pris.has(c.livre.id) &&
      !auteursSerie.has(c.cleAuteur) &&
      !(c.plafond && criteresSerie.filter((x) => x === c.critere).length >= c.plafond);
    const note = (c) => {
      const sg = c.livre.sousGenre;
      const attendu = (profil.proportions.get(sg) ?? 0) * (nbAujourdhui + 1);
      const deficit = attendu - (parSousGenre.get(sg) ?? 0);
      const memes = sousGenresSerie.filter((x) => x === sg).length;
      return c.rangement + BONUS_ALTERNANCE * deficit - MALUS_MEME_SOUS_GENRE * memes;
    };
    let choix = null;
    const voulu = (c) => !decouverte || !profil.voulus.size || profil.voulus.has(c.livre.sousGenre);
    let tour = candidats.filter((c) => c.inconnu === decouverte && voulu(c) && permis(c));
    if (!tour.length) tour = candidats.filter(permis);
    for (const c of tour) if (!choix || note(c) > note(choix)) choix = c;
    if (!choix) break;

    // La raison reste celle du critère dominant, même sur la place d'un
    // auteur jamais lu ; « Une découverte » quand aucun critère n'a rien à dire (score.mjs).
    const { critere, raison } = choix;
    rang += 1;
    nbAujourdhui += 1;
    pris.add(choix.livre.id);
    parSousGenre.set(choix.livre.sousGenre, (parSousGenre.get(choix.livre.sousGenre) ?? 0) + 1);
    ecrire.run(compteId, jour, rang, choix.livre.id, critere, raison);
    nouvelles.push({ rang, livre_id: choix.livre.id, critere, raison, cleAuteur: choix.cleAuteur, sousGenre: choix.livre.sousGenre });
  }
  return nouvelles.map(({ rang: r, livre_id, critere, raison }) => ({ rang: r, livre_id, critere, raison }));
}

/** La série du jour (rangs 1 à 3), tirée au premier appel de la journée. */
export function serieDuJour(db, compteId, maintenant) {
  const jour = jourDe(maintenant);
  let tirees = suggestionsTirees(db, compteId, jour);
  if (tirees.length < PAR_SERIE) {
    tirer(db, compteId, maintenant, { n: PAR_SERIE - tirees.length, completer: true });
    tirees = suggestionsTirees(db, compteId, jour);
  }
  return { jour, suggestions: tirees.slice(0, PAR_SERIE) };
}

/** « Encore » : 3 de plus, après celles déjà tirées aujourd'hui. */
export function encore(db, compteId, maintenant) {
  serieDuJour(db, compteId, maintenant);
  return { jour: jourDe(maintenant), suggestions: tirer(db, compteId, maintenant) };
}
