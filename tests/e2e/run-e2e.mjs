import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';

const ROOT = process.cwd();
const API_PORT = 4100;
const CLIENT_PORT = 5174;
const CLIENT_URL = `http://localhost:${CLIENT_PORT}`;
const DEMO_PASSWORD = 'E2eTestPassword123!';

function findBrowserExecutable() {
  const candidates = [
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    '/usr/bin/chromium',
    '/usr/bin/google-chrome',
  ];
  for (const p of candidates) {
    if (fs.existsSync(p)) return p;
  }
  throw new Error('No Chrome/Edge executable found for browser E2E test');
}

async function waitForUrl(url, timeoutMs = 60000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(url);
      if (res.ok) return;
    } catch {
      // retry
    }
    await new Promise((r) => setTimeout(r, 400));
  }
  throw new Error(`Timed out waiting for ${url}`);
}

async function loginInPage(page, email, password) {
  await page.goto(`${CLIENT_URL}/login`, { waitUntil: 'networkidle' });
  await page.fill('#login-email', email);
  await page.fill('#login-password', password);
  await page.click('button[type="submit"]');
}

async function run() {
  const executablePath = findBrowserExecutable();
  console.log(`[e2e] Using browser: ${executablePath}`);

  const serverProc = spawn('node', ['src/index.js'], {
    cwd: path.join(ROOT, 'server'),
    env: {
      ...process.env,
      NODE_ENV: 'development',
      PORT: String(API_PORT),
      CLIENT_URL,
      MONGODB_URI: '',
      DEMO_PASSWORD,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  serverProc.stdout.on('data', (d) => process.stdout.write(`[SERVER] ${d}`));
  serverProc.stderr.on('data', (d) => process.stderr.write(`[SERVER-ERR] ${d}`));

  const viteBin = path.join(ROOT, 'node_modules', 'vite', 'bin', 'vite.js');
  const clientProc = spawn('node', [viteBin, '--port', String(CLIENT_PORT), '--strictPort'], {
    cwd: path.join(ROOT, 'client'),
    env: {
      ...process.env,
      API_PROXY_TARGET: `http://localhost:${API_PORT}`,
      CLIENT_PORT: String(CLIENT_PORT),
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  clientProc.stdout.on('data', (d) => process.stdout.write(`[CLIENT] ${d}`));
  clientProc.stderr.on('data', (d) => process.stderr.write(`[CLIENT-ERR] ${d}`));

  let browser;
  try {
    await waitForUrl(`http://localhost:${API_PORT}/api/health`, 60000);
    await waitForUrl(CLIENT_URL, 30000);

    browser = await chromium.launch({
      executablePath,
      headless: true,
    });

    const pageErrors = [];
    const createRolePage = async () => {
      const ctx = await browser.newContext();
      const page = await ctx.newPage();
      page.on('pageerror', (err) => pageErrors.push(err.message));
      return { ctx, page };
    };

    const { ctx: reqCtx, page: reqPage } = await createRolePage();
    const { ctx: drvCtx, page: drvPage } = await createRolePage();
    const { ctx: hospCtx, page: hospPage } = await createRolePage();
    const { ctx: adminCtx, page: adminPage } = await createRolePage();

    // 0. Verify common landing page renders at '/' in light theme and theme toggle works
    await reqPage.goto(CLIENT_URL, { waitUntil: 'networkidle' });
    await reqPage.waitForSelector('text=Every Second Matters.');
    await reqPage.waitForSelector('text=How It Works');
    const initiallyDark = await reqPage.evaluate(() =>
      document.documentElement.classList.contains('dark')
    );
    assert.equal(initiallyDark, false, 'Expected light theme by default');
    const lightBg = await reqPage.evaluate(() => getComputedStyle(document.body).backgroundColor);
    assert.equal(lightBg, 'rgb(249, 250, 251)', `Expected light body bg, got ${lightBg}`);
    await reqPage.click('button[aria-label="Switch to dark theme"]');
    await reqPage.waitForFunction(
      () =>
        document.documentElement.classList.contains('dark') &&
        getComputedStyle(document.body).backgroundColor === 'rgb(2, 6, 23)'
    );
    const darkBg = await reqPage.evaluate(() => getComputedStyle(document.body).backgroundColor);
    await reqPage.click('button[aria-label="Switch to light theme"]');
    await reqPage.waitForFunction(
      () =>
        !document.documentElement.classList.contains('dark') &&
        getComputedStyle(document.body).backgroundColor === 'rgb(249, 250, 251)'
    );
    console.log(`[e2e] Common landing page & light/dark toggle verified (${lightBg} <-> ${darkBg})`);

    // 1. Requester logs in & triggers SOS
    await loginInPage(reqPage, 'requester@goldenhour.demo', DEMO_PASSWORD);
    await reqPage.waitForURL('**/requester');
    await reqPage.waitForSelector('text=SIMULATION PROTOTYPE ONLY');
    await reqPage.waitForSelector('.leaflet-container');

    await reqPage.selectOption('#sos-type', 'CARDIAC');
    await reqPage.selectOption('#sos-severity', 'CRITICAL');
    await reqPage.click('button:has-text("REQUEST AMBULANCE (SIMULATION)")');

    await reqPage.waitForSelector('text=OFFERED');
    const unitText = await reqPage.locator('text=/AMB-\\d+/').first().textContent();
    const callSignMatch = unitText.match(/AMB-(\d+)/);
    assert(callSignMatch, `Expected offered ambulance callSign in: ${unitText}`);
    const driverNum = Number(callSignMatch[1]) - 100;
    const driverEmail = `driver${driverNum}@goldenhour.demo`;
    console.log(`[e2e] SOS offered to ${callSignMatch[0]} (${driverEmail})`);

    // 2. Driver logs in, accepts offer, runs GPS simulator, marks arrived
    await loginInPage(drvPage, driverEmail, DEMO_PASSWORD);
    await drvPage.waitForURL('**/driver');
    await drvPage.waitForSelector('button:has-text("Accept")');
    await drvPage.click('button:has-text("Accept")');
    await drvPage.waitForSelector('text=ASSIGNED');

    // Verify real-time Socket.IO update on Requester tab
    await reqPage.waitForSelector('text=ASSIGNED', { timeout: 10000 });
    console.log('[e2e] Requester tab received real-time ASSIGNED update');

    // Run GPS simulator briefly (auto-stops on arrival, otherwise pause manually)
    await drvPage.click('button:has-text("Start GPS Simulator")');
    await drvPage.waitForTimeout(1500);
    const pauseBtn = drvPage.locator('button:has-text("Pause GPS Simulator")');
    if (await pauseBtn.isVisible()) {
      await pauseBtn.click();
    }

    await drvPage.click('button:has-text("Mark Arrived at Scene")');
    await drvPage.waitForSelector('text=ARRIVED');
    await reqPage.waitForSelector('text=ARRIVED', { timeout: 10000 });

    // 3. Driver ranks hospitals & ensures King George Hospital (KGH) (hospital1) is requested
    await drvPage.selectOption('select[aria-label="Requested bed type"]', 'ICU');
    await drvPage.click('button:has-text("Rank Hospitals")');
    await drvPage.waitForSelector('text=King George Hospital (KGH)');
    const kghRow = drvPage.locator('li', { hasText: 'King George Hospital (KGH)' });
    const kghBtn = kghRow.locator('button');
    const kghBtnText = (await kghBtn.textContent())?.trim();
    if (kghBtnText === 'Request' || kghBtnText === 'Override') {
      await kghBtn.click();
    }
    await drvPage.waitForSelector('text=REQUESTED');

    // 4. Hospital coordinator accepts & reserves ICU bed
    await loginInPage(hospPage, 'hospital1@goldenhour.demo', DEMO_PASSWORD);
    await hospPage.waitForURL('**/hospital');
    const icuBefore = Number(await hospPage.inputValue('#free-icu'));
    await hospPage.waitForSelector('button:has-text("Accept & Reserve Bed")');
    await hospPage.click('button:has-text("Accept & Reserve Bed")');
    await hospPage.waitForSelector('text=ACCEPTED');
    await hospPage.waitForFunction(
      (expected) => Number(document.querySelector('#free-icu')?.value) === expected,
      icuBefore - 1
    );
    console.log(`[e2e] Hospital accepted ICU bed (${icuBefore} -> ${icuBefore - 1})`);

    // 5. Driver transports & hands over
    await drvPage.waitForSelector('text=ACCEPTED', { timeout: 10000 });
    await drvPage.click('button:has-text("Start Transport to Hospital")');
    await drvPage.waitForSelector('text=TRANSPORTING');
    await reqPage.waitForSelector('text=TRANSPORTING', { timeout: 10000 });

    await drvPage.click('button:has-text("Complete Hospital Handover")');
    await drvPage.waitForSelector('text=Standby — No Active Dispatch');
    await reqPage.waitForSelector('text=HANDED_OVER', { timeout: 10000 });
    console.log('[e2e] Completed transport and handover; requester received HANDED_OVER');

    // 6. Admin verifies analytics, charts, hotspot map & timeline
    await loginInPage(adminPage, 'admin@goldenhour.demo', DEMO_PASSWORD);
    await adminPage.waitForURL('**/admin');
    await adminPage.waitForSelector('text=Dispatch Command & Analytics');
    await adminPage.waitForSelector('.recharts-responsive-container');
    await adminPage.waitForSelector('.leaflet-container');

    const totalText = await adminPage
      .locator('div.rounded-2xl', { hasText: 'Total Incidents' })
      .first()
      .textContent();
    assert(totalText.includes('5'), `Expected 5 total incidents on admin dashboard, got: ${totalText}`);

    await adminPage.locator('table tbody tr').first().locator('button:has-text("Timeline")').click();
    await adminPage.waitForSelector('text=HOSPITAL_ACCEPTED');
    console.log('[e2e] Admin dashboard & audit timeline verified');

    assert.equal(pageErrors.length, 0, `Page errors detected: ${pageErrors.join('; ')}`);

    await Promise.all([reqCtx.close(), drvCtx.close(), hospCtx.close(), adminCtx.close()]);
    console.log('\n[e2e] FULL BROWSER E2E FLOW PASSED SUCCESSFULLY!');
  } finally {
    if (browser) await browser.close();
    serverProc.kill('SIGTERM');
    clientProc.kill('SIGTERM');
  }
}

run().catch((err) => {
  console.error('[e2e] FAILED:', err);
  process.exit(1);
});
