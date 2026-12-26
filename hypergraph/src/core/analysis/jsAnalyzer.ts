/**
 * Static analysis of a JavaScript / TypeScript codebase: which files, functions, classes and
 * module-level variables exist, and what depends on what. Pure; nothing is ever executed.
 *
 * Names are resolved through real lexical scopes (a parameter that shadows a module function is not
 * a dependency on it) and followed across files through ES module and CommonJS imports / exports.
 * What it cannot see: methods called on values of unknown type, computed names, and monkey patching.
 */
import { parse } from '@babel/parser';
import {
  detectAssignment,
  detectCall,
  detectJsxAttribute,
  exprName,
  findStructures,
  LIFECYCLE,
  normalizePath,
  type ApiInfo,
  type Detected,
  type Facet,
  type StructureKind,
} from './facets';

export interface SourceFile {
  /** Relative to the chosen folder, with "/" separators. */
  path: string;
  source: string;
}

export type SymbolKind = 'function' | 'class' | 'variable';

export interface CodeSymbol {
  key: string;
  name: string;
  kind: SymbolKind;
  file: string;
  line: number;
  params: string[];
  exported: boolean;
  /** Key of the enclosing function for a nested function; null at module level. */
  parent: string | null;
  snippet: string;
  /** Comments above, inside and at the end of the definition. */
  comments: string;
}

export type LinkType = 'defines' | 'calls' | 'uses' | 'imports' | 'extends';

export interface CodeLink {
  from: string;
  to: string;
  type: LinkType;
}

/** Somewhere an API is served or requested, or something is set up to run. */
export interface CodeSite {
  facets: Facet[];
  name: string;
  file: string;
  line: number;
  snippet: string;
  /** The function (or file) containing it. */
  owner: string;
  /** Functions that run when it fires. */
  handlers: string[];
  api: ApiInfo | null;
}

export interface CodeStructure {
  name: string;
  kind: StructureKind;
  file: string;
  line: number;
  snippet: string;
  members: string[];
  /** The function / class / variable symbol this is, when it is one at module level. */
  symbol: string | null;
  /** Indexes into CodeModel.structures. */
  relations: Array<{ to: number; type: 'extends' | 'mentions' }>;
}

export interface CodeModel {
  sites: CodeSite[];
  structures: CodeStructure[];
  files: Array<{ key: string; path: string; lines: number; error: string | null; comments: string }>;
  symbols: CodeSymbol[];
  packages: Array<{ key: string; name: string }>;
  links: CodeLink[];
}

export const fileKey = (path: string): string => `file:${path}`;
export const MAX_SNIPPET = 20000;

interface Comment {
  start: number;
  end: number;
  value: string;
}

/** A comment as written, with its line number. */
function showComment(source: string, comment: Comment): string {
  let line = 1;
  for (let i = source.indexOf('\n'); i >= 0 && i < comment.start; i = source.indexOf('\n', i + 1)) line += 1;
  return `line ${line}: ${source.slice(comment.start, comment.end)}`;
}

/** The comments belonging to source[start, end): directly above, inside, and trailing on the last line. */
function commentsOf(source: string, comments: readonly Comment[], start: number, end: number): string {
  // first comment at or after `start`
  let low = 0;
  let high = comments.length;
  while (low < high) {
    const mid = (low + high) >> 1;
    if (comments[mid].start < start) low = mid + 1;
    else high = mid;
  }
  const found: Comment[] = [];
  // above: walking back, only blank space may separate one comment from the next (or from the definition's line)
  let edge = source.lastIndexOf('\n', start) + 1;
  for (let i = low - 1; i >= 0; i -= 1) {
    const comment = comments[i];
    if (comment.end > edge || source.slice(comment.end, edge).trim() !== '') break;
    // a comment trailing other code belongs to that code
    if (source.slice(source.lastIndexOf('\n', comment.start) + 1, comment.start).trim() !== '') break;
    found.unshift(comment);
    edge = comment.start;
  }
  const lineEnd = source.indexOf('\n', end);
  const limit = lineEnd < 0 ? source.length : lineEnd;
  for (let i = low; i < comments.length && comments[i].start < limit; i += 1) found.push(comments[i]);
  return found.map((c) => showComment(source, c)).join('\n');
}

// The AST is walked generically, so nodes are read structurally.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Ast = any;

type Binding =
  | { kind: 'local' }
  | { kind: 'symbol'; key: string }
  /** `name` '*' is the whole module (import * as x, or x = require(...)). */
  | { kind: 'import'; spec: string; name: string };

type Scope = Map<string, Binding>;

type Target = { key: string } | { spec: string; name: string };

interface FileSite extends Omit<CodeSite, 'handlers'> {
  targets: Target[];
}

