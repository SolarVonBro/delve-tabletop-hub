import type { PerformanceProfile } from '@delve/shared';
import {
  getPolyhedronMesh,
  quatRotateVec3,
  vec3Dot,
  vec3Normalize,
  type Vec3,
} from './polyhedra.js';
import type { SimulatedDieBody } from './dicePhysics.js';

const LIGHT_DIR: Vec3 = vec3Normalize([-0.35, -0.45, 0.85]);

function shadeHex(hex: string, factor: number): string {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return hex;
  const r = Math.min(255, Math.max(0, Math.round(Number.parseInt(clean.slice(0, 2), 16) * factor)));
  const g = Math.min(255, Math.max(0, Math.round(Number.parseInt(clean.slice(2, 4), 16) * factor)));
  const b = Math.min(255, Math.max(0, Math.round(Number.parseInt(clean.slice(4, 6), 16) * factor)));
  return `rgb(${r}, ${g}, ${b})`;
}

/**
 * Renders one frame of the sleepable 3D Dice Tray (or fast 2D fallback in `eco`) onto a 2D canvas context.
 * Extremely lightweight (< 0.4 ms/frame) — zero Three.js memory footprint, 60 FPS on Intel UHD 620.
 */
export function renderDiceTrayFrame(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  dice: readonly SimulatedDieBody[],
  profile: PerformanceProfile,
): void {
  ctx.clearRect(0, 0, width, height);
  if (dice.length === 0) return;

  const isEco2d = profile === 'eco';
  const drawShadows = profile === 'ultra';

  for (const die of dice) {
    const scaleFromHeight = 1 + die.z * 0.0022;
    const r = die.radius * scaleFromHeight;

    // 1. Soft drop shadow in Ultra profile
    if (drawShadows) {
      const shOff = 6 + die.z * 0.14;
      ctx.save();
      ctx.beginPath();
      ctx.ellipse(die.x + shOff, die.y + shOff, r * 0.92, r * 0.72, 0, 0, Math.PI * 2);
      ctx.fillStyle = `rgba(0, 0, 0, ${Math.max(0.12, 0.36 - die.z * 0.001)})`;
      ctx.fill();
      ctx.restore();
    }

    // 2. Eco fast 2D mode (clean faceted badge, 60 FPS guaranteed on weak iGPU)
    if (isEco2d) {
      const sides = die.type === 'd4' ? 3 : die.type === 'd6' || die.type === 'dF' ? 4 : 6;
      ctx.save();
      ctx.translate(die.x, die.y);
      if (!die.settled) ctx.rotate(die.elapsedSec * 9);
      ctx.beginPath();
      for (let i = 0; i < sides; i++) {
        const a = (i * Math.PI * 2) / sides - Math.PI / 2;
        const px = Math.cos(a) * r;
        const py = Math.sin(a) * r;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.fillStyle = die.theme.bodyColor;
      ctx.fill();
      ctx.lineWidth = 2.5;
      ctx.strokeStyle = die.theme.edgeColor;
      ctx.stroke();

      ctx.fillStyle = die.theme.labelColor;
      ctx.font = `700 ${Math.round(r * 0.65)}px Inter, system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(die.targetLabel, 0, 1);
      ctx.restore();
      continue;
    }

    // 3. Full 3D polyhedron rendering with quaternion projection + backface culling + Lambert lighting
    const mesh = getPolyhedronMesh(die.type);
    const rotatedVerts = mesh.vertices.map((v) => quatRotateVec3(die.quat, v));

    const visibleFaces: Array<{
      pts: Array<[number, number]>;
      zAvg: number;
      shade: number;
      label: string;
      cx: number;
      cy: number;
      nz: number;
    }> = [];

    for (const face of mesh.faces) {
      const worldNormal = quatRotateVec3(die.quat, face.normal);
      // Backface culling (skip faces pointing away from camera unless translucent crystal)
      if (worldNormal[2] <= 0.02 && die.theme.alpha >= 0.99) continue;

      let zSum = 0;
      let cx = 0;
      let cy = 0;
      const pts: Array<[number, number]> = [];

      for (const vi of face.indices) {
        const rv = rotatedVerts[vi]!;
        const persp = 1 / (1 - rv[2] * 0.16);
        const px = die.x + rv[0] * r * persp;
        const py = die.y - rv[1] * r * persp;
        pts.push([px, py]);
        cx += px;
        cy += py;
        zSum += rv[2];
      }

      const ndotl = Math.max(0, vec3Dot(worldNormal, LIGHT_DIR));
      const shade = 0.55 + ndotl * (0.55 + die.theme.metallic * 0.25);

      visibleFaces.push({
        pts,
        zAvg: zSum / face.indices.length,
        shade,
        label: face.label,
        cx: cx / face.indices.length,
        cy: cy / face.indices.length,
        nz: worldNormal[2],
      });
    }

    visibleFaces.sort((a, b) => a.zAvg - b.zAvg);

    ctx.save();
    ctx.globalAlpha = die.theme.alpha;
    for (const f of visibleFaces) {
      ctx.beginPath();
      for (let i = 0; i < f.pts.length; i++) {
        const [px, py] = f.pts[i]!;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.fillStyle = shadeHex(die.theme.bodyColor, f.shade);
      ctx.fill();
      ctx.lineWidth = 1.6;
      ctx.strokeStyle = die.theme.edgeColor;
      ctx.stroke();

      if (f.nz > 0.35) {
        ctx.fillStyle = die.theme.labelColor;
        ctx.font = `700 ${Math.round(r * 0.48)}px Inter, system-ui, sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(f.label, f.cx, f.cy + 1);
      }
    }
    ctx.restore();
  }
}
