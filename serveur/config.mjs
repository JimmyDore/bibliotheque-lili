// Configuration : le seul module du serveur qui lit process.env. Les points
// d'entrée (index.mjs, compte.mjs, collecte-commande.mjs) appellent
// lireConfig() et passent ce qu'il faut à creerApp ; le reste du serveur
// reçoit tout par options.
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { ouvrirBase, FICHIER_BASE } from './base.mjs';
import { creerClaude } from './claude-cli.mjs';
import { URL_HUB } from './signal-hub.mjs';

/** L'adresse publique de l'app : liens de connexion, carte cadeau, import. */
export const URL_PRODUCTION = 'https://library.jimmydore.fr';

const texte = (v) => v?.trim() || null;

/** La configuration, lue dans l'environnement. */
export function lireConfig(env = process.env) {
  return {
    dossierDonnees: texte(env.DATA_DIR) ?? './donnees',
    secretSession: env.SESSION_SECRET,
    // En local sans HTTPS, COOKIE_SECURE=false ; jamais en production.
    cookieSecure: env.COOKIE_SECURE !== 'false',
    // Sans clé, la recherche se passe de Google Books.
    cleGoogle: texte(env.GOOGLE_BOOKS_KEY),
    // Jeton de l'abonnement Claude (`claude setup-token`), pour Haiku par
    // `claude -p`. Sans lui, les livres gardent le classement de secours et le
    // résumé d'origine.
    jetonClaude: texte(env.CLAUDE_CODE_OAUTH_TOKEN),
    // Heure de Paris de la collecte nocturne de la réserve.
    heureCollecte: texte(env.COLLECTE_HEURE) ?? '03:30',
    // Le Hub de Jimmy, prévenu de chaque collecte nocturne (tâche
    // library-collecte). Sans jeton, aucun ping.
    jetonHub: texte(env.HUB_PING_TOKEN),
    urlHub: texte(env.HUB_URL) ?? URL_HUB,
    // Base des liens affichés par `npm run compte`.
    urlApp: texte(env.APP_URL) ?? URL_PRODUCTION,
    port: Number(env.PORT ?? 8787),
    host: env.HOST ?? '0.0.0.0',
  };
}

/** Ouvre la base du dossier de données, en créant le dossier au besoin. */
export function ouvrirDonnees(dossier) {
  mkdirSync(dossier, { recursive: true });
  return ouvrirBase(join(dossier, FICHIER_BASE));
}

/** Le lanceur de `claude -p` si un jeton est configuré, sinon null. */
export function claudeDepuis(config) {
  return config.jetonClaude ? creerClaude({ jeton: config.jetonClaude }) : null;
}
