# Déploiement de la bibliothèque de Lili

Production : https://library.jimmydore.fr, sur le VPS Hetzner `77.42.23.215`
(alias SSH `hetzner`), à côté des autres stacks Docker.

## Comment ça marche

Chaque push sur `main` lance `.github/workflows/deploy.yml` :

1. **test** : `npm ci` puis `npm test` sur Node 24. Le test de la carte cadeau
   se saute tout seul sans Chrome ou Poppler.
2. **deploy** (si les tests passent) :
   - vérifie que `SESSION_SECRET` est présent. `GOOGLE_BOOKS_KEY`,
     `CLAUDE_CODE_OAUTH_TOKEN` et `HUB_PING_TOKEN` sont facultatifs : sans eux,
     l'app se passe de Google Books, de Haiku ou du suivi par le Hub, et la CI
     le signale par un avertissement ;
   - refuse une valeur avec un antislash ou un retour à la ligne ;
   - rejoint le réseau Tailscale (nœud éphémère `tag:ci`) et envoie le SHA et les
     secrets à `deploy@100.102.104.76`. La clé `DEPLOY_SSH_KEY` ne permet qu'une
     commande, `deploy-project library` (`edge/deploy-project` dans vps-infra), qui fait
     la suite sur le serveur ;
   - récupère ce SHA (dépôt public, HTTPS), vérifie qu'il est sur `main` et copie
     le code dans `/root/library`, qui n'est pas un clone ;
   - écrit `/root/library/.env` (mode 600), reçu par stdin ;
   - crée `/root/library-data` (uid 1000, mode 700) ;
   - `docker compose up -d --build --remove-orphans` puis `docker image prune -f` ;
   - attend que le conteneur soit sain, vu depuis le serveur ;
   - si les secrets R2 sont là, écrit `/root/.library-backup.env` et installe
     `/etc/cron.d/library-backup` ; sinon, supprime les deux.
3. **health** : attend que `https://library.jimmydore.fr/health` réponde 200
   en GET et en HEAD, puis vérifie que `/` et `/api/suggestions` sans cookie
   répondent 401 et que `X-Robots-Tag: noindex, nofollow` est bien là.

Le conteneur `library-web` écoute sur le port 8787 sans le publier. Il rejoint
le réseau Docker externe `edge`, où le Caddy public (stack edge de vps-infra)
le trouve par son nom. La route est dans `deploy/site.caddy`. L'image (Debian slim)
contient Claude Code, installé par le dépôt apt signé d'Anthropic ; reconstruire
l'image prend sa dernière version. La collecte nocturne de
la réserve tourne dans le conteneur, à 03:30 heure de Paris (`COLLECTE_HEURE`).

## Suivi par le Hub

Le Hub (hub.jimmydore.fr, repo `ai-automated-tasks`) suit trois choses :

