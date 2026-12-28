// Collecte : remplit la réserve des suggestions depuis les sources.
//
//   const collecte = creerCollecte({ db, catalogue, enrichisseur, maintenant, journal });
//   await collecte.lancer({ max: 20 })   // une tranche ; rend un bilan
//
// Elle passe en revue des familles de requêtes (FAMILLES), dans l'ordre :
// auteurs lus, auteurs proches, liste blanche d'éditeurs et de collections,
// genres Apple, mot-clé « chat ». Chaque famille rend ses demandes dans
// l'ordre de priorité : { cle, libelle, chercher(catalogue, { depuis }) }.
// `depuis` (AAAA-MM-JJ) rend les requêtes BnF incrémentales : la veille de la
// dernière fois que la demande a été faite, ou six mois en arrière la première fois.
// Une demande faite il y a moins de `renouvelerJours` attend son tour ; au
// plus `max` demandes partent par tranche (les limites d'appels des sources),
// les autres attendent la tranche suivante. Ce que rend une demande est rangé
// au catalogue, enrichi (Haiku en tâche de fond) et ajouté à la réserve.
// Si la BnF ou Apple échoue, la collecte s'arrête proprement : la demande
// n'est pas notée faite et sera reprise au passage suivant. Sans Google (pas
// de clé, panne, quota atteint), elle continue.
//
// La collecte nocturne (serveur/collecte-nocturne.mjs) enchaîne les tranches
// chaque nuit ; `npm run collecte` en lance une à la main.
import { SQL_LIVRES_JEUNESSE } from './classements.mjs';
import { rangerLivres } from './livres.mjs';
import { normaliser } from './catalogue/index.mjs';
import { ajouterALaReserve } from './reserve.mjs';
import { amorceDuCompte, cleDAuteur } from './profil.mjs';
import { genresAimes } from './gouts.mjs';
import { voisinsDesGenres } from './voisins.mjs';