interface FileFacts {
  path: string;
  sites: FileSite[];
  /** `app.use('/prefix', x)`: what x is, so routes defined there get the prefix. */
  mounts: Array<{ prefix: string; target: Target | null; local: string }>;
  imports: Map<string, { spec: string; name: string }>;
  exports: Map<string, Target>;
  stars: string[];
  references: Array<{ from: string; target: Target; type: 'calls' | 'uses' | 'extends' }>;
  dependencies: Set<string>;
}

const isFunction = (node: Ast): boolean =>
  node?.type === 'FunctionExpression' || node?.type === 'ArrowFunctionExpression' || node?.type === 'FunctionDeclaration';

const isClass = (node: Ast): boolean => node?.type === 'ClassDeclaration' || node?.type === 'ClassExpression';

function children(node: Ast): Ast[] {
  const found: Ast[] = [];
  for (const [key, value] of Object.entries(node)) {
    if (key === 'leadingComments' || key === 'trailingComments' || key === 'innerComments' || key === 'extra' || key === 'loc') continue;
    if (Array.isArray(value)) {
      for (const item of value) if (item && typeof (item as Ast).type === 'string') found.push(item);
    } else if (value && typeof (value as Ast).type === 'string') {
      found.push(value);
    }
  }
  return found;
}

/** Every name a binding pattern introduces. */
function patternNames(pattern: Ast, out: string[] = []): string[] {
  if (!pattern) return out;
  switch (pattern.type) {
    case 'Identifier':
      out.push(pattern.name);
      break;
    case 'ObjectPattern':
      for (const property of pattern.properties) patternNames(property.type === 'RestElement' ? property.argument : property.value, out);
      break;
    case 'ArrayPattern':
      for (const element of pattern.elements) patternNames(element, out);
      break;
    case 'AssignmentPattern':
      patternNames(pattern.left, out);
      break;
    case 'RestElement':
      patternNames(pattern.argument, out);
      break;
    case 'TSParameterProperty':
      patternNames(pattern.parameter, out);
      break;
    default:
      break;
  }
  return out;
}

/** The string of `require('x')` or `import('x')`, else null. */
function requiredSpec(node: Ast): string | null {
  const expression = node?.type === 'AwaitExpression' ? node.argument : node;
  if (expression?.type === 'ImportExpression' && expression.source?.type === 'StringLiteral') return expression.source.value;
  if (expression?.type !== 'CallExpression') return null;
  const callee = expression.callee;
  const loads = (callee.type === 'Identifier' && callee.name === 'require') || callee.type === 'Import';
  const argument = expression.arguments[0];
  return loads && argument?.type === 'StringLiteral' ? argument.value : null;
}

function parseSource(file: SourceFile): Ast {
  const plugins: Array<'jsx' | 'typescript' | 'decorators-legacy'> = ['decorators-legacy'];
  if (/\.tsx?$/i.test(file.path)) plugins.push('typescript');
  if (!/\.ts$/i.test(file.path)) plugins.push('jsx');
  return parse(file.source, { sourceType: 'unambiguous', plugins, errorRecovery: true, allowReturnOutsideFunction: true });
}

