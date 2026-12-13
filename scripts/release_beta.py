"""Build and publish a beta for all seven targets. Run from a clean release branch.

    python scripts/release_beta.py bump      raise all build numbers, then commit and push
    python scripts/release_beta.py build     Windows, Samsung, LG and signed TV updates (local)
    python scripts/release_beta.py collect   wait for CI, then sign Android and Google TV, take the IPA
    python scripts/release_beta.py publish NOTES.md

Packages land in Releases/Tests/V<version>-Beta-<n>. Signing keys stay on this computer.
"""
import hashlib
import io
import json
import os
import plistlib
import shutil
import subprocess
import sys
import tempfile
import time
import zipfile
from pathlib import Path
from urllib.error import HTTPError
from urllib.request import HTTPRedirectHandler, Request, build_opener, urlopen

ROOT = Path(__file__).resolve().parents[1]
CLIENT = ROOT / "SmartTV/client"
SDK = Path(tempfile.gettempdir()) / "android-build"
GIT = Path.home() / ".cache/codex-runtimes/codex-primary-runtime/dependencies/native/git/cmd"
if not shutil.which("git") and GIT.exists():
    os.environ["PATH"] = f"{GIT}{os.pathsep}{os.environ['PATH']}"

ARTIFACTS = {
    "dado-player-google-tv-debug": (".apk", "google-tv.apk"),
    "dado-player-debug-apk": (".apk", "android.apk"),
    "dado-player-ios-ipa": (".ipa", "Dado-Player-unsigned.ipa"),
}
APKS = {
    "google-tv.apk": ("Dado-Player-Google-TV.apk", "com.tarik.dadoplayer.tv"),
    "android.apk": ("Dado-Player-arm64-debug.apk", "com.tarik.dadoplayer"),
}


def run(*command, cwd=ROOT, env=None, quiet=False):
    command = [str(part) for part in command]
    command[0] = shutil.which(command[0]) or command[0]
    result = subprocess.run(command, cwd=cwd, env={**os.environ, **(env or {})},
                            capture_output=True, encoding="utf-8", errors="replace")
    if result.returncode:
        sys.exit(f"Fehlgeschlagen: {' '.join(command)}\n{(result.stdout + result.stderr)[-3000:]}")
    if not quiet:
        print("ok", " ".join(command[:6])[:150], flush=True)
    return result.stdout.strip()


def read_release():
    return json.loads((ROOT / "release.json").read_text(encoding="utf-8"))


def stage(number=None):
    release = read_release()
    return ROOT / f"Releases/Tests/V{release['version']}-Beta-{number or release['betaNumber']}"


def bump():
    release = read_release()
    for key in ("androidBuild", "iosBuild", "windowsBuild", "tizenBuild", "betaNumber"):
        release[key] += 1
    (ROOT / "release.json").write_text(json.dumps(release, indent=2) + "\n", encoding="utf-8")
    run("python", "scripts/release_version.py")
    run("python", "scripts/release_version.py", "--check")
    print(json.dumps(release))


def build():
    folder = stage()
    folder.mkdir(parents=True, exist_ok=True)
    version = read_release()["version"]
    modern = {"DADO_PACKAGE_DIR": str(folder)}
    legacy = {**modern, "DADO_TIZEN_PROFILE": "2019"}
    for env, name in ((modern, "Tizen"), (legacy, "Tizen5")):
        run("npm", "run", "build", cwd=CLIENT, env=env)
        run("npm", "run", "package", cwd=CLIENT, env=env)
        run("npm", "run", "verify:package", "--", folder / f"Dado-Player-{name}-{version}-unsigned.wgt", cwd=CLIENT, env=env)
        run("npm", "run", "sign:update", "--", folder / "Tizen-Updates", cwd=CLIENT, env=env)
        if env is modern:
            run("npm", "run", "package", "--prefix", "../webos", cwd=CLIENT, env=env)
    run("powershell", "-NoProfile", "-ExecutionPolicy", "Bypass", "-File", "windows/package.ps1", env={"CARGO_BUILD_JOBS": "2"})
    shutil.copy2(ROOT / "Releases/Dado-Player.exe", folder)
    print("Lokale Pakete:", *sorted(p.name for p in folder.iterdir()), sep="\n  ")


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None


def download(token, url):
    """Follow GitHub's redirect without sending the token to the storage host."""
    try:
        return build_opener(NoRedirect()).open(
            Request(url, headers={"Authorization": f"Bearer {token}", "User-Agent": "Dado-Player-Release"}), timeout=60).read()
    except HTTPError as error:
        if error.code != 302:
            raise
        return urlopen(error.headers["Location"], timeout=180).read()


