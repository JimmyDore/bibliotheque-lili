// Écran de tri : les livres importés « à trier », un à la fois et en grand.
// Il s'ouvre tout seul à l'ouverture de l'app tant qu'il en reste et que Lili
// ne l'a pas fermé aujourd'hui (le serveur le dit : `ouvrir`), et se rouvre
// depuis le compteur doux de Déjà lus. « Lu, j'ai aimé »
// et « Lu, bof » posent l'avis, « Pas encore lu » remet le livre dans Ma liste « téléchargé », « Passer » le garde pour plus tard.
import { api, annoncerEtat } from './etat.js';
import { icone, teinter } from './rendu.js';

const ecran = document.querySelector('[data-tri]');
const $ = (nom) => ecran.querySelector(`[data-tri-${nom}]`);
const compteur = document.querySelector('[data-tri-compteur]');
const ERREUR = 'Ça n’a pas marché. Vérifie la connexion et réessaie.';

/** La file affichée : livres à trier dans l'ordre du serveur ; le premier est montré. */
let file = [];
let reste = 0;
let occupe = false;

const texteReste = (n) => `Encore ${n} livre${n > 1 ? 's' : ''} à trier`;

function afficherCompteur() {
  compteur.hidden = reste === 0;
  compteur.replaceChildren(texteReste(reste), icone('suite'));
}

function afficher() {
  const livre = file[0];
  $('etat').textContent = '';
  $('livre').hidden = !livre;
  $('choix').hidden = !livre;
  $('fin').hidden = Boolean(livre);
  $('arreter').textContent = livre ? 'J’arrête pour aujourd’hui' : 'Retour à mes livres';
  $('reste').textContent = livre ? texteReste(reste) : '';
  if (!livre) {
    ecran.classList.remove('teinte');
    return;
  }
  teinter(ecran, livre.couverture);
  const couverture = $('couverture');
  couverture.src = livre.couverture;
  $('titre').textContent = livre.titre;
  $('auteur').textContent = livre.auteur;
  const serie = $('serie');
  serie.hidden = !livre.serie;
  serie.textContent = livre.serie ? (livre.tome ? `${livre.serie} · tome ${livre.tome}` : livre.serie) : '';
  // La couverture suivante se charge pendant que Lili choisit.
  if (file[1]) new Image().src = file[1].couverture;
}

async function charger() {
  const donnees = await api('/api/tri');
  file = donnees.livres;
  reste = donnees.reste;
  afficherCompteur();
  return donnees;
}

export async function ouvrirTri() {
  try {
    await charger();
  } catch {
    return;
  }
  afficher();
  if (!ecran.open) ecran.showModal();
}

/** Un choix sur le livre montré : appelle l'API, puis montre le suivant. */
async function choisir(requete, { trie }) {
  const livre = file[0];
  if (!livre || occupe) return;
  occupe = true;
  try {
    const reponse = await requete(livre);
    file.shift();
    if (trie) {
      reste -= 1;
      annoncerEtat(livre.id, reponse.etat);
    } else {
      file.push(livre); // passé : il reviendra en fin de file
    }
    afficherCompteur();
    afficher();
  } catch {
    $('etat').textContent = ERREUR;
  } finally {
    occupe = false;
  }
}

for (const b of ecran.querySelectorAll('[data-tri-avis]')) {
  b.addEventListener('click', () =>
    choisir((l) => api(`/api/lus/${l.id}`, { method: 'PUT', corps: { avis: b.dataset.triAvis } }), { trie: true }),
  );
}
$('pas-lu').addEventListener('click', () =>
  choisir((l) => api(`/api/lus/${l.id}/pas-encore-lu`, { method: 'POST' }), { trie: true }),
);
$('passer').addEventListener('click', () => choisir((l) => api(`/api/tri/${l.id}/passer`, { method: 'POST' }), { trie: false }));

// « J'arrête pour aujourd'hui » : l'écran se ferme tout de suite ; le serveur
// retient qu'il ne doit plus s'ouvrir seul aujourd'hui (au mieux, hors connexion).
$('arreter').addEventListener('click', () => {
  if (file.length) api('/api/tri/pause', { method: 'POST' }).catch(() => {});
  ecran.close();
});
compteur.addEventListener('click', ouvrirTri);

// Déjà lus et Ma liste se remettent à jour : un livre noté peut avoir changé d'onglet.
document.addEventListener('etat-livre', () => {
  if (!ecran.open) charger().catch(() => {});
});
window.addEventListener('hashchange', () => {
  if (location.hash === '#lus' && !ecran.open) charger().catch(() => {});
});

// À l'ouverture de l'app.
try {
  if ((await charger()).ouvrir) {
    afficher();
    ecran.showModal();
  }
} catch {
  // Hors connexion et rien en cache : le compteur attendra.
}
