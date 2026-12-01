// Banc de test partagé : le serveur démarré en mémoire, avec une base SQLite
// neuve, une horloge réglable et un `fetch` injecté. Aucun port ouvert :
// app.request() rend une vraie Response.
import { ouvrirBase } from './base.mjs';
import { creerApp } from './app.mjs';
import { creerCompte } from './comptes.mjs';

export const SECRET_TEST = 'secret-de-test';

/**
 * @param {object} [options]
 * @param {string} [options.le] date ISO de départ de l'horloge
 * @param {typeof fetch} [options.fetch] faux fetch ; par défaut, tout appel sortant échoue
 * @param {object} [options.app] autres options passées telles quelles à creerApp
 */
export function banc({ le = '2026-12-12T09:00:00Z', fetch, app: autres = {} } = {}) {
  const db = ouvrirBase(':memory:');
  const horloge = { t: Date.parse(le) };
  const maintenant = () => new Date(horloge.t);
  const appelsFetch = [];
  const fauxFetch =
    fetch ??
    (async (url) => {
      appelsFetch.push(String(url));
      throw new Error(`Appel réseau inattendu dans un test : ${url}`);
    });
  // Les pauses entre appels aux sources avancent l'horloge au lieu d'attendre.
  const attendre = async (ms) => {
    horloge.t += ms;
  };
  const journal = [];
  const app = creerApp({ db, secretSession: SECRET_TEST, maintenant, fetch: fauxFetch, attendre, journal: (m) => journal.push(m), ...autres });

  let ipSuivante = 0;
  /** Requête HTTP ; chaque appel prend une IP neuve, sauf si `ip` est donnée. */
  const requete = (chemin, { cookie, ip, accept = 'text/html', corps, headers, ...init } = {}) =>
    app.request(chemin, {
      ...init,
      ...(corps !== undefined ? { body: JSON.stringify(corps) } : {}),
      headers: {
        accept,
        'x-forwarded-for': ip ?? `203.0.113.${(ipSuivante++ % 250) + 1}`,
        ...(corps !== undefined ? { 'content-type': 'application/json' } : {}),
        ...(cookie ? { cookie } : {}),
        ...headers,
      },
    });

  /** Se connecte par la vraie route /c/<code> ; rend « nom=valeur » du cookie. */
  const connecter = async (code) => {
    const res = await requete(`/c/${code}`);
    const cookie = res.headers.get('set-cookie');
    if (!cookie) throw new Error(`Connexion refusée (${res.status})`);
    return cookie.split(';')[0];
  };

  return {
    app,
    db,
    maintenant,
    appelsFetch,
    /** Incidents notés par les tâches de fond. */
    journal,
    /** Attend la fin des tâches de fond (enrichissement par Haiku). */
    tachesDeFond: () => app.tachesDeFond(),
    regler: (iso) => {
      horloge.t = Date.parse(iso);
    },
    avancer: (ms) => {
      horloge.t += ms;
    },
    requete,
    connecter,
    /** Crée un compte : { id, code } avec le code en clair. */
    creerCompte: (prenom = 'Lili') => creerCompte(db, { prenom, maintenant }),
    /** Crée un compte et s'y connecte : { id, code, cookie }. */
    async compteConnecte(prenom = 'Lili') {
      const compte = creerCompte(db, { prenom, maintenant });
      return { ...compte, cookie: await connecter(compte.code) };
    },
  };
}
