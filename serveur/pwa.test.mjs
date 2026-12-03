// PWA : ce que Chrome demande pour installer l'app (manifeste et icônes sans
// cookie, service worker) et ce qui reste réservé au compte connecté.
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { banc } from './banc.mjs';
import { DOSSIER_APP } from './app.mjs';

let b;
beforeEach(() => {
  b = banc();
});

test('le manifeste est public, au bon type, et complet pour l’installation', async () => {
  // Chrome demande le manifeste sans cookie.
  const res = await b.requete('/manifest.webmanifest', { accept: '*/*' });
  assert.equal(res.status, 200);
  assert.match(res.headers.get('content-type'), /^application\/manifest\+json/);
  const m = await res.json();
  assert.equal(m.name, 'La bibliothèque de Lili');
  assert.ok(m.short_name && m.short_name.length <= 15, 'nom court lisible sous l’icône');
  assert.equal(m.start_url, '/');
  assert.equal(m.scope, '/');
  assert.equal(m.display, 'standalone');
  assert.equal(m.lang, 'fr');
  assert.equal(m.theme_color, '#ffffff');
  assert.equal(m.background_color, '#ffffff');
  const icone = (taille, but) => m.icons.find((i) => i.sizes === taille && i.type === 'image/png' && i.purpose === but);
  assert.ok(icone('192x192', 'any'), 'icône 192');
  assert.ok(icone('512x512', 'any'), 'icône 512');
  assert.ok(icone('512x512', 'maskable'), 'icône masquable 512');
  // Un seul but par icône : « any maskable » serait rognée en mode any.
  for (const i of m.icons) assert.ok(!i.purpose.includes(' '), `${i.src} : un seul purpose`);
});

// Largeur × hauteur lues dans l'en-tête IHDR d'un PNG.
async function taillePng(res) {
  const octets = Buffer.from(await res.arrayBuffer());
  assert.equal(octets.subarray(1, 4).toString(), 'PNG');
  return `${octets.readUInt32BE(16)}x${octets.readUInt32BE(20)}`;
}

test('les icônes du manifeste et celle de l’iPhone sont publiques, en PNG, à la bonne taille', async () => {
  const m = await (await b.requete('/manifest.webmanifest', { accept: '*/*' })).json();
  const icones = [...m.icons, { src: '/icones/apple-touch-icon.png', sizes: '180x180', type: 'image/png' }];
  for (const { src, sizes, type } of icones) {
    const res = await b.requete(src, { accept: 'image/*' });
    assert.equal(res.status, 200, src);
    assert.equal(res.headers.get('content-type'), type, src);
    if (type === 'image/png') assert.equal(await taillePng(res), sizes, src);
  }
});

// La version et les fichiers de l'interface, lus en tête du script servi.
function lireLili(script) {
  const ligne = /^self\.LILI = (.*);$/m.exec(script);
  assert.ok(ligne, 'le script commence par self.LILI = {…}');
  return JSON.parse(ligne[1]);
}

test('sw.js, connectée : JavaScript jamais servi d’un cache HTTP, avec la liste de l’interface', async () => {
  const lili = await b.compteConnecte();
  const res = await b.requete('/sw.js', { cookie: lili.cookie, accept: '*/*' });
  assert.equal(res.status, 200);
  assert.match(res.headers.get('content-type'), /^text\/javascript/);
  assert.match(res.headers.get('cache-control'), /no-cache/);
  const { version, fichiers } = lireLili(await res.text());
  assert.match(version, /^[0-9a-f]{16}$/);
  for (const chemin of ['/index.html', '/app.js', '/style.css', '/theme.css', '/chat.svg', '/pwa.js', '/installation.js', '/hors-ligne.js',
    '/manifest.webmanifest', '/icones/icone-192.png', '/polices/figtree.woff2']) {
    assert.ok(fichiers.includes(chemin), `${chemin} en cache`);
  }
  // Jamais en cache : le service worker lui-même et les pages sans session.
  for (const chemin of ['/sw.js', '/scanne.html', '/lien-invalide.html']) assert.ok(!fichiers.includes(chemin), `${chemin} hors cache`);
});

test('sw.js : un fichier ajouté entre dans le cache, les tests non, et la version suit le contenu', async () => {
  const dossier = mkdtempSync(join(tmpdir(), 'lili-app-'));
  try {
    cpSync(DOSSIER_APP, dossier, { recursive: true });
    mkdirSync(join(dossier, 'tri'));
    writeFileSync(join(dossier, 'tri', 'tri.js'), 'export const a = 1;\n');
    writeFileSync(join(dossier, 'tri', 'tri.test.mjs'), '// test\n');
    const autre = banc({ app: { dossierApp: dossier } });
    const { cookie } = await autre.compteConnecte();
    const lire = async () => lireLili(await (await autre.requete('/sw.js', { cookie, accept: '*/*' })).text());

    const avant = await lire();
    assert.ok(avant.fichiers.includes('/tri/tri.js'));
    assert.ok(!avant.fichiers.includes('/tri/tri.test.mjs'), 'les tests ne vont pas dans le cache');
    assert.equal((await lire()).version, avant.version, 'même contenu, même version');
    writeFileSync(join(dossier, 'tri', 'tri.test.mjs'), '// test modifié\n');
    assert.equal((await lire()).version, avant.version, 'changer un test ne change pas la version');
    writeFileSync(join(dossier, 'tri', 'tri.js'), 'export const a = 2;\n');
    assert.notEqual((await lire()).version, avant.version, 'nouveau déploiement, nouvelle version');
  } finally {
    rmSync(dossier, { recursive: true, force: true });
  }
});

test('sans cookie, l’app reste protégée : sw.js et les scripts de la PWA', async () => {
  for (const chemin of ['/sw.js', '/pwa.js', '/rendu.js', '/hors-ligne.js', '/installation.js', '/installation.css']) {
    const res = await b.requete(chemin, { accept: '*/*' });
    assert.equal(res.status, 401, chemin);
    assert.doesNotMatch(await res.text(), /self\.LILI|serviceWorker|data-action/, chemin);
  }
});

test('la page connectée déclare le manifeste, l’icône de l’iPhone et les scripts de la PWA', async () => {
  const lili = await b.compteConnecte();
  const html = await (await b.requete('/', { cookie: lili.cookie })).text();
  assert.match(html, /<link rel="manifest" href="\/manifest\.webmanifest">/);
  assert.match(html, /<link rel="apple-touch-icon" href="\/icones\/apple-touch-icon\.png">/);
  for (const script of ['/pwa.js', '/hors-ligne.js', '/installation.js']) assert.ok(html.includes(`src="${script}"`), script);
});