function analyzeFile(file: SourceFile, ast: Ast, symbols: Map<string, CodeSymbol>): FileFacts {
  const comments: Comment[] = ast.comments ?? [];
  const facts: FileFacts = { sites: [], mounts: [], imports: new Map(), path: file.path, exports: new Map(), stars: [], references: [], dependencies: new Set() };
  const self = fileKey(file.path);
  const moduleScope: Scope = new Map();
  const scopes: Scope[] = [moduleScope];

  const lookup = (name: string): Binding | undefined => {
    for (let i = scopes.length - 1; i >= 0; i -= 1) {
      const binding = scopes[i].get(name);
      if (binding) return binding;
    }
    return undefined;
  };

  const declareSymbol = (name: string, kind: SymbolKind, node: Ast, parent: string | null, params: Ast[] = []): string => {
    const base = parent ? `${parent}.${name}` : `symbol:${file.path}#${name}`;
    let key = base;
    for (let i = 2; symbols.has(key); i += 1) key = `${base}~${i}`;
    symbols.set(key, {
      key,
      name,
      kind,
      file: file.path,
      line: node.loc?.start.line ?? 0,
      params: params.map((p) => file.source.slice(p.start, p.end)),
      exported: false,
      parent,
      snippet: file.source.slice(node.start, Math.min(node.end, node.start + MAX_SNIPPET)),
      comments: commentsOf(file.source, comments, node.start, node.end),
    });
    return key;
  };

  const bindImport = (scope: Scope, pattern: Ast, spec: string): void => {
    facts.dependencies.add(spec);
    if (pattern.type === 'Identifier') scope.set(pattern.name, { kind: 'import', spec, name: '*' });
    else if (pattern.type === 'ObjectPattern') {
      for (const property of pattern.properties) {
        if (property.type !== 'ObjectProperty') continue;
        const exported = property.key.name ?? property.key.value;
        for (const local of patternNames(property.value)) scope.set(local, { kind: 'import', spec, name: exported });
      }
    }
  };

  /* -------------------------------------------- what the overviews list */

  const constants = new Map<string, string>();
  for (const statement of ast.program.body as Ast[]) {
    const declaration = statement.type === 'ExportNamedDeclaration' ? statement.declaration : statement;
    if (declaration?.type !== 'VariableDeclaration') continue;
    for (const d of declaration.declarations) if (d.id.type === 'Identifier' && d.init?.type === 'StringLiteral') constants.set(d.id.name, d.init.value);
  }
  const servesHttp = /['"](express|fastify|koa|@koa\/router|koa-router|hono|restify|polka)['"]/.test(file.source);
  /** While an inline handler is walked, the calls made inside it. */
  const captures: Target[][] = [];

  const targetOf = (node: Ast): Target | null => {
    const simple = node?.type === 'MemberExpression' && node.object.type === 'Identifier' && !node.computed;
    const binding = node?.type === 'Identifier' ? lookup(node.name) : simple ? lookup(node.object.name) : undefined;
    if (!binding || binding.kind === 'local') return null;
    if (binding.kind === 'symbol') return { key: binding.key };
    return { spec: binding.spec, name: binding.name === '*' && simple ? node.property.name : binding.name };
  };

  const site = (node: Ast, owner: string, found: Detected, targets: Target[]): void => {
    facts.sites.push({
      facets: found.facets,
      name: found.name,
      file: file.path,
      line: node.loc?.start.line ?? 0,
      snippet: file.source.slice(node.start, Math.min(node.end, node.start + 4000)),
      owner,
      targets,
      api: found.api ?? null,
    });
  };

  /** Walks `args`, noting what the handler ones among them run. */
  const visitHandled = (node: Ast, owner: string, found: Detected | null, args: Ast[]): void => {
    const targets: Target[] = [];
    for (const argument of args) {
      const handles = found?.handlers.includes(argument);
      if (handles) captures.push(targets);
      visit(argument, owner);
      if (!handles) continue;
      captures.pop();
      const nested = nestedKeys.get(argument);
      const direct = nested ? { key: nested } : targetOf(argument);
      if (direct) targets.push(direct);
    }
    if (found) site(node, owner, found, targets);
  };

  /* ------------------------------------------------- module declarations */

  const declareTopLevel = (statement: Ast): void => {
    const node = statement.type === 'ExportNamedDeclaration' || statement.type === 'ExportDefaultDeclaration' ? statement.declaration : statement;
    if (!node) return;
    if (node.type === 'ImportDeclaration') {
      if (node.importKind === 'type') return;
      const spec = node.source.value;
      facts.dependencies.add(spec);
      for (const specifier of node.specifiers) {
        const name =
          specifier.type === 'ImportDefaultSpecifier' ? 'default' : specifier.type === 'ImportNamespaceSpecifier' ? '*' : (specifier.imported.name ?? specifier.imported.value);
        moduleScope.set(specifier.local.name, { kind: 'import', spec, name });
      }
    } else if (node.type === 'FunctionDeclaration' || node.type === 'ClassDeclaration' || node.type === 'TSEnumDeclaration') {
      const name = node.id?.name ?? 'default';
      const kind: SymbolKind = node.type === 'FunctionDeclaration' ? 'function' : node.type === 'ClassDeclaration' ? 'class' : 'variable';
      moduleScope.set(name, { kind: 'symbol', key: declareSymbol(name, kind, node, null, node.params) });
    } else if (node.type === 'VariableDeclaration') {
      for (const declarator of node.declarations) {
        const spec = requiredSpec(declarator.init);
        if (spec !== null) {
          bindImport(moduleScope, declarator.id, spec);
          continue;
        }
        for (const name of patternNames(declarator.id)) {
          const init = declarator.init;
          const kind: SymbolKind = isFunction(init) ? 'function' : isClass(init) ? 'class' : 'variable';
          moduleScope.set(name, { kind: 'symbol', key: declareSymbol(name, kind, declarator, null, isFunction(init) ? init.params : []) });
        }
      }
    }
  };

  /* -------------------------------------------------------------- walking */

  const reference = (owner: string, binding: Binding | undefined, type: 'calls' | 'uses' | 'extends', member?: string): void => {
    if (!binding || binding.kind === 'local') return;
    if (type === 'calls' && captures.length > 0) {
      const target: Target =
        binding.kind === 'symbol' ? { key: binding.key } : { spec: binding.spec, name: binding.name === '*' && member !== undefined ? member : binding.name };
      captures[captures.length - 1].push(target);
    }
    if (binding.kind === 'symbol') {
      if (binding.key !== owner) facts.references.push({ from: owner, target: { key: binding.key }, type });
    } else {
      const name = binding.name === '*' && member !== undefined ? member : binding.name;
      facts.references.push({ from: owner, target: { spec: binding.spec, name }, type });
    }
  };

  /** An expression in a position that gives it a role: a callee or a superclass. */
  const visitAs = (node: Ast, owner: string, type: 'calls' | 'uses' | 'extends'): void => {
    if (!node) return;
    if (node.type === 'Identifier' || node.type === 'JSXIdentifier') {
      reference(owner, lookup(node.name), type);
    } else if (
      (node.type === 'MemberExpression' || node.type === 'OptionalMemberExpression' || node.type === 'JSXMemberExpression') &&
      (node.object.type === 'Identifier' || node.object.type === 'JSXIdentifier')
    ) {
      const binding = lookup(node.object.name);
      reference(owner, binding, binding?.kind === 'import' && binding.name === '*' ? type : 'uses', node.property.name);
      if (node.computed) visit(node.property, owner);
    } else {
      visit(node, owner);
    }
  };

  const withScope = (scope: Scope, run: () => void): void => {
    scopes.push(scope);
    run();
    scopes.pop();
  };

  /** Declarations directly inside a function body or block, known before any of it is walked. */
  const scopeFor = (statements: Ast[], owner: string): { scope: Scope; nested: Map<Ast, string> } => {
    const scope: Scope = new Map();
    const nested = new Map<Ast, string>();
    const symbolOwner = owner === self ? null : owner;
    for (const statement of statements) {
      if (statement.type === 'FunctionDeclaration' && statement.id) {
        const key = declareSymbol(statement.id.name, 'function', statement, symbolOwner, statement.params);
        scope.set(statement.id.name, { kind: 'symbol', key });
        nested.set(statement, key);
      } else if (statement.type === 'ClassDeclaration' && statement.id) {
        scope.set(statement.id.name, { kind: 'local' });
      } else if (statement.type === 'VariableDeclaration') {
        for (const declarator of statement.declarations) {
          const spec = requiredSpec(declarator.init);
          if (spec !== null) bindImport(scope, declarator.id, spec);
          else if (isFunction(declarator.init) && declarator.id.type === 'Identifier') {
            const key = declareSymbol(declarator.id.name, 'function', declarator, symbolOwner, declarator.init.params);
            scope.set(declarator.id.name, { kind: 'symbol', key });
            nested.set(declarator.init, key);
          } else {
            for (const name of patternNames(declarator.id)) scope.set(name, { kind: 'local' });
          }
        }
      }
    }
    return { scope, nested };
  };

  const nestedKeys = new Map<Ast, string>();

  /** `var` is visible in the whole function, wherever it is written. */
  const hoistVars = (node: Ast, scope: Scope): void => {
    if (isFunction(node)) return;
    if (node.type === 'VariableDeclaration' && node.kind === 'var') {
      for (const declarator of node.declarations) {
        for (const name of patternNames(declarator.id)) if (!scope.has(name)) scope.set(name, { kind: 'local' });
      }
    }
    for (const child of children(node)) hoistVars(child, scope);
  };

  /** Default values and computed keys inside a pattern are ordinary expressions. */
  const visitPattern = (pattern: Ast, owner: string): void => {
    if (!pattern) return;
    if (pattern.type === 'AssignmentPattern') {
      visitPattern(pattern.left, owner);
      visit(pattern.right, owner);
    } else if (pattern.type === 'ObjectPattern') {
      for (const property of pattern.properties) {
        if (property.computed) visit(property.key, owner);
        visitPattern(property.type === 'RestElement' ? property.argument : property.value, owner);
      }
    } else if (pattern.type === 'ArrayPattern') {
      for (const element of pattern.elements) visitPattern(element, owner);
    } else if (pattern.type === 'MemberExpression') {
      visit(pattern, owner);
    }
  };

  const visitFunction = (node: Ast, owner: string): void => {
    const own = nestedKeys.get(node) ?? owner;
    const scope: Scope = new Map();
    if (node.id && node.type === 'FunctionExpression') scope.set(node.id.name, { kind: 'local' });
    for (const param of node.params) for (const name of patternNames(param)) scope.set(name, { kind: 'local' });
    withScope(scope, () => {
      for (const param of node.params) visitPattern(param, own);
      if (node.body.type === 'BlockStatement') {
        hoistVars(node.body, scope);
        visitBlock(node.body.body, own);
      } else {
        visit(node.body, own);
      }
    });
  };

  function visitBlock(statements: Ast[], owner: string): void {
    const { scope, nested } = scopeFor(statements, owner);
    for (const [node, key] of nested) nestedKeys.set(node, key);
    withScope(scope, () => {
      for (const statement of statements) visit(statement, owner);
    });
  }

  function visit(node: Ast, owner: string): void {
    if (!node) return;
    // Types are not runtime dependencies; only the expression inside a TS wrapper is.
    if (node.type.startsWith('TS')) {
      if (node.expression) visit(node.expression, owner);
      return;
    }
    const spec = requiredSpec(node);
    if (spec !== null) {
      facts.dependencies.add(spec);
      return;
    }
    switch (node.type) {
      case 'Identifier':
        reference(owner, lookup(node.name), 'uses');
        return;
      case 'FunctionDeclaration':
      case 'FunctionExpression':
      case 'ArrowFunctionExpression':
        visitFunction(node, owner);
        return;
      case 'ClassMethod':
      case 'ClassPrivateMethod':
      case 'ObjectMethod':
        if (node.computed) visit(node.key, owner);
        if (LIFECYCLE.has(node.key?.name)) site(node, owner, { facets: ['trigger'], name: node.key.name, handlers: [] }, []);
        visitFunction(node, owner);
        return;
      case 'ClassDeclaration':
      case 'ClassExpression':
        visitAs(node.superClass, owner, 'extends');
        for (const member of node.body.body) visit(member, owner);
        return;
      case 'ClassProperty':
      case 'ClassPrivateProperty':
      case 'ObjectProperty':
        if (node.computed) visit(node.key, owner);
        visit(node.value, owner);
        return;
      case 'MemberExpression':
      case 'OptionalMemberExpression':
        if (node.object.type === 'Identifier') reference(owner, lookup(node.object.name), 'uses', node.computed ? undefined : node.property.name);
        else visit(node.object, owner);
        if (node.computed) visit(node.property, owner);
        return;
      case 'CallExpression':
      case 'OptionalCallExpression':
      case 'NewExpression': {
        visitAs(node.callee, owner, 'calls');
        const [first, ...others] = node.arguments;
        if (node.callee.property?.name === 'use' && first?.type === 'StringLiteral' && first.value.startsWith('/')) {
          for (const other of others) {
            const inner = other.type === 'CallExpression' ? other.callee : other;
            facts.mounts.push({ prefix: first.value, target: targetOf(inner), local: exprName(inner) });
          }
        }
        visitHandled(node, owner, detectCall(node, constants, servesHttp), node.arguments);
        return;
      }
      case 'AssignmentExpression': {
        const found = detectAssignment(node);
        visit(node.left, owner);
        visitHandled(node, owner, found, [node.right]);
        return;
      }
      case 'VariableDeclaration':
        for (const declarator of node.declarations) {
          visitPattern(declarator.id, owner);
          visit(declarator.init, owner);
        }
        return;
      case 'BlockStatement':
        visitBlock(node.body, owner);
        return;
      case 'CatchClause': {
        const scope: Scope = new Map(patternNames(node.param).map((name) => [name, { kind: 'local' }]));
        withScope(scope, () => visit(node.body, owner));
        return;
      }
      case 'ForStatement':
      case 'ForInStatement':
      case 'ForOfStatement': {
        const declaration = node.init ?? node.left;
        const scope: Scope = new Map();
        if (declaration?.type === 'VariableDeclaration') {
          for (const d of declaration.declarations) for (const name of patternNames(d.id)) scope.set(name, { kind: 'local' });
        }
        withScope(scope, () => {
          for (const child of children(node)) visit(child, owner);
        });
        return;
      }
      case 'JSXOpeningElement':
        // <Widget> and <ui.Widget> render a component; <div> is just a tag
        if (node.name.type === 'JSXMemberExpression' || /^[A-Z]/.test(node.name.name ?? '')) visitAs(node.name, owner, 'calls');
        for (const attribute of node.attributes) {
          const found = attribute.type === 'JSXAttribute' ? detectJsxAttribute(exprName(node.name), attribute) : null;
          if (found) visitHandled(attribute, owner, found, [attribute.value.expression]);
          else visit(attribute, owner);
        }
        return;
      case 'JSXAttribute':
        visit(node.value, owner);
        return;
      case 'JSXClosingElement':
      case 'JSXIdentifier':
      case 'BreakStatement':
      case 'ContinueStatement':
      case 'MetaProperty':
        return;
      case 'LabeledStatement':
        visit(node.body, owner);
        return;
      default:
        for (const child of children(node)) visit(child, owner);
    }
  }

  /* -------------------------------------------- exports and top level */

  const exportLocal = (exported: string, local: string): void => {
    const binding = moduleScope.get(local);
    if (!binding || binding.kind === 'local') return;
    if (binding.kind === 'symbol') {
      facts.exports.set(exported, { key: binding.key });
      const symbol = symbols.get(binding.key);
      if (symbol) symbol.exported = true;
    } else {
      facts.exports.set(exported, { spec: binding.spec, name: binding.name });
    }
  };

  /** `module.exports = value` / `exports.name = value`. */
  const exportValue = (name: string, value: Ast): void => {
    if (value.type === 'Identifier') {
      exportLocal(name, value.name);
      return;
    }
    const spec = requiredSpec(value);
    if (spec !== null) {
      facts.dependencies.add(spec);
      facts.exports.set(name, { spec, name: '*' });
      return;
    }
    if (name === 'default' && value.type === 'ObjectExpression') {
      for (const property of value.properties) {
        const key = property.key?.name ?? property.key?.value;
        if (property.type === 'ObjectProperty' && property.value.type === 'Identifier') exportLocal(key, property.value.name);
        else if (property.type === 'ObjectProperty' && isFunction(property.value)) exportFunction(key, property.value);
        else if (property.type === 'ObjectMethod') exportFunction(key, property);
        else visit(property.type === 'SpreadElement' ? property.argument : property.value, self);
      }
      return;
    }
    if (isFunction(value) || isClass(value)) exportFunction(name, value);
    else visit(value, self);
  };

  function exportFunction(name: string, node: Ast): void {
    const label = node.id?.name ?? name;
    const key = declareSymbol(label, isClass(node) ? 'class' : 'function', node, null, node.params);
    facts.exports.set(name, { key });
    const symbol = symbols.get(key);
    if (symbol) symbol.exported = true;
    nestedKeys.set(node, key);
    if (isClass(node)) visit(node, key);
    else visitFunction(node, key);
  }

  const commonJsExport = (expression: Ast): boolean => {
    if (expression.type !== 'AssignmentExpression') return false;
    const left = expression.left;
    if (left.type !== 'MemberExpression' || left.computed) return false;
    const isModuleExports = (n: Ast): boolean => n.type === 'MemberExpression' && n.object.name === 'module' && n.property.name === 'exports';
    if (isModuleExports(left)) exportValue('default', expression.right);
    else if ((left.object.type === 'Identifier' && left.object.name === 'exports') || isModuleExports(left.object)) exportValue(left.property.name, expression.right);
    else return false;
    return true;
  };

  const body: Ast[] = ast.program.body;
  for (const statement of body) declareTopLevel(statement);
  for (const [local, binding] of moduleScope) if (binding.kind === 'import') facts.imports.set(local, binding);

  const walkDeclaration = (node: Ast): void => {
    if (node.type === 'VariableDeclaration') {
      for (const declarator of node.declarations) {
        if (requiredSpec(declarator.init) !== null) continue;
        const binding = moduleScope.get(patternNames(declarator.id)[0]);
        const owner = binding?.kind === 'symbol' ? binding.key : self;
        visitPattern(declarator.id, owner);
        visit(declarator.init, owner);
      }
      return;
    }
    const binding = moduleScope.get(node.id?.name ?? 'default');
    visit(node, binding?.kind === 'symbol' ? binding.key : self);
  };

  for (const statement of body) {
    switch (statement.type) {
      case 'ImportDeclaration':
        break;
      case 'ExportNamedDeclaration': {
        const spec: string | null = statement.source?.value ?? null;
        if (spec !== null) facts.dependencies.add(spec);
        if (statement.declaration) {
          walkDeclaration(statement.declaration);
          const node = statement.declaration;
          const names = node.type === 'VariableDeclaration' ? node.declarations.flatMap((d: Ast) => patternNames(d.id)) : node.id ? [node.id.name] : [];
          for (const name of names) exportLocal(name, name);
        }
        for (const specifier of statement.specifiers) {
          const exported = specifier.exported.name ?? specifier.exported.value;
          if (spec !== null) facts.exports.set(exported, { spec, name: specifier.local ? (specifier.local.name ?? specifier.local.value) : '*' });
          else exportLocal(exported, specifier.local.name);
        }
        break;
      }
      case 'ExportAllDeclaration':
        facts.dependencies.add(statement.source.value);
        facts.stars.push(statement.source.value);
        break;
      case 'ExportDefaultDeclaration': {
        const node = statement.declaration;
        if (node.type === 'FunctionDeclaration' || node.type === 'ClassDeclaration') {
          walkDeclaration(node);
          exportLocal('default', node.id?.name ?? 'default');
        } else {
          exportValue('default', node);
        }
        break;
      }
      case 'FunctionDeclaration':
      case 'ClassDeclaration':
      case 'VariableDeclaration':
        walkDeclaration(statement);
        break;
      case 'ExpressionStatement':
        if (!commonJsExport(statement.expression)) visit(statement, self);
        break;
      default:
        visit(statement, self);
    }
  }
  return facts;
}

const EXTENSIONS = ['.js', '.jsx', '.ts', '.tsx', '.mjs', '.cjs'];

function joinPath(from: string, spec: string): string {
  const parts = spec.startsWith('/') ? [] : from.split('/').slice(0, -1);
  for (const part of spec.split('/')) {
    if (part === '..') parts.pop();
    else if (part !== '.' && part !== '') parts.push(part);
  }
  return parts.join('/');
}

/** Which of the files an import specifier means, or null. */
export function resolveSpecifier(from: string, spec: string, paths: ReadonlySet<string>): string | null {
  let base: string;
  if (spec.startsWith('.') || spec.startsWith('/')) base = joinPath(from, spec);
  else if (spec.startsWith('@/') || spec.startsWith('~/')) {
    const inSrc = resolveSpecifier('', `./src/${spec.slice(2)}`, paths);
    if (inSrc !== null) return inSrc;
    base = spec.slice(2);
  } else return null;
  const stripped = base.replace(/\.(js|jsx|mjs|cjs)$/, '');
  const candidates = [base, ...EXTENSIONS.map((e) => base + e), ...EXTENSIONS.map((e) => stripped + e), ...EXTENSIONS.map((e) => (base ? `${base}/index${e}` : `index${e}`))];
  return candidates.find((candidate) => paths.has(candidate)) ?? null;
}

const packageName = (spec: string): string => spec.split('/').slice(0, spec.startsWith('@') ? 2 : 1).join('/');

const joinRoute = (prefix: string, path: string): string => normalizePath(`${prefix}/${path}`);

/** Resolves handlers, applies router mount prefixes and adds file-based (Next.js style) routes. */
function collectSites(
  model: CodeModel,
  facts: Map<string, FileFacts>,
  paths: ReadonlySet<string>,
  resolveTarget: (from: string, spec: string, name: string) => string | null,
  symbols: Map<string, CodeSymbol>,
): void {
  const resolve = (from: string, target: Target): string | null => ('key' in target ? target.key : resolveTarget(from, target.spec, target.name));

  // prefix per (file, receiver name); receiver '' means every router of that file
  const prefixes = new Map<string, string>();
  for (const file of facts.values()) {
    for (const mount of file.mounts) {
      const key = mount.target ? resolve(file.path, mount.target) : null;
      if (key === null) continue;
      const symbol = symbols.get(key);
      const path = symbol ? symbol.file : key.startsWith('file:') ? key.slice(5) : null;
      if (path === null || !paths.has(path)) continue;
      prefixes.set(path === file.path ? `${path}\n${mount.local}` : `${path}\n`, mount.prefix);
    }
  }

  for (const file of facts.values()) {
    for (const { targets, ...site } of file.sites) {
      const handlers = [...new Set(targets.map((t) => resolve(file.path, t)).filter((k): k is string => k !== null && !k.startsWith('package:')))];
      let api = site.api;
      let name = site.name;
      if (api?.side === 'server') {
        const prefix = prefixes.get(`${file.path}\n${api.receiver}`) ?? prefixes.get(`${file.path}\n`);
        if (prefix) {
          api = { ...api, path: joinRoute(prefix, api.path) };
          name = `${api.method} ${api.path}`;
        }
      }
      model.sites.push({ ...site, api, name, handlers });
    }

    const next = /(?:^|\/)(pages\/api\/.+|app\/(?:.+\/)?route)\.(?:js|jsx|ts|tsx|mjs)$/.exec(file.path);
    if (!next) continue;
    const route = next[1].startsWith('pages/') ? next[1].slice('pages'.length).replace(/\/index$/, '') : next[1].slice('app'.length).replace(/\/route$/, '').replace(/\/\([^)]*\)/g, '');
    const methods = next[1].startsWith('pages/') ? [['ALL', 'default']] : ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS'].map((m) => [m, m]);
    for (const [method, exported] of methods) {
      const target = file.exports.get(exported);
      const key = target ? resolve(file.path, target) : null;
      const symbol = key === null ? undefined : symbols.get(key);
      if (!symbol) continue;
      const path = route || '/';
      model.sites.push({
        facets: ['api', 'trigger'],
        name: `${method} ${path}`,
        file: file.path,
        line: symbol.line,
        snippet: symbol.snippet.slice(0, 4000),
        owner: fileKey(file.path),
        handlers: [symbol.key],
        api: { side: 'server', method, path },
      });
    }
  }

  // calling something when the file loads is a trigger too
  for (const file of facts.values()) {
    const called = new Set<string>();
    for (const reference of file.references) {
      if (reference.from !== fileKey(file.path) || reference.type !== 'calls') continue;
      const key = resolve(file.path, reference.target);
      if (key !== null && symbols.get(key)?.kind === 'function') called.add(key);
    }
    if (called.size > 0) {
      model.sites.push({ facets: ['trigger'], name: 'when the file loads', file: file.path, line: 1, snippet: `// run as soon as ${file.path} is loaded\n${[...called].map((key) => `${symbols.get(key)!.name}();`).join('\n')}`, owner: fileKey(file.path), handlers: [...called], api: null });
    }
  }
}

