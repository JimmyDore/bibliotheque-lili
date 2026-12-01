// Couverture dessinée pour un livre sans image : titre, auteur, série et tome
// sur une couleur tirée de l'auteur (le même auteur garde la même couleur).
import { normaliser } from './catalogue/index.mjs';

const echapper = (s) =>
  String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

/** Couleur stable pour un auteur : une teinte chaude ou douce, assez sombre pour un texte crème. */
export function couleurAuteur(auteur) {
  let h = 0;
  for (const c of normaliser(auteur) || '?') h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return `hsl(${h % 360} 38% 34%)`;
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
  const yTitre = 150 - (lignesTitre.length - 1) * (taille * 0.6);
  const titreSvg = lignesTitre
    .map((l, i) => `<tspan x="150" y="${Math.round(yTitre + i * taille * 1.2)}">${echapper(l)}</tspan>`)
    .join('');
  const mentionSerie = serie ? `${serie}${tome ? ` · tome ${tome}` : ''}` : '';
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 300 450" width="300" height="450" role="img" aria-label="${echapper(titre)}">
<rect width="300" height="450" fill="${fond}"/>
<rect x="14" y="14" width="272" height="422" fill="none" stroke="#fbf5e9" stroke-opacity=".55" stroke-width="2" rx="6"/>
<text fill="#fbf5e9" font-family="Fraunces, Georgia, serif" font-weight="600" font-size="${taille}" text-anchor="middle">${titreSvg}</text>
${mentionSerie ? `<text x="150" y="330" fill="#fbf5e9" fill-opacity=".85" font-family="Nunito, system-ui, sans-serif" font-size="17" text-anchor="middle">${echapper(lignes(mentionSerie, 28, 1)[0])}</text>` : ''}
<text x="150" y="395" fill="#fbf5e9" font-family="Nunito, system-ui, sans-serif" font-weight="700" font-size="20" text-anchor="middle">${echapper(lignes(auteur, 24, 1)[0] ?? '')}</text>
</svg>`;
}
