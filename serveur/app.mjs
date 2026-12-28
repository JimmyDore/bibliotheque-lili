// Serveur HTTP de la bibliothèque de Lili : comptes à code secret, cookie
// signé, fichiers de app/ servis seulement aux comptes connectés, rien
// d'indexable.
//
// Pour ajouter des routes d'API : écrire un module qui exporte
// `routesX(deps)` et rend un `new Hono()`, puis le monter plus bas avec
// `app.route('/api/x', routesX(deps))`. `deps` porte la base, l'horloge, le
// fetch et toute dépendance injectée (client Anthropic, configuration…).
// Le compte connecté est dans `c.get('compte')`.
import { Hono } from 'hono';
import { getCookie } from 'hono/cookie';
import { readFile, stat } from 'node:fs/promises';
import { join, extname, posix } from 'node:path';
import { fileURLToPath } from 'node:url';
import { compteParCode, compteParId } from './comptes.mjs';
import { creerJeton, lireJeton } from './session.mjs';
import { creerLimiteurEchecs } from './limiteur.mjs';
import { creerCatalogue } from './catalogue/index.mjs';
import { routesChercher, routesLivres } from './routes-livres.mjs';
import { routesListe } from './routes-liste.mjs';
import { routesLus } from './routes-lus.mjs';
import { routesImport } from './routes-import.mjs';
import { routesLiseuse } from './routes-liseuse.mjs';
import { routesNouveautes, routesSuivis } from './routes-nouveautes.mjs';
import { routesMesAuteurs } from './routes-mes-auteurs.mjs';
import { creerEnrichisseur } from './enrichissement.mjs';
import { creerCollecte, FAMILLES } from './collecte.mjs';
import { creerCollecteNocturne } from './collecte-nocturne.mjs';
import { essayerSansSource } from './nouvel-essai.mjs';
import { URL_HUB } from './signal-hub.mjs';
import { routesSuggestions } from './routes-suggestions.mjs';
import { scriptServiceWorker } from './sw.mjs';

export const DOSSIER_APP = fileURLToPath(new URL('../app/', import.meta.url));
const NOM_COOKIE = 'lili';
// Chrome plafonne la durée d'un cookie à 400 jours. Le cookie est redéposé à
// chaque page servie, ce qui repousse l'échéance tant que Lili ouvre l'app.
const DUREE_COOKIE_S = 400 * 24 * 3600;
// /c/ : de quoi rescanner une carte abîmée, pas de quoi deviner un code.
const MAX_ECHECS_CONNEXION = 10;
const FENETRE_ECHECS_MS = 15 * 60 * 1000;

// Servis sans cookie : l'accueil doux et de quoi l'afficher, plus le manifeste
// et les icônes, que Chrome demande sans cookie. Rien de l'app.
const PUBLICS = new Set(['/theme.css', '/chat.svg', '/manifest.webmanifest']);
const PREFIXES_PUBLICS = ['/polices/', '/icones/'];
const PAGE_ACCUEIL = '/scanne.html';
const PAGE_LIEN_INVALIDE = '/lien-invalide.html';
// La page à remplir une fois : aucun onglet n'y mène, seulement son lien.
const MES_AUTEURS = '/mes-auteurs';

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8',
  '.woff2': 'font/woff2',
};
const EXTENSIONS_SERVIES = new Set(Object.keys(TYPES));

/**
 * Fabrique l'app Hono. Aucune entrée-sortie à l'import : tout arrive par options.
 * @param {object} options
 * @param {import('node:sqlite').DatabaseSync} options.db base ouverte par ouvrirBase
 * @param {string} options.secretSession clé de signature des cookies (SESSION_SECRET)
 * @param {() => Date} [options.maintenant] horloge
 * @param {typeof fetch} [options.fetch] pour tout appel sortant aux sources
 * @param {boolean} [options.cookieSecure] false seulement en local sans HTTPS
 * @param {string} [options.dossierApp] dossier des fichiers servis
 * @param {(ms: number) => Promise<void>} [options.attendre] pause entre deux appels aux sources
 * @param {string} [options.cleGoogle] clé Google Books ; sans elle, Google n'est pas appelé
 * @param {number} [options.quotaGoogle] appels à Google Books sur 24 h (défaut 1 000)
 * @param {object} [options.catalogue] module catalogue déjà construit (sinon créé ici)
 * @param {Function} [options.claude] lanceur de `claude -p` (claude-cli.mjs) ; sans lui, Haiku n'est pas appelé
 * @param {(message: string) => void} [options.journal] où noter les incidents des tâches de fond
 * @param {string} [options.heureCollecte] heure de Paris (HH:MM) de la collecte nocturne
 * @param {string} [options.urlHub] adresse du Hub de Jimmy, prévenu de chaque collecte nocturne
 * @param {string | null} [options.jetonHub] jeton de ping du Hub (HUB_PING_TOKEN) ; sans lui, aucun ping
 * @param {number} [options.haikuParallele] appels à Haiku menés de front (1 par défaut)
 * @param {string} [options.dossierMesAuteurs] livres préparés pour la page « Mes auteurs », un dossier par compte
 * @param {string[]} [options.famillesCollecte] noms des familles de requêtes de la collecte (toutes par défaut)
 * @param {object} [options.autres] toute autre option (config…)
 *   est transmise telle quelle aux modules de routes dans `deps`
 */