- `site-library` : le site répond, toutes les 10 minutes ;
- `library-backup` : la sauvegarde de 06:00 UTC, par `hub-run` ;
- `library-collecte` : la collecte nocturne de 03:30 heure de Paris. Ce n'est
  pas un cron : l'app pingue elle-même `POST /api/ping/library-collecte/start`
  au début de la nuit, puis `/0` (nuit faite), `/1` (une source l'a arrêtée)
  ou `/2` (exception), avec un bilan chiffré sans nom d'auteur
  (`serveur/signal-hub.mjs`). Le jeton est `HUB_PING_TOKEN`, le même que
  `/root/.hub-ping-token` sur le serveur. Sans lui, rien ne part. Un ping
  raté ne gêne jamais la collecte : il est noté dans les logs du conteneur.

Le Hub alerte (Slack et push) sur un code autre que 0, et sa tâche `late-crons`
alerte si aucune nuit ne s'est montrée 3 h après 03:30.

Lancer le passage de la nuit à la main, signalé au Hub comme une vraie nuit :
`ssh hetzner docker exec library-web npm run collecte -- --nuit`.

Pour redéployer sans nouveau commit : `gh workflow run deploy.yml -R JimmyDore/bibliotheque-lili`.

## Comptes

```sh
ssh hetzner docker exec library-web npm run compte -- liste
ssh hetzner docker exec library-web npm run compte -- creer <Prénom>
ssh hetzner docker exec library-web npm run compte -- regenerer <id>   # carte perdue
```

`creer` et `regenerer` affichent l'URL de connexion `/c/<code>`, une seule
fois : la base ne garde que le sha256 du code. Régénérer coupe l'ancien code et
tous les cookies déjà déposés ; les lectures restent.

L'import des lectures se lance depuis le Mac, contre la production :
`npm run import -- ~/Documents/bibliotheque-lili-donnees/fichiers.txt`.

## Secrets GitHub Actions

| Secret | Rôle |
|---|---|
| `DEPLOY_SSH_KEY` | clé SSH de CI, à commande imposée (`deploy-project library`) ; sa clé publique est dans `/home/deploy/.ssh/authorized_keys` sur le serveur |
| `DEPLOY_KNOWN_HOSTS` | clé d'hôte du serveur à son adresse Tailscale, `100.102.104.76` |
| `TS_OAUTH_CLIENT_ID`, `TS_OAUTH_SECRET` | client OAuth Tailscale `tag:ci`, pour que le runner rejoigne le réseau |
| `SESSION_SECRET` | clé de signature des cookies. La changer déconnecte tous les téléphones |
| `GOOGLE_BOOKS_KEY` | clé Google Books (restreinte à Books API), copie de `~/Documents/bibliotheque-lili-donnees/.env` |
| `CLAUDE_CODE_OAUTH_TOKEN` | jeton de l'abonnement Claude (`claude setup-token`), le même que le hub : Haiku (classement, résumés) passe par `claude -p` dans le conteneur, sur l'abonnement et sans clé d'API |
| `R2_ENDPOINT`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY` | sauvegardes Cloudflare R2 (copiés depuis le serveur) |
| `SLACK_WEBHOOK_URL` | alerte Slack en cas d'échec de sauvegarde |
| `HUB_PING_TOKEN` | jeton de ping du Hub, copie de `/root/.hub-ping-token` : la collecte nocturne signale chaque nuit à la tâche `library-collecte` |

Pour changer une clé sans qu'elle s'affiche : `gh secret set NOM -R JimmyDore/bibliotheque-lili`,
puis redéployer.

`SESSION_SECRET` est aussi dans le trousseau macOS :

```sh
security find-generic-password -s library-session-secret -w
```

## Sauvegardes

Chaque nuit à 06:00 UTC (le serveur est en UTC), après la collecte nocturne,
`/etc/cron.d/library-backup` lance `deploy/backup.sh` via `hub-run` (tâche
`library-backup` du Hub) :

1. snapshot cohérent de la base dans le conteneur
   (`node serveur/sauvegarde.mjs /data/snapshot.db`, par `VACUUM INTO`). Les
   couvertures sont dans la base : un seul fichier suffit ;
2. copie vers `r2:hetzner-backups/library/<YYYYMMDD_HHMMSS>/bibliotheque.db`
   par un conteneur `rclone/rclone:1` jetable ;
3. purge des sauvegardes de plus de 365 jours.

Logs : `/var/log/library-backup.log`. Slack seulement en cas d'échec.
Lancer à la main : `ssh hetzner /root/library/deploy/backup.sh`.

### Restaurer

```sh
ssh hetzner
docker run --rm --env-file /root/.library-backup.env rclone/rclone:1 lsf r2:hetzner-backups/library/
docker run --rm --env-file /root/.library-backup.env -v /root:/out rclone/rclone:1 \
  copyto r2:hetzner-backups/library/<YYYYMMDD_HHMMSS>/bibliotheque.db /out/library-restore.db
cd /root/library && docker compose stop
rm -f /root/library-data/bibliotheque.db-wal /root/library-data/bibliotheque.db-shm
install -o 1000 -g 1000 -m 600 /root/library-restore.db /root/library-data/bibliotheque.db
docker compose start
```

## Ce qui vit hors de ce dépôt

- `/root/library/.env` : écrit par la CI à chaque déploiement.
- `/root/library-data/bibliotheque.db` : la base SQLite (comptes, catalogue,
  couvertures, lectures). Jamais dans Git.
- `/root/library-data/mes-auteurs/<id du compte>/` : livres et couvertures de la page
  « Mes auteurs », copiés à la main depuis `~/Documents/bibliotheque-lili-donnees/tri-par-auteur/page/`.
  Hors de la sauvegarde ; les réponses, elles, sont dans la base.
- `/root/.library-backup.env`, `/etc/cron.d/library-backup` : écrits par la CI.
- La route Caddy : `deploy/site.caddy` ici, installée par le déploiement dans `/root/edge/conf/sites/`.
- Le suivi du site, de la sauvegarde et de la collecte nocturne, dans le Hub (`ai-automated-tasks`).
- La liste des livres de Lili et la clé Google : `~/Documents/bibliotheque-lili-donnees/`, sur le Mac.
