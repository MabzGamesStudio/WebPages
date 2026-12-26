/**
 * Recognising, from syntax alone, the things the codebase overviews list: data structures, API
 * routes and requests, function triggers and user interactions. Heuristics for common JavaScript
 * and React / Express style code; nothing is executed.
 */

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Ast = any;

export type Facet = 'api' | 'trigger' | 'ui';

export interface ApiInfo {
  side: 'client' | 'server';
  method: string;
  path: string;
  /** Server routes: the name of the app / router variable they are registered on. */
  receiver?: string;
}

export interface Detected {
  facets: Facet[];
  name: string;
  /** Expressions that run when this fires (functions, or references to them). */
  handlers: Ast[];
  api?: ApiInfo;
}

export type StructureKind = 'class' | 'interface' | 'type' | 'enum' | 'object' | 'array' | 'collection';

export interface FoundStructure {
  name: string;
  kind: StructureKind;
  line: number;
  start: number;
  end: number;
  members: string[];
  /** Names of other structures this one extends / implements, or mentions in its fields. */
  extends: string[];
  mentions: string[];
  topLevel: boolean;
}

const UI_EVENTS = new Set(
  ('click dblclick contextmenu auxclick keydown keyup keypress mousedown mouseup mousemove mouseenter mouseleave mouseover mouseout wheel scroll ' +
    'pointerdown pointerup pointermove pointerenter pointerleave pointercancel touchstart touchend touchmove touchcancel ' +
    'drag dragstart dragend dragover dragenter dragleave drop submit input change focus blur focusin focusout paste copy cut resize beforeunload popstate hashchange').split(' '),
);
const HTTP = new Set(['get', 'post', 'put', 'patch', 'delete', 'head', 'options', 'all']);
const CLIENTS = /^(axios|api|http|https|client|\$http|\$|superagent|request|ky|got)$|client$|api$/i;
const ROUTERS = /^(app|router|server|fastify|route|r)$|router$|app$|routes$/i;
const TIMERS = new Set(['setTimeout', 'setInterval', 'setImmediate', 'requestAnimationFrame', 'requestIdleCallback', 'queueMicrotask']);
const EFFECTS = new Set(['useEffect', 'useLayoutEffect', 'useInsertionEffect']);
const OBSERVERS = new Set(['MutationObserver', 'ResizeObserver', 'IntersectionObserver', 'PerformanceObserver']);
export const LIFECYCLE = new Set(['componentDidMount', 'componentDidUpdate', 'componentWillUnmount', 'connectedCallback', 'disconnectedCallback', 'attributeChangedCallback', 'ngOnInit', 'ngOnDestroy']);

const isFunctionLike = (n: Ast): boolean => n?.type === 'FunctionExpression' || n?.type === 'ArrowFunctionExpression';
const isHandler = (n: Ast): boolean => isFunctionLike(n) || n?.type === 'Identifier' || n?.type === 'MemberExpression';

/** `a.b.c` as text, for labels. */
export function exprName(node: Ast): string {
  if (!node) return '';
  if (node.type === 'Identifier' || node.type === 'JSXIdentifier') return node.name;
  if (node.type === 'ThisExpression') return 'this';
  if (node.type === 'MemberExpression' || node.type === 'OptionalMemberExpression' || node.type === 'JSXMemberExpression') {
    const object = exprName(node.object);
    const property = node.computed ? '[…]' : exprName(node.property);
    return object ? `${object}.${property}` : property;
  }
  if (node.type === 'CallExpression') return `${exprName(node.callee)}()`;
  return '';
}

/** A URL written as a literal, template or concatenation; unknown parts become "*". Null if nothing is literal. */
export function literalPath(node: Ast, constants: ReadonlyMap<string, string>): string | null {
  if (!node) return null;
  if (node.type === 'StringLiteral') return node.value;
  if (node.type === 'Identifier') return constants.get(node.name) ?? null;
  if (node.type === 'TemplateLiteral') {
    let out = '';
    node.quasis.forEach((quasi: Ast, i: number) => {
      out += quasi.value.cooked ?? quasi.value.raw;
      const hole = node.expressions[i];
      if (hole) out += literalPath(hole, constants) ?? '*';
    });
    return /[^*]/.test(out) ? out : null;
  }
  if (node.type === 'BinaryExpression' && node.operator === '+') {
    const left = literalPath(node.left, constants);
    const right = literalPath(node.right, constants);
    if (left === null && right === null) return null;
    return (left ?? '*') + (right ?? '*');
  }
  return null;
}

