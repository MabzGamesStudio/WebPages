import type { Vec2 } from '../../types';

export function snapToGrid(point: Vec2, gridSize: number): Vec2 {
  return {
    x: Math.round(point.x / gridSize) * gridSize,
    y: Math.round(point.y / gridSize) * gridSize,
  };
}

const EPSILON = 1e-9;

/**
 * One keyboard step along a grid axis: the `cells`-th grid line in `direction` (+1 or -1), counted
 * from where `value` is. Off the grid, the first step goes to the nearest line in that direction
 * (10 with a 32 grid moves to 32 going right and 0 going left), so a nudge never skips a line.
 */
export function stepOnGrid(value: number, direction: 1 | -1, gridSize: number, cells = 1): number {
  const cell = value / gridSize;
  const line = direction > 0 ? Math.floor(cell + EPSILON) + cells : Math.ceil(cell - EPSILON) - cells;
  return line * gridSize;
}
