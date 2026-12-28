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
npm run compte -- amorce <id> "Donna Leon" "M.C. Beaton"   # auteurs de départ d'un compte sans lectures
npm run compte -- reponses <id>            # réponses à la page « Mes auteurs », en JSON
npm run collecte                           # une tranche de collecte de la réserve (--max <n>, --forcer)
npm run compte -- importer-reponses <id>   # range ces réponses dans sa bibliothèque (--essai : bilan seul)
npm run collecte -- --reclasser            # Haiku reclasse les livres vus par une ancienne consigne
npm run collecte -- --nuit                 # le passage de la nuit tout de suite (300 requêtes au plus), signalé au Hub
SESSION_SECRET=dev COOKIE_SECURE=false npm start   # http://localhost:8787

# Carte cadeau (Chrome et Poppler : brew install poppler) :
npm run carte                              # demande le code ou l'URL /c/<code>, sans l'afficher
pbpaste | npm run carte -- --sortie <dossier>

# Import de la liseuse depuis les noms de fichiers Kindle (fichier hors du repo) :
npm run import -- ~/Documents/bibliotheque-lili-donnees/fichiers.txt                  # production
npm run import -- <fichier> --url http://localhost:8787                              # instance locale
npm run import -- <fichier> --garder-introuvables                                    # ne demande que les lignes douteuses
npm run import -- <fichier> --sans-revue                                             # aucune question : douteux et introuvables gardés comme inconnus
```

La carte sort par défaut dans `~/Documents/bibliotheque-lili-donnees/carte/`, jamais dans le repo : un PDF A6 recto-verso, une feuille A4 avec traits de coupe (imprimer en taille réelle, recto-verso bord long) et deux aperçus PNG. Le QR code de chaque PDF est relu après coup ; s'il ne redonne pas l'URL, la commande échoue.

L'import demande le code du compte (ou l'URL `/c/<code>`) sans l'afficher, ou le lit dans `CODE_COMPTE`. Une ligne par livre : nom de fichier, « Titre - Auteur » ou titre seul. Chaque livre trouvé à coup sûr est importé aussitôt ; à la fin, chaque ligne douteuse ou introuvable se règle par un numéro de candidat, `i` (garder comme livre inconnu), `c` (corriger en « Titre - Auteur ») ou `p` (passer). Les livres arrivent dans Ma liseuse, pas dans Déjà lus. La commande se relance sans risque : les lignes déjà importées sont sautées, les lignes passées ou dont une source n'a pas répondu sont reprises. Compter une vingtaine de minutes pour 450 livres (Apple : 20 appels par minute).

Variables : `SESSION_SECRET` (obligatoire), `DATA_DIR` (défaut `./donnees`, ignoré par Git), `APP_URL` (base des liens affichés par `compte`), `GOOGLE_BOOKS_KEY` (facultative : sans elle, la recherche se passe de Google Books), `CLAUDE_CODE_OAUTH_TOKEN` (facultatif : le jeton de l'abonnement Claude, créé par `claude setup-token`, pour Haiku par `claude -p` ; sans lui, les livres gardent le classement de secours et le résumé d'origine), `COLLECTE_HEURE` (heure de Paris de la collecte nocturne, défaut `03:30`), `HUB_PING_TOKEN` (facultatif : le jeton de ping du Hub, prévenu de chaque collecte nocturne ; `HUB_URL` pour une autre adresse), `PORT`, `HOST`, `COOKIE_SECURE=false` en local seulement.

## Production

https://library.jimmydore.fr, déployée à chaque push sur `main` (tests puis Docker sur le serveur Hetzner), base sauvegardée chaque nuit sur R2. Tout est décrit dans [`deploy/README.md`](deploy/README.md).

## Organisation

```
serveur/   Node + Hono + node:sqlite
  index.mjs      point d'entrée du serveur
  sauvegarde.mjs snapshot cohérent de la base (VACUUM INTO), lancé par deploy/backup.sh
  config.mjs     seul lecteur de process.env : lireConfig() pour les points d'entrée (index, compte, collecte-commande), URL_PRODUCTION
  paris.mjs      heure et jour de Paris (aParis, jourDe), pour le tirage et la collecte nocturne
  app.mjs        creerApp(options) : fabrique l'app, sans entrée-sortie à l'import
  base.mjs       ouverture SQLite et schéma (CREATE TABLE IF NOT EXISTS)
  comptes.mjs    comptes à code secret (la base ne garde que le sha256)
  session.mjs    cookie signé (compte + version)
  limiteur.mjs   limite des échecs de connexion par IP
  compte.mjs     la commande `npm run compte`
  catalogue/     le seul module qui parle aux sources (BnF SRU, Apple Books, Google Books)
  livres.mjs     catalogue partagé en base : livres, éditions, couvertures
  enrichissement.mjs  classement de secours puis Claude Haiku en tâche de fond
  haiku.mjs      appel à Haiku par `claude -p` (claude-haiku-5-5, sortie JSON par schéma)
  claude-cli.mjs lance `claude -p` sur l'abonnement : jeton dans l'environnement, HOME temporaire
  classement-secours.mjs  genre deviné par éditeur, collection, genres Apple/Google, mots-clés
  classements.mjs  table `classements` : genre, sous-genre, chats, ton, jeunesse, résumé réécrit
  routes-livres.mjs  /api/chercher et /api/livres/:id(/couverture)
  couverture-dessinee.mjs  couverture SVG d'un livre sans image
  envies.mjs     Ma liste : les envies d'un compte et leur statut
  etat-compte.mjs  état d'un livre pour le compte connecté, joint à chaque livre renvoyé
  routes-liste.mjs  /api/liste
  lectures.mjs   Déjà lus : les lectures d'un compte (avis, petit mot)
  liseuse.mjs, routes-liseuse.mjs  /api/liseuse : les livres téléchargés, pas lus
  routes-lus.mjs /api/lus
  reserve.mjs    réserve des suggestions, et les candidats d'un compte (exclusions)
  collecte.mjs   collecte de la réserve par familles de requêtes, par tranches
  collecte-nocturne.mjs  la collecte de chaque nuit, à heure fixe (heure de Paris)
  nouvel-essai.mjs  recherche à nouveau, la nuit, les livres importés sans source
  signal-hub.mjs le ping au Hub de Jimmy (début, puis code de sortie), comme hub-run
  collecte-commande.mjs  la commande `npm run collecte`
  profil.mjs     profil d'un compte : poids des auteurs, sous-genres, auteurs proches, amorce
  score.mjs      critères pondérés du score et raison du critère dominant
  tirage.mjs     tirage des suggestions du jour (diversité, une place sur dix, plafonds)
  reactions.mjs  « Ça me tente » et « Pas pour moi »
  routes-suggestions.mjs  /api/suggestions

  noms-de-fichiers.mjs  décodage des noms de fichiers Kindle (titre, auteur, série, tome)
  import.mjs     import d'une ligne : recherche, confiance, livre inconnu, liseuse
  routes-import.mjs  /api/import (appelées par la commande d'import)
  mes-auteurs.mjs, routes-mes-auteurs.mjs  /api/mes-auteurs : la page à remplir une fois
  enregistrements/  vraies réponses des sources, rejouées par les tests
  sw.mjs         sw.js servi précédé de sa version et de la liste de l'interface
  banc.mjs       banc de test partagé (serveur en mémoire)
  *.test.mjs     tests, à côté du code
app/       front en HTML, CSS et JS, sans build, servi tel quel
  theme.css      couleurs et polices, public
  style.css      l'app connectée
  rendu.js       icônes, boutons d'action, fond tiré d'une couverture
  polices/       Figtree (licence OFL), hébergée ici
  manifest.webmanifest, icones/  PWA, publics (Chrome les demande sans cookie)
  sw.js          service worker ; pwa.js l'enregistre
  hors-ligne.js  mode consultation hors connexion (data-action)
  installation.js  invite d'installation et guide illustré
outils/    commandes locales jamais déployées
  icones.mjs     icônes PNG depuis app/chat.svg (Chrome sans interface), à relancer si le chat change
  carte/         carte cadeau à imprimer (gabarit HTML pur + commande Chrome/pdftoppm)
  enregistrer-sources.mjs  enregistre les vraies réponses des sources pour les tests
  enregistrer-haiku.mjs    enregistre les vraies réponses de Claude Haiku pour les tests
  importer.mjs   la commande `npm run import` (ne parle qu'à l'API)
```

### Ajouter des routes

Dans `serveur/`, seul `config.mjs` lit `process.env` : une nouvelle variable s’ajoute à `lireConfig()`, et le point d’entrée la passe à `creerApp`. Les outils de `outils/` (enregistrements, icônes, import) lisent leurs propres variables. `creerApp` reçoit ses dépendances par options : `db`, `secretSession`, `maintenant` (horloge), `fetch`, `cookieSecure`, `dossierApp`, plus toute autre clé (client Anthropic, configuration…) rangée dans `deps`. Un module de routes exporte `routesX(deps)`, rend un `new Hono()`, et se monte dans `app.mjs` par `app.route('/api/x', routesX(deps))`. Sous `/api/*`, le compte connecté est dans `c.get('compte')`, et sans cookie valide la réponse est un 401.

### Catalogue (sources externes)

`creerCatalogue({ fetch, maintenant, attendre, cleGoogle })` dans `serveur/catalogue/index.mjs`. L'app en crée un seul (`deps.catalogue`) : ses files d'attente espacent les appels (BnF 500 ms, Apple 20 par minute, Google 200 ms), avec un User-Agent générique.

- `chercher(q)` : recherche libre (titre, auteur, série ou un peu de tout) ; Google Books seulement avec la clé et si BnF + Apple donnent moins de 8 livres (deux appels : les mots dans le titre, puis le texte tel que tapé, qui pardonne les accents oubliés et accepte titre et auteur ensemble).
- `chercherLivre({ titre, auteur })` : un livre précis ; un résultat n'est gardé que si le titre **et** l'auteur correspondent (pour l'import).
- `catalogueAuteur(auteur)` : tout ce que la BnF, Apple (et Google) connaissent d'un auteur, sans les homonymes approximatifs (pour la collecte et les séries).
- `parutions({ editeur, collections, depuis })`, `parMotDuTitre(mot, { depuis })` : les notices BnF d'un éditeur, d'une collection ou dont le titre porte un mot, créées ou modifiées depuis une date (pour la collecte).
- `rechercheApple(terme, { genres, motDuTitre })` : une recherche Apple filtrée sur ses genres (« Mystères cozy ») ou sur un mot du titre.
- `telechargerCouverture(urls)` : la première vraie image, ou `null`.

Apple ne donne pas la langue de ses livres : elle est devinée sur le titre et le résumé (`langueProbable`), et seuls les livres en français entrent dans la réserve.

Chacune rend `{ livres: [{ cle, editions, livre }], erreurs: ['apple', …] }`. `livre` est la fiche composée par `composerLivre(editions)` (titre, auteur, série, tome, année de première parution, résumé nettoyé et sa source, couvertures candidates). Les éditions écartées (audio, gros caractères, club, scolaire, BD, jeunesse) restent dans leur groupe pour le résumé ; disques, revues et autres langues sont retirés. `rangerLivres(db, livres, maintenant)` (serveur/livres.mjs) les range dans le catalogue partagé.

### Enrichissement par Claude Haiku

Chaque livre rangé par une recherche passe par `deps.enrichisseur.planifier(ids)` (à appeler aussi après tout autre `rangerLivres` : import, collecte). Le livre reçoit tout de suite un classement de secours, puis Haiku est appelé en tâche de fond, un livre à la fois ; la réponse HTTP n'attend jamais. Un livre déjà classé par Haiku sur le même résumé n'est pas renvoyé, sauf hors polar si la consigne a changé depuis (`VERSION_CONSIGNE`). Sans clé, ou si l'API échoue, refuse ou sort du schéma, le secours reste (l'échec est noté dans le journal).

Le classement est dans la table `classements` et se lit par `classementDuLivre(db, id)` (serveur/classements.mjs) : `{ genre, sousGenre, chats, ton, jeunesse, par, resume, resumeLu }`. `genre` ∈ `polar | feel-good | saga familiale | romance | autre`, `sousGenre` ∈ `SOUS_GENRES` (`polar régional`, `cosy`, `thriller`, `polar étranger`, `feel-good`, `saga familiale`, `romance`, `autre`), `ton` ∈ `léger | mixte | sombre`, `par` ∈ `haiku | secours`. Le résumé réécrit (2 ou 3 phrases, traduit si la source est en anglais) n'existe que si la source en donne un ; le résumé d'origine nettoyé reste dans `livres.resume`.

La fiche (`GET /api/livres/:id`) porte `resume` (réécrit, sinon d'origine), `resumeOrigine`, `resumeReecrit` et `classement`.

Côté HTTP : `GET /api/chercher?q=…` (les livres de sa bibliothèque qui correspondent, inconnus compris, sortent en tête : `deSaBibliotheque`), `?titre=…&auteur=…`, `?auteur=…` ; `GET /api/livres/:id` ; `GET /api/livres/:id/couverture` (téléchargée une fois et gardée en base, sinon dessinée).

Chaque livre renvoyé (recherche, fiche, Ma liste, Déjà lus) porte `etat`, l'état du compte connecté : `{ liste: { statut, ajoute_le } | null, lu: { avis, mot, ajoute_le } | null, liseuse: true | false, reaction: "tente" | "pas-pour-moi" | null }`. `avecEtat(db, compteId, livres)` (serveur/etat-compte.mjs) le calcule pour une liste de livres en une requête ; une nouvelle notion du compte s'y ajoute comme une clé de plus. Côté front, `texteEtat(etat)` (app/etat.js) le dit en mots (« Déjà lu ✓ · ❤️ », « Dans ma liste · trouvé »).

Ma liste : `GET /api/liste` (rangée par statut, « à chercher » d'abord, puis du plus récent au plus ancien) ; `PUT /api/liste/:id` ajoute le livre « à chercher » sans toucher au statut s'il y est déjà, ou change son statut avec `{ "statut": "a-chercher" | "telecharge" | "introuvable" }` ; « Téléchargé » pose le livre sur la liseuse, un autre statut l'en retire. `DELETE /api/liste/:id` le retire de la liste. PUT et DELETE rendent `{ id, etat }`.

Le front a quatre onglets : À découvrir, Nouveautés, Chercher et Mes livres, qui réunit trois rayons (`#liste`, `#lus`, `#liseuse`, app/app.js).

Déjà lus : une lecture a un avis (`aime`, `bof` ou `null` pour non noté), un petit mot et une date d'ajout.
- `GET /api/lus?q=…` : les lectures, de la plus récente à la plus ancienne (date d'ajout) ; `q` filtre sur titre, auteur et série, sans accents ni majuscules.
- `PUT /api/lus/:id` sans corps : « Je l'ai lu ». La lecture est créée sans doublon, et le livre quitte Ma liste et la liseuse. Avec `{ avis }` et/ou `{ mot }`, règle la lecture (créée au besoin) : `avis: null` retire l'avis, un mot vide l'efface, une clé absente n'est pas touchée.
- `DELETE /api/lus/:id` supprime la lecture ; `POST /api/lus/:id/pas-encore-lu` la retire et remet le livre dans Ma liste « téléchargé » (404 si le livre n'est pas lu).

Ma liseuse (serveur/liseuse.mjs, app/liseuse.js) : les livres téléchargés que l'import a trouvés sur la liseuse. Ils ne sont pas lus : ils ne pèsent pas dans le profil et ne sont pas suggérés, mais chaque livre dit « Déjà sur ta liseuse ».
- `GET /api/liseuse` : les livres, par auteur puis dans l'ordre des tomes ; l'écran les replie par auteur.
- `DELETE /api/liseuse/:id` : « Plus sur ma liseuse » ; dans Ma liste, le livre redevient « à chercher ». « Je l'ai lu » retire aussi le livre de la liseuse. Ajouté à Ma liste, un livre de la liseuse y arrive « téléchargé ».

Une base d'avant la liseuse est convertie à l'ouverture (`migrerLeTri`, serveur/base.mjs) : ses lectures « à trier », sans avis ni petit mot, passent sur la liseuse.

### À découvrir : réserve, score, tirage

La **collecte** (`creerCollecte`, serveur/collecte.mjs) remplit la table `reserve`. Elle parcourt des familles de requêtes (`FAMILLES`), dans l'ordre ; chacune rend ses demandes par priorité, `{ cle, libelle, chercher(catalogue, { depuis }) }` :
- `auteurs-lus` : `catalogueAuteur` de chaque auteur lu par un compte (les plus aimés puis les plus lus d'abord) ou suivi, et l'amorce des comptes sans lectures (la leur, sinon `AMORCE_PAR_DEFAUT`) ;
- `auteurs-voisins` : les auteurs reconnus (`VOISINS`, serveur/voisins.mjs) des genres qu'un compte dit aimer ;
- `auteurs-proches` : les collections et éditeurs des livres aimés, à la BnF (sans les éditeurs généralistes ni les collections qui ne sont que la série d'un auteur) ;
- `liste-blanche` : `LISTE_BLANCHE`, éditeurs et collections de polar régional, de polar et de feel-good, à la BnF ;
- `genres-apple` : `GENRES_APPLE`, « Mystères cozy » et « Détectives féminins » ;
- `chat` : le mot « chat » dans les titres, à la BnF et chez Apple (romans seulement).

Les requêtes BnF sont incrémentales : `depuis` est la veille de la dernière fois que la demande a été faite (six mois la première fois). `creerApp({ famillesCollecte: ['auteurs-lus'] })` restreint les familles (tests). Une tranche fait au plus `max` demandes (20 par défaut) ; une demande faite il y a moins de 7 jours attend (sauf `forcer`). Ce qui revient passe par `rangerLivres`, `enrichisseur.planifier` puis la réserve. Si une source échoue, la tranche s'arrête et la demande sera reprise. Le déclencheur est `app.collecte(options)`, qui rend un bilan `{ faites, nouveaux, restantes, arret }` ; la commande `npm run collecte` et les tests l'appellent.

La **collecte nocturne** (`app.collecteNocturne.passer()`, serveur/collecte-nocturne.mjs) enchaîne les tranches chaque nuit à `heureCollecte` (heure de Paris, été comme hiver), jusqu'à 300 requêtes, ce qui laisse de la marge sous le quota Google. Elle ne passe qu'une fois par nuit (la nuit faite est notée dans la table `taches`) et rattrape une nuit manquée au démarrage s'il fait encore nuit (avant 7 h). `serveur/index.mjs` l'appelle chaque minute ; `creerApp` ne démarre aucune minuterie, et les tests appellent `passer()` en réglant l'horloge. Chaque nuit est signalée au Hub (`library-collecte`, `serveur/signal-hub.mjs`) : un ping au début, puis 0 si elle est faite, 1 si une source l'arrête, 2 sur une exception ; un ping raté ne gêne jamais la collecte. `passer({ aLaMain: true })` (`npm run collecte -- --nuit`) lance le passage tout de suite, sans compter la nuit comme faite. La BnF ou Apple en panne arrête la nuit, et la suivante reprend où elle s’était arrêtée ; sans Google (pas de clé, panne ou quota sur 24 h atteint), la collecte continue avec la BnF et Apple.

Dans la réserve, l'année d'un livre est celle de sa première parution : un tome ne peut pas être paru après le tome suivant de sa série (les rééditions numériques d'Apple ne passent pas pour des nouveautés). Une **nouveauté** a paru dans les 18 derniers mois : la date de première parution est la plus ancienne de toutes les éditions, au jour près quand Apple ou Google la donnent (`infos.date`), au 1er janvier pour une année seule. Un livre connu par une édition de poche (Points, 10/18, Charleston poche, J’ai lu…) n’est une nouveauté que si une édition grand format le confirme.

Le **profil** (`profilDuCompte`, serveur/profil.mjs) vient des lectures : un auteur gagne 1 par livre aimé, 0,4 par livre non noté (la liseuse ne compte pas), perd 0,75 par « bof » ; « Ça me tente » ajoute 0,6, « Pas pour moi » retire 0,3 (l'affinité est `tanh` de cette somme). Les envies (0,2) et les auteurs suivis (0,1) comptent un peu. Les sous-genres sont répartis de la même façon, et un genre dit aimé (`gouts`, serveur/gouts.mjs) vaut le maximum. Les auteurs proches partagent une collection (ou un éditeur) avec un livre aimé.

Le **score** (serveur/score.mjs) somme les critères de `CRITERES` (tome suivant 0,30, auteur 0,25, proche 0,15, sous-genre 0,15, auteur reconnu 0,10, nouveauté 0,07, chats 0,05, popularité 0,03). La raison vient du critère qui pèse le plus et qui a quelque chose à dire. Un critère : `{ nom, poids, valeur(livre, profil, ctx), raison(livre, detail, ctx), plafond? }` ; `plafond` limite le nombre de livres que ce critère domine dans une série de 3.

Le **tirage** (serveur/tirage.mjs) enregistre chaque suggestion (`suggestions` : compte, jour de Paris, rang, livre, critère, raison). Exclus : livres lus, sur la liseuse, dans Ma liste, écartés par « Pas pour moi », inconnus (sans autre édition que celle du nom de fichier, `SQL_LIVRE_CONNU`), simples noms de série (« Une enquête du commissaire Dupin », `detecteurDeSeries` dans serveur/series.mjs), livres classés jeunesse. Les lectures jeunesse ne comptent pas non plus dans le profil, les tomes suivants et les auteurs collectés (`SQL_LIVRES_JEUNESSE`, serveur/classements.mjs) ; ces livres restent dans Chercher. Dans une série : un auteur une seule fois, les sous-genres alternent selon les proportions du profil ; la première place va à un auteur connu (lu ou suivi) ou au tome suivant, les deux autres à des auteurs qu'il ne connaît pas, dans les genres qu'il aime, présentés par la raison de leur critère dominant (« Une découverte » si aucun critère n’a rien à dire). Un livre suggéré ces 30 derniers jours passe après les autres.

Côté HTTP : `GET /api/suggestions` (les 3 du jour, tirées au premier appel ; un livre écarté en disparaît), `POST /api/suggestions/encore` (3 de plus), `PUT /api/suggestions/:id/reaction` avec `{ "reaction": "tente" | "pas-pour-moi" }`. Chaque suggestion porte `raison`, `critere`, `rang`, `resume` (court) et `etat`, qui a gagné la clé `reaction`.

### Nouveautés et auteurs suivis

`nouveautesDuCompte` (serveur/nouveautes.mjs) rend les livres à paraître et parus depuis un an des auteurs suivis (`suivis`) : en français, sans jeunesse, poche seul, extraits, coffrets, essais ni doublons (serveur/doublons.mjs, qui sert aussi aux suggestions). La date est celle de la première parution (serveur/parution.mjs).
- `GET /api/nouveautes` : `{ aParaitre, sortis, auteurs }` ; chaque livre porte `parution: { date, precise }` et `aVoir`.
- `GET /api/nouveautes/a-voir` : `{ aVoir }`, le nombre de livres entrés ou parus depuis la dernière visite (la pastille) ; `POST /api/nouveautes/vues` note la visite.
- `PUT` et `DELETE /api/suivis { auteur }` ; la fiche d'un livre porte `auteurSuivi`. Les livres d'un auteur qu'on vient de suivre arrivent à la collecte de la nuit.

### Import, livres inconnus et séries

La commande `npm run import` n'appelle que trois routes, qui sont son seam de test :
- `POST /api/import/decoder { lignes }` : titre, auteur, série et tome de chaque ligne (`serveur/noms-de-fichiers.mjs`), avec `importe` (id du livre si la ligne est déjà importée par ce compte). Sur une liste, les graphies d'un auteur et d'une série sont harmonisées.
- `POST /api/import/chercher { titre, auteur, serie, tome }` : `{ confiance, livre, candidats, erreurs }`. `confiance` vaut `sure` (un seul livre de même titre et auteur, de même tome s'il en a un), `douteuse`, `introuvable` (aucune source ne le connaît) ou `indisponible` (rien trouvé et une source n'a pas répondu, quota Google compris : à retenter).
- `PUT /api/import/livre { ligne, livreId?, titre, auteur, serie, tome }` : pose sur la liseuse le livre choisi, ou, sans `livreId`, un **livre inconnu** fait du nom de fichier. Une ligne déjà importée par le compte n'est pas refaite (table `imports`).

Le nom de fichier devient une édition de `source = 'fichier'` (titre, auteur, série et tome du nom ; `ref` = la ligne). `composerLivre` ne s'en sert qu'en dernier recours : titre et auteur d'un livre inconnu, série et tome quand aucune source n'en donne. Un livre **inconnu** n'a que des éditions « fichier » : `estConnu(db, id)` et la condition SQL `SQL_LIVRE_CONNU` (serveur/livres.mjs) le disent, et la fiche porte `connu`. Les suggestions écartent les livres inconnus (`candidatsDuCompte`, serveur/reserve.mjs). Si une source trouve plus tard le même titre et auteur, il rejoint le même livre (même clé) et devient connu.

**Nouvel essai des livres sans source** (`essayerSansSource`, serveur/nouvel-essai.mjs) : après chaque collecte nocturne et son ping au Hub, 5 livres inconnus (avec un auteur, et dans les lectures, la liste ou la liseuse d'un compte) sont recherchés comme à l'import, à tour de rôle (table `essais` : date du dernier essai). Seul un résultat `sure` est rattaché, par `rattacherSource` (serveur/livres.mjs) : le livre garde son id et prend la clé de la source ; si le catalogue a déjà un livre pour elle, l'inconnu y est fusionné, avec lectures, avis, petits mots, liste et lignes d'import de tous les comptes. Une table qui pointe vers `livres` doit figurer dans `TABLES_DU_LIVRE` (un test le vérifie). Une source en panne arrête les essais de la nuit ; si la collecte s'est arrêtée, ils sont sautés. Leur échec n'est que noté au journal.

Séries : `livres.serie` et `livres.tome` viennent des sources d'abord (série BnF, puis titre Apple ou Google « Hamish Macbeth 15 - … », « … (Série - tome 3) »), du nom de fichier sinon. Une série est `cleSerie(nom, auteur)` (serveur/catalogue/texte.mjs) : le nom normalisé sans articles ni habillage (« enquête », « thriller », « série », « tome »…) et `cleAuteur(auteur)`. « Une enquête du commissaire Dupin » (BnF) et « Commissaire Dupin » (fichier), ou « Agatha Raisin enquête » (Apple) et « Agatha Raisin » (fichier), sont donc la même série. Le nom affiché vient de la première mention ; le tome, de la première mention de la même série qui en donne un (un nom de fichier complète le tome que la BnF tait).

Le **tome suivant** (serveur/series.mjs, `tomesSuivants(db, compteId)`, calculé une fois par tirage) : pour chaque série où le compte a lu un tome numéroté, le plus petit tome connu des sources, ni lu, ni sur la liseuse, ni dans Ma liste, ni écarté, au-dessus du plus haut tome lu. Si les deux derniers tomes lus (dans l'ordre des tomes) sont « Bof », la série ne propose plus rien ; une série dont aucune source ne numérote les tomes non plus. Critère `tome-suivant` : 0,30, `plafond: 1`, raison « Tome 12 de Hamish Macbeth », « Tome 28 des Enquêtes en Bretagne ».

Google Books : le catalogue compte ses appels sur 24 h glissantes (`quotaGoogle`, 1 000 par défaut) ; au-delà, Google est sauté et noté dans `erreurs`.

### Mes auteurs, la page à remplir une fois

`/mes-auteurs` (app/mes-auteurs.html, serveur/mes-auteurs.mjs) montre à un compte les livres de ses auteurs préférés ; il touche ceux qu'il a lus (aimé, pas aimé, sans avis) ou veut lire, puis dit ses genres et d'autres auteurs. Aucun onglet n'y mène : elle s'ouvre par `/c/<code>/mes-auteurs`, le lien personnel, qui connecte aussi un ordinateur. Elle reste hors du cache de l'interface.

Les livres préparés et les couvertures ne sont jamais dans le dépôt : `<DATA_DIR>/mes-auteurs/<id du compte>/livres.json` et `<auteur>.jpg` (planche de 6 vignettes par ligne). Sans ce dossier, l'API répond 404 à ce compte. Les réponses vont dans la table `reponses_auteurs`, à part, jusqu'à `npm run compte -- importer-reponses <id>` (serveur/import-reponses.mjs) : les livres vont dans Déjà lus ou Ma liste, les genres dans `gouts`, les auteurs dans `suivis`. La commande lit aussi `import.json`, à côté de `livres.json` (clé, éditions et noms de fichiers de chaque livre). Elle se relance sans risque, et ce que le compte a fait dans l'app l'emporte. `npm run compte -- reponses <id>` les affiche en JSON.

### PWA et hors connexion

`app/sw.js` est servi (avec cookie) précédé de `self.LILI = { version, fichiers }` : tous les fichiers de `app/` sauf `sw.js`, les pages sans session et les tests. Un fichier ajouté entre tout seul dans le cache, et tout changement de contenu change la version.

- Interface : le réseau d'abord (3,5 s), sinon la copie en cache.
- `GET /api/*` : le réseau d'abord, la dernière réponse réussie de chaque adresse est gardée. Une copie servie hors connexion porte l'en-tête `x-lili-hors-ligne`.
- Couvertures (`/api/livres/:id/couverture`) : le cache d'abord, gardé d'une version à l'autre.
- Un 401 efface les données gardées.

Côté front, `api()` (app/etat.js) signale à `hors-ligne.js` si le réseau a répondu. Tant qu'il manque, `<html data-hors-ligne>` est posé et un bandeau s'affiche. **Tout élément qui écrit sur le serveur porte `data-action`** : un bouton, un lien, ou un formulaire (avec son bouton d'envoi). Hors connexion, il est grisé, et un toucher affiche un message doux au lieu de lancer l'action. Un nouvel écran n'a qu'à marquer ses boutons. `direDoucement(message)` affiche une bulle passagère. L'événement `reseau` (`detail.enLigne`) permet de recharger un écran au retour de la connexion. `annoncerEtat` relit la fiche du livre, pour que sa copie hors connexion porte le nouvel état.

### Tests

Un seul seam : l'API HTTP, sur le serveur démarré en mémoire (`app.request`, aucun port ouvert). `banc()` dans `serveur/banc.mjs` fournit une base `:memory:` neuve, une horloge réglable (`regler`, `avancer`), un `fetch` injecté qui refuse par défaut tout appel réseau, et des aides `requete`, `creerCompte`, `connecter`, `compteConnecte`. Passer `banc({ fetch: monFaux, app: { autreDependance } })` pour rejouer des réponses enregistrées. Les pauses entre appels aux sources avancent l'horloge du banc au lieu d'attendre.

Les réponses des sources sont rejouées avec `rejouer('michel-bussi', 'hood', …)` (serveur/enregistrements/rejouer.mjs) : un `fetch` qui sert les fichiers nommés, note ses `appels` et ses `manquants`, et échoue comme une source en panne sur une adresse inconnue. Ajouter un scénario dans `outils/enregistrer-sources.mjs`, puis `GOOGLE_BOOKS_KEY=… node outils/enregistrer-sources.mjs <scénario>` : la clé est retirée des adresses, les réponses sont allégées. Seulement des requêtes publiques de catalogue, jamais la liste de Lili.

Les réponses de Haiku (`haiku-*.json`) sont la sortie JSON de `claude -p`, rejouée par `rejouerClaude` : chaque réponse sert au message qui contient son `entreeContient` (le début du message : titre et auteur). Pour les réenregistrer : `CLAUDE_CODE_OAUTH_TOKEN=… node --disable-warning=ExperimentalWarning outils/enregistrer-haiku.mjs` (le jeton ne quitte jamais l'environnement de la CLI), puis relancer `npm test`. `haiku-panne.json` (erreur 529) reste écrit à la main. Les tests ne fixent que ce qu'une réponse fidèle doit contenir.

## Confidentialité

Le dépôt est public. Les données de Lili (liste de livres, base, codes d'accès) et les secrets ne sont jamais commités.
