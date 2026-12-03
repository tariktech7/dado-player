"""Generate the AltStore Classic source from the newest public iOS build."""
import hashlib
import io
import json
import os
import plistlib
import re
import sys
import zipfile
from pathlib import Path
from urllib.parse import quote
from urllib.request import Request, urlopen

REPO = "tariktech7/dado-player"
ASSET = "Dado-Player-unsigned.ipa"
BUNDLE = "com.tarik.dadoplayer"
ICON = f"https://raw.githubusercontent.com/{REPO}/main/assets/icon.png"


def fetch(url):
    request = Request(url, headers={"User-Agent": "Dado-AltStore-Source"})
    if url.startswith("https://api.github.com/") and (token := os.environ.get("GH_TOKEN")):
        request.add_unredirected_header("Authorization", f"Bearer {token}")
    with urlopen(request, timeout=120) as response:
        return response.read()


def source():
    releases = json.loads(fetch(f"https://api.github.com/repos/{REPO}/releases?per_page=100"))
    candidates = []
    for release in releases:
        if release["draft"] or not release["published_at"]:
            continue
        for asset in release["assets"]:
            label = re.fullmatch(r"ios-build-(\d+)", asset.get("label") or "")
            if asset["name"] == ASSET and asset["state"] == "uploaded" and label:
                candidates.append((int(label[1]), release["published_at"], release, asset))
    build, date, release, asset = max(candidates, key=lambda entry: (entry[0], entry[1]))
    url = f"https://github.com/{REPO}/releases/download/{quote(release['tag_name'], safe='')}/{ASSET}"
    ipa = fetch(url)
    sha256 = hashlib.sha256(ipa).hexdigest()
    if len(ipa) != asset["size"] or f"sha256:{sha256}" != asset["digest"]:
        raise ValueError("The published IPA does not match the GitHub asset metadata")
    with zipfile.ZipFile(io.BytesIO(ipa)) as archive:
        info, = [name for name in archive.namelist() if re.fullmatch(r"Payload/[^/]+\.app/Info\.plist", name)]
        metadata = plistlib.loads(archive.read(info))
    if metadata["CFBundleIdentifier"] != BUNDLE or metadata["CFBundleVersion"] != str(build):
        raise ValueError("The IPA bundle or build number does not match the release")
    return {
        "name": "Dado Player",
        "identifier": "com.tarik.dadoplayer.source",
        "iconURL": ICON,
        "apps": [{
            "name": "Dado Player",
            "bundleIdentifier": BUNDLE,
            "developerName": "Dado IT Solutions",
            "localizedDescription": "Player für eigene M3U-Playlists und Xtream-Codes.",
            "iconURL": ICON,
            "appPermissions": {
                "entitlements": [],
                "privacy": {key: value for key, value in metadata.items()
                            if key.startswith("NS") and key.endswith("UsageDescription")},
            },
            "versions": [{
                "version": metadata["CFBundleShortVersionString"],
                "buildVersion": str(build),
                "marketingVersion": release["name"],
                "date": date,
                "downloadURL": url,
                "size": len(ipa),
                "sha256": sha256,
                "minOSVersion": metadata["MinimumOSVersion"],
            }],
        }],
        "news": [],
    }


if __name__ == "__main__":
    Path(sys.argv[1]).write_text(json.dumps(source(), ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
