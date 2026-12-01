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

/** Lit un enregistrement : { scenario, reponses: [{ url, statut, type, corps | corps64 }] }. */
export function lireEnregistrement(nom) {
  return JSON.parse(readFileSync(new URL(`${nom}.json`, DOSSIER), 'utf8'));
}

/**
 * Un `fetch` qui rejoue les enregistrements nommés.
 * @param {...string} noms fichiers de serveur/enregistrements, sans « .json »
 * @returns {typeof fetch & { appels: { url: string, headers: Headers }[], manquants: string[] }}
 */
export function rejouer(...noms) {
  const reponses = new Map();
  for (const nom of noms) {
    for (const r of lireEnregistrement(nom).reponses) reponses.set(r.url, r);
  }
  const appels = [];
  const manquants = [];
  const faux = async (url, init = {}) => {
    const cle = sansCle(String(url));
    appels.push({ url: String(url), headers: new Headers(init.headers) });
    const r = reponses.get(cle);
    if (!r) {
      manquants.push(cle);
      throw new Error(`Pas d'enregistrement pour ${cle}`);
    }
    const corps = r.corps64 !== undefined ? Buffer.from(r.corps64, 'base64') : r.corps;
    return new Response(corps, { status: r.statut, headers: { 'content-type': r.type } });
  };
  return Object.assign(faux, { appels, manquants });
}
