// État d'un livre pour le compte : ce que l'API joint à chaque livre
// (`etat: { liste: { statut } | null, lu: { avis, mot, … } | null, liseuse: bool }`), dit en
// mots, et le fetch commun.
import { signalerReseau } from './hors-ligne.js';

export const STATUTS = [
  { code: 'a-chercher', libelle: 'À chercher', icone: 'loupe' },
  { code: 'trouve', libelle: 'Trouvé', icone: 'coche' },
  { code: 'telecharge', libelle: 'Téléchargé', icone: 'telecharger' },
  { code: 'introuvable', libelle: 'Introuvable', icone: 'absent' },
];

export const libelleStatut = (code) => STATUTS.find((s) => s.code === code)?.libelle ?? code;

export const AVIS = [
  { code: 'aime', libelle: 'J’ai aimé', icone: 'coeur' },
  { code: 'bof', libelle: 'Bof', icone: 'bof' },
];

/** « Déjà lu · j’ai aimé », « Dans ma liste · à chercher », « Déjà sur ta liseuse », ou ''. */
export function texteEtat(etat) {
  if (etat?.lu) {
    const avis = AVIS.find((a) => a.code === etat.lu.avis);
    return avis ? `Déjà lu · ${avis.libelle.toLowerCase()}` : 'Déjà lu';
  }
  if (!etat?.liste) return etat?.liseuse ? 'Déjà sur ta liseuse' : '';
  const enPlus = etat.liseuse && etat.liste.statut !== 'telecharge' ? ' · déjà sur ta liseuse' : '';
  return `Dans ma liste · ${libelleStatut(etat.liste.statut).toLowerCase()}${enPlus}`;
}

/**
 * Appel JSON à l'API ; un 401 recharge la page (retour à l'accueil). Signale
 * au mode hors connexion (hors-ligne.js) si le réseau a répondu, ou si la
 * réponse vient du cache du service worker (en-tête x-lili-hors-ligne).
 */
export async function api(url, { method = 'GET', corps } = {}) {
  let res;
  try {
    res = await fetch(url, {
      method,
      headers: { accept: 'application/json', ...(corps ? { 'content-type': 'application/json' } : {}) },
      ...(corps ? { body: JSON.stringify(corps) } : {}),
    });
  } catch (erreur) {
    signalerReseau(false);
    throw erreur;
  }
  signalerReseau(!res.headers.has('x-lili-hors-ligne'));
  if (res.status === 401) {
    location.reload();
    throw new Error('Connexion requise');
  }
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

/** Prévient toute l'app qu'un livre a changé d'état (cartes, fiche, Ma liste). */
export function annoncerEtat(id, etat) {
  document.dispatchEvent(new CustomEvent('etat-livre', { detail: { id, etat } }));
  // Relit la fiche pour que sa copie gardée hors connexion (sw.js) porte le nouvel état.
  fetch(`/api/livres/${id}`, { headers: { accept: 'application/json' } }).catch(() => {});
}
