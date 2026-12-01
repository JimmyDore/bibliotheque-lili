// Onglet À découvrir : les 3 suggestions du jour, « Encore », et sur chaque
// suggestion « Ça me tente » (dans Ma liste) ou « Pas pour moi » (écartée).
import { api, annoncerEtat, texteEtat } from './etat.js';
import { carte } from './chercher.js';

const panneau = document.querySelector('[data-panneau="decouvrir"]');
const liste = panneau.querySelector('[data-suggestions]');
const etat = panneau.querySelector('[data-decouvrir-etat]');
const boutonEncore = panneau.querySelector('[data-encore]');

let jourAffiche = null;

const bouton = (texte, classe, action) => {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = classe;
  b.textContent = texte;
  b.dataset.action = ''; // écrit sur le serveur : désactivé hors connexion (hors-ligne.js)
  b.addEventListener('click', action);
  return b;
};

function suggestion(livre) {
  const li = document.createElement('li');
  li.className = 'suggestion';
  li.dataset.livreId = livre.id;
  const raison = document.createElement('span');
  raison.className = 'suggestion-raison';
  raison.textContent = livre.raison;
  // La carte (couverture, titre, auteur, série) ouvre la fiche complète.
  const fiche = carte(livre).firstElementChild;
  li.append(raison, fiche);
  if (livre.resume) {
    const resume = document.createElement('p');
    resume.className = 'suggestion-resume';
    resume.textContent = livre.resume;
    li.append(resume);
  }
  const pied = document.createElement('div');
  li.append(pied);
  poserBoutons(pied, livre);
  return li;
}

function poserBoutons(pied, livre) {
  if (livre.etat?.liste || livre.etat?.lu) {
    pied.className = 'suggestion-etat';
    pied.textContent = texteEtat(livre.etat);
    return;
  }
  pied.className = 'suggestion-boutons';
  pied.replaceChildren(
    bouton('💛 Ça me tente', 'action-principale', () => reagir(livre, 'tente', pied)),
    bouton('Pas pour moi', 'action-secondaire', () => reagir(livre, 'pas-pour-moi', pied)),
  );
}

async function reagir(livre, reaction, pied) {
  for (const b of pied.querySelectorAll('button')) b.disabled = true;
  try {
    const r = await api(`/api/suggestions/${livre.id}/reaction`, { method: 'PUT', corps: { reaction } });
    livre.etat = r.etat;
    annoncerEtat(livre.id, r.etat);
    if (reaction === 'pas-pour-moi') pied.closest('li').remove();
    else poserBoutons(pied, livre);
  } catch {
    for (const b of pied.querySelectorAll('button')) b.disabled = false;
    etat.textContent = 'Ça n’a pas marché. Vérifie la connexion et réessaie.';
  }
}

/** Affiche la série du jour ; avec `siNouveauJour`, seulement si le jour a changé (les « Encore » restent). */
async function charger({ siNouveauJour = false } = {}) {
  try {
    const r = await api('/api/suggestions');
    if (siNouveauJour && r.jour === jourAffiche) return;
    jourAffiche = r.jour;
    etat.textContent = r.message ?? '';
    liste.replaceChildren(...r.suggestions.map(suggestion));
    boutonEncore.hidden = r.suggestions.length === 0;
  } catch {
    etat.textContent = 'Impossible d’afficher tes suggestions pour l’instant.';
  }
}

boutonEncore.addEventListener('click', async () => {
  boutonEncore.disabled = true;
  try {
    const r = await api('/api/suggestions/encore', { method: 'POST' });
    if (r.jour !== jourAffiche) return charger();
    liste.append(...r.suggestions.map(suggestion));
    etat.textContent = r.message ?? '';
    if (!r.suggestions.length) boutonEncore.hidden = true;
    else liste.children[liste.children.length - r.suggestions.length]?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  } catch {
    etat.textContent = 'Pas d’autres idées pour l’instant. Vérifie la connexion et réessaie.';
  } finally {
    boutonEncore.disabled = false;
  }
});

// Un livre a changé d'état ailleurs (fiche, Ma liste) : la suggestion suit.
document.addEventListener('etat-livre', ({ detail: { id, etat: nouvel } }) => {
  const li = liste.querySelector(`[data-livre-id="${id}"]`);
  const pied = li?.lastElementChild;
  if (pied) poserBoutons(pied, { id, etat: nouvel });
});

// Le lendemain matin, si l'app est restée ouverte : la nouvelle série.
window.addEventListener('hashchange', () => {
  if (location.hash === '#decouvrir' || location.hash === '') charger({ siNouveauJour: true });
});
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') charger({ siNouveauJour: true });
});
// Au retour de la connexion, la série du jour peut enfin être tirée.
document.addEventListener('reseau', ({ detail: { enLigne } }) => {
  if (enLigne && !liste.children.length) charger();
});
charger();
