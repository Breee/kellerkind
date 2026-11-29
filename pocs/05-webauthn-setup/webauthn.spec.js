import { test, expect } from '@playwright/test';

const base = process.env.BASE_URL || 'http://localhost:8765';
const setupURL = process.env.SETUP_URL;

test('one-time setup passkey then discoverable usernameless login', async ({ browser }) => {
  if (!setupURL) {
    throw new Error('SETUP_URL is required (print it from the server and pass it in)');
  }
  const token = setupURL.split('/').pop();

  const context = await browser.newContext();
  const page = await context.newPage();
  const cdp = await context.newCDPSession(page);
  await cdp.send('WebAuthn.enable', { enableUI: false });
  const { authenticatorId } = await cdp.send('WebAuthn.addVirtualAuthenticator', {
    options: {
      protocol: 'ctap2',
      transport: 'internal',
      hasResidentKey: true,
      hasUserVerification: true,
      isUserVerified: true,
    },
  });
  console.log(`VIRTUAL_AUTHENTICATOR=${authenticatorId}`);

  // (a) Setup link creates a passkey and logs in as bree.
  await page.goto(setupURL);
  await expect(page.locator('#mode')).toHaveText('setup');
  await page.locator('#action').click();
  await expect(page.locator('#status')).toHaveText('SETUP_OK bree', { timeout: 20_000 });
  const setupMe = await page.request.get(`${base}/api/me`);
  const setupMeBody = await setupMe.json();
  expect(setupMe.status()).toBe(200);
  expect(setupMeBody).toEqual({ username: 'bree' });
  console.log(`SETUP_ME=${setupMe.status()} ${JSON.stringify(setupMeBody)}`);

  // (b) Reusing the same setup link fails, including through the UI.
  const reused = await page.request.post(`${base}/api/setup/${token}/passkey/begin`, { data: {} });
  expect(reused.status()).toBe(409);
  console.log(`REUSED_SETUP_BEGIN=${reused.status()} ${JSON.stringify(await reused.json())}`);

  await page.goto(setupURL);
  await page.locator('#action').click();
  await expect(page.locator('#status')).toContainText('ERROR:', { timeout: 20_000 });
  console.log(`REUSED_SETUP_UI=${await page.locator('#status').textContent()}`);

  // (c) After clearing cookies, a discoverable passkey login works.
  await context.clearCookies();
  const anonymousMe = await page.request.get(`${base}/api/me`);
  expect(anonymousMe.status()).toBe(401);
  console.log(`ME_AFTER_CLEAR_COOKIES=${anonymousMe.status()}`);

  const optionsResponse = await page.request.post(`${base}/api/passkey/begin`, { data: {} });
  expect(optionsResponse.status()).toBe(200);
  const options = await optionsResponse.json();
  expect(options.publicKey.allowCredentials).toBeUndefined();
  expect(options.publicKey.rpId).toBe('localhost');
  expect(options.publicKey.userVerification).toBe('required');
  console.log(`DISCOVERABLE_OPTIONS=${JSON.stringify(options.publicKey)}`);

  await page.goto(`${base}/login`);
  await expect(page.locator('#mode')).toHaveText('login');
  await page.locator('#action').click();
  await expect(page.locator('#status')).toHaveText('LOGIN_OK bree', { timeout: 20_000 });
  const loginMe = await page.request.get(`${base}/api/me`);
  const loginMeBody = await loginMe.json();
  expect(loginMe.status()).toBe(200);
  expect(loginMeBody).toEqual({ username: 'bree' });
  console.log(`DISCOVERABLE_LOGIN_ME=${loginMe.status()} ${JSON.stringify(loginMeBody)}`);

  await context.close();
});
