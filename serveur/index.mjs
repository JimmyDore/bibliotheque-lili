// Point d'entrée : le seul fichier qui lit process.env. Il ouvre la base,
// construit l'app avec les vraies dépendances et écoute.
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { serve } from '@hono/node-server';
import { ouvrirBase, FICHIER_BASE } from './base.mjs';
import { creerApp } from './app.mjs';

const dossier = process.env.DATA_DIR?.trim() || './donnees';
mkdirSync(dossier, { recursive: true });
const db = ouvrirBase(join(dossier, FICHIER_BASE));

const app = creerApp({
  db,
  secretSession: process.env.SESSION_SECRET,
  // En local sans HTTPS, COOKIE_SECURE=false ; jamais en production.
  cookieSecure: process.env.COOKIE_SECURE !== 'false',
  // Sans clé, la recherche se passe de Google Books.
  cleGoogle: process.env.GOOGLE_BOOKS_KEY?.trim() || null,
  // Sans clé, les livres gardent le classement de secours et le résumé d'origine.
  cleAnthropic: process.env.ANTHROPIC_API_KEY?.trim() || null,
});

const port = Number(process.env.PORT ?? 8787);
const hostname = process.env.HOST ?? '0.0.0.0';
const serveur = serve({ fetch: app.fetch, port, hostname }, () => {
  console.log(`La bibliothèque de Lili sur http://${hostname}:${port}`);
});

for (const signal of ['SIGTERM', 'SIGINT']) {
  process.on(signal, () => {
    serveur.close(() => {
      db.close();
      process.exit(0);
    });
  });
}
