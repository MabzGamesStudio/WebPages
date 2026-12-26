/**
 * Flat-file project storage: one JSON file per project in data/projects.
 * Override the directory with HG_DATA_DIR.
 */
import { promises as fs } from 'node:fs';
import path from 'node:path';
import type { ProjectSummary } from '../../src/types/project';

const DATA_DIR = path.resolve(process.env.HG_DATA_DIR ?? 'data/projects');
const ID_PATTERN = /^[A-Za-z0-9_-]{1,128}$/;

/** Project ids become file names, so they are restricted to a safe alphabet. */
export function isValidProjectId(id: string): boolean {
  return ID_PATTERN.test(id);
}

function fileFor(id: string): string {
  return path.join(DATA_DIR, `${id}.json`);
}

export async function ensureDataDir(): Promise<void> {
  await fs.mkdir(DATA_DIR, { recursive: true });
}

export async function listProjects(): Promise<ProjectSummary[]> {
  const files = (await fs.readdir(DATA_DIR)).filter((f) => f.endsWith('.json'));
  const summaries: ProjectSummary[] = [];
  for (const file of files) {
    try {
      const raw = JSON.parse(await fs.readFile(path.join(DATA_DIR, file), 'utf8'));
      summaries.push({
        id: String(raw.id ?? file.replace(/\.json$/, '')),
        name: String(raw.name ?? 'Untitled'),
        updatedAt: String(raw.updatedAt ?? ''),
      });
    } catch {
      // Skip unreadable / corrupt files instead of failing the whole listing.
    }
  }
  return summaries.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

export async function readProject(id: string): Promise<unknown | null> {
  try {
    return JSON.parse(await fs.readFile(fileFor(id), 'utf8'));
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw err;
  }
}

/** Atomic write: write to a temp file, then rename over the target. */
export async function writeProject(id: string, project: unknown): Promise<void> {
  const target = fileFor(id);
  const tmp = `${target}.${process.pid}.tmp`;
  const compact = JSON.stringify(project);
  // big projects (codebase graphs) stay unindented: indentation can more than double them
  await fs.writeFile(tmp, compact.length > 5_000_000 ? compact : JSON.stringify(project, null, 2), 'utf8');
  await fs.rename(tmp, target);
}

export async function deleteProject(id: string): Promise<void> {
  await fs.rm(fileFor(id), { force: true });
}
