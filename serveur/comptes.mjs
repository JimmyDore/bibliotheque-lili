// Comptes à code secret. Le code n'existe en clair qu'au moment où on le
// crée ou le régénère : la base n'en garde que le sha256.
import { createHash, randomBytes } from 'node:crypto';

const OCTETS_CODE = 20; // 160 bits, soit 32 caractères base32
const ALPHABET = 'abcdefghijklmnopqrstuvwxyz234567';
const PRENOM_VALIDE = /^[\p{L}][\p{L}\p{M} '’-]{0,39}$/u;

function base32(octets) {
  let bits = 0;
  let valeur = 0;
  let sortie = '';
  for (const octet of octets) {
    valeur = (valeur << 8) | octet;
    bits += 8;
    while (bits >= 5) {
      sortie += ALPHABET[(valeur >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) sortie += ALPHABET[(valeur << (5 - bits)) & 31];
  return sortie;
}

const nouveauCode = () => base32(randomBytes(OCTETS_CODE));
const hacher = (code) => createHash('sha256').update(String(code)).digest('hex');

const enCompte = (ligne) => ligne && { id: ligne.id, prenom: ligne.prenom, version: ligne.version, cree_le: ligne.cree_le };

/** @returns {{ id: number, code: string }} le code en clair, à afficher une seule fois */
export function creerCompte(db, { prenom, maintenant = () => new Date() }) {
  const nom = String(prenom ?? '').trim();
  if (!PRENOM_VALIDE.test(nom)) throw new Error(`Prénom invalide : « ${nom} » (lettres, espace, tiret ; 40 caractères au plus)`);
  const code = nouveauCode();
  const { lastInsertRowid } = db
    .prepare('INSERT INTO comptes (prenom, hash_code, cree_le) VALUES (?, ?, ?)')
    .run(nom, hacher(code), maintenant().toISOString());
  return { id: Number(lastInsertRowid), code };
}

/** Nouveau code, version + 1 : l'ancien code et les anciens cookies ne marchent plus. */
export function regenererCode(db, id) {
  const code = nouveauCode();
  const { changes } = db.prepare('UPDATE comptes SET hash_code = ?, version = version + 1 WHERE id = ?').run(hacher(code), Number(id));
  if (changes !== 1) throw new Error(`Compte ${id} introuvable`);
  return { code, version: compteParId(db, id).version };
}

export function compteParCode(db, code) {
  if (typeof code !== 'string' || code === '') return undefined;
  return enCompte(db.prepare('SELECT * FROM comptes WHERE hash_code = ?').get(hacher(code)));
}

export function compteParId(db, id) {
  return enCompte(db.prepare('SELECT * FROM comptes WHERE id = ?').get(Number(id)));
}

export function listerComptes(db) {
  return db.prepare('SELECT * FROM comptes ORDER BY id').all().map(enCompte);
}
