// Gabarits HTML de la carte cadeau : une carte A6 recto-verso, et la même
// carte centrée sur une feuille A4 avec traits de coupe.
// Module pur : il reçoit l'URL, le chat et les polices, il ne lit aucun fichier.
import QRCode from 'qrcode';

export const A6 = { largeur: 105, hauteur: 148 };
export const A4 = { largeur: 210, hauteur: 297 };
// Côté du symbole QR, hors zone de silence (4 modules de chaque côté en plus).
const QR_SYMBOLE_MM = 46;

const CONSIGNES = [
  'Ouvre l’appareil photo de ton téléphone.',
  'Vise ce QR code, puis touche le lien qui apparaît.',
  'Choisis « Ajouter à l’écran d’accueil ».',
];

/** QR code vectoriel (net à l'impression), zone de silence comprise. */
function qrSvg(url) {
  const qr = QRCode.create(url, { errorCorrectionLevel: 'M' });
  const n = qr.modules.size;
  const marge = 4;
  const total = n + 2 * marge;
  let d = '';
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      if (qr.modules.get(y, x)) d += `M${x + marge} ${y + marge}h1v1h-1z`;
    }
  }
  const cote = ((QR_SYMBOLE_MM * total) / n).toFixed(2);
  return `<svg class="qr" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${total} ${total}" `
    + `width="${cote}mm" height="${cote}mm" shape-rendering="crispEdges">`
    + `<rect width="${total}" height="${total}" fill="#fff"/><path d="${d}" fill="#000"/></svg>`;
}

const style = ({ nunito, fraunces }) => `
@font-face { font-family: 'Nunito'; src: url(${nunito}) format('woff2'); font-weight: 200 1000; font-display: block; }
@font-face { font-family: 'Fraunces'; src: url(${fraunces}) format('woff2'); font-weight: 100 900; font-display: block; }
:root { --papier:#fbf5e9; --papier-fonce:#f3e4c8; --encre:#3b2a20; --encre-douce:#6b5444;
  --terracotta:#b4532a; --sauge:#6f8a5e; }
* { box-sizing: border-box; }
html, body { margin: 0; padding: 0; background: #fff; }
body { font-family: 'Nunito', sans-serif; color: var(--encre);
  -webkit-print-color-adjust: exact; print-color-adjust: exact; }
.page { position: relative; overflow: hidden; break-after: page; }
.page:last-child { break-after: auto; }
.face { position: absolute; width: ${A6.largeur}mm; height: ${A6.hauteur}mm; overflow: hidden;
  background: var(--papier); display: flex; flex-direction: column; align-items: center; text-align: center; }
.face::before { content: ''; position: absolute; inset: 5mm; border: .5mm solid var(--papier-fonce);
  border-radius: 4mm; pointer-events: none; }
.recto { justify-content: center; padding: 10mm 9mm 14mm; }
.recto .chat { display: block; width: 74mm; height: 74mm; }
.recto .chat svg { display: block; width: 100%; height: 100%; }
.titre { font-family: 'Fraunces', serif; font-weight: 600; font-size: 25pt; line-height: 1.08;
  margin: 4mm 0 0; color: var(--encre); }
.titre em { display: block; font-style: normal; color: var(--terracotta); font-size: 30pt; }
.verso { justify-content: center; padding: 10mm 9mm 12mm; }
.marque { font-family: 'Fraunces', serif; font-weight: 600; font-size: 13pt; color: var(--terracotta); }
.qr-cadre { margin: 4mm 0 0; border-radius: 3mm; background: #fff; line-height: 0; overflow: hidden;
  box-shadow: 0 0 0 .6mm var(--papier-fonce); }
.qr { display: block; }
.consignes { list-style: none; margin: 5mm 0 0; padding: 0; text-align: left; counter-reset: etape;
  font-weight: 700; font-size: 10.5pt; line-height: 1.3; }
.consignes li { position: relative; padding-left: 7.5mm; margin: 0 0 2mm; counter-increment: etape; }
.consignes li::before { content: counter(etape); position: absolute; left: 0; top: -.2mm;
  width: 5.2mm; height: 5.2mm; border-radius: 50%; background: var(--terracotta); color: #fff;
  font-weight: 900; font-size: 8.5pt; line-height: 5.2mm; text-align: center; }
.coupe { position: absolute; background: #000; }
`;

const recto = (chat) => `<div class="face recto">
  <div class="chat">${chat}</div>
  <h1 class="titre">La bibliothèque<em>de Lili</em></h1>
</div>`;

const verso = (qr) => `<div class="face verso">
  <div class="marque">La bibliothèque de Lili</div>
  <div class="qr-cadre">${qr}</div>
  <ol class="consignes">${CONSIGNES.map((l) => `<li>${l}</li>`).join('')}</ol>
</div>`;

// Traits de coupe aux quatre coins, à 3 mm de la carte, 6 mm de long.
function traitsDeCoupe(x, y, l, h) {
  const ecart = 3, long = 6, ep = 0.2;
  const t = [];
  for (const cx of [x, x + l]) {
    for (const cy of [y, y + h]) {
      const hx = cx === x ? cx - ecart - long : cx + ecart;
      const vy = cy === y ? cy - ecart - long : cy + ecart;
      t.push(`<div class="coupe" style="left:${hx}mm;top:${cy - ep / 2}mm;width:${long}mm;height:${ep}mm"></div>`);
      t.push(`<div class="coupe" style="left:${cx - ep / 2}mm;top:${vy}mm;width:${ep}mm;height:${long}mm"></div>`);
    }
  }
  return t.join('');
}

const document = (format, css, pages) => `<!doctype html>
<html lang="fr"><head><meta charset="utf-8"><title>La bibliothèque de Lili</title>
<style>@page { size: ${format.largeur}mm ${format.hauteur}mm; margin: 0; }
.page { width: ${format.largeur}mm; height: ${format.hauteur}mm; }${css}</style>
</head><body>${pages.join('\n')}</body></html>`;

/**
 * Les deux documents HTML de la carte.
 * @param {{ url: string, chat: string, polices: { nunito: string, fraunces: string } }} o
 *   chat : le SVG de l'app ; polices : URL (data:) des woff2 de l'app.
 */
export function construireCarte({ url, chat, polices }) {
  const css = style(polices);
  const r = recto(chat);
  const v = verso(qrSvg(url));
  const placer = (face, x, y) => face.replace(/class="face (\w+)"/, `class="face $1" style="left:${x}mm;top:${y}mm"`);

  const a6 = document(A6, css, [
    `<div class="page">${placer(r, 0, 0)}</div>`,
    `<div class="page">${placer(v, 0, 0)}</div>`,
  ]);

  // Carte centrée sur la feuille : en recto-verso bord long, le verso est
  // retourné de gauche à droite, et une carte centrée retombe au même endroit.
  const x = (A4.largeur - A6.largeur) / 2;
  const y = (A4.hauteur - A6.hauteur) / 2;
  const coupe = traitsDeCoupe(x, y, A6.largeur, A6.hauteur);
  const a4 = document(A4, css, [
    `<div class="page">${placer(r, x, y)}${coupe}</div>`,
    `<div class="page">${placer(v, x, y)}${coupe}</div>`,
  ]);

  return { a6, a4 };
}
