import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "@playwright/test";

const here = dirname(fileURLToPath(import.meta.url));
const fixture = (name: string) => resolve(here, "fixtures", name);
const cameraArgs = (name: string) => [
  "--use-fake-device-for-media-stream",
  "--use-fake-ui-for-media-stream",
  `--use-file-for-fake-video-capture=${fixture(name)}`,
  "--autoplay-policy=no-user-gesture-required",
];

export default defineConfig({
  testDir: "./tests",
  workers: 1,
  timeout: 90_000,
  expect: { timeout: 45_000 },
  reporter: [["list"]],
  use: {
    baseURL: "http://127.0.0.1:4173",
    browserName: "chromium",
    headless: true,
    permissions: ["camera"],
    viewport: { width: 900, height: 700 },
  },
  projects: [
    {
      name: "normal",
      metadata: { variant: "normal", expected: process.env.QR_URL ?? "http://localhost:8092/b/7K3M9QX2AB" },
      use: { launchOptions: { args: cameraArgs("qr.mjpeg") } },
    },
    {
      name: "dim",
      metadata: { variant: "dim", expected: process.env.QR_URL ?? "http://localhost:8092/b/7K3M9QX2AB" },
      use: { launchOptions: { args: cameraArgs("qr-dim.mjpeg") } },
    },
  ],
  webServer: {
    command: "npm run preview",
    url: "http://127.0.0.1:4173",
    reuseExistingServer: false,
    timeout: 60_000,
  },
});
