// Importe les livres de la liseuse d'un compte depuis une liste de noms de fichiers Kindle,
// depuis le Mac de Jimmy, contre la production ou une instance locale.
//
//   npm run import -- <fichier.txt>                          production
//   npm run import -- <fichier.txt> --url http://localhost:8787
//   npm run import -- <fichier.txt> --garder-introuvables    ne demande que les lignes douteuses ; les introuvables sont gardées comme inconnus
//   npm run import -- <fichier.txt> --sans-revue             aucune question : douteux et introuvables gardés comme inconnus
//
// Le fichier a une ligne par livre : un nom de fichier (« Titre - Auteur.mobi »),
// « Titre - Auteur », ou le titre seul. Il reste hors du repo. Le code du compte
// (ou l'URL /c/<code>) est demandé sans être affiché, ou lu dans CODE_COMPTE.
//
// Chaque livre est cherché dans les sources par le serveur, qui respecte leurs
// limites (Apple ~20 appels par minute : compter une vingtaine de minutes pour
// 450 livres). Un livre trouvé à coup sûr est importé aussitôt ; les lignes
// douteuses ou introuvables sont montrées à la fin, pour choisir un candidat,
// corriger la ligne, garder le livre comme inconnu ou passer. Les livres
// vont dans Ma liseuse, pas dans Déjà lus. La commande peut être relancée :
// une ligne déjà importée n'est ni recherchée ni recréée, et les lignes passées
// ou dont une source n'a pas répondu sont reprises.
import { readFileSync } from 'node:fs';
import { createInterface } from 'node:readline/promises';
import { parseArgs } from 'node:util';
import { fileURLToPath } from 'node:url';
import { URL_PRODUCTION } from '../serveur/config.mjs';

