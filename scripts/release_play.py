"""Prepare the Android app for Google Play.

    python scripts/release_play.py [TAG]          fetch the bundle if it is missing, check it, serve it
    python scripts/release_play.py status [TAG]   compare the public Play Store version with the project
    python scripts/release_play.py build [TAG]    fetch the bundle from GitHub, sign and check it
    python scripts/release_play.py check [TAG]    check the finished bundle again
    python scripts/release_play.py serve [TAG]    offer the finished bundle to the Play Console page

TAG is a published version such as v1.0.6. Without it the current commit counts.
GitHub builds the bundle for every pushed release and starts it on emulators.
The upload key stays on this computer. Submitting stays a deliberate step in the Play Console.
"""
import hashlib
import json
import re
import subprocess
import sys
import tempfile
import time
import zipfile
from pathlib import Path
from urllib.request import urlopen

from check_play_bundle import check_bundle
from fetch_play_libs import inventory
from release_beta import ROOT, SDK, run
from release_store import offer
from release_version import release_title

APP = "com.tarik.dadoplayer"
STORE = f"https://play.google.com/store/apps/details?id={APP}&hl=de&gl=DE"
CONSOLE = "https://play.google.com/console/u/1/developers/5111707132189413923/app/4972382851253453923/tracks/production"
WORKFLOW = "android-apk.yml"
ARTIFACT = "dado-player-google-play-aab"
JOBS = {"Build Debug APK", "Capture the Android phone app (arm64-v8a)", "Capture the Android phone app (armeabi-v7a)"}
PLAY = ROOT / "Releases/Tests/Play"
CERTIFICATE = ROOT / "android/app/dadoplayer-release.x509.pem"
SOURCE = (".", ":!*.md", ":!scripts", ":!website")


def at(ref, path):
    return json.loads(run("git", "show", f"{ref}:{path}", quiet=True))


def package(ref):
    release = at(ref, "release.json")
    name = f"{release['version']}-{release['androidBuild']}"
    return PLAY / name / f"Dado-Player-Play-{name}.aab"


def java(tool, *arguments):
    folder = next((SDK / "jdk-full").glob("*/bin"), None)
    if not folder:
        sys.exit(f"Vollständiges JDK fehlt unter {SDK / 'jdk-full'}")
    return run(folder / f"{tool}.exe", "-J-Duser.language=en", *arguments, quiet=True)


def fingerprint(*source):
    return re.search(r"SHA256: ([0-9A-F:]+)", java("keytool", "-printcert", *source))[1]


def status(ref):
    with urlopen(STORE, timeout=60) as response:
        live = re.search(r'\[\[\["(\d+(?:\.\d+)+)"', response.read().decode("utf-8"))
    release = at(ref, "release.json")
    print(f"Play Store: {live[1] if live else 'unbekannt'} | {ref}: {release_title(release)}, Build {release['androidBuild']} |",
          "Paket ist fertig" if package(ref).exists() else "Paket fehlt noch")
    print("Buildnummer und laufende Prüfung zeigt nur die Play Console:", CONSOLE)


def gh(*arguments):
    return json.loads(run("gh", *arguments, quiet=True))


def same_app(ref, commit):
    """Commits that only touch notes or scripts do not need a new package."""
    return subprocess.run(["git", "diff", "--quiet", ref, commit, "--", *SOURCE], cwd=ROOT, capture_output=True).returncode == 0


def find_run(ref):
    """The run that built this app and started it on both emulators. Only main and manual runs start emulators."""
    for item in gh("run", "list", "--workflow", WORKFLOW, "--limit", "60",
                   "--json", "databaseId,headBranch,headSha,event,conclusion"):
        if ((item["headBranch"] == "main" and item["event"] == "push" or item["event"] == "workflow_dispatch")
                and item["conclusion"] in ("", "success") and same_app(ref, item["headSha"])):
            return item["databaseId"]
    return None


def start_run(ref):
    target = run("git", "branch", "--show-current", quiet=True) if ref == "HEAD" else ref
    remote = run("git", "ls-remote", "origin", target, quiet=True) if target else ""
    if not remote or not same_app(ref, remote.split()[0]):
        sys.exit("Erst den aktuellen Zweig pushen, GitHub baut den dortigen Stand")
    run("gh", "workflow", "run", WORKFLOW, "--ref", target, quiet=True)
    for _ in range(24):
        time.sleep(5)
        if found := find_run(ref):
            return found
    sys.exit("GitHub hat den Build nicht gestartet")


def wait_for(number):
    deadline = time.time() + 75 * 60
    while time.time() < deadline:
        state = gh("run", "view", number, "--json", "status,jobs,url")
        if state["status"] == "completed":
            missing = JOBS - {job["name"] for job in state["jobs"] if job["conclusion"] == "success"}
            if missing:
                sys.exit(f"GitHub: nicht bestanden: {', '.join(sorted(missing))}, {state['url']}")
            print("ok Build und Start im Android-Emulator, 64 und 32 Bit", state["url"], flush=True)
            return
        time.sleep(20)
    sys.exit("GitHub wird nicht fertig")


