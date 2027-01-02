import type { GridStyle, GridType } from '@delve/shared';
import type { Bounds, Point, Rect } from '../math/index.js';

export type DiagonalRule = '5-10-5' | '5-5-5' | 'euclidean' | 'manhattan';

export interface GridConfig {
  type: GridType;
  size: number;
  distance: number;
  units: string;
  color: string;
  alpha: number;
  offsetX: number;
  offsetY: number;
  thickness: number;
  style: GridStyle;
  diagonals: DiagonalRule;
}

export interface GridCell {
  col: number;
  row: number;
}

export interface CubeCoords {
  q: number;
  r: number;
  s: number;
}

export interface CalibrationResult {
  size: number;
  offsetX: number;
  offsetY: number;
}

export interface TokenFootprint {
  widthPx: number;
  heightPx: number;
  occupiedCells: GridCell[];
  boundingRect: Rect;
}

const SQRT3 = Math.sqrt(3);

export function isHexGrid(type: GridType): boolean {
  return (
    type === 'hex-odd-r' || type === 'hex-even-r' || type === 'hex-odd-q' || type === 'hex-even-q'
  );
}

export function isPointyHex(type: GridType): boolean {
  return type === 'hex-odd-r' || type === 'hex-even-r';
}

export function isFlatHex(type: GridType): boolean {
  return type === 'hex-odd-q' || type === 'hex-even-q';
}

/**
 * Returns hex circumradius R given Foundry's grid `size` (flat-to-flat distance).
 */
export function getHexRadius(size: number): number {
  return size / SQRT3;
}

function positiveModulo(value: number, mod: number): number {
  if (mod <= 0) return 0;
  const r = value % mod;
  return r < 0 ? r + mod : r;
}

function cubeRound(fracQ: number, fracR: number): CubeCoords {
  const fracS = -fracQ - fracR;
  let q = Math.round(fracQ);
  let r = Math.round(fracR);
  let s = Math.round(fracS);

  const qDiff = Math.abs(q - fracQ);
  const rDiff = Math.abs(r - fracR);
  const sDiff = Math.abs(s - fracS);

  if (qDiff > rDiff && qDiff > sDiff) {
    q = -r - s;
  } else if (rDiff > sDiff) {
    r = -q - s;
  } else {
    s = -q - r;
  }
  return { q, r, s };
}

export function offsetToCube(cell: GridCell, type: GridType): CubeCoords {
  const { col, row } = cell;
  switch (type) {
    case 'hex-odd-r': {
      const q = col - Math.floor((row - (row & 1)) / 2);
      const r = row;
      return { q, r, s: -q - r };
    }
    case 'hex-even-r': {
      const q = col - Math.floor((row + (row & 1)) / 2);
      const r = row;
      return { q, r, s: -q - r };
    }
    case 'hex-odd-q': {
      const q = col;
      const r = row - Math.floor((col - (col & 1)) / 2);
      return { q, r, s: -q - r };
    }
    case 'hex-even-q': {
      const q = col;
      const r = row - Math.floor((col + (col & 1)) / 2);
      return { q, r, s: -q - r };
    }
    default:
      return { q: col, r: row, s: -col - row };
  }
}

export function cubeToOffset(cube: CubeCoords, type: GridType): GridCell {
  switch (type) {
    case 'hex-odd-r':
      return {
        col: cube.q + Math.floor((cube.r - (cube.r & 1)) / 2),
        row: cube.r,
      };
    case 'hex-even-r':
      return {
        col: cube.q + Math.floor((cube.r + (cube.r & 1)) / 2),
        row: cube.r,
      };
    case 'hex-odd-q':
      return {
        col: cube.q,
        row: cube.r + Math.floor((cube.q - (cube.q & 1)) / 2),
      };
    case 'hex-even-q':
      return {
        col: cube.q,
        row: cube.r + Math.floor((cube.q + (cube.q & 1)) / 2),
      };
    default:
      return { col: cube.q, row: cube.r };
  }
}

