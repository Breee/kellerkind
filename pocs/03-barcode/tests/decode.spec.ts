import { expect, test } from "@playwright/test";

const expected = () => String(test.info().project.metadata?.expected);

test("decodes EAN-13 from a fake camera; wasm stays on the app origin", async ({ page }) => {
  const variant = test.info().project.metadata?.variant;
  const requests: string[] = [];
  page.on("request", (request) => requests.push(request.url()));

  await page.goto("/");
  await page.evaluate(() => window.__poc!.ready);
  console.log(`[${variant}] wasm ready: ${await page.evaluate(() => window.__poc!.wasmUrl)}`);

  await expect(page.locator("#result")).toHaveText(expected(), { timeout: 45_000 });
  console.log(`[${variant}] RESULT=${await page.locator("#result").textContent()}`);
  console.log(`[${variant}] STATUS=${await page.locator("#status").textContent()}`);

  const external = requests.filter(
    (url) =>
      !url.startsWith("http://127.0.0.1:4173/") &&
      !url.startsWith("data:") &&
      !url.startsWith("blob:"),
  );
  const wasmRequests = requests.filter((url) => url.endsWith(".wasm"));
  console.log(`[${variant}] wasm requests: ${JSON.stringify(wasmRequests)}`);
  console.log(`[${variant}] external requests: ${JSON.stringify(external)}`);
  expect(external).toEqual([]);
  expect(wasmRequests.length).toBeGreaterThan(0);
  expect(wasmRequests.every((url) => url.startsWith("http://127.0.0.1:4173/"))).toBe(true);
});

test("decodes EAN-13 with the browser context offline", async ({ page, context }) => {
  if (test.info().project.name === "dim") {
    test.skip(true, "offline proof is run once with the normal fixture");
  }
  await page.goto("/");
  // Prime the app + local wasm while online; after this the decoder is pure compute.
  await page.evaluate(() => window.__poc!.ready);
  await context.setOffline(true);
  console.log("[offline] context.setOffline(true) applied");

  await page.locator("#clear").click();
  await expect(page.locator("#result")).toHaveText(expected(), { timeout: 45_000 });
  console.log(`[offline] RESULT=${await page.locator("#result").textContent()}`);
  console.log(`[offline] STATUS=${await page.locator("#status").textContent()}`);
  await context.setOffline(false);
});

test("manual text fallback writes the typed code to #result", async ({ page }) => {
  await page.goto("/");
  await page.locator("#pause").click();
  await page.waitForTimeout(500);
  await page.locator("#manual").fill("4006040197218");
  await page.locator("#manual").press("Enter");
  await expect(page.locator("#result")).toHaveText("4006040197218");
  console.log(`[fallback] RESULT=${await page.locator("#result").textContent()}`);
});
