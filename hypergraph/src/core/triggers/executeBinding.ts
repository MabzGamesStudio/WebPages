import type { TriggerEvent } from '../../types';
import { runScriptBinding } from '../scripting/scriptRunner';
import type { ScriptApiDeps } from '../scripting/scriptApi';
import type { ResolvedBinding } from './triggerResolver';

/**
 * Carries out one resolved binding. It needs the same services as a script run (reading and
 * changing the project, animations, emitting, navigating), so it takes the ScriptApiDeps bag;
 * store/engines.ts supplies the real one. Throws when a script fails (the TriggerEngine logs it).
 */
export function executeBinding(binding: ResolvedBinding, event: TriggerEvent, deps: ScriptApiDeps): void {
  const { action, owner } = binding;
  switch (action.kind) {
    case 'runScript':
      runScriptBinding(deps.getProject(), binding, event, deps);
      break;
    case 'emit':
      deps.emit(event, action.event, action.scope, owner, action.payload);
      break;
    case 'playAnimation':
      deps.playAnimation(owner.id, action.animationId);
      break;
    case 'enterSubgraph':
      deps.enterSubgraph(owner);
      break;
    default:
      break;
  }
}
