"""Build and publish the next release for all seven targets. Run from a clean release branch.

    python scripts/release_beta.py bump      next version and build numbers, then commit and push
    python scripts/release_beta.py bump --store  increment only the Windows build number
    python scripts/release_beta.py bump --play   increment only the Android build number
    python scripts/release_beta.py bump --stable  end the beta series early with the next stable version
    python scripts/release_beta.py bump --minor   stable version with the next middle number, such as 1.0.10 to 1.1.0
    python scripts/release_beta.py bump --enigma2  next beta of the receiver plugin alone, all other apps stay
    python scripts/release_beta.py build     Windows, Samsung, LG and signed TV updates (local)
    python scripts/release_beta.py build-ios iPhone package (local, WSL with the Apple SDK, never wait for a GitHub Mac)
    python scripts/release_beta.py collect   wait for CI, then sign Android and Google TV
    python scripts/release_beta.py publish NOTES.md
    python scripts/release_beta.py publish-enigma2 NOTES.md  the receiver plugin and its own betas; publish does this for stable versions
    python scripts/release_beta.py build-tv  build, sign and index only the four TV packages
    python scripts/release_beta.py prepare-tv  build the local widgets, LG IPK and signed web updates
    python scripts/release_beta.py collect-tv  sign Google TV from CI and write the TV package index
    python scripts/release_beta.py publish-tv NOTES.md

Version order: 1.0.0 Beta 9, 1.0.1 (stable), 1.0.1 Beta 1 ... 1.0.1 Beta 9, 1.0.2 (stable).
Packages land in Releases/Tests/V<version>[-Beta-<n>]. Signing keys stay on this computer.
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

from release_version import enigma2_version, public_version, release_title

ROOT = Path(__file__).resolve().parents[1]
CLIENT = ROOT / "SmartTV/client"
SDK = Path(tempfile.gettempdir()) / "android-build"
GIT = Path.home() / ".cache/codex-runtimes/codex-primary-runtime/dependencies/native/git/cmd"
if not shutil.which("git") and GIT.exists():
    os.environ["PATH"] = f"{GIT}{os.pathsep}{os.environ['PATH']}"

ARTIFACTS = {
    "dado-player-google-tv-release-unsigned": ("google-tv-release-unsigned.apk", "google-tv.apk"),
    "dado-player-debug-apk": (".apk", "android.apk"),
}
# The iPhone toolchain (Swift, Rust, Apple SDK) belongs to this WSL user.
IOS_WSL = ("wsl", "-d", "Ubuntu-24.04", "-u", "dado-build", "--")
IPA = "Dado-Player-unsigned.ipa"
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


def stage():
    return ROOT / "Releases/Tests" / f"V{release_title(read_release()).replace(' ', '-')}"


def previous_stage(release):
    """Most recent full package set, including when a TV-only beta came after it."""
    candidates = []
    for path in (ROOT / "Releases/Tests").glob("*/AKTUELL.json"):
        index = json.loads(path.read_text(encoding="utf-8"))
        build = int(index.get("ios", {}).get("build", 0))
        if 0 < build < release["iosBuild"]:
            candidates.append((build, path.parent))
    if not candidates:
        sys.exit("Vorheriges vollständiges Paketset fehlt")
    return max(candidates)[1]


def next_release(release, *, stable=False, minor=False):
    """Tarik's rule: after Beta 9 comes the next patch version, then its Beta 1.

    With stable, the same version jump happens before Beta 9 or straight after a stable version.
    With minor, the middle number goes up and the last one starts at zero.
    """
    result = {key: value + 1 if key.endswith("Build") else value for key, value in release.items()}
    result.pop("revision", None)
    result.pop("enigma2Beta", None)
    if release["channel"] == "stable" and not (stable or minor):
        result.update(channel="beta", betaNumber=1)
    elif not (stable or minor) and release["betaNumber"] < 9:
        result["betaNumber"] += 1
    else:
        major, middle, patch = map(int, release["version"].split("."))
        number = (major, middle + 1, 0) if minor else (major, middle, patch + 1)
        result.update(version=".".join(map(str, number)), channel="stable")
        result.pop("betaNumber", None)
    return result


def bump(*, store=False, play=False, stable=False, minor=False, enigma2=False):
    release = read_release()
    if store:
        release["windowsBuild"] += 1
    elif play:
        release["androidBuild"] += 1
    elif enigma2:
        release["enigma2Beta"] = release.get("enigma2Beta", 0) + 1
    else:
        release = next_release(release, stable=stable, minor=minor)
    (ROOT / "release.json").write_text(json.dumps(release, indent=2) + "\n", encoding="utf-8")
    run("python", "scripts/release_version.py")
    run("python", "scripts/release_version.py", "--check")
    print(json.dumps(release))


def build_tv():
    folder = stage()
    folder.mkdir(parents=True, exist_ok=True)
    version = read_release()["version"]
    modern = {"DADO_PACKAGE_DIR": str(folder), "DADO_TIZEN_PROFILE": "modern"}
    legacy = {**modern, "DADO_TIZEN_PROFILE": "2019"}
    for env, name in ((modern, "Tizen"), (legacy, "Tizen5")):
        run("npm", "run", "build", cwd=CLIENT, env=env)
        run("npm", "run", "package", cwd=CLIENT, env=env)
        run("npm", "run", "verify:package", "--", folder / f"Dado-Player-{name}-{version}-unsigned.wgt", cwd=CLIENT, env=env)
        run("npm", "run", "sign:update", "--", folder / "Tizen-Updates", cwd=CLIENT, env=env)
        if env is modern:
            run("npm", "run", "package", "--prefix", "../webos", cwd=CLIENT, env=env)


def build():
    build_tv()
    folder = stage()
    run("powershell", "-NoProfile", "-ExecutionPolicy", "Bypass", "-File", "windows/package.ps1", env={"CARGO_BUILD_JOBS": "2"})
    if release_title(read_release()).encode() not in (ROOT / "dist/Dado-Player.exe").read_bytes():
        sys.exit("Dado-Player.exe enthält eine andere Version")
    shutil.copy2(ROOT / "Releases/Dado-Player.exe", folder)
    print("Lokale Pakete:", *sorted(p.name for p in folder.iterdir()), sep="\n  ")


def build_ios():
    folder = stage()
    (folder / IPA).unlink(missing_ok=True)
    # ios/build.sh checks the bridge symbols and the finished package itself.
    run(*IOS_WSL, "bash", "scripts/build_ios_wsl.sh")
    shutil.copy2(ROOT / "Releases" / IPA, folder)
    print("iPhone-Paket:", folder / IPA)


def build_tv_release():
    release = read_release()
    if release["channel"] != "beta":
        sys.exit("Ein reines TV-Paketset ist nur für Betas vorgesehen")
    previous = previous_stage(release)
    build_tv()
    run("pwsh", "-NoProfile", "-File", "android/build-tv.ps1", "-OutputDirectory", stage())
    apk = stage() / "Dado-Player-Google-TV.apk"
    verify_google_tv(apk, previous / apk.name, release, android_tools(), android_env())
    write_index(stage(), previous, release, tv_only=True)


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


def fetch(folder, artifacts=ARTIFACTS):
    from publish_release import API, access_token, request
    token, repo = access_token(), API.removesuffix("/releases")
    # Later commits that only touch notes or scripts do not need new packages.
    built = run("git", "log", "-1", "--format=%H", "--", ".", ":!*.md", ":!scripts", quiet=True)
    sources = {built, *run("git", "rev-list", f"{built}..HEAD", quiet=True).split()}
    deadline = time.time() + 75 * 60
    missing = dict(artifacts)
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


def android_env():
    return {"JAVA_HOME": str(next((SDK / "jdk").iterdir()))}


def android_tools():
    return SDK / "sdkroot/build-tools/34.0.0"


def sign_apk(source, target, tools, env):
    run(tools / "apksigner.bat", "sign", "--key", "android/app/dadoplayer-release.pk8.der",
        "--cert", "android/app/dadoplayer-release.x509.pem", "--out", target, source, env=env)
    target.with_name(target.name + ".idsig").unlink(missing_ok=True)


def verify_google_tv(target, reference, release, tools, env):
    signer = tools / "apksigner.bat"
    if certificate(signer, target, env) != certificate(signer, reference, env):
        sys.exit(f"{target.name}: anderes Zertifikat als in der Vorversion")
    badging = run(tools / "aapt.exe", "dump", "badging", target, quiet=True)
    package = "com.tarik.dadoplayer.tv"
    if (f"name='{package}' versionCode='{release['androidBuild']}' versionName='{release['version']}'" not in badging
            or "application-debuggable" in badging or "android.software.leanback" not in badging):
        sys.exit("Google-TV-APK muss ein regulärer TV-Build ohne Debug-Zugriff sein")
    run(tools / "zipalign.exe", "-c", "4", target, env=env)


def collect_tv():
    folder, release = stage(), read_release()
    if release["channel"] != "beta":
        sys.exit("Ein reines TV-Paketset ist nur für Betas vorgesehen")
    previous = previous_stage(release)
    env, tools = android_env(), android_tools()
    with tempfile.TemporaryDirectory(prefix="dado-ci-tv-") as scratch:
        scratch = Path(scratch)
        name = "dado-player-google-tv-release-unsigned"
        fetch(scratch, {name: ARTIFACTS[name]})
        apk = folder / APKS["google-tv.apk"][0]
        sign_apk(scratch / "google-tv.apk", apk, tools, env)
        verify_google_tv(apk, previous / apk.name, release, tools, env)
    write_index(folder, previous, release, tv_only=True)
    print("TV-Pakete vollständig:", folder)


def collect():
    folder, release = stage(), read_release()
    if not (folder / IPA).exists():
        sys.exit("iPhone-Paket fehlt: zuerst python scripts/release_beta.py build-ios")
    previous = previous_stage(release)
    env, tools = android_env(), android_tools()
    with tempfile.TemporaryDirectory(prefix="dado-ci-") as scratch:
        scratch = Path(scratch)
        fetch(scratch)
        for source, (name, package) in APKS.items():
            target = folder / name
            sign_apk(scratch / source, target, tools, env)
            if source == "google-tv.apk":
                verify_google_tv(target, previous / name, release, tools, env)
                continue
            if certificate(tools / "apksigner.bat", target, env) != certificate(tools / "apksigner.bat", previous / name, env):
                sys.exit(f"{name}: anderes Zertifikat als in der Vorversion")
            badging = run(tools / "aapt.exe", "dump", "badging", target, quiet=True)
            badge = badging.splitlines()[0]
            if f"name='{package}' versionCode='{release['androidBuild']}' versionName='{release['version']}'" not in badge:
                sys.exit(f"Unerwartete Kennung: {badge}")
    write_index(folder, previous, release)
    print("Vollständig:", folder)


def write_index(folder, previous, release, *, tv_only=False):
    from publish_release import is_tv_package
    index = json.loads((previous / "AKTUELL.json").read_text(encoding="utf-8"))
    builds = {"windows": "windowsBuild", "android": "androidBuild", "google-tv": "androidBuild", "lg-tv": "tizenBuild", "ios": "iosBuild"}
    old, version = index["ios"]["version"], release["version"]
    old_build = index["ios"]["build"]
    if tv_only:
        index["packages"] = [item for item in index["packages"] if is_tv_package(item["file"])]
    for item in index["packages"]:
        item["file"] = item["file"].replace(f"-{old}-", f"-{version}-")
        item["version"] = version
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
    if tv_only:
        index.pop("ios")
    else:
        index["ios"].update(version=version, build=str(release["iosBuild"]))
    (folder / "AKTUELL.json").write_text(json.dumps(index, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    if tv_only:
        return
    readme = (previous / "README.md").read_text(encoding="utf-8")
    before = previous.name[1:].replace("-Beta-", " Beta ")
    readme = readme.replace(before, release_title(release)).replace(f"-{old}-", f"-{version}-").replace(f"| {old} ", f"| {version} ").replace(f"Build {old_build}", f"Build {release['iosBuild']}")
    (folder / "README.md").write_text(readme, encoding="utf-8")


def publish(notes, *, tv_only=False):
    folder, release = stage(), read_release()
    if run("git", "status", "--porcelain", "--untracked-files=no", quiet=True):
        sys.exit("Erst alle Änderungen committen")
    version = release["version"]
    run("python", "scripts/webos_package.py", folder / "Dado-Player-LG-TV.ipk", folder / f"Dado-Player-Tizen-{version}-unsigned.wgt",
        "--legacy", folder / f"Dado-Player-Tizen5-{version}-unsigned.wgt", "--google", folder / "Dado-Player-Google-TV.apk")
    run("git", "push", "origin", "HEAD:main")
    options = ["--tv-only"] if tv_only else []
    print(run("python", "-u", "scripts/publish_release.py", notes, "--packages", folder, *options))
    print(run("npm", "run", "publish:update", "--", folder / "Tizen-Updates", cwd=CLIENT)[-400:])
    if release["channel"] == "stable" and not tv_only:
        publish_enigma2(notes)


def publish_enigma2(notes):
    """Receivers look for their own release tag, so the plugin needs a release beside the shared one."""
    release = read_release()
    version = enigma2_version(release)
    title = f'{next_release(release, stable=True)["version"]} Beta {release["enigma2Beta"]}' if "enigma2Beta" in release else version
    if release["channel"] != "stable":
        sys.exit("Das Enigma2-Plugin erscheint nur mit stabilen Versionen")
    folder = stage()
    run("python", "-m", "unittest", "discover", "-s", "tests", cwd=ROOT / "Enigma2")
    run("python", "build_packages.py", "--format", "ipk", "--out", folder, cwd=ROOT / "Enigma2")
    run("git", "push", "origin", "HEAD:main")
    run("gh", "release", "create", f"enigma2-v{version}", folder / f"enigma2-plugin-extensions-dadoplayer_{version}-r0_all.ipk",
        "--title", f"Enigma2-Plugin {title}", "--notes-file", notes, "--prerelease", "--latest=false",
        "--target", run("git", "rev-parse", "HEAD", quiet=True))


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    steps = {"bump": bump, "build": build, "build-ios": build_ios, "build-tv": build_tv_release,
             "prepare-tv": build_tv, "collect-tv": collect_tv, "collect": collect}
    if len(sys.argv) == 2 and sys.argv[1] in steps:
        steps[sys.argv[1]]()
    elif sys.argv[1:] == ["bump", "--store"]:
        bump(store=True)
    elif sys.argv[1:] == ["bump", "--play"]:
        bump(play=True)
    elif sys.argv[1:] == ["bump", "--enigma2"]:
        bump(enigma2=True)
    elif sys.argv[1:] == ["bump", "--stable"]:
        bump(stable=True)
    elif sys.argv[1:] == ["bump", "--minor"]:
        bump(minor=True)
    elif len(sys.argv) == 3 and sys.argv[1] in {"publish", "publish-tv"}:
        publish(Path(sys.argv[2]).resolve(), tv_only=(sys.argv[1] == "publish-tv"))
    elif len(sys.argv) == 3 and sys.argv[1] == "publish-enigma2":
        publish_enigma2(Path(sys.argv[2]).resolve())
    else:
        sys.exit(__doc__)