def fetch(folder):
    from publish_release import API, access_token, request
    token, repo = access_token(), API.removesuffix("/releases")
    # Later commits that only touch notes or scripts do not need new packages.
    built = run("git", "log", "-1", "--format=%H", "--", ".", ":!*.md", ":!scripts", quiet=True)
    sources = {built, *run("git", "rev-list", f"{built}..HEAD", quiet=True).split()}
    deadline = time.time() + 75 * 60
    missing = dict(ARTIFACTS)
    while missing:
        runs = [r for sha in sources for r in request(token, f"{repo}/actions/runs?head_sha={sha}&per_page=50")["workflow_runs"]]
        if not runs:
            print("Noch keine CI-Läufe für", built[:7], flush=True)
        for item in runs:
            if not missing:
                break
            found = {a["name"]: a for a in request(token, f"{repo}/actions/runs/{item['id']}/artifacts")["artifacts"] if not a["expired"]}
            for name in list(missing.keys() & found.keys()):
                suffix, target = missing.pop(name)
                with zipfile.ZipFile(io.BytesIO(download(token, found[name]["archive_download_url"]))) as archive:
                    files = [entry for entry in archive.namelist() if entry.endswith(suffix)]
                    if len(files) != 1:
                        sys.exit(f"{name} enthält nicht genau eine Datei")
                    (folder / target).write_bytes(archive.read(files[0]))
                print("CI", target, flush=True)
        if missing:
            finished = runs and all(r["status"] == "completed" for r in runs)
            if finished or time.time() > deadline:
                sys.exit(f"CI liefert nicht: {', '.join(missing)}")
            time.sleep(30)


def certificate(signer, apk, env):
    output = run(signer, "verify", "--print-certs", apk, env=env, quiet=True)
    return next(line for line in output.splitlines() if "certificate SHA-256 digest" in line)


def collect():
    folder, release = stage(), read_release()
    previous = stage(release["betaNumber"] - 1)
    env = {"JAVA_HOME": str(next((SDK / "jdk").iterdir()))}
    tools = SDK / "sdkroot/build-tools/34.0.0"
    with tempfile.TemporaryDirectory(prefix="dado-ci-") as scratch:
        scratch = Path(scratch)
        fetch(scratch)
        for source, (name, package) in APKS.items():
            target = folder / name
            run(tools / "apksigner.bat", "sign", "--key", "android/app/dadoplayer-release.pk8.der",
                "--cert", "android/app/dadoplayer-release.x509.pem", "--out", target, scratch / source, env=env)
            target.with_name(name + ".idsig").unlink(missing_ok=True)
            if certificate(tools / "apksigner.bat", target, env) != certificate(tools / "apksigner.bat", previous / name, env):
                sys.exit(f"{name}: anderes Zertifikat als in der vorigen Beta")
            badge = run(tools / "aapt.exe", "dump", "badging", target, quiet=True).splitlines()[0]
            if f"name='{package}' versionCode='{release['androidBuild']}' versionName='{release['version']}'" not in badge:
                sys.exit(f"Unerwartete Kennung: {badge}")
        shutil.copy2(scratch / "Dado-Player-unsigned.ipa", folder)
    write_index(folder, previous, release)
    print("Vollständig:", folder)


def write_index(folder, previous, release):
    index = json.loads((previous / "AKTUELL.json").read_text(encoding="utf-8"))
    builds = {"windows": "windowsBuild", "android": "androidBuild", "google-tv": "androidBuild", "lg-tv": "tizenBuild", "ios": "iosBuild"}
    for item in index["packages"]:
        path = folder / item["file"]
        data = path.read_bytes()
        item.update(bytes=len(data), sha256=hashlib.sha256(data).hexdigest())
        if label := item["assetLabel"]:
            prefix = label.rsplit("-build-", 1)[0]
            item["assetLabel"] = f"{prefix}-build-{release[builds[prefix]]}"
        if path.suffix == ".ipa":
            with zipfile.ZipFile(path) as package:
                info = plistlib.loads(package.read("Payload/DadoPlayer.app/Info.plist"))
            if (info["CFBundleIdentifier"], str(info["CFBundleVersion"])) != ("com.tarik.dadoplayer", str(release["iosBuild"])):
                sys.exit("IPA hat eine unerwartete Kennung")
            item["version"] = f"{release['version']} / Build {release['iosBuild']}"
    index["ios"]["build"] = str(release["iosBuild"])
    (folder / "AKTUELL.json").write_text(json.dumps(index, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    number = release["betaNumber"]
    readme = (previous / "README.md").read_text(encoding="utf-8")
    readme = readme.replace(f"Beta {number - 1}", f"Beta {number}").replace(f"Build {release['iosBuild'] - 1}", f"Build {release['iosBuild']}")
    (folder / "README.md").write_text(readme, encoding="utf-8")


def publish(notes):
    folder, release = stage(), read_release()
    if run("git", "status", "--porcelain", "--untracked-files=no", quiet=True):
        sys.exit("Erst alle Änderungen committen")
    version = release["version"]
    run("python", "scripts/webos_package.py", folder / "Dado-Player-LG-TV.ipk", folder / f"Dado-Player-Tizen-{version}-unsigned.wgt",
        "--legacy", folder / f"Dado-Player-Tizen5-{version}-unsigned.wgt", "--google", folder / "Dado-Player-Google-TV.apk")
    run("git", "push", "origin", "HEAD:main")
    print(run("python", "-u", "scripts/publish_release.py", notes, "--packages", folder))
    print(run("npm", "run", "publish:update", "--", folder / "Tizen-Updates", cwd=CLIENT)[-400:])


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    steps = {"bump": bump, "build": build, "collect": collect}
    if len(sys.argv) == 2 and sys.argv[1] in steps:
        steps[sys.argv[1]]()
    elif len(sys.argv) == 3 and sys.argv[1] == "publish":
        publish(Path(sys.argv[2]).resolve())
    else:
        sys.exit(__doc__)
