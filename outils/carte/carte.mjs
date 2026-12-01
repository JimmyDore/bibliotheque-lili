// Produit la carte cadeau de La bibliothèque de Lili, en local, hors du repo.
//
//   npm run carte                         demande le code (saisie masquée)
//   pbpaste | npm run carte               ou le lit sur l'entrée standard
//   npm run carte -- --sortie <dossier>   autre dossier de sortie
//
// On donne le code du compte, ou l'URL /c/<code> entière que `npm run compte`
// a affichée. Le code n'est jamais affiché ni écrit ailleurs que dans le QR
// code des PDF, eux-mêmes refusés dans le repo.
// Sortie : bibliotheque-lili-carte.pdf (A6, recto puis verso),
// bibliotheque-lili-carte-a4.pdf (A4, traits de coupe, recto-verso bord long)
// et deux aperçus PNG. Le QR code de chaque PDF est ensuite décodé depuis un
// rendu PNG et comparé à l'URL attendue ; en cas d'écart, la commande échoue.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import jsQR from 'jsqr';
import { PNG } from 'pngjs';
import { construireCarte } from './gabarit.mjs';
import { URL_PRODUCTION } from '../../serveur/config.mjs';

const RACINE = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
export const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
export const SORTIE_DEFAUT = join(homedir(), 'Documents', 'bibliotheque-lili-donnees', 'carte');
const CODE_VALIDE = /^[a-z2-7]{32}$/;

const dataUri = (fichier, type) => `data:${type};base64,${readFileSync(fichier).toString('base64')}`;

function imprimer(html, pdf, travail) {
  const page = join(travail, 'page.html');
  writeFileSync(page, html, { mode: 0o600 });
  try {
    execFileSync(CHROME, [
      '--headless', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
      `--user-data-dir=${mkdtempSync(join(travail, 'chrome-'))}`, '--no-pdf-header-footer',
      '--virtual-time-budget=15000', `--print-to-pdf=${pdf}`, pathToFileURL(page).href,
    ], { stdio: 'ignore', timeout: 90000 });
  } finally {
    rmSync(page, { force: true });
  }
  if (!existsSync(pdf)) throw new Error(`Chrome n'a pas produit ${pdf}`);
}

/** Rend une page du PDF en PNG (pdftoppm, Poppler). */
function rendrePng(pdf, numero, png, dpi) {
  execFileSync('pdftoppm', ['-png', '-r', String(dpi), '-f', String(numero), '-l', String(numero),
    '-singlefile', pdf, png.replace(/\.png$/, '')], { stdio: 'ignore' });
  return png;
}

function decoderQr(png) {
  const image = PNG.sync.read(readFileSync(png));
  return jsQR(new Uint8ClampedArray(image.data), image.width, image.height)?.data ?? null;
}

/** Le code seul, qu'on lui donne le code ou l'URL /c/<code>. */
export function extraireCode(saisie) {
  const texte = String(saisie).trim();
  const code = texte.includes('/c/') ? texte.slice(texte.lastIndexOf('/c/') + 3).replace(/[/?#].*$/, '') : texte;
  if (!CODE_VALIDE.test(code)) throw new Error('ce n\'est ni un code de compte ni une URL /c/<code>.');
  return code;
}

/**
 * Produit les deux PDF dans `sortie`, puis relit le QR code de chacun.
 * @returns {{ a6: string, a4: string, verifications: { pdf: string, ok: boolean }[] }}
 */
export function produireCarte({ code, sortie = SORTIE_DEFAUT, urlBase = URL_PRODUCTION }) {
  code = extraireCode(code);
  const dossier = resolve(sortie);
  if (dossier === RACINE || dossier.startsWith(RACINE + '/')) throw new Error('le dossier de sortie doit être hors du repo.');
  if (!existsSync(CHROME)) throw new Error(`Chrome introuvable : ${CHROME}`);
  mkdirSync(dossier, { recursive: true });

  const url = `${urlBase.replace(/\/+$/, '')}/c/${code}`;
  const { a6, a4 } = construireCarte({
    url,
    chat: readFileSync(join(RACINE, 'app', 'chat.svg'), 'utf8'),
    polices: {
      nunito: dataUri(join(RACINE, 'app', 'polices', 'nunito.woff2'), 'font/woff2'),
      fraunces: dataUri(join(RACINE, 'app', 'polices', 'fraunces.woff2'), 'font/woff2'),
    },
  });

  const pdfA6 = join(dossier, 'bibliotheque-lili-carte.pdf');
  const pdfA4 = join(dossier, 'bibliotheque-lili-carte-a4.pdf');
  const travail = mkdtempSync(join(tmpdir(), 'carte-lili-'));
  try {
    imprimer(a6, pdfA6, travail);
    imprimer(a4, pdfA4, travail);
    const verifications = [pdfA6, pdfA4].map((pdf) => {
      const lue = decoderQr(rendrePng(pdf, 2, join(travail, 'verif.png'), 300));
      return { pdf, ok: lue === url };
    });
    for (const [page, face] of [[1, 'recto'], [2, 'verso']]) {
      rendrePng(pdfA6, page, join(dossier, `apercu-${face}.png`), 150);
    }
    return { a6: pdfA6, a4: pdfA4, verifications };
  } finally {
    rmSync(travail, { recursive: true, force: true });
  }
}

/** Lit le code sur l'entrée standard, ou le demande sans l'afficher. */
async function lireCode() {
  if (!process.stdin.isTTY) return readFileSync(0, 'utf8');
  process.stderr.write('Code du compte (ou URL /c/…) : ');
  process.stdin.setRawMode(true);
  process.stdin.resume();
  let saisie = '';
  for await (const morceau of process.stdin) {
    for (const c of morceau.toString('utf8')) {
      if (c === '\u0003') process.exit(130);
      if (c === '\r' || c === '\n') {
        process.stdin.setRawMode(false);
        process.stdin.pause();
        process.stderr.write('\n');
        return saisie;
      }
      saisie = c === '\u007f' ? saisie.slice(0, -1) : saisie + c;
    }
  }
  return saisie;
}

async function principal() {
  const { values } = parseArgs({ options: { sortie: { type: 'string', default: SORTIE_DEFAUT } } });
  try {
    execFileSync('which', ['pdftoppm'], { stdio: 'ignore' });
  } catch {
    throw new Error('pdftoppm introuvable (brew install poppler), il sert à vérifier le QR code.');
  }
  const { a6, a4, verifications } = produireCarte({ code: await lireCode(), sortie: values.sortie });
  console.log('Vérification des QR codes (rendu PNG du PDF, décodage local) :');
  for (const v of verifications) console.log(`  ${v.ok ? 'OK ' : 'KO '} ${v.pdf}`);
  console.log(`Carte A6 : ${a6}\nFeuille A4 à découper (recto-verso bord long, taille réelle) : ${a4}`);
  if (verifications.some((v) => !v.ok)) throw new Error('un QR code ne redonne pas l\'URL attendue. Ne pas imprimer.');
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  principal().catch((e) => {
    console.error(`Carte : ${e.message}`);
    process.exit(1);
  });
}
