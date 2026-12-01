// Rejoue des réponses enregistrées une fois depuis les vraies sources (voir
// outils/enregistrer-sources.mjs). Une adresse inconnue fait échouer l'appel,
// comme une source en panne, et reste notée dans `manquants`.
import { readFileSync } from 'node:fs';

const DOSSIER = new URL('./', import.meta.url);

/** Adresse sans la clé Google : c'est ainsi qu'elle est enregistrée. */
export function sansCle(url) {
  const u = new URL(url);
  u.searchParams.delete('key');
  return u.toString();
}

/**
 * Lit un enregistrement : { scenario, reponses: [{ url, corpsContient?, statut, type, corps | corps64 }] }.
 * `corpsContient` départage les requêtes POST vers une même adresse (API Anthropic) :
 * la réponse ne sert qu'aux requêtes dont le corps contient ce texte.
 */
export function lireEnregistrement(nom) {
  return JSON.parse(readFileSync(new URL(`${nom}.json`, DOSSIER), 'utf8'));
}

/**
 * Un `fetch` qui rejoue les enregistrements nommés.
 * @param {...string} noms fichiers de serveur/enregistrements, sans « .json »
 * @returns {typeof fetch & { appels: { url: string, headers: Headers, corps: string | null }[], manquants: string[] }}
 */
export function rejouer(...noms) {
  const reponses = new Map();
  for (const nom of noms) {
    for (const r of lireEnregistrement(nom).reponses) {
      // Le dernier enregistrement nommé l'emporte.
      reponses.set(r.url, [r, ...(reponses.get(r.url) ?? [])]);
    }
  }
  // Le corps est du JSON : le texte cherché y apparaît échappé.
  const contient = (corps, texte) => String(corps ?? '').includes(JSON.stringify(texte).slice(1, -1));
  const appels = [];
  const manquants = [];
  const faux = async (url, init = {}) => {
    const cle = sansCle(String(url));
    appels.push({ url: String(url), headers: new Headers(init.headers), corps: init.body ?? null });
    const r = (reponses.get(cle) ?? []).find((x) => x.corpsContient === undefined || contient(init.body, x.corpsContient));
    if (!r) {
      manquants.push(cle);
      throw new Error(`Pas d'enregistrement pour ${cle}`);
    }
    const corps = r.corps64 !== undefined ? Buffer.from(r.corps64, 'base64') : r.corps;
    return new Response(corps, { status: r.statut, headers: { 'content-type': r.type } });
  };
  return Object.assign(faux, { appels, manquants });
}

/**
 * Un lanceur `claude -p` (voir claude-cli.mjs) qui rejoue les enregistrements
 * Haiku nommés : { scenario, reponses: [{ entreeContient, sortie }] }. La
 * réponse sert au message qui contient `entreeContient` (le titre et l'auteur) ;
 * `sortie` est l'objet JSON final de la CLI.
 * @param {...string} noms fichiers haiku-*.json de serveur/enregistrements, sans « .json »
 * @returns {((args: string[], entree: string) => Promise<object>) & { appels: { args: string[], entree: string }[] }}
 */
export function rejouerClaude(...noms) {
  // Le dernier enregistrement nommé l'emporte.
  const reponses = noms.flatMap((nom) => lireEnregistrement(nom).reponses).reverse();
  const appels = [];
  const faux = async (args, entree) => {
    appels.push({ args, entree });
    const r = reponses.find((x) => x.entreeContient === undefined || entree.includes(x.entreeContient));
    if (!r) throw new Error(`Pas d'enregistrement Haiku pour « ${entree.split('\n')[0]} »`);
    return structuredClone(r.sortie);
  };
  return Object.assign(faux, { appels });
}
