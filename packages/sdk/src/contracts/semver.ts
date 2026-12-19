export interface SemVerParts {
  major: number;
  minor: number;
  patch: number;
  prerelease?: string;
}

const SEMVER_REGEX = /^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/;

export function parseSemVer(version: string): SemVerParts | null {
  const m = SEMVER_REGEX.exec(version.trim());
  if (!m) return null;
  return {
    major: Number.parseInt(m[1]!, 10),
    minor: Number.parseInt(m[2]!, 10),
    patch: Number.parseInt(m[3]!, 10),
    prerelease: m[4],
  };
}

export function compareSemVer(a: string, b: string): number {
  const pa = parseSemVer(a);
  const pb = parseSemVer(b);
  if (!pa || !pb) {
    return a.localeCompare(b);
  }
  if (pa.major !== pb.major) return pa.major - pb.major;
  if (pa.minor !== pb.minor) return pa.minor - pb.minor;
  if (pa.patch !== pb.patch) return pa.patch - pb.patch;
  if (pa.prerelease && !pb.prerelease) return -1;
  if (!pa.prerelease && pb.prerelease) return 1;
  if (pa.prerelease && pb.prerelease) return pa.prerelease.localeCompare(pb.prerelease);
  return 0;
}

/**
 * Checks whether `version` satisfies a SemVer constraint (`*`, `1.2.3`, `>=0.8.0`, `^1.2.0`, `~1.2.0`, `<2.0.0`).
 */
export function satisfiesSemVer(version: string, range: string): boolean {
  const v = parseSemVer(version);
  if (!v) return false;
  const trimmed = range.trim();
  if (!trimmed || trimmed === '*') return true;

  // Support space-separated compound bounds like `>=0.5.0 <2.0.0`
  const parts = trimmed.split(/\s+/).filter(Boolean);
  for (const part of parts) {
    if (!satisfiesSingleConstraint(version, v, part)) {
      return false;
    }
  }
  return true;
}

function satisfiesSingleConstraint(rawVer: string, v: SemVerParts, expr: string): boolean {
  if (expr === '*') return true;
  if (expr.startsWith('>=')) return compareSemVer(rawVer, expr.slice(2)) >= 0;
  if (expr.startsWith('<=')) return compareSemVer(rawVer, expr.slice(2)) <= 0;
  if (expr.startsWith('>')) return compareSemVer(rawVer, expr.slice(1)) > 0;
  if (expr.startsWith('<')) return compareSemVer(rawVer, expr.slice(1)) < 0;

  if (expr.startsWith('^')) {
    const base = parseSemVer(expr.slice(1));
    if (!base) return false;
    if (compareSemVer(rawVer, expr.slice(1)) < 0) return false;
    if (base.major > 0) return v.major === base.major;
    if (base.minor > 0) return v.major === 0 && v.minor === base.minor;
    return v.major === 0 && v.minor === 0 && v.patch === base.patch;
  }

  if (expr.startsWith('~')) {
    const base = parseSemVer(expr.slice(1));
    if (!base) return false;
    if (compareSemVer(rawVer, expr.slice(1)) < 0) return false;
    return v.major === base.major && v.minor === base.minor;
  }

  return compareSemVer(rawVer, expr) === 0;
}
