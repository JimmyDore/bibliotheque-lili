// Déjà lus : l'onglet (rangé du plus récent au plus ancien, avec sa
// recherche), la partie « lecture » de la fiche (avis, petit mot, « Pas encore
// lu », suppression) et la feuille d'avis qui suit « Je l'ai lu ».
import { AVIS, api, annoncerEtat } from './etat.js';
import { carte } from './chercher.js';
import { bouton } from './rendu.js';

const panneau = document.querySelector('[data-panneau="lus"]');
const resultats = panneau.querySelector('[data-lus-resultats]');
const vide = panneau.querySelector('[data-lus-vide]');
const etatLus = panneau.querySelector('[data-lus-etat]');
const recherche = panneau.querySelector('[data-lus-recherche]');
const champ = recherche.querySelector('input');
const zoneFiche = document.querySelector('[data-fiche-lu]');
const feuille = document.querySelector('[data-feuille-avis]');

/** Appelle l'API, met l'état à jour partout ; rend vrai si tout s'est bien passé. */
async function changer(livre, url, init) {
  try {
    const { etat } = await api(url, init);
    livre.etat = etat;
    annoncerEtat(livre.id, etat);
    return true;
  } catch {
    const message = 'Ça n’a pas marché. Vérifie la connexion et réessaie.';
    etatLus.textContent = message;
    const etatMot = zoneFiche.querySelector('[data-mot-etat]');
    if (etatMot) etatMot.textContent = message;
    return false;
  }
}

const noter = (livre, corps) => changer(livre, `/api/lus/${livre.id}`, { method: 'PUT', corps });
/** Toucher l'avis déjà choisi le retire. */
const basculerAvis = (livre, code) => noter(livre, { avis: livre.etat?.lu?.avis === code ? null : code });

/** « Je l'ai lu » : le livre passe dans Déjà lus, puis on demande l'avis. */
export async function jeLaiLu(livre) {
  if (await changer(livre, `/api/lus/${livre.id}`, { method: 'PUT' })) ouvrirFeuilleAvis(livre);
}

/** Les deux boutons d'avis, pressés selon l'avis du livre. */
function boutonsAvis(livre, classe, { apres, nomCache } = {}) {
  return AVIS.map(({ code, libelle, icone }) => {
    const choisir = async () => {
      if ((await basculerAvis(livre, code)) && apres) apres();
    };
    const b = bouton(libelle, classe, choisir, { icone, nomCache });
    b.setAttribute('aria-pressed', String(livre.etat?.lu?.avis === code));
    return b;
  });
}

// Feuille « Tu as aimé ? », juste après « Je l'ai lu ».
function ouvrirFeuilleAvis(livre) {
  feuille.querySelector('[data-feuille-avis-livre]').textContent = livre.titre;
  feuille.querySelector('[data-feuille-avis-choix]').replaceChildren(...boutonsAvis(livre, 'feuille-statut', { apres: () => feuille.close() }));
  feuille.showModal();
}
feuille.querySelector('[data-feuille-avis-plus-tard]').addEventListener('click', () => feuille.close());
window.addEventListener('popstate', () => {
  if (feuille.open) feuille.close();
});

// Partie « lecture » de la fiche.
let livreFiche = null;
function poserLecture(livre) {
  livreFiche = livre;
  const lu = livre.etat?.lu;
  if (!lu) {
    zoneFiche.replaceChildren();
    return;
  }
  const marque = document.createElement('p');
  marque.className = 'fiche-etat';
  marque.textContent = 'Déjà lu';

  const avis = document.createElement('div');
  avis.className = 'avis';
  avis.setAttribute('role', 'group');
  avis.setAttribute('aria-label', 'Mon avis');
  avis.append(...boutonsAvis(livre, 'avis-bouton'));

  const mot = document.createElement('form');
  mot.className = 'petit-mot';
  mot.dataset.action = '';
  const label = document.createElement('label');
  label.htmlFor = 'petit-mot';
  label.textContent = 'Mon petit mot';
  const zone = document.createElement('textarea');
  zone.id = 'petit-mot';
  zone.rows = 3;
  zone.maxLength = 2000;
  zone.value = lu.mot ?? '';
  zone.placeholder = 'Ce que j’en ai pensé… (le micro du clavier marche aussi)';
  const etatMot = document.createElement('p');
  etatMot.className = 'etat';
  etatMot.dataset.motEtat = '';
  etatMot.setAttribute('aria-live', 'polite');
  const enregistrer = document.createElement('button');
  enregistrer.type = 'submit';
  enregistrer.className = 'action-secondaire';
  enregistrer.dataset.action = '';
  enregistrer.textContent = 'Enregistrer mon mot';
  mot.append(label, zone, enregistrer, etatMot);
  mot.addEventListener('submit', async (evenement) => {
    evenement.preventDefault();
    zone.blur();
    if (await noter(livre, { mot: zone.value })) {
      zoneFiche.querySelector('[data-mot-etat]').textContent = 'Enregistré';
    }
  });

  const autres = document.createElement('div');
  autres.className = 'fiche-actions';
  autres.append(
    bouton('Pas encore lu', 'action-secondaire', () => changer(livre, `/api/lus/${livre.id}/pas-encore-lu`, { method: 'POST' }), { icone: 'signet' }),
    bouton('Retirer de mes lectures', 'action-discrete', () => {
      if (confirm(`Retirer « ${livre.titre} » de tes lectures ?`)) changer(livre, `/api/lus/${livre.id}`, { method: 'DELETE' });
    }),
  );
  zoneFiche.replaceChildren(marque, avis, mot, autres);
}
document.addEventListener('fiche-ouverte', ({ detail }) => poserLecture(detail));

// Onglet Déjà lus.
function ligne(livre) {
  const li = carte(livre);
  li.classList.add('lecture');
  const avis = document.createElement('div');
  avis.className = 'avis';
  avis.setAttribute('role', 'group');
  avis.setAttribute('aria-label', `Mon avis sur ${livre.titre}`);
  avis.append(...boutonsAvis(livre, 'avis-bouton', { nomCache: true }));
  li.append(avis);
  return li;
}

let numero = 0; // ignore les réponses d'une recherche dépassée
async function charger() {
  const q = champ.value.trim();
  const moi = ++numero;
  let livres;
  try {
    ({ livres } = await api(q ? `/api/lus?${new URLSearchParams({ q })}` : '/api/lus'));
  } catch {
    if (moi === numero) etatLus.textContent = 'Impossible d’afficher tes lectures pour l’instant.';
    return;
  }
  if (moi !== numero) return;
  vide.hidden = livres.length > 0 || Boolean(q);
  recherche.hidden = !livres.length && !q;
  etatLus.textContent = q ? (livres.length ? `${livres.length} livre${livres.length > 1 ? 's' : ''} lu${livres.length > 1 ? 's' : ''} pour « ${q} ».` : `Aucune lecture pour « ${q} ».`) : '';
  resultats.replaceChildren(...livres.map(ligne));
}

let attente;
champ.addEventListener('input', () => {
  clearTimeout(attente);
  attente = setTimeout(charger, 250);
});
recherche.addEventListener('submit', (evenement) => {
  evenement.preventDefault();
  champ.blur();
  charger();
});

document.addEventListener('etat-livre', ({ detail: { id, etat } }) => {
  if (livreFiche?.id === id) poserLecture({ ...livreFiche, etat });
  charger();
});
window.addEventListener('hashchange', () => {
  if (location.hash === '#lus') charger();
});
// Retour de la connexion : la liste se remet à jour.
document.addEventListener('reseau', ({ detail }) => {
  if (detail.enLigne) charger();
});
charger();
