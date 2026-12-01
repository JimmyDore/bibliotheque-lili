// Service worker de la bibliothèque de Lili : l'app s'ouvre même sans réseau,
// et Lili y relit ses listes et ses fiches telles qu'elle les a vues la
// dernière fois.
//
// Le serveur fait précéder ce fichier de self.LILI = { version, fichiers }
// (serveur/sw.mjs) : la liste de l'interface (pages, scripts, styles, polices,
// icônes) et une empreinte de son contenu.
//
// - Interface : le réseau d'abord, avec un délai ; passé ce délai ou hors
//   connexion, la copie en cache. Tout est mis en cache à l'installation.
// - API, lecture (GET) : le réseau d'abord, avec un délai ; la dernière
//   réponse réussie de chaque adresse est gardée. Une réponse tirée du cache
//   porte l'en-tête `x-lili-hors-ligne`, que app/etat.js lit pour passer
//   l'app en mode consultation (app/hors-ligne.js).
// - Couvertures : le cache d'abord, gardées d'une version à l'autre.
// - Les actions (PUT, POST, DELETE) et /c/ ne passent jamais par le cache.
// - Session refusée (401) : la réponse du serveur passe telle quelle, et les
//   données gardées sont oubliées.
const { version: VERSION, fichiers: FICHIERS } = self.LILI;
const CACHE_INTERFACE = `lili-interface-${VERSION}`;
const CACHE_API = 'lili-api';
const CACHE_COUVERTURES = 'lili-couvertures';
const EN_CACHE = new Set(FICHIERS);
const ATTENTE_RESEAU_MS = 3500;
const ENTETE_HORS_LIGNE = 'x-lili-hors-ligne';
const COUVERTURE = /^\/api\/livres\/[^/]+\/couverture$/;

self.addEventListener('install', (evenement) => {
  evenement.waitUntil(
    caches
      .open(CACHE_INTERFACE)
      // cache: 'reload' : jamais le cache HTTP, qui pourrait rendre un fichier d'une autre version.
      .then((cache) => cache.addAll(FICHIERS.map((chemin) => new Request(chemin, { cache: 'reload', credentials: 'same-origin' }))))
      // L'interface vient du réseau d'abord : rien à protéger, la nouvelle version prend la main tout de suite.
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (evenement) => {
  evenement.waitUntil(
    (async () => {
      for (const nom of await caches.keys()) {
        if (nom.startsWith('lili-interface-') && nom !== CACHE_INTERFACE) await caches.delete(nom);
      }
      await self.clients.claim();
    })(),
  );
});

self.addEventListener('fetch', (evenement) => {
  const requete = evenement.request;
  if (requete.method !== 'GET') return;
  const url = new URL(requete.url);
  if (url.origin !== self.location.origin || url.pathname.startsWith('/c/')) return;
  if (COUVERTURE.test(url.pathname)) {
    evenement.respondWith(couverture(evenement));
  } else if (url.pathname.startsWith('/api/')) {
    evenement.respondWith(reseauDabord(evenement, { cache: CACHE_API, cle: url.href, marquer: true }));
  } else {
    const chemin = url.pathname === '/' ? '/index.html' : url.pathname;
    if (requete.mode !== 'navigate' && !EN_CACHE.has(chemin)) return;
    evenement.respondWith(reseauDabord(evenement, { cache: CACHE_INTERFACE, cle: chemin, marquer: false }));
  }
});

const delai = (ms) => new Promise((_, rejeter) => setTimeout(() => rejeter(new Error('réseau trop lent')), ms));

// Le réseau, gardé en cache s'il répond bien ; sinon (hors connexion, ou
// au-delà du délai) la dernière copie gardée. Sans copie, on attend le réseau.
async function reseauDabord(evenement, { cache, cle, marquer }) {
  const reseau = fetch(evenement.request).then(async (reponse) => {
    if (reponse.status === 401) await oublier();
    else if (reponse.ok && !reponse.redirected) await (await caches.open(cache)).put(cle, reponse.clone());
    return reponse;
  });
  evenement.waitUntil(reseau.catch(() => {}));
  try {
    return await Promise.race([reseau, delai(ATTENTE_RESEAU_MS)]);
  } catch {
    const copie = (await (await caches.open(cache)).match(cle)) ?? (marquer ? undefined : await caches.match(cle));
    if (!copie) return reseau;
    return marquer ? marquee(copie) : copie;
  }
}

// Une copie de réponse d'API, marquée comme tirée du cache.
async function marquee(reponse) {
  const entetes = new Headers(reponse.headers);
  entetes.set(ENTETE_HORS_LIGNE, '1');
  return new Response(await reponse.blob(), { status: reponse.status, statusText: reponse.statusText, headers: entetes });
}

async function couverture(evenement) {
  const cache = await caches.open(CACHE_COUVERTURES);
  const copie = await cache.match(evenement.request);
  if (copie) return copie;
  const reponse = await fetch(evenement.request);
  if (reponse.ok) evenement.waitUntil(cache.put(evenement.request, reponse.clone()));
  return reponse;
}

// Session refusée : rien de ce compte ne reste sur le téléphone.
async function oublier() {
  await caches.delete(CACHE_API);
  await caches.delete(CACHE_COUVERTURES);
}
