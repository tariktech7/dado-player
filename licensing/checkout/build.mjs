import { cp, mkdir, unlink, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { brandCss } from "../../shared/brand.mjs";

const here = path => fileURLToPath(new URL(path, import.meta.url));
await mkdir(here("./dist"), { recursive: true });
await unlink(here("./dist/admin.html")).catch(error => {
  if (error.code !== "ENOENT") throw error;
});
await cp(here("./public"), here("./dist"), { recursive: true });
await cp(here("../../assets/d7.svg"), here("./dist/d7.svg"));
await writeFile(here("./dist/brand.css"), brandCss);
await build({
  entryPoints: [here("./worker.mjs")],
  outfile: here("./dist/_worker.js"),
  bundle: true,
  format: "esm",
  target: "es2022",
});
