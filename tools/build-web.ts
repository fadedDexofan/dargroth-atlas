// Stage both TypeScript projects before replacing a working site. The browser,
// local server and Live package all consume this same flat module directory.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execPath } from 'node:process';
import { format } from 'oxfmt';

const stage = mkdtempSync(join(tmpdir(), 'atlas-web-'));

function compile(project: string, output: string) {
  execFileSync(execPath, ['node_modules/typescript/bin/tsc', '-p', project, '--outDir', output], {
    stdio: 'inherit',
  });
}

try {
  compile('tsconfig.build.json', join(stage, 'src'));
  compile('worker/tsconfig.json', stage);
  const names = readdirSync(join(stage, 'src'));
  if (names.includes('three.js') || names.some((name) => !name.endsWith('.js')))
    throw Error('Expected flat JavaScript modules without a three.js replacement');
  if (!names.includes('main.js') || !names.includes('connect.js')) throw Error('Missing entry module');

  // Use the same output style for every consumer, including browser probes.
  const options: unknown = JSON.parse(readFileSync('.oxfmtrc.json', 'utf8'));
  if (!options || typeof options !== 'object' || Array.isArray(options)) throw Error('Invalid Oxfmt configuration');
  const files = new Map<string, string>();
  for (const file of ['sw.js', ...names.map((name) => 'src/' + name)]) {
    const filePath = 'web/' + file;
    const source = readFileSync(join(stage, file), 'utf8');
    const { code, errors } = await format(filePath, source, options);
    if (errors[0]) throw Error(filePath + ': ' + errors[0].message);
    files.set(filePath, code);
  }

  for (const [file, text] of files) writeFileSync(file, text);

  for (const name of readdirSync('web/src')) {
    if (name.endsWith('.js') && name !== 'three.js' && !files.has('web/src/' + name)) rmSync('web/src/' + name);
  }
} finally {
  rmSync(stage, { recursive: true, force: true });
}
