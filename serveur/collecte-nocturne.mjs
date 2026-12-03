// Collecte nocturne : chaque nuit, à heure fixe (heure de Paris), la collecte
// de la réserve passe par tranches jusqu'à son plafond de la nuit.
//
//   const nuit = creerCollecteNocturne({ db, collecte, maintenant, heure: '03:30' });
//   await nuit.passer()   // appelé chaque minute par serveur/index.mjs
//
// `passer()` ne lance la collecte que pendant la nuit (de `heure` à `fin`) et
// une seule fois par nuit : la nuit faite est notée en base (table `taches`),
// si bien qu'un redémarrage ne la relance pas, et qu'un serveur arrêté à
// l'heure dite rattrape sa nuit au démarrage s'il fait encore nuit.
// Aucune minuterie ici : l'app n'en démarre aucune, les tests appellent
// `passer()` en réglant l'horloge.
//
// Chaque nuit est signalée au Hub (tâche `library-collecte`, voir
// signal-hub.mjs) : un ping au début, puis 0 si la nuit est faite, 1 si une
// source l'arrête, 2 sur une exception. Après ce ping, quelques livres sans
// source sont recherchés à nouveau (nouvel-essai.mjs) : quoi qu'il leur arrive,
// la nuit est déjà faite et signalée. `passer({ aLaMain: true })` lance le
// passage tout de suite, hors de la nuit, sans la compter comme faite.
import { aParis } from './paris.mjs';
import { creerSignalHub } from './signal-hub.mjs';

const NOM = 'collecte-nocturne';
const TACHE_HUB = 'library-collecte';
// Au plus 300 requêtes par nuit : chacune coûte au plus un appel à Google
// Books, ce qui laisse de la marge sous son quota de ~1 000 par jour pour les
// recherches de la journée. Apple (20 par minute) est tenu par sa file d'attente.
const MAX_PAR_NUIT = 300;
const PAR_TRANCHE = 20;

/**
 * @param {object} o
 * @param {import('node:sqlite').DatabaseSync} o.db
 * @param {(options: object) => Promise<{ faites: string[], nouveaux: number, restantes: number, arret: object | null }>} o.collecte
 *   une tranche de collecte (app.collecte)
 * @param {() => Promise<{ essayes: number, retrouves: number }>} [o.essayerSansSource]
 *   le nouvel essai des livres sans source ; sauté si une source a arrêté la collecte
 * @param {() => Date} o.maintenant
 * @param {string} [o.heure] début de la nuit de collecte, heure de Paris (HH:MM)
 * @param {string} [o.fin] passé cette heure, une nuit manquée n'est plus rattrapée
 * @param {number} [o.maxParNuit]
 * @param {number} [o.parTranche]
 * @param {{ url: string, jeton: string | null, fetch: typeof fetch }} [o.hub] où signaler
 *   chaque nuit ; sans jeton, rien ne part
 * @param {(m: string) => void} [o.journal]
 */
