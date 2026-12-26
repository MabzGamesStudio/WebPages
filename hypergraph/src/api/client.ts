import type { Project, ProjectSummary } from '../types';
import { browserProjects } from './browserStore';

/**
 * Where projects are saved: the local Express server (Vite proxies /api in development), or the
 * browser itself in the static build (`npm run build:pages`), which has no server.
 */
async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`/api${path}`, {
    headers: { 'Content-Type': 'application/json' },
    ...init,
  });
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(body.error ?? `Request failed: ${res.status}`);
  }
  return res.json() as Promise<T>;
}

const serverProjects = {
  list: () => request<ProjectSummary[]>('/projects'),
  /** Returns RAW json; pass through core/io/serialize.deserializeProject before using. */
  load: (id: string) => request<unknown>(`/projects/${encodeURIComponent(id)}`),
  save: (project: Project) =>
    request<{ ok: true }>(`/projects/${encodeURIComponent(project.id)}`, {
      method: 'PUT',
      body: JSON.stringify(project),
    }),
  remove: (id: string) =>
    request<{ ok: true }>(`/projects/${encodeURIComponent(id)}`, { method: 'DELETE' }),
};

export const projectsApi: typeof serverProjects = import.meta.env.MODE === 'pages' ? browserProjects : serverProjects;
