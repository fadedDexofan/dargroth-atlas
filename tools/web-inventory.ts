// Run from the repository root after npm run build. Names with no static importer still need a
// search in dynamic consumers, tests, benchmarks and planned work.
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { execPath, stdout } from 'node:process';
import { dirname, resolve } from 'node:path';
import { parseSync, Visitor, type Span } from 'oxc-parser';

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

const modules = new Map<string, { deps: string[]; exports: string[] }>();
const imported = new Set<string>();
const bodies = new Map<string, string[]>();
type Spans = Map<number, { end: number; type?: string }>;

function bodyTokens(source: string, body: Span, spans: Spans) {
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

function inspect(name: string) {
  const edges = new Set<string>();
  const exports: string[] = [];

  function edge(path: unknown) {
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
  if (parsed.errors[0]) throw Error(name + ': ' + parsed.errors[0].message);

  const { staticImports, staticExports } = parsed.module;
  for (const { moduleRequest, entries } of staticImports) {
    const target = edge(moduleRequest.value);
    for (const { importName } of entries) imported.add(target + ':' + (importName.name ?? '*'));
  }
  for (const { entries } of staticExports) {
    for (const { exportName, importName, moduleRequest } of entries) {
      if (exportName.kind === 'Name' && exportName.name != null) exports.push(exportName.name);
      if (moduleRequest) imported.add(edge(moduleRequest.value) + ':' + (importName.name ?? '*'));
    }
  }

  // Oxc exposes spans instead of a token stream. Keep literals (including
  // regular expressions and template chunks) intact and omit comments.
  const spans: Spans = new Map(parsed.comments.map((c) => [c.start, c]));
  const functions: { start: number; body: Span }[] = [];
  const collect = (node: { start: number; body?: Span | null }) => {
    if (node.body) functions.push({ start: node.start, body: node.body });
  };
  new Visitor({
    ImportExpression(node) {
      if (node.source.type === 'Literal') edge(node.source.value);
    },
    NewExpression(node) {
      const arg = node.arguments[0];
      if (node.callee.type === 'Identifier' && node.callee.name === 'URL' && arg?.type === 'Literal') edge(arg.value);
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
    const locations = bodies.get(body) ?? [];
    bodies.set(body, locations);
    locations.push(name + ':' + source.slice(0, node.start).split('\n').length);
  }

  return { deps: [...edges].sort(), exports: exports.sort() };
}

for (const name of files) modules.set(name, inspect(name));

function info(name: string) {
  const entry = modules.get(name);
  if (!entry) throw Error('Unknown module ' + name);
  return entry;
}

function reachable(name: string, seen = new Set<string>()) {
  if (seen.has(name) || name === 'three.js') return seen;
  seen.add(name);
  for (const dep of info(name).deps) reachable(dep, seen);

  return seen;
}

const app = reachable('connect.js', reachable('main.js'));
const cycles = [];
const assigned = new Set<string>();
for (const name of files) {
  if (assigned.has(name)) continue;
  const group = [...reachable(name)].filter((dep) => reachable(dep).has(name)).sort();
  if (group.length > 1) cycles.push(group);
  for (const dep of group) assigned.add(dep);
}

const candidates = files.flatMap((name) =>
  info(name)
    .exports.map((id) => name + ':' + id)
    .filter((key) => !imported.has(key) && !imported.has(name + ':*')),
);
const duplicateBodies = [...bodies.values()].filter((group) => group.length > 1);
const unreachable = files.filter((name) => !app.has(name));

function checkedFiles(project: string) {
  const config = execFileSync(execPath, ['node_modules/typescript/bin/tsc', '--showConfig', '-p', project], {
    encoding: 'utf8',
  });

  const parsed: unknown = JSON.parse(config);
  if (!parsed || typeof parsed !== 'object' || !('files' in parsed) || !Array.isArray(parsed.files))
    throw Error('Missing file list for ' + project);
  const paths = new Set<string>();
  for (const path of parsed.files) {
    if (typeof path !== 'string') throw Error('Invalid path in ' + project);
    paths.add(resolve(dirname(project), path));
  }

  return paths;
}

const checked = checkedFiles('tsconfig.json');
const outsideProject = sources.filter((name) => !checked.has(resolve('src', name)));
const types = {
  listed: sources.length - outsideProject.length,
  outsideProject,
  serviceWorker: checkedFiles('worker/tsconfig.json').has(resolve('worker/sw.ts')),
};
stdout.write(
  JSON.stringify(
    {
      count: files.length,
      types,
      unreachable,
      cycles,
      candidates,
      duplicateBodies,
      modules: Object.fromEntries(modules),
    },
    null,
    2,
  ) + '\n',
);
