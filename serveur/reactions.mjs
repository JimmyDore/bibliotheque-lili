// Réactions d'un compte aux suggestions. « Ça me tente » met le livre dans Ma
// liste (« à chercher ») ; « Pas pour moi » l'écarte pour toujours. Toutes deux
// nourrissent le profil (serveur/profil.mjs).
import { mettreEnvie } from './envies.mjs';
import { enTransaction } from './lectures.mjs';

export const REACTIONS = ['tente', 'pas-pour-moi'];

export const reagir = (db, compteId, livreId, reaction, quand) =>
  enTransaction(db, () => {
    db.prepare(
      `INSERT INTO reactions (compte_id, livre_id, reaction, le) VALUES (?, ?, ?, ?)
       ON CONFLICT (compte_id, livre_id) DO UPDATE SET reaction = excluded.reaction, le = excluded.le`,
    ).run(compteId, livreId, reaction, quand);
    // Sans statut : un livre déjà dans la liste garde le sien.
    if (reaction === 'tente') mettreEnvie(db, compteId, livreId, null, quand);
  });

/** Les réactions du compte pour ces livres : Map livre_id → 'tente' | 'pas-pour-moi'. */
export function reactionsPour(db, compteId, livreIds) {
  if (!livreIds.length) return new Map();
  const lignes = db
    .prepare('SELECT livre_id, reaction FROM reactions WHERE compte_id = ? AND livre_id IN (SELECT value FROM json_each(?))')
    .all(compteId, JSON.stringify(livreIds));
  return new Map(lignes.map((l) => [l.livre_id, l.reaction]));
}
