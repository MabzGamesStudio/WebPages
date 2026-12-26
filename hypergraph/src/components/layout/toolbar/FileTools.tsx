import { exportProject, importProject, newProject, openProject, saveProject } from '../../../app/actions';
import { Button } from '../../common/Button';
import { useProjectStore } from '../../../store/projectStore';

/** Project file actions: new / open / save (server) and import / export (JSON file). Edit mode only. */
export function FileTools() {
  const dirty = useProjectStore((s) => s.dirty);
  return (
    <div className="hg-toolbar__group" aria-label="File">
      <Button variant="ghost" onClick={() => newProject()}>New</Button>
      <Button variant="ghost" onClick={() => void openProject()}>Open</Button>
      <Button variant="ghost" onClick={() => void saveProject()}>Save{dirty ? ' •' : ''}</Button>
      <Button variant="ghost" onClick={() => void importProject()}>Import</Button>
      <Button variant="ghost" onClick={() => void exportProject()}>Export</Button>
    </div>
  );
}