/**
 * Returns the world-space center of a grid cell `(col, row)`.
 */
export function cellToWorldCenter(cell: GridCell, grid: GridConfig): Point {
  const { size, offsetX, offsetY, type } = grid;
  if (type === 'square' || type === 'gridless') {
    return {
      x: offsetX + (cell.col + 0.5) * size,
      y: offsetY + (cell.row + 0.5) * size,
    };
  }

  const R = getHexRadius(size);
  if (type === 'hex-odd-r') {
    const parity = cell.row & 1;
    return {
      x: offsetX + size * (cell.col + 0.5 + 0.5 * parity),
      y: offsetY + R + cell.row * 1.5 * R,
    };
  }
  if (type === 'hex-even-r') {
    const parity = (cell.row & 1) === 0 ? 1 : 0;
    return {
      x: offsetX + size * (cell.col + 0.5 + 0.5 * parity),
      y: offsetY + R + cell.row * 1.5 * R,
    };
  }
  if (type === 'hex-odd-q') {
    const parity = cell.col & 1;
    return {
      x: offsetX + R + cell.col * 1.5 * R,
      y: offsetY + size * (cell.row + 0.5 + 0.5 * parity),
    };
  }
  // hex-even-q
  const parity = (cell.col & 1) === 0 ? 1 : 0;
  return {
    x: offsetX + R + cell.col * 1.5 * R,
    y: offsetY + size * (cell.row + 0.5 + 0.5 * parity),
  };
}

/**
 * Maps any world-space point `(x, y)` to its containing grid cell `(col, row)`.
 */
export function worldToCell(point: Point, grid: GridConfig): GridCell {
  const { size, offsetX, offsetY, type } = grid;
  if (type === 'square' || type === 'gridless') {
    return {
      col: Math.floor((point.x - offsetX) / size),
      row: Math.floor((point.y - offsetY) / size),
    };
  }

  const R = getHexRadius(size);
  if (isPointyHex(type)) {
    // Anchor at center of cell (0,0)
    const origin = cellToWorldCenter({ col: 0, row: 0 }, grid);
    const dx = point.x - origin.x;
    const dy = point.y - origin.y;
    const fracQ = (SQRT3 / 3) * (dx / R) - (1 / 3) * (dy / R);
    const fracR = (2 / 3) * (dy / R);
    const cube = cubeRound(fracQ, fracR);
    // Offset relative to cell (0,0)'s cube coords
    const baseCube = offsetToCube({ col: 0, row: 0 }, type);
    return cubeToOffset(
      { q: cube.q + baseCube.q, r: cube.r + baseCube.r, s: cube.s + baseCube.s },
      type,
    );
  }

  // Flat-top hexes (hex-odd-q / hex-even-q)
  const origin = cellToWorldCenter({ col: 0, row: 0 }, grid);
  const dx = point.x - origin.x;
  const dy = point.y - origin.y;
  const fracQ = (2 / 3) * (dx / R);
  const fracR = (-1 / 3) * (dx / R) + (SQRT3 / 3) * (dy / R);
  const cube = cubeRound(fracQ, fracR);
  const baseCube = offsetToCube({ col: 0, row: 0 }, type);
  return cubeToOffset(
    { q: cube.q + baseCube.q, r: cube.r + baseCube.r, s: cube.s + baseCube.s },
    type,
  );
}

/**
 * Returns the 4 (square) or 6 (hex) world-space polygon vertices of a grid cell.
 */
