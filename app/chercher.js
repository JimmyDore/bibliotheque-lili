// Onglet Chercher : la recherche et la fiche d'un livre. `carte` et
// `ouvrirFiche` servent aussi à Ma liste ; les actions de la fiche sont posées
// par liste.js à l'événement `fiche-ouverte`.
import { api, texteEtat } from './etat.js';
import { direDoucement, estHorsLigne } from './hors-ligne.js';

const formulaire = document.querySelector('[data-recherche]');
const champ = formulaire.querySelector('input');
const etat = document.querySelector('[data-etat]');
const liste = document.querySelector('[data-resultats]');
const fiche = document.querySelector('[data-fiche]');
const $ = (nom) => fiche.querySelector(`[data-fiche-${nom}]`);

let recherche = 0; // ignore les réponses d'une recherche dépassée

const lireJson = (url) => api(url);

export function carte(livre) {
  const li = document.createElement('li');
  li.dataset.livreId = livre.id;
  const bouton = document.createElement('button');
  bouton.type = 'button';
  bouton.className = 'resultat';
  const img = document.createElement('img');
  img.className = 'couverture';
  img.src = livre.couverture;
  img.alt = '';
  img.loading = 'lazy';
  img.width = 300;
  img.height = 450;
  const texte = document.createElement('span');
  texte.className = 'resultat-texte';
  const titre = document.createElement('span');
  titre.className = 'resultat-titre';
  titre.textContent = livre.titre;
  const auteur = document.createElement('span');
  auteur.className = 'resultat-auteur';
  auteur.textContent = livre.auteur;
  texte.append(titre, auteur);
  if (livre.serie) {
    const serie = document.createElement('span');
    serie.className = 'resultat-serie';
    serie.textContent = livre.tome ? `${livre.serie} · tome ${livre.tome}` : livre.serie;
    texte.append(serie);
  }
  if (livre.annee) {
    const annee = document.createElement('span');
    annee.className = 'resultat-annee';
    annee.textContent = livre.annee;
    texte.append(annee);
  }
  const etatLivre = document.createElement('span');
  etatLivre.className = 'resultat-etat';
  etatLivre.dataset.etatLivre = '';
  etatLivre.textContent = texteEtat(livre.etat);
  texte.append(etatLivre);
  bouton.append(img, texte);
  bouton.addEventListener('click', () => ouvrirFiche(livre.id));
  li.append(bouton);
  return li;
}

formulaire.addEventListener('submit', async (evenement) => {
  evenement.preventDefault();
  const q = champ.value.trim();
  if (!q) return;
  champ.blur(); // range le clavier du téléphone
  const numero = ++recherche;
  liste.replaceChildren();
  etat.textContent = 'Je cherche dans les catalogues…';
  try {
    const r = await lireJson(`/api/chercher?${new URLSearchParams({ q })}`);
    if (numero !== recherche) return;
    etat.textContent = r.message ?? (r.livres.length === 1 ? 'Un livre trouvé.' : `${r.livres.length} livres trouvés.`);
    liste.replaceChildren(...r.livres.map(carte));
  } catch {
    if (numero === recherche) etat.textContent = 'La recherche n’a pas abouti. Vérifie la connexion et réessaie.';
  }
});

function paragraphes(texte) {
  return texte.split(/\n+/).map((ligne) => {
    const p = document.createElement('p');
    p.textContent = ligne;
    return p;
  });
}

export async function ouvrirFiche(id) {
  let livre;
  try {
    livre = await lireJson(`/api/livres/${id}`);
  } catch {
    // Hors connexion, seules les fiches déjà vues sont gardées.
    direDoucement(estHorsLigne()
      ? 'Cette fiche n’a pas encore été ouverte avec du réseau : elle sera là dès que la connexion revient.'
      : 'Impossible d’ouvrir ce livre pour l’instant.');
    return;
  }
  $('couverture').src = livre.couverture;
  $('titre').textContent = livre.titre;
  $('auteur').textContent = livre.auteur;
  $('serie').textContent = livre.serie ? (livre.tome ? `${livre.serie} · tome ${livre.tome}` : livre.serie) : '';
  $('annee').textContent = livre.annee ? `${livre.annee > new Date().getFullYear() ? 'À paraître' : 'Paru'} en ${livre.annee}` : '';
  if (livre.resume) {
    $('resume').replaceChildren(...paragraphes(livre.resume));
    $('provenance').textContent = livre.resumeReecrit ? `Résumé : ${livre.provenance}, reformulé` : `Résumé : ${livre.provenance}`;
  } else {
    $('resume').replaceChildren(...paragraphes('Aucun catalogue ne donne de résumé pour ce livre.'));
    $('provenance').textContent = '';
  }
  fiche.dataset.livreId = livre.id;
  document.dispatchEvent(new CustomEvent('fiche-ouverte', { detail: livre }));
  fiche.showModal();
  fiche.scrollTop = 0;
  // Le bouton retour d'Android ferme la fiche au lieu de quitter l'app.
  history.pushState({ fiche: id }, '');
}

fiche.querySelector('[data-fermer]').addEventListener('click', () => history.back());
window.addEventListener('popstate', () => {
  if (fiche.open) fiche.close();
});
fiche.addEventListener('cancel', (evenement) => {
  evenement.preventDefault();
  history.back();
});

// Un livre a changé d'état : les cartes qui le montrent suivent.
document.addEventListener('etat-livre', ({ detail: { id, etat } }) => {
  for (const marque of document.querySelectorAll(`[data-livre-id="${id}"] [data-etat-livre]`)) marque.textContent = texteEtat(etat);
});
