import { create } from 'zustand';
import type { AppMode, LeftTabId, PanelState, RightTabId, ToolId } from '../types';

/**
 * Pure UI state: mode, active tool, panel layout, editor toggles.
 * Nothing here is saved in the project file and nothing here is undoable.
 * (Switching modes should go through store/modeController.ts, not setMode directly.)
 */
interface UiState {
  mode: AppMode;
  activeTool: ToolId;
  leftPanel: PanelState;
  rightPanel: PanelState;
  leftTab: LeftTabId;
  rightTab: RightTabId;
  showGrid: boolean;
  snapToGrid: boolean;
  /**
   * True from the moment something asks for the inspector's name field to be focused (double click
   * on an object) until the field has done it. A one-shot request, so re-rendering never steals focus again.
   */
  nameFocusRequested: boolean;

  setMode(mode: AppMode): void;
  setTool(tool: ToolId): void;
  setLeftTab(tab: LeftTabId): void;
  setRightTab(tab: RightTabId): void;
  toggleLeftPanel(): void;
  toggleRightPanel(): void;
  setPanelWidth(side: 'left' | 'right', width: number): void;
  toggleGrid(): void;
  toggleSnap(): void;
  /** Opens the right panel on the metadata tab and asks for its name field to be focused. */
  focusName(): void;
  /** The name field calls this once it has taken the focus. */
  nameFocusHandled(): void;
}

export const useUiStore = create<UiState>((set) => ({
  mode: 'edit',
  activeTool: 'select',
  leftPanel: { open: true, width: 280 },
  rightPanel: { open: true, width: 320 },
  leftTab: 'presets',
  rightTab: 'metadata',
  showGrid: true,
  snapToGrid: false,
  nameFocusRequested: false,

  setMode: (mode) => set({ mode }),
  setTool: (activeTool) => set({ activeTool }),
  setLeftTab: (leftTab) => set({ leftTab }),
  setRightTab: (rightTab) => set({ rightTab }),
  toggleLeftPanel: () => set((s) => ({ leftPanel: { ...s.leftPanel, open: !s.leftPanel.open } })),
  toggleRightPanel: () => set((s) => ({ rightPanel: { ...s.rightPanel, open: !s.rightPanel.open } })),
  setPanelWidth: (side, width) =>
    set((s) =>
      side === 'left'
        ? { leftPanel: { ...s.leftPanel, width } }
        : { rightPanel: { ...s.rightPanel, width } },
    ),
  toggleGrid: () => set((s) => ({ showGrid: !s.showGrid })),
  toggleSnap: () => set((s) => ({ snapToGrid: !s.snapToGrid })),
  focusName: () => set((s) => ({ rightPanel: { ...s.rightPanel, open: true }, rightTab: 'metadata', nameFocusRequested: true })),
  nameFocusHandled: () => set({ nameFocusRequested: false }),
}));
