// Navigation entre les 4 onglets par l'ancre de l'adresse (#decouvrir,
// #chercher, #liste, #lus). À découvrir s'ouvre par défaut.
const ONGLETS = ['decouvrir', 'chercher', 'liste', 'lus'];
const PAR_DEFAUT = 'decouvrir';

function afficher() {
  const demande = location.hash.slice(1);
  const actif = ONGLETS.includes(demande) ? demande : PAR_DEFAUT;
  for (const panneau of document.querySelectorAll('[data-panneau]')) {
    panneau.hidden = panneau.dataset.panneau !== actif;
  }
  for (const lien of document.querySelectorAll('[data-onglet]')) {
    if (lien.dataset.onglet === actif) lien.setAttribute('aria-current', 'page');
    else lien.removeAttribute('aria-current');
  }
  window.scrollTo(0, 0);
}

window.addEventListener('hashchange', afficher);
afficher();
