// Enregistre de vraies réponses de Claude Haiku pour les tests
// (serveur/enregistrements/haiku-<scénario>.json). Les livres viennent des
// enregistrements des sources (rien n'est redemandé à la BnF, Apple ou
// Google) ; seule l'API Anthropic est appelée, pour des livres publics.
//
//   ANTHROPIC_API_KEY=… node --disable-warning=ExperimentalWarning outils/enregistrer-haiku.mjs [scénario…]
//
// La clé ne part que dans l'en-tête x-api-key : les fichiers ne gardent que
// l'adresse, le début du message (titre et auteur, pour rejouer la bonne
// réponse) et la réponse. haiku-panne.json (erreur 529) reste écrit à la main.
import { writeFileSync } from 'node:fs';
import { ouvrirBase } from '../serveur/base.mjs';
import { creerCatalogue } from '../serveur/catalogue/index.mjs';
import { rangerLivres } from '../serveur/livres.mjs';
import { creerEnrichisseur } from '../serveur/enrichissement.mjs';
import { rejouer } from '../serveur/enregistrements/rejouer.mjs';

const DOSSIER = new URL('../serveur/enregistrements/', import.meta.url);
const cleAnthropic = process.env.ANTHROPIC_API_KEY?.trim();
if (!cleAnthropic) throw new Error('ANTHROPIC_API_KEY manque.');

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
const debutMessage = (corps) => `${JSON.parse(corps).messages[0].content.split('\n').slice(0, 2).join('\n')}\n`;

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
  const fetchEnregistreur = async (url, init) => {
    const res = await fetch(url, init);
    const corps = await res.text();
    if (!res.ok) echecs.push(`${res.status} ${corps}`);
    reponses.push({ url: String(url), corpsContient: debutMessage(init.body), statut: res.status, type: res.headers.get('content-type') ?? 'application/json', corps });
    return new Response(corps, { status: res.status, headers: res.headers });
  };
  const enrichisseur = creerEnrichisseur({ db, fetch: fetchEnregistreur, maintenant: () => new Date(), cleAnthropic, journal: (m) => echecs.push(m) });
  enrichisseur.planifier(ids);
  await enrichisseur.fini();
  if (echecs.length) throw new Error(`${nom} : rien n'est écrit.\n${echecs.join('\n')}`);

  const contenu = JSON.stringify({ scenario: nom, enregistre_le: new Date().toISOString().slice(0, 10), reponses }, null, 1);
  if (contenu.includes(cleAnthropic)) throw new Error('La clé Anthropic est dans l’enregistrement : rien n’est écrit.');
  writeFileSync(new URL(`${nom}.json`, DOSSIER), `${contenu}\n`);
  console.log(`${nom} : ${reponses.length} réponses de Haiku`);
}

const demandes = process.argv.slice(2);
for (const nom of demandes.length ? demandes : Object.keys(SCENARIOS)) {
  if (!SCENARIOS[nom]) throw new Error(`Scénario inconnu : ${nom}`);
  await enregistrer(nom, SCENARIOS[nom]);
}