export function creerApp({
  db,
  secretSession,
  maintenant = () => new Date(),
  fetch = globalThis.fetch,
  cookieSecure = true,
  dossierApp = DOSSIER_APP,
  attendre,
  cleGoogle = null,
  quotaGoogle,
  catalogue,
  claude = null,
  journal = (m) => console.warn(m),
  heureCollecte = '03:30',
  urlHub = URL_HUB,
  jetonHub = null,
  famillesCollecte,
  haikuParallele = 1,
  ...autres
}) {
  if (!db) throw new Error('db est obligatoire');
  if (!secretSession) throw new Error('SESSION_SECRET est obligatoire');
  // Dépendances transmises aux modules de routes (voir l'en-tête du fichier).
  // Le catalogue est unique pour l'app : ses files d'attente espacent les appels.
  const deps = {
    db,
    maintenant,
    fetch,
    catalogue: catalogue ?? creerCatalogue({ fetch, maintenant, attendre, cleGoogle, quotaGoogle }),
    // Classement et résumé réécrit par Haiku, en tâche de fond.
    enrichisseur: creerEnrichisseur({ db, maintenant, claude, journal, parallele: haikuParallele }),
    ...autres,
  };
  // Collecte de la réserve des suggestions (serveur/collecte.mjs).
  const familles = famillesCollecte ? FAMILLES.filter((f) => famillesCollecte.includes(f.nom)) : FAMILLES;
  deps.collecte = creerCollecte({ db, catalogue: deps.catalogue, enrichisseur: deps.enrichisseur, maintenant, journal, familles });
  const app = new Hono();
  // Les tests et les commandes attendent la fin des tâches de fond.
  app.tachesDeFond = () => deps.enrichisseur.fini();
  // Repasse à Haiku ce que l'ancienne consigne a classé, parmi les livres qui servent.
  app.reclasser = () =>
    deps.enrichisseur.planifier(
      db.prepare('SELECT livre_id FROM lectures UNION SELECT livre_id FROM envies UNION SELECT livre_id FROM reserve WHERE livre_id NOT IN (SELECT livre_id FROM classements WHERE jeunesse = 1)').all().map((l) => l.livre_id),
    );
  // Déclencheur de la collecte : la commande `npm run collecte`, les tests,
  // et la collecte nocturne. Rend le bilan de la tranche.
  app.collecte = (options) => deps.collecte.lancer(options);
  // Collecte nocturne (serveur/collecte-nocturne.mjs) : serveur/index.mjs
  // appelle `passer()` chaque minute ; l'app ne démarre aucune minuterie.
  app.collecteNocturne = creerCollecteNocturne({
    db,
    collecte: app.collecte,
    essayerSansSource: () => essayerSansSource(deps),
    maintenant,
    heure: heureCollecte,
    hub: { url: urlHub, jeton: jetonHub, fetch },
    journal,
  });
  const echecsConnexion = creerLimiteurEchecs({
    max: MAX_ECHECS_CONNEXION,
    fenetreMs: FENETRE_ECHECS_MS,
    horloge: () => maintenant().getTime(),
  });

  app.use('*', async (c, next) => {
    await next();
    c.res.headers.set('X-Robots-Tag', 'noindex, nofollow');
    c.res.headers.set('Referrer-Policy', 'no-referrer');
    c.res.headers.set('X-Content-Type-Options', 'nosniff');
  });

  // Caddy ajoute l'IP du client en dernier dans X-Forwarded-For.
  const ipDe = (c) => c.req.header('x-forwarded-for')?.split(',').pop().trim() || 'local';

  const deposerCookie = (c, compte) => {
    const attributs = [`Max-Age=${DUREE_COOKIE_S}`, 'Path=/', 'HttpOnly', 'SameSite=Lax'];
    if (cookieSecure) attributs.push('Secure');
    c.header('Set-Cookie', `${NOM_COOKIE}=${creerJeton(compte, secretSession)}; ${attributs.join('; ')}`, { append: true });
  };

  // Le compte du cookie, si la signature est bonne et la version à jour.
  const compteConnecte = (c) => {
    const jeton = lireJeton(getCookie(c, NOM_COOKIE), secretSession);
    if (!jeton) return null;
    const compte = compteParId(db, jeton.id);
    return compte && compte.version === jeton.version ? compte : null;
  };

  app.on(['GET', 'HEAD'], '/health', (c) => c.json({ ok: true }));

  app.get('/robots.txt', (c) => c.text('User-agent: *\nDisallow: /\n'));

  // URL du QR code. La redirection retire le code de la barre d'adresse et de
  // l'historique.
  const connecterPuisAller = (destination) => async (c) => {
    const ip = ipDe(c);
    if (echecsConnexion.bloque(ip)) return c.text('Trop d’essais, réessaie dans un quart d’heure.', 429);
    const compte = compteParCode(db, c.req.param('code'));
    if (!compte) {
      echecsConnexion.noterEchec(ip);
      return servirFichier(c, dossierApp, PAGE_LIEN_INVALIDE, 404);
    }
    deposerCookie(c, compte);
    return c.redirect(destination, 302);
  };
  app.get('/c/:code', connecterPuisAller('/'));
  // Le même lien personnel, qui ouvre « Mes auteurs », sur n'importe quel ordinateur.
  app.get(`/c/:code${MES_AUTEURS}`, connecterPuisAller(MES_AUTEURS));

  app.use('/api/*', async (c, next) => {
    const compte = compteConnecte(c);
    if (!compte) return c.json({ erreur: 'Connexion requise' }, 401);
    c.set('compte', compte);
    await next();
  });

  app.get('/api/moi', (c) => {
    const { id, prenom } = c.get('compte');
    return c.json({ id, prenom });
  });

  app.route('/api/chercher', routesChercher(deps));
  app.route('/api/livres', routesLivres(deps));
  app.route('/api/liste', routesListe(deps));
  app.route('/api/lus', routesLus(deps));
  app.route('/api/suggestions', routesSuggestions(deps));
  app.route('/api/import', routesImport(deps));
  app.route('/api/liseuse', routesLiseuse(deps));
  app.route('/api/nouveautes', routesNouveautes(deps));
  app.route('/api/suivis', routesSuivis(deps));
  app.route('/api/mes-auteurs', routesMesAuteurs(deps));

  app.all('/api/*', (c) => c.json({ erreur: 'Introuvable' }, 404));

  // Service worker : réservé au compte connecté, précédé de sa version et de
  // la liste de l'interface à mettre en cache (serveur/sw.mjs).
  app.get('/sw.js', async (c) => {
    if (!compteConnecte(c)) return c.text('Connexion requise', 401);
    const script = await scriptServiceWorker(dossierApp, EXTENSIONS_SERVIES);
    return c.body(script, 200, { 'Content-Type': TYPES['.js'], 'Cache-Control': 'no-cache' });
  });

  app.on(['GET', 'HEAD'], '*', async (c) => {
    const chemin = resoudreChemin(c.req.path);
    if (!chemin) return c.text('Introuvable', 404);
    if (PUBLICS.has(chemin) || PREFIXES_PUBLICS.some((p) => chemin.startsWith(p))) {
      return servirFichier(c, dossierApp, chemin);
    }
    const compte = compteConnecte(c);
    if (!compte) {
      const navigation = (c.req.header('accept') ?? '').includes('text/html');
      return navigation ? servirFichier(c, dossierApp, PAGE_ACCUEIL, 401) : c.text('Connexion requise', 401);
    }
    if (chemin.endsWith('.html')) deposerCookie(c, compte);
    return servirFichier(c, dossierApp, chemin);
  });

  return app;
}

