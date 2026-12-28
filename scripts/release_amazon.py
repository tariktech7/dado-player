"""Prepare the Fire TV build in release.json for the Amazon Appstore.

    python scripts/release_amazon.py          build if the package is missing, check it, show the upload steps
    python scripts/release_amazon.py status   compare release.json with the packages on this computer
    python scripts/release_amazon.py build    test, build and start the APK on GitHub, sign and check it here
    python scripts/release_amazon.py check    check the finished APK again

Amazon does not publish the build number of the live app, only the Developer
Console shows it. The submission itself stays a deliberate step there.
"""
import hashlib
import json
import sys
import tempfile
import time
import zipfile
from pathlib import Path

from release_beta import CLIENT, ROOT, android_env, android_tools, read_release, run, sign_apk, verify_google_tv
from release_version import release_title

APP = "amzn1.devportal.mobileapp.41f194f662704451836051681b505e02"
CONSOLE = f"https://developer.amazon.com/apps-and-games/console/app/{APP}/release-tracks"
WORKFLOW = "google-tv.yml"
ARTIFACT = "dado-player-fire-tv-release-unsigned"
JOBS = {"amazon", "amazon-start"}
OUTPUT = ROOT / "Releases/Tests/Amazon"
KEY = "assets/AppstoreAuthenticationKey.pem"


def package():
    release = read_release()
    return OUTPUT / f"Dado-Player-Fire-TV-{release['version']}-{release['androidBuild']}.apk"


def reference():
    """The Fire TV package before this one. It carries the certificate and Amazon's public app key."""
    others = [path for path in OUTPUT.parent.glob("Amazon*/*.apk") if path != package()]
    if not others:
        sys.exit("Keine frühere Fire-TV-APK unter Releases/Tests/Amazon* gefunden")
    return max(others, key=lambda path: path.stat().st_mtime)


def public_key(apk):
    with zipfile.ZipFile(apk) as archive:
        if KEY not in archive.namelist():
            sys.exit(f"{apk.name} ist keine Amazon-Ausgabe, der App-Schlüssel fehlt")
        lines = archive.read(KEY).decode("ascii").split("\n")
    return "".join(line.strip() for line in lines if "-----" not in line)


def status():
    release, ready = read_release(), package().exists()
    print(f"Projekt: {release_title(release)}, Build {release['androidBuild']} |",
          "APK ist gebaut" if ready else "APK fehlt noch", f"| davor: {reference().name}")
    print("Welcher Build live oder in Prüfung ist, zeigt nur die Konsole:", CONSOLE)
    return ready


def gh(*arguments):
    return json.loads(run("gh", *arguments, quiet=True))


def find_run(sources):
    """A Fire TV run for the current sources that has not failed."""
    for item in gh("run", "list", "--workflow", WORKFLOW, "--event", "workflow_dispatch", "--limit", "20",
                   "--json", "databaseId,headSha,status,conclusion"):
        if item["headSha"] not in sources or item["conclusion"] not in ("", "success"):
            continue
        jobs = gh("run", "view", item["databaseId"], "--json", "jobs")["jobs"]
        if any(job["name"] == "amazon" and job["conclusion"] != "skipped" for job in jobs):
            return item["databaseId"]
    return None


def start_run(sources):
    branch = run("git", "branch", "--show-current", quiet=True)
    remote = run("git", "ls-remote", "origin", f"refs/heads/{branch}", quiet=True) if branch else ""
    if remote.split("\t")[0] not in sources:
        sys.exit("Erst den aktuellen Zweig pushen, GitHub baut den dortigen Stand")
    run("gh", "workflow", "run", WORKFLOW, "--ref", branch, "-f", f"amazon_public_key={public_key(reference())}", quiet=True)
    for _ in range(24):
        time.sleep(5)
        if found := find_run(sources):
            return found
    sys.exit("GitHub hat den Build nicht gestartet")