function collectStructures(
  model: CodeModel,
  facts: Map<string, FileFacts>,
  paths: ReadonlySet<string>,
  found: ReadonlyArray<{ file: string; source: string; structure: ReturnType<typeof findStructures>[number] }>,
  symbols: Map<string, CodeSymbol>,
): void {
  const local = new Map<string, number>();
  const global = new Map<string, number | null>();
  found.forEach(({ file, structure }, i) => {
    if (!local.has(`${file}\n${structure.name}`)) local.set(`${file}\n${structure.name}`, i);
    global.set(structure.name, global.has(structure.name) ? null : i);
  });
  /** What `name`, written in `file`, means: declared there, imported there, or the only one of that name. */
  const resolve = (file: string, name: string): number | null => {
    const here = local.get(`${file}\n${name}`);
    if (here !== undefined) return here;
    const imported = facts.get(file)?.imports.get(name);
    if (imported) {
      const path = resolveSpecifier(file, imported.spec, paths);
      const there = path === null ? undefined : local.get(`${path}\n${imported.name === 'default' ? name : imported.name}`);
      if (there !== undefined) return there;
    }
    return global.get(name) ?? null;
  };

  found.forEach(({ file, source, structure }, i) => {
    const symbol = `symbol:${file}#${structure.name}`;
    const relations = new Map<number, 'extends' | 'mentions'>();
    for (const [names, type] of [[structure.mentions, 'mentions'], [structure.extends, 'extends']] as const) {
      for (const name of names) {
        const to = resolve(file, name);
        if (to !== null && to !== i) relations.set(to, type);
      }
    }
    model.structures.push({
      name: structure.name,
      kind: structure.kind,
      file,
      line: structure.line,
      snippet: source.slice(structure.start, Math.min(structure.end, structure.start + MAX_SNIPPET)),
      members: structure.members,
      symbol: structure.topLevel && symbols.has(symbol) ? symbol : null,
      relations: [...relations].map(([to, type]) => ({ to, type })),
    });
  });
}

