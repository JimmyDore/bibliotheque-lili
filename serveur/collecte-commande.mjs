// Lance une tranche de collecte à la main :
//
//   npm run collecte                 # une tranche (20 requêtes au plus)
//   npm run collecte -- --max 50     # une tranche plus grosse
//   npm run collecte -- --forcer     # refait aussi les requêtes de la semaine
//
// En production : ssh hetzner docker exec library-web npm run collecte
// Même base et mêmes clés que le serveur (DATA_DIR, GOOGLE_BOOKS_KEY,
// CLAUDE_CODE_OAUTH_TOKEN). La commande attend la fin de l'enrichissement par Haiku.
import { parseArgs } from 'node:util';
import { lireConfig, ouvrirDonnees, claudeDepuis } from './config.mjs';
import { creerApp } from './app.mjs';

const { values } = parseArgs({ options: { max: { type: 'string' }, forcer: { type: 'boolean', default: false } } });
const max = values.max === undefined ? undefined : Number(values.max);
if (max !== undefined && !(Number.isInteger(max) && max > 0)) {
  console.error('Usage : npm run collecte -- [--max <nombre>] [--forcer]');
  process.exit(2);
}

const config = lireConfig();
const db = ouvrirDonnees(config.dossierDonnees);
const app = creerApp({
  db,
  // L'app n'est pas servie : le secret ne signe aucun cookie ici.
  secretSession: config.secretSession || 'collecte-a-la-main',
  cleGoogle: config.cleGoogle,
  claude: claudeDepuis(config),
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
