// Navigation par l'ancre de l'adresse. Quatre onglets : À découvrir (par défaut),
// Nouveautés, Chercher et Mes livres, qui a trois rayons : #liste, #lus et #liseuse.
const RAYONS = ['liste', 'lus', 'liseuse'];
const PANNEAUX = ['decouvrir', 'nouveautes', 'chercher', ...RAYONS];
const PAR_DEFAUT = 'decouvrir';

function marquer(liens, cle, actif) {
  for (const lien of liens) {
    if (lien.dataset[cle] === actif) lien.setAttribute('aria-current', 'page');
    else lien.removeAttribute('aria-current');
  }
}

function afficher() {
  const demande = location.hash.slice(1);
  const actif = PANNEAUX.includes(demande) ? demande : PAR_DEFAUT;
  for (const panneau of document.querySelectorAll('[data-panneau]')) {
    panneau.hidden = panneau.dataset.panneau !== actif;
  }
  document.querySelector('[data-mes-livres]').hidden = !RAYONS.includes(actif);
  marquer(document.querySelectorAll('[data-rayon]'), 'rayon', actif);
  marquer(document.querySelectorAll('[data-onglet]'), 'onglet', RAYONS.includes(actif) ? 'mes-livres' : actif);
  window.scrollTo(0, 0);
}

window.addEventListener('hashchange', afficher);
afficher();
