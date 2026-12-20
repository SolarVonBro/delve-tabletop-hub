#!/usr/bin/env python3
"""
Portable MSVC for building the Delve desktop app (Tauri v2 / Rust) on Windows without the Visual Studio
installer or administrator rights.

Downloads only the x64 MSVC compiler, linker and C runtime from Microsoft's official Visual Studio 2022
package feed into a folder of your choice (about 1 GB), and writes `env.cmd`, `env.sh` and `env.json`
there. The Windows SDK is taken from an existing installation (`Windows Kits\\10`), which most machines
with Visual Studio, WebView2 tooling or Windows driver kits already have.

Usage (you must accept the Visual Studio Build Tools license:
https://visualstudio.microsoft.com/license-terms/vs2022-ga-diagnosticbuildtools/):

    python scripts/portable-msvc.py --accept-license D:\\tools\\msvc

Then set DELVE_MSVC_DIR=D:\\tools\\msvc (the desktop npm scripts load env.json from it), or run env.cmd.
On machines with Visual Studio / Build Tools installed none of this is needed.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import os
import shutil
import sys
import urllib.parse
import urllib.request
import zipfile
from pathlib import Path

CHANNEL_URL = "https://aka.ms/vs/17/release/channel"
MANIFEST_ID = "Microsoft.VisualStudio.Manifests.VisualStudio"


def fetch(url: str) -> bytes:
    req = urllib.request.Request(url, headers={"User-Agent": "portable-msvc"})
    with urllib.request.urlopen(req, timeout=300) as res:
        return res.read()


def version_key(v: str) -> tuple[int, ...]:
    return tuple(int(x) if x.isdigit() else 0 for x in v.split("."))


def find_sdk(explicit: str | None) -> tuple[Path, str]:
    root = Path(explicit) if explicit else Path(os.environ.get("ProgramFiles(x86)", r"C:\Program Files (x86)")) / "Windows Kits" / "10"
    versions = sorted(
        (p.name for p in (root / "Lib").glob("10.*") if (p / "um" / "x64").is_dir() and (p / "ucrt" / "x64").is_dir()),
        key=version_key,
    )
    if not versions:
        sys.exit(f"Windows SDK not found in {root} (needs Lib/<ver>/um/x64 and ucrt/x64). Pass --sdk-dir.")
    ver = versions[-1]
    if not (root / "Include" / ver / "um").is_dir():
        sys.exit(f"Windows SDK {ver} has no headers in {root / 'Include' / ver}.")
    return root, ver


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("out", help="target folder, e.g. D:\\tools\\msvc")
    ap.add_argument("--accept-license", action="store_true", help="accept the VS Build Tools license")
    ap.add_argument("--sdk-dir", help="Windows Kits\\10 folder (default: Program Files (x86))")
    args = ap.parse_args()
    if not args.accept_license:
        sys.exit("Read and accept the Visual Studio Build Tools license first (--accept-license).")

    out = Path(args.out).resolve()
    cache = out / "_downloads"
    cache.mkdir(parents=True, exist_ok=True)
    sdk_root, sdk_ver = find_sdk(args.sdk_dir)

    print("Reading the Visual Studio 2022 channel...")
    channel = json.loads(fetch(CHANNEL_URL))
    item = next(i for i in channel["channelItems"] if i["id"] == MANIFEST_ID)
    manifest = json.loads(fetch(item["payloads"][0]["url"]))

    packages: dict[str, list[dict]] = {}
    for p in manifest["packages"]:
        packages.setdefault(p["id"].lower(), []).append(p)

    suffix = ".tools.hostx64.targetx64.base"
    versions = [
        pid[len("microsoft.vc.") : -len(suffix)]
        for pid in packages
        if pid.startswith("microsoft.vc.") and pid.endswith(suffix)
        and all(part.isdigit() for part in pid[len("microsoft.vc.") : -len(suffix)].split("."))
    ]
    msvc = max(versions, key=version_key)
    print(f"MSVC package version {msvc}, Windows SDK {sdk_ver} from {sdk_root}")

    wanted = [
        f"microsoft.vc.{msvc}.crt.headers.base",
        f"microsoft.vc.{msvc}.crt.x64.desktop.base",
        # Despite the name, the dynamic CRT import libraries (lib/x64/msvcrt.lib, vcruntime.lib) live here.
        f"microsoft.vc.{msvc}.crt.x64.store.base",
        f"microsoft.vc.{msvc}.tools.hostx64.targetx64.base",
        f"microsoft.vc.{msvc}.tools.hostx64.targetx64.res.base",
        f"microsoft.vc.{msvc}.premium.tools.hostx64.targetx64.base",
        "microsoft.visualcpp.dia.sdk",
    ]
    for pid in wanted:
        candidates = packages.get(pid)
        if not candidates:
            print(f"  (skip: {pid} not in the feed)")
            continue
        pkg = next((c for c in candidates if c.get("language") in (None, "en-US", "neutral")), candidates[0])
        for payload in pkg.get("payloads", []):
            name = payload["fileName"].replace("\\", "_")
            target = cache / f"{pid}__{name}"
            if not target.exists() or hashlib.sha256(target.read_bytes()).hexdigest().lower() != payload["sha256"].lower():
                print(f"  download {pid} ({payload.get('size', 0) // 1_048_576} MB)")
                data = fetch(payload["url"])
                if hashlib.sha256(data).hexdigest().lower() != payload["sha256"].lower():
                    sys.exit(f"Checksum mismatch for {payload['url']}")
                target.write_bytes(data)
            with zipfile.ZipFile(target) as z:
                for member in z.namelist():
                    if not member.startswith("Contents/") or member.endswith("/"):
                        continue
                    rel = urllib.parse.unquote(member[len("Contents/") :])
                    dest = out / rel
                    dest.parent.mkdir(parents=True, exist_ok=True)
                    with z.open(member) as src, open(dest, "wb") as dst:
                        shutil.copyfileobj(src, dst)

    tools_root = out / "VC" / "Tools" / "MSVC"
    tools_ver = max((p.name for p in tools_root.iterdir() if p.is_dir()), key=version_key)
    tools = tools_root / tools_ver
    bin_dir = tools / "bin" / "Hostx64" / "x64"
    dia = out / "DIA SDK" / "bin" / "amd64" / "msdia140.dll"
    if dia.exists():
        shutil.copy2(dia, bin_dir / "msdia140.dll")
    if not (bin_dir / "cl.exe").exists() or not (bin_dir / "link.exe").exists():
        sys.exit("cl.exe / link.exe missing after extraction.")
    if not (tools / "lib" / "x64" / "msvcrt.lib").exists():
        sys.exit("msvcrt.lib missing after extraction (the package layout of the feed changed).")

    inc = sdk_root / "Include" / sdk_ver
    lib = sdk_root / "Lib" / sdk_ver
    env = {
        "VCINSTALLDIR": str(out / "VC") + "\\",
        "VCToolsInstallDir": str(tools) + "\\",
        "VCToolsVersion": tools_ver,
        "VSCMD_ARG_TGT_ARCH": "x64",
        "VSCMD_ARG_HOST_ARCH": "x64",
        "WindowsSdkDir": str(sdk_root) + "\\",
        "WindowsSDKVersion": sdk_ver + "\\",
        "INCLUDE": ";".join(
            str(p) for p in [tools / "include", inc / "ucrt", inc / "shared", inc / "um", inc / "winrt", inc / "cppwinrt"]
        ),
        "LIB": ";".join(str(p) for p in [tools / "lib" / "x64", lib / "ucrt" / "x64", lib / "um" / "x64"]),
        "PATH_PREPEND": ";".join(str(p) for p in [bin_dir, sdk_root / "bin" / sdk_ver / "x64"]),
    }
    (out / "env.json").write_text(json.dumps(env, indent=2), encoding="utf-8")
    cmd = [f"@set {k}={v}" for k, v in env.items() if k != "PATH_PREPEND"]
    cmd.append(f"@set PATH={env['PATH_PREPEND']};%PATH%")
    (out / "env.cmd").write_text("\r\n".join(cmd) + "\r\n", encoding="utf-8")

    def posix(p: str) -> str:
        return "/" + p[0].lower() + p[2:].replace("\\", "/") if len(p) > 1 and p[1] == ":" else p

    sh = [f"export {k}='{v}'" for k, v in env.items() if k != "PATH_PREPEND"]
    sh.append("export PATH=\"" + ":".join(posix(p) for p in env["PATH_PREPEND"].split(";")) + ":$PATH\"")
    (out / "env.sh").write_text("\n".join(sh) + "\n", encoding="utf-8")
    shutil.rmtree(cache, ignore_errors=True)
    print(f"Done: MSVC {tools_ver} in {out}. Set DELVE_MSVC_DIR={out} or run env.cmd / source env.sh.")


if __name__ == "__main__":
    main()
