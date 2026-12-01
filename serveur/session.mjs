// Cookie de session : {id, v} en base64url, signé par HMAC-SHA256 avec
// SESSION_SECRET. La version du compte y figure : régénérer le code
// l'incrémente, ce qui rend caducs tous les cookies déjà déposés.
import { createHmac, timingSafeEqual } from 'node:crypto';

const signer = (charge, secret) => createHmac('sha256', secret).update(charge).digest('base64url');

export function creerJeton({ id, version }, secret) {
  const charge = Buffer.from(JSON.stringify({ id, v: version })).toString('base64url');
  return `${charge}.${signer(charge, secret)}`;
}

/** @returns {{ id: number, version: number } | null} contenu si la signature est bonne */
export function lireJeton(jeton, secret) {
  if (typeof jeton !== 'string') return null;
  const [charge, signature, ...reste] = jeton.split('.');
  if (!charge || !signature || reste.length) return null;
  const attendue = Buffer.from(signer(charge, secret));
  const recue = Buffer.from(signature);
  if (attendue.length !== recue.length || !timingSafeEqual(attendue, recue)) return null;
  try {
    const { id, v } = JSON.parse(Buffer.from(charge, 'base64url').toString('utf8'));
    if (!Number.isInteger(id) || !Number.isInteger(v)) return null;
    return { id, version: v };
  } catch {
    return null;
  }
}
