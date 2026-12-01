// Le lanceur de `claude -p`, essayé avec un faux exécutable qui rend en JSON
// ce qu'il a reçu : arguments, entrée, environnement, dossier.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { creerClaude } from './claude-cli.mjs';

function fauxClaude(t, script) {
  const dossier = mkdtempSync(join(tmpdir(), 'lili-faux-claude-'));
  t.after(() => rmSync(dossier, { recursive: true, force: true }));
  const chemin = join(dossier, 'claude');
  writeFileSync(chemin, `#!${process.execPath}\n${script}\n`);
  chmodSync(chemin, 0o755);
  return chemin;
}

const ECHO = `
let entree = '';
process.stdin.on('data', (m) => (entree += m));
process.stdin.on('end', () => {
  console.log(JSON.stringify({
    type: 'result', is_error: false, subtype: 'success',
    args: process.argv.slice(2), entree, cwd: process.cwd(),
    home: process.env.HOME, jeton: process.env.CLAUDE_CODE_OAUTH_TOKEN,
    cles: Object.keys(process.env).sort(),
  }));
});`;

test('le jeton passe par l’environnement, jamais en argument, dans un HOME neuf effacé après', async (t) => {
  const claude = creerClaude({ jeton: 'jeton-de-test', executable: fauxClaude(t, ECHO) });
  const r = await claude(['--model', 'claude-haiku-5-5'], 'Titre : Bras de fer\n');
  assert.deepEqual(r.args, ['-p', '--model', 'claude-haiku-5-5']);
  assert.equal(r.entree, 'Titre : Bras de fer\n');
  assert.equal(r.jeton, 'jeton-de-test');
  assert.ok(!r.args.some((a) => a.includes('jeton-de-test')));
  assert.equal(r.cwd.replace(/^\/private/, ''), r.home.replace(/^\/private/, ''));
  assert.ok(!existsSync(r.home), 'le HOME temporaire est effacé');
  // Rien d'autre de l'environnement du serveur (SESSION_SECRET, clés…).
  assert.deepEqual(r.cles.filter((c) => !c.startsWith('__CF') && c !== 'PWD' && c !== 'SHLVL' && c !== '_'), [
    'CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC', 'CLAUDE_CODE_OAUTH_TOKEN', 'DISABLE_AUTOUPDATER',
    'DISABLE_ERROR_REPORTING', 'DISABLE_TELEMETRY', 'HOME', 'PATH',
  ]);
});

test('une sortie qui n’est pas du JSON, une CLI absente ou trop lente : une erreur qui ne cite pas la sortie', async (t) => {
  const bavarde = creerClaude({ jeton: 'j', executable: fauxClaude(t, `console.log('secret du message'); process.exit(3);`) });
  await assert.rejects(bavarde([], ''), (e) => /code 3, pas de JSON/.test(e.message) && !/secret/.test(e.message));

  const absente = creerClaude({ jeton: 'j', executable: join(tmpdir(), 'pas-de-claude-ici') });
  await assert.rejects(absente([], ''), /n'a pas démarré \(ENOENT\)/);

  const lente = creerClaude({ jeton: 'j', executable: fauxClaude(t, 'setTimeout(() => {}, 10_000);'), delaiMs: 200 });
  await assert.rejects(lente([], ''), /n'a pas répondu en 0.2 s/);
});

test('sans jeton, pas de lanceur', () => {
  assert.throws(() => creerClaude({ jeton: null }), /CLAUDE_CODE_OAUTH_TOKEN manque/);
});
