// Ma liste : l'onglet, l'action « Ajouter à ma liste » de la fiche et la
// feuille à gros boutons qui change le statut d'un livre.
import { STATUTS, libelleStatut, texteEtat, api, annoncerEtat } from './etat.js';
import { carte } from './chercher.js';
import { jeLaiLu } from './lus.js';

const panneau = document.querySelector('[data-panneau="liste"]');
const groupes = panneau.querySelector('[data-liste-groupes]');
const vide = panneau.querySelector('[data-liste-vide]');
const etatListe = panneau.querySelector('[data-liste-etat]');
const actions = document.querySelector('[data-fiche-actions]');
const feuille = document.querySelector('[data-feuille-statut]');
const choix = feuille.querySelector('[data-feuille-choix]');

/** Le livre dont la feuille règle le statut. */
let livreFeuille = null;

const bouton = (texte, classe, action) => {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = classe;
  b.textContent = texte;
  b.dataset.action = ''; // écrit sur le serveur : désactivé hors connexion (hors-ligne.js)
  b.addEventListener('click', action);
  return b;
};

async function changer(livre, requete) {
  try {
    const { etat } = await requete();
    livre.etat = etat;
    annoncerEtat(livre.id, etat);
    return true;
  } catch {
    etatListe.textContent = 'Ça n’a pas marché. Vérifie la connexion et réessaie.';
    return false;
  }
}

const ajouter = (livre) => changer(livre, () => api(`/api/liste/${livre.id}`, { method: 'PUT' }));
const choisirStatut = (livre, statut) => changer(livre, () => api(`/api/liste/${livre.id}`, { method: 'PUT', corps: { statut } }));
const retirer = (livre) => changer(livre, () => api(`/api/liste/${livre.id}`, { method: 'DELETE' }));

// Feuille de statut : quatre gros boutons, « Retirer » et « Annuler ».
function ouvrirFeuille(livre) {
  livreFeuille = livre;
  feuille.querySelector('[data-feuille-livre]').textContent = livre.titre;
  const actuel = livre.etat?.liste?.statut;
  choix.replaceChildren(
    ...STATUTS.map(({ code, libelle, icone }) => {
      const b = bouton(`${icone} ${libelle}`, 'feuille-statut', async () => {
        if (await choisirStatut(livre, code)) feuille.close();
      });
      b.setAttribute('aria-pressed', String(code === actuel));
      return b;
    }),
  );
  feuille.showModal();
}

feuille.querySelector('[data-feuille-retirer]').addEventListener('click', async () => {
  if (await retirer(livreFeuille)) feuille.close();
});
feuille.querySelector('[data-feuille-annuler]').addEventListener('click', () => feuille.close());
// Le retour d'Android ferme aussi la fiche en dessous : la feuille suit.
window.addEventListener('popstate', () => {
  if (feuille.open) feuille.close();
});

// Actions de la fiche selon l'état du livre. Un livre lu a les siennes (lus.js).
let livreFiche = null;
function poserActions(livre) {
  livreFiche = livre;
  const lu = bouton('📖 Je l’ai lu', 'action-secondaire', () => jeLaiLu(livre));
  if (livre.etat?.lu) {
    actions.replaceChildren();
    return;
  }
  if (!livre.etat?.liste) {
    actions.replaceChildren(bouton('＋ Ajouter à ma liste', 'action-principale', () => ajouter(livre)), lu);
    return;
  }
  const marque = document.createElement('p');
  marque.className = 'fiche-etat';
  marque.textContent = texteEtat(livre.etat);
  actions.replaceChildren(marque, bouton('Changer le statut', 'action-secondaire', () => ouvrirFeuille(livre)), lu);
}
document.addEventListener('fiche-ouverte', ({ detail }) => poserActions(detail));

// Onglet Ma liste, regroupé par statut, « à chercher » en premier.
function ligne(livre) {
  const li = carte(livre);
  li.classList.add('envie');
  const boutons = document.createElement('div');
  boutons.className = 'envie-boutons';
  boutons.append(
    bouton('📖 Je l’ai lu', 'envie-statut', () => jeLaiLu(livre)),
    bouton(`${libelleStatut(livre.etat.liste.statut)} · changer`, 'envie-statut', () => ouvrirFeuille(livre)),
  );
  li.append(boutons);
  return li;
}

async function charger() {
  let livres;
  try {
    ({ livres } = await api('/api/liste'));
  } catch {
    etatListe.textContent = 'Impossible d’afficher ta liste pour l’instant.';
    return;
  }
  etatListe.textContent = '';
  vide.hidden = livres.length > 0;
  groupes.replaceChildren(
    ...STATUTS.flatMap(({ code, libelle }) => {
      const dedans = livres.filter((l) => l.etat.liste.statut === code);
      if (!dedans.length) return [];
      const section = document.createElement('section');
      section.className = 'groupe-statut';
      const titre = document.createElement('h2');
      titre.textContent = `${libelle} (${dedans.length})`;
      const ul = document.createElement('ul');
      ul.className = 'resultats';
      ul.append(...dedans.map(ligne));
      section.append(titre, ul);
      return [section];
    }),
  );
}

document.addEventListener('etat-livre', ({ detail: { id, etat } }) => {
  if (livreFiche?.id === id) poserActions({ ...livreFiche, etat });
  charger();
});
window.addEventListener('hashchange', () => {
  if (location.hash === '#liste') charger();
});
// Retour de la connexion : la liste se remet à jour.
document.addEventListener('reseau', ({ detail }) => {
  if (detail.enLigne) charger();
});
charger();
