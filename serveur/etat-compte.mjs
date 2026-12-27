// État d'un livre pour le compte connecté, joint à chaque livre que l'API
// renvoie (recherche, fiche, Ma liste) :
//   etat: { liste: { statut, ajoute_le } | null,
//           lu: { avis, mot, ajoute_le } | null,
//           liseuse: true | false,
//           reaction: 'tente' | 'pas-pour-moi' | null }
// Les tickets suivants y ajoutent leurs propres clés en complétant `etatsDesLivres`.
import { enviesPour } from './envies.mjs';
import { lecturesPour } from './lectures.mjs';
import { surLaLiseuse } from './liseuse.mjs';
import { reactionsPour } from './reactions.mjs';

/** Map livre_id → état, pour ces livres et ce compte. */
export function etatsDesLivres(db, compteId, livreIds) {
  const envies = enviesPour(db, compteId, livreIds);
  const lectures = lecturesPour(db, compteId, livreIds);
  const liseuse = surLaLiseuse(db, compteId, livreIds);
  const reactions = reactionsPour(db, compteId, livreIds);
  return new Map(
    livreIds.map((id) => [
      id,
      { liste: envies.get(id) ?? null, lu: lectures.get(id) ?? null, liseuse: liseuse.has(id), reaction: reactions.get(id) ?? null },
    ]),
  );
}

/** Les livres (objets avec `id`) complétés de leur `etat` pour ce compte. */
export function avecEtat(db, compteId, livres) {
  const etats = etatsDesLivres(db, compteId, livres.map((l) => l.id));
  return livres.map((l) => ({ ...l, etat: etats.get(l.id) }));
}
