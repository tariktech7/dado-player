import { copyFile, cp, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const directory = fileURLToPath(new URL(".", import.meta.url));
const root = resolve(directory, "../..");
const dist = resolve(directory, "../client/dist");
const delivery = process.env.DADO_PACKAGE_DIR
  ? resolve(process.env.DADO_PACKAGE_DIR)
  : join(root, "Releases");
const release = JSON.parse(await readFile(join(root, "release.json"), "utf8"));
const client = JSON.parse(await readFile(join(dist, "version.json"), "utf8"));
if (client.licenseTestBuild || client.update.variant !== "modern" ||
    client.update.build !== release.tizenBuild || client.version !== release.version) {
  throw new Error("Build the current production TV client with the modern profile first.");
}

const appId = "com.tarik.dadoplayer.lg";
const stage = await mkdtemp(join(tmpdir(), "dado-webos-package-"));
try {
  const app = join(stage, "app");
  await mkdir(app);
  for (const filename of await readdir(dist)) {
    if (/^(app\.(js|css)|index\.html|boot\.js|version\.json|icon\.png|d7(-dark)?\.svg|test-video\.mp4|fonts|.+LICENSE\.(md|txt))$/.test(filename)) {
      await cp(join(dist, filename), join(app, filename), { recursive: true });
    }
  }
  for (const filename of ["icon-80.png", "icon-130.png"]) {
    await copyFile(join(directory, filename), join(app, filename));
  }
  await writeFile(join(app, "appinfo.json"), JSON.stringify({
    id: appId,
    version: release.version,
    vendor: "Dado IT Solutions",
    type: "web",
    main: "index.html",
    title: "Dado Player",
    icon: "icon-80.png",
    largeIcon: "icon-130.png",
    resolution: "1920x1080",
    disableBackHistoryAPI: true,
    requiredACG: [],
  }, null, 2) + "\n");
  const packager = join(directory, "node_modules/@webos-tools/cli/bin/ares-package.js");
  execFileSync(process.execPath, [packager, "--no-minify", "--outdir", stage, app], { stdio: "inherit" });
  const ipk = join(stage, `${appId}_${release.version}_all.ipk`);
  await mkdir(delivery, { recursive: true });
  const output = join(delivery, "Dado-Player-LG-TV.ipk");
  await copyFile(ipk, output);
  console.log(output);
} finally {
  await rm(stage, { recursive: true, force: true });
}
