"""Synchronize or check product version metadata without changing app identities."""
import argparse
import json
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def public_version(release):
    version = release["version"]
    if not re.fullmatch(r"\d+\.\d+\.\d+", version):
        raise ValueError("Invalid base product version")
    if "revision" not in release:
        return version
    revision = release["revision"]
    if release["channel"] != "stable" or type(revision) is not int or not 1 <= revision <= 9:
        raise ValueError("A stable revision requires an integer between 1 and 9")
    return f"{version}.{revision}"


def enigma2_version(release):
    """The plugin may run ahead with betas of the next version. Zeros before the last number count them."""
    beta = release.get("enigma2Beta", 0)
    if not beta:
        return public_version(release)
    major, minor, patch = release["version"].split(".")
    return f"{major}.{minor}.{'0' * beta}{int(patch) + 1}"


def github_release_tag(release):
    tag = f"v{public_version(release)}"
    if release["channel"] == "stable":
        return tag
    beta = release.get("betaNumber")
    if release["channel"] != "beta" or type(beta) is not int or beta < 1:
        raise ValueError("A beta requires a positive betaNumber")
    return f"{tag}-beta" if beta == 1 else f"{tag}-beta.{beta}"


def release_title(release):
    number = public_version(release)
    return f'{number} Beta {release["betaNumber"]}' if release["channel"] == "beta" else number


def updates():
    release = json.loads((ROOT / "release.json").read_text(encoding="utf-8"))
    version = release["version"]
    number = public_version(release)
    tag = github_release_tag(release)
    for key in ("androidBuild", "iosBuild", "windowsBuild", "tizenBuild"):
        if not isinstance(release[key], int) or release[key] <= 0:
            raise ValueError(f"Invalid {key}")
    result = {}
    readme = ROOT / "README.md"
    label = release_title(release)
    download_line = (
        "Aktuelle TV-Pakete für Samsung Tizen, Google TV und LG webOS: "
        f"[**{label}**](https://github.com/tariktech7/dado-player/releases/tag/{tag})."
    )
    result[readme], count = re.subn(
        r"(?m)^(?:Gemeinsamer Download für Windows, Android, iOS, Samsung Tizen(?: und Google TV|, Google TV und LG webOS)|Aktuelle TV-Pakete für Samsung Tizen, Google TV und LG webOS):.*$",
        download_line,
        readme.read_text(encoding="utf-8"),
    )
    if count != 1:
        raise ValueError("Expected exactly one shared download link in README.md")
    # TV-only betas leave the regular desktop and mobile downloads available.
    packages = "https://github.com/tariktech7/dado-player/releases/download/"
    tv_assets = r"Dado-Player-(?:Google-TV\.apk|LG-TV\.ipk|Tizen5?-[\d.]+-unsigned\.wgt)"
    result[readme] = re.sub(rf"{re.escape(packages)}[^/]+/(?={tv_assets})", f"{packages}{tag}/", result[readme])
    native_assets = r"Dado-Player(?:\.exe|-arm64-debug\.apk|-unsigned\.ipa)"
    stable_packages = "https://github.com/tariktech7/dado-player/releases/latest/download/"
    result[readme] = re.sub(rf"{re.escape(packages)}[^/]+/(?={native_assets})", stable_packages, result[readme])
    result[readme] = re.sub(
        r"(Dado-Player-Tizen5?-)[\d.]+(-unsigned\.wgt)", rf"\g<1>{number}\g<2>", result[readme]
    )
    cargo = ROOT / "Cargo.toml"
    result[cargo] = re.sub(r'(?m)^version = "[^"]+"', f'version = "{version}"', cargo.read_text(encoding="utf-8"), count=1)
    lock = ROOT / "Cargo.lock"
    result[lock] = re.sub(
        r'(?m)(^name = "dado-player"\nversion = ")[^"]+',
        lambda match: match[1] + version,
        lock.read_text(encoding="utf-8"),
        count=1,
    )
    result[ROOT / "windows/VERSION"] = number + "\n"
    for name in ("package.json", "package-lock.json"):
        file = ROOT / "SmartTV/client" / name
        value = json.loads(file.read_text(encoding="utf-8"))
        value["version"] = version
        if "packages" in value:
            value["packages"][""]["version"] = version
        else:
            value["releaseVersion"] = number
        result[file] = json.dumps(value, indent=2) + "\n"
    gradle = ROOT / "android/app/build.gradle"
    text = re.sub(r'versionName "[^"]+"', f'versionName "{number}"', gradle.read_text(encoding="utf-8"))
    result[gradle] = re.sub(r"versionCode \d+", f'versionCode {release["androidBuild"]}', text)
    plugin = ROOT / "Enigma2/plugin/usr/lib/enigma2/python/Plugins/Extensions/DadoPlayer/__init__.py"
    result[plugin] = re.sub(r'__version__ = "[^"]+"', f'__version__ = "{enigma2_version(release)}"', plugin.read_text(encoding="utf-8"))
    plist = ROOT / "ios/Info.plist"
    text = plist.read_text(encoding="utf-8")
    for key, value in (("CFBundleShortVersionString", version), ("CFBundleVersion", str(release["iosBuild"]))):
        text = re.sub(rf'(<key>{key}</key>\s*<string>)[^<]+', lambda m: m[1] + value, text)
    result[plist] = text
    policy = json.loads((ROOT / "shared/product-policy.json").read_text(encoding="utf-8"))
    result[ROOT / "src/release_info.rs"] = (
        "// Generated by scripts/release_version.py from release.json.\n"
        f'pub const VERSION: &str = "{number}";\n'
        f'pub const RELEASE_NAME: &str = "{label}";\n'
        f'pub const ANDROID_BUILD: u32 = {release["androidBuild"]};\n'
        f'pub const IOS_BUILD: u32 = {release["iosBuild"]};\n'
        f'pub const WINDOWS_BUILD: u32 = {release["windowsBuild"]};\n'
        f'pub const RESUME_MINIMUM_SECONDS: u64 = {policy["resumeMinimumSeconds"]};\n'
        f'pub const RESUME_END_MARGIN_SECONDS: u64 = {policy["resumeEndMarginSeconds"]};\n'
        f'pub const SEEK_STEP_SECONDS: f64 = {policy["seekStepSeconds"]:.1f};\n'
        f'pub const CONTROLS_HIDE_SECONDS: f64 = {policy["controlsHideMs"] / 1000:.1f};\n'
        f'pub const HISTORY_LIMIT: usize = {policy["historyLimit"]};\n'
        f'pub const LIVE_STALL_MS: u64 = {policy["liveStallMs"]};\n'
        f'pub const AUTOPLAY_LAST: bool = {str(policy["autoplayLast"]).lower()};\n'
    )
    return result


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--check", action="store_true")
    parser.add_argument("--tag", action="store_true")
    args = parser.parse_args()
    if args.tag:
        print(github_release_tag(json.loads((ROOT / "release.json").read_text(encoding="utf-8"))))
        return
    changed = []
    for file, desired in updates().items():
        actual = file.read_text(encoding="utf-8") if file.exists() else None
        if actual != desired:
            changed.append(str(file.relative_to(ROOT)))
            if not args.check:
                file.write_text(desired, encoding="utf-8")
    if args.check and changed:
        raise SystemExit("Version metadata differs: " + ", ".join(changed) + ". Run python scripts/release_version.py")
    print("Product version metadata consistent" if args.check else "Synchronized: " + ", ".join(changed))


if __name__ == "__main__":
    main()
