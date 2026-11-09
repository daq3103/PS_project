set -eu
docker run --rm --name codex_cache_browser --cpus=2 --memory=1g --network host -v "$PWD/qa-e2e:/source:ro" -v "$PWD/test-reports/codex-cache-artifacts:/artifacts" -e PW_TEST_SCREENSHOT_NO_FONTS_READY=1 pethome-cache-checks sh -c '
  apk add --no-cache chromium > /artifacts/browser-install.log 2>&1
  cp -r /source /tmp/qa
  cd /tmp/qa
  npm ci >> /artifacts/browser-install.log 2>&1
  cat > cache.config.ts <<"JS"
import { defineConfig } from "@playwright/test";
export default defineConfig({
  testDir: "./tests", workers: 1, timeout: 60000,
  reporter: [["list"], ["json", {outputFile: "/artifacts/frontend-browser.json"}]],
  use: {baseURL: "http://localhost", browserName: "chromium",
    launchOptions: {executablePath: "/usr/bin/chromium", args: ["--no-sandbox", "--disable-dev-shm-usage"]},
    storageState: {cookies: [], origins: [{origin: "http://localhost", localStorage: [{name: "petshop:analytics:optout", value: "1"}]}]},
    viewport: {width: 1440, height: 900}, locale: "vi-VN"},
  projects: [{name: "desktop"}], outputDir: "/artifacts/browser-results"
});
JS
  node <<"JS"
const fs=require("fs");
const p="tests/01-pages-responsive.spec.ts";
let s=fs.readFileSync(p,"utf8");
s=s.replace("      const status =", `      if (p.path === "/admin") await page.waitForURL(url => url.pathname === "/login");
      const status =`);
s=s.replace("fullPage: true,", `fullPage: true, animations: "disabled", `);
fs.writeFileSync(p,s);
JS
  npx playwright test tests/01-pages-responsive.spec.ts --config cache.config.ts
'
