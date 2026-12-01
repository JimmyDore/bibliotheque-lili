// Lance `claude -p` (Claude Code en mode non interactif) sur l'abonnement de
// Jimmy, comme le hub : le jeton CLAUDE_CODE_OAUTH_TOKEN passe par
// l'environnement, jamais en argument, et chaque appel a son propre HOME
// temporaire (aucun réglage, aucune session gardée).
//
//   const claude = creerClaude({ jeton });
//   const resultat = await claude(['--model', 'claude-haiku-5-5', …], 'message');
//
// Rend l'objet JSON final de la CLI (`--output-format json`) : `is_error`,
// `subtype`, `structured_output`… Lève une erreur si la CLI ne démarre pas,
// dépasse le délai ou ne rend pas de JSON. Les messages d'erreur ne citent
// jamais la sortie elle-même.
import { spawn } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const DELAI_MAX_MS = 120_000;
const DISCRET = {
  DISABLE_AUTOUPDATER: '1',
  DISABLE_TELEMETRY: '1',
  DISABLE_ERROR_REPORTING: '1',
  CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1',
};

/**
 * @param {object} o
 * @param {string} o.jeton CLAUDE_CODE_OAUTH_TOKEN (`claude setup-token`)
 * @param {string} [o.executable] chemin de la CLI
 * @param {number} [o.delaiMs] délai maximal d'un appel
 * @returns {(args: string[], entree: string) => Promise<object>}
 */
export function creerClaude({ jeton, executable = 'claude', delaiMs = DELAI_MAX_MS }) {
  if (!jeton) throw new Error('CLAUDE_CODE_OAUTH_TOKEN manque.');
  return async function claude(args, entree) {
    const home = await mkdtemp(join(tmpdir(), 'lili-claude-'));
    try {
      const { code, sortie } = await lancer(executable, ['-p', ...args], entree, {
        cwd: home,
        env: { PATH: process.env.PATH ?? '/usr/local/bin:/usr/bin:/bin', HOME: home, CLAUDE_CODE_OAUTH_TOKEN: jeton, ...DISCRET },
        delaiMs,
      });
      let resultat;
      try {
        resultat = JSON.parse(sortie);
      } catch {
        throw new Error(`claude -p a échoué (code ${code}, pas de JSON)`);
      }
      if (!resultat || typeof resultat !== 'object') throw new Error(`claude -p a échoué (code ${code}, pas de JSON)`);
      return resultat;
    } finally {
      await rm(home, { recursive: true, force: true });
    }
  };
}

function lancer(executable, args, entree, { cwd, env, delaiMs }) {
  return new Promise((ok, echec) => {
    const enfant = spawn(executable, args, { cwd, env, stdio: ['pipe', 'pipe', 'ignore'] });
    const morceaux = [];
    const minuterie = setTimeout(() => {
      enfant.kill('SIGKILL');
      echec(new Error(`claude -p n'a pas répondu en ${delaiMs / 1000} s`));
    }, delaiMs);
    enfant.stdout.on('data', (m) => morceaux.push(m));
    enfant.on('error', (e) => {
      clearTimeout(minuterie);
      echec(new Error(`claude -p n'a pas démarré (${e.code ?? e.name})`));
    });
    enfant.on('close', (code) => {
      clearTimeout(minuterie);
      ok({ code, sortie: Buffer.concat(morceaux).toString('utf8') });
    });
    enfant.stdin.on('error', () => {}); // la CLI peut fermer stdin avant d'avoir tout lu
    enfant.stdin.end(entree);
  });
}