/**
 * Les auteurs lus par les comptes, les plus aimés et les plus lus d'abord ;
 * les auteurs suivis ; l'amorce des comptes sans lectures. Les lectures jeunesse ne comptent pas.
 */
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
       FROM lectures x JOIN livres l ON l.id = x.livre_id
       WHERE x.livre_id NOT IN ${SQL_LIVRES_JEUNESSE} GROUP BY l.auteur`,
    )
    .all();
  for (const l of lignes) compter(l.auteur, l.aimes, l.lus);
  for (const { auteur } of db.prepare('SELECT DISTINCT auteur FROM suivis').all()) compter(auteur, 0, 1);
  const sansLectures = db.prepare(`SELECT id FROM comptes WHERE id NOT IN (SELECT compte_id FROM lectures WHERE livre_id NOT IN ${SQL_LIVRES_JEUNESSE})`)
    .all();
  for (const { id } of sansLectures) for (const nom of amorceDuCompte(db, id)) compter(nom, 0, 0);
  return [...auteurs.values()].sort((a, b) => b.aimes - a.aimes || b.lus - a.lus || a.nom.localeCompare(b.nom)).map((a) => a.nom);
}

// Éditeurs et collections trop généralistes pour dire quoi que ce soit des
// goûts d'une lectrice : ils ne donnent pas d'auteurs proches.
const sansArticle = (nom) => normaliser(nom).replace(/^(?:(?:les?|la|l|editions?|ed)\s+)+/, '');
const GENERALISTES = new Set(
  [
    'Albin Michel', 'Belfond', 'Calmann-Lévy', 'City', 'Fayard', 'Flammarion', 'Folio', 'Gallimard', 'Grasset',
    'Hachette', 'Harlequin', "J'ai lu", 'Le Cherche midi', 'Le Livre de poche', 'Livre de poche', 'Michel Lafon',
    'Pocket', 'Points', 'Presses de la Cité', 'Robert Laffont', 'Seuil', '10-18', '10/18', 'Actes Sud', 'Rivages',
  ].map(sansArticle),
);
const generaliste = (nom) => GENERALISTES.has(sansArticle(nom));

/**
 * Auteurs proches : les éditeurs et collections des livres aimés (par tous
 * les comptes), les plus aimés d'abord. Une collection qui n'est qu'une série
 * d'un auteur (« Une enquête du commissaire Brunetti ») ne dit rien d'un
 * autre auteur ; un éditeur généraliste ou un livre jeunesse non plus.
 */
export function prochesACollecter(db) {
  const lignes = db
    .prepare(
      `SELECT e.editeur, e.collection, l.auteur, count(DISTINCT x.livre_id) AS aimes
       FROM lectures x JOIN livres l ON l.id = x.livre_id JOIN editions e ON e.livre_id = l.id
       WHERE x.avis = 'aime' AND e.source = 'bnf' AND e.ecartee IS NULL
         AND x.livre_id NOT IN ${SQL_LIVRES_JEUNESSE}
       GROUP BY e.editeur, e.collection, l.auteur`,
    )
    .all();
  const auteursDeCollection = db.prepare(
    `SELECT count(DISTINCT lower(l.auteur)) AS n, count(DISTINCT l.id) AS livres
     FROM editions e JOIN livres l ON l.id = e.livre_id WHERE lower(e.collection) = lower(?)`,
  );
  const demandes = new Map(); // cle → { libelle, editeur, collections, aimes }
  for (const { editeur, collection, aimes } of lignes) {
    if (collection && !generaliste(collection)) {
      const { n, livres } = auteursDeCollection.get(collection);
      if (n === 1 && livres > 1) continue; // la série d'un auteur
      const cle = `proche:collection:${normaliser(collection)}`;
      const d = demandes.get(cle) ?? { libelle: collection, collections: [collection], aimes: 0 };
      d.aimes += aimes;
      demandes.set(cle, d);
    } else if (!collection && editeur && !generaliste(editeur)) {
      const cle = `proche:editeur:${normaliser(editeur)}`;
      const d = demandes.get(cle) ?? { libelle: editeur, editeur, aimes: 0 };
      d.aimes += aimes;
      demandes.set(cle, d);
    }
  }
  return [...demandes]
    .sort(([, a], [, b]) => b.aimes - a.aimes || a.libelle.localeCompare(b.libelle))
    .map(([cle, d]) => ({ cle, ...d }));
}

/**
 * Liste blanche : éditeurs et collections de polar (dont le polar régional)
 * et de feel-good, collectés à la BnF en incrémental. `requete` est le nom
 * cherché dans le champ éditeur ; `collections` filtre ce qu'il rend.
 */
export const LISTE_BLANCHE = [
  { libelle: 'Éditions du Palémon', editeur: 'Palémon' }, // polar breton
  { libelle: 'Éditions Alain Bargain', editeur: 'Bargain' }, // « Enquêtes et suspense », polar breton
  { libelle: 'Presses de la Cité, Terres de France', editeur: 'Presses de la Cité', collections: ['Terres de France'] }, // romans de terroir
  { libelle: '10/18, polar', editeur: '10 18', collections: ['Polar', 'Grands détectives'] },
  { libelle: 'Charleston', editeur: 'Charleston' }, // feel-good
];

/** Genres Apple Books, cherchés par quelques mots et filtrés sur le genre. */
export const GENRES_APPLE = [
  { genre: 'Mystères cozy', termes: ['cosy mystery', 'polar cosy'] },
  { genre: 'Détectives féminins', termes: ['enquêtrice', 'détective'] },
];

// Le mot-clé « chat » : à la BnF dans les titres, chez Apple dans les titres
// de romans (pas les guides ni les albums pour enfants).
const ROMANS_APPLE = ['Policier et suspense', 'Mystères cozy', 'Détectives féminins', 'Romans et littérature', 'Fiction et littérature'];
const TERMES_CHAT_APPLE = ['chat enquête', 'chat roman'];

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
  {
    nom: 'auteurs-voisins',
    demandes: (db) => {
      const dejaLa = new Set(auteursACollecter(db).map(cleDAuteur));
      return voisinsDesGenres(genresAimes(db))
        .filter((auteur) => !dejaLa.has(cleDAuteur(auteur)))
        .map((auteur) => ({
          cle: `auteur:${cleDAuteur(auteur)}`,
          libelle: auteur,
          chercher: (catalogue) => catalogue.catalogueAuteur(auteur),
        }));
    },
  },
  {
    nom: 'auteurs-proches',
    demandes: (db) =>
      prochesACollecter(db).map(({ cle, libelle, editeur, collections }) => ({
        cle,
        libelle,
        chercher: (catalogue, { depuis }) => catalogue.parutions({ editeur, collections, depuis }),
      })),
  },
  {
    nom: 'liste-blanche',
    demandes: () =>
      LISTE_BLANCHE.map(({ libelle, editeur, collections }) => ({
        cle: `liste:${normaliser(libelle)}`,
        libelle,
        chercher: (catalogue, { depuis }) => catalogue.parutions({ editeur, collections, depuis }),
      })),
  },
  {
    nom: 'genres-apple',
    demandes: () =>
      GENRES_APPLE.flatMap(({ genre, termes }) =>
        termes.map((terme) => ({
          cle: `apple:${normaliser(genre)}:${normaliser(terme)}`,
          libelle: `${genre} (« ${terme} »)`,
          chercher: (catalogue) => catalogue.rechercheApple(terme, { genres: [genre] }),
        })),
      ),
  },
  {
    nom: 'chat',
    demandes: () => [
      {
        cle: 'chat:bnf',
        libelle: '« chat » à la BnF',
        chercher: (catalogue, { depuis }) => catalogue.parMotDuTitre('chat', { depuis }),
      },
      ...TERMES_CHAT_APPLE.map((terme) => ({
        cle: `chat:apple:${normaliser(terme)}`,
        libelle: `« ${terme} » chez Apple`,
        chercher: (catalogue) => catalogue.rechercheApple(terme, { genres: ROMANS_APPLE, motDuTitre: 'chat' }),
      })),
    ],
  },
];

// Première fois qu'une requête incrémentale passe : six mois de notices, à
// compter du premier du mois (une adresse stable tout le mois).
const MOIS_PREMIERE_FOIS = 6;
/** La date à partir de laquelle demander les notices : la veille de la dernière fois. */
function depuisPour(derniere, maintenant) {
  if (derniere) return new Date(Date.parse(derniere) - 24 * 3600 * 1000).toISOString().slice(0, 10);
  const d = new Date(maintenant);
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() - MOIS_PREMIERE_FOIS);
  return d.toISOString().slice(0, 10);
}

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
        const { livres, erreurs } = await d.chercher(catalogue, { depuis: depuisPour(derniere, maintenant()) });
        const quand = maintenant().toISOString();
        const ids = rangerLivres(db, livres, maintenant).map((l) => l.id);
        enrichisseur.planifier(ids);
        bilan.nouveaux += ajouterALaReserve(db, ids, famille.nom, quand);
        // Google Books n'est qu'un renfort : en panne ou à court de quota, la
        // collecte se passe de lui. La BnF ou Apple en panne l'arrêtent.
        if (erreurs.includes('google')) journal(`Collecte de « ${d.libelle} » sans Google Books (en panne ou quota atteint).`);
        const bloquantes = erreurs.filter((s) => s !== 'google');
        if (bloquantes.length) {
          bilan.arret = { demande: d.libelle, sources: bloquantes };
          journal(`Collecte arrêtée sur « ${d.libelle} » : ${bloquantes.join(', ')} en erreur ; reprise au prochain passage.`);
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
