// État d'un livre pour le compte : ce que l'API joint à chaque livre
// (`etat: { liste: { statut } | null }`), dit en mots, et le fetch commun.
// Déjà lus y ajoutera « Déjà lu ✓ ».

export const STATUTS = [
  { code: 'a-chercher', libelle: 'À chercher', icone: '🔎' },
  { code: 'trouve', libelle: 'Trouvé', icone: '👍' },
  { code: 'telecharge', libelle: 'Téléchargé', icone: '📥' },
  { code: 'introuvable', libelle: 'Introuvable', icone: '🤷' },
];

export const libelleStatut = (code) => STATUTS.find((s) => s.code === code)?.libelle ?? code;

/** « Dans ma liste · à chercher », ou '' si le livre n'y est pas. */
export function texteEtat(etat) {
  if (!etat?.liste) return '';
  return `Dans ma liste · ${libelleStatut(etat.liste.statut).toLowerCase()}`;
}

/** Appel JSON à l'API ; un 401 recharge la page (retour à l'accueil). */
export async function api(url, { method = 'GET', corps } = {}) {
  const res = await fetch(url, {
    method,
    headers: { accept: 'application/json', ...(corps ? { 'content-type': 'application/json' } : {}) },
    ...(corps ? { body: JSON.stringify(corps) } : {}),
  });
  if (res.status === 401) {
    location.reload();
    throw new Error('Connexion requise');
  }
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

/** Prévient toute l'app qu'un livre a changé d'état (cartes, fiche, Ma liste). */
export const annoncerEtat = (id, etat) => document.dispatchEvent(new CustomEvent('etat-livre', { detail: { id, etat } }));
