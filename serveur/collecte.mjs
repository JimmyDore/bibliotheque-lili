// Collecte : remplit la réserve des suggestions depuis les sources.
//
//   const collecte = creerCollecte({ db, catalogue, enrichisseur, maintenant, journal });
//   await collecte.lancer({ max: 20 })   // une tranche ; rend un bilan
//
// Elle passe en revue des familles de requêtes. Chaque famille rend ses
// demandes dans l'ordre de priorité : { cle, libelle, chercher(catalogue) }.
// Une demande faite il y a moins de `renouvelerJours` attend son tour ; au
// plus `max` demandes partent par tranche (les limites d'appels des sources),
// les autres attendent la tranche suivante. Ce que rend une demande est rangé
// au catalogue, enrichi (Haiku en tâche de fond) et ajouté à la réserve.
// Si une source échoue, la collecte s'arrête proprement : la demande n'est pas
// notée faite et sera reprise au passage suivant.
//
// Ticket 10 : la planification nocturne appelle `lancer()` (app.collecte), et
// de nouvelles familles (auteurs proches, éditeurs, genres Apple, « chat »)
// s'ajoutent à FAMILLES.
import { rangerLivres } from './livres.mjs';
import { ajouterALaReserve } from './reserve.mjs';
import { amorceDuCompte, cleDAuteur } from './profil.mjs';

/** Les auteurs lus par les comptes, les plus aimés et les plus lus d'abord ; l'amorce des comptes sans lectures. */
export function auteursACollecter(db) {
  const auteurs = new Map(); // cle → { nom, aimes, lus }
  const compter = (nom, aimes, lus) => {
    const cle = cleDAuteur(nom);
    if (!cle) return;
    const a = auteurs.get(cle) ?? { nom, aimes: 0, lus: 0 };
    a.aimes += aimes;
    a.lus += lus;
    auteurs.set(cle, a);
  };
  const lignes = db
    .prepare(
      `SELECT l.auteur, sum(x.avis = 'aime') AS aimes, sum(x.avis IS NULL OR x.avis = 'aime') AS lus
       FROM lectures x JOIN livres l ON l.id = x.livre_id GROUP BY l.auteur`,
    )
    .all();
  for (const l of lignes) compter(l.auteur, l.aimes, l.lus);
  const sansLectures = db.prepare('SELECT id FROM comptes WHERE id NOT IN (SELECT compte_id FROM lectures)').all();
  for (const { id } of sansLectures) for (const nom of amorceDuCompte(db, id)) compter(nom, 0, 0);
  return [...auteurs.values()].sort((a, b) => b.aimes - a.aimes || b.lus - a.lus || a.nom.localeCompare(b.nom)).map((a) => a.nom);
}

export const FAMILLES = [
  {
    nom: 'auteurs-lus',
    demandes: (db) =>
      auteursACollecter(db).map((auteur) => ({
        cle: `auteur:${cleDAuteur(auteur)}`,
        libelle: auteur,
        chercher: (catalogue) => catalogue.catalogueAuteur(auteur),
      })),
  },
];

const RENOUVELER_JOURS = 7;
const MAX_PAR_TRANCHE = 20;

/**
 * @param {object} o
 * @param {import('node:sqlite').DatabaseSync} o.db
 * @param {ReturnType<import('./catalogue/index.mjs').creerCatalogue>} o.catalogue
 * @param {{ planifier: (ids: number[]) => void }} o.enrichisseur
 * @param {() => Date} o.maintenant
 * @param {(m: string) => void} [o.journal]
 * @param {typeof FAMILLES} [o.familles]
 */
export function creerCollecte({ db, catalogue, enrichisseur, maintenant, journal = () => {}, familles = FAMILLES }) {
  let enCours = null;

  async function tranche({ max = MAX_PAR_TRANCHE, renouvelerJours = RENOUVELER_JOURS, forcer = false }) {
    const bilan = { faites: [], nouveaux: 0, restantes: 0, arret: null };
    const faiteLe = db.prepare('SELECT faite_le FROM collecte WHERE cle = ?');
    const noter = db.prepare(
      `INSERT INTO collecte (cle, famille, faite_le, nb_livres) VALUES (?, ?, ?, ?)
       ON CONFLICT (cle) DO UPDATE SET famille = excluded.famille, faite_le = excluded.faite_le, nb_livres = excluded.nb_livres`,
    );
    for (const famille of familles) {
      for (const d of famille.demandes(db)) {
        const derniere = faiteLe.get(d.cle)?.faite_le;
        const limite = maintenant().getTime() - renouvelerJours * 24 * 3600 * 1000;
        if (!forcer && derniere && Date.parse(derniere) > limite) continue;
        if (bilan.faites.length >= max) {
          bilan.restantes += 1;
          continue;
        }
        const { livres, erreurs } = await d.chercher(catalogue);
        const quand = maintenant().toISOString();
        const ids = rangerLivres(db, livres, maintenant).map((l) => l.id);
        enrichisseur.planifier(ids);
        bilan.nouveaux += ajouterALaReserve(db, ids, famille.nom, quand);
        if (erreurs.length) {
          bilan.arret = { demande: d.libelle, sources: erreurs };
          journal(`Collecte arrêtée sur « ${d.libelle} » : ${erreurs.join(', ')} en erreur ; reprise au prochain passage.`);
          return bilan;
        }
        noter.run(d.cle, famille.nom, quand, ids.length);
        bilan.faites.push(d.libelle);
      }
    }
    return bilan;
  }

  return {
    /**
     * Lance une tranche de collecte (une seule à la fois : un second appel
     * pendant la première rend la même promesse).
     * @param {{ max?: number, renouvelerJours?: number, forcer?: boolean }} [options]
     * @returns {Promise<{ faites: string[], nouveaux: number, restantes: number,
     *   arret: { demande: string, sources: string[] } | null }>}
     */
    lancer(options = {}) {
      enCours ??= tranche(options).finally(() => {
        enCours = null;
      });
      return enCours;
    },
  };
}
