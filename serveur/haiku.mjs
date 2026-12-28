// Appel à Claude Haiku par `claude -p` (Claude Code sur l'abonnement de
// Jimmy, voir claude-cli.mjs), lancé par la fonction `claude` injectée :
// une fiche de livre en entrée, un classement et un résumé réécrit en sortie,
// en JSON contraint par un schéma (--json-schema).
//
// Seules des données publiques de catalogue partent : titre, auteur, série,
// éditeurs, genres, résumé de la source. Jamais rien sur Lili.
import { GENRES, SOUS_GENRES, SOUS_GENRES_POLAR, TONS } from './classements.mjs';

export const MODELE_HAIKU = 'claude-haiku-5-5';
/** À augmenter quand la consigne change un classement. 2 : saga familiale et romance. */
export const VERSION_CONSIGNE = 2;
// Sans outils, un tour ne peut que rendre la réponse ; la sortie structurée
// peut en prendre un second si la première ne colle pas au schéma.
const TOURS_MAX = 3;
const BUDGET_MAX_USD = '0.05'; // garde-fou : un livre coûte environ 0,001 $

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
- genre : « polar » (enquête, roman policier, thriller, suspense criminel), « saga familiale » (une famille suivie sur plusieurs générations ou plusieurs tomes, secrets de famille, passé et présent mêlés), « romance » (l'histoire d'amour est au centre), « feel-good » (roman réconfortant : amitié, famille, seconde chance) ou « autre ». Un livre qui convient à plusieurs prend le premier de cette liste.
- sous_genre : pour un polar, « polar régional » (enquête ancrée dans une région française, éditeurs comme Palémon, Bargain ou Ouest-France), « cosy » (enquête légère sans violence crue, souvent menée par une détective amateur), « thriller » (tension, tueur en série, violence) ou « polar étranger » (polar traduit qui n'est ni cosy ni thriller) ; sinon le même que genre.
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

/** Les arguments de `claude -p` pour un livre ; le message part sur l'entrée standard. */
export function argumentsHaiku() {
  return [
    '--tools', '', // aucun outil intégré
    '--strict-mcp-config', // aucun serveur MCP
    '--setting-sources', '', // aucun réglage utilisateur ou projet, donc aucun hook
    '--disable-slash-commands',
    '--no-session-persistence',
    '--system-prompt', CONSIGNE,
    '--output-format', 'json',
    '--json-schema', JSON.stringify(SCHEMA),
    '--model', MODELE_HAIKU,
    '--effort', 'low',
    '--max-turns', String(TOURS_MAX),
    '--max-budget-usd', BUDGET_MAX_USD,
  ];
}

/**
 * Demande à Haiku le classement d'un livre. Lève une erreur si la CLI échoue,
 * si l'API refuse ou ne répond pas, ou si la sortie sort du schéma :
 * l'appelant garde alors le classement de secours.
 * @param {object} o
 * @param {(args: string[], entree: string) => Promise<object>} o.claude voir claude-cli.mjs
 * @returns {Promise<{ genre, sousGenre, chats, ton, jeunesse, resume: string | null }>}
 */
export async function demanderHaiku({ claude, fiche }) {
  const r = await claude(argumentsHaiku(), texteFiche(fiche));
  if (r.is_error || r.subtype !== 'success') {
    // Seuls les champs d'état de la CLI sont cités, jamais le texte rendu.
    const details = [
      r.api_error_status ? `HTTP ${r.api_error_status}` : null,
      r.subtype && r.subtype !== 'success' ? r.subtype : null,
      typeof r.terminal_reason === 'string' && r.terminal_reason !== 'completed' ? r.terminal_reason : null,
    ].filter(Boolean);
    throw new Error(`Claude en erreur : ${details.join(' ') || 'raison inconnue'}`);
  }
  if (!r.structured_output) throw new Error('Haiku n’a pas rendu de sortie structurée');
  return lireSortie(r.structured_output, fiche);
}

function lireSortie(s, fiche) {
  const valide =
    GENRES.includes(s?.genre) && SOUS_GENRES.includes(s.sous_genre) && TONS.includes(s.ton) &&
    typeof s.chats === 'boolean' && typeof s.jeunesse === 'boolean' &&
    (s.resume === null || typeof s.resume === 'string');
  if (!valide) throw new Error('Sortie de Haiku hors schéma');
  // Le sous-genre suit le genre.
  let sousGenre = s.sous_genre;
  if (s.genre !== 'polar') sousGenre = s.genre;
  else if (!SOUS_GENRES_POLAR.includes(sousGenre)) sousGenre = 'autre';
  // Sans résumé source, aucun résumé : Haiku n'invente rien.
  const resume = fiche.resume ? s.resume?.trim() || null : null;
  return { genre: s.genre, sousGenre, chats: s.chats, ton: s.ton, jeunesse: s.jeunesse, resume };
}
