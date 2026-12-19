export const DICE_3D_TYPES = ['d4', 'd6', 'd8', 'd10', 'd12', 'd20', 'd100', 'dF'] as const;
export type Dice3dType = (typeof DICE_3D_TYPES)[number];

export const DICE_3D_THEMES = [
  'delve-brass',
  'obsidian',
  'bone',
  'crystal',
  'fire',
  'ice',
] as const;
export type Dice3dThemeId = (typeof DICE_3D_THEMES)[number];

export interface Dice3dTheme {
  id: Dice3dThemeId;
  label: string;
  bodyColor: string;
  edgeColor: string;
  labelColor: string;
  highlightColor: string;
  alpha: number;
  metallic: number;
}

export const DICE_THEME_PRESETS: Record<Dice3dThemeId, Dice3dTheme> = {
  'delve-brass': {
    id: 'delve-brass',
    label: 'Delve Латунь',
    bodyColor: '#2a2620',
    edgeColor: '#c9b07a',
    labelColor: '#f3e5c2',
    highlightColor: '#e6c98a',
    alpha: 1,
    metallic: 0.78,
  },
  obsidian: {
    id: 'obsidian',
    label: 'Обсидиан',
    bodyColor: '#16161c',
    edgeColor: '#6d5c8c',
    labelColor: '#e6e4e0',
    highlightColor: '#9c86c4',
    alpha: 1,
    metallic: 0.55,
  },
  bone: {
    id: 'bone',
    label: 'Кость',
    bodyColor: '#ded5c3',
    edgeColor: '#8d7d63',
    labelColor: '#231f1a',
    highlightColor: '#fff9ed',
    alpha: 1,
    metallic: 0.15,
  },
  crystal: {
    id: 'crystal',
    label: 'Кристалл',
    bodyColor: '#3f7fb8',
    edgeColor: '#b7e2ff',
    labelColor: '#ffffff',
    highlightColor: '#dff4ff',
    alpha: 0.84,
    metallic: 0.85,
  },
  fire: {
    id: 'fire',
    label: 'Огонь',
    bodyColor: '#5c1f16',
    edgeColor: '#ff8a3d',
    labelColor: '#fff0b3',
    highlightColor: '#ffb347',
    alpha: 1,
    metallic: 0.45,
  },
  ice: {
    id: 'ice',
    label: 'Лёд',
    bodyColor: '#295773',
    edgeColor: '#9ee8ff',
    labelColor: '#f2fcff',
    highlightColor: '#c8f5ff',
    alpha: 0.9,
    metallic: 0.65,
  },
};

export type Vec3 = [number, number, number];
export type Quat = [number, number, number, number]; // [x, y, z, w]

export interface PolyhedronFace {
  indices: number[];
  normal: Vec3;
  center: Vec3;
  value: number;
  label: string;
}

export interface PolyhedronMesh {
  type: Dice3dType;
  vertices: Vec3[];
  faces: PolyhedronFace[];
}

export function vec3Normalize(v: Vec3): Vec3 {
  const len = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / len, v[1] / len, v[2] / len];
}

export function vec3Cross(a: Vec3, b: Vec3): Vec3 {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}

