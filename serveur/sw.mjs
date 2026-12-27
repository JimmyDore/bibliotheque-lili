// Service worker : app/sw.js est servi précédé de `self.LILI = { version,
// fichiers }`, calculés sur le contenu de app/ au moment de la requête. Pas de
// liste à tenir à jour à la main : un fichier ajouté dans app/ entre tout seul
// dans le cache, et le moindre changement change la version, donc sw.js, donc
// déclenche la mise à jour sur le téléphone.
//
// Le script est gardé en mémoire : il n'est recalculé que si la liste des
// fichiers, ou la date de modification ou la taille de l'un d'eux, change.
import { createHash } from 'node:crypto';
import { readdir, readFile, stat } from 'node:fs/promises';
import { join, extname } from 'node:path';

// Servis, mais jamais en cache : le service worker lui-même, les pages des
// visiteurs sans session, la page « Mes auteurs », et les tests (*.test.js) avec leurs aides (*-test.js).
const EXCLUS = new Set(['/sw.js', '/scanne.html', '/lien-invalide.html', '/mes-auteurs.html']);
const estTest = (chemin) => /[.-]test\.m?js$/i.test(chemin);

/** Chemins (« /app.js », « /polices/figtree.woff2 »…) de l'interface à mettre en cache, triés. */
export async function fichiersEnCache(dossier, extensions) {
  const chemins = [];
  const parcourir = async (sousDossier) => {
    const entrees = await readdir(join(dossier, sousDossier), { withFileTypes: true });
    for (const entree of entrees) {
      if (entree.name.startsWith('.')) continue;
      const chemin = `${sousDossier}/${entree.name}`;
      if (entree.isDirectory()) await parcourir(chemin);
      else if (entree.isFile() && extensions.has(extname(chemin).toLowerCase()) && !EXCLUS.has(chemin) && !estTest(chemin)) {
        chemins.push(chemin);
      }
    }
  };
  await parcourir('');
  return chemins.sort();
}

const calcules = new Map();

/** Le script complet : `self.LILI = { version, fichiers };` puis app/sw.js. */
export async function scriptServiceWorker(dossier, extensions) {
  const fichiers = await fichiersEnCache(dossier, extensions);
  const signature = await signer(dossier, ['/sw.js', ...fichiers]);
  const deja = calcules.get(dossier);
  if (deja?.signature === signature) return deja.script;
  const script = await calculer(dossier, fichiers);
  calcules.set(dossier, { signature, script });
  return script;
}

async function signer(dossier, chemins) {
  const lignes = await Promise.all(
    chemins.map(async (chemin) => {
      const { mtimeNs, size } = await stat(join(dossier, chemin), { bigint: true });
      return `${chemin}\0${mtimeNs}\0${size}`;
    }),
  );
  return lignes.join('\n');
}

async function calculer(dossier, fichiers) {
  const modele = await readFile(join(dossier, 'sw.js'), 'utf8');
  const empreinte = createHash('sha256').update(modele);
  for (const chemin of fichiers) empreinte.update(`\0${chemin}\0`).update(await readFile(join(dossier, chemin)));
  const version = empreinte.digest('hex').slice(0, 16);
  return `self.LILI = ${JSON.stringify({ version, fichiers })};\n${modele}`;
}
