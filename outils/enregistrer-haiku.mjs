// Enregistre de vraies réponses de Claude Haiku pour les tests
// (serveur/enregistrements/haiku-<scénario>.json). Les livres viennent des
// enregistrements des sources (rien n'est redemandé à la BnF, Apple ou
// Google) ; seul `claude -p` est lancé, sur l'abonnement, pour des livres publics.
//
//   CLAUDE_CODE_OAUTH_TOKEN=… node --disable-warning=ExperimentalWarning outils/enregistrer-haiku.mjs [scénario…]
//
// Le jeton ne part que dans l'environnement de la CLI : les fichiers ne gardent
// que le début du message (titre et auteur, pour rejouer la bonne réponse) et
// la sortie JSON de la CLI, sans ses identifiants de session.
// haiku-panne.json (erreur 529) reste écrit à la main.
import { writeFileSync } from 'node:fs';
import { ouvrirBase } from '../serveur/base.mjs';
import { creerCatalogue } from '../serveur/catalogue/index.mjs';
import { rangerLivres } from '../serveur/livres.mjs';
import { creerEnrichisseur } from '../serveur/enrichissement.mjs';
import { rejouer } from '../serveur/enregistrements/rejouer.mjs';
import { creerClaude } from '../serveur/claude-cli.mjs';

const DOSSIER = new URL('../serveur/enregistrements/', import.meta.url);
const jeton = process.env.CLAUDE_CODE_OAUTH_TOKEN?.trim();
if (!jeton) throw new Error('CLAUDE_CODE_OAUTH_TOKEN manque.');
const claude = creerClaude({ jeton });
// Propres à un appel, sans intérêt pour les tests.
const NON_GARDES = ['session_id', 'uuid'];

// Chaque scénario : les enregistrements de sources à rejouer, la recherche
// (comme dans les tests, avec une clé Google factice), les livres à envoyer à Haiku.
const SCENARIOS = {
  'haiku-d-autres-printemps': {
    sources: ['d-autres-printemps'],
    chercher: (c) => c.chercher("d'autres printemps"),
    livres: [
      ["D'autres printemps", 'Virginie Grimaldi'],
      ["D'autres peignent le printemps...", 'Suzanne Vilella'],
    ],
  },
  'haiku-dk-hood': {
    sources: ['auteur-dk-hood'],
    chercher: (c) => c.catalogueAuteur('D.K. Hood'),
    livres: [['Bring Me Flowers', 'D.K. Hood']],
  },
};

// Le début du message envoyé à Haiku (« Titre : …\nAuteur : …\n ») départage
// les réponses rejouées.
const debutMessage = (entree) => `${entree.split('\n').slice(0, 2).join('\n')}\n`;

async function enregistrer(nom, { sources, chercher, livres }) {
  const db = ouvrirBase(':memory:');
  const catalogue = creerCatalogue({ fetch: rejouer(...sources), attendre: async () => {}, cleGoogle: 'enregistrement' });
  const ranges = rangerLivres(db, (await chercher(catalogue)).livres, () => new Date());
  const ids = livres.map(([titre, auteur]) => {
    const l = ranges.find((x) => x.titre === titre && x.auteur === auteur);
    if (!l) throw new Error(`${nom} : « ${titre} » de ${auteur} introuvable dans les sources enregistrées`);
    return l.id;
  });

  const reponses = [];
  const echecs = [];
  const claudeEnregistreur = async (args, entree) => {
    const sortie = await claude(args, entree);
    for (const cle of NON_GARDES) delete sortie[cle];
    reponses.push({ entreeContient: debutMessage(entree), sortie });
    return sortie;
  };
  const enrichisseur = creerEnrichisseur({ db, maintenant: () => new Date(), claude: claudeEnregistreur, journal: (m) => echecs.push(m) });
  enrichisseur.planifier(ids);
  await enrichisseur.fini();
  if (echecs.length) throw new Error(`${nom} : rien n'est écrit.\n${echecs.join('\n')}`);

  const contenu = JSON.stringify({ scenario: nom, enregistre_le: new Date().toISOString().slice(0, 10), reponses }, null, 1);
  if (contenu.includes(jeton)) throw new Error('Le jeton Claude est dans l’enregistrement : rien n’est écrit.');
  writeFileSync(new URL(`${nom}.json`, DOSSIER), `${contenu}\n`);
  console.log(`${nom} : ${reponses.length} réponses de Haiku`);
}

const demandes = process.argv.slice(2);
for (const nom of demandes.length ? demandes : Object.keys(SCENARIOS)) {
  if (!SCENARIOS[nom]) throw new Error(`Scénario inconnu : ${nom}`);
  await enregistrer(nom, SCENARIOS[nom]);
}
