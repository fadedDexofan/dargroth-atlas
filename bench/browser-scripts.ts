import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

// Node strips TypeScript on import. Only serialize self-contained functions:
// closure bindings and top-level imports do not travel into a Playwright page.
const file = process.argv[2];
if (!file || !file.endsWith('.ts')) throw Error('Expected a TypeScript probe module');
const probes: unknown = await import(pathToFileURL(resolve(file)).href);
if (!probes || typeof probes !== 'object') throw Error('Invalid probe module');
const scripts: Record<string, string> = {};
for (const [name, probe] of Object.entries(probes)) {
  if (typeof probe !== 'function') throw Error('Expected an exported function: ' + name);
  scripts[name] = '(' + Function.prototype.toString.call(probe) + ')';
}
process.stdout.write(JSON.stringify(scripts));
