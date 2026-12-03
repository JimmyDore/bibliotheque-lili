// Couverture dessinée pour un livre sans image : titre, auteur, série et tome
// sur une couleur tirée de l'auteur (le même auteur garde la même couleur), avec
// le pli du dos. Un SVG affiché par <img> ne charge pas de police : celle du système.
import { normaliser } from './catalogue/index.mjs';

const echapper = (s) =>
  String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

/** Couleur stable pour un auteur : assez sombre pour un texte blanc. */
export function couleurAuteur(auteur) {
  let h = 0;
  for (const c of normaliser(auteur) || '?') h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return `hsl(${h % 360} 42% 30%)`;
}

// Coupe un texte en lignes d'environ `largeur` caractères.
function lignes(texte, largeur, max) {
  const mots = String(texte).split(/\s+/).filter(Boolean);
  const sortie = [];
  let ligne = '';
  for (const mot of mots) {
    if (ligne && (ligne + ' ' + mot).length > largeur) {
      sortie.push(ligne);
      ligne = mot;
    } else ligne = ligne ? `${ligne} ${mot}` : mot;
  }
  if (ligne) sortie.push(ligne);
  if (sortie.length > max) {
    sortie.length = max;
    sortie[max - 1] = `${sortie[max - 1].replace(/[\s,;:.]+$/, '')}…`;
  }
  return sortie;
}

/** SVG 300 × 450. */
export function couvertureDessinee({ titre, auteur, serie, tome }) {
  const fond = couleurAuteur(auteur);
  const lignesTitre = lignes(titre, 16, 5);
  const taille = lignesTitre.some((l) => l.length > 13) ? 30 : 36;
  const titreSvg = lignesTitre
    .map((l, i) => `<tspan x="38" y="${Math.round(84 + i * taille * 1.16)}">${echapper(l)}</tspan>`)
    .join('');
  const mentionSerie = serie ? `${serie}${tome ? ` · tome ${tome}` : ''}` : '';
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 300 450" width="300" height="450" role="img" aria-label="${echapper(titre)}">
<rect width="300" height="450" fill="${fond}"/>
<linearGradient id="pli"><stop stop-opacity=".35"/><stop offset=".05" stop-opacity=".05"/><stop offset=".07" stop-color="#fff" stop-opacity=".16"/><stop offset=".1" stop-color="#fff" stop-opacity="0"/></linearGradient>
<rect width="300" height="450" fill="url(#pli)"/>
<g fill="#fff" font-family="system-ui, sans-serif">
<text font-weight="700" letter-spacing="-.8" font-size="${taille}">${titreSvg}</text>
${mentionSerie ? `<text x="38" y="372" fill-opacity=".85" font-size="17">${echapper(lignes(mentionSerie, 27, 1)[0])}</text>` : ''}
<text x="38" y="408" font-weight="600" font-size="20">${echapper(lignes(auteur, 22, 1)[0] ?? '')}</text>
</g>
</svg>`;
}
