// Lance une tranche de collecte à la main :
//
//   npm run collecte                 # une tranche (20 requêtes au plus)
//   npm run collecte -- --max 50     # une tranche plus grosse
//   npm run collecte -- --forcer     # refait aussi les requêtes de la semaine
//
// En production : ssh hetzner docker exec bibliotheque-lili-web npm run collecte
// Même base et mêmes clés que le serveur (DATA_DIR, GOOGLE_BOOKS_KEY,
// ANTHROPIC_API_KEY). La commande attend la fin de l'enrichissement par Haiku.
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { ouvrirBase, FICHIER_BASE } from './base.mjs';
import { creerApp } from './app.mjs';

const { values } = parseArgs({ options: { max: { type: 'string' }, forcer: { type: 'boolean', default: false } } });
const max = values.max === undefined ? undefined : Number(values.max);
if (max !== undefined && !(Number.isInteger(max) && max > 0)) {
  console.error('Usage : npm run collecte -- [--max <nombre>] [--forcer]');
  process.exit(2);
}

const dossier = process.env.DATA_DIR?.trim() || './donnees';
mkdirSync(dossier, { recursive: true });
const db = ouvrirBase(join(dossier, FICHIER_BASE));
const app = creerApp({
  db,
  // L'app n'est pas servie : le secret ne signe aucun cookie ici.
  secretSession: process.env.SESSION_SECRET || 'collecte-a-la-main',
  cleGoogle: process.env.GOOGLE_BOOKS_KEY?.trim() || null,
  cleAnthropic: process.env.ANTHROPIC_API_KEY?.trim() || null,
  journal: (m) => console.warn(m),
});

try {
  const bilan = await app.collecte({ max, forcer: values.forcer });
  console.log(`Faites (${bilan.faites.length}) : ${bilan.faites.join(', ') || 'aucune'}`);
  console.log(`Livres ajoutés à la réserve : ${bilan.nouveaux}`);
  if (bilan.restantes) console.log(`Restent ${bilan.restantes} requêtes pour la prochaine tranche.`);
  if (bilan.arret) {
    console.log(`Arrêt sur « ${bilan.arret.demande} » : ${bilan.arret.sources.join(', ')} en erreur.`);
    process.exitCode = 1;
  }
  console.log('Enrichissement par Haiku…');
  await app.tachesDeFond();
} finally {
  db.close();
}