export function analyzeCodebase(files: readonly SourceFile[]): CodeModel {
  const symbols = new Map<string, CodeSymbol>();
  const facts = new Map<string, FileFacts>();
  const model: CodeModel = { files: [], symbols: [], packages: [], links: [], sites: [], structures: [] };
  const found: Array<{ file: string; source: string; structure: ReturnType<typeof findStructures>[number] }> = [];

  for (const file of files) {
    let error: string | null = null;
    let comments = '';
    try {
      const ast = parseSource(file);
      comments = ((ast.comments ?? []) as Comment[]).map((c) => showComment(file.source, c)).join('\n').slice(0, MAX_SNIPPET);
      facts.set(file.path, analyzeFile(file, ast, symbols));
      for (const structure of findStructures(ast.program)) found.push({ file: file.path, source: file.source, structure });
    } catch (e) {
      error = e instanceof Error ? e.message : String(e);
    }
    model.files.push({ key: fileKey(file.path), path: file.path, lines: file.source.split('\n').length, error, comments });
  }

  const paths = new Set(files.map((f) => f.path));
  const packages = new Map<string, string>();
  const packageKey = (spec: string): string => {
    const name = packageName(spec);
    packages.set(`package:${name}`, name);
    return `package:${name}`;
  };

  /** Follows an export through re-exports to the thing it names. */
  const exportedKey = (path: string, name: string, seen: Set<string>): string | null => {
    const visit = `${path}\n${name}`;
    const file = facts.get(path);
    if (!file || seen.has(visit)) return null;
    seen.add(visit);
    const target = file.exports.get(name);
    if (target) return 'key' in target ? target.key : resolveTarget(path, target.spec, target.name, seen);
    for (const star of file.stars) {
      const next = resolveSpecifier(path, star, paths);
      const found = next === null ? null : exportedKey(next, name, seen);
      if (found) return found;
    }
    return null;
  };

  const resolveTarget = (from: string, spec: string, name: string, seen = new Set<string>()): string | null => {
    const path = resolveSpecifier(from, spec, paths);
    if (path === null) return spec.startsWith('.') ? null : packageKey(spec);
    if (name === '*') return exportedKey(path, 'default', seen) ?? fileKey(path);
    // a CommonJS object export: the member is in the default export, or is the module itself
    return exportedKey(path, name, seen) ?? exportedKey(path, 'default', seen) ?? fileKey(path);
  };

  const linked = new Map<string, CodeLink>();
  const link = (from: string, to: string, type: LinkType): void => {
    if (from === to) return;
    // containment is kept apart: a file both holds a function and may call it
    const id = `${from}\n${to}\n${type === 'defines'}`;
    const existing = linked.get(id);
    // otherwise one link per pair; the more telling relation wins
    if (!existing) linked.set(id, { from, to, type });
    else if (existing.type === 'uses') existing.type = type;
  };

  for (const symbol of symbols.values()) link(symbol.parent ?? fileKey(symbol.file), symbol.key, 'defines');
  for (const file of facts.values()) {
    for (const spec of file.dependencies) {
      const path = resolveSpecifier(file.path, spec, paths);
      if (path !== null) link(fileKey(file.path), fileKey(path), 'imports');
      else if (!spec.startsWith('.')) link(fileKey(file.path), packageKey(spec), 'imports');
    }
    for (const { from, target, type } of file.references) {
      const to = 'key' in target ? target.key : resolveTarget(file.path, target.spec, target.name);
      if (to !== null) link(from, to, type);
    }
  }

  collectSites(model, facts, paths, resolveTarget, symbols);
  collectStructures(model, facts, paths, found, symbols);

  model.symbols = [...symbols.values()];
  model.packages = [...packages].map(([key, name]) => ({ key, name })).sort((a, b) => a.name.localeCompare(b.name));
  model.links = [...linked.values()];
  return model;
}