export function vec3Dot(a: Vec3, b: Vec3): number {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

export function quatNormalize(q: Quat): Quat {
  const len = Math.hypot(q[0], q[1], q[2], q[3]) || 1;
  return [q[0] / len, q[1] / len, q[2] / len, q[3] / len];
}

export function quatMultiply(a: Quat, b: Quat): Quat {
  const [ax, ay, az, aw] = a;
  const [bx, by, bz, bw] = b;
  return [
    aw * bx + ax * bw + ay * bz - az * by,
    aw * by - ax * bz + ay * bw + az * bx,
    aw * bz + ax * by - ay * bx + az * bw,
    aw * bw - ax * bx - ay * by - az * bz,
  ];
}

export function quatRotateVec3(q: Quat, v: Vec3): Vec3 {
  const [qx, qy, qz, qw] = q;
  const [vx, vy, vz] = v;
  const tx = 2 * (qy * vz - qz * vy);
  const ty = 2 * (qz * vx - qx * vz);
  const tz = 2 * (qx * vy - qy * vx);
  return [
    vx + qw * tx + (qy * tz - qz * ty),
    vy + qw * ty + (qz * tx - qx * tz),
    vz + qw * tz + (qx * ty - qy * tx),
  ];
}

/**
 * Computes shortest-arc quaternion rotating unit vector `from` to unit vector `to`.
 */
export function quatFromUnitVectors(from: Vec3, to: Vec3): Quat {
  const dot = vec3Dot(from, to);
  if (dot < -0.9999) {
    const ortho: Vec3 = Math.abs(from[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0];
    const axis = vec3Normalize(vec3Cross(from, ortho));
    return [axis[0], axis[1], axis[2], 0];
  }
  const c = vec3Cross(from, to);
  return quatNormalize([c[0], c[1], c[2], 1 + dot]);
}

export function quatSlerp(a: Quat, b: Quat, t: number): Quat {
  let [bx, by, bz, bw] = b;
  let dot = a[0] * bx + a[1] * by + a[2] * bz + a[3] * bw;
  if (dot < 0) {
    dot = -dot;
    bx = -bx;
    by = -by;
    bz = -bz;
    bw = -bw;
  }
  if (dot > 0.9995) {
    return quatNormalize([
      a[0] + t * (bx - a[0]),
      a[1] + t * (by - a[1]),
      a[2] + t * (bz - a[2]),
      a[3] + t * (bw - a[3]),
    ]);
  }
  const theta0 = Math.acos(Math.min(1, Math.max(-1, dot)));
  const sin0 = Math.sin(theta0);
  const s0 = Math.sin((1 - t) * theta0) / sin0;
  const s1 = Math.sin(t * theta0) / sin0;
  return [s0 * a[0] + s1 * bx, s0 * a[1] + s1 * by, s0 * a[2] + s1 * bz, s0 * a[3] + s1 * bw];
}

function buildFaces(
  vertices: Vec3[],
  rawFaces: number[][],
  values: number[],
  labels?: string[],
): PolyhedronFace[] {
  return rawFaces.map((origIndices, idx) => {
    const indices = [...origIndices];
    let cx = 0;
    let cy = 0;
    let cz = 0;
    for (const vi of indices) {
      cx += vertices[vi]![0];
      cy += vertices[vi]![1];
      cz += vertices[vi]![2];
    }
    const center: Vec3 = [cx / indices.length, cy / indices.length, cz / indices.length];

    const v0 = vertices[indices[0]!]!;
    const v1 = vertices[indices[1]!]!;
    const v2 = vertices[indices[2]!]!;
    const e1: Vec3 = [v1[0] - v0[0], v1[1] - v0[1], v1[2] - v0[2]];
    const e2: Vec3 = [v2[0] - v0[0], v2[1] - v0[1], v2[2] - v0[2]];
    let normal = vec3Normalize(vec3Cross(e1, e2));

    // Guarantee outward-facing winding order
    if (vec3Dot(normal, center) < 0) {
      indices.reverse();
      normal = [-normal[0], -normal[1], -normal[2]];
    }

    const value = values[idx] ?? idx + 1;
    const label = labels?.[idx] ?? String(value);
    return { indices, normal, center, value, label };
  });
}

function createTetrahedron(): PolyhedronMesh {
  const s = 1 / Math.sqrt(3);
  const vertices: Vec3[] = [
    [s, s, s],
    [s, -s, -s],
    [-s, s, -s],
    [-s, -s, s],
  ];
  const faces = buildFaces(
    vertices,
    [
      [0, 1, 2],
      [0, 3, 1],
      [0, 2, 3],
      [1, 3, 2],
    ],
    [1, 2, 3, 4],
  );
  return { type: 'd4', vertices, faces };
}

function createCube(type: 'd6' | 'dF'): PolyhedronMesh {
  const s = 1 / Math.sqrt(3);
  const vertices: Vec3[] = [
    [-s, -s, -s],
    [s, -s, -s],
    [s, s, -s],
    [-s, s, -s],
    [-s, -s, s],
    [s, -s, s],
    [s, s, s],
    [-s, s, s],
  ];
  const rawFaces = [
    [4, 5, 6, 7], // +Z
    [1, 0, 3, 2], // -Z
    [5, 1, 2, 6], // +X
    [0, 4, 7, 3], // -X
    [7, 6, 2, 3], // +Y
    [0, 1, 5, 4], // -Y
  ];
  const values = type === 'dF' ? [1, -1, 0, 0, 1, -1] : [1, 6, 2, 5, 3, 4];
  const labels = type === 'dF' ? ['+', '−', ' ', ' ', '+', '−'] : undefined;
  return { type, vertices, faces: buildFaces(vertices, rawFaces, values, labels) };
}

function createOctahedron(): PolyhedronMesh {
  const vertices: Vec3[] = [
    [1, 0, 0],
    [-1, 0, 0],
    [0, 1, 0],
    [0, -1, 0],
    [0, 0, 1],
    [0, 0, -1],
  ];
  const rawFaces = [
    [0, 2, 4],
    [2, 1, 4],
    [1, 3, 4],
    [3, 0, 4],
    [2, 0, 5],
    [1, 2, 5],
    [3, 1, 5],
    [0, 3, 5],
  ];
  return { type: 'd8', vertices, faces: buildFaces(vertices, rawFaces, [1, 2, 3, 4, 5, 6, 7, 8]) };
}

function createTrapezohedron(type: 'd10' | 'd100'): PolyhedronMesh {
  const vertices: Vec3[] = [
    [0, 0, 1],
    [0, 0, -1],
  ];
  const h = 0.14;
  for (let i = 0; i < 10; i++) {
    const a = (i * Math.PI * 2) / 10;
    const z = i % 2 === 0 ? h : -h;
    vertices.push(vec3Normalize([Math.cos(a), Math.sin(a), z]));
  }
  const rawFaces: number[][] = [];
  for (let k = 0; k < 5; k++) {
    const i0 = 2 + k * 2;
    const i1 = 2 + ((k * 2 + 1) % 10);
    const i2 = 2 + ((k * 2 + 2) % 10);
    const i3 = 2 + ((k * 2 + 3) % 10);
    rawFaces.push([0, i0, i1, i2]); // top kite
    rawFaces.push([1, i3, i2, i1]); // bottom kite
  }
  const values =
    type === 'd100' ? [10, 20, 30, 40, 50, 60, 70, 80, 90, 0] : [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
  const labels =
    type === 'd100'
      ? ['10', '20', '30', '40', '50', '60', '70', '80', '90', '00']
      : ['1', '2', '3', '4', '5', '6', '7', '8', '9', '0'];
  return { type, vertices, faces: buildFaces(vertices, rawFaces, values, labels) };
}

function createIcosahedron(): PolyhedronMesh {
  const phi = (1 + Math.sqrt(5)) / 2;
  const rawVerts: Vec3[] = [
    [-1, phi, 0],
    [1, phi, 0],
    [-1, -phi, 0],
    [1, -phi, 0],
    [0, -1, phi],
    [0, 1, phi],
    [0, -1, -phi],
    [0, 1, -phi],
    [phi, 0, -1],
    [phi, 0, 1],
    [-phi, 0, -1],
    [-phi, 0, 1],
  ];
  const vertices = rawVerts.map(vec3Normalize);
  const rawFaces = [
    [0, 11, 5],
    [0, 5, 1],
    [0, 1, 7],
    [0, 7, 10],
    [0, 10, 11],
    [1, 5, 9],
    [5, 11, 4],
    [11, 10, 2],
    [10, 7, 6],
    [7, 1, 8],
    [3, 9, 4],
    [3, 4, 2],
    [3, 2, 6],
    [3, 6, 8],
    [3, 8, 9],
    [4, 9, 5],
    [2, 4, 11],
    [6, 2, 10],
    [8, 6, 7],
    [9, 8, 1],
  ];
  const values = Array.from({ length: 20 }, (_, i) => i + 1);
  return { type: 'd20', vertices, faces: buildFaces(vertices, rawFaces, values) };
}

function createDodecahedron(): PolyhedronMesh {
  // Dual of icosahedron: vertices are the 20 face centers of the icosahedron;
  // each of the 12 icosahedron vertices defines one pentagonal face of the dodecahedron!
  const ico = createIcosahedron();
  const vertices = ico.faces.map((f) => vec3Normalize(f.center));
  const rawFaces: number[][] = [];

  for (let vi = 0; vi < ico.vertices.length; vi++) {
    const axis = ico.vertices[vi]!;
    const incidentFaceIds: number[] = [];
    for (let fi = 0; fi < ico.faces.length; fi++) {
      if (ico.faces[fi]!.indices.includes(vi)) {
        incidentFaceIds.push(fi);
      }
    }
    // Order the 5 vertices cyclically around `axis`
    const ref: Vec3 = Math.abs(axis[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0];
    const tangent1 = vec3Normalize(vec3Cross(axis, ref));
    const tangent2 = vec3Cross(axis, tangent1);
    incidentFaceIds.sort((a, b) => {
      const va = vertices[a]!;
      const vb = vertices[b]!;
      const angA = Math.atan2(vec3Dot(va, tangent2), vec3Dot(va, tangent1));
      const angB = Math.atan2(vec3Dot(vb, tangent2), vec3Dot(vb, tangent1));
      return angA - angB;
    });
    rawFaces.push(incidentFaceIds);
  }

  const values = Array.from({ length: 12 }, (_, i) => i + 1);
  return { type: 'd12', vertices, faces: buildFaces(vertices, rawFaces, values) };
}

const MESH_CACHE = new Map<Dice3dType, PolyhedronMesh>();

export function getPolyhedronMesh(type: Dice3dType): PolyhedronMesh {
  let mesh = MESH_CACHE.get(type);
  if (!mesh) {
    switch (type) {
      case 'd4':
        mesh = createTetrahedron();
        break;
      case 'd6':
        mesh = createCube('d6');
        break;
      case 'd8':
        mesh = createOctahedron();
        break;
      case 'd10':
        mesh = createTrapezohedron('d10');
        break;
      case 'd100':
        mesh = createTrapezohedron('d100');
        break;
      case 'd12':
        mesh = createDodecahedron();
        break;
      case 'd20':
        mesh = createIcosahedron();
        break;
      case 'dF':
        mesh = createCube('dF');
        break;
    }
    MESH_CACHE.set(type, mesh);
  }
  return mesh;
}