def build(ref):
    if ref == "HEAD" and run("git", "status", "--porcelain", "--untracked-files=no", quiet=True):
        sys.exit("Erst alle Änderungen committen")
    number = find_run(ref) or start_run(ref)
    print("GitHub-Lauf", number, flush=True)
    wait_for(number)
    signing, target = PLAY / "signing", package(ref)
    with tempfile.TemporaryDirectory(prefix="dado-play-") as scratch:
        run("gh", "run", "download", number, "-n", ARTIFACT, "-D", scratch, quiet=True)
        unsigned = next(Path(scratch).glob("*.aab"))
        signed = Path(scratch) / "signed.aab"
        java("jarsigner", "-keystore", signing / "upload.p12", "-storetype", "PKCS12",
             "-storepass:file", signing / "upload-store.pass", "-sigalg", "SHA256withRSA", "-digestalg", "SHA-256",
             "-signedjar", signed, unsigned, "upload")
        check(ref, signed)
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_bytes(signed.read_bytes())
    print(target)


def attribute(manifest, name):
    """A value from the bundle's protobuf manifest: field 2 is the name, field 3 the value."""
    name = name.encode()
    found = re.search(b"\x12" + bytes([len(name)]) + re.escape(name) + b"\x1a(.)", manifest, re.S)
    return manifest[found.end():found.end() + found[1][0]].decode() if found else None


def check(ref, path=None):
    path, release = path or package(ref), at(ref, "release.json")
    if not path.exists():
        sys.exit("Paket fehlt: zuerst python scripts/release_play.py build")
    with zipfile.ZipFile(path) as archive:
        if archive.testzip():
            sys.exit("Paket ist beschädigt")
        manifest = archive.read("base/manifest/AndroidManifest.xml")
    found = tuple(attribute(manifest, name) for name in ("package", "versionCode", "versionName"))
    if found != (APP, str(release["androidBuild"]), release["version"]):
        sys.exit(f"Unerwartete Kennung: {found}")
    if attribute(manifest, "debuggable") == "true":
        sys.exit("Paket erlaubt Debug-Zugriff")
    # Google Play sells and updates the app itself.
    if b"com.android.vending.BILLING" not in manifest or b"REQUEST_INSTALL_PACKAGES" in manifest:
        sys.exit("Paket ist nicht die Ausgabe für Google Play")
    try:
        check_bundle(path, inventory(at(ref, "android/app/play-libs.json")))
    except ValueError as error:
        sys.exit(f"Native Bibliotheken: {error}")
    if "jar verified." not in java("jarsigner", "-verify", path):
        sys.exit("Signatur ist ungültig")
    if fingerprint("-jarfile", path) != fingerprint("-file", CERTIFICATE):
        sys.exit("Paket ist nicht mit dem Upload-Schlüssel signiert")
    print(f"ok Build {found[1]} ({found[2]}), Google-Kauf, 64 und 32 Bit, Upload-Schlüssel,",
          f"{path.stat().st_size} Byte, SHA-256 {hashlib.sha256(path.read_bytes()).hexdigest()}", flush=True)


def serve(ref):
    path = package(ref)
    if not path.exists():
        sys.exit("Paket fehlt: zuerst python scripts/release_play.py build")
    release = at(ref, "release.json")
    print(f"""Play Console: {CONSOLE}
1. „Neuen Release erstellen“ und einige Sekunden warten, vorher gibt es kein Dateifeld. Dann das JavaScript unten ausführen.
2. Nach gut einer Minute erscheint der Name „{release['androidBuild']} ({release['version']})“ von selbst, erst dann geht „Weiter“.
3. Versionshinweise in ein Feld, je Sprache ein Block <en-US>…</en-US> und <de-DE>…</de-DE>. Die Warnung zu Debug-Symbolen blockiert nicht.
4. „Speichern“, dann unter „Veröffentlichungen – Übersicht“ die Änderung zur Überprüfung einreichen.
5. Nach Googles Freigabe erscheint das Update von selbst, die verwaltete Veröffentlichung ist seit 01.01.2027 aus.
""")
    offer(path, "https://play.google.com", 'input[type=file][accept=".aab"]')


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    steps = {"status": status, "build": build, "check": check, "serve": serve}
    words = sys.argv[1:]
    step = steps[words.pop(0)] if words and words[0] in steps else None
    if len(words) > 1 or any(not re.fullmatch(r"v\d[\w.-]*", word) for word in words):
        sys.exit(__doc__)
    ref = words[0] if words else "HEAD"
    if step:
        step(ref)
    else:
        status(ref)
        if package(ref).exists():
            check(ref)
        else:
            build(ref)
        serve(ref)
