// Enregistre une fois de vraies réponses de la BnF, d'Apple Books et de Google
// Books pour les tests (serveur/enregistrements/<scénario>.json). Seulement des
// requêtes publiques de catalogue, jamais la liste de Lili.
//
//   GOOGLE_BOOKS_KEY=… node outils/enregistrer-sources.mjs [scénario…]
//
// La clé Google est retirée des adresses ; les réponses sont allégées (zones
// UNIMARC et champs Apple inutiles retirés, couvertures réduites à 80 px).
import { writeFileSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { creerCatalogue } from '../serveur/catalogue/index.mjs';
import { sansCle } from '../serveur/enregistrements/rejouer.mjs';
import { decoderLignes } from '../serveur/noms-de-fichiers.mjs';
import { chercherPourImport } from '../serveur/import.mjs';

const DOSSIER = new URL('../serveur/enregistrements/', import.meta.url);
const cleGoogle = process.env.GOOGLE_BOOKS_KEY?.trim() || null;

const couvertures = async (c, recherche) => {
  const { livres } = await c.chercher(recherche);
  for (const { livre } of livres.slice(0, 2)) await c.telechargerCouverture(livre.couvertures);
};

// Une douzaine de noms de fichiers publics (jamais la liste de Lili), cherchés comme l'import.
const FICHIERS_IMPORT = [
  "affaire Paola, L' - Donna Leon.mobi",
  'Commissaire Dupin T11 _ Les fantomes du Finistere - Jean-Luc Bannalec.mobi',
  'Enquetes en Bretagne - 03 - Meurtres a la Brasserie Celtique - Alex Nicol.mobi',
  'Death Club (La serie de thrillers Warriors t. 9) (French Edition) - Ty Patterson.mobi',
  'Code Mortel (Un thriller FBI Remi Laurent - Livre 1) (French Edition) - Ava Strong.azw3',
  'Carantec a corps perdu - Jean-Louis Kerguillec.mobi',
  'Harry Hole 03 Rouge-Gorge - Nesbo,Jo.mobi',
  'Bras de fer - Beaton M.C_.mobi',
  'Hamish Macbeth T22 _ Coup de balai - M. C. Beaton & M.C. Beaton.mobi',
  "enquetes de l'inspectrice Josie Quinn T3 _ La tombe de sa mere, Les - Lisa Regan.mobi",
  // Une coquille dans l'auteur : introuvable, puis corrigée à la main.
  'Meurtres a la Brasserie Celtique - Aklex Nicol.mobi',
];
const importer = async (c) => {
  for (const livre of decoderLignes(FICHIERS_IMPORT)) await chercherPourImport(c, livre);
};

const SCENARIOS = {
  'michel-bussi': (c) => c.chercher('michel bussi'),
  'nympheas-noirs': async (c) => {
    await c.chercher('nympheas noirs');
    await c.chercher('Nymphéas Noirs');
  },
  'd-autres-printemps': (c) => c.chercher("d'autres printemps"),
  hood: (c) => c.chercher('hood'),
  'elea-voyage': (c) => c.chercher('elea voyage'),
  'agatha-raisin': (c) => c.chercher('agatha raisin'),
  'un-homme-au-grand-coeur': (c) => c.chercher('un homme au grand coeur'),
  // Onglet Chercher : un titre sans ses accents, un titre de petits mots, un titre et un auteur.
  'chercher-titres-google': async (c) => {
    for (const q of ['la tombe de sa mere', 'pas un doute', 'pas un doute hood']) await c.chercher(q);
  },
  introuvable: (c) => c.chercher('xqzw plouf'),
  'auteur-dk-hood': (c) => c.catalogueAuteur('D.K. Hood'),
  'livre-l-elu-romain-gary': (c) => c.chercherLivre({ titre: "L'elu", auteur: 'Romain Gary' }),
  // Des accents perdus, comme dans un nom de fichier.
  'livre-la-tombe-de-sa-mere': (c) => c.chercherLivre({ titre: 'La tombe de sa mere', auteur: 'Lisa Regan' }),
  // Un titre de petits mots et un auteur à initiales : Google les veut tous.
  'livre-pas-un-doute': (c) => c.chercherLivre({ titre: 'Pas un doute', auteur: 'D.K. Hood' }),
  // Connu seulement en anglais.
  'livre-defending-cain': (c) => c.chercherLivre({ titre: 'Defending Cain', auteur: 'Ty Patterson' }),
  'auteur-mc-beaton': (c) => c.catalogueAuteur('M.C. Beaton'),
  // Réserve des suggestions (ticket 08) : un auteur par sous-genre.
  'auteur-donna-leon': (c) => c.catalogueAuteur('Donna Leon'),
  'auteur-jean-luc-bannalec': (c) => c.catalogueAuteur('Jean-Luc Bannalec'),
  'auteur-virginie-grimaldi': (c) => c.catalogueAuteur('Virginie Grimaldi'),
  // Collecte nocturne (ticket 10) : les requêtes d'une première nuit (notices
  // BnF depuis le 1er juin 2026), pour une lectrice qui aime Donna Leon.
  'collecte-familles': async (c) => {
    const depuis = '2026-06-01';
    // Auteurs proches de Donna Leon.
    await c.parutions({ editeur: 'Calmann-Lévy noir', depuis });
    await c.parutions({ collections: ['Points Policier'], depuis });
    // Liste blanche (serveur/collecte.mjs).
    const { LISTE_BLANCHE, GENRES_APPLE } = await import('../serveur/collecte.mjs');
    for (const { editeur, collections } of LISTE_BLANCHE) await c.parutions({ editeur, collections, depuis });
    for (const { genre, termes } of GENRES_APPLE) for (const terme of termes) await c.rechercheApple(terme, { genres: [genre] });
    await c.parMotDuTitre('chat', { depuis });
    for (const terme of ['chat enquête', 'chat roman']) await c.rechercheApple(terme, { motDuTitre: 'chat' });
  },
  'import-fichiers': importer,
  'couvertures-d-autres-printemps': { images: true, jouer: (c) => couvertures(c, "d'autres printemps") },
  'couvertures-elea-voyage': { images: true, jouer: (c) => couvertures(c, 'elea voyage') },
};

// Zones UNIMARC lues par serveur/catalogue/bnf.mjs, et leurs sous-zones.
const ZONES_UTILES = {
  '003': null, '010': 'a', 100: 'a', 101: 'a', 105: 'a', 182: 'c', 200: 'abefghi',
  210: 'cd', 214: 'cd', 225: 'av', 330: 'a', 461: 'tv', 700: 'ab3', 701: 'ab3', 702: 'abc4',
};
function allegerBnf(xml) {
  return xml
    .replace(/<srw:extraRecordData>[\s\S]*?<\/srw:extraRecordData>/g, '')
    .replace(/<mxc:(datafield|controlfield) tag="(\d+)"[\s\S]*?<\/mxc:\1>/g, (tout, _, tag) => {
      if (!(tag in ZONES_UTILES)) return '';
      const codes = ZONES_UTILES[tag];
      return codes ? tout.replace(/<mxc:subfield code="(.)">[\s\S]*?<\/mxc:subfield>/g, (sz, code) => (codes.includes(code) ? sz : '')) : tout;
    })
    .replace(/>\s+</g, '><');
}
const CHAMPS_APPLE = ['trackId', 'trackName', 'artistName', 'releaseDate', 'description', 'artworkUrl100', 'genres', 'averageUserRating', 'userRatingCount', 'kind'];
function allegerApple(json) {
  const j = JSON.parse(json);
  j.results = (j.results ?? []).map((r) => Object.fromEntries(CHAMPS_APPLE.filter((k) => k in r).map((k) => [k, r[k]])));
  return JSON.stringify(j);
}
function reduireImage(octets, type) {
  const dossier = mkdtempSync(join(tmpdir(), 'couverture-'));
  try {
    const fichier = join(dossier, type.includes('png') ? 'c.png' : 'c.jpg');
    writeFileSync(fichier, octets);
    execFileSync('sips', ['-Z', '80', fichier], { stdio: 'ignore' });
    return readFileSync(fichier);
  } finally {
    rmSync(dossier, { recursive: true, force: true });
  }
}

const estRecherche = (url) => /\/api\/SRU|itunes\.apple\.com\/search|googleapis\.com\/books/.test(url);

async function enregistrer(nom, scenario) {
  const { images = false, jouer } = typeof scenario === 'function' ? { jouer: scenario } : scenario;
  const reponses = [];
  const fetchEnregistreur = async (url, init) => {
    const res = await fetch(url, init);
    const type = res.headers.get('content-type') ?? '';
    const octets = Buffer.from(await res.arrayBuffer());
    const adresse = sansCle(url);
    if (images === !estRecherche(adresse) && !reponses.some((r) => r.url === adresse)) {
      let r;
      if (type.startsWith('image/')) r = { url: adresse, statut: res.status, type, corps64: reduireImage(octets, type).toString('base64') };
      else if (adresse.includes('/api/SRU')) r = { url: adresse, statut: res.status, type, corps: allegerBnf(octets.toString('utf8')) };
      else if (adresse.includes('itunes.apple.com')) r = { url: adresse, statut: res.status, type, corps: res.ok ? allegerApple(octets.toString('utf8')) : octets.toString('utf8') };
      else r = { url: adresse, statut: res.status, type, corps: octets.toString('utf8') };
      reponses.push(r);
    }
    return new Response(octets, { status: res.status, headers: res.headers });
  };
  const catalogue = creerCatalogue({ fetch: fetchEnregistreur, cleGoogle });
  await jouer(catalogue);
  const contenu = JSON.stringify({ scenario: nom, enregistre_le: new Date().toISOString().slice(0, 10), reponses }, null, 1);
  if (cleGoogle && contenu.includes(cleGoogle)) throw new Error('La clé Google est dans l’enregistrement : rien n’est écrit.');
  writeFileSync(new URL(`${nom}.json`, DOSSIER), `${contenu}\n`);
  console.log(`${nom} : ${reponses.length} réponses, ${Math.round(contenu.length / 1024)} ko`);
}

const demandes = process.argv.slice(2);
for (const nom of demandes.length ? demandes : Object.keys(SCENARIOS)) {
  if (!SCENARIOS[nom]) throw new Error(`Scénario inconnu : ${nom}`);
  await enregistrer(nom, SCENARIOS[nom]);
}
