# La bibliothèque de Lili

Une web app pour suivre ses lectures : suggestions du jour, recherche, liste d'envies et livres déjà lus. On s'y connecte en scannant le QR code d'une carte cadeau.

## Commandes

Node 22.13 ou plus récent.

```sh
npm install
npm test                                   # toute la batterie (node --test)
node --disable-warning=ExperimentalWarning --test serveur/acces.test.mjs   # un seul fichier

# En local, sans HTTPS :
npm run compte -- creer <Prénom>           # affiche l'URL /c/<code>, une seule fois
npm run compte -- liste
npm run compte -- regenerer <id>           # nouveau code, l'ancien et ses cookies sont coupés
SESSION_SECRET=dev COOKIE_SECURE=false npm start   # http://localhost:8787

# Carte cadeau (Chrome et Poppler : brew install poppler) :
npm run carte                              # demande le code ou l'URL /c/<code>, sans l'afficher
pbpaste | npm run carte -- --sortie <dossier>
```

La carte sort par défaut dans `~/Documents/bibliotheque-lili-donnees/carte/`, jamais dans le repo : un PDF A6 recto-verso, une feuille A4 avec traits de coupe (imprimer en taille réelle, recto-verso bord long) et deux aperçus PNG. Le QR code de chaque PDF est relu après coup ; s'il ne redonne pas l'URL, la commande échoue.

Variables : `SESSION_SECRET` (obligatoire), `DATA_DIR` (défaut `./donnees`, ignoré par Git), `APP_URL` (base des liens affichés par `compte`), `PORT`, `HOST`, `COOKIE_SECURE=false` en local seulement.

## Organisation

```
serveur/   Node + Hono + node:sqlite
  index.mjs      point d'entrée, seul lecteur de process.env
  app.mjs        creerApp(options) : fabrique l'app, sans entrée-sortie à l'import
  base.mjs       ouverture SQLite et schéma (CREATE TABLE IF NOT EXISTS)
  comptes.mjs    comptes à code secret (la base ne garde que le sha256)
  session.mjs    cookie signé (compte + version)
  limiteur.mjs   limite des échecs de connexion par IP
  compte.mjs     la commande `npm run compte`
  banc.mjs       banc de test partagé (serveur en mémoire)
  *.test.mjs     tests, à côté du code
app/       front en HTML, CSS et JS, sans build, servi tel quel
  theme.css      couleurs et polices, public
  style.css      l'app connectée
  polices/       Nunito et Fraunces (licence OFL), hébergées ici
outils/    commandes locales jamais déployées
  carte/         carte cadeau à imprimer (gabarit HTML pur + commande Chrome/pdftoppm)
```

### Ajouter des routes

`creerApp` reçoit ses dépendances par options : `db`, `secretSession`, `maintenant` (horloge), `fetch`, `cookieSecure`, `dossierApp`, plus toute autre clé (client Anthropic, configuration…) rangée dans `deps`. Un module de routes exporte `routesX(deps)`, rend un `new Hono()`, et se monte dans `app.mjs` par `app.route('/api/x', routesX(deps))`. Sous `/api/*`, le compte connecté est dans `c.get('compte')`, et sans cookie valide la réponse est un 401.

### Tests

Un seul seam : l'API HTTP, sur le serveur démarré en mémoire (`app.request`, aucun port ouvert). `banc()` dans `serveur/banc.mjs` fournit une base `:memory:` neuve, une horloge réglable (`regler`, `avancer`), un `fetch` injecté qui refuse par défaut tout appel réseau, et des aides `requete`, `creerCompte`, `connecter`, `compteConnecte`. Passer `banc({ fetch: monFaux, app: { autreDependance } })` pour rejouer des réponses enregistrées.

## Confidentialité

Le dépôt est public. Les données de Lili (liste de livres, base, codes d'accès) et les secrets ne sont jamais commités.
