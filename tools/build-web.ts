// Stage both TypeScript projects before replacing a working site. The browser,
// local server and Live package all consume this same flat module directory.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { argv, execPath } from 'node:process';
import { format } from 'oxfmt';
import { options } from './format-options.ts';
import { offlineAssets } from './offline-assets.ts';

// Packaging Live from a sparse checkout still needs the modules for the DLL's map digest.
const live = argv.length === 3 && argv[2] === '--live';
if (!live && argv.length !== 2) throw Error('Usage: node tools/build-web.ts [--live]');
const data = live ? readdirSync('web/data/v0.4').filter((name) => name.endsWith('.json')) : [];
const liveOnly = data.length === 1 && data[0] === 'connect-ru.json';
const stage = mkdtempSync(join(tmpdir(), 'atlas-web-'));

function compile(project: string, output: string) {
  execFileSync(execPath, ['node_modules/typescript/bin/tsc', '-p', project, '--outDir', output], {
    stdio: 'inherit',
  });
}

function workerSource(source: string, modules: ReadonlyMap<string, string>) {
  // Hash the formatted modules in this build, never files left by an older build.
  const files: Record<string, string> = {};
  for (const asset of [...offlineAssets, ...modules.keys()].sort()) {
    const file = 'web/' + (asset === './' ? 'index.html' : asset);
    if (Object.hasOwn(files, asset)) throw Error('Duplicate offline asset: ' + asset);
    files[asset] =
      'sha256-' +
      createHash('sha256')
        .update(modules.get(asset) ?? readFileSync(file))
        .digest('base64');
  }

  // Keep this single JSON declaration outside formatting. The Python private
  // builder checks it and hashes the same sorted file table.
  const revision = createHash('sha256').update(JSON.stringify(files)).digest('hex');
  const install = JSON.stringify({ namespace: 'dargroth', revision, files });
  const strict = "'use strict';\n";
  if (!source.startsWith(strict)) throw Error('Missing worker strict mode directive');
  return `${strict}const atlasInstall = ${install};\n${source.slice(strict.length)}`;
}

try {
  compile('tsconfig.build.json', join(stage, 'src'));
  if (!liveOnly) compile('worker/tsconfig.json', stage);
  const names = readdirSync(join(stage, 'src'));
  if (names.includes('three.js') || names.some((name) => !name.endsWith('.js')))
    throw Error('Expected flat JavaScript modules without a three.js replacement');
  if (!names.includes('main.js') || !names.includes('connect.js')) throw Error('Missing entry module');

  // Generate the worker last, after formatting every module and before publishing any file.
  const files = new Map<string, string>();
  const outputs = names.map((name) => 'src/' + name);
  if (!liveOnly) outputs.push('sw.js');
  for (const file of outputs) {
    const filePath = 'web/' + file;
    const source = readFileSync(join(stage, file), 'utf8');
    const { code, errors } = await format(filePath, source, options);
    if (errors[0]) throw Error(filePath + ': ' + errors[0].message);
    files.set(file, file === 'sw.js' ? workerSource(code, files) : code);
  }

  for (const [file, text] of files) writeFileSync('web/' + file, text);

  for (const name of readdirSync('web/src')) {
    if (name.endsWith('.js') && name !== 'three.js' && !files.has('src/' + name)) rmSync('web/src/' + name);
  }
} finally {
  rmSync(stage, { recursive: true, force: true });
}
