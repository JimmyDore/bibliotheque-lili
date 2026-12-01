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

const NOM = 'collecte-nocturne';
// Au plus 300 requêtes par nuit : chacune coûte au plus un appel à Google
// Books, ce qui laisse de la marge sous son quota de ~1 000 par jour pour les
// recherches de la journée. Apple (20 par minute) est tenu par sa file d'attente.
const MAX_PAR_NUIT = 300;
const PAR_TRANCHE = 20;

const FORMAT_PARIS = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Europe/Paris',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

/** Le jour (AAAA-MM-JJ) et l'heure (HH:MM) à Paris. */
export function aParis(instant) {
  const p = {};
  for (const { type, value } of FORMAT_PARIS.formatToParts(instant)) p[type] = value;
  return { jour: `${p.year}-${p.month}-${p.day}`, heure: `${p.hour}:${p.minute}` };
}

/**
 * @param {object} o
 * @param {import('node:sqlite').DatabaseSync} o.db
 * @param {(options: object) => Promise<{ faites: string[], nouveaux: number, restantes: number, arret: object | null }>} o.collecte
 *   une tranche de collecte (app.collecte)
 * @param {() => Date} o.maintenant
 * @param {string} [o.heure] début de la nuit de collecte, heure de Paris (HH:MM)
 * @param {string} [o.fin] passé cette heure, une nuit manquée n'est plus rattrapée
 * @param {number} [o.maxParNuit]
 * @param {number} [o.parTranche]
 * @param {(m: string) => void} [o.journal]
 */
export function creerCollecteNocturne({
  db,
  collecte,
  maintenant,
  heure = '03:30',
  fin = '07:00',
  maxParNuit = MAX_PAR_NUIT,
  parTranche = PAR_TRANCHE,
  journal = () => {},
}) {
  let enCours = null;

  async function nuit() {
    const ici = aParis(maintenant());
    if (ici.heure < heure || ici.heure >= fin) return null;
    const faite = db.prepare('SELECT jour FROM taches WHERE nom = ?').get(NOM)?.jour;
    if (faite === ici.jour) return null;
    // Notée avant de commencer : une panne au milieu ne la relance pas, la
    // nuit suivante reprend où celle-ci s'est arrêtée.
    db.prepare(
      'INSERT INTO taches (nom, jour, bilan) VALUES (?, ?, NULL) ON CONFLICT (nom) DO UPDATE SET jour = excluded.jour, bilan = NULL',
    ).run(NOM, ici.jour);

    const bilan = { faites: [], nouveaux: 0, restantes: 0, arret: null };
    while (bilan.faites.length < maxParNuit) {
      const tranche = await collecte({ max: Math.min(parTranche, maxParNuit - bilan.faites.length) });
      bilan.faites.push(...tranche.faites);
      bilan.nouveaux += tranche.nouveaux;
      bilan.restantes = tranche.restantes;
      bilan.arret = tranche.arret;
      if (tranche.arret || !tranche.restantes || !tranche.faites.length) break;
    }
    db.prepare('UPDATE taches SET bilan = ? WHERE nom = ?').run(JSON.stringify(bilan), NOM);
    journal(
      `Collecte de la nuit : ${bilan.faites.length} requêtes, ${bilan.nouveaux} livres ajoutés à la réserve` +
        (bilan.restantes ? `, ${bilan.restantes} pour les nuits suivantes` : '') +
        (bilan.arret ? ` ; arrêtée sur « ${bilan.arret.demande} » (${bilan.arret.sources.join(', ')})` : '') +
        '.',
    );
    return bilan;
  }

  return {
    /**
     * Lance la collecte de la nuit si c'est l'heure et qu'elle n'a pas déjà
     * eu lieu. Rend son bilan, ou null s'il n'y avait rien à faire. Ne lève
     * jamais : une erreur est notée au journal.
     */
    passer() {
      enCours ??= nuit()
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
