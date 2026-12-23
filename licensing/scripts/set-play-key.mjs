// Moves the Google Play service account key from Downloads into the Worker secrets.
// Run it yourself: node scripts/set-play-key.mjs. The key is never printed.
import { spawnSync } from "node:child_process";
import { readdirSync, readFileSync, statSync, unlinkSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { importPKCS8, SignJWT } from "jose";

const project = "dado-player-kauf";
const tokenEndpoint = "https://oauth2.googleapis.com/token";
const stop = (message) => { console.error(message); process.exit(1); };

const folder = process.argv[2] || join(homedir(), "Downloads");
const file = readdirSync(folder)
  .filter(name => name.startsWith(`${project}-`) && name.endsWith(".json"))
  .map(name => join(folder, name))
  .sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs)[0];
if (!file) stop(`Keine Schlüsseldatei ${project}-*.json in ${folder} gefunden.`);

const account = JSON.parse(readFileSync(file, "utf8"));
if (account.type !== "service_account" || account.project_id !== project) stop("Falsche Schlüsseldatei.");

// Check the key and its Play permission before storing anything.
const now = Math.floor(Date.now() / 1000);
const assertion = await new SignJWT({ scope: "https://www.googleapis.com/auth/androidpublisher" })
  .setProtectedHeader({ alg: "RS256" }).setIssuer(account.client_email).setAudience(tokenEndpoint)
  .setIssuedAt(now).setExpirationTime(now + 600).sign(await importPKCS8(account.private_key, "RS256"));
const login = await fetch(tokenEndpoint, {
  method: "POST",
  body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion }),
});
if (!login.ok) stop(`Google lehnt den Schlüssel ab (${login.status}).`);
const { access_token } = await login.json();
const probe = await fetch("https://androidpublisher.googleapis.com/androidpublisher/v3/applications/" +
  "com.tarik.dadoplayer/purchases/productsv2/tokens/not-a-real-token", { headers: { Authorization: `Bearer ${access_token}` } });
if (![400, 404, 410].includes(probe.status)) {
  stop(`Play verweigert den Zugriff noch (${probe.status}). Neue Rechte brauchen manchmal bis zu einem Tag.`);
}
console.log("Google akzeptiert den Schlüssel.");

for (const [name, value] of [
  ["GOOGLE_PLAY_SERVICE_ACCOUNT_EMAIL", account.client_email],
  ["GOOGLE_PLAY_SERVICE_ACCOUNT_KEY", account.private_key],
]) {
  const result = spawnSync(`npx wrangler secret put ${name}`, { input: value, shell: true, stdio: ["pipe", "inherit", "inherit"] });
  if (result.status !== 0) stop(`${name} konnte nicht gespeichert werden. Die Datei bleibt liegen.`);
}
unlinkSync(file);
console.log("Fertig: Schlüssel gespeichert, Datei aus Downloads gelöscht.");