export function getCellPolygon(cell: GridCell, grid: GridConfig): Point[] {
  const { size, offsetX, offsetY, type } = grid;
  if (type === 'square' || type === 'gridless') {
    const x = offsetX + cell.col * size;
    const y = offsetY + cell.row * size;
    return [
      { x, y },
      { x: x + size, y },
      { x: x + size, y: y + size },
      { x, y: y + size },
    ];
  }

  const center = cellToWorldCenter(cell, grid);
  const R = getHexRadius(size);
  const startAngleDeg = isPointyHex(type) ? -30 : 0;
  const vertices: Point[] = [];
  for (let i = 0; i < 6; i++) {
    const rad = ((startAngleDeg + i * 60) * Math.PI) / 180;
    vertices.push({
      x: center.x + R * Math.cos(rad),
      y: center.y + R * Math.sin(rad),
    });
  }
  return vertices;
}

/**
 * Computes pixel dimensions and occupied grid cells for a token of size `(widthCells, heightCells)`.
 * Supports Tiny (`0.5x0.5`), Medium (`1x1`), Large (`2x2`), Huge (`3x3`), Gargantuan (`4x4+`),
 * fractional sizes, and hex footprints.
 */
export function getTokenFootprint(
  x: number,
  y: number,
  widthCells: number,
  heightCells: number,
  grid: GridConfig,
): TokenFootprint {
  const { size, type } = grid;
  let widthPx: number;
  let heightPx: number;

  if (isPointyHex(type)) {
    const R = getHexRadius(size);
    widthPx = widthCells * size;
    heightPx = heightCells <= 1 ? heightCells * (2 * R) : (1.5 * (heightCells - 1) + 2) * R;
  } else if (isFlatHex(type)) {
    const R = getHexRadius(size);
    widthPx = widthCells <= 1 ? widthCells * (2 * R) : (1.5 * (widthCells - 1) + 2) * R;
    heightPx = heightCells * size;
  } else {
    widthPx = widthCells * size;
    heightPx = heightCells * size;
  }

  const boundingRect: Rect = { x, y, width: widthPx, height: heightPx };
  const occupiedCells: GridCell[] = [];

  if (type === 'square') {
    const startCol = Math.floor((x + 0.01 - grid.offsetX) / size);
    const startRow = Math.floor((y + 0.01 - grid.offsetY) / size);
    const cols = Math.max(1, Math.ceil(widthCells));
    const rows = Math.max(1, Math.ceil(heightCells));
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        occupiedCells.push({ col: startCol + c, row: startRow + r });
      }
    }
  } else if (isHexGrid(type)) {
    const center = { x: x + widthPx * 0.5, y: y + heightPx * 0.5 };
    const centerCell = worldToCell(center, grid);
    const radiusCells = Math.max(0, Math.floor((Math.max(widthCells, heightCells) - 1) / 2));
    if (radiusCells === 0) {
      occupiedCells.push(centerCell);
    } else {
      const centerCube = offsetToCube(centerCell, type);
      for (let dq = -radiusCells; dq <= radiusCells; dq++) {
        for (
          let dr = Math.max(-radiusCells, -dq - radiusCells);
          dr <= Math.min(radiusCells, -dq + radiusCells);
          dr++
        ) {
          const ds = -dq - dr;
          occupiedCells.push(
            cubeToOffset(
              { q: centerCube.q + dq, r: centerCube.r + dr, s: centerCube.s + ds },
              type,
            ),
          );
        }
      }
    }
  } else {
    occupiedCells.push(worldToCell({ x: x + widthPx * 0.5, y: y + heightPx * 0.5 }, grid));
  }

  return { widthPx, heightPx, occupiedCells, boundingRect };
}

/**
 * Snaps a token's top-left world coordinate `(x, y)` to the active grid.
 * When `freeMove` is true (e.g., Shift held) or grid is `gridless`, returns exact coordinates.
 */
