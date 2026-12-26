import { pathLabels } from '../../core/navigation/graphPath';
import { jumpToStep } from '../../store/navigationController';
import { useNavigationStore } from '../../store/navigationStore';
import { useActiveProject } from '../../store/selectors';

/**
 * The route through nested graph views: Root › Node A › Edge B. Click a step to go back to it.
 * Works in both modes. Steps are named after the object that was entered, not the view.
 */
export function BreadcrumbPath() {
  const project = useActiveProject();
  const path = useNavigationStore((s) => s.path);
  const labels = pathLabels(project, path);

  return (
    <nav className="hg-breadcrumb" aria-label="Graph path">
      {path.map((step, index) => {
        const current = index === path.length - 1;
        return (
          <span className="hg-breadcrumb__item" key={`${step.viewId}-${index}`}>
            {index > 0 && <span className="hg-breadcrumb__sep" aria-hidden>›</span>}
            <button
              type="button"
              className={`hg-breadcrumb__crumb${current ? ' is-current' : ''}`}
              aria-current={current ? 'page' : undefined}
              disabled={current}
              onClick={() => jumpToStep(index)}
            >
              {labels[index]}
            </button>
          </span>
        );
      })}
    </nav>
  );
}
