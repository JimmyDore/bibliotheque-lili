// Signal au Hub de Jimmy (hub.jimmydore.fr), comme `hub-run` pour les crons
// du serveur : POST /api/ping/<tâche>/start, puis /api/ping/<tâche>/<code de
// sortie> avec un bilan court en corps. Le Hub alerte si le code n'est pas 0,
// et sa tâche `late-crons` si la nuit ne se montre pas.
//
//   const hub = creerSignalHub({ url, jeton, fetch, journal });
//   await hub.debut('library-collecte');
//   await hub.fin('library-collecte', 0, 'Collecte de la nuit : …');
//
// Sans jeton, rien ne part. Un ping qui échoue ne lève jamais : il est noté une
// seule fois au journal, et ce qu'on signalait continue.

/** Le Hub de Jimmy. */
export const URL_HUB = 'https://hub.jimmydore.fr';

const DELAI_MS = 10_000;
const ESSAIS_FIN = 2; // le ping de fin est retenté une fois : sans lui, le Hub croit à un échec

/**
 * @param {object} o
 * @param {string} o.url adresse du Hub
 * @param {string | null} o.jeton jeton de ping (HUB_PING_TOKEN) ; sans lui, aucun ping
 * @param {typeof fetch} o.fetch
 * @param {(m: string) => void} [o.journal]
 * @param {number} [o.delaiMs] délai de chaque ping
 */
export function creerSignalHub({ url, jeton, fetch, journal = () => {}, delaiMs = DELAI_MS }) {
  let signale = false;
  const noter = (m) => {
    if (signale) return;
    signale = true;
    journal(m);
  };

  async function ping(tache, suffixe, corps, essais) {
    if (!jeton) return;
    let raison;
    for (let i = 0; i < essais; i++) {
      try {
        const res = await fetch(`${url.replace(/\/+$/, '')}/api/ping/${tache}/${suffixe}`, {
          method: 'POST',
          headers: { authorization: `Bearer ${jeton}`, 'content-type': 'text/plain; charset=utf-8' },
          body: corps,
          redirect: 'manual',
          signal: AbortSignal.timeout(delaiMs),
        });
        await res.body?.cancel();
        if (res.ok) return;
        raison = `HTTP ${res.status}`;
        if (res.status < 500) break; // 401, 404 : retenter n'y changera rien
      } catch (e) {
        raison = e?.name === 'TimeoutError' ? `pas de réponse en ${delaiMs / 1000} s` : (e?.message ?? String(e));
      }
    }
    noter(`Ping au Hub (${tache}/${suffixe}) en échec : ${raison}. La tâche continue.`);
  }

  return {
    /** Le début d'une tâche. Ne lève jamais. Un échec est noté une fois par passage. */
    debut(tache) {
      signale = false;
      return ping(tache, 'start', '', 1);
    },
    /** La fin d'une tâche, avec son code (0 : réussie) et un bilan court. Ne lève jamais. */
    fin: (tache, code, bilan = '') => ping(tache, String(code), bilan, ESSAIS_FIN),
  };
}
