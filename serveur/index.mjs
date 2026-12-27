// Point d'entrée : lit la configuration (serveur/config.mjs), ouvre la base,
// construit l'app avec les vraies dépendances et écoute.
import { join } from 'node:path';
import { serve } from '@hono/node-server';
import { lireConfig, ouvrirDonnees, claudeDepuis } from './config.mjs';
import { creerApp } from './app.mjs';

const config = lireConfig();
const db = ouvrirDonnees(config.dossierDonnees);

const app = creerApp({
  db,
  secretSession: config.secretSession,
  cookieSecure: config.cookieSecure,
  cleGoogle: config.cleGoogle,
  claude: claudeDepuis(config),
  heureCollecte: config.heureCollecte,
  urlHub: config.urlHub,
  jetonHub: config.jetonHub,
  dossierMesAuteurs: join(config.dossierDonnees, 'mes-auteurs'),
});

// Tâches planifiées : un passage par minute, aligné sur le début de la
// minute ; la collecte nocturne décide elle-même si c'est son heure.
const MINUTE_MS = 60_000;
const passer = () => app.collecteNocturne.passer();
let minuterie;
const depart = setTimeout(() => {
  passer();
  minuterie = setInterval(passer, MINUTE_MS);
}, MINUTE_MS - (Date.now() % MINUTE_MS) + 1000);
passer(); // rattrape une nuit manquée au démarrage

const { port, host: hostname } = config;
const serveur = serve({ fetch: app.fetch, port, hostname }, () => {
  console.log(`La bibliothèque de Lili sur http://${hostname}:${port}`);
});

for (const signal of ['SIGTERM', 'SIGINT']) {
  process.on(signal, () => {
    clearTimeout(depart);
    clearInterval(minuterie);
    serveur.close(() => {
      db.close();
      process.exit(0);
    });
  });
}
