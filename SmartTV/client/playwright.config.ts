import { defineConfig } from "@playwright/test";
// DADO_UI_PORT keeps two working copies from testing against each other's server.
const port = Number(process.env.DADO_UI_PORT) || (process.env.DADO_AMAZON_STORE === "true" ? 18498 : 18497);
const baseURL = `http://127.0.0.1:${port}`;

export default defineConfig({
  testDir: "tests/ui",
  fullyParallel: false,
  workers: 1,
  timeout: 30000,
  use: {
    channel: process.env.DADO_BROWSER_CHANNEL || undefined,
    baseURL,
    viewport: { width: 1920, height: 1080 },
    headless: true,
  },
  webServer: {
    command: "npm run serve",
    url: baseURL,
    env: {PORT:String(port)},
    reuseExistingServer: !process.env.CI,
  },
  reporter: "list",
});
