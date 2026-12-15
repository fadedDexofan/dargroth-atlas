import { readdirSync, readFileSync } from 'node:fs';
import { SourceTextModule } from 'node:vm';

// Node 22 exposes its module parser only with --experimental-vm-modules.
const root = new URL('../web/src/', import.meta.url);
const files = readdirSync(root).filter((name) => name.endsWith('.js'));
const graph = files.map((name) => {
  const file = new URL(name, root);
  const source = new SourceTextModule(readFileSync(file, 'utf8'), { identifier: file.href });
  return ['./' + name, source.dependencySpecifiers] as const;
});
process.stdout.write(JSON.stringify(graph));
