import type { SourceFile } from '../analysis/jsAnalyzer';

/** A tiny to-do service, shown by the codebase preset until a folder is chosen. */
export const SAMPLE_CODEBASE: SourceFile[] = [
  {
    path: 'data/store.js',
    source: `const memory = new Map();
const KEY = 'todos';

// Returns every saved to-do.
export function load() {
  return memory.get(KEY) ?? [];
}

export function save(todos) {
  memory.set(KEY, todos);
}
`,
  },
  {
    path: 'server.js',
    source: `// Entry point of the to-do service.
import express from 'express';
import { listTodos, addTodo } from './services/todoService.js';
import { log } from './utils/logger.js';

const PORT = 3000;
const app = express();

function handleList(req, res) {
  log('list');
  res.json(listTodos());
}

function handleAdd(req, res) {
  log('add');
  res.json(addTodo(req.body.title));
}

/** Registers the routes and starts listening. */
function start() {
  app.get('/todos', handleList);
  app.post('/todos', handleAdd);
  app.listen(PORT);
}

start();
`,
  },
  {
    path: 'services/todoService.js',
    source: `import { save, load } from '../data/store.js';
import { log } from '../utils/logger.js';

let nextId = 1; // ids are not reused

export function listTodos() {
  return load();
}

export function addTodo(title) {
  const todo = createTodo(title);
  save([...load(), todo]);
  log('saved ' + todo.id);
  return todo;
}

function createTodo(title) {
  return { id: nextId++, title, done: false };
}
`,
  },
  {
    path: 'utils/logger.js',
    source: `const LEVEL = 'info';

export function log(message) {
  console.log(format(message));
}

function format(message) {
  return '[' + LEVEL + '] ' + message;
}
`,
  },
];
