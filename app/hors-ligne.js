// Mode consultation, hors connexion. Mécanisme commun à toute l'app :
//
// - <html data-hors-ligne> est posé tant que le réseau manque : par le
//   navigateur (événements online/offline) et par api() (app/etat.js), qui
//   signale une réponse tirée du cache du service worker ou un échec réseau.
// - Tout élément marqué `data-action` (bouton, lien, formulaire) est une
//   action qui écrit sur le serveur : hors connexion, il est grisé (style.css)
//   et un toucher montre un message doux au lieu de lancer l'action.
//   Un nouvel écran n'a qu'à marquer ses boutons d'action.
// - L'événement `reseau` ({ detail: { enLigne } }) prévient du changement,
//   pour recharger une liste au retour de la connexion par exemple.
const MESSAGE = 'Pas de réseau pour l’instant : tu peux tout consulter, et tu pourras changer tes livres dès que la connexion revient.';
const racine = document.documentElement;
let horsLigne = navigator.onLine === false;

export const estHorsLigne = () => horsLigne;

/** À appeler après chaque échange avec le serveur : vrai si le réseau a répondu. */
export function signalerReseau(enLigne) {
  if (horsLigne === !enLigne) return;
  horsLigne = !enLigne;
  appliquer();
  document.dispatchEvent(new CustomEvent('reseau', { detail: { enLigne } }));
}

function appliquer() {
  racine.toggleAttribute('data-hors-ligne', horsLigne);
  bandeau.hidden = !horsLigne;
}

// Bandeau discret sous l'en-tête, tant que le réseau manque.
const bandeau = document.createElement('p');
bandeau.className = 'bandeau-hors-ligne';
bandeau.setAttribute('role', 'status');
bandeau.textContent = 'Hors connexion · tu vois tes livres tels qu’ils étaient la dernière fois.';
(document.querySelector('header') ?? document.body).after(bandeau);

// Bulle passagère, pour une action touchée hors connexion (ou tout autre petit mot).
const bulle = document.createElement('p');
bulle.className = 'bulle';
bulle.setAttribute('role', 'status');
bulle.setAttribute('aria-live', 'polite');
bulle.hidden = true;
document.body.append(bulle);
let minuterie;

/** Affiche un message doux quelques secondes, au-dessus de la barre d'onglets. */
export function direDoucement(message) {
  // Une fiche ou une feuille ouverte passe au-dessus de tout : la bulle s'y glisse.
  const ouverte = [...document.querySelectorAll('dialog[open]')].pop();
  (ouverte ?? document.body).append(bulle);
  bulle.textContent = message;
  bulle.hidden = false;
  clearTimeout(minuterie);
  minuterie = setTimeout(() => {
    bulle.hidden = true;
  }, 5000);
}

// Garde : hors connexion, une action ne part pas. En phase de capture, avant
// les écouteurs des écrans.
document.addEventListener(
  'click',
  (evenement) => {
    if (!horsLigne || !evenement.target.closest?.('[data-action]:not(form)')) return;
    evenement.preventDefault();
    evenement.stopImmediatePropagation();
    direDoucement(MESSAGE);
  },
  true,
);
document.addEventListener(
  'submit',
  (evenement) => {
    if (!horsLigne) return;
    if (!evenement.target.matches('[data-action]') && !evenement.submitter?.matches('[data-action]')) return;
    evenement.preventDefault();
    evenement.stopImmediatePropagation();
    direDoucement(MESSAGE);
  },
  true,
);

addEventListener('online', () => signalerReseau(true));
addEventListener('offline', () => signalerReseau(false));
appliquer();
