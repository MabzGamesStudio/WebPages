import type {
  ArrowHeadStyle,
  EdgeAppearance,
  InfoPanelConfig,
  LabelSpec,
  NodeAppearance,
  ProjectSettings,
  ShadowStyle,
  ShapeAppearance,
  TextStyle,
  ZoomScaling,
} from '../../types';

/** Everything scales with zoom by default. */
export const DEFAULT_ZOOM_SCALING: ZoomScaling = { shape: true, text: true, image: true, line: true };

export const DEFAULT_TEXT_STYLE: TextStyle = {
  fontFamily: 'Inter, system-ui, sans-serif',
  fontSize: 14,
  fontWeight: 'normal',
  italic: false,
  color: '#e8eaf0',
  align: 'center',
  verticalAlign: 'middle',
  lineHeight: 1.2,
  maxWidth: null,
  offset: { x: 0, y: 0 },
};

export const DEFAULT_LABEL: LabelSpec = {
  visible: true,
  template: '{{name}}',
  style: DEFAULT_TEXT_STYLE,
};

export const NO_SHADOW: ShadowStyle = {
  enabled: false,
  color: 'rgba(0,0,0,0.4)',
  blur: 8,
  offset: { x: 0, y: 2 },
};

const DEFAULT_SHAPE: ShapeAppearance = {
  shape: 'circle',
  shapeParams: {},
  size: { w: 64, h: 64 },
  offset: { x: 0, y: 0 },
  fill: { kind: 'solid', color: '#3b6fd4' },
  stroke: { paint: { kind: 'solid', color: '#9db7f0' }, width: 2, dash: 'solid' },
  shadow: NO_SHADOW,
  image: { src: null, fit: 'cover', opacity: 1 },
  label: DEFAULT_LABEL,
  opacity: 1,
};

export const DEFAULT_NODE_APPEARANCE: NodeAppearance = {
  ...DEFAULT_SHAPE,
  zoomScaling: DEFAULT_ZOOM_SCALING,
  animations: [],
};

export const DEFAULT_ARROW_HEAD: ArrowHeadStyle = {
  shape: 'none',
  size: 14,
  filled: true,
  fill: { kind: 'solid', color: '#9db7f0' },
  strokeWidth: 1,
};

export const DEFAULT_EDGE_APPEARANCE: EdgeAppearance = {
  line: {
    width: 3,
    paint: { kind: 'solid', color: '#9db7f0' },
    dash: 'solid',
    dashOffset: 0,
    cap: 'round',
    join: 'round',
    opacity: 1,
    shadow: NO_SHADOW,
  },
  badge: {
    ...DEFAULT_SHAPE,
    shape: 'circle',
    size: { w: 10, h: 10 },
    label: { ...DEFAULT_LABEL, template: '' , visible: false },
  },
  badgeAnchor: 0.5,
  tailHead: { ...DEFAULT_ARROW_HEAD, shape: 'none' },
  headHead: { ...DEFAULT_ARROW_HEAD, shape: 'triangle' },
  hitPadding: 8,
  zoomScaling: DEFAULT_ZOOM_SCALING,
  animations: [],
};

const DEFAULT_NODE_INFO: InfoPanelConfig = { fields: ['name', 'tags'], dataEntryIds: [] };
const DEFAULT_EDGE_INFO: InfoPanelConfig = { fields: ['name', 'tags'], dataEntryIds: [] };

export function createDefaultSettings(): ProjectSettings {
  return {
    gridSize: 32,
    backgroundColor: '#14161c',
    gridColor: 'rgba(255,255,255,0.06)',
    zoomLimits: { min: 0.05, max: 8 },
    defaultNodeAppearance: structuredClone(DEFAULT_NODE_APPEARANCE),
    defaultEdgeAppearance: structuredClone(DEFAULT_EDGE_APPEARANCE),
    infoPanelDefaults: { node: DEFAULT_NODE_INFO, edge: DEFAULT_EDGE_INFO },
    globalTriggers: [],
    globalButtons: [],
    animationsEnabled: true,
    scriptingEnabled: true,
    maxTriggerDepth: 32,
    maxNodes: 100000,
    dependencyDepth: 3,
  };
}
