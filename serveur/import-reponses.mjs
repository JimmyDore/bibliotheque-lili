// Fait entrer dans la bibliothèque d'un compte ses réponses à la page « Mes
// auteurs » : les livres aimés, pas aimés ou lus vont dans Déjà lus, les autres
// dans Ma liste, les genres dans ses goûts, et ses auteurs sont suivis. Se
// relance sans risque : ce que le compte a fait dans l'app l'emporte.
//
// `correspondances` vient avec les livres préparés (<DATA_DIR>/mes-auteurs/<id>/
// import.json) : pour chaque livre de la page, sa clé de catalogue, ses
// éditions (« source:ref ») et ses noms de fichiers sur la liseuse.
import { cleLivre } from './catalogue/texte.mjs';
import { mettreEnvie, enviesPour } from './envies.mjs';
import { reglerGout } from './gouts.mjs';
import { enTransaction, lecturesPour, marquerLu, noterLecture } from './lectures.mjs';
import { surLaLiseuse, retirerDeLaLiseuse } from './liseuse.mjs';
import { estConnu, rangerLivres } from './livres.mjs';
import { reponsesDuCompte } from './mes-auteurs.mjs';
import { suivre } from './suivis.mjs';

/**
 * @param {{ auteurs: object[], correspondances: Record<string, object>, essai?: boolean }} o
 *   avec `essai`, tout est annulé à la fin : seul le bilan reste
 */
export function importerReponses(db, compteId, { auteurs, correspondances, essai = false }, maintenant) {
  const ANNULER = Symbol('essai');
  let bilan;
  try {
    enTransaction(db, () => {
      bilan = importer(db, compteId, auteurs, correspondances, maintenant);
      if (essai) throw ANNULER;
    });
  } catch (e) {
    if (e !== ANNULER) throw e;
  }
  return bilan;
}

function importer(db, compteId, auteurs, correspondances, maintenant) {
  const reponses = reponsesDuCompte(db, compteId);
  const quand = maintenant().toISOString();
  const bilan = { lus: 0, liste: 0, telecharges: 0, dejaFaits: [], sansSource: [], genres: 0, auteurs: 0 };
  const nomDe = new Map(auteurs.map((a) => [a.id, a.nom]));
  const livres = new Map(auteurs.flatMap((a) => a.livres.map((l) => [l.id, { titre: l.t, auteur: a.nom, serie: l.s ?? null, tome: l.n ?? null }])));
  const demandes = [
    ...Object.entries(reponses.livres).map(([id, r]) => {
      const { cle, refs, fichiers } = correspondances[id] ?? {};
      return { id, choix: r.choix, ...livres.get(id), cle, refs, fichiers };
    }),
    ...Object.entries(reponses.ajouts).map(([id, r]) => ({ id, choix: r.choix, titre: r.titre, auteur: nomDe.get(r.auteur) })),
  ].filter((d) => d.titre);

  for (const d of demandes) {
    const surFichier = livreDesFichiers(db, compteId, d.fichiers ?? []);
    const id = livreDuCatalogue(db, d, surFichier) ?? surFichier ?? livreSansSource(db, d, maintenant);
    if (!estConnu(db, id)) bilan.sansSource.push(d.titre);
    const [lecture, envie] = [lecturesPour(db, compteId, [id]).get(id), enviesPour(db, compteId, [id]).get(id)];
    if (d.choix === 'liste') {
      if (lecture || envie) {
        bilan.dejaFaits.push(d.titre);
        continue;
      }
      const present = surFichier !== null && surLaLiseuse(db, compteId, [surFichier]).has(surFichier);
      mettreEnvie(db, compteId, id, present ? 'telecharge' : null, quand);
      bilan.liste += 1;
      if (enviesPour(db, compteId, [id]).get(id).statut === 'telecharge') bilan.telecharges += 1;
      continue;
    }
    if (lecture?.avis) {
      bilan.dejaFaits.push(d.titre);
      continue;
    }
    marquerLu(db, compteId, id, quand);
    if (d.choix !== 'lu') noterLecture(db, compteId, id, { avis: d.choix }, quand);
    if (surFichier !== null) retirerDeLaLiseuse(db, compteId, surFichier);
    bilan.lus += 1;
  }
  for (const [genre, { choix }] of Object.entries(reponses.genres)) {
    reglerGout(db, compteId, genre, choix);
    bilan.genres += 1;
  }
  for (const nom of [...auteurs.map((a) => a.nom), ...Object.values(reponses.auteurs).map((r) => r.nom)]) {
    if (suivre(db, compteId, nom, quand)) bilan.auteurs += 1;
  }
  return bilan;
}

/** Le livre que l'import de la liseuse a fait d'un de ces noms de fichiers, ou null. */
function livreDesFichiers(db, compteId, fichiers) {
  const lire = db.prepare('SELECT livre_id FROM imports WHERE compte_id = ? AND ligne = ?');
  for (const f of fichiers) {
    const id = lire.get(compteId, f)?.livre_id;
    if (id) return id;
  }
  return null;
}

/** Le livre connu des sources : celui de la liseuse s'il l'est, sinon par ses éditions, puis par sa clé. */
function livreDuCatalogue(db, { cle, refs = [], titre, auteur }, surFichier) {
  if (surFichier !== null && estConnu(db, surFichier)) return surFichier;
  const parRef = db.prepare('SELECT livre_id FROM editions WHERE source = ? AND ref = ?');
  for (const r of refs) {
    const i = r.indexOf(':');
    const id = parRef.get(r.slice(0, i), r.slice(i + 1))?.livre_id;
    if (id) return id;
  }
  const parCle = db.prepare('SELECT id FROM livres WHERE cle = ?');
  return parCle.get(cle ?? '')?.id ?? parCle.get(cleLivre(titre, auteur))?.id ?? null;
}

/** Un livre inconnu, que la collecte de la nuit cherchera (nouvel-essai.mjs). */
function livreSansSource(db, { id, titre, auteur, serie = null, tome = null }, maintenant) {
  const edition = { source: 'fichier', ref: `mes-auteurs:${id}`, titre, auteur, serie, tome, infos: {} };
  return rangerLivres(db, [{ cle: cleLivre(titre, auteur), editions: [edition] }], maintenant)[0].id;
}
