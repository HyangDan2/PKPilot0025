"""Fetch shared libraries needed by the Playwright browsers in this sandbox.

The container has no apt and no root, so Debian packages are downloaded and
the /lib/x86_64-linux-gnu members are extracted into /workspace/.libs, which is
put on LD_LIBRARY_PATH when the browsers launch. This touches only the QA
environment, never the product.
"""
import io
import lzma
import os
import re
import subprocess
import sys
import tarfile
import urllib.request

LIBS = "/workspace/.libs"
IDX = "/workspace/.cache/debian-trixie-Packages.xz"
TARGET = sys.argv[1] if len(sys.argv) > 1 else "/workspace/.cache/ms-playwright/firefox-1495/firefox/libmozgtk.so"
os.makedirs(LIBS, exist_ok=True)


def get(url, timeout=180):
    req = urllib.request.Request(url, headers={"User-Agent": "curl/8"})
    with urllib.request.urlopen(req, timeout=timeout) as response:
        return response.read()


if not os.path.exists(IDX):
    open(IDX, "wb").write(get("https://deb.debian.org/debian/dists/trixie/main/binary-amd64/Packages.xz"))
raw = lzma.decompress(open(IDX, "rb").read()).decode("utf-8", "replace")

provides = {}
cur = {}
for line in raw.split("\n"):
    if line.startswith("Package: "):
        cur = {"name": line[9:].strip()}
    elif line.startswith("Filename: "):
        cur["file"] = line[10:].strip()
    elif line == "" and cur:
        if "file" in cur:
            provides.setdefault(os.path.basename(cur["file"]), (cur["name"], cur["file"]))
        cur = {}


def extract_deb(url, dest):
    data = get(url)
    if data[:8] != b"!<arch>\n":
        raise RuntimeError("not an ar archive")
    pos = 8
    while pos < len(data):
        header = data[pos:pos + 60]
        if len(header) < 60:
            break
        name = header[0:16].decode().strip().rstrip("/")
        size = int(header[48:58].decode().strip())
        body = data[pos + 60:pos + 60 + size]
        pos += 60 + size + (size % 2)
        if name.startswith("data.tar"):
            raw_tar = lzma.decompress(body) if name.endswith(".xz") else body
            tar = tarfile.open(fileobj=io.BytesIO(raw_tar))
            count = 0
            for member in tar.getmembers():
                if member.isfile() and "lib/x86_64-linux-gnu/" in member.name:
                    target = os.path.join(dest, os.path.basename(member.name))
                    if not os.path.exists(target):
                        with open(target, "wb") as out:
                            out.write(tar.extractfile(member).read())
                        count += 1
            print(f"  extracted {count} file(s) from {os.path.basename(url)}")
            return


env = dict(os.environ, LD_LIBRARY_PATH=f"{LIBS}:{LIBS}/usr/lib/x86_64-linux-gnu")
for iteration in range(30):
    out = subprocess.run(["ldd", TARGET], capture_output=True, text=True, env=env).stdout
    missing = re.findall(r"^\s*(\S+)\s*=>\s*not found", out, re.M)
    if not missing:
        print("ALL RESOLVED")
        break
    print(f"[{iteration}] missing: {missing}")
    progressed = False
    for soname in missing:
        candidate = provides.get(soname)
        if not candidate:
            base = soname.split(".so")[0]
            for filename, value in provides.items():
                if filename.startswith(base):
                    candidate = value
                    break
        if not candidate:
            print("  no package for", soname)
            continue
        pkg, path = candidate
        try:
            extract_deb("https://deb.debian.org/debian/" + path, LIBS)
            progressed = True
        except Exception as error:  # noqa: BLE001
            print("  failed:", soname, error)
    if not progressed:
        print("no progress; stopping")
        break