export function snapTokenPosition(
  x: number,
  y: number,
  widthCells: number,
  heightCells: number,
  grid: GridConfig,
  freeMove = false,
): Point {
  if (freeMove || grid.type === 'gridless') {
    return { x, y };
  }

  const { size, offsetX, offsetY, type } = grid;
  if (type === 'square') {
    // Sub-cell tokens (e.g. Tiny 0.5x0.5) snap to half-grid increments so 4 fit in one square.
    const stepX = widthCells < 1 ? size * 0.5 : size;
    const stepY = heightCells < 1 ? size * 0.5 : size;
    return {
      x: offsetX + Math.round((x - offsetX) / stepX) * stepX,
      y: offsetY + Math.round((y - offsetY) / stepY) * stepY,
    };
  }

  // Hex snap: snap token center onto nearest hex cell center (or sub-hex center for Tiny)
  const footprint = getTokenFootprint(x, y, widthCells, heightCells, grid);
  const center = { x: x + footprint.widthPx * 0.5, y: y + footprint.heightPx * 0.5 };
  const cell = worldToCell(center, grid);
  const snappedCenter = cellToWorldCenter(cell, grid);
  return {
    x: snappedCenter.x - footprint.widthPx * 0.5,
    y: snappedCenter.y - footprint.heightPx * 0.5,
  };
}

/**
 * Measures tabletop distance (in `grid.units`, e.g., feet or meters) between two world points.
 * Supports PF2e 5-10-5 alternating diagonals, 5-5-5, Euclidean, Manhattan, and exact hex cube distance.
 */
export function measureGridDistance(from: Point, to: Point, grid: GridConfig): number {
  const { size, distance: stepDist, type, diagonals } = grid;

  if (type === 'gridless') {
    return (Math.hypot(to.x - from.x, to.y - from.y) / size) * stepDist;
  }

  if (isHexGrid(type)) {
    const a = offsetToCube(worldToCell(from, grid), type);
    const b = offsetToCube(worldToCell(to, grid), type);
    const hexSteps = Math.max(Math.abs(a.q - b.q), Math.abs(a.r - b.r), Math.abs(a.s - b.s));
    return hexSteps * stepDist;
  }

  // Square grid
  const c1 = worldToCell(from, grid);
  const c2 = worldToCell(to, grid);
  const dx = Math.abs(c2.col - c1.col);
  const dy = Math.abs(c2.row - c1.row);

  switch (diagonals) {
    case '5-10-5': {
      const diag = Math.min(dx, dy);
      const straight = Math.abs(dx - dy);
      const totalSquares = straight + diag + Math.floor(diag / 2);
      return totalSquares * stepDist;
    }
    case '5-5-5':
      return Math.max(dx, dy) * stepDist;
    case 'manhattan':
      return (dx + dy) * stepDist;
    case 'euclidean':
      return Math.hypot(dx, dy) * stepDist;
  }
}

/**
 * Enumerates ONLY the grid cells visible within the camera world bounds (strict viewport culling).
 */
export function getVisibleGridCells(
  bounds: Bounds,
  grid: GridConfig,
  maxCells = 12000,
): GridCell[] {
  if (grid.type === 'gridless') return [];

  const { size, offsetX, offsetY, type } = grid;
  const cells: GridCell[] = [];

  if (type === 'square') {
    const minCol = Math.floor((bounds.minX - offsetX) / size);
    const maxCol = Math.ceil((bounds.maxX - offsetX) / size);
    const minRow = Math.floor((bounds.minY - offsetY) / size);
    const maxRow = Math.ceil((bounds.maxY - offsetY) / size);
    for (let row = minRow; row <= maxRow; row++) {
      for (let col = minCol; col <= maxCol; col++) {
        cells.push({ col, row });
        if (cells.length >= maxCells) return cells;
      }
    }
    return cells;
  }

  const R = getHexRadius(size);
  if (isPointyHex(type)) {
    const rowStep = 1.5 * R;
    const minRow = Math.floor((bounds.minY - offsetY - R) / rowStep) - 1;
    const maxRow = Math.ceil((bounds.maxY - offsetY - R) / rowStep) + 1;
    const minCol = Math.floor((bounds.minX - offsetX) / size) - 1;
    const maxCol = Math.ceil((bounds.maxX - offsetX) / size) + 1;
    for (let row = minRow; row <= maxRow; row++) {
      for (let col = minCol; col <= maxCol; col++) {
        cells.push({ col, row });
        if (cells.length >= maxCells) return cells;
      }
    }
    return cells;
  }

  // Flat-top hex
  const colStep = 1.5 * R;
  const minCol = Math.floor((bounds.minX - offsetX - R) / colStep) - 1;
  const maxCol = Math.ceil((bounds.maxX - offsetX - R) / colStep) + 1;
  const minRow = Math.floor((bounds.minY - offsetY) / size) - 1;
  const maxRow = Math.ceil((bounds.maxY - offsetY) / size) + 1;
  for (let col = minCol; col <= maxCol; col++) {
    for (let row = minRow; row <= maxRow; row++) {
      cells.push({ col, row });
      if (cells.length >= maxCells) return cells;
    }
  }
  return cells;
}

