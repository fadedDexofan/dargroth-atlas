// Derive the return type of the map's ID lookup from its HTML. No client-side registry.
import { readFileSync, writeFileSync } from 'node:fs';
import { format } from 'oxfmt';
import { parse, type DefaultTreeAdapterMap } from 'parse5';

const path = 'types/controls.d.ts';
const ids = new Map<string, string>();

function visit(node: DefaultTreeAdapterMap['node']) {
  if ('attrs' in node) {
    const id = node.attrs.find((attr) => attr.name === 'id')?.value;
    if (id) {
      if (ids.has(id)) throw Error('Duplicate control ID ' + id);
      ids.set(id, node.tagName);
    }
  }

  if ('childNodes' in node) for (const child of node.childNodes) visit(child);
}

visit(parse(readFileSync('web/index.html', 'utf8')));
const raw = [
  '// Generated from web/index.html by node tools/control-types.ts --write.',
  'interface Tags {',
  ...[...ids.keys()].sort().map((id) => '  ' + id + ": '" + ids.get(id) + "';"),
  '}',
  '',
  'export type Control<K extends string> = K extends keyof Tags ? HTMLElementTagNameMap[Tags[K]] : HTMLElement;',
  '',
].join('\n');

const options: unknown = JSON.parse(readFileSync('.oxfmtrc.json', 'utf8'));
if (!options || typeof options !== 'object' || Array.isArray(options)) throw Error('Invalid Oxfmt configuration');
const { code: source, errors } = await format(path, raw, options);
if (errors[0]) throw Error(errors[0].message);
if (process.argv.includes('--write')) writeFileSync(path, source);
else if (readFileSync(path, 'utf8') !== source)
  throw Error('Update control types with node tools/control-types.ts --write');
