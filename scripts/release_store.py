"""Bring the Microsoft Store up to the build in release.json.

    python scripts/release_store.py          compare, and if the Store is behind: test, build, check, serve
    python scripts/release_store.py status   compare the public Store version with release.json
    python scripts/release_store.py build    test, build and check the MSIX
    python scripts/release_store.py serve    offer the finished MSIX to the Partner Center page

serve prints the JavaScript for the package page. The file goes straight from
this computer into the upload field, then the server stops. The submission
itself stays a deliberate step in Partner Center.
"""
import hashlib
import http.server
import json
import os
import re
import subprocess
import sys
import tempfile
import threading
import zipfile
from pathlib import Path
from urllib.request import urlopen

from release_beta import ROOT, read_release, run
from release_version import release_title

PRODUCT = "9MTC7Z11S75B"
CATALOG = f"https://displaycatalog.mp.microsoft.com/v7.0/products/{PRODUCT}?market=DE&languages=de-DE&fieldsTemplate=Details"
OVERVIEW = f"https://partner.microsoft.com/de-DE/dashboard/products/{PRODUCT}/overview"
OUTPUT = ROOT / "Releases/Tests/Dado-Store"
TARGET = ROOT / "target/store-release"
SDK_BIN = Path("C:/Program Files (x86)/Windows Kits/10/bin")
PORT = 18778
FEATURE = ("--locked", "--features", "windows-store")


def wanted():
    release = read_release()
    major, minor, _patch = release["version"].split(".")
    return f"{major}.{minor}.{release['windowsBuild']}.0"


def package():
    return OUTPUT / f"Dado-Player-{wanted()}-x64.msix"


def numbers(version):
    return tuple(map(int, version.split(".")))


def published():
    with urlopen(CATALOG, timeout=60) as response:
        product = json.load(response)["Product"]
    names = [item["PackageFullName"] for sku in product["DisplaySkuAvailabilities"]
             for item in sku["Sku"]["Properties"].get("Packages", [])]
    return max((name.split("_")[1] for name in names), key=numbers)


def status():
    live, local = published(), wanted()
    behind = numbers(live) < numbers(local)
    print(f"Store: {live} | Projekt: {local} ({release_title(read_release())}) |",
          "Store ist veraltet" if behind else "Store ist aktuell")
    print("Eine laufende Zertifizierung zeigt nur das Partner Center:", OVERVIEW)
    return behind


def build():
    if run("git", "status", "--porcelain", "--untracked-files=no", quiet=True):
        sys.exit("Erst alle Änderungen committen")
    # Separate target folders let the tests and the release build run side by side.
    env = {key: value for key, value in os.environ.items() if key != "CARGO_TARGET_DIR"}
    env["CARGO_BUILD_JOBS"] = "4"
    OUTPUT.mkdir(parents=True, exist_ok=True)
    jobs = {}
    for name, command in {
        "test": ("cargo", "test", "--all-targets", *FEATURE),
        "build": ("cargo", "build", "--release", "--bin", "Dado-Player", *FEATURE, "--target-dir", TARGET),
    }.items():
        log = OUTPUT / f"store-{name}.log"
        with log.open("wb") as output:
            jobs[name] = subprocess.Popen(command, cwd=ROOT, env=env, stdout=output, stderr=subprocess.STDOUT), log
    failed = [name for name, (process, _log) in jobs.items() if process.wait()]
    for name in failed:
        print(jobs[name][1].read_text(encoding="utf-8", errors="replace")[-3000:])
    if failed:
        sys.exit(f"Fehlgeschlagen: {', '.join(failed)}")
    passed = sum(map(int, re.findall(r"test result: ok\. (\d+) passed", jobs["test"][1].read_text(encoding="utf-8", errors="replace"))))
    print(f"ok {passed} Tests", flush=True)
    makeappx = max(SDK_BIN.glob("*/x64/makeappx.exe"))
    run(sys.executable, "packaging/build_store_msix.py", "--executable", TARGET / "release/Dado-Player.exe",
        "--makeappx", makeappx, "--output", OUTPUT)
    check()


