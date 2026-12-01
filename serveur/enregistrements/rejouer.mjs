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