// Décode le chemin une seule fois, AVANT le contrôle d'accès : sinon
// /polices/..%2fapp.js passerait pour une police. Rend null pour tout chemin
// douteux (échappement invalide, .., antislash, octet nul).
function resoudreChemin(brut) {
  let decode;
  try {
    decode = decodeURIComponent(brut);
  } catch {
    return null;
  }
  if (decode.includes('\\') || decode.includes('\0')) return null;
  if (decode.split('/').includes('..')) return null;
  const chemin = posix.normalize(decode);
  if (chemin === MES_AUTEURS) return `${MES_AUTEURS}.html`;
  return chemin === '/' ? '/index.html' : chemin;
}

// `chemin` vient de resoudreChemin (ou est une constante) : sans .., sous la racine.
async function servirFichier(c, dossier, chemin, statut = 200) {
  const type = TYPES[extname(chemin).toLowerCase()];
  if (!type) return c.text('Introuvable', 404);
  try {
    const infos = await stat(join(dossier, chemin));
    if (!infos.isFile()) return c.text('Introuvable', 404);
    const contenu = await readFile(join(dossier, chemin));
    // Noms de fichiers sans empreinte : toujours revalider.
    return c.body(contenu, statut, { 'Content-Type': type, 'Cache-Control': 'no-cache' });
  } catch {
    return c.text('Introuvable', 404);
  }
}