/** "GET /users/:id" and `/users/${id}?x=1` compare equal. */
export function normalizePath(path: string): string {
  const bare = path.replace(/^[a-z]+:\/\/[^/]+/i, '').replace(/[?#].*$/, '');
  const parts = bare.split('/').filter((p) => p !== '');
  return `/${parts.map((p) => (p.startsWith(':') || p.includes('*') || p.startsWith('[') ? '*' : p)).join('/')}`;
}

const looksLikeUrl = (path: string | null): path is string => path !== null && /^(\/|\*\/|https?:\/\/|wss?:\/\/)/.test(path);

const property = (object: Ast, name: string): Ast =>
  object?.type === 'ObjectExpression' ? object.properties.find((p: Ast) => (p.key?.name ?? p.key?.value) === name) : undefined;

const methodOf = (options: Ast, fallback: string): string => {
  const value = property(options, 'method')?.value;
  return value?.type === 'StringLiteral' ? value.value.toUpperCase() : fallback;
};

const client = (method: string, path: string, handlers: Ast[] = []): Detected => ({
  facets: ['api'],
  name: `${method} ${path}`,
  handlers,
  api: { side: 'client', method, path },
});

const server = (method: string, path: string, receiver: string, handlers: Ast[]): Detected => ({
  facets: ['api', 'trigger'],
  name: `${method} ${path}`,
  handlers,
  api: { side: 'server', method, path, receiver },
});

const listener = (event: string, target: string, handler: Ast): Detected => ({
  facets: UI_EVENTS.has(event.toLowerCase()) ? ['ui', 'trigger'] : ['trigger'],
  name: `${event}${target ? ` on ${target}` : ''}`,
  handlers: [handler],
});

/** A call or `new` expression that is an API request / route or registers something to run later. */
export function detectCall(node: Ast, constants: ReadonlyMap<string, string>, servesHttp: boolean): Detected | null {
  const callee = node.callee;
  const args: Ast[] = node.arguments;
  const last = args[args.length - 1];

  if (node.type === 'NewExpression') {
    const name = exprName(callee);
    if (OBSERVERS.has(name) && args[0]) return { facets: ['trigger'], name, handlers: [args[0]] };
    if (name === 'WebSocket' || name === 'EventSource') {
      const path = literalPath(args[0], constants);
      return path === null ? null : client(name === 'WebSocket' ? 'WS' : 'SSE', path);
    }
    return null;
  }

  if (callee.type === 'Identifier') {
    const name: string = callee.name;
    if (TIMERS.has(name) && args[0] && isHandler(args[0])) {
      const delay = args[1]?.type === 'NumericLiteral' ? ` ${args[1].value} ms` : '';
      return { facets: ['trigger'], name: `${name}${delay}`, handlers: [args[0]] };
    }
    if (EFFECTS.has(name) && args[0]) {
      const deps = args[1]?.type === 'ArrayExpression' ? args[1].elements.map(exprName).join(', ') : null;
      return { facets: ['trigger'], name: deps === null ? `${name}: every render` : deps === '' ? `${name}: on mount` : `${name}: ${deps} changes`, handlers: [args[0]] };
    }
    if (/^(fetch|request|apiFetch|fetchJson|fetchJSON|apiRequest)$/.test(name)) {
      const path = literalPath(args[0], constants);
      if (name === 'fetch' ? path !== null : looksLikeUrl(path)) return client(methodOf(args[1], 'GET'), path as string);
    }
    if (name === 'axios') {
      const url = property(args[0], 'url');
      const path = url ? literalPath(url.value, constants) : literalPath(args[0], constants);
      if (path !== null) return client(methodOf(url ? args[0] : args[1], 'GET'), path);
    }
    return null;
  }

  if (callee.type !== 'MemberExpression' && callee.type !== 'OptionalMemberExpression') return null;
  if (callee.computed) return null;
  const method: string = callee.property.name;
  const target = exprName(callee.object);
  const short = target.split('.').pop() ?? '';

  if (method === 'addEventListener' && args[0]?.type === 'StringLiteral' && args[1]) return listener(args[0].value, target, args[1]);
  if ((method === 'on' || method === 'once' || method === 'addListener' || method === 'prependListener') && args[0]?.type === 'StringLiteral' && last !== args[0] && isHandler(last)) {
    return listener(args[0].value, target, last);
  }
  if (method === 'subscribe' && args[0] && isHandler(args[0])) return { facets: ['trigger'], name: `subscribe on ${target}`, handlers: [args[0]] };
  if (method === 'schedule' && /cron|schedule/i.test(target) && args[1]) {
    const when = args[0]?.type === 'StringLiteral' ? ` "${args[0].value}"` : '';
    return { facets: ['trigger'], name: `schedule${when}`, handlers: [args[1]] };
  }
  if (method === 'nextTick' && short === 'process' && args[0]) return { facets: ['trigger'], name: 'process.nextTick', handlers: [args[0]] };
  if (method === 'open' && args.length >= 2 && args[0]?.type === 'StringLiteral' && HTTP.has(args[0].value.toLowerCase())) {
    const path = literalPath(args[1], constants);
    return path === null ? null : client(args[0].value.toUpperCase(), path);
  }
  if (method === 'route' && args[0]?.type === 'ObjectExpression') {
    const url = literalPath(property(args[0], 'url')?.value, constants);
    const handler = property(args[0], 'handler')?.value;
    return url === null ? null : server(methodOf(args[0], 'GET'), url, short, handler ? [handler] : []);
  }

  if (!HTTP.has(method)) return null;
  const path = literalPath(args[0], constants);
  if (!looksLikeUrl(path)) return null;
  const verb = method.toUpperCase();
  const routerName = ROUTERS.test(short);
  const clientName = CLIENTS.test(short) && !routerName;
  if (!clientName && args.length > 1 && (isFunctionLike(last) || (servesHttp && routerName && (isHandler(last) || last.type === 'CallExpression')))) {
    return server(verb, path, short, args.slice(1));
  }
  if (clientName) return client(verb, path);
  return null;
}

/** JSX `onClick={...}` and friends. */
export function detectJsxAttribute(element: string, attribute: Ast): Detected | null {
  const name: string = attribute.name?.name ?? '';
  if (!/^on[A-Z]/.test(name)) return null;
  const value = attribute.value?.type === 'JSXExpressionContainer' ? attribute.value.expression : null;
  if (!value || value.type === 'JSXEmptyExpression') return null;
  return { facets: ['ui', 'trigger'], name: `${name} <${element}>`, handlers: [value] };
}

/** `element.onclick = handler`. */
export function detectAssignment(node: Ast): Detected | null {
  const left = node.left;
  if (left.type !== 'MemberExpression' || left.computed) return null;
  const name: string = left.property.name ?? '';
  if (!/^on[a-z]+$/.test(name) || !isHandler(node.right)) return null;
  return listener(name.slice(2), exprName(left.object), node.right);
}

/* -------------------------------------------------------- data structures */

const COLLECTIONS = new Set(['Map', 'Set', 'WeakMap', 'WeakSet', 'Array', 'Queue', 'Stack', 'LinkedList', 'Heap', 'PriorityQueue', 'ArrayBuffer', 'Int32Array', 'Float32Array', 'Uint8Array', 'Uint32Array']);

function typeNames(node: Ast, out: Set<string>): void {
  if (!node || typeof node.type !== 'string') return;
  if (node.type === 'TSTypeReference' && node.typeName?.type === 'Identifier') out.add(node.typeName.name);
  for (const [key, value] of Object.entries(node)) {
    if (key === 'leadingComments' || key === 'trailingComments' || key === 'innerComments') continue;
    if (Array.isArray(value)) value.forEach((v) => typeNames(v, out));
    else if (value && typeof (value as Ast).type === 'string') typeNames(value, out);
  }
}

const keyName = (member: Ast): string => member.key?.name ?? member.key?.value ?? member.key?.id?.name ?? '';
const memberName = (member: Ast): string => {
  const name = String(keyName(member) || (member.id?.name ?? ''));
  return member.type === 'ClassMethod' || member.type === 'TSMethodSignature' ? `${name}()` : name;
};

function classify(node: Ast, topLevel: boolean): Omit<FoundStructure, 'line' | 'start' | 'end' | 'topLevel'> | null {
  const mentions = new Set<string>();
  const make = (name: string, kind: StructureKind, members: string[], extended: string[] = []) => {
    typeNames(node, mentions);
    mentions.delete(name);
    return { name, kind, members: members.filter(Boolean), extends: extended.filter(Boolean), mentions: [...mentions] };
  };
  switch (node.type) {
    case 'ClassDeclaration':
      return make(node.id?.name ?? 'default', 'class', node.body.body.map(memberName), [exprName(node.superClass), ...(node.implements ?? []).map((i: Ast) => exprName(i.expression ?? i.id))]);
    case 'TSInterfaceDeclaration':
      return make(node.id.name, 'interface', node.body.body.map(memberName), (node.extends ?? []).map((e: Ast) => exprName(e.expression ?? e.typeName)));
    case 'TSTypeAliasDeclaration': {
      const type = node.typeAnnotation;
      const members =
        type.type === 'TSTypeLiteral'
          ? type.members.map(memberName)
          : type.type === 'TSUnionType'
            ? type.types.map((t: Ast) => (t.type === 'TSLiteralType' ? String(t.literal.value) : (t.typeName?.name ?? '')))
            : [];
      return make(node.id.name, 'type', members);
    }
    case 'TSEnumDeclaration':
      return make(node.id.name, 'enum', (node.members ?? node.body?.members ?? []).map((m: Ast) => String(m.id.name ?? m.id.value)));
    case 'VariableDeclarator': {
      if (node.id.type !== 'Identifier') return null;
      let init = node.init;
      while (init?.type === 'TSAsExpression' || init?.type === 'TSSatisfiesExpression') init = init.expression;
      // `Object.freeze({...})`
      if (init?.type === 'CallExpression' && exprName(init.callee) === 'Object.freeze') init = init.arguments[0];
      if (init?.type === 'NewExpression' && COLLECTIONS.has(exprName(init.callee))) return make(node.id.name, 'collection', [exprName(init.callee)]);
      // literals inside functions are mostly passing values, not structures of the program
      if (!topLevel) return null;
      if (init?.type === 'ObjectExpression' && init.properties.length > 0) return make(node.id.name, 'object', init.properties.map(memberName));
      if (init?.type === 'ArrayExpression') return make(node.id.name, 'array', [`${init.elements.length} items`]);
      return null;
    }
    default:
      return null;
  }
}

export function findStructures(program: Ast): FoundStructure[] {
  const found: FoundStructure[] = [];
  const stack: Array<{ node: Ast; topLevel: boolean; outer: Ast }> = [{ node: program, topLevel: true, outer: program }];
  while (stack.length > 0) {
    const { node, topLevel, outer } = stack.pop() as { node: Ast; topLevel: boolean; outer: Ast };
    const structure = classify(node, topLevel);
    if (structure) {
      // the statement around it: keeps "export const" in the shown code
      const whole = node.type === 'VariableDeclarator' || outer.type === 'ExportNamedDeclaration' ? outer : node;
      found.push({ ...structure, line: whole.loc.start.line, start: whole.start, end: whole.end, topLevel });
    }
    const inner = topLevel && !/Function|Method|ClassBody/.test(node.type);
    for (const [key, value] of Object.entries(node)) {
      if (key === 'leadingComments' || key === 'trailingComments' || key === 'innerComments' || key === 'comments') continue;
      for (const child of Array.isArray(value) ? value : [value]) {
        if (child && typeof (child as Ast).type === 'string') {
          const wraps = node.type === 'ExportNamedDeclaration' || node.type === 'VariableDeclaration';
          stack.push({ node: child, topLevel: inner, outer: wraps ? (outer.type === 'ExportNamedDeclaration' ? outer : node) : (child as Ast) });
        }
      }
    }
  }
  return found.sort((a, b) => a.start - b.start);
}
