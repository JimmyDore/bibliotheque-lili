// Éléments communs aux écrans : icônes (traces dans index.html, <symbol
// id="i-…">), boutons d'action, et fond tiré d'une couverture.

const SVG = 'http://www.w3.org/2000/svg';

export function icone(nom) {
  const svg = document.createElementNS(SVG, 'svg');
  svg.setAttribute('class', `icone icone-${nom}`);
  svg.setAttribute('aria-hidden', 'true');
  const trace = document.createElementNS(SVG, 'use');
  trace.setAttribute('href', `#i-${nom}`);
  svg.append(trace);
  return svg;
}

/**
 * Un bouton qui écrit sur le serveur (data-action : désactivé hors connexion,
 * hors-ligne.js). Avec `nomCache`, seule l'icône se voit ; le texte reste lu
 * par les lecteurs d'écran.
 */
export function bouton(texte, classe, action, { icone: nom, nomCache = false } = {}) {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = classe;
  if (nom) b.append(icone(nom));
  if (nomCache) b.setAttribute('aria-label', texte);
  else b.append(texte);
  b.dataset.action = '';
  b.addEventListener('click', action);
  return b;
}

/** Donne à un élément le fond flou de la couverture d'un livre. */
export function teinter(element, couverture) {
  element.classList.add('teinte');
  element.style.setProperty('--couverture', `url("${couverture}")`);
}
