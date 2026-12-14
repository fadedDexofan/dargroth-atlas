// Run from the repository root after npm run build. Names with no static importer still need a
// search in dynamic consumers, tests, benchmarks and planned work.
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { stdout } from 'node:process';
import { Linter } from 'eslint';
import { execFileSync } from 'node:child_process';
import { execPath } from 'node:process';
import { resolve } from 'node:path';

const root = 'web/src/';
const files = readdirSync(root)
  .filter((name) => name.endsWith('.js') && name !== 'three.js')
  .sort();
const sources = readdirSync('src')
  .filter((name) => name.endsWith('.ts') && !name.endsWith('.d.ts'))
  .sort();
if (
  !existsSync('web/sw.js') ||
  !sources.length ||
  sources.length !== files.length ||
  sources.some((name, i) => name.slice(0, -3) + '.js' !== files[i])
) {
  throw Error('The generated modules do not match src/. Run npm run build first.');
}

const linter = new Linter();
const modules = {};
const imported = new Set();
const bodies = new Map();

function inspect(name) {
  const edges = new Set();
  const exports = [];

  function edge(path) {
    if (!path?.startsWith('./') || !path.endsWith('.js')) return;
    const target = path.slice(2);
    edges.add(target);

    return target;
  }

  function create({ sourceCode }) {
    return {
      ImportDeclaration(node) {
        const target = edge(node.source.value);
        for (const spec of node.specifiers) imported.add(target + ':' + (spec.imported?.name ?? '*'));
      },
      ImportExpression(node) {
        edge(node.source.value);
      },
      NewExpression(node) {
        if (node.callee.name === 'URL') edge(node.arguments[0]?.value);
      },
      ExportNamedDeclaration(node) {
        if (node.declaration?.id) exports.push(node.declaration.id.name);
        else if (node.declaration) {
          exports.push(...sourceCode.getDeclaredVariables(node.declaration).map((v) => v.name));
        }

        for (const spec of node.specifiers) {
          exports.push(spec.exported.name);
          if (node.source) imported.add(edge(node.source.value) + ':' + spec.local.name);
        }
      },
      'FunctionDeclaration, FunctionExpression, ArrowFunctionExpression'(node) {
        const tokens = sourceCode.getTokens(node.body);
        if (tokens.length < 20) return;
        const body = JSON.stringify(tokens.map((t) => t.value));
        if (!bodies.has(body)) bodies.set(body, []);
        bodies.get(body).push(name + ':' + node.loc.start.line);
      },
    };
  }

  const messages = linter.verify(readFileSync(root + name, 'utf8'), {
    plugins: { audit: { rules: { inventory: { create } } } },
    rules: { 'audit/inventory': 'error' },
  });
  if (messages.length) throw Error(name + ': ' + messages[0].message);

  return { deps: [...edges].sort(), exports: exports.sort() };
}

for (const name of files) modules[name] = inspect(name);

function reachable(name, seen = new Set()) {
  if (seen.has(name) || name === 'three.js') return seen;
  seen.add(name);
  for (const dep of modules[name].deps) reachable(dep, seen);

  return seen;
}

const app = reachable('connect.js', reachable('main.js'));
const cycles = [];
const assigned = new Set();
for (const name of files) {
  if (assigned.has(name)) continue;
  const group = [...reachable(name)].filter((dep) => reachable(dep).has(name)).sort();
  if (group.length > 1) cycles.push(group);
  for (const dep of group) assigned.add(dep);
}

const candidates = files.flatMap((name) =>
  modules[name].exports
    .map((id) => name + ':' + id)
    .filter((key) => !imported.has(key) && !imported.has(name + ':*')),
);
const duplicateBodies = [...bodies.values()].filter((group) => group.length > 1);
const unreachable = files.filter((name) => !app.has(name));

function checkedFiles(project) {
  const config = execFileSync(
    execPath,
    ['node_modules/typescript/bin/tsc', '--showConfig', '-p', project],
    {
      encoding: 'utf8',
    },
  );

  return new Set(JSON.parse(config).files.map((path) => resolve(path)));
}

const checked = checkedFiles('tsconfig.json');
const outsideProject = sources.filter((name) => !checked.has(resolve('src', name)));
const types = {
  listed: sources.length - outsideProject.length,
  outsideProject,
  serviceWorker: checkedFiles('tsconfig.worker.json').has(resolve('worker/sw.ts')),
};
stdout.write(
  JSON.stringify(
    { count: files.length, types, unreachable, cycles, candidates, duplicateBodies, modules },
    null,
    2,
  ) + '\n',
);