def wait_for(number):
    deadline = time.time() + 45 * 60
    while time.time() < deadline:
        state = gh("run", "view", number, "--json", "status,jobs,url")
        if state["status"] == "completed":
            passed = {job["name"] for job in state["jobs"] if job["conclusion"] == "success"}
            if not JOBS <= passed:
                sys.exit(f"GitHub: Build oder Starttest fehlgeschlagen, {state['url']}")
            print("ok Build und Start im Android-Emulator", state["url"], flush=True)
            return
        time.sleep(20)
    sys.exit("GitHub wird nicht fertig")


def build():
    if run("git", "status", "--porcelain", "--untracked-files=no", quiet=True):
        sys.exit("Erst alle Änderungen committen")
    # Later commits that only touch notes or scripts do not need a new package.
    built = run("git", "log", "-1", "--format=%H", "--", ".", ":!*.md", ":!scripts", quiet=True)
    sources = {built, *run("git", "rev-list", f"{built}..HEAD", quiet=True).split()}
    number = find_run(sources) or start_run(sources)
    print("GitHub baut in Lauf", number, flush=True)
    # The purchase tests run here while GitHub builds.
    run("npm", "run", "test:ui:amazon", cwd=CLIENT)
    wait_for(number)
    OUTPUT.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(prefix="dado-amazon-") as scratch:
        run("gh", "run", "download", number, "-n", ARTIFACT, "-D", scratch, quiet=True)
        unsigned = next(Path(scratch).glob("*.apk"))
        signed = Path(scratch) / "signed.apk"
        sign_apk(unsigned, signed, android_tools(), android_env())
        check(signed)
        package().write_bytes(signed.read_bytes())
    print(package())


def check(path=None):
    path, release = path or package(), read_release()
    if not path.exists():
        sys.exit("APK fehlt: zuerst python scripts/release_amazon.py build")
    verify_google_tv(path, reference(), release, android_tools(), android_env())
    if public_key(path) != public_key(reference()):
        sys.exit("APK enthält einen anderen Amazon-Schlüssel als die Vorversion")
    with zipfile.ZipFile(path) as archive:
        if archive.testzip():
            sys.exit("APK ist beschädigt")
        web = json.loads(archive.read("assets/tv/version.json"))
        script = archive.read("assets/tv/app.js").lower()
    if not web.get("amazonStore") or web["licenseTestBuild"] or web["update"]["build"] != release["tizenBuild"]:
        sys.exit("APK enthält nicht die aktuelle Amazon-Oberfläche")
    # Amazon rejected 1.0.1 because the app offered another way to pay.
    if b"dadopay" in script or b"paypal" in script:
        sys.exit("APK nennt einen anderen Zahlungsweg, Amazon lehnt das ab")
    print(f"ok Build {release['androidBuild']}, Zertifikat, Amazon-Schlüssel, kein fremder Zahlungsweg,",
          f"{path.stat().st_size} Byte, SHA-256 {hashlib.sha256(path.read_bytes()).hexdigest()}", flush=True)


def upload():
    print(f"""
Hochladen: {package()}
1. {CONSOLE}
   Steht dort noch eine Version in Prüfung, erst deren Freigabe abwarten.
2. „Add Upcoming Version“. Die Seite hält ihr Dateifeld verborgen, deshalb vor „Replace“ ausführen:
const c=HTMLInputElement.prototype.click; HTMLInputElement.prototype.click=function(){{if(this.type!=='file')return c.call(this); if(!this.isConnected){{this.id='dado-apk';document.body.appendChild(this)}}}}; 'ok'
3. „Replace“ anklicken und die APK mit file_upload in das Dateifeld geben (unter 10 MB, kein Server nötig).
4. Version Code {read_release()['androidBuild']} prüfen, Versionshinweise eintragen, Testhinweise unverändert lassen, dann „Submit for Review“.""")


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    steps = {"status": status, "build": build, "check": check}
    if len(sys.argv) == 1:
        if status():
            check()
        else:
            build()
        upload()
    elif len(sys.argv) == 2 and sys.argv[1] in steps:
        steps[sys.argv[1]]()
    else:
        sys.exit(__doc__)