/** Le code seul, qu'on donne le code ou l'URL /c/<code>. */
const extraireCode = (saisie) => {
  const texte = String(saisie).trim();
  return texte.includes('/c/') ? texte.slice(texte.lastIndexOf('/c/') + 3).replace(/[/?#].*$/, '') : texte;
};

// Pauses avant de refaire une requête : environ une minute et demie en tout,
// le temps que le Wi-Fi revienne ou que le serveur redémarre.
const PAUSES_MS = [2_000, 5_000, 10_000, 30_000, 45_000];
const attendreVraiment = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * Un fetch qui refait la requête après une coupure réseau ou une passerelle
 * sans serveur (502 à 504). Sans risque : importer deux fois une ligne ne la
 * recrée pas.
 */
function insister(fetch, { attendre, journal }) {
  return async (url, init) => {
    for (let essai = 0; ; essai += 1) {
      let raison;
      try {
        const res = await fetch(url, init);
        if (![502, 503, 504].includes(res.status)) return res;
        raison = `HTTP ${res.status}`;
      } catch (e) {
        raison = e.cause?.code ?? e.message;
      }
      if (essai >= PAUSES_MS.length) throw new Error(`connexion perdue (${raison}). Relance la même commande : ce qui est importé ne sera pas refait.`);
      journal(`  connexion perdue (${raison}), nouvel essai dans ${PAUSES_MS[essai] / 1000} s`);
      await attendre(PAUSES_MS[essai]);
    }
  };
}

/** Un client de l'API, connecté au compte par son code. */
async function connecter({ base, code, fetch }) {
  const res = await fetch(`${base}/c/${encodeURIComponent(extraireCode(code))}`, { redirect: 'manual' });
  const cookie = res.headers.get('set-cookie')?.split(';')[0];
  if (res.status !== 302 || !cookie) throw new Error(`Code refusé par ${base} (${res.status}).`);
  return async (methode, chemin, corps) => {
    const r = await fetch(`${base}${chemin}`, {
      method: methode,
      headers: { cookie, accept: 'application/json', 'content-type': 'application/json' },
      body: corps === undefined ? undefined : JSON.stringify(corps),
    });
    const json = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(`${methode} ${chemin} : ${r.status} ${json.erreur ?? ''}`.trim());
    return json;
  };
}

/**
 * @param {object} o
 * @param {string} o.base adresse du serveur
 * @param {string} o.code code du compte, ou URL /c/<code>
 * @param {string[]} o.lignes
 * @param {typeof fetch} [o.fetch]
 * @param {(livre, resultat) => Promise<{ livreId: number } | { inconnu: true, titre?, auteur?, serie?, tome? } | { corriger: string } | null>} [o.decider]
 *   la revue d'une ligne douteuse ou introuvable ; sans elle, ces lignes sont importées comme livres inconnus
 * @param {(message: string) => void} [o.journal]
 * @param {(ms: number) => Promise<void>} [o.attendre] pause avant de refaire une requête
 * @returns {Promise<{ importes: number, inconnus: number, aRetenter: string[], passes: string[], dejaFaits: number }>}
 */
export async function importer({ base, code, lignes, fetch = globalThis.fetch, decider, journal = console.log, attendre = attendreVraiment }) {
  const api = await connecter({ base: base.replace(/\/+$/, ''), code, fetch: insister(fetch, { attendre, journal }) });
  const bilan = { importes: 0, inconnus: 0, aRetenter: [], passes: [], dejaFaits: 0 };
  const decodes = (await api('POST', '/api/import/decoder', { lignes: [...new Set(lignes)] })).livres;
  const aImporter = decodes.filter((l) => !l.importe);
  bilan.dejaFaits = decodes.length - aImporter.length;
  journal(`${decodes.length} lignes, ${bilan.dejaFaits} déjà importées, ${aImporter.length} à faire.`);

  const decrire = (l) => [l.titre, l.auteur, l.serie && `${l.serie}${l.tome ? ` ${l.tome}` : ''}`].filter(Boolean).join(' · ');
  const chercher = (l) => api('POST', '/api/import/chercher', { titre: l.titre, auteur: l.auteur, serie: l.serie, tome: l.tome });
  const importerLigne = async (l, livreId) => {
    await api('PUT', '/api/import/livre', { ligne: l.ligne, livreId, titre: l.titre, auteur: l.auteur, serie: l.serie, tome: l.tome });
    bilan.importes += 1;
    if (!livreId) bilan.inconnus += 1;
  };

  // 1. Tout chercher ; importer aussitôt ce qui est sûr.
  const aRevoir = [];
  for (const [i, l] of aImporter.entries()) {
    const resultat = await chercher(l);
    journal(`[${i + 1}/${aImporter.length}] ${resultat.confiance.padEnd(12)} ${decrire(l)}`);
    if (resultat.confiance === 'sure') await importerLigne(l, resultat.livre.id);
    else if (resultat.confiance === 'indisponible') bilan.aRetenter.push(l.ligne);
    else aRevoir.push([l, resultat]);
  }

  // 2. La revue des lignes douteuses ou introuvables. Sans revue, elles sont
  // gardées comme livres inconnus : un livre n'est jamais abandonné.
  for (let [l, resultat] of aRevoir) {
    if (!decider) {
      await importerLigne(l);
      continue;
    }
    for (;;) {
      const choix = await decider(l, resultat);
      if (!choix) {
        bilan.passes.push(l.ligne);
        break;
      }
      if (choix.livreId) {
        await importerLigne(l, choix.livreId);
        break;
      }
      if (choix.inconnu) {
        const { inconnu, ...corrige } = choix;
        await importerLigne({ ...l, ...corrige });
        break;
      }
      // Corriger : la ligne corrigée est décodée et cherchée à nouveau ; elle reste importée sous la ligne d'origine.
      const [corrige] = (await api('POST', '/api/import/decoder', { lignes: [choix.corriger] })).livres;
      l = { ...corrige, ligne: l.ligne };
      resultat = await chercher(l);
      journal(`  corrigé : ${resultat.confiance} ${decrire(l)}`);
      if (resultat.confiance === 'sure') {
        await importerLigne(l, resultat.livre.id);
        break;
      }
      if (resultat.confiance === 'indisponible') {
        bilan.aRetenter.push(l.ligne);
        break;
      }
    }
  }
  return bilan;
}

/** La revue en terminal : un candidat par numéro, i pour inconnu, c pour corriger, p pour passer. */
function revueTerminal(rl) {
  return async (l, resultat) => {
    console.log(`\n${l.ligne}\n  décodé : ${[l.titre, l.auteur, l.serie && `${l.serie} ${l.tome ?? ''}`].filter(Boolean).join(' · ')}`);
    console.log(resultat.confiance === 'douteuse' ? '  Pas sûr. Candidats :' : '  Aucune source ne le connaît.');
    resultat.candidats.forEach((c, i) => console.log(`   ${i + 1}. ${c.titre} · ${c.auteur}${c.serie ? ` · ${c.serie} ${c.tome ?? ''}` : ''}${c.annee ? ` (${c.annee})` : ''}`));
    for (;;) {
      const r = (await rl.question('  Numéro, i (garder inconnu), c (corriger), p (passer) : ')).trim().toLowerCase();
      const n = Number(r);
      if (Number.isInteger(n) && n >= 1 && n <= resultat.candidats.length) return { livreId: resultat.candidats[n - 1].id };
      if (r === 'i') return { inconnu: true };
      if (r === 'p' || r === '') return null;
      if (r === 'c') {
        const corrige = (await rl.question('  « Titre - Auteur » : ')).trim();
        if (corrige) return { corriger: corrige };
      }
    }
  };
}

/** La même revue, sans demander pour les livres qu'aucune source ne connaît : gardés comme inconnus. */
export const garderIntrouvables = (decider) => async (l, resultat) =>
  resultat.confiance === 'introuvable' ? { inconnu: true } : decider(l, resultat);

/** Le code : CODE_COMPTE, ou demandé sans l'afficher. */
async function lireCode() {
  if (process.env.CODE_COMPTE) return process.env.CODE_COMPTE;
  process.stderr.write('Code du compte (ou URL /c/…) : ');
  process.stdin.setRawMode(true);
  process.stdin.resume();
  let saisie = '';
  // Sans destroyOnReturn: false, sortir de la boucle fermerait le clavier, dont la revue a besoin ensuite.
  for await (const morceau of process.stdin.iterator({ destroyOnReturn: false })) {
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
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: { url: { type: 'string', default: URL_PRODUCTION }, 'sans-revue': { type: 'boolean', default: false }, 'garder-introuvables': { type: 'boolean', default: false } },
  });
  if (positionals.length !== 1) throw new Error('Usage : npm run import -- <fichier.txt> [--url <adresse>] [--garder-introuvables] [--sans-revue]');
  const lignes = readFileSync(positionals[0], 'utf8').split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const code = await lireCode();
  const rl = values['sans-revue'] ? null : createInterface({ input: process.stdin, output: process.stdout });
  try {
    const revue = rl && revueTerminal(rl);
    const decider = revue && values['garder-introuvables'] ? garderIntrouvables(revue) : (revue ?? undefined);
    const bilan = await importer({ base: values.url, code, lignes, decider });
    console.log(`\nImportés : ${bilan.importes} (dont ${bilan.inconnus} inconnus). Déjà faits : ${bilan.dejaFaits}.`);
    if (bilan.aRetenter.length) console.log(`À retenter (une source n'a pas répondu) : ${bilan.aRetenter.length}. Relancer plus tard.`);
    if (bilan.passes.length) console.log(`Passés : ${bilan.passes.length}. Ils seront reproposés à la prochaine relance.`);
  } finally {
    rl?.close();
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  principal().catch((e) => {
    console.error(`Import interrompu : ${e.message}`);
    process.exit(1);
  });
}
