// « Mes auteurs » : une page à remplir une fois, hors des onglets de l'app, où
// un compte dit ce qu'il a lu de ses auteurs préférés, les genres qu'il aime et
// d'autres auteurs. Les réponses restent à part (table reponses_auteurs) : rien
// ne touche aux lectures ni à la liste tant qu'elles ne sont pas importées.
//
// Les livres à montrer sont propres à un compte et ne vont pas dans le dépôt
// public : ils vivent dans <DATA_DIR>/mes-auteurs/<compte>/, soit livres.json
// ([{ id, nom, h (teinte), n (rangées de la planche), livres: [{ id, t, y, s, n, r, k, c }] }]) et une planche de
// couvertures <auteur>.jpg. Sans ce dossier, la page n'existe pas pour le compte.
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

export const CHOIX = ['aime', 'bof', 'lu', 'liste'];
export const GOUTS = ['oui', 'non'];
export const GENRES = ['saga-familiale', 'feel-good', 'romance', 'polar', 'thriller', 'historique'];
const ID = /^[a-z0-9-]{1,90}$/;
const MAX_AJOUTS = 200;

const texteCourt = (v, max) => (typeof v === 'string' && v.trim() && v.trim().length <= max ? v.trim() : null);

async function lire(chemin) {
  try {
    return await readFile(chemin);
  } catch (e) {
    if (e.code === 'ENOENT') return null;
    throw e;
  }
}

/** Les auteurs et leurs livres préparés pour ce compte, ou null. */
export async function auteursDuCompte(dossier, compteId) {
  const octets = dossier && (await lire(join(dossier, String(compteId), 'livres.json')));
  return octets ? JSON.parse(octets.toString('utf8')) : null;
}

/** La planche de couvertures d'un auteur (JPEG), ou null. */
export async function plancheDeLAuteur(dossier, compteId, auteurId) {
  if (!dossier || !ID.test(auteurId)) return null;
  return lire(join(dossier, String(compteId), `${auteurId}.jpg`));
}

/** Le contenu à garder pour une réponse, ou null si elle n'est pas valable. */
export function reponseValable(auteurs, sorte, cle, corps) {
  if (!ID.test(cle) || !corps || typeof corps !== 'object') return null;
  const choix = CHOIX.includes(corps.choix) ? corps.choix : null;
  switch (sorte) {
    case 'livres':
      return choix && auteurs.some((a) => a.livres.some((l) => l.id === cle)) ? { choix } : null;
    case 'genres':
      return GENRES.includes(cle) && GOUTS.includes(corps.choix) ? { choix: corps.choix } : null;
    case 'ajouts': {
      const titre = texteCourt(corps.titre, 200);
      const auteur = auteurs.find((a) => a.id === corps.auteur);
      return choix && titre && auteur ? { titre, auteur: auteur.id, choix } : null;
    }
    case 'auteurs': {
      const nom = texteCourt(corps.nom, 120);
      return nom ? { nom } : null;
    }
    default:
      return null;
  }
}

/** Les réponses du compte : { livres: { id: { choix } }, genres, ajouts, auteurs }. */
export function reponsesDuCompte(db, compteId) {
  const reponses = { livres: {}, genres: {}, ajouts: {}, auteurs: {} };
  const lignes = db.prepare('SELECT sorte, cle, contenu FROM reponses_auteurs WHERE compte_id = ? ORDER BY cree_le, cle').all(compteId);
  for (const { sorte, cle, contenu } of lignes) reponses[sorte][cle] = JSON.parse(contenu);
  return reponses;
}

/** Garde une réponse. @returns {boolean} faux si le compte a déjà trop d'ajouts libres. */
export function garderReponse(db, compteId, sorte, cle, contenu, quand) {
  if (sorte === 'ajouts' || sorte === 'auteurs') {
    const { n } = db.prepare('SELECT count(*) AS n FROM reponses_auteurs WHERE compte_id = ? AND sorte = ? AND cle <> ?').get(compteId, sorte, cle);
    if (n >= MAX_AJOUTS) return false;
  }
  db.prepare(
    `INSERT INTO reponses_auteurs (compte_id, sorte, cle, contenu, cree_le, maj_le) VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT (compte_id, sorte, cle) DO UPDATE SET contenu = excluded.contenu, maj_le = excluded.maj_le`,
  ).run(compteId, sorte, cle, JSON.stringify(contenu), quand, quand);
  return true;
}

export function oterReponse(db, compteId, sorte, cle) {
  db.prepare('DELETE FROM reponses_auteurs WHERE compte_id = ? AND sorte = ? AND cle = ?').run(compteId, sorte, cle);
}
