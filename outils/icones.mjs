// Génère les icônes PNG de la PWA à partir du chat (app/chat.svg), avec Chrome
// sans interface. À relancer à la main si le chat change ; les PNG sont commités.
//
//   node outils/icones.mjs
//
// - app/icones/icone-192.png et icone-512.png (purpose any) : le chat sur un
//   carré crème aux coins arrondis, fond transparent autour ;
// - app/icones/icone-masquable-192.png et -512 (purpose maskable) : fond crème
//   plein, chat réduit pour tenir dans la zone de sécurité (cercle de 80 % de
//   la largeur au centre), quelle que soit la forme découpée par le téléphone ;
// - app/icones/apple-touch-icon.png (180) : comme la masquable, iOS arrondit
//   lui-même les coins et n'aime pas la transparence.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const racine = fileURLToPath(new URL('..', import.meta.url));
const source = readFileSync(join(racine, 'app/chat.svg'), 'utf8');
const sortie = join(racine, 'app/icones');
const CHROME = process.env.CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
if (!existsSync(CHROME)) throw new Error(`Chrome introuvable : ${CHROME} (variable CHROME)`);

const dessin = /<svg[^>]*viewBox="0 0 200 200"[^>]*>([\s\S]*)<\/svg>/.exec(source)?.[1];
if (!dessin) throw new Error('Dessin du chat introuvable dans app/chat.svg');
const PAPIER = '#fbf5e9';

// Le chat et sa pile occupent x 26..174, y 26..180 du viewBox (centre 100 ;
// 103). Le point le plus loin de ce centre (un coin du livre du bas) en est à
// 107 unités : à l'échelle 1,8 il reste à 193 px du centre, sous le rayon de
// sécurité (204,8 px sur 512).
const [cx, cy] = [100, 103];
const chat = (echelle) =>
  `<svg x="${256 - cx * echelle}" y="${256 - cy * echelle}" width="${200 * echelle}" height="${200 * echelle}" viewBox="0 0 200 200">${dessin}</svg>`;

const arrondie = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="512" height="512">
  <rect width="512" height="512" rx="112" fill="${PAPIER}"/>
  ${chat(2.1)}
</svg>`;

const masquable = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="512" height="512">
  <rect width="512" height="512" fill="${PAPIER}"/>
  ${chat(1.8)}
</svg>`;

mkdirSync(sortie, { recursive: true });
const temp = mkdtempSync(join(tmpdir(), 'lili-icones-'));
try {
  const rendre = (svg, taille, nom) => {
    const page = join(temp, `${nom}.html`);
    writeFileSync(
      page,
      `<!doctype html><style>html,body{margin:0;background:transparent}img{display:block;width:${taille}px;height:${taille}px}</style>` +
        `<img src="data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}">`,
    );
    execFileSync(
      CHROME,
      ['--headless=new', '--disable-gpu', '--hide-scrollbars', '--force-device-scale-factor=1', '--default-background-color=00000000',
        `--window-size=${taille},${taille}`, `--screenshot=${join(sortie, nom)}`, `file://${page}`],
      { stdio: 'ignore' },
    );
    console.log(`app/icones/${nom}`);
  };
  rendre(arrondie, 192, 'icone-192.png');
  rendre(arrondie, 512, 'icone-512.png');
  rendre(masquable, 192, 'icone-masquable-192.png');
  rendre(masquable, 512, 'icone-masquable-512.png');
  rendre(masquable, 180, 'apple-touch-icon.png');
} finally {
  rmSync(temp, { recursive: true, force: true });
}
