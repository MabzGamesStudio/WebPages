/**
 * REST routes for project persistence.
 *
 *   GET    /api/projects        -> ProjectSummary[]
 *   GET    /api/projects/:id    -> Project (raw JSON)
 *   PUT    /api/projects/:id    -> create or overwrite
 *   DELETE /api/projects/:id
 */
import { Router } from 'express';
import {
  deleteProject,
  isValidProjectId,
  listProjects,
  readProject,
  writeProject,
} from '../storage/fileStore';

export const projectsRouter = Router();

projectsRouter.get('/', async (_req, res) => {
  res.json(await listProjects());
});

projectsRouter.get('/:id', async (req, res) => {
  const { id } = req.params;
  if (!isValidProjectId(id)) {
    res.status(400).json({ error: 'Invalid project id' });
    return;
  }
  const project = await readProject(id);
  if (!project) {
    res.status(404).json({ error: 'Project not found' });
    return;
  }
  res.json(project);
});

projectsRouter.put('/:id', async (req, res) => {
  const { id } = req.params;
  if (!isValidProjectId(id)) {
    res.status(400).json({ error: 'Invalid project id' });
    return;
  }
  if (typeof req.body !== 'object' || req.body === null) {
    res.status(400).json({ error: 'Body must be a JSON object' });
    return;
  }
  await writeProject(id, req.body);
  res.json({ ok: true });
});

projectsRouter.delete('/:id', async (req, res) => {
  const { id } = req.params;
  if (!isValidProjectId(id)) {
    res.status(400).json({ error: 'Invalid project id' });
    return;
  }
  await deleteProject(id);
  res.json({ ok: true });
});