export function creerCollecteNocturne({
  db,
  collecte,
  essayerSansSource = null,
  maintenant,
  heure = '03:30',
  fin = '07:00',
  maxParNuit = MAX_PAR_NUIT,
  parTranche = PAR_TRANCHE,
  hub,
  journal = () => {},
}) {
  let enCours = null;
  const signal = creerSignalHub({ url: hub?.url ?? '', jeton: hub?.jeton ?? null, fetch: hub?.fetch, journal });

  /** Vrai si c'est l'heure d'une nuit pas encore faite ; la note alors comme faite. */
  function prendreLaNuit() {
    const ici = aParis(maintenant());
    if (ici.heure < heure || ici.heure >= fin) return false;
    const faite = db.prepare('SELECT jour FROM taches WHERE nom = ?').get(NOM)?.jour;
    if (faite === ici.jour) return false;
    // Notée avant de commencer : une panne au milieu ne la relance pas, la
    // nuit suivante reprend où celle-ci s'est arrêtée.
    db.prepare(
      'INSERT INTO taches (nom, jour, bilan) VALUES (?, ?, NULL) ON CONFLICT (nom) DO UPDATE SET jour = excluded.jour, bilan = NULL',
    ).run(NOM, ici.jour);
    return true;
  }

  async function nuit({ aLaMain }) {
    if (!aLaMain && !prendreLaNuit()) return null;
    await signal.debut(TACHE_HUB);
    let bilan;
    try {
      bilan = await tranches();
    } catch (e) {
      const message = `Collecte de la nuit en échec : ${sansCle(e?.message ?? String(e))}`;
      journal(message);
      await signal.fin(TACHE_HUB, 2, message);
      return null;
    }
    if (!aLaMain) db.prepare('UPDATE taches SET bilan = ? WHERE nom = ?').run(JSON.stringify(bilan), NOM);
    journal(
      `Collecte de la nuit : ${bilan.faites.length} requêtes, ${bilan.nouveaux} livres ajoutés à la réserve` +
        (bilan.restantes ? `, ${bilan.restantes} pour les nuits suivantes` : '') +
        (bilan.arret ? ` ; arrêtée sur « ${bilan.arret.demande} » (${bilan.arret.sources.join(', ')})` : '') +
        '.',
    );
    await signal.fin(TACHE_HUB, bilan.arret ? 1 : 0, pourLeHub(bilan));
    return { ...bilan, essais: bilan.arret ? null : await essais() };
  }

  /** Le nouvel essai des livres sans source ; un échec n'est que noté au journal. */
  async function essais() {
    if (!essayerSansSource) return null;
    try {
      const bilan = await essayerSansSource();
      if (bilan.essayes) journal(`Livres sans source : ${bilan.essayes} recherchés à nouveau, ${bilan.retrouves} retrouvés.`);
      return bilan;
    } catch (e) {
      journal(`Livres sans source : nouvel essai en échec : ${sansCle(e?.message ?? String(e))}`);
      return null;
    }
  }

  async function tranches() {
    const bilan = { faites: [], nouveaux: 0, restantes: 0, arret: null };
    while (bilan.faites.length < maxParNuit) {
      const tranche = await collecte({ max: Math.min(parTranche, maxParNuit - bilan.faites.length) });
      bilan.faites.push(...tranche.faites);
      bilan.nouveaux += tranche.nouveaux;
      bilan.restantes = tranche.restantes;
      bilan.arret = tranche.arret;
      if (tranche.arret || !tranche.restantes || !tranche.faites.length) break;
    }
    return bilan;
  }

  return {
    /**
     * Lance la collecte de la nuit si c'est l'heure et qu'elle n'a pas déjà
     * eu lieu (ou tout de suite avec `aLaMain`). Rend son bilan, ou null s'il
     * n'y avait rien à faire. Ne lève jamais : une erreur est notée au journal.
     * @param {{ aLaMain?: boolean }} [options]
     */
    passer({ aLaMain = false } = {}) {
      enCours ??= nuit({ aLaMain })
        .catch((e) => {
          journal(`Collecte de la nuit en échec : ${e?.message ?? e}`);
          return null;
        })
        .finally(() => {
          enCours = null;
        });
      return enCours;
    },
  };
}

/** Le bilan envoyé au Hub : des nombres et les sources en panne, jamais les requêtes (les auteurs lus). */
function pourLeHub({ faites, nouveaux, restantes, arret }) {
  const n = faites.length;
  return (
    `Collecte de la nuit : ${n} ${n > 1 ? 'requêtes' : 'requête'}, ${nouveaux} livres ajoutés à la réserve` +
    (restantes ? `, ${restantes} pour les nuits suivantes` : '') +
    (arret ? ` ; arrêtée par une source en erreur (${arret.sources.join(', ')})` : '') +
    '.\n'
  );
}

/** Une clé dans une adresse (Google Books) ne part jamais dans un message. */
const sansCle = (texte) => texte.replace(/([?&](?:key|token)=)[^&\s]+/gi, '$1…');
