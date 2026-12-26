/**
 * Singleton runtime engines and their wiring to the stores.
 * This is the ONLY place where core engines (which are UI-free and store-free) are connected
 * to application state.
 *
 *   animationEngine  plays animations; the render loop asks it for overrides every frame
 *   triggerEngine    dispatches events to bindings; one history transaction per cascade
 *   connectEngines() the startup wiring that needs subscriptions (call once from app/bootstrap)
 */
import type { AnimatableProperty, TriggerEvent } from '../types';
import { AnimationEngine } from '../core/animation/animationEngine';
import { isAnimatableProperty } from '../core/animation/interpolators';
import { formatLogArgs } from '../core/scripting/formatLog';
import type { ScriptApiDeps } from '../core/scripting/scriptApi';
import { executeBinding as executeBindingWith } from '../core/triggers/executeBinding';
import { TriggerEngine } from '../core/triggers/triggerEngine';
import { createSystemEvent, SystemEvents } from '../core/triggers/triggerEvents';
import { getEventRecipients, type ResolvedBinding } from '../core/triggers/triggerResolver';
import { useConsoleStore } from './consoleStore';
import { getActiveProject, mutateActive, runInActiveTransaction } from './mutator';
import { clearViewLifecycle, enterSubgraph, exitSubgraph, setViewLifecycle, syncNavigation, type ViewLifecycle } from './navigationController';
import { useProjectStore } from './projectStore';
import { requestRender } from './renderRequest';
import { useRuntimeStore } from './runtimeStore';
import { useUiStore } from './uiStore';

/** The clock animations are timed with. The render loop must use the same one when it samples them. */
export const engineClockMs = (): number => performance.now();

export const animationEngine = new AnimationEngine();

/**
 * Builds the dependency bag handed to every script run and binding (see core/scripting/scriptApi.ts):
 *   getProject -> getActiveProject, mutate -> mutateActive, emit -> triggerEngine.emitFrom,
 *   playAnimation / stopAnimation / setAnimatedProperty -> animationEngine,
 *   enterSubgraph / exitSubgraph -> navigationController, log -> consoleStore.
 */
export function buildScriptApiDeps(): ScriptApiDeps {
  return {
    getProject: getActiveProject,
    mutate: (label, recipe, meta) => mutateActive(label, recipe, meta),
    // none of these touch a store, so the canvas has to be told to draw again
    playAnimation: (objectId, animationId) => {
      animationEngine.play(objectId, animationId, engineClockMs());
      requestRender();
    },
    stopAnimation: (objectId, animationId) => {
      animationEngine.stop(objectId, animationId);
      requestRender();
    },
    setAnimatedProperty: (objectId, property, value) => {
      if (!isAnimatableProperty(property)) throw new Error(`"${property}" is not an animatable property`);
      animationEngine.setProperty(objectId, property as AnimatableProperty, value);
      requestRender();
    },
    emit: (parent, name, scope, self, payload) => triggerEngine.emitFrom(parent, name, scope, self, payload),
    enterSubgraph: (ref) => void enterSubgraph(ref),
    exitSubgraph: () => void exitSubgraph(),
    log: (...args) => useConsoleStore.getState().add('log', formatLogArgs(args)),
  };
}

/** Executes one resolved binding: runScript / emit / playAnimation / enterSubgraph (core/triggers/executeBinding.ts). */
export function executeBinding(binding: ResolvedBinding, event: TriggerEvent): void {
  executeBindingWith(binding, event, buildScriptApiDeps());
}

export const triggerEngine = new TriggerEngine({
  getProject: getActiveProject,
  execute: executeBinding,
  runInTransaction: (label, fn) => runInActiveTransaction(label, fn),
  // An event starts the `onTrigger` animations of the objects it reaches, bindings or not.
  onEvent: (event, project) =>
    animationEngine.startMatching(project, event.viewId, { kind: 'onTrigger', event: event.name }, engineClockMs(), getEventRecipients(project, event)),
});

/** Convenience used by tools/buttons so they do not import the engine directly. */
export function dispatchTrigger(event: TriggerEvent): void {
  triggerEngine.dispatch(event);
  // scripts can start animations and set values the animation engine holds: nothing in a store changes then
  requestRender();
}

export { mutateActive };

/* ------------------------------------------------------------------ wiring */

/**
 * Connects what needs subscriptions; returns the function that undoes it (React strict mode runs
 * effects twice in development, so this must be safe to repeat).
 *
 *  - views: leaving a view stops the animations running in it; in view mode it raises `viewExit`
 *    there, and entering one starts its `onViewEnter` animations and raises `viewEnter`
 *  - the route and the selection follow the active project (undo, deletes, scripts can remove the
 *    view the user is in)
 *  - errors from running triggers are printed in the console
 */
export function connectEngines(): () => void {
  const lifecycle: ViewLifecycle = {
    leaving: (viewId) => {
      animationEngine.stopInView(getActiveProject(), viewId);
      if (useUiStore.getState().mode === 'view') dispatchTrigger(createSystemEvent(SystemEvents.viewExit, viewId));
    },
    entered: (viewId) => {
      if (useUiStore.getState().mode !== 'view') return;
      animationEngine.startMatching(getActiveProject(), viewId, { kind: 'onViewEnter' }, engineClockMs());
      requestRender();
      dispatchTrigger(createSystemEvent(SystemEvents.viewEnter, viewId));
    },
  };
  setViewLifecycle(lifecycle);

  const stops = [
    useProjectStore.subscribe((state, previous) => {
      if (state.project !== previous.project) syncNavigation();
    }),
    useRuntimeStore.subscribe((state, previous) => {
      if (state.sandbox !== previous.sandbox) syncNavigation();
    }),
    triggerEngine.log.subscribe((entry) => {
      if (entry.error !== undefined) useConsoleStore.getState().add('error', `${entry.event.name}: ${entry.error}`);
    }),
  ];

  return () => {
    for (const stop of stops) stop();
    clearViewLifecycle(lifecycle);
  };
}
