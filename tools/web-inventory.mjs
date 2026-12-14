/// <reference types="node" />
// Run from the repository root after npm run build. Names with no static importer still need a
// search in dynamic consumers, tests, benchmarks and planned work.
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { execPath, stdout } from 'node:process';
import { dirname, resolve } from 'node:path';
import { parseSync, Visitor } from 'oxc-parser';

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

/** @type {Record<string, {deps: string[], exports: string[]}>} */
const modules = {};
const imported = new Set();
/** @type {Map<string, string[]>} */
const bodies = new Map();

/**
 * @param {string} source
 * @param {import('oxc-parser').Span} body
 * @param {Map<number, {end: number, type?: string}>} spans
 */
function bodyTokens(source, body, spans) {
  // Tokenize the remaining names and punctuators longest-first.
  const token =
    /[\p{ID_Continue}$]+|\.\.\.|>>>=?|===|!==|<<=?|>>=?|&&=?|\|\|=?|\?\?=?|\*\*=?|=>|\+\+|--|\?\.(?!\d)|[+\-*/%&|^<>=!]=|\S/gu;
  token.lastIndex = body.start;
  const values = [];
  while (token.lastIndex < body.end) {
    const match = token.exec(source);
    if (!match || match.index >= body.end) break;
    const span = spans.get(match.index);
    if (span) token.lastIndex = span.end;
    if (span?.type !== 'Line' && span?.type !== 'Block') values.push(source.slice(match.index, token.lastIndex));
  }

  return values;
}

function inspect(name) {
  /** @type {Set<string>} */
  const edges = new Set();
  /** @type {string[]} */
  const exports = [];

  /** @param {unknown} path */
  function edge(path) {
    if (typeof path !== 'string' || !path.startsWith('./') || !path.endsWith('.js')) return;
    const target = path.slice(2);
    edges.add(target);

    return target;
  }

  const source = readFileSync(root + name, 'utf8');
  const parsed = parseSync(name, source, {
    sourceType: 'module',
    preserveParens: false,
    showSemanticErrors: true,
  });
  if (parsed.errors.length) throw Error(name + ': ' + parsed.errors[0].message);

  const { staticImports, staticExports } = parsed.module;
  for (const { moduleRequest, entries } of staticImports) {
    const target = edge(moduleRequest.value);
    for (const { importName } of entries) imported.add(target + ':' + (importName.name ?? '*'));
  }
  for (const { entries } of staticExports) {
    for (const { exportName, importName, moduleRequest } of entries) {
      if (exportName.kind === 'Name') exports.push(exportName.name);
      if (moduleRequest) imported.add(edge(moduleRequest.value) + ':' + (importName.name ?? '*'));
    }
  }

  // Oxc exposes spans instead of a token stream. Keep literals (including
  // regular expressions and template chunks) intact and omit comments.
  const spans = new Map(parsed.comments.map((c) => [c.start, c]));
  const functions = [];
  const collect = (node) => functions.push(node);
  new Visitor({
    ImportExpression(node) {
      edge(node.source.value);
    },
    NewExpression(node) {
      if (node.callee.name === 'URL') edge(node.arguments[0]?.value);
    },
    Literal(node) {
      spans.set(node.start, node);
    },
    TemplateElement(node) {
      spans.set(node.start - 1, { end: node.end + (node.tail ? 1 : 2) });
    },
    FunctionDeclaration: collect,
    FunctionExpression: collect,
    ArrowFunctionExpression: collect,
  }).visit(parsed.program);

  for (const node of functions) {
    const tokens = bodyTokens(source, node.body, spans);
    if (tokens.length < 20) continue;
    const body = JSON.stringify(tokens);
    if (!bodies.has(body)) bodies.set(body, []);
    bodies.get(body).push(name + ':' + source.slice(0, node.start).split('\n').length);
  }

  return { deps: [...edges].sort(), exports: exports.sort() };
}

for (const name of files) modules[name] = inspect(name);

/** @param {string} name @param {Set<string>} [seen] */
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
  modules[name].exports.map((id) => name + ':' + id).filter((key) => !imported.has(key) && !imported.has(name + ':*')),
);
const duplicateBodies = [...bodies.values()].filter((group) => group.length > 1);
const unreachable = files.filter((name) => !app.has(name));

function checkedFiles(project) {
  const config = execFileSync(execPath, ['node_modules/typescript/bin/tsc', '--showConfig', '-p', project], {
    encoding: 'utf8',
  });

  return new Set(JSON.parse(config).files.map((path) => resolve(dirname(project), path)));
}

const checked = checkedFiles('tsconfig.json');
const outsideProject = sources.filter((name) => !checked.has(resolve('src', name)));
const types = {
  listed: sources.length - outsideProject.length,
  outsideProject,
  serviceWorker: checkedFiles('worker/tsconfig.json').has(resolve('worker/sw.ts')),
};
stdout.write(
  JSON.stringify({ count: files.length, types, unreachable, cycles, candidates, duplicateBodies, modules }, null, 2) +
    '\n',
);