/**
 * 2-Point Visual Grid Calibrator:
 * Given two corners of a rectangular selection spanning `colsSpan x rowsSpan` grid cells
 * (defaults to 1x1 cell, or e.g. 5x5 cells for ultra-precise alignment on scanned maps),
 * solves exact `size`, `offsetX`, and `offsetY` for square or hex grids.
 */
export function calibrateGridFromTwoPoints(
  p1: Point,
  p2: Point,
  type: GridType,
  colsSpan = 1,
  rowsSpan = 1,
): CalibrationResult {
  const safeCols = Math.max(1, colsSpan);
  const safeRows = Math.max(1, rowsSpan);
  const minX = Math.min(p1.x, p2.x);
  const minY = Math.min(p1.y, p2.y);
  const spanX = Math.abs(p2.x - p1.x);
  const spanY = Math.abs(p2.y - p1.y);

  if (spanX < 4 && spanY < 4) {
    throw new Error('Calibration points are too close together');
  }

  let size: number;
  if (isPointyHex(type)) {
    const sizeFromW = spanX > 0 ? spanX / safeCols : 0;
    const sizeFromH = spanY > 0 ? (spanY * SQRT3) / (1.5 * (safeRows - 1) + 2) : 0;
    size = sizeFromW > 0 && sizeFromH > 0 ? (sizeFromW + sizeFromH) * 0.5 : sizeFromW || sizeFromH;
  } else if (isFlatHex(type)) {
    const sizeFromH = spanY > 0 ? spanY / safeRows : 0;
    const sizeFromW = spanX > 0 ? (spanX * SQRT3) / (1.5 * (safeCols - 1) + 2) : 0;
    size = sizeFromW > 0 && sizeFromH > 0 ? (sizeFromW + sizeFromH) * 0.5 : sizeFromH || sizeFromW;
  } else {
    const sizeX = spanX > 0 ? spanX / safeCols : 0;
    const sizeY = spanY > 0 ? spanY / safeRows : 0;
    size = sizeX > 0 && sizeY > 0 ? (sizeX + sizeY) * 0.5 : sizeX || sizeY;
  }

  const roundedSize = Math.max(16, Math.min(1024, Math.round(size * 100) / 100));
  const stepY = isPointyHex(type) ? 3 * getHexRadius(roundedSize) : roundedSize;
  const stepX = isFlatHex(type) ? 3 * getHexRadius(roundedSize) : roundedSize;

  return {
    size: roundedSize,
    offsetX: Math.round(positiveModulo(minX, stepX) * 100) / 100,
    offsetY: Math.round(positiveModulo(minY, stepY) * 100) / 100,
  };
}

/**
 * Fits a grid directly to known map image pixel dimensions and column/row count.
 */
export function fitGridToImage(
  imageWidth: number,
  imageHeight: number,
  columns: number,
  rows: number,
  type: GridType,
): CalibrationResult {
  return calibrateGridFromTwoPoints(
    { x: 0, y: 0 },
    { x: Math.max(16, imageWidth), y: Math.max(16, imageHeight) },
    type,
    columns,
    rows,
  );
}
