import { HypergraphCanvas } from '../../canvas/HypergraphCanvas';
import { useFitGeneratedViews } from '../../hooks/useFitGeneratedViews';
import { useUiStore } from '../../store/uiStore';
import { DialogHost } from '../common/DialogHost';
import { ToastList } from '../common/ToastList';
import { BreadcrumbPath } from '../viewMode/BreadcrumbPath';
import { ViewModeOverlay } from '../viewMode/ViewModeOverlay';
import { LeftPanel } from './LeftPanel';
import { RightPanel } from './RightPanel';
import { Toolbar } from './Toolbar';

/**
 * Page layout:
 *
 *   +--------------------------- Toolbar ----------------------------+
 *   | LeftPanel (edit) |  Breadcrumb + Canvas (+ view overlay) | Right |
 *   +------------------------------------------------------------------+
 */
export function AppShell() {
  const mode = useUiStore((s) => s.mode);
  useFitGeneratedViews();
  return (
    <div className={`hg-shell hg-shell--${mode}`}>
      <Toolbar />
      <div className="hg-shell__body">
        {mode === 'edit' && <LeftPanel />}
        <main className="hg-shell__main">
          <BreadcrumbPath />
          <div className="hg-shell__canvas">
            <HypergraphCanvas />
            {mode === 'view' && <ViewModeOverlay />}
          </div>
        </main>
        <RightPanel />
      </div>
      <ToastList />
      <DialogHost />
    </div>
  );
}
