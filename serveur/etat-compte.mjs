// État d'un livre pour le compte connecté, joint à chaque livre que l'API
// renvoie (recherche, fiche, Ma liste) :
//   etat: { liste: { statut, ajoute_le } | null }
// Les tickets suivants y ajoutent leurs propres clés (par exemple
// `lu: { avis, … } | null` pour Déjà lus) en complétant `etatsDesLivres`.
import { enviesPour } from './envies.mjs';

/** Map livre_id → état, pour ces livres et ce compte. */
export function etatsDesLivres(db, compteId, livreIds) {
  const envies = enviesPour(db, compteId, livreIds);
  return new Map(livreIds.map((id) => [id, { liste: envies.get(id) ?? null }]));
}

/** Les livres (objets avec `id`) complétés de leur `etat` pour ce compte. */
export function avecEtat(db, compteId, livres) {
  const etats = etatsDesLivres(db, compteId, livres.map((l) => l.id));
  return livres.map((l) => ({ ...l, etat: etats.get(l.id) }));
}