def check():
    path, title = package(), release_title(read_release())
    with zipfile.ZipFile(path) as archive:
        if archive.testzip():
            sys.exit("MSIX ist beschädigt")
        manifest = archive.read("AppxManifest.xml").decode("utf-8")
        if f'Version="{wanted()}"' not in manifest or title.encode() not in archive.read("Dado-Player.exe"):
            sys.exit("MSIX enthält eine andere Version")
        entries = len(archive.namelist())
        start(archive)
    print(f"{path}\n{entries} Dateien, {path.stat().st_size} Byte, SHA-256 {hashlib.sha256(path.read_bytes()).hexdigest()}")


def start(archive):
    """The unpacked app must open its window and close again."""
    with tempfile.TemporaryDirectory(prefix="dado-store-", ignore_cleanup_errors=True) as folder:
        archive.extractall(folder)
        # The window belongs to a child process, so look at everything started from this folder.
        script = """
function Get-Test { @(Get-Process Dado-Player* | Where-Object { $_.Path -like "$env:DADO_CHECK*" }) }
[void](Start-Process (Join-Path $env:DADO_CHECK 'Dado-Player.exe') -PassThru)
$end = (Get-Date).AddSeconds(40)
do { Start-Sleep -Milliseconds 300; $app = Get-Test | Where-Object MainWindowTitle -eq 'Dado-Player' } until ($app -or (Get-Date) -gt $end)
$ok = $false
if ($app) { Start-Sleep 3; $app.Refresh(); $ok = $app.CloseMainWindow() -and $app.WaitForExit(10000) }
else { 'Kein Fenster: ' + (Get-Test | ForEach-Object { "$($_.Id) $($_.MainWindowHandle) [$($_.MainWindowTitle)]" }) }
Start-Sleep 1
Get-Test | Stop-Process -Force
if (-not $ok) { exit 1 }
"""
        result = subprocess.run(["powershell", "-NoProfile", "-Command", script], env={**os.environ, "DADO_CHECK": str(Path(folder).resolve())})
        if result.returncode:
            sys.exit("Die Store-App öffnet oder schließt ihr Fenster nicht")
        print("ok Fenster öffnet und schließt", flush=True)


def serve():
    path = package()
    if not path.exists():
        sys.exit("Paket fehlt: zuerst python scripts/release_store.py build")
    print("Partner Center:", OVERVIEW)
    offer(path, "https://partner.microsoft.com", "input[type=file]")


def offer(path, origin, field):
    """Hand the file once to the upload field of a page on origin, then stop."""

    class Handler(http.server.BaseHTTPRequestHandler):
        def reply(self, code, size=0):
            self.send_response(code)
            self.send_header("Access-Control-Allow-Origin", origin)
            self.send_header("Access-Control-Allow-Private-Network", "true")
            self.send_header("Content-Length", str(size))
            self.end_headers()

        def do_OPTIONS(self):
            self.reply(204)

        def do_GET(self):
            if self.path != "/package":
                return self.reply(404)
            data = path.read_bytes()
            self.reply(200, len(data))
            self.wfile.write(data)
            print("Paket an den Browser übergeben", flush=True)
            threading.Thread(target=self.server.shutdown).start()

        def log_message(self, *args):
            pass

    server = http.server.ThreadingHTTPServer(("127.0.0.1", PORT), Handler)
    timer = threading.Timer(30 * 60, server.shutdown)
    timer.daemon = True
    timer.start()
    print(f"""Auf der Paketseite ausführen:
const blob=await new Promise((ok,no)=>{{const x=new XMLHttpRequest();x.open('GET','http://127.0.0.1:{PORT}/package');x.responseType='blob';x.onload=()=>ok(x.response);x.onerror=()=>no(Error('xhr'));x.send()}}); let input=null; const walk=r=>{{for(const e of r.querySelectorAll('*')){{if(e.shadowRoot)walk(e.shadowRoot);if(!input&&e.matches('{field}'))input=e}}}}; walk(document); if(!input) throw Error('kein Feld'); const dt=new DataTransfer(); dt.items.add(new File([blob],'{path.name}',{{type:'application/octet-stream'}})); input.files=dt.files; input.dispatchEvent(new Event('change',{{bubbles:true}})); blob.size""", flush=True)
    server.serve_forever()


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    steps = {"status": status, "build": build, "check": check, "serve": serve}
    if len(sys.argv) == 1:
        if status():
            if not package().exists():
                build()
            serve()
    elif len(sys.argv) == 2 and sys.argv[1] in steps:
        steps[sys.argv[1]]()
    else:
        sys.exit(__doc__)
