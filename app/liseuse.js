// Ma liseuse : les livres téléchargés, pas encore lus, repliés par auteur. Les
// cartes d'un auteur ne se dessinent qu'à l'ouverture (il y a des centaines de livres).
import { api } from './etat.js';
import { carte } from './chercher.js';
import { jeLaiLu } from './lus.js';
import { ajouter } from './liste.js';
import { bouton } from './rendu.js';

const panneau = document.querySelector('[data-panneau="liseuse"]');
const zone = panneau.querySelector('[data-liseuse-auteurs]');
const intro = panneau.querySelector('[data-liseuse-intro]');
const etat = panneau.querySelector('[data-liseuse-etat]');

let livres = [];
let chargee = false;

function ligne(livre) {
  const li = carte(livre);
  li.classList.add('envie');
  const boutons = document.createElement('div');
  boutons.className = 'envie-boutons';
  boutons.append(bouton('Je l’ai lu', 'envie-statut', () => jeLaiLu(livre), { icone: 'livre' }));
  if (!livre.etat.liste) boutons.append(bouton('Dans ma liste', 'envie-statut', () => ajouter(livre), { icone: 'plus' }));
  li.append(boutons);
  return li;
}

function dessiner() {
  const ouverts = new Set([...zone.querySelectorAll('details[open]')].map((d) => d.dataset.auteur));
  intro.hidden = false;
  intro.textContent = livres.length
    ? `${livres.length} livre${livres.length > 1 ? 's' : ''} téléchargé${livres.length > 1 ? 's' : ''}, à lire quand tu veux.`
    : 'Aucun livre sur ta liseuse pour l’instant.';
  const parAuteur = Map.groupBy ? Map.groupBy(livres, (l) => l.auteur) : new Map();
  if (!Map.groupBy) for (const l of livres) parAuteur.set(l.auteur, [...(parAuteur.get(l.auteur) ?? []), l]);
  zone.replaceChildren(
    ...[...parAuteur].map(([auteur, siens]) => {
      const details = document.createElement('details');
      details.className = 'auteur-liseuse';
      details.dataset.auteur = auteur;
      const titre = document.createElement('summary');
      const nombre = document.createElement('span');
      nombre.textContent = siens.length;
      titre.append(auteur || 'Auteur inconnu', nombre);
      const ul = document.createElement('ul');
      ul.className = 'resultats';
      const remplir = () => {
        if (details.open && !ul.children.length) ul.append(...siens.map(ligne));
      };
      details.addEventListener('toggle', remplir);
      details.append(titre, ul);
      if (ouverts.has(auteur)) {
        details.open = true;
        remplir();
      }
      return details;
    }),
  );
}

async function charger() {
  try {
    ({ livres } = await api('/api/liseuse'));
  } catch {
    etat.textContent = 'Impossible d’afficher ta liseuse pour l’instant.';
    return;
  }
  chargee = true;
  etat.textContent = '';
  dessiner();
}

const montree = () => location.hash === '#liseuse';
window.addEventListener('hashchange', () => {
  if (montree()) charger();
});
document.addEventListener('reseau', ({ detail }) => {
  if (detail.enLigne && montree()) charger();
});
// Lu, retiré ou ajouté à Ma liste : la liseuse suit, sans se replier.
document.addEventListener('etat-livre', ({ detail: { id, etat: nouvel } }) => {
  const livre = livres.find((l) => l.id === id);
  if (!chargee || !livre) return;
  livre.etat = nouvel;
  if (!nouvel.liseuse) livres = livres.filter((l) => l.id !== id);
  dessiner();
});
if (montree()) charger();
