// Appel à Claude Haiku (API Messages d'Anthropic) par le `fetch` injecté :
// une fiche de livre en entrée, un classement et un résumé réécrit en sortie,
// en JSON contraint par un schéma (output_config.format).
//
// Seules des données publiques de catalogue partent : titre, auteur, série,
// éditeurs, genres, résumé de la source. Jamais rien sur Lili.
import { GENRES, SOUS_GENRES, SOUS_GENRES_POLAR, TONS } from './classements.mjs';

export const MODELE_HAIKU = 'claude-haiku-5-5';
export const URL_MESSAGES = 'https://api.anthropic.com/v1/messages';
const VERSION_API = '2026-10-21';
const DELAI_MAX_MS = 60_000;

const SCHEMA = {
  type: 'object',
  properties: {
    genre: { type: 'string', enum: GENRES },
    sous_genre: { type: 'string', enum: SOUS_GENRES },
    chats: { type: 'boolean' },
    ton: { type: 'string', enum: TONS },
    jeunesse: { type: 'boolean' },
    resume: { anyOf: [{ type: 'string' }, { type: 'null' }] },
  },
  required: ['genre', 'sous_genre', 'chats', 'ton', 'jeunesse', 'resume'],
  additionalProperties: false,
};

export const CONSIGNE = `Tu ranges des livres dans une bibliothèque personnelle, celle d'une lectrice française de romans. Pour la fiche reçue, rends son classement et un résumé.

Classement :
- genre : « polar » (enquête, roman policier, thriller, suspense criminel), « feel-good » (roman réconfortant : famille, amitié, amour, seconde chance) ou « autre ».
- sous_genre : pour un polar, « polar régional » (enquête ancrée dans une région française, éditeurs comme Palémon, Bargain ou Ouest-France), « cosy » (enquête légère sans violence crue, souvent menée par une détective amateur), « thriller » (tension, tueur en série, violence) ou « polar étranger » (polar traduit qui n'est ni cosy ni thriller) ; « feel-good » pour un feel-good ; « autre » sinon.
- chats : true seulement si un chat tient une place dans l'histoire, d'après le titre ou le résumé.
- ton : « léger », « mixte » ou « sombre ».
- jeunesse : true si le livre s'adresse aux enfants ou aux adolescents.
L'éditeur, la collection et les genres d'Apple Books et de Google Books sont des indices.

Résumé :
- Réécris le résumé source en 2 ou 3 phrases simples, en français, fidèles à ce qu'il dit. S'il est en anglais ou dans une autre langue, traduis-le.
- Retire les citations de presse ou de lecteurs, les avis, les notes, les superlatifs commerciaux (« magistral », « bouleversant », « best-seller ») et les mentions de format ou d'édition.
- N'ajoute aucun fait absent du résumé source et ne dévoile rien qu'il ne dévoile pas.
- Sans résumé source, resume vaut null : n'écris jamais de résumé à partir du titre, de l'auteur ou de tes connaissances.`;

/** Le message envoyé pour un livre : ses métadonnées et son résumé source. */
export function texteFiche({ titre, auteur, serie, tome, annee, editeurs = [], collections = [], genres = [], resume, provenance }) {
  const lignes = [`Titre : ${titre}`, `Auteur : ${auteur || 'inconnu'}`];
  if (serie) lignes.push(`Série : ${serie}${tome ? `, tome ${tome}` : ''}`);
  if (annee) lignes.push(`Première parution : ${annee}`);
  if (editeurs.length) lignes.push(`Éditeurs : ${editeurs.join(', ')}`);
  if (collections.length) lignes.push(`Collections : ${collections.join(', ')}`);
  if (genres.length) lignes.push(`Genres (Apple Books, Google Books) : ${genres.join(', ')}`);
  lignes.push(resume ? `Résumé source (${provenance}) :\n${resume}` : 'Résumé source : aucun.');
  return lignes.join('\n');
}

/** Le corps de la requête à l'API Messages. */
export function requeteHaiku(fiche) {
  return {
    model: MODELE_HAIKU,
    max_tokens: 2048,
    system: CONSIGNE,
    messages: [{ role: 'user', content: texteFiche(fiche) }],
    output_config: { effort: 'low', format: { type: 'json_schema', schema: SCHEMA } },
  };
}

/**
 * Demande à Haiku le classement d'un livre. Lève une erreur si l'API échoue,
 * refuse, coupe la réponse ou rend un JSON hors schéma : l'appelant garde
 * alors le classement de secours.
 * @returns {Promise<{ genre, sousGenre, chats, ton, jeunesse, resume: string | null }>}
 */
export async function demanderHaiku({ fetch, cle, fiche }) {
  const res = await fetch(URL_MESSAGES, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-api-key': cle, 'anthropic-version': VERSION_API },
    body: JSON.stringify(requeteHaiku(fiche)),
    signal: AbortSignal.timeout(DELAI_MAX_MS),
  });
  const corps = await res.json().catch(() => null);
  if (!res.ok) throw new Error(`Anthropic ${res.status} ${corps?.error?.type ?? ''}`.trim());
  if (corps?.stop_reason !== 'end_turn') throw new Error(`Haiku s'est arrêté : ${corps?.stop_reason}`);
  const texte = corps.content?.find((b) => b.type === 'text')?.text;
  return lireSortie(JSON.parse(texte), fiche);
}

function lireSortie(s, fiche) {
  const valide =
    GENRES.includes(s?.genre) && SOUS_GENRES.includes(s.sous_genre) && TONS.includes(s.ton) &&
    typeof s.chats === 'boolean' && typeof s.jeunesse === 'boolean' &&
    (s.resume === null || typeof s.resume === 'string');
  if (!valide) throw new Error('Sortie de Haiku hors schéma');
  // Le sous-genre suit le genre.
  let sousGenre = s.sous_genre;
  if (s.genre === 'feel-good') sousGenre = 'feel-good';
  else if (s.genre === 'autre') sousGenre = 'autre';
  else if (!SOUS_GENRES_POLAR.includes(sousGenre)) sousGenre = 'autre';
  // Sans résumé source, aucun résumé : Haiku n'invente rien.
  const resume = fiche.resume ? s.resume?.trim() || null : null;
  return { genre: s.genre, sousGenre, chats: s.chats, ton: s.ton, jeunesse: s.jeunesse, resume };
}
