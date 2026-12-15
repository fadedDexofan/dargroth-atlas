import { execFileSync } from 'node:child_process';
import { execPath } from 'node:process';
import { dirname, resolve } from 'node:path';

export function checkedFiles(project: string) {
  const config = execFileSync(execPath, ['node_modules/typescript/bin/tsc', '--showConfig', '-p', project], {
    encoding: 'utf8',
  });

  const parsed: unknown = JSON.parse(config);
  if (!parsed || typeof parsed !== 'object' || !('files' in parsed) || !Array.isArray(parsed.files))
    throw Error('Missing file list for ' + project);
  if (!('compilerOptions' in parsed)) throw Error('Missing options for ' + project);
  const options = parsed.compilerOptions;
  if (!options || typeof options !== 'object' || !('strict' in options) || options.strict !== true)
    throw Error('Enable strict checking for ' + project);
  const paths = new Set<string>();
  for (const path of parsed.files) {
    if (typeof path !== 'string') throw Error('Invalid path in ' + project);
    paths.add(resolve(dirname(project), path));
  }

  return paths;
}
