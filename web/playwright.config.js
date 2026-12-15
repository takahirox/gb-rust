import { defineConfig } from "@playwright/test";
const baseURL = "http://127.0.0.1:49823/gb-rust/";
export default defineConfig({
  testDir: "test",
  workers: 1,
  timeout: 45000,
  use: {
    baseURL,
    viewport: { width: 1280, height: 800 },
    screenshot: "only-on-failure",
  },
  webServer: {
    command: "node server.js",
    env: { PORT: "49823" },
    url: baseURL,
  },
});
