// Stage both TypeScript projects before replacing a working site. The browser,
// local server and Live package all consume this same flat module directory.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execPath } from 'node:process';
import { ESLint } from 'eslint';
import { format, resolveConfig } from 'prettier';

const stage = mkdtempSync(join(tmpdir(), 'atlas-web-'));

function compile(project, output) {
  execFileSync(execPath, ['node_modules/typescript/bin/tsc', '-p', project, '--outDir', output], {
    stdio: 'inherit',
  });
}

try {
  compile('tsconfig.json', join(stage, 'src'));
  compile('tsconfig.worker.json', stage);
  const names = readdirSync(join(stage, 'src'));
  if (names.includes('three.js') || names.some((name) => !name.endsWith('.js')))
    throw Error('Expected flat JavaScript modules without a three.js replacement');
  if (!names.includes('main.js') || !names.includes('connect.js')) throw Error('Missing entry module');

  // TypeScript removes statement spacing. Restore the existing JS style
  // without applying any code fixes. Camera probes also read this output.
  const layout = new ESLint({ fix: true, fixTypes: ['layout'] });
  const options = await resolveConfig('web/src/main.js');
  const files = new Map();
  for (const file of ['sw.js', ...names.map((name) => 'src/' + name)]) {
    const filePath = 'web/' + file;
    const source = readFileSync(join(stage, file), 'utf8');
    const [result] = await layout.lintText(source, { filePath });
    files.set(filePath, await format(result.output ?? source, { ...options, filepath: filePath }));
  }

  for (const [file, text] of files) writeFileSync(file, text);

  for (const name of readdirSync('web/src')) {
    if (name.endsWith('.js') && name !== 'three.js' && !files.has('web/src/' + name))
      rmSync('web/src/' + name);
  }
} finally {
  rmSync(stage, { recursive: true, force: true });
}
