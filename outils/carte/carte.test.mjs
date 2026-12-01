// La carte cadeau, produite pour de vrai (Chrome sans interface) avec un code
// fictif, dans un dossier temporaire. Le QR code est décodé ici, indépendamment
// de la vérification que fait la commande elle-même.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import jsQR from 'jsqr';
import { PNG } from 'pngjs';
import { CHROME, produireCarte } from './carte.mjs';

const RACINE = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const CODE_FICTIF = 'abcdefghijklmnopqrstuvwxyz234567';

const outilsPresents = (() => {
  try {
    execFileSync('which', ['pdftoppm'], { stdio: 'ignore' });
    return existsSync(CHROME);
  } catch {
    return false;
  }
})();
const sansOutils = outilsPresents ? false : 'Chrome ou pdftoppm absent';

function nombreDePages(pdf) {
  const info = execFileSync('pdfinfo', [pdf], { encoding: 'utf8' });
  return Number(/^Pages:\s+(\d+)/m.exec(info)[1]);
}

function lireQr(pdf, page, dossier) {
  const prefixe = join(dossier, `lu-${page}`);
  execFileSync('pdftoppm', ['-png', '-r', '200', '-f', String(page), '-l', String(page), '-singlefile', pdf, prefixe]);
  const image = PNG.sync.read(readFileSync(`${prefixe}.png`));
  return jsQR(new Uint8ClampedArray(image.data), image.width, image.height)?.data ?? null;
}

test('la carte A6 et la feuille A4 portent au verso le QR code du compte', { skip: sansOutils, timeout: 180000 }, () => {
  const sortie = mkdtempSync(join(tmpdir(), 'carte-lili-test-'));
  try {
    const { a6, a4, verifications } = produireCarte({ code: CODE_FICTIF, sortie });
    const attendue = `https://library.jimmydore.fr/c/${CODE_FICTIF}`;

    for (const pdf of [a6, a4]) {
      assert.ok(pdf.startsWith(sortie + '/'), `${pdf} est dans le dossier de sortie`);
      assert.equal(nombreDePages(pdf), 2, 'recto et verso');
      assert.equal(lireQr(pdf, 2, sortie), attendue);
      assert.equal(lireQr(pdf, 1, sortie), null, 'pas de QR code au recto');
    }
    assert.deepEqual(verifications.map((v) => v.ok), [true, true]);
  } finally {
    rmSync(sortie, { recursive: true, force: true });
  }
});

test('la carte n\'est jamais produite dans le repo', () => {
  for (const sortie of [RACINE, join(RACINE, 'donnees', 'carte')]) {
    assert.throws(() => produireCarte({ code: CODE_FICTIF, sortie }), /hors du repo/);
    assert.equal(existsSync(join(sortie, 'bibliotheque-lili-carte.pdf')), false);
  }
});
