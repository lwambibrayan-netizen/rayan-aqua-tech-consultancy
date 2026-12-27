import { chromium } from 'playwright';
import { randomBytes } from 'node:crypto';

const email = process.env.RAYANAQUA_TEST_EMAIL;
const password = process.env.RAYANAQUA_TEST_PASSWORD;
if (!email || !password) throw new Error('Required GitHub Actions authentication secrets are unavailable.');

const endpoint = 'http://127.0.0.1:9222/json/version';
const deadline = Date.now() + 60_000;
while (Date.now() < deadline) {
  try {
    const response = await fetch(endpoint);
    if (response.ok) break;
  } catch {}
  await new Promise(resolve => setTimeout(resolve, 500));
}
const browser = await chromium.connectOverCDP('http://127.0.0.1:9222', { timeout: 60_000 });
try {
  const context = browser.contexts()[0];
  if (!context) throw new Error('The installed desktop WebView2 context was not detected.');
  const pages = context.pages();
  const page = pages[0] ?? await context.newPage();
  page.setDefaultTimeout(30_000);
  await page.waitForSelector('form.ra-tool-auth-form', { state: 'visible', timeout: 60_000 });

  const emailInput = page.locator('form.ra-tool-auth-form input[type="email"]');
  const passwordInput = page.locator('form.ra-tool-auth-form input[type="password"]');
  const submit = page.locator('form.ra-tool-auth-form button[type="submit"]');

  // Negative control: a wrong password must be rejected and leave the sign-in form visible.
  await emailInput.fill(email);
  await passwordInput.fill('RayanAqua-invalid-test-password');
  await submit.click();
  await page.locator('.ra-tool-error').waitFor({ state: 'visible', timeout: 30_000 });
  if (!(await page.locator('form.ra-tool-auth-form').isVisible())) {
    throw new Error('A rejected password unexpectedly left the sign-in screen.');
  }
  const rejectionText = (await page.locator('.ra-tool-error').innerText()).trim();
  if (!rejectionText) throw new Error('The wrong-password rejection did not provide a visible error message.');
  console.log('PASS: wrong-password login was rejected and the sign-in form remained visible.');

  // Existing-account login must establish a session and open the dashboard.
  await passwordInput.fill(password);
  await submit.click();
  await page.getByRole('button', { name: 'Overview', exact: true }).waitFor({ state: 'visible', timeout: 60_000 });
  await page.getByRole('button', { name: 'Sign out' }).waitFor({ state: 'visible' });
  if (!(await page.locator('body').innerText()).includes('Private workspace')) {
    throw new Error('The signed-in dashboard did not render its protected workspace.');
  }
  console.log('PASS: existing-account login opened the installed desktop dashboard.');

  // Sign out, then exercise the actual create-account screen with a unique Gmail alias.
  await page.getByRole('button', { name: 'Sign out' }).click();
  await page.waitForSelector('form.ra-tool-auth-form', { state: 'visible' });
  await page.getByRole('button', { name: 'Create account', exact: true }).click();
  const [localPart, domain] = email.split('@');
  if (!localPart || !domain) throw new Error('The configured test email is not valid.');
  const signupEmail = `${localPart}+rayanaqua-ci-${process.env.GITHUB_RUN_ID ?? Date.now()}-${randomBytes(3).toString('hex')}@${domain}`;
  const signupPassword = `Ra!${randomBytes(18).toString('hex')}`;
  await emailInput.fill(signupEmail);
  await passwordInput.fill(signupPassword);
  await submit.click();

  await page.waitForFunction(() => {
    const text = document.body.innerText;
    return text.includes('Account created') || text.includes('Check your email to confirm');
  }, null, { timeout: 45_000 });
  const resultText = await page.locator('.ra-tool-notice').innerText().catch(() => '');
  if (!/Account created|Check your email to confirm/i.test(resultText)) {
    throw new Error('The desktop did not confirm successful account creation.');
  }
  console.log('PASS: new account creation completed; confirmation requirement was reported by the app when enabled.');
} finally {
  await browser.close();
}
