// Auteurs suivis par un compte : leurs livres récents et à venir sont dans
// l'onglet Nouveautés, et la collecte passe les prendre chaque semaine.
import { cleAuteur } from './catalogue/texte.mjs';

export function suivre(db, compteId, auteur, quand) {
  const cle = cleAuteur(auteur);
  if (!cle) return false;
  db.prepare('INSERT INTO suivis (compte_id, cle, auteur, depuis) VALUES (?, ?, ?, ?) ON CONFLICT (compte_id, cle) DO NOTHING').run(compteId, cle, auteur.trim(), quand);
  return true;
}

export const nePlusSuivre = (db, compteId, auteur) =>
  db.prepare('DELETE FROM suivis WHERE compte_id = ? AND cle = ?').run(compteId, cleAuteur(auteur)).changes > 0;

/** Les noms des auteurs suivis, par ordre alphabétique. */
export const auteursSuivis = (db, compteId) =>
  db.prepare('SELECT auteur FROM suivis WHERE compte_id = ?').all(compteId).map((s) => s.auteur).sort((a, b) => a.localeCompare(b, 'fr'));

export const estSuivi = (db, compteId, auteur) =>
  Boolean(db.prepare('SELECT 1 FROM suivis WHERE compte_id = ? AND cle = ?').get(compteId, cleAuteur(auteur ?? '')));
