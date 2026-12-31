import { test, expect } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { deflateRawSync } from 'node:zlib';

const userId = '00000000-0000-4000-8000-000000000001';
const projectId = '00000000-0000-4000-8000-000000000002';

function crc32(buffer) {
  let crc = 0xffffffff;
  for (const byte of buffer) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function makeKmz(kml) {
  const name = Buffer.from('doc.kml');
  const data = Buffer.from(kml);
  const compressed = deflateRawSync(data);
  const checksum = crc32(data);
  const local = Buffer.alloc(30 + name.length);
  local.writeUInt32LE(0x04034b50, 0);
  local.writeUInt16LE(20, 4);
  local.writeUInt16LE(8, 8);
  local.writeUInt32LE(checksum, 14);
  local.writeUInt32LE(compressed.length, 18);
  local.writeUInt32LE(data.length, 22);
  local.writeUInt16LE(name.length, 26);
  name.copy(local, 30);
  const central = Buffer.alloc(46 + name.length);
  central.writeUInt32LE(0x02014b50, 0);
  central.writeUInt16LE(20, 4);
  central.writeUInt16LE(20, 6);
  central.writeUInt16LE(8, 10);
  central.writeUInt32LE(checksum, 16);
  central.writeUInt32LE(compressed.length, 20);
  central.writeUInt32LE(data.length, 24);
  central.writeUInt16LE(name.length, 28);
  name.copy(central, 46);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(1, 8);
  end.writeUInt16LE(1, 10);
  end.writeUInt32LE(central.length, 12);
  end.writeUInt32LE(local.length + compressed.length, 16);
  return Buffer.concat([local, name.length ? compressed : compressed, central, end]);
}

const user = {
  id: userId,
  aud: 'authenticated',
  role: 'authenticated',
  email: 'cad-e2e@rayanaqua.test',
  app_metadata: { provider: 'email', providers: ['email'] },
  user_metadata: { full_name: 'RayanAqua E2E Engineer' },
  created_at: '2026-01-01T00:00:00.000Z',
};


async function openV3CadWorkspace(page, initialDrawing = null) {
  const workspace = await prepareWorkspace(page, initialDrawing);
  await page.goto('/?cadEngine=occt');
  const mobileMenu = page.getByRole('button', { name: 'Open navigation' });
  const mobile = await mobileMenu.isVisible();
  if (mobile) {
    await mobileMenu.click();
    const sidebar = page.locator('.sidebar.sidebar-open');
    await expect(sidebar).toBeVisible();
    await sidebar.getByRole('button', { name: /Projects/ }).click();
  } else {
    await page.getByRole('button', { name: /Projects/ }).first().click();
  }
  await page.getByRole('button', { name: /Voi Water Supply E2E/ }).click();
  if (mobile) {
    const cadCard = page.getByRole('button', { name: /CAD & 3D engineering workspace/ });
    await expect(cadCard).toBeVisible();
    await cadCard.click();
  } else {
    await page.getByRole('button', { name: /CAD & 3D workspace/ }).click();
  }

  const frame = page.locator('iframe[title="AquaCAD Unified Workspace"]');
  await expect(frame).toBeVisible({ timeout: 30_000 });
  const shell = page.frameLocator('iframe[title="AquaCAD Unified Workspace"]');
  await expect(shell.locator('#tabs')).toBeVisible();
  await expect(shell.locator('#rib')).toBeVisible();
  await expect(shell.locator('#vp canvas#cv')).toBeHidden();
  await expect(shell.locator('#vp [data-aquacad-occt-viewport="true"] canvas[aria-label="Open CASCADE 2D model space"]')).toBeVisible();
  await expect(shell.locator('#cl')).toBeVisible();
  return { workspace, shell, frame };
}
test('AquaCAD unified workspace sends ribbon drawing picks directly to the sole OCCT canvas', async ({ page }) => {
  test.setTimeout(120_000);
  const { shell } = await openV3CadWorkspace(page);
  const viewport = shell.locator('#vp [data-aquacad-occt-viewport="true"]');
  const canvas = viewport.locator('canvas[aria-label="Open CASCADE 2D model space"]');
  await expect(shell.locator('#vp canvas#cv')).toBeHidden();
  await expect(canvas).toBeVisible();
  await shell.locator('[data-id="aq.draw.circle"] button[aria-label="Circle"]').click();
  await expect(viewport).toContainText('Specify centre point', { timeout: 10_000 });
  await canvas.click({ position: { x: 150, y: 130 } });
  await expect(viewport).toContainText('Specify radius', { timeout: 10_000 });
  await canvas.click({ position: { x: 190, y: 130 } });
  await expect(viewport).toContainText('1 entities', { timeout: 30_000 });
});

test('OCCT remains the only active 2D engine when legacy engine overrides are requested', async ({ page }) => {
  test.setTimeout(120_000);
  const initialDrawing = {
    shapes: [],
    units: 'm',
    waterCad: {
      schemaVersion: 1, units: 'm', verticalDatum: 'E2E project datum',
      horizontalCrs: 'LOCAL_METRIC', horizontalUnits: 'm',
      components: [{
        id: 'PIPE-01', kind: 'pipe',
        geometry: [{x:0,y:0,z:0},{x:10,y:0,z:0}],
        properties: {tag:'PIPE-01',material:'HDPE',nominalDiameterMm:110,pressureClass:'PN16'}
      }]
    }
  };
  await prepareWorkspace(page, initialDrawing);
  await page.goto('/?cadEngine=cadcraft');
  await page.getByRole('button', { name: /Projects/ }).first().click();
  await page.getByRole('button', { name: /Voi Water Supply E2E/ }).click();
  await page.getByRole('button', { name: /CAD & 3D workspace/ }).click();

  const shellFrame = page.frameLocator('iframe[title="AquaCAD Unified Workspace"]');
  const viewport = shellFrame.locator('#vp [data-aquacad-occt-viewport="true"]');
  await expect(page.locator('iframe[title="AquaCAD Unified Workspace"]')).toBeVisible();
  await expect(shellFrame.locator('#tabs')).toBeVisible();
  await expect(shellFrame.locator('#rib')).toBeVisible();
  await expect(shellFrame.locator('#cl')).toBeVisible();
  await expect(viewport).toBeVisible({timeout:45_000});
  await expect(viewport).toContainText('OCCT kernel ready',{timeout:90_000});
  await expect(shellFrame.locator('#vp iframe#cadcraft-frame')).toHaveCount(0);
});

test('master AquaCAD V3 shell replaces legacy chrome and exposes connected OCCT workspace tools', async ({ page }) => {
  await openV3CadWorkspace(page);
  const shell = page.frameLocator('iframe[title="AquaCAD Unified Workspace"]');
  await expect(page.locator('.aquacad-shell')).toHaveCount(0);
  await expect(shell.locator('#tabs')).toBeVisible();
  await expect(shell.locator('#vp canvas#cv')).toBeHidden();
  await expect(shell.locator('#vp [data-aquacad-occt-viewport="true"] canvas[aria-label="Open CASCADE 2D model space"]')).toBeVisible();
  await expect(shell.locator('#ci')).toBeVisible();
  await expect(shell.locator('#bt')).toBeVisible();
  for (const tab of ['Home', 'Insert', 'Annotate', 'Parametric', 'View', 'Manage', 'Output', 'Collaborate', 'Express Tools']) {
    await expect(shell.getByRole('tab', { name: tab })).toBeVisible();
  }
  await expect(shell.getByRole('button', { name: 'Line' }).first()).toBeVisible();
  await expect(shell.getByRole('button', { name: 'Circle' }).first()).toBeVisible();
  await expect(shell.getByRole('button', { name: 'Exit CAD' })).toBeVisible();
});

test('AquaCAD V3 routes 2D commands into the Open CASCADE viewport and saves the drawing', async ({ page }) => {
  test.setTimeout(180_000);
  const workspace = await prepareWorkspace(page);
  await page.goto('/?cadEngine=occt');
  await page.getByRole('button', { name: /Projects/ }).first().click();
  await page.getByRole('button', { name: /Voi Water Supply E2E/ }).click();
  await page.getByRole('button', { name: /CAD & 3D workspace/ }).click();

  const shellFrame = page.frameLocator('iframe[title="AquaCAD Unified Workspace"]');
  const viewport = shellFrame.locator('#vp [data-aquacad-occt-viewport="true"]');
  await expect(viewport).toBeVisible();
  const canvas = viewport.locator('canvas[aria-label="Open CASCADE 2D model space"]');
  await expect(viewport).toBeVisible({ timeout: 90_000 });
  await expect(canvas).toBeVisible({ timeout: 90_000 });
  await expect(viewport).toContainText('OCCT kernel ready', { timeout: 90_000 });
  const commandLine = shellFrame.locator('#ci');
  // The command window is intentionally fixed below the viewport: no close control,
  // and Ctrl+9 restores input focus rather than hiding the command prompt.
  await expect(shellFrame.locator('#cl')).toBeVisible();
  await expect(shellFrame.locator('#cx')).toHaveCount(0);
  await canvas.focus();
  await page.keyboard.press('Control+9');
  await expect(shellFrame.locator('#cl')).toBeVisible();
  await expect(commandLine).toBeFocused();
  const bounds = await canvas.boundingBox();
  expect(bounds).not.toBeNull();

  // Verify the actual OCCT canvas creates geometry for the core drawing commands.
  await commandLine.fill('LINE');
  await commandLine.press('Enter');
  await canvas.click({ position: { x: 80, y: 80 } });
  await canvas.click({ position: { x: 130, y: 80 } });
  await commandLine.press('Enter');
  await expect(viewport).toContainText('1 entities', { timeout: 30_000 });

  // The top search palette must launch native OCCT commands and accept a
  // distance value as the next prompt response, including explicit units.
  const commandSearch = shellFrame.getByRole('textbox', { name: 'Search commands' });
  // Launch from the V3 ribbon, then pick geometry directly on the OCCT canvas.
  await shellFrame.getByRole('button', { name: 'Circle' }).first().click();
  await canvas.click({ position: { x: 120, y: 160 } });
  await expect(viewport).toContainText('Specify radius or [Diameter]', { timeout: 10_000 });
  await commandSearch.fill('48mm');
  await commandSearch.press('Enter');
  await expect(viewport).toContainText('2 entities', { timeout: 30_000 });

  // Exercise the complete 2-point and 3-point circle input sequences with
  // relative coordinates from the preceding construction point.
  await commandLine.fill('CIRCLE'); await commandLine.press('Enter');
  await commandLine.fill('2P'); await commandLine.press('Enter');
  await commandLine.fill('20,20'); await commandLine.press('Enter');
  await commandLine.fill('@20,0'); await commandLine.press('Enter');
  await expect(viewport).toContainText('3 entities', { timeout: 30_000 });

  await commandLine.fill('CIRCLE'); await commandLine.press('Enter');
  await commandLine.fill('3P'); await commandLine.press('Enter');
  await commandLine.fill('0,0'); await commandLine.press('Enter');
  await commandLine.fill('@10,0'); await commandLine.press('Enter');
  await commandLine.fill('@0,10'); await commandLine.press('Enter');
  await expect(viewport).toContainText('4 entities', { timeout: 30_000 });

  await commandLine.fill('RECTANG');
  await commandLine.press('Enter');
  await expect(viewport).toContainText('Specify first corner', { timeout: 10_000 });
  await canvas.click({ position: { x: 210, y: 80 } });
  await expect(viewport).toContainText('Specify rectangle length', { timeout: 10_000 });
  await canvas.click({ position: { x: 270, y: 80 } });
  await expect(viewport).toContainText('Specify rectangle width', { timeout: 10_000 });
  await canvas.click({ position: { x: 270, y: 120 } });
  await expect(viewport).toContainText('5 entities', { timeout: 30_000 });

  // PLINE's advertised ARC option must create an actual bulged segment in OCCT,
  // then return to the vertex prompt so the user can continue or finish.
  await commandLine.fill('PLINE'); await commandLine.press('Enter');
  await commandLine.fill('300,160'); await commandLine.press('Enter');
  await commandLine.fill('A'); await commandLine.press('Enter');
  await expect(viewport).toContainText('Specify point on polyline arc', { timeout: 10_000 });
  await commandLine.fill('305,165'); await commandLine.press('Enter');
  await expect(viewport).toContainText('Specify endpoint of polyline arc', { timeout: 10_000 });
  await commandLine.fill('310,160'); await commandLine.press('Enter');
  await expect(viewport).toContainText('Specify next vertex or [Arc/Close/Undo]', { timeout: 10_000 });
  // Finish the repeating prompt through the active dynamic-input control;
  // the command-line row is not guaranteed to retain focus after point entry.
  await shellFrame.getByLabel('Dynamic coordinate or polar input').press('Enter');
  await expect(viewport).toContainText('6 entities', { timeout: 30_000 });
  await expect(viewport).toContainText('OCCT ready', { timeout: 30_000 });

  await commandLine.fill('QSAVE');
  await commandLine.press('Enter');
  await expect.poll(() => workspace.getSavedDocument('drawing')?.shapes?.length || 0, { timeout: 30_000 }).toBe(6);
  const savedShapes = workspace.getSavedDocument('drawing')?.shapes ?? [];
  const savedTypes = savedShapes.map(shape => shape.type);
  expect(savedTypes).toEqual(expect.arrayContaining(['line', 'circle', 'rect', 'polyline']));
  const curvedPolyline = savedShapes.find(shape => shape.type === 'polyline' && shape.bulges?.some(value => Math.abs(value) > 1e-9));
  expect(curvedPolyline, 'PLINE ARC must persist its non-zero circular bulge').toBeTruthy();

  // All drafting preferences, units and dimension styles live under one Options dialog.
  await shellFrame.locator('#am').click();
  await shellFrame.getByRole('button', { name: 'Options…' }).click();
  await expect(shellFrame.locator('#cadOptions')).toBeVisible();
  await expect(shellFrame.locator('#cadOptions')).toContainText('Drafting & Precision');
  await expect(shellFrame.locator('#cadOptions')).toContainText('Drawing Units');
  await expect(shellFrame.locator('#cadOptions')).toContainText('Dimension Style');
  await shellFrame.getByRole('button', { name: 'Apply settings' }).click();
  await expect(shellFrame.locator('#cadOptions')).toBeHidden();
});

test('OCCT PLOT exports the current model as a paper-space SVG download', async ({ page }) => {
  test.setTimeout(180_000);
  await prepareWorkspace(page);
  await page.goto('/?cadEngine=occt');
  await page.getByRole('button', { name: /Projects/ }).first().click();
  await page.getByRole('button', { name: /Voi Water Supply E2E/ }).click();
  await page.getByRole('button', { name: /CAD & 3D workspace/ }).click();
  const shellFrame = page.frameLocator('iframe[title="AquaCAD Unified Workspace"]');
  const viewport = shellFrame.locator('#vp [data-aquacad-occt-viewport="true"]');
  const canvas = viewport.locator('canvas[aria-label="Open CASCADE 2D model space"]');
  const commandLine = shellFrame.locator('#ci');
  await expect(canvas).toBeVisible({timeout:90_000});
  await expect(viewport).toContainText('OCCT kernel ready',{timeout:90_000});
  await commandLine.fill('LINE');await commandLine.press('Enter');
  await canvas.click({position:{x:90,y:100}});await canvas.click({position:{x:170,y:100}});
  await shellFrame.getByLabel('Dynamic coordinate or polar input').press('Enter');
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    (async()=>{await commandLine.fill('PLOT SVG');await commandLine.press('Enter');})()
  ]);
  expect(download.suggestedFilename()).toMatch(/aquacad-.*\.svg$/);
  await expect(viewport).toContainText('SVG sheet exported',{timeout:30_000});
});

test('M5 pump-speed optimiser runs multiple real EPANET candidates and ranks feasible speeds', async ({ page }) => {
  test.setTimeout(180_000);
  await prepareWorkspace(page);
  await page.goto('/');
  await page.getByRole('button', { name: /Projects/ }).first().click();
  await page.getByRole('button', { name: /Voi Water Supply E2E/ }).click();
  await page.getByRole('button', { name: /Engineering tools/ }).click();
  const inp = [
    '[TITLE]', 'M5 pump-speed optimisation browser model',
    '[JUNCTIONS]', 'J1 0 10',
    '[RESERVOIRS]', 'R1 10',
    '[PUMPS]', 'PU1 R1 J1 HEAD PC1',
    '[CURVES]', 'PC1 0 30', 'PC1 10 25', 'PC1 20 15',
    '[OPTIONS]', 'UNITS LPS', 'HEADLOSS H-W',
    '[TIMES]', 'DURATION 1:00', 'HYDRAULIC TIMESTEP 1:00', 'REPORT TIMESTEP 1:00',
    '[END]', ''
  ].join('\n');
  await page.locator('input[type="file"][accept*=".inp"]').setInputFiles({
    name: 'm5-pump-speed.inp', mimeType: 'text/plain', buffer: Buffer.from(inp)
  });
  const epanet = page.locator('.ra-epanet-workspace');
  await epanet.getByRole('tab', { name: 'Home' }).click();
  await epanet.getByRole('button', { name: 'Run', exact: true }).click();
  await expect(epanet.locator('[data-epanet-region="results"]')).toHaveCount(1, { timeout: 90_000 });
  await epanet.getByRole('tab', { name: 'Pumps' }).click();
  await epanet.getByRole('button', { name: 'Pump optimisation' }).click();
  const advanced = epanet.locator('[data-epanet-region="advanced-engineering"]').first();
  await expect(advanced).toBeVisible();
  await expect(advanced.getByLabel('Pump')).toHaveValue('PU1');
  await advanced.getByRole('button', { name: 'Run EPANET pump-speed optimisation' }).click();
  await expect(advanced).toContainText('Recommended speed: 0.7', { timeout: 90_000 });
  await expect(advanced).toContainText('Energy (kWh)');
  await expect(advanced).toContainText('Demand volume (m³)');
});

test('EPANET M1–M4 workspace runs full water-quality timesteps and exposes time-series results', async ({ page }) => {
  test.setTimeout(180_000);
  const workspace = await prepareWorkspace(page);
  await page.goto('/');
  await page.getByRole('button', { name: /Projects/ }).first().click();
  await page.getByRole('button', { name: /Voi Water Supply E2E/ }).click();
  await page.getByRole('button', { name: /Engineering tools/ }).click();

  const inp = [
    '[TITLE]', 'M1-M4 browser acceptance model',
    '[JUNCTIONS]', 'J1 20 5',
    '[RESERVOIRS]', 'R1 100',
    '[PIPES]', 'P1 R1 J1 1000 150 130 0 OPEN',
    '[OPTIONS]', 'UNITS LPS', 'HEADLOSS H-W', 'QUALITY AGE',
    '[TIMES]', 'DURATION 1:00', 'HYDRAULIC TIMESTEP 1:00', 'QUALITY TIMESTEP 0:05', 'REPORT TIMESTEP 1:00',
    '[END]', ''
  ].join('\n');
  await page.locator('input[type="file"][accept*=".inp"]').setInputFiles({
    name: 'm1-m4-water-age.inp',
    mimeType: 'text/plain',
    buffer: Buffer.from(inp)
  });

  const epanet = page.locator('.ra-epanet-workspace');
  await expect(epanet).toBeVisible();
  await epanet.getByRole('tab', { name: 'Home' }).click();
  await epanet.getByRole('button', { name: 'Run', exact: true }).click();
  await expect(epanet.locator('[data-epanet-region="results"]')).toHaveCount(1, { timeout: 90_000 });
  await epanet.getByRole('tab', { name: 'Output' }).click();
  await epanet.getByRole('button', { name: 'Results', exact: true }).click();

  const results = page.locator('[data-epanet-region="results"]');
  await expect(results).toBeVisible({ timeout: 90_000 });
  await expect(results).toContainText('Water quality results · native EPANET solver');
  await expect(results).toContainText(/quality periods/);
  const qualitySeries = results.locator('summary').filter({ hasText: 'View water-quality time series' });
  await expect(qualitySeries).toHaveCount(1);
  await expect(qualitySeries).toContainText('retained samples');
  // The Results ribbon opens a modal overlay; close it before interacting with engineering panels beneath it.
  await epanet.getByRole('button', { name: 'Close panel' }).click();
  await expect(epanet).toHaveAttribute('data-popup', 'none');

  await epanet.getByRole('tab', { name: 'Pumps' }).click();
  await epanet.getByRole('button', { name: 'Pump optimisation' }).click();
  const advanced = epanet.locator('[data-epanet-region="advanced-engineering"]').first();
  await expect(advanced).toBeVisible();
  await epanet.getByRole('button', { name: 'Close panel' }).click();

  await epanet.getByRole('tab', { name: 'Calibration' }).click();
  await epanet.getByRole('button', { name: 'Field calibration' }).click();
  await expect(advanced).toBeVisible();
  await expect(advanced).toContainText('Field calibration');
  await epanet.getByRole('button', { name: 'Close panel' }).click();

  await epanet.getByRole('tab', { name: 'Integration' }).click();
  await epanet.getByRole('button', { name: 'GIS/CAD overlays' }).click();
  const gisOverlay = epanet.locator('[data-epanet-region="gis-overlay"]').first();
  await expect(gisOverlay).toBeVisible();
  await expect(gisOverlay).toContainText('Mapped items:');
  await epanet.getByRole('button', { name: 'Close panel' }).click();

  await epanet.getByRole('tab', { name: 'Reporting' }).click();
  await epanet.getByRole('button', { name: 'Acceptance report' }).click();
  const acceptance = epanet.locator('[data-epanet-region="acceptance-report"]').first();
  await expect(acceptance).toBeVisible();
  await expect(acceptance).toContainText('Traceable engineering acceptance report');
  await epanet.getByRole('button', { name: 'Close panel' }).click();

  await epanet.getByRole('tab', { name: 'Calibration' }).click();
  await epanet.getByRole('button', { name: 'Field calibration' }).click();
  await expect(advanced).toBeVisible();
  await expect(advanced.locator('input[type="number"]').first()).toHaveValue('18');
  const fieldStart = new Date();
  fieldStart.setSeconds(0, 0);
  await advanced.locator('input[type="file"]').setInputFiles({
    name: 'field-observations.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from('timestamp,element_id,metric,value,unit\n' + fieldStart.toISOString() + ',J1,pressureM,20,m\n')
  });
  await advanced.getByLabel('Simulation start date and time').fill(fieldStart.toISOString().slice(0, 16));
  await advanced.getByRole('button', { name: 'Compare field observations with EPANET' }).click();
  await expect(advanced).toContainText('Matched 1; unmatched 0');
  await advanced.getByLabel('Candidate multipliers').fill('1');
  await advanced.getByRole('button', { name: 'Run EPANET calibration sweep' }).click();
  await expect(advanced).toContainText('Recommended multiplier: 1');

  await epanet.getByRole('tab', { name: 'Reporting' }).click();
  await epanet.getByRole('button', { name: 'Acceptance report' }).click();
  await expect(acceptance).toBeVisible();
  await acceptance.getByLabel('Project ID').fill('E2E-PROJECT');
  await acceptance.getByLabel('Project name').fill('EPANET M5–M8 E2E');
  await acceptance.getByLabel('Model version').fill('test-v1');
  await acceptance.getByLabel('Model fingerprint / checksum').fill('sha256:e2e-fixture');
  await acceptance.getByLabel('Source commit SHA').fill('abcdef0123456789');
  await acceptance.getByRole('button', { name: 'Insert all required gates as NOT RUN' }).click();
  await acceptance.getByRole('button', { name: 'Validate and build report' }).click();
  await expect(acceptance).toContainText('Acceptance status: INCOMPLETE');
  const [htmlReport] = await Promise.all([page.waitForEvent('download'), acceptance.getByRole('button', { name: 'Download HTML report' }).click()]);
  expect(htmlReport.suggestedFilename()).toMatch(/\.html$/);
  const [jsonEvidence] = await Promise.all([page.waitForEvent('download'), acceptance.getByRole('button', { name: 'Download JSON evidence' }).click()]);
  expect(jsonEvidence.suggestedFilename()).toMatch(/\.json$/);
  const [csvEvidence] = await Promise.all([page.waitForEvent('download'), acceptance.getByRole('button', { name: 'Download CSV evidence' }).click()]);
  expect(csvEvidence.suggestedFilename()).toMatch(/\.csv$/);
  await expect.poll(() => workspace.getSavedDocument('hydraulic')?.network?.acceptanceReport?.status).toBe('INCOMPLETE');
  await page.reload();
  await page.getByRole('button', { name: /Projects/ }).first().click();
  await page.getByRole('button', { name: /Voi Water Supply E2E/ }).click();
  await page.getByRole('button', { name: /Engineering tools/ }).click();
  await expect(page.locator('[data-epanet-region="acceptance-report"]')).toContainText('Acceptance status: INCOMPLETE');
});

async function prepareWorkspace(page, initialDrawing = null, initialDocuments = {}) {
  await page.addInitScript(() => {
    // The product is intentionally desktop-only: without Tauri's marker App.tsx
    // renders the public marketing website iframe instead of the engineering
    // workspace. Browser E2E runs against Vite, so provide the minimal shell
    // marker before the React app boots. Native commands remain unmocked unless
    // a test explicitly supplies a Tauri bridge.
    Object.defineProperty(window, '__TAURI_INTERNALS__', {
      value: {},
      configurable: true,
    });
    // The desktop auth adapter stores Supabase sessions through Tauri's
    // credential commands. Browser E2E needs a deterministic in-memory
    // substitute for those commands; otherwise the shell marker correctly
    // selects desktop mode but session restoration fails before the workspace
    // can render. Keep this bridge limited to auth/offline identity storage.
    const offlineGrantKey = '__e2e_offline_grant';
    const deviceCredentialsKey = '__e2e_device_credentials';
    const deviceRevocationKey = '__e2e_device_revocation';
    Object.defineProperty(window, '__TAURI__', {
      configurable: true,
      value: {
        core: {
          invoke: async (command, args = {}) => {
            if (command === 'read_auth_storage') return localStorage.getItem(args.key) ?? null;
            if (command === 'save_auth_storage') { localStorage.setItem(args.key, args.value); return null; }
            if (command === 'clear_auth_storage') { localStorage.removeItem(args.key); return null; }
            if (command === 'read_offline_grant') return localStorage.getItem(offlineGrantKey);
            if (command === 'save_offline_grant') { localStorage.setItem(offlineGrantKey, args.grant); return null; }
            if (command === 'clear_offline_grant') { localStorage.removeItem(offlineGrantKey); return null; }
            if (command === 'read_device_credentials') return JSON.parse(localStorage.getItem(deviceCredentialsKey) ?? 'null');
            if (command === 'save_device_credentials') { localStorage.setItem(deviceCredentialsKey, JSON.stringify(args.credentials)); return null; }
            if (command === 'clear_device_credentials') { localStorage.removeItem(deviceCredentialsKey); return null; }
            if (command === 'read_device_revocation') return localStorage.getItem(deviceRevocationKey);
            if (command === 'clear_device_revocation') { localStorage.removeItem(deviceRevocationKey); return null; }
            if (command === 'mark_device_revoked') { localStorage.setItem(deviceRevocationKey, args.reason ?? 'access_revoked'); return null; }
            if (command === 'start_device_monitor') return null;
            throw new Error('Unmocked Tauri command in browser E2E: ' + command);
          },
        },
      },
    });
    const now = Math.floor(Date.now() / 1000);
    localStorage.setItem('sb-sbzrpljxglyftzuqtokl-auth-token', JSON.stringify({
      access_token: 'e2e-only-mock-access-token',
      refresh_token: 'e2e-only-mock-refresh-token',
      token_type: 'bearer',
      expires_in: 3600,
      expires_at: now + 3600,
      user: {
        id: '00000000-0000-4000-8000-000000000001',
        aud: 'authenticated',
        role: 'authenticated',
        email: 'cad-e2e@rayanaqua.test',
        app_metadata: { provider: 'email', providers: ['email'] },
        user_metadata: { full_name: 'RayanAqua E2E Engineer' },
        created_at: '2026-01-01T00:00:00.000Z',
      },
    }));
  });

  await page.route('**/auth/v1/user**', route =>
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(user) })
  );

  // Desktop startup performs first-device activation after restoring the
  // mocked Supabase session. Exercise the issue-ticket -> activate path.
  await page.route('**/functions/v1/desktop-device-control', async route => {
    const body = route.request().postDataJSON() ?? {};
    if (body.action === 'issue-ticket') {
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ticket: 'e2e-single-use-activation-ticket' }) });
      return;
    }
    if (body.action === 'activate') {
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ activated: true, userId }) });
      return;
    }
    if (body.action === 'check') {
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ allowed: true, userId, revoked: false }) });
      return;
    }
    await route.fulfill({ status: 400, contentType: 'application/json', body: JSON.stringify({ error: 'Unsupported E2E device action' }) });
  });

  const project = {
    id: projectId,
    title: 'Voi Water Supply E2E',
    location: 'Voi, Taita Taveta, Kenya',
    projectType: 'Water supply',
    client: 'RayanAqua test client',
    status: 'Planning',
    description: 'Isolated browser-test project',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  };

  await page.route('**/api/projects', async route => {
    if (route.request().method() === 'GET') {
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ projects: [project] }) });
      return;
    }
    await route.fulfill({ status: 201, contentType: 'application/json', body: JSON.stringify({ project }) });
  });

  const savedDocuments = { ...initialDocuments, drawing: initialDrawing ?? initialDocuments.drawing ?? null };
  const savedGisDrafts = [...(initialDocuments.gisDrafts ?? [])];
  await page.route('**/api/projects/**', async route => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.pathname.endsWith('/gis-drafts')) {
      if (request.method() === 'GET') {
        await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ drafts: savedGisDrafts }) });
      } else {
        const body = request.postDataJSON();
        const now = new Date().toISOString();
        const draft = { id: 'gis-draft-e2e-' + (savedGisDrafts.length + 1), draftId: 'gis-draft-e2e-' + (savedGisDrafts.length + 1), projectId, ownerUserId: userId, name: body.name, data: body.data, version: 1, createdAt: now, updatedAt: now };
        savedGisDrafts.unshift(draft);
        await route.fulfill({ status: 201, contentType: 'application/json', body: JSON.stringify({ draft }) });
      }
      return;
    }
    const draftMatch = url.pathname.match(/\/gis-drafts\/([^/]+)$/);
    if (draftMatch) {
      const index = savedGisDrafts.findIndex(draft => draft.draftId === draftMatch[1]);
      if (request.method() === 'PUT' && index >= 0) {
        const body = request.postDataJSON();
        savedGisDrafts[index] = { ...savedGisDrafts[index], data: body.data, version: savedGisDrafts[index].version + 1, updatedAt: new Date().toISOString() };
        await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ draft: savedGisDrafts[index] }) });
      } else if (request.method() === 'DELETE' && index >= 0) {
        savedGisDrafts.splice(index, 1);
        await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ deleted: true }) });
      } else {
        await route.fulfill({ status: 404, contentType: 'application/json', body: JSON.stringify({ error: 'GIS draft not found' }) });
      }
      return;
    }
    const docMatch = url.pathname.match(/\/docs\/([^/]+)$/);
    if (docMatch) {
      const kind = docMatch[1];
      if (request.method() === 'GET') {
        const data = savedDocuments[kind] ?? null;
        await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ document: data ? { data, version: 1, updatedAt: new Date().toISOString() } : null }) });
      } else {
        const body = request.postDataJSON();
        savedDocuments[kind] = body?.data ?? body?.document?.data ?? body;
        console.log('E2E ' + kind + ' save payload keys:', Object.keys(body ?? {}).join(','));
        await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ document: { data: savedDocuments[kind], version: 1, updatedAt: new Date().toISOString() } }) });
      }
      return;
    }
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true }) });
  });
  return {
    getSavedCadDocument: () => savedDocuments.drawing,
    getSavedDocument: kind => savedDocuments[kind],
  };
}

test('AquaCAD V3 drawing canvas supports dynamic input, tracking and window/crossing selection', async ({ page }) => {
  test.setTimeout(180_000);
  await prepareWorkspace(page);
  await page.goto('/?cadEngine=occt');
  await page.getByRole('button', { name: /Projects/ }).first().click();
  await page.getByRole('button', { name: /Voi Water Supply E2E/ }).click();
  await page.getByRole('button', { name: /CAD & 3D workspace/ }).click();

  const shell = page.frameLocator('iframe[title="AquaCAD Unified Workspace"]');
  const viewport = shell.locator('#vp [data-aquacad-occt-viewport="true"]');
  const canvas = viewport.locator('canvas[aria-label="Open CASCADE 2D model space"]');
  const command = shell.locator('#ci');
  await expect(canvas).toBeVisible();
  await expect(viewport).toContainText('OCCT kernel ready', { timeout: 90_000 });

  await command.fill('LINE');
  await command.press('Enter');
  const bounds = await canvas.boundingBox();
  expect(bounds).not.toBeNull();
  await canvas.click({ position: { x: 120, y: 120 } });
  await canvas.click({ position: { x: 168, y: 120 } });
  await expect(viewport).toContainText('1 entities');

  await command.fill('LINE');
  await command.press('Enter');
  const dynamicInput = shell.getByLabel('Dynamic coordinate or polar input');
  await dynamicInput.fill('20,20');
  await dynamicInput.press('Enter');
  await dynamicInput.fill('@1<0');
  await dynamicInput.press('Enter');
  await dynamicInput.press('Enter'); // finish the repeating LINE command after accepting its endpoint
  await expect(viewport).toContainText('2 entities');

  await canvas.focus();
  await page.keyboard.press('F8');
  await expect(viewport).toContainText('ORTHO');
  await page.keyboard.press('F8');
  await page.keyboard.press('F10');
  await expect(viewport).toContainText('POLAR');
  await page.keyboard.press('F10');

  await command.fill('SELECT');
  await command.press('Enter');
  const box = await canvas.boundingBox();
  expect(box).not.toBeNull();
  // Select the first line at the exact canvas coordinates where it was drawn.
  // The previous test window was offset from the actual entity by ~50–80 px,
  // so it correctly returned an empty selection on the OCCT viewport.
  await page.mouse.move(box.x + 105, box.y + 105);
  await page.mouse.down();
  await page.mouse.move(box.x + 180, box.y + 135, { steps: 6 });
  await page.mouse.up();
  await expect(viewport).toContainText('1 selected');

  await command.fill('LINE');
  await command.press('Enter');
  await dynamicInput.fill('3,1');
  await dynamicInput.press('Enter');
  await dynamicInput.fill('@1<0');
  await dynamicInput.press('Enter');
  await expect(viewport).toContainText('3 entities');

  await command.fill('SELECT');
  await command.press('Enter');
  // Right-to-left crossing window over the same known line.
  await page.mouse.move(box.x + 180, box.y + 135);
  await page.mouse.down();
  await page.mouse.move(box.x + 105, box.y + 105, { steps: 6 });
  await page.mouse.up();
  await expect(viewport).toContainText('1 selected');

  // STRETCH must use the right-to-left crossing window, moving only the
  // endpoint inside it rather than moving the whole selected line.
  await command.fill('SELECT'); await command.press('Enter');
  await page.mouse.move(box.x + 135, box.y + 130);
  await page.mouse.down();
  await page.mouse.move(box.x + 105, box.y + 110, { steps: 5 });
  await page.mouse.up();
  await expect(viewport).toContainText('1 selected');
  await command.fill('STRETCH'); await command.press('Enter');
  await expect(viewport).toContainText('Specify base point', { timeout: 10_000 });
  await canvas.click({ position: { x: 120, y: 120 } });
  await expect(viewport).toContainText('Specify displacement or second point', { timeout: 10_000 });
  await canvas.click({ position: { x: 130, y: 130 } });
  await expect(viewport).toContainText('STRETCH completed for 1 selected object(s).', { timeout: 10_000 });

  // A narrow empty crossing window just above the segment must not fall back
  // to a fuzzy pick at its centre (the centre is within the 16 px pick radius).
  await page.mouse.move(box.x + 140, box.y + 112);
  await page.mouse.down();
  await page.mouse.move(box.x + 152, box.y + 116, { steps: 4 });
  await page.mouse.up();
  await expect(viewport).toContainText('0 object(s) selected.');

  const coordinateReadout = shell.locator('[aria-label="Drawing coordinate readout"]');
  const readCoordinates = async () => {
    const value = await coordinateReadout.textContent();
    const match = value?.match(/X\s+(-?\d+(?:\.\d+)?) m\s+Y\s+(-?\d+(?:\.\d+)?) m/);
    expect(match).not.toBeNull();
    return [Number(match[1]), Number(match[2])];
  };
  await canvas.hover({ position: { x: 300, y: 220 } });
  const beforeZoom = await readCoordinates();
  await page.mouse.wheel(0, -120);
  await page.mouse.move(bounds.x + 10, bounds.y + 10);
  await page.mouse.move(bounds.x + 300, bounds.y + 220);
  const afterZoom = await readCoordinates();
  expect(afterZoom[0]).toBeCloseTo(beforeZoom[0], 2);
  expect(afterZoom[1]).toBeCloseTo(beforeZoom[1], 2);

  await page.mouse.down({ button: 'middle' });
  await page.mouse.move(bounds.x + 350, bounds.y + 220, { steps: 5 });
  await page.mouse.up({ button: 'middle' });
  await page.mouse.move(bounds.x + 10, bounds.y + 10);
  await page.mouse.move(bounds.x + 300, bounds.y + 220);
  const afterPan = await readCoordinates();
  expect(Math.hypot(afterPan[0] - afterZoom[0], afterPan[1] - afterZoom[1])).toBeGreaterThan(0.01);

});

test('engineer opens a project and switches between drafting and 3D workspaces', async ({ page }) => {
  await openV3CadWorkspace(page);
  const shell = page.frameLocator('iframe[title="AquaCAD Unified Workspace"]');
  const workspace = shell.getByLabel('Workspace');
  await expect(workspace).toHaveValue('Drafting & Annotation');
  await workspace.selectOption('3D Modeling');
  await expect(shell.getByRole('tab', { name: '3D Tools' })).toBeVisible();
  await shell.getByRole('tab', { name: '3D Tools' }).click();
  for (const tool of ['Box', 'Cylinder', 'Sphere', 'Extrude', 'Revolve', 'Union', 'Subtract']) {
    await expect(shell.getByRole('button', { name: tool }).first()).toBeVisible();
  }
  await workspace.selectOption('Drafting & Annotation');
  await shell.getByRole('tab', { name: 'Home' }).click();
  await expect(shell.getByRole('button', { name: 'Line' }).first()).toBeVisible();
  await expect(shell.locator('#cv')).toBeHidden();
  await expect(shell.locator('#vp [data-aquacad-occt-viewport="true"] canvas')).toBeVisible();
});

test('Piping and Aqua workspaces expose water-network design and hydraulic tools', async ({ page }) => {
  await openV3CadWorkspace(page);
  const shell = page.frameLocator('iframe[title="AquaCAD Unified Workspace"]');
  await shell.getByLabel('Workspace').selectOption('Piping & Aqua');
  await shell.getByRole('tab', { name: 'Piping' }).click();
  for (const tool of ['Auto-Route', 'Build Network', 'Run Hydraulics', 'Results', 'Sizing', 'Fire Flow', 'Pump', 'Hydraulic Valve', 'Tank']) {
    await expect(shell.getByRole('button', { name: tool }).first()).toBeVisible();
  }
  await shell.getByRole('tab', { name: 'Aqua' }).click();
  for (const tool of ['Trench', 'Terrain', 'Profile', 'Cross-Section', 'Manhole', 'Thrust Block', 'Auto-Slope', 'EPANET Import', 'EPANET Export']) {
    await expect(shell.getByRole('button', { name: tool }).first()).toBeVisible();
  }
});

test('PyQGIS service exposes a healthy processor and passing self-test', async ({ request }) => {
  const base = process.env.PYQGIS_API_URL;
  test.skip(!base, 'Remote PyQGIS integration checks run only when an explicit staging API URL is configured. The Windows desktop workflow verifies its bundled local runtime.');
  const health = await request.get(base + '/health');
  expect(health.ok()).toBeTruthy();
  const healthBody = await health.json();
  expect(JSON.stringify(healthBody).toLowerCase()).toContain('ok');

  const selftest = await request.get(base + '/selftest');
  expect(selftest.ok()).toBeTruthy();
  const result = await selftest.json();
  expect(result.status).toBe('passed');
  expect(result.profile_valid_samples).toBeGreaterThanOrEqual(2);
  expect(result.cad_grid_width).toBeGreaterThan(1);
  expect(result.cad_grid_height).toBeGreaterThan(1);
  expect(result.cad_grid_valid_samples).toBeGreaterThanOrEqual(4);
  expect(result.cad_grid_crs).toMatch(/^EPSG:\d+$/);
  expect(result.cad_grid_vertical_datum).toContain('Copernicus DEM');
  expect(result.contour_features).toBeGreaterThan(0);
  expect(result.gis_io?.status).toBe('passed');
  expect(result.gis_io?.geopackage_features).toBe(1);
  expect(result.gis_io?.shapefile_zip_features).toBe(1);
  expect(result.gis_io?.geotiff_preview).toBe('passed');
  expect(result.gis_io?.arc1960_utm_37s_transform).toBe('passed');
});

test('engineer opens the GIS workspace and sees terrain-to-CAD tools', async ({ page }) => {
  await prepareWorkspace(page);
  await page.goto('/?cadShell=react');
  await page.getByRole('button', { name: /Projects/ }).first().click();
  await page.getByRole('button', { name: /Voi Water Supply E2E/ }).click();
  await page.getByRole('button', { name: 'GIS workspace', exact: true }).click();

  const gis = page.locator('.gis-ribbon-workspace');
  await expect(gis).toBeVisible();
  await gis.getByRole('button', { name: 'Terrain', exact: true }).click();
  await expect(gis.getByRole('button', { name: /Pipeline ground profile/ })).toBeVisible();
  await gis.getByRole('button', { name: /Pipeline ground profile/ }).click();
  const terrainPanel = gis.locator('.gis-ribbon-popup');
  await expect(terrainPanel.getByText('Terrain processing')).toBeVisible();
  await expect(terrainPanel.getByRole('button', { name: 'Pipeline profile', exact: true })).toBeVisible();
  await expect(terrainPanel.getByRole('button', { name: /Check PyQGIS \/ DEM coverage/ })).toBeVisible();
  await expect(terrainPanel.getByRole('button', { name: /Send DEM surface to CAD \/ 3D/ })).toHaveCount(0);
});

test('GIS sends an interconnected crossing water network into EPANET as split links and junctions', async ({ page }) => {
  test.setTimeout(180_000);
  await prepareWorkspace(page);
  await page.goto('/?cadShell=react');
  await page.getByRole('button', { name: /Projects/ }).first().click();
  await page.getByRole('button', { name: /Voi Water Supply E2E/ }).click();
  await page.getByRole('button', { name: 'GIS workspace', exact: true }).click();

  const gis = page.locator('.gis-ribbon-workspace');
  await expect(gis).toBeVisible();
  const geojson = {
    type: 'FeatureCollection',
    features: [
      { type: 'Feature', id: 'source-01', geometry: { type: 'Point', coordinates: [38.500, -3.200] }, properties: { name: 'Intake', category: 'Water source', hydraulicNodeType: 'reservoir', Elevation_m: 12, Reservoir_Head_m: 55 } },
      { type: 'Feature', id: 'junction-east', geometry: { type: 'Point', coordinates: [38.502, -3.200] }, properties: { name: 'East junction', category: 'Junction', hydraulicNodeType: 'junction', Elevation_m: 10, Demand_Lps: 5 } },
      { type: 'Feature', id: 'junction-south', geometry: { type: 'Point', coordinates: [38.501, -3.201] }, properties: { name: 'South junction', category: 'Junction', hydraulicNodeType: 'junction', Elevation_m: 9, Demand_Lps: 2 } },
      { type: 'Feature', id: 'junction-north', geometry: { type: 'Point', coordinates: [38.501, -3.199] }, properties: { name: 'North junction', category: 'Junction', hydraulicNodeType: 'junction', Elevation_m: 11, Demand_Lps: 3 } },
      { type: 'Feature', id: 'main-east-west', geometry: { type: 'LineString', coordinates: [[38.500, -3.200], [38.502, -3.200]] }, properties: { name: 'East-west main', category: 'Pipeline', hydraulicLinkType: 'Pipe', Diameter_mm: 200, Roughness_C: 130, Length_m: 222, material: 'HDPE' } },
      { type: 'Feature', id: 'main-north-south', geometry: { type: 'LineString', coordinates: [[38.501, -3.201], [38.501, -3.199]] }, properties: { name: 'North-south main', category: 'Pipeline', hydraulicLinkType: 'Pipe', Diameter_mm: 160, Roughness_C: 130, Length_m: 222, material: 'HDPE' } }
    ]
  };
  await gis.locator('input[type="file"]').first().setInputFiles({
    name: 'crossing-water-network.geojson',
    mimeType: 'application/geo+json',
    buffer: Buffer.from(JSON.stringify(geojson))
  });
  await expect(gis).toContainText('Imported and plotted 6 GEOJSON feature(s)', { timeout: 30_000 });
  await gis.getByRole('button', { name: 'EPANET', exact: true }).click();
  const openEpanet = gis.getByRole('button', { name: /Open EPANET/ }).first();
  await expect(openEpanet).toBeEnabled({ timeout: 30_000 });
  await openEpanet.click();

  const epanet = page.locator('.ra-epanet-engine');
  await expect(epanet).toContainText('GIS changes synchronized into the saved EPANET model: 5 nodes and 4 links', { timeout: 60_000 });
  await expect(epanet).toContainText('GJ_auto-junction-1');
  const drawing = epanet.locator('[data-epanet-region="drawing"] svg');
  await expect(drawing.locator('circle')).toHaveCount(5);
  await expect(drawing.locator('line[stroke="#2c8aa1"]')).toHaveCount(4);
  const geometry = await drawing.evaluate(svg => ({
    viewBox: svg.getAttribute('viewBox'),
    circles: [...svg.querySelectorAll('circle')].map(node => [Number(node.getAttribute('cx')), Number(node.getAttribute('cy'))]),
    links: [...svg.querySelectorAll('line[stroke="#2c8aa1"]')].map(node => [Number(node.getAttribute('x1')), Number(node.getAttribute('y1')), Number(node.getAttribute('x2')), Number(node.getAttribute('y2'))]),
  }));
  expect(geometry.viewBox).toBe('0 0 900 420');
  expect(geometry.circles.every(([x,y]) => x >= 0 && x <= 900 && y >= 0 && y <= 420)).toBe(true);
  expect(geometry.links.every(([x1,y1,x2,y2]) => [x1,y1,x2,y2].every(Number.isFinite) && x1 >= 0 && x1 <= 900 && x2 >= 0 && x2 <= 900 && y1 >= 0 && y1 <= 420 && y2 >= 0 && y2 <= 420)).toBe(true);
});

test('GIS imports KML and KMZ placemarks into the project map', async ({ page }) => {
  await prepareWorkspace(page);
  await page.goto('/?cadShell=react');
  await page.getByRole('button', { name: /Projects/ }).first().click();
  await page.getByRole('button', { name: /Voi Water Supply E2E/ }).click();
  await page.getByRole('button', { name: 'GIS workspace', exact: true }).click();
  const gis = page.locator('.gis-ribbon-workspace');
  const fileInput = gis.locator('input[type="file"]');
  const kml = '<?xml version="1.0" encoding="UTF-8"?><kml xmlns="http://www.opengis.net/kml/2.2"><Document><Placemark><name>Voi Intake</name><Point><coordinates>38.5,-3.2,0</coordinates></Point></Placemark></Document></kml>';
  await fileInput.setInputFiles({ name: 'voi-intake.kml', mimeType: 'application/vnd.google-earth.kml+xml', buffer: Buffer.from(kml) });
  await expect(gis.locator('.gis-status')).toContainText('Imported and plotted 1 KML feature(s)');
  await fileInput.setInputFiles({ name: 'voi-intake.kmz', mimeType: 'application/vnd.google-earth.kmz', buffer: makeKmz(kml) });
  await expect(gis.locator('.gis-status')).toContainText('Imported and plotted 1 KMZ feature(s)');
});

test('PyQGIS DEM-to-CAD endpoint is registered and requires authentication', async ({ request }) => {
  const base = process.env.PYQGIS_API_URL;
  test.skip(!base, 'Remote PyQGIS integration checks run only when an explicit staging API URL is configured. The Windows desktop workflow verifies its bundled local runtime.');
  const response = await request.post(base + '/terrain/grid', {
    data: { userId: 'e2e-user', projectId: 'e2e-project', bbox: { west: 38.5, south: -3.4, east: 38.51, north: -3.39 }, maxDimension: 32 },
  });
  expect(response.status()).toBe(401);
});


test('Piping workspace exposes network connectivity and clash-validation commands', async ({ page }) => {
  await openV3CadWorkspace(page);
  const shell = page.frameLocator('iframe[title="AquaCAD Unified Workspace"]');
  await shell.getByLabel('Workspace').selectOption('Piping & Aqua');
  await shell.getByRole('tab', { name: 'Piping' }).click();
  await expect(shell.getByRole('button', { name: 'Build Network' })).toBeVisible();
  await expect(shell.getByRole('button', { name: 'Connectivity' })).toBeVisible();
  await expect(shell.getByRole('button', { name: 'Clash Detection' })).toBeVisible();
  await expect(shell.getByRole('button', { name: 'PID Check' })).toBeVisible();
});

test('P&ID, piping and Aqua tabs expose engineering drawing and deliverable commands', async ({ page }) => {
  await openV3CadWorkspace(page);
  const shell = page.frameLocator('iframe[title="AquaCAD Unified Workspace"]');
  await shell.getByLabel('Workspace').selectOption('Piping & Aqua');
  await shell.getByRole('tab', { name: 'P&ID' }).click();
  for (const tool of ['PID Line', 'Equipment Symbol', 'Valve Symbol', 'Instrument Bubble', 'Consistency Check', 'Line List', 'Equipment List']) {
    await expect(shell.getByRole('button', { name: tool }).first()).toBeVisible();
  }
  await shell.getByRole('tab', { name: 'Piping' }).click();
  for (const tool of ['Isometric', 'Spool', 'MTO', 'Spec Editor', 'Catalog Builder']) {
    await expect(shell.getByRole('button', { name: tool }).first()).toBeVisible();
  }
  await shell.getByRole('tab', { name: 'Aqua' }).click();
  await expect(shell.getByRole('button', { name: 'Profile' })).toBeVisible();
  await expect(shell.getByRole('button', { name: 'EPANET Export' })).toBeVisible();
});

test('project GIS drafts are saved separately and restored after project reopen', async ({ page }) => {
  test.setTimeout(180_000);
  const workspace = await prepareWorkspace(page);
  await page.goto('/?cadShell=react');
  await page.getByRole('button', { name: /Projects/ }).first().click();
  const draftsLoaded = page.waitForResponse(response =>
    response.url().endsWith('/gis-drafts') && response.request().method() === 'GET' && response.status() === 200
  );
  await page.getByRole('button', { name: /Voi Water Supply E2E/ }).click();
  await draftsLoaded;
  await page.getByRole('button', { name: 'GIS workspace', exact: true }).click();
  const gis = page.locator('.gis-ribbon-workspace');
  await expect(gis).toBeVisible();
  await expect(gis.locator('.gis-ribbon-tabs button[aria-selected="true"]')).toHaveText('Home');
  const gisDraftsCommand = gis.locator('.gis-ribbon-tools button').filter({ hasText: 'GIS drafts' });
  await expect(gisDraftsCommand).toBeVisible();
  await gisDraftsCommand.click();
  const draftPanel = gis.locator('.gis-ribbon-popup');
  await expect(draftPanel.getByText('Saved GIS drafts')).toBeVisible();
  await draftPanel.getByLabel('GIS draft name').fill('Voi Mainline Survey Draft');
  const gisDocumentSaved = page.waitForResponse(response =>
    response.url().endsWith('/docs/gis') &&
    response.request().method() === 'POST' &&
    response.status() === 200
  );
  await draftPanel.getByRole('button', { name: /New blank draft/ }).click();
  await expect(draftPanel.getByRole('button', { name: 'Open Voi Mainline Survey Draft', exact: true })).toBeVisible();
  // The draft list updates before the secondary project GIS document write finishes.
  // Wait for that write before asserting its persisted FeatureCollection.
  await gisDocumentSaved;
  expect(workspace.getSavedDocument('gis')?.featureCollection?.type).toBe('FeatureCollection');

  await page.reload();
  await page.getByRole('button', { name: /Projects/ }).first().click();
  const reopenedDraftsLoaded = page.waitForResponse(response =>
    response.url().endsWith('/gis-drafts') && response.request().method() === 'GET' && response.status() === 200
  );
  await page.getByRole('button', { name: /Voi Water Supply E2E/ }).click();
  await reopenedDraftsLoaded;
  await page.getByRole('button', { name: 'GIS workspace', exact: true }).click();
  const reopenedGis = page.locator('.gis-ribbon-workspace');
  await expect(reopenedGis).toBeVisible();
  await expect(reopenedGis.locator('.gis-ribbon-tabs button[aria-selected="true"]')).toHaveText('Home');
  const reopenedDraftsCommand = reopenedGis.locator('.gis-ribbon-tools button').filter({ hasText: 'GIS drafts' });
  await expect(reopenedDraftsCommand).toBeVisible();
  await reopenedDraftsCommand.click();
  const reopenedDraftPanel = reopenedGis.locator('.gis-ribbon-popup');
  await expect(reopenedDraftPanel.getByText('Saved GIS drafts')).toBeVisible();
  await expect(reopenedDraftPanel.getByRole('button', { name: 'Open Voi Mainline Survey Draft', exact: true })).toBeVisible();
  expect(workspace.getSavedDocument('gis')?.format).toBe('GeoJSON');
  expect(workspace.getSavedDocument('gis')?.featureCollection?.type).toBe('FeatureCollection');
});


test('project BOQ reconciles to saved hydraulic network and survives project reopen', async ({ page }) => {
  test.setTimeout(180_000);
  const network = {
    nodes: [
      { id: 'N1', kind: 'R', x: 0, y: 0 },
      { id: 'N2', kind: 'J', x: 100, y: 0 },
      { id: 'N3', kind: 'J', x: 200, y: 0 },
      { id: 'N4', kind: 'J', x: 100, y: 100 },
    ],
    links: [
      { id: 'P1', kind: 'pipe', from: 'N1', to: 'N2', length: 100, diameter: 110, material: 'HDPE', pressureClass: 'PN16' },
      { id: 'P2', kind: 'pipe', from: 'N2', to: 'N3', length: 50, diameter: 110, material: 'HDPE', pressureClass: 'PN16' },
      { id: 'P3', kind: 'pipe', from: 'N2', to: 'N4', length: 25, diameter: 110, material: 'HDPE', pressureClass: 'PN16' },
      { id: 'V1', kind: 'valve', valveType: 'PRV' },
      { id: 'PU1', kind: 'pump' },
    ],
  };
  const workspace = await prepareWorkspace(page, null, { hydraulic: { network } });
  await page.goto('/?cadShell=react');
  await page.getByRole('button', { name: /Projects/ }).first().click();
  const hydraulicLoaded = page.waitForResponse(response =>
    response.url().includes('/docs/hydraulic') && response.request().method() === 'GET' && response.status() === 200
  );
  await page.getByRole('button', { name: /Voi Water Supply E2E/ }).click();
  await hydraulicLoaded;
  await page.getByRole('button', { name: 'BOQ', exact: true }).click();
  const boqPanel = page.locator('.boq-panel');
  await expect(boqPanel.getByRole('heading', { name: 'Design-linked bill of quantities' })).toBeVisible();
  await boqPanel.getByRole('button', { name: 'Generate from design' }).click();
  const pipelineRow = boqPanel.getByRole('row', { name: /110 mm pipeline/ });
  await expect(pipelineRow).toBeVisible();
  await expect(pipelineRow.locator('input[type="number"]').first()).toHaveValue('175');
  await expect(boqPanel.getByRole('row', { name: /TEE/ })).toBeVisible();
  await expect(boqPanel.getByRole('row', { name: /PRV-V1/ })).toBeVisible();
  await boqPanel.getByRole('button', { name: 'Save BOQ to project' }).click();
  // Saving crosses the async project-document API boundary. Wait for the
  // mocked project store to receive the completed request before asserting it.
  await expect.poll(() => workspace.getSavedDocument('boq')?.items?.length ?? 0, { timeout: 15_000 }).toBe(4);
  expect(workspace.getSavedDocument('boq')?.items).toEqual(expect.arrayContaining([
    expect.objectContaining({ unit: 'm', quantity: 175, description: '110 mm pipeline · HDPE · PN16' }),
    expect.objectContaining({ code: 'TEE', quantity: 1 }),
    expect.objectContaining({ code: 'PRV-V1', quantity: 1 }),
  ]));

  await page.reload();
  await page.getByRole('button', { name: /Projects/ }).first().click();
  const reopenedHydraulicLoaded = page.waitForResponse(response =>
    response.url().includes('/docs/hydraulic') && response.request().method() === 'GET' && response.status() === 200
  );
  await page.getByRole('button', { name: /Voi Water Supply E2E/ }).click();
  await reopenedHydraulicLoaded;
  await page.getByRole('button', { name: 'BOQ', exact: true }).click();
  const reopenedBoq = page.locator('.boq-panel');
  const reopenedPipeline = reopenedBoq.getByRole('row', { name: /110 mm pipeline/ });
  await expect(reopenedPipeline).toBeVisible();
  await expect(reopenedPipeline.locator('input[type="number"]').first()).toHaveValue('175');
  await expect(reopenedBoq.getByRole('row', { name: /TEE/ })).toBeVisible();
  expect(workspace.getSavedDocument('boq')?.items).toHaveLength(4);
});


test('mobile engineer can open the OCCT AquaCAD shell and reach core drawing controls without page overflow', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openV3CadWorkspace(page);
  const shell = page.frameLocator('iframe[title="AquaCAD Unified Workspace"]');
  await expect(shell.locator('#vp canvas#cv')).toBeHidden();
  await expect(shell.locator('#vp [data-aquacad-occt-viewport="true"] canvas[aria-label="Open CASCADE 2D model space"]')).toBeVisible();
  await expect(shell.locator('#ci')).toBeVisible();
  await expect(shell.getByRole('tab', { name: 'Home' })).toBeVisible();
  const dimensions = await shell.locator('body').evaluate(el => ({
    scrollWidth: el.scrollWidth,
    clientWidth: el.clientWidth,
    scrollHeight: el.scrollHeight,
    clientHeight: el.clientHeight
  }));
  expect(dimensions.scrollWidth).toBeLessThanOrEqual(dimensions.clientWidth + 1);
  expect(dimensions.scrollHeight).toBeLessThanOrEqual(dimensions.clientHeight + 1);
});

test('advanced CAD command groups expose block, standards, inquiry, exchange and water workflows', async ({ page }) => {
  await openV3CadWorkspace(page);
  const shell = page.frameLocator('iframe[title="AquaCAD Unified Workspace"]');
  await shell.getByRole('tab', { name: 'Insert' }).click();
  for (const tool of ['Create Block', 'Edit Block', 'Define Attributes', 'Write Block', 'Attach', 'PDF Import', 'SVG Import', 'STEP Import', 'IGES Import', 'DXF Import']) {
    await expect(shell.getByRole('button', { name: tool }).first()).toBeVisible();
  }
  await shell.getByRole('tab', { name: 'Manage' }).click();
  for (const tool of ['User Interface', 'Tool Palettes', 'Edit Aliases', 'Workspaces', 'Configure Standards', 'Check Standards', 'Layer Translator', 'Purge', 'Audit']) {
    await expect(shell.getByRole('button', { name: tool }).first()).toBeVisible();
  }
  await shell.getByRole('tab', { name: 'Output' }).click();
  await expect(shell.getByRole('button', { name: 'Plot' }).first()).toBeVisible();
  await expect(shell.getByRole('button', { name: 'Export' }).first()).toBeVisible();
});

test('Measure inquiry exposes the volume measurement command in the OCCT shell', async ({ page }) => {
  await openV3CadWorkspace(page);
  const shell = page.frameLocator('iframe[title="AquaCAD Unified Workspace"]');
  await shell.getByRole('tab', { name: 'Home' }).click();
  await expect(shell.getByRole('button', { name: 'Measure' }).first()).toBeVisible();
  await shell.getByRole('button', { name: 'Measure options' }).click();
  await expect(page.getByRole('menuitem', { name: 'Volume', exact: true })).toBeVisible();
  await expect(shell.locator('#ci')).toBeVisible();
});

test('Aqua auto-route, clash validation and spool-output commands are available in the Piping workspace', async ({ page }) => {
  await openV3CadWorkspace(page);
  const shell = page.frameLocator('iframe[title="AquaCAD Unified Workspace"]');
  await shell.getByLabel('Workspace').selectOption('Piping & Aqua');
  await shell.getByRole('tab', { name: 'Piping' }).click();
  await expect(shell.getByRole('button', { name: 'Auto-Route' })).toBeVisible();
  await expect(shell.getByRole('button', { name: 'Clash Detection' })).toBeVisible();
  await expect(shell.getByRole('button', { name: 'Spool' })).toBeVisible();
  await expect(shell.getByRole('button', { name: 'MTO' })).toBeVisible();
  await expect(shell.locator('#ci')).toBeVisible();
});

test('AquaCAD unified command interpreter executes MOVE and preserves undo/redo transactions',async({page})=>{
  test.setTimeout(180_000);
  const workspace=await prepareWorkspace(page);
  await page.goto('/?cadEngine=occt');
  await page.getByRole('button',{name:/Projects/}).first().click();
  await page.getByRole('button',{name:/Voi Water Supply E2E/}).click();
  await page.getByRole('button',{name:/CAD & 3D workspace/}).click();
  const shell=page.frameLocator('iframe[title="AquaCAD Unified Workspace"]');
  const viewport=shell.locator('#vp [data-aquacad-occt-viewport="true"]');
  const canvas=viewport.locator('canvas[aria-label="Open CASCADE 2D model space"]');
  const command=shell.locator('#ci');
  const commandSuggestions=shell.locator('#sug');
  await expect(canvas).toBeVisible();
  await expect(viewport).toContainText('OCCT kernel ready',{timeout:90_000});
  await command.fill('LINE');await command.press('Enter');
  const dynamic=shell.getByLabel('Dynamic coordinate or polar input');
  // Use canvas-positioned geometry so the pick point is deterministic at any
  // viewport scale/zoom; command coordinates below still exercise the MOVE interpreter.
  const bounds=await canvas.boundingBox();
  expect(bounds).not.toBeNull();
  await canvas.click({position:{x:120,y:120}});
  await canvas.click({position:{x:168,y:120}});
  await expect(viewport).toContainText('1 entities');
  await command.fill('SELECT');await command.press('Enter');
  await canvas.click({position:{x:144,y:120}});
  await expect(viewport).toContainText('1 selected');
  await command.fill('MOVE');await command.press('Enter');
  await expect(viewport).toContainText('Specify base point');
  await dynamic.fill('0,0');await dynamic.press('Enter');
  await expect(viewport).toContainText('Specify destination point');
  await dynamic.fill('0,1');await dynamic.press('Enter');
  await expect(viewport).toContainText('MOVE completed for 1 selected object(s)');
  await command.fill('UNDO');await command.press('Enter');
  await expect(viewport).toContainText('Undo completed.');
  await command.fill('REDO');await command.press('Enter');
  await expect(viewport).toContainText('Redo completed.');
  await command.fill('QSAVE');await command.press('Enter');
  await expect.poll(()=>workspace.getSavedDocument('drawing')?.shapes?.length||0,{timeout:30_000}).toBe(1);
  await page.reload();
  await page.getByRole('button',{name:/Projects/}).first().click();
  await page.getByRole('button',{name:/Voi Water Supply E2E/}).click();
  await page.getByRole('button',{name:/CAD & 3D workspace/}).click();
  const reopenedShell=page.frameLocator('iframe[title="AquaCAD Unified Workspace"]');
  const reopenedViewport=reopenedShell.locator('#vp [data-aquacad-occt-viewport="true"]');
  await expect(reopenedViewport).toContainText('OCCT kernel ready',{timeout:90_000});
  await expect(reopenedViewport).toContainText('1 entities');
});


test('AquaCAD modify command workflows execute copy, rotate, mirror, scale and array geometry',async({page})=>{
  test.setTimeout(180_000);
  await prepareWorkspace(page);
  await page.goto('/?cadEngine=occt');
  await page.getByRole('button',{name:/Projects/}).first().click();
  await page.getByRole('button',{name:/Voi Water Supply E2E/}).click();
  await page.getByRole('button',{name:/CAD & 3D workspace/}).click();
  const shell=page.frameLocator('iframe[title="AquaCAD Unified Workspace"]');
  const viewport=shell.locator('#vp [data-aquacad-occt-viewport="true"]');
  const canvas=viewport.locator('canvas[aria-label="Open CASCADE 2D model space"]');
  const command=shell.locator('#ci');
  const commandSuggestions=shell.locator('#sug');
  await expect(canvas).toBeVisible();
  await expect(viewport).toContainText('OCCT kernel ready',{timeout:90_000});
  await command.fill('LINE');await command.press('Enter');
  await expect(commandSuggestions).toBeHidden();
  await canvas.click({position:{x:120,y:120}});
  await canvas.click({position:{x:168,y:120}});
  await expect(viewport).toContainText('1 entities');
  await command.fill('SELECT');await command.press('Enter');
  await canvas.click({position:{x:144,y:120}});
  await expect(viewport).toContainText('1 selected');
  const dynamic=shell.getByLabel('Dynamic coordinate or polar input');

  await command.fill('COPY');await command.press('Enter');
  await expect(viewport).toContainText('Specify base point');
  await dynamic.fill('0,0');await dynamic.press('Enter');
  await dynamic.fill('2,0');await dynamic.press('Enter');
  await expect(viewport).toContainText('COPY completed for 1 selected object(s)');
  await expect(viewport).toContainText('2 entities');

  await command.fill('ROTATE');await command.press('Enter');
  await expect(viewport).toContainText('Specify base point');
  await dynamic.fill('0,0');await dynamic.press('Enter');
  await dynamic.fill('90');await dynamic.press('Enter');
  await expect(viewport).toContainText('ROTATE completed for 1 selected object(s)');

  await command.fill('SCALE');await command.press('Enter');
  await expect(viewport).toContainText('Specify base point');
  await dynamic.fill('0,0');await dynamic.press('Enter');
  await dynamic.fill('2');await dynamic.press('Enter');
  await expect(viewport).toContainText('SCALE completed for 1 selected object(s)');

  await command.fill('MIRROR');await command.press('Enter');
  await expect(viewport).toContainText('first point of mirror line');
  await dynamic.fill('0,0');await dynamic.press('Enter');
  await dynamic.fill('0,1');await dynamic.press('Enter');
  await dynamic.fill('NO');await dynamic.press('Enter');
  await expect(viewport).toContainText('MIRROR completed for 1 selected object(s)');
  await expect(viewport).toContainText('3 entities');

  await command.fill('ARRAY');await command.press('Enter');
  await expect(viewport).toContainText('Enter number of rows');
  await dynamic.fill('2');await dynamic.press('Enter');
  await dynamic.fill('2');await dynamic.press('Enter');
  await dynamic.fill('2');await dynamic.press('Enter');
  await dynamic.fill('2');await dynamic.press('Enter');
  await expect(viewport).toContainText('ARRAY completed for 1 selected object(s)');
  await expect(viewport).toContainText('6 entities');

  await command.fill('POLARARRAY');await command.press('Enter');
  await expect(viewport).toContainText('Specify array centre');
  await dynamic.fill('0,0');await dynamic.press('Enter');
  await dynamic.fill('4');await dynamic.press('Enter');
  await dynamic.fill('360');await dynamic.press('Enter');
  await expect(viewport).toContainText('POLARARRAY completed for 1 selected object(s)');
  await expect(viewport).toContainText('9 entities');

});


test('OCCT staged drawing and annotation commands create editable document entities',async({page})=>{
  test.setTimeout(180_000);
  await prepareWorkspace(page);
  await page.goto('/?cadEngine=occt');
  await page.getByRole('button',{name:/Projects/}).first().click();
  await page.getByRole('button',{name:/Voi Water Supply E2E/}).click();
  await page.getByRole('button',{name:/CAD & 3D workspace/}).click();
  const shell=page.frameLocator('iframe[title="AquaCAD Unified Workspace"]');
  const viewport=shell.locator('#vp [data-aquacad-occt-viewport="true"]');
  const canvas=viewport.locator('canvas[aria-label="Open CASCADE 2D model space"]');
  const command=shell.locator('#ci');
  await expect(canvas).toBeVisible();
  await expect(viewport).toContainText('OCCT kernel ready',{timeout:90_000});
  const dynamic=shell.getByLabel('Dynamic coordinate or polar input');

  await command.fill('RECTANGLE');await command.press('Enter');
  await dynamic.fill('0,0');await dynamic.press('Enter');
  await expect(viewport).toContainText('rectangle length');
  await dynamic.fill('4');await dynamic.press('Enter');
  await expect(viewport).toContainText('rectangle width');
  await dynamic.fill('2');await dynamic.press('Enter');
  await expect(viewport).toContainText('1 entities');

  await command.fill('ARC');await command.press('Enter');
  await dynamic.fill('0,0');await dynamic.press('Enter');
  await dynamic.fill('1,1');await dynamic.press('Enter');
  await dynamic.fill('2,0');await dynamic.press('Enter');
  await expect(viewport).toContainText('2 entities');

  await command.fill('ELLIPSE');await command.press('Enter');
  await dynamic.fill('0,0');await dynamic.press('Enter');
  await dynamic.fill('4,0');await dynamic.press('Enter');
  await dynamic.fill('1');await dynamic.press('Enter');
  await expect(viewport).toContainText('3 entities');

  await command.fill('POLYGON');await command.press('Enter');
  await dynamic.fill('6');await dynamic.press('Enter');
  await dynamic.fill('5,5');await dynamic.press('Enter');
  await dynamic.fill('2');await dynamic.press('Enter');
  await expect(viewport).toContainText('Inscribed or circumscribed');
  await dynamic.fill('INSCRIBED');await dynamic.press('Enter');
  await expect(viewport).toContainText('4 entities');

  await command.fill('SPLINE');await command.press('Enter');
  await dynamic.fill('0,4');await dynamic.press('Enter');
  await dynamic.fill('1,5');await dynamic.press('Enter');
  await dynamic.fill('2,4');await dynamic.press('Enter');
  await dynamic.fill('FINISH');await dynamic.press('Enter');
  await expect(viewport).toContainText('5 entities');

  await command.fill('POINT');await command.press('Enter');
  await dynamic.fill('6,6');await dynamic.press('Enter');
  await expect(viewport).toContainText('7 entities');

  await command.fill('TEXT');await command.press('Enter');
  await dynamic.fill('1,6');await dynamic.press('Enter');
  await dynamic.fill('0.2');await dynamic.press('Enter');
  await dynamic.fill('VALVE CHAMBER');await dynamic.press('Enter');
  await expect(viewport).toContainText('8 entities');

  await command.fill('LEADER');await command.press('Enter');
  await dynamic.fill('2,6');await dynamic.press('Enter');
  await dynamic.fill('4,7');await dynamic.press('Enter');
  await dynamic.fill('DN150 HDPE');await dynamic.press('Enter');
  await expect(viewport).toContainText('11 entities');

  await command.fill('DIMLINEAR');await command.press('Enter');
  await dynamic.fill('0,0');await dynamic.press('Enter');
  await dynamic.fill('4,0');await dynamic.press('Enter');
  await dynamic.fill('2,-1');await dynamic.press('Enter');
  await expect(viewport).toContainText('19 entities');
  await command.fill('QSAVE');await command.press('Enter');
  const [plotDownload]=await Promise.all([page.waitForEvent('download'),(async()=>{await command.fill('PLOT SVG');await command.press('Enter');})()]);
  const plotPath=await plotDownload.path();expect(plotPath).toBeTruthy();
  const plotSvg=await readFile(plotPath,'utf8');
  expect(plotSvg).toContain('DN150 HDPE');expect(plotSvg).toContain('VALVE CHAMBER');
  expect(plotSvg).toContain('<path');
});


test('AquaCAD fillet and chamfer commands modify the selected polyline corner',async({page})=>{
  test.setTimeout(180_000);
  const workspace=await prepareWorkspace(page);
  await page.goto('/?cadEngine=occt');
  await page.getByRole('button',{name:/Projects/}).first().click();
  await page.getByRole('button',{name:/Voi Water Supply E2E/}).click();
  await page.getByRole('button',{name:/CAD & 3D workspace/}).click();
  const shell=page.frameLocator('iframe[title="AquaCAD Unified Workspace"]');
  const viewport=shell.locator('#vp [data-aquacad-occt-viewport="true"]');
  const canvas=viewport.locator('canvas[aria-label="Open CASCADE 2D model space"]');
  const command=shell.locator('#ci');
  await expect(canvas).toBeVisible();
  await expect(viewport).toContainText('OCCT kernel ready',{timeout:90_000});
  const dynamic=shell.getByLabel('Dynamic coordinate or polar input');

  await command.fill('POLYLINE');await command.press('Enter');
  await canvas.click({position:{x:120,y:120}});
  await canvas.click({position:{x:168,y:120}});
  await canvas.click({position:{x:168,y:168}});
  await dynamic.press('Enter');
  await expect(viewport).toContainText('1 entities');

  await command.fill('SELECT');await command.press('Enter');
  await canvas.click({position:{x:144,y:120}});
  await expect(viewport).toContainText('1 selected');

  await command.fill('FILLET');await command.press('Enter');
  await expect(viewport).toContainText('corner index');
  await dynamic.fill('2');await dynamic.press('Enter');
  await dynamic.fill('0.25');await dynamic.press('Enter');
  await expect(viewport).toContainText('FILLET completed for 1 selected object(s)');
  await command.fill('QSAVE');await command.press('Enter');
  await expect.poll(()=>workspace.getSavedDocument('drawing')?.shapes?.length??0,{timeout:30_000}).toBe(1);
  const afterFillet=workspace.getSavedDocument('drawing')?.shapes?.[0];
  expect(afterFillet?.type).toBe('polyline');
  expect(afterFillet?.bulges?.some(value=>Math.abs(value)>1e-8)).toBe(true);

  // Restore the straight source corner before testing CHAMFER independently.
  await command.fill('UNDO');await command.press('Enter');
  await expect(viewport).toContainText('Undo completed.');
  await command.fill('SELECT');await command.press('Enter');
  await canvas.click({position:{x:144,y:120}});
  await expect(viewport).toContainText('1 selected');

  await command.fill('CHAMFER');await command.press('Enter');
  await expect(viewport).toContainText('corner index');
  await dynamic.fill('2');await dynamic.press('Enter');
  await dynamic.fill('0.2');await dynamic.press('Enter');
  await expect(viewport).toContainText('CHAMFER completed for 1 selected object(s)');
  await command.fill('QSAVE');await command.press('Enter');
  const afterChamfer=workspace.getSavedDocument('drawing')?.shapes?.[0];
  expect(afterChamfer?.type).toBe('polyline');
  expect(afterChamfer?.points.length).toBeGreaterThan(3);
});


test('AquaCAD join, explode and erase commands update selected drawing entities',async({page})=>{
  test.setTimeout(180_000);
  const workspace=await prepareWorkspace(page);
  await page.goto('/?cadEngine=occt');
  await page.getByRole('button',{name:/Projects/}).first().click();
  await page.getByRole('button',{name:/Voi Water Supply E2E/}).click();
  await page.getByRole('button',{name:/CAD & 3D workspace/}).click();
  const shell=page.frameLocator('iframe[title="AquaCAD Unified Workspace"]');
  const viewport=shell.locator('#vp [data-aquacad-occt-viewport="true"]');
  const canvas=viewport.locator('canvas[aria-label="Open CASCADE 2D model space"]');
  const command=shell.locator('#ci');
  await expect(canvas).toBeVisible();
  await expect(viewport).toContainText('OCCT kernel ready',{timeout:90_000});
  const dynamic=shell.getByLabel('Dynamic coordinate or polar input');

  await command.fill('LINE');await command.press('Enter');
  await canvas.click({position:{x:120,y:120}});
  await canvas.click({position:{x:168,y:120}});
  await dynamic.press('Enter');
  await command.fill('LINE');await command.press('Enter');
  await canvas.click({position:{x:168,y:120}});
  await canvas.click({position:{x:168,y:168}});
  await dynamic.press('Enter');
  // Keep a third, unrelated entity to prove ERASE respects the selection set.
  await command.press('Escape'); // dismiss stale suggestions before starting the third LINE command
  await command.fill('LINE');await command.press('Enter');
  await canvas.click({position:{x:300,y:300}});
  await canvas.click({position:{x:340,y:300}});
  await dynamic.press('Enter');
  await expect(viewport).toContainText('3 entities');

  const selectBothLines=async()=>{
    await command.fill('DESELECT');await command.press('Enter');
    await command.fill('SELECT');await command.press('Enter');
    await canvas.click({position:{x:144,y:120}});
    await expect(viewport).toContainText('1 selected');
    await canvas.click({position:{x:168,y:144},modifiers:['Shift']});
    await expect(viewport).toContainText('2 selected');
  };
  // Force the last drawing transaction to persist before reading the saved document.
  // The viewport entity count can update before the debounced project save completes.
  await command.fill('QSAVE');await command.press('Enter');
  await expect.poll(
    ()=>workspace.getSavedDocument('drawing')?.shapes?.filter(shape=>shape.type==='line').length??0,
    {timeout:30_000}
  ).toBeGreaterThanOrEqual(3);
  const beforeJoin=workspace.getSavedDocument('drawing')?.shapes??[];
  const sourceLines=beforeJoin.filter(shape=>shape.type==='line').slice(-3);
  expect(sourceLines,'the test drawing must contain the two connected lines and one unrelated line').toHaveLength(3);
  const joinedSourceIds=sourceLines.slice(0,2).map(shape=>shape.id);
  const unrelatedLineId=sourceLines[2].id;
  await selectBothLines();
  await command.fill('JOIN');await command.press('Enter');
  // Verify the document transaction, not a brittle absolute entity count that
  // can vary with pre-existing project geometry.
  await expect(viewport).toContainText('JOIN completed',{timeout:15_000});
  await command.fill('QSAVE');await command.press('Enter');
  await expect.poll(()=>workspace.getSavedDocument('drawing')?.shapes?.some(shape=>shape.type==='polyline'&&shape.points.length===3)??false,{timeout:30_000}).toBe(true);
  const afterJoin=workspace.getSavedDocument('drawing')?.shapes??[];
  expect(afterJoin.some(shape=>joinedSourceIds.includes(shape.id))).toBe(false);
  expect(afterJoin.some(shape=>shape.id===unrelatedLineId)).toBe(true);
  const joined=afterJoin.find(shape=>!beforeJoin.some(previous=>previous.id===shape.id)&&shape.type==='polyline'&&shape.points.length===3);
  expect(joined,'JOIN must replace the two source lines with one connected polyline').toBeTruthy();

  await command.fill('DESELECT');await command.press('Enter');
  await command.fill('SELECT');await command.press('Enter');
  await canvas.click({position:{x:144,y:120}});
  await expect(viewport).toContainText('1 selected');
  await command.fill('EXPLODE');await command.press('Enter');
  await expect(viewport).toContainText('EXPLODE completed',{timeout:15_000});
  await command.fill('QSAVE');await command.press('Enter');
  const afterExplode=workspace.getSavedDocument('drawing')?.shapes??[];
  expect(afterExplode.some(shape=>shape.id===joined.id)).toBe(false);
  const explodedParts=afterExplode.filter(shape=>!afterJoin.some(previous=>previous.id===shape.id));
  expect(explodedParts).toHaveLength(2);
  expect(explodedParts.every(shape=>shape.type==='line')).toBe(true);
  const explodedIds=explodedParts.map(shape=>shape.id);

  await selectBothLines();
  await command.fill('ERASE');await command.press('Enter');
  await expect(viewport).toContainText('ERASE completed',{timeout:15_000});
  await command.fill('QSAVE');await command.press('Enter');
  const afterErase=workspace.getSavedDocument('drawing')?.shapes??[];
  expect(afterErase.some(shape=>explodedIds.includes(shape.id))).toBe(false);
  expect(afterErase.some(shape=>shape.id===unrelatedLineId)).toBe(true);
});


test('AquaCAD OFFSET supports straight lines and bulged polyline curves through the command interpreter',async({page})=>{
  test.setTimeout(180_000);
  const workspace=await prepareWorkspace(page);
  await page.goto('/?cadEngine=occt');
  await page.getByRole('button',{name:/Projects/}).first().click();
  await page.getByRole('button',{name:/Voi Water Supply E2E/}).click();
  await page.getByRole('button',{name:/CAD & 3D workspace/}).click();
  const shell=page.frameLocator('iframe[title="AquaCAD Unified Workspace"]');
  const viewport=shell.locator('#vp [data-aquacad-occt-viewport="true"]');
  const canvas=viewport.locator('canvas[aria-label="Open CASCADE 2D model space"]');
  const command=shell.locator('#ci');
  await expect(canvas).toBeVisible();
  await expect(viewport).toContainText('OCCT kernel ready',{timeout:90_000});
  await command.fill('LINE');await command.press('Enter');
  await canvas.click({position:{x:120,y:120}});
  await canvas.click({position:{x:168,y:120}});
  const dynamic=shell.getByLabel('Dynamic coordinate or polar input');
  await dynamic.press('Enter');
  await expect(viewport).toContainText('1 entities');

  await command.fill('OFFSET');await command.press('Enter');
  await expect(viewport).toContainText('Specify offset distance');
  await dynamic.fill('0.5');await dynamic.press('Enter');
  await expect(viewport).toContainText('Select object to offset');
  await canvas.click({position:{x:144,y:120}});
  await dynamic.press('Enter');
  await expect(viewport).toContainText('Specify side point');
  await dynamic.fill('0,1');await dynamic.press('Enter');
  await expect(viewport).toContainText('OFFSET completed');
  await expect(viewport).toContainText('2 entities');

  // Offset a true circular polyline segment by ID through the same command
  // interpreter; the resulting geometry must retain its non-zero bulge.
  await command.fill('PLINE');await command.press('Enter');
  await command.fill('300,160');await command.press('Enter');
  await command.fill('A');await command.press('Enter');
  await command.fill('305,165');await command.press('Enter');
  await command.fill('310,160');await command.press('Enter');
  await expect(viewport).toContainText('Specify next vertex or [Arc/Close/Undo]');
  await dynamic.press('Enter');
  await expect(viewport).toContainText('3 entities');
  await command.fill('QSAVE');await command.press('Enter');
  await expect.poll(()=>workspace.getSavedDocument('drawing')?.shapes?.length??0,{timeout:30_000}).toBe(3);
  const sourceArc=workspace.getSavedDocument('drawing')?.shapes?.find(entity=>entity.type==='polyline'&&entity.bulges?.some(value=>Math.abs(value)>1e-6));
  expect(sourceArc).toBeTruthy();

  await command.fill('OFFSET');await command.press('Enter');
  await dynamic.fill('0.5');await dynamic.press('Enter');
  await expect(viewport).toContainText('Select object to offset');
  await command.fill(sourceArc.id);await command.press('Enter');
  await expect(viewport).toContainText('Specify side point');
  await command.fill('300,170');await command.press('Enter');
  await expect(viewport).toContainText('OFFSET completed');
  await expect(viewport).toContainText('4 entities');
  await command.fill('QSAVE');await command.press('Enter');
  await expect.poll(()=>workspace.getSavedDocument('drawing')?.shapes?.length??0,{timeout:30_000}).toBe(4);
  const offsetArc=workspace.getSavedDocument('drawing')?.shapes?.find(entity=>entity.id!==sourceArc.id&&entity.type==='polyline'&&entity.bulges?.some(value=>Math.abs(value)>1e-6));
  expect(offsetArc,'OFFSET must preserve the source circular bulge in the created curve').toBeTruthy();
});

test('OCCT endpoint object snap locks canvas-picked geometry to the exact source endpoint',async({page})=>{
  test.setTimeout(180_000);
  const workspace=await prepareWorkspace(page);
  await page.goto('/?cadEngine=occt');
  await page.getByRole('button',{name:/Projects/}).first().click();
  await page.getByRole('button',{name:/Voi Water Supply E2E/}).click();
  await page.getByRole('button',{name:/CAD & 3D workspace/}).click();
  const shell=page.frameLocator('iframe[title="AquaCAD Unified Workspace"]');
  const viewport=shell.locator('#vp [data-aquacad-occt-viewport="true"]');
  const canvas=viewport.locator('canvas[aria-label="Open CASCADE 2D model space"]');
  const command=shell.locator('#ci');
  const dynamic=shell.getByLabel('Dynamic coordinate or polar input');
  await expect(canvas).toBeVisible();
  await expect(viewport).toContainText('OCCT kernel ready',{timeout:90_000});

  // First segment establishes a known endpoint at the second canvas click.
  await command.fill('LINE');await command.press('Enter');
  await canvas.click({position:{x:120,y:120}});
  await canvas.click({position:{x:180,y:120}});
  await dynamic.press('Enter');
  await expect(viewport).toContainText('1 entities');

  // Start the next segment 7 px away from the existing endpoint. With the
  // 12 px object-snap aperture enabled, the stored point must be the endpoint,
  // not the raw cursor position.
  await command.fill('LINE');await command.press('Enter');
  await canvas.click({position:{x:186,y:124}});
  await canvas.click({position:{x:230,y:164}});
  await dynamic.press('Enter');
  await expect(viewport).toContainText('2 entities');

  await command.fill('QSAVE');await command.press('Enter');
  await expect.poll(()=>workspace.getSavedDocument('drawing')?.shapes?.length??0,{timeout:30_000}).toBe(2);
  const drawing=workspace.getSavedDocument('drawing');
  const entities=drawing?.shapes??drawing?.entities??[];
  expect(entities.length).toBeGreaterThanOrEqual(2);
  const source=entities.find(shape=>shape.type==='line'&&shape.points?.length===2);
  expect(source).toBeTruthy();
  const snapped=entities.filter(shape=>shape.type==='line'&&shape.points?.length===2)
    .find(shape=>shape.id!==source.id&&shape.points.some(point=>
      Math.hypot(point.x-source.points[1].x,point.y-source.points[1].y)<1e-6));
  expect(snapped,'second line must share the exact first line endpoint').toBeTruthy();
});

test('OCCT MOVE and COPY preserve source geometry and apply exact base-to-target displacement',async({page})=>{
  test.setTimeout(180_000);
  const workspace=await prepareWorkspace(page);
  await page.goto('/?cadEngine=occt');
  await page.getByRole('button',{name:/Projects/}).first().click();
  await page.getByRole('button',{name:/Voi Water Supply E2E/}).click();
  await page.getByRole('button',{name:/CAD & 3D workspace/}).click();
  const shell=page.frameLocator('iframe[title="AquaCAD Unified Workspace"]');
  const viewport=shell.locator('#vp [data-aquacad-occt-viewport="true"]');
  const canvas=viewport.locator('canvas[aria-label="Open CASCADE 2D model space"]');
  const command=shell.locator('#ci');
  await expect(canvas).toBeVisible();
  await expect(viewport).toContainText('OCCT kernel ready',{timeout:90_000});

  await command.fill('LINE');await command.press('Enter');
  await canvas.click({position:{x:120,y:120}});
  await canvas.click({position:{x:168,y:120}});
  const dynamic=shell.getByLabel('Dynamic coordinate or polar input');
  await dynamic.press('Enter');
  await expect(viewport).toContainText('1 entities');
  await command.fill('QSAVE');await command.press('Enter');
  await expect.poll(()=>workspace.getSavedDocument('drawing')?.shapes?.length??0,{timeout:30_000}).toBe(1);
  const originalLine=workspace.getSavedDocument('drawing')?.shapes?.find(shape=>shape.type==='line')?.points;
  expect(originalLine).toHaveLength(2);

  // Select the line explicitly, then move it using two canvas points. The
  // viewport may auto-fit after edits, so verify translation/length invariants
  // instead of assuming a fixed pixel-to-model scale.
  await command.fill('SELECT');await command.press('Enter');
  await canvas.click({position:{x:144,y:120}});
  await expect(viewport).toContainText('1 object(s) selected.');
  await command.fill('MOVE');await command.press('Enter');
  await expect(viewport).toContainText('specify base point',{ignoreCase:true});
  await canvas.click({position:{x:120,y:120}});
  await expect(viewport).toContainText('specify destination point',{ignoreCase:true});
  await canvas.click({position:{x:140,y:140}});
  await expect(viewport).toContainText('MOVE completed');
  await expect(viewport).toContainText('1 entities');
  await command.fill('QSAVE');await command.press('Enter');
  await expect.poll(()=>{
    const line=workspace.getSavedDocument('drawing')?.shapes?.find(shape=>shape.type==='line');
    if(!line?.points||line.points.length!==2)return 0;
    return Math.hypot(line.points[0].x-originalLine[0].x,line.points[0].y-originalLine[0].y);
  },{timeout:30_000}).toBeGreaterThan(0);
  const movedSnapshot=workspace.getSavedDocument('drawing')?.shapes?.find(shape=>shape.type==='line');
  expect(movedSnapshot?.points).toHaveLength(2);
  const moveDx=movedSnapshot.points[0].x-originalLine[0].x,moveDy=movedSnapshot.points[0].y-originalLine[0].y;
  expect(Math.hypot(moveDx,moveDy)).toBeGreaterThan(0);
  expect(movedSnapshot.points[1].x-originalLine[1].x).toBeCloseTo(moveDx,5);
  expect(movedSnapshot.points[1].y-originalLine[1].y).toBeCloseTo(moveDy,5);
  expect(Math.hypot(movedSnapshot.points[1].x-movedSnapshot.points[0].x,movedSnapshot.points[1].y-movedSnapshot.points[0].y))
    .toBeCloseTo(Math.hypot(originalLine[1].x-originalLine[0].x,originalLine[1].y-originalLine[0].y),5);

  // Reselect the moved line and copy it using exact model-space coordinates.
  await command.fill('SELECT');await command.press('Enter');
  await canvas.click({position:{x:164,y:140}});
  await expect(viewport).toContainText('1 object(s) selected.');
  await command.fill('COPY');await command.press('Enter');
  await expect(viewport).toContainText('specify base point',{ignoreCase:true});
  await command.fill('0,0');await command.press('Enter');
  await expect(viewport).toContainText('specify second point',{ignoreCase:true});
  await command.fill('1,1');await command.press('Enter');
  await expect(viewport).toContainText('COPY completed');
  await expect(viewport).toContainText('2 entities');

  await command.fill('QSAVE');await command.press('Enter');
  // QSAVE crosses the iframe-to-parent persistence bridge; wait for the saved
  // document snapshot instead of reading the previous asynchronous snapshot.
  await expect.poll(()=>workspace.getSavedDocument('drawing')?.shapes?.length??0,{timeout:30_000}).toBe(2);
  const drawing=workspace.getSavedDocument('drawing');
  const entities=drawing?.shapes??drawing?.entities??[];
  const lines=entities.filter(shape=>shape.type==='line'&&shape.points?.length===2);
  expect(lines).toHaveLength(2);
  const ordered=lines.map(shape=>shape.points).sort((a,b)=>a[0].x-b[0].x);
  const moved=ordered[0],copied=ordered[1];
  // COPY used typed base (0,0) and target (1,1), so the copied entity must
  // retain an exact (+1,+1) model-space displacement independent of viewport zoom.
  expect(copied[0].x-moved[0].x).toBeCloseTo(1,5);
  expect(copied[0].y-moved[0].y).toBeCloseTo(1,5);
});


test('OCCT TRIM removes the clicked segment and EXTEND reaches the selected boundary endpoint',async({page})=>{
  test.setTimeout(180_000);
  const workspace=await prepareWorkspace(page);
  await page.goto('/?cadEngine=occt');
  await page.getByRole('button',{name:/Projects/}).first().click();
  await page.getByRole('button',{name:/Voi Water Supply E2E/}).click();
  await page.getByRole('button',{name:/CAD & 3D workspace/}).click();
  const shell=page.frameLocator('iframe[title="AquaCAD Unified Workspace"]');
  const viewport=shell.locator('#vp [data-aquacad-occt-viewport="true"]');
  const canvas=viewport.locator('canvas[aria-label="Open CASCADE 2D model space"]');
  const command=shell.locator('#ci');
  const dynamic=shell.getByLabel('Dynamic coordinate or polar input');
  await expect(canvas).toBeVisible();
  await expect(viewport).toContainText('OCCT kernel ready',{timeout:90_000});

  // TRIM: vertical boundary crosses a horizontal target. Clicking the left
  // segment must remove that segment and preserve the right segment.
  await command.fill('LINE');await command.press('Enter');
  await canvas.click({position:{x:144,y:80}});
  await canvas.click({position:{x:144,y:200}});
  await dynamic.press('Enter');
  await command.fill('LINE');await command.press('Enter');
  await canvas.click({position:{x:100,y:120}});
  await canvas.click({position:{x:188,y:120}});
  await dynamic.press('Enter');
  await expect(viewport).toContainText('2 entities');
  await command.fill('QSAVE');await command.press('Enter');
  await expect.poll(()=>workspace.getSavedDocument('drawing')?.shapes?.length??0,{timeout:30_000}).toBe(2);
  const beforeTrim=workspace.getSavedDocument('drawing')?.shapes??[];
  expect(beforeTrim).toHaveLength(2);
  const originalTarget=beforeTrim.find(entity=>entity.type==='line'&&Math.abs(entity.points[0].y-entity.points[1].y)<1e-6);
  expect(originalTarget).toBeTruthy();
  const originalBoundary=beforeTrim.find(entity=>entity.id!==originalTarget.id);
  expect(originalBoundary).toBeTruthy();
  await command.fill('SELECT');await command.press('Enter');
  await canvas.click({position:{x:144,y:100}});
  await expect(viewport).toContainText('1 object(s) selected.');
  await canvas.click({position:{x:120,y:120},modifiers:['Shift']});
  await expect(viewport).toContainText('2 object(s) selected.');
  await command.fill('TRIM');await command.press('Enter');
  await expect(viewport).toContainText('Select objects to trim');
  await canvas.click({position:{x:120,y:120}});
  await dynamic.press('Enter');
  await expect(viewport).toContainText('Specify the portion to remove');
  await canvas.click({position:{x:120,y:120}});
  await expect(viewport).toContainText('TRIM completed');
  const expectedTrimBoundaryX=originalBoundary.points[0].x;
  await command.fill('QSAVE');await command.press('Enter');
  // Shape count stays at two after TRIM, so waiting for count alone can read
  // the pre-trim snapshot before the asynchronous project-save bridge updates.
  await expect.poll(()=>workspace.getSavedDocument('drawing')?.shapes?.find(entity=>entity.id===originalTarget.id)?.points?.some(point=>Math.abs(point.x-expectedTrimBoundaryX)<1e-6)??false,{timeout:30_000}).toBe(true);
  let entities=workspace.getSavedDocument('drawing')?.shapes??[];
  expect(entities).toHaveLength(2);
  const boundary=entities.find(entity=>entity.id===originalBoundary.id);
  const trimmed=entities.find(entity=>entity.type==='line'&&entity.id!==boundary?.id);
  expect(boundary).toBeTruthy();
  expect(trimmed).toBeTruthy();
  expect(boundary.id).toBe(originalBoundary.id);
  expect(trimmed.id).toBe(originalTarget.id);
  const boundaryX=boundary.points[0].x;
  expect(trimmed.points.some(point=>Math.abs(point.x-boundaryX)<1e-6)).toBe(true);
  const retainedEnd=originalTarget.points.reduce((a,b)=>a.x>b.x?a:b);
  expect(trimmed.points.some(point=>Math.hypot(point.x-retainedEnd.x,point.y-retainedEnd.y)<1e-6)).toBe(true);

  // EXTEND: add a second target and boundary. Save their baseline geometry so
  // assertions use model coordinates rather than assuming canvas pixels equal
  // drawing units.
  await command.fill('LINE');await command.press('Enter');
  await canvas.click({position:{x:144,y:240}});
  await canvas.click({position:{x:180,y:240}});
  await dynamic.press('Enter');
  await command.fill('LINE');await command.press('Enter');
  await canvas.click({position:{x:200,y:200}});
  await canvas.click({position:{x:200,y:280}});
  await dynamic.press('Enter');
  await expect(viewport).toContainText('4 entities');
  await command.fill('QSAVE');await command.press('Enter');
  // QSAVE is asynchronous across the iframe-to-parent persistence bridge.
  // Wait for both new entities before inspecting the saved snapshot; otherwise
  // this test can read the pre-EXTEND drawing and falsely report no target.
  await expect.poll(()=>workspace.getSavedDocument('drawing')?.shapes?.length??0,{timeout:30_000}).toBe(4);
  const beforeExtend=workspace.getSavedDocument('drawing')?.shapes??[];
  const extendTarget=beforeExtend.find(entity=>entity.type==='line'&&Math.abs(entity.points[0].y-entity.points[1].y)<1e-6&&entity.id!==originalTarget.id);
  expect(extendTarget).toBeTruthy();
  const extendBoundary=beforeExtend.find(entity=>entity.type==='line'&&Math.abs(entity.points[0].x-entity.points[1].x)<1e-6&&entity.id!==originalBoundary.id);
  expect(extendBoundary).toBeTruthy();
  const originalExtendPoints=extendTarget.points.map(point=>({...point}));
  const extendBoundaryX=extendBoundary.points[0].x;
  await command.fill('DESELECT');await command.press('Enter');
  await command.fill('SELECT');await command.press('Enter');
  await canvas.click({position:{x:200,y:220}});
  await expect(viewport).toContainText('1 object(s) selected.');
  await canvas.click({position:{x:176,y:240},modifiers:['Shift']});
  await expect(viewport).toContainText('2 object(s) selected.');
  await command.fill('EXTEND');await command.press('Enter');
  await expect(viewport).toContainText('Select objects to extend');
  await canvas.click({position:{x:176,y:240}});
  await dynamic.press('Enter');
  await expect(viewport).toContainText('EXTEND completed');
  await command.fill('QSAVE');await command.press('Enter');
  await expect.poll(()=>workspace.getSavedDocument('drawing')?.shapes?.find(entity=>entity.id===extendTarget.id)?.points?.some(point=>Math.abs(point.x-extendBoundaryX)<1e-6)??false,{timeout:30_000}).toBe(true);
  entities=workspace.getSavedDocument('drawing')?.shapes??[];
  expect(entities).toHaveLength(4);
  const extended=entities.find(entity=>entity.id===extendTarget.id);
  expect(extended).toBeTruthy();
  expect(extended.points.some(point=>Math.abs(point.x-extendBoundaryX)<1e-6)).toBe(true);
  const untouchedEndpoint=originalExtendPoints.reduce((a,b)=>a.x<b.x?a:b);
  expect(extended.points.some(point=>Math.hypot(point.x-untouchedEndpoint.x,point.y-untouchedEndpoint.y)<1e-6)).toBe(true);
  expect(entities.find(entity=>entity.id===extendBoundary.id).points).toEqual(extendBoundary.points);
});

test('OCCT circles accept radius and diameter input and repaint visibly on the drawing canvas',async({page})=>{
  test.setTimeout(180_000);
  const workspace=await prepareWorkspace(page);
  await page.goto('/?cadEngine=occt');
  await page.getByRole('button',{name:/Projects/}).first().click();
  await page.getByRole('button',{name:/Voi Water Supply E2E/}).click();
  await page.getByRole('button',{name:/CAD & 3D workspace/}).click();
  const shell=page.frameLocator('iframe[title="AquaCAD Unified Workspace"]');
  const viewport=shell.locator('#vp [data-aquacad-occt-viewport="true"]');
  const canvas=viewport.locator('canvas[aria-label="Open CASCADE 2D model space"]');
  const command=shell.locator('#ci');
  const dynamic=shell.getByLabel('Dynamic coordinate or polar input');
  await expect(canvas).toBeVisible();
  await expect(viewport).toContainText('OCCT kernel ready',{timeout:90_000});

  const baselinePixels=await canvas.evaluate(element=>{
    const ctx=element.getContext('2d');
    return ctx?Array.from(ctx.getImageData(0,0,element.width,element.height).data):[];
  });

  // Radius workflow: centre then a numeric radius.
  await command.fill('CIRCLE');await command.press('Enter');
  await expect(viewport).toContainText('Specify centre point');
  await dynamic.fill('0,0');await dynamic.press('Enter');
  await expect(viewport).toContainText('Specify radius');
  await dynamic.fill('2');await dynamic.press('Enter');
  await expect(viewport).toContainText('CIRCLE: 1 OCCT drawing entity/entities committed.');
  await expect(viewport).toContainText('1 entities');

  // Diameter workflow: centre, D option, then numeric diameter.
  await command.fill('CIRCLE');await command.press('Enter');
  await dynamic.fill('5,0');await dynamic.press('Enter');
  await expect(viewport).toContainText('Specify radius');
  await dynamic.fill('D');await dynamic.press('Enter');
  await expect(viewport).toContainText('Specify circle diameter');
  await dynamic.fill('6');await dynamic.press('Enter');
  await expect(viewport).toContainText('CIRCLE: 1 OCCT drawing entity/entities committed.');
  await expect(viewport).toContainText('2 entities');

  // AutoCAD parity: Enter on an empty permanent command line repeats CIRCLE.
  await command.fill(''); await command.press('Enter');
  await expect(viewport).toContainText('Specify centre point');
  await dynamic.fill('10,0'); await dynamic.press('Enter');
  await dynamic.fill('1.5'); await dynamic.press('Enter');
  await expect(viewport).toContainText('CIRCLE: 1 OCCT drawing entity/entities committed.');
  await expect(viewport).toContainText('3 entities');

  await command.fill('QSAVE');await command.press('Enter');
  await expect.poll(()=>workspace.getSavedDocument('drawing')?.shapes?.length??0,{timeout:30_000}).toBe(3);
  const drawing=workspace.getSavedDocument('drawing');
  const circles=(drawing?.shapes??drawing?.entities??[]).filter(shape=>shape.type==='circle');
  expect(circles).toHaveLength(3);
  expect(circles.map(circle=>circle.radius).sort((a,b)=>a-b)).toEqual([1.5,2,3]);

  // Compare against the empty-canvas baseline instead of requiring an exact
  // stroke RGB value. Sub-pixel line weights are anti-aliased by Chromium, so
  // a correctly painted CAD stroke may not contain any pixel with the exact
  // layer colour even though it is visibly present.
  await expect.poll(()=>canvas.evaluate((element,baseline)=>{
    const ctx=element.getContext('2d');
    if(!ctx||baseline.length!==element.width*element.height*4)return 0;
    const pixels=ctx.getImageData(0,0,element.width,element.height).data;
    let changed=0;
    for(let i=0;i<pixels.length;i+=4){
      const delta=Math.abs(pixels[i]-baseline[i])+Math.abs(pixels[i+1]-baseline[i+1])+Math.abs(pixels[i+2]-baseline[i+2]);
      if(delta>45&&pixels[i+3]>0)changed++;
    }
    return changed;
  },baselinePixels)).toBeGreaterThan(20);
});


test('OCCT CIRCLE supports AutoCAD 2-point and 3-point construction methods', async ({ page }) => {
  test.setTimeout(180_000);
  const workspace = await prepareWorkspace(page);
  await page.goto('/?cadEngine=occt');
  await page.getByRole('button', { name: /Projects/ }).first().click();
  await page.getByRole('button', { name: /Voi Water Supply E2E/ }).click();
  await page.getByRole('button', { name: /CAD & 3D workspace/ }).click();

  const shell = page.frameLocator('iframe[title="AquaCAD Unified Workspace"]');
  const viewport = shell.locator('#vp [data-aquacad-occt-viewport="true"]');
  const command = shell.locator('#ci');
  const dynamic = shell.getByLabel('Dynamic coordinate or polar input');
  await expect(viewport).toContainText('OCCT kernel ready', { timeout: 90_000 });

  await command.fill('CIRCLE'); await command.press('Enter');
  await command.fill('2P'); await command.press('Enter');
  await expect(viewport).toContainText('first endpoint of circle diameter');
  await dynamic.fill('0,0'); await dynamic.press('Enter');
  await expect(viewport).toContainText('Specify second endpoint of circle diameter');
  await dynamic.fill('4,0'); await dynamic.press('Enter');
  await expect(viewport).toContainText('CIRCLE: 1 OCCT drawing entity/entities committed.', { timeout: 30_000 });

  await command.fill('CIRCLE'); await command.press('Enter');
  await command.fill('3P'); await command.press('Enter');
  await expect(viewport).toContainText('Specify first point on circle');
  await dynamic.fill('10,0'); await dynamic.press('Enter');
  await expect(viewport).toContainText('Specify second point on circle');
  await dynamic.fill('12,0'); await dynamic.press('Enter');
  await expect(viewport).toContainText('Specify third point on circle');
  await dynamic.fill('11,1'); await dynamic.press('Enter');
  // Each 2P/3P command commits one circle; the saved-document assertion below verifies the cumulative total.
  await expect(viewport).toContainText('CIRCLE: 1 OCCT drawing entity/entities committed.', { timeout: 30_000 });

  await command.fill('QSAVE'); await command.press('Enter');
  await expect.poll(() => workspace.getSavedDocument('drawing')?.shapes?.length || 0, {timeout:30_000}).toBe(2);
  const circles = workspace.getSavedDocument('drawing').shapes;
  expect(circles.map(shape => shape.type)).toEqual(['circle','circle']);
  expect(circles[0].points[0].x).toBeCloseTo(2,5);
  expect(circles[0].points[0].y).toBeCloseTo(0,5);
  expect(circles[0].radius).toBeCloseTo(2,5);
  expect(circles[1].points[0].x).toBeCloseTo(11,5);
  expect(circles[1].points[0].y).toBeCloseTo(0,5);
  expect(circles[1].radius).toBeCloseTo(1,5);
});


test('OCCT staged commands accept mouse-picked text height and rotation angle', async ({page}) => {
  test.setTimeout(180_000);
  const workspace=await prepareWorkspace(page);
  await page.goto('/?cadEngine=occt');
  await page.getByRole('button',{name:/Projects/}).first().click();
  await page.getByRole('button',{name:/Voi Water Supply E2E/}).click();
  await page.getByRole('button',{name:/CAD & 3D workspace/}).click();
  const shell=page.frameLocator('iframe[title="AquaCAD Unified Workspace"]');
  const viewport=shell.locator('#vp [data-aquacad-occt-viewport="true"]');
  const canvas=viewport.locator('canvas[aria-label="Open CASCADE 2D model space"]');
  const command=shell.locator('#ci');
  const dynamic=shell.getByLabel('Dynamic coordinate or polar input');
  await expect(canvas).toBeVisible();
  await expect(viewport).toContainText('OCCT kernel ready',{timeout:90_000});

  // This test verifies raw mouse distance measurement. The project fixture has
  // existing geometry near the text-height pick, so disable OSNAP explicitly;
  // endpoint snapping is covered independently by the dedicated OSNAP test.
  const osnap=shell.getByRole('button',{name:'OSNAP'});
  await expect(osnap).toHaveAttribute('aria-pressed','true');
  await osnap.click();
  await expect(osnap).toHaveAttribute('aria-pressed','false');

  // Read the viewport's actual world coordinates after each mouse click.
  // Pixel-to-model scale varies with the project viewport zoom, so the test
  // must compare the saved height with the measured world-space distance.
  const readWorldPoint=async()=>{
    const readout=shell.getByLabel('Drawing coordinate readout');
    await expect(readout).toBeVisible();
    const match=(await readout.innerText()).match(/X\s+(-?\d+(?:\.\d+)?)\s*m\s+Y\s+(-?\d+(?:\.\d+)?)\s*m/);
    expect(match,'world-coordinate readout should expose the pointer location').not.toBeNull();
    return {x:Number(match[1]),y:Number(match[2])};
  };

  // Text height is defined by the pointer distance from its insertion point.
  await command.fill('TEXT');await command.press('Enter');
  await canvas.click({position:{x:120,y:180}});
  const textInsertion=await readWorldPoint();
  await expect(viewport).toContainText('Specify text height');
  await canvas.click({position:{x:126,y:180}});
  const textHeightPoint=await readWorldPoint();
  const measuredTextHeight=Math.hypot(textHeightPoint.x-textInsertion.x,textHeightPoint.y-textInsertion.y);
  expect(measuredTextHeight).toBeGreaterThan(0);
  await expect(viewport).toContainText('Enter annotation text');
  await dynamic.fill('Mouse placed note');await dynamic.press('Enter');
  await expect(viewport).toContainText('TEXT: 1 OCCT drawing entity/entities committed.');

  // Create a line, select it with a mouse click, then set ROTATE's angle
  // with the pointer rather than typing a numeric angle.
  await command.fill('LINE');await command.press('Enter');
  await canvas.click({position:{x:120,y:120}});
  await canvas.click({position:{x:168,y:120}});
  await dynamic.press('Enter');
  await expect(viewport).toContainText('2 entities');
  await command.fill('SELECT');await command.press('Enter');
  await canvas.click({position:{x:144,y:120}});
  await expect(viewport).toContainText('1 object(s) selected.');
  await command.fill('ROTATE');await command.press('Enter');
  await expect(viewport).toContainText('Specify base point');
  await canvas.click({position:{x:120,y:120}});
  await expect(viewport).toContainText('Specify rotation angle');
  await canvas.click({position:{x:120,y:72}});
  await expect(viewport).toContainText('ROTATE completed');

  await command.fill('QSAVE');await command.press('Enter');
  await expect.poll(()=>workspace.getSavedDocument('drawing')?.shapes?.length??0,{timeout:30_000}).toBe(2);
  const entities=workspace.getSavedDocument('drawing')?.shapes??[];
  const note=entities.find(entity=>entity.annotation?.kind==='text');
  expect(note).toBeTruthy();
  expect(note.annotation.height).toBeCloseTo(measuredTextHeight,2);
  const line=entities.find(entity=>entity.type==='line'&&!entity.annotation);
  expect(line).toBeTruthy();
  const vector={x:line.points[1].x-line.points[0].x,y:line.points[1].y-line.points[0].y};
  expect(Math.abs(vector.y)).toBeGreaterThan(Math.abs(vector.x)*0.99);
});


test('OCCT hatch patterns and direct grip edits persist in the drawing',async({page})=>{
  test.setTimeout(180_000);
  const workspace=await prepareWorkspace(page);
  await page.goto('/?cadEngine=occt');
  await page.getByRole('button',{name:/Projects/}).first().click();
  await page.getByRole('button',{name:/Voi Water Supply E2E/}).click();
  await page.getByRole('button',{name:/CAD & 3D workspace/}).click();
  const shell=page.frameLocator('iframe[title="AquaCAD Unified Workspace"]');
  const viewport=shell.locator('#vp [data-aquacad-occt-viewport="true"]');
  const canvas=viewport.locator('canvas[aria-label="Open CASCADE 2D model space"]');
  const command=shell.locator('#ci');
  const dynamic=shell.getByLabel('Dynamic coordinate or polar input');
  await expect(canvas).toBeVisible();
  await expect(viewport).toContainText('OCCT kernel ready',{timeout:90_000});

  await command.fill('RECTANG');await command.press('Enter');
  await canvas.click({position:{x:210,y:80}});
  await canvas.click({position:{x:270,y:80}});
  await canvas.click({position:{x:270,y:120}});
  await expect(viewport).toContainText('1 OCCT drawing entity/entities committed.',{timeout:30_000});
  await command.fill('SELECT');await command.press('Enter');
  await canvas.click({position:{x:240,y:100}});
  await expect(viewport).toContainText('1 object(s) selected.');

  await command.fill('HATCH');await command.press('Enter');
  await expect(viewport).toContainText('Hatch pattern');
  await dynamic.fill('ANSI31');await dynamic.press('Enter');
  await expect(viewport).toContainText('Specify hatch scale');
  await dynamic.fill('1');await dynamic.press('Enter');
  await expect(viewport).toContainText('Specify hatch angle');
  await dynamic.fill('45');await dynamic.press('Enter');
  await expect(viewport).toContainText('HATCH applied to 1 boundary');

  await command.fill('QSAVE');await command.press('Enter');
  await expect.poll(()=>workspace.getSavedDocument('drawing')?.shapes?.length??0,{timeout:30_000}).toBe(1);
  const hatched=workspace.getSavedDocument('drawing')?.shapes?.[0];
  expect(hatched?.hatch).toMatchObject({pattern:'ANSI31',scale:1,angle:45});
  const before=hatched.points[1];
  await command.fill('SELECT');await command.press('Enter');
  await canvas.click({position:{x:240,y:100}});
  await expect(viewport).toContainText('1 object(s) selected.');

  // Selected-entity grips are drawn at geometry vertices. Drag the rectangle's
  // opposite corner and verify the edit is saved in model coordinates.
  await canvas.dragTo(canvas,{sourcePosition:{x:270,y:120},targetPosition:{x:300,y:150}});
  await command.fill('QSAVE');await command.press('Enter');
  await expect.poll(()=>workspace.getSavedDocument('drawing')?.shapes?.[0]?.points?.[1]?.x,{timeout:30_000}).not.toBe(before.x);
  const after=workspace.getSavedDocument('drawing')?.shapes?.[0];
  expect(after.points[1].x).not.toBe(before.x);
  expect(after.points[1].y).not.toBe(before.y);
  const [plotDownload]=await Promise.all([page.waitForEvent('download'),(async()=>{await command.fill('PLOT SVG');await command.press('Enter');})()]);
  const plotSvg=await readFile(await plotDownload.path(),'utf8');
  expect(plotSvg).toContain('<pattern');expect(plotSvg).toContain('url(#hatch-');
});


test('OCCT paper-space layouts, parametric constraints and advanced edit commands are connected',async({page})=>{
  test.setTimeout(180_000);
  const workspace=await prepareWorkspace(page);
  await page.goto('/?cadEngine=occt');
  await page.getByRole('button',{name:/Projects/}).first().click();
  await page.getByRole('button',{name:/Voi Water Supply E2E/}).click();
  await page.getByRole('button',{name:/CAD & 3D workspace/}).click();
  const shell=page.frameLocator('iframe[title="AquaCAD Unified Workspace"]');
  const viewport=shell.locator('#vp [data-aquacad-occt-viewport="true"]');
  const canvas=viewport.locator('canvas[aria-label="Open CASCADE 2D model space"]');
  const command=shell.locator('#ci');
  const dynamic=shell.getByLabel('Dynamic coordinate or polar input');
  await expect(canvas).toBeVisible();
  await expect(viewport).toContainText('OCCT kernel ready',{timeout:90_000});

  await command.fill('LINE');await command.press('Enter');
  await dynamic.fill('0,0');await dynamic.press('Enter');
  await dynamic.fill('10,0');await dynamic.press('Enter');
  await dynamic.press('Enter');
  await command.fill('QSAVE');await command.press('Enter');
  await expect.poll(()=>workspace.getSavedDocument('drawing')?.shapes?.length??0,{timeout:30_000}).toBe(1);
  const line=workspace.getSavedDocument('drawing').shapes[0];

  await command.fill('CONSTRAINT ADD HORIZONTAL '+line.id+':0 '+line.id+':1');await command.press('Enter');
  await expect(viewport).toContainText('HORIZONTAL constraint applied');
  await command.fill('CONSTRAINT ADD DISTANCE '+line.id+':0 '+line.id+':1 12');await command.press('Enter');
  await expect(viewport).toContainText('DISTANCE constraint applied');
  await command.fill('CONSTRAINT LIST');await command.press('Enter');
  await expect(viewport).toContainText('HORIZONTAL');
  await expect(viewport).toContainText('DISTANCE');
  await command.fill('QSAVE');await command.press('Enter');
  await expect.poll(()=>workspace.getSavedDocument('drawing')?.occtDocumentStore?.services?.constraints?.length??0,{timeout:30_000}).toBe(2);
  const constrained=workspace.getSavedDocument('drawing').shapes.find(shape=>shape.id===line.id);
  expect(Math.hypot(constrained.points[1].x-constrained.points[0].x,constrained.points[1].y-constrained.points[0].y)).toBeCloseTo(12,5);

  await command.fill('DIMSTYLE TEXTHEIGHT 0.25');await command.press('Enter');
  await command.fill('DIMSTYLE PRECISION 2');await command.press('Enter');
  await command.fill('DIMSTYLE SUFFIX mm');await command.press('Enter');
  await command.fill('DIMSTYLE LIST');await command.press('Enter');
  await expect(viewport).toContainText('precision 2');
  await command.fill('LAYOUT NEW Field A4');await command.press('Enter');
  await expect(viewport).toContainText('Paper layout Field created');
  await command.fill('LAYOUT VIEWPORT Field|20,20,120,80,50');await command.press('Enter');
  await expect(viewport).toContainText('Viewport geometry and scale updated');
  await command.fill('LAYOUT VIEWPORTCAMERA Field|Model viewport|2,3,15');await command.press('Enter');
  await expect(viewport).toContainText('Viewport Model viewport camera centre and rotation updated.');
  await command.fill('LAYOUT ADDVIEWPORT Field|150,120,100,70,25');await command.press('Enter');
  await expect(viewport).toContainText('Paper viewport Viewport 2 added');
  await command.fill('LAYOUT AUTOFIT Field|Viewport 2');await command.press('Enter');
  await expect(viewport).toContainText('Viewport Viewport 2 fitted to model extents.');
  await command.fill('LAYOUT ORIENTATION Field|PORTRAIT');await command.press('Enter');
  await expect(viewport).toContainText('Layout Field set to A4 portrait.');
  await command.fill('LAYOUT SHEET Field|A3');await command.press('Enter');
  await expect(viewport).toContainText('Layout Field set to A3 portrait.');
  await command.fill('LAYOUT SET Field');await command.press('Enter');
  await expect(viewport).toContainText('Active paper layout: Field');
  await command.fill('LAYOUT TITLE Field|Water Supply Network|Voi Water Supply|Engineer|WS-001|A');await command.press('Enter');
  await expect(viewport).toContainText('Title block saved for Field.');
  const [preview]=await Promise.all([page.waitForEvent('popup'),(async()=>{await command.fill('LAYOUT PREVIEW Field');await command.press('Enter');})()]);
  await preview.waitForLoadState();await expect(preview.locator('svg')).toBeVisible();await preview.close();
  await expect(viewport).toContainText('Paper-space preview opened for Field using saved viewport scales and centres.');
  const [download]=await Promise.all([
    page.waitForEvent('download'),
    (async()=>{await command.fill('PLOT SVG');await command.press('Enter');})()
  ]);
  expect(download.suggestedFilename()).toMatch(/field.*\.svg$/);
  await expect(viewport).toContainText('SVG sheet exported');
  await command.fill('QSAVE');await command.press('Enter');
  await expect.poll(()=>workspace.getSavedDocument('drawing')?.occtDocumentStore?.services?.activeLayoutId,{timeout:30_000}).not.toBeUndefined();
  expect(workspace.getSavedDocument('drawing').occtDocumentStore.services.dimensionStyle).toMatchObject({textHeight:0.25,precision:2,suffix:'mm'});
  expect(workspace.getSavedDocument('drawing').occtDocumentStore.services.layouts[0].name).toBe('Field');
  expect(workspace.getSavedDocument('drawing').occtDocumentStore.services.layouts[0]).toMatchObject({sheet:'A3',orientation:'portrait',widthMm:297,heightMm:420});
  expect(workspace.getSavedDocument('drawing').occtDocumentStore.services.layouts[0].viewports).toHaveLength(2);
  expect(workspace.getSavedDocument('drawing').occtDocumentStore.services.layouts[0].viewports[0]).toMatchObject({center:{x:2,y:3},rotationDeg:15});
  expect(workspace.getSavedDocument('drawing').occtDocumentStore.services.layouts[0].titleBlock).toMatchObject({title:'Water Supply Network',project:'Voi Water Supply',drawingNumber:'WS-001',revision:'A'});
});

test('OCCT XREF attaches, renders, hides, reloads, locks and detaches an external DXF',async({page})=>{
  test.setTimeout(180_000);
  const workspace=await prepareWorkspace(page);
  await page.goto('/?cadEngine=occt');
  await page.getByRole('button',{name:/Projects/}).first().click();
  await page.getByRole('button',{name:/Voi Water Supply E2E/}).click();
  await page.getByRole('button',{name:/CAD & 3D workspace/}).click();
  const shell=page.frameLocator('iframe[title="AquaCAD Unified Workspace"]');
  const viewport=shell.locator('#vp [data-aquacad-occt-viewport="true"]');
  const canvas=viewport.locator('canvas[aria-label="Open CASCADE 2D model space"]');
  const command=shell.locator('#ci');
  await expect(canvas).toBeVisible();
  await expect(viewport).toContainText('OCCT kernel ready',{timeout:90_000});
  const dxf=[
    '0','SECTION','2','HEADER','9','$ACADVER','1','AC1015','9','$INSUNITS','70','6','0','ENDSEC',
    '0','SECTION','2','TABLES','0','TABLE','2','LAYER','70','1','0','LAYER','2','0','70','0','62','7','6','CONTINUOUS','0','ENDTAB','0','ENDSEC',
    '0','SECTION','2','ENTITIES','0','LINE','8','0','10','0','20','0','11','10','21','0','0','ENDSEC','0','EOF'
  ].join('\n');
  const attachChooser=page.waitForEvent('filechooser');
  await command.fill('XREF ATTACH 5,10 2 90');await command.press('Enter');
  const chooser=await attachChooser;
  await chooser.setFiles({name:'BasePlan.dxf',mimeType:'application/dxf',buffer:Buffer.from(dxf)});
  await expect(viewport).toContainText('XREF attached: BasePlan',{timeout:30_000});
  await expect(viewport).toContainText('1 entities');
  await expect.poll(()=>workspace.getSavedDocument('drawing')?.occtDocumentStore?.services?.xrefs?.length??0,{timeout:30_000}).toBe(1);
  expect(workspace.getSavedDocument('drawing').occtDocumentStore.services.xrefs[0]).toMatchObject({insertion:{x:5,y:10},scale:{x:2,y:2},rotationDeg:90});
  const referenced=workspace.getSavedDocument('drawing').shapes[0];
  expect(referenced.points[0].x).toBeCloseTo(5,10);expect(referenced.points[0].y).toBeCloseTo(10,10);expect(referenced.points[1].x).toBeCloseTo(5,10);expect(referenced.points[1].y).toBeCloseTo(30,10);
  await command.fill('XREF LIST');await command.press('Enter');
  await expect(viewport).toContainText('BasePlan [resolved]');
  await command.fill('XREF HIDE BasePlan');await command.press('Enter');
  await expect(viewport).toContainText('hidden from model space');
  await command.fill('XREF SHOW BasePlan');await command.press('Enter');
  await expect(viewport).toContainText('shown.');
  await command.fill('XREF LOCK BasePlan');await command.press('Enter');
  await expect(viewport).toContainText('locked.');
  await command.fill('XREF UNLOCK BasePlan');await command.press('Enter');
  await expect(viewport).toContainText('unlocked.');
  const reloadChooser=page.waitForEvent('filechooser');
  await command.fill('XREF RELOAD BasePlan');await command.press('Enter');
  const reload=await reloadChooser;
  await reload.setFiles({name:'BasePlan.dxf',mimeType:'application/dxf',buffer:Buffer.from(dxf)});
  await expect(viewport).toContainText('XREF reloaded: BasePlan',{timeout:30_000});
  await command.fill('XREF DETACH BasePlan');await command.press('Enter');
  await expect(viewport).toContainText('XREF BasePlan detached.');
  await command.fill('QSAVE');await command.press('Enter');
  await expect.poll(()=>workspace.getSavedDocument('drawing')?.occtDocumentStore?.services?.xrefs?.length??-1,{timeout:30_000}).toBe(0);
  expect(workspace.getSavedDocument('drawing')?.shapes??[]).toHaveLength(0);
});


test('OCCT LENGTHEN DIVIDE BREAK and ALIGN execute through the shared command interpreter',async({page})=>{
  test.setTimeout(180_000);
  const workspace=await prepareWorkspace(page);
  await page.goto('/?cadEngine=occt');
  await page.getByRole('button',{name:/Projects/}).first().click();
  await page.getByRole('button',{name:/Voi Water Supply E2E/}).click();
  await page.getByRole('button',{name:/CAD & 3D workspace/}).click();
  const shell=page.frameLocator('iframe[title="AquaCAD Unified Workspace"]');
  const viewport=shell.locator('#vp [data-aquacad-occt-viewport="true"]');
  const canvas=viewport.locator('canvas[aria-label="Open CASCADE 2D model space"]');
  const command=shell.locator('#ci');
  const dynamic=shell.getByLabel('Dynamic coordinate or polar input');
  await expect(canvas).toBeVisible();
  await expect(viewport).toContainText('OCCT kernel ready',{timeout:90_000});

  await command.fill('LINE');await command.press('Enter');
  await canvas.click({position:{x:120,y:120}});
  await canvas.click({position:{x:200,y:120}});
  await dynamic.press('Enter');
  await command.fill('QSAVE');await command.press('Enter');
  await expect.poll(()=>workspace.getSavedDocument('drawing')?.shapes?.length??0,{timeout:30_000}).toBe(1);
  const original=workspace.getSavedDocument('drawing').shapes[0];
  const originalLength=Math.hypot(original.points[1].x-original.points[0].x,original.points[1].y-original.points[0].y);

  await command.fill('SELECT');await command.press('Enter');
  await canvas.click({position:{x:128,y:120}});
  await expect(viewport).toContainText('1 object(s) selected.');
  await command.fill('LENGTHEN');await command.press('Enter');
  await dynamic.fill('2');await dynamic.press('Enter');
  await expect(viewport).toContainText('LENGTHEN completed');
  await command.fill('QSAVE');await command.press('Enter');
  await expect.poll(()=>workspace.getSavedDocument('drawing')?.shapes?.[0]?.points?.[1]?.x,{timeout:30_000}).not.toBe(original.points[1].x);
  const lengthened=workspace.getSavedDocument('drawing').shapes[0];
  expect(Math.hypot(lengthened.points[1].x-lengthened.points[0].x,lengthened.points[1].y-lengthened.points[0].y)).toBeCloseTo(originalLength+2,4);

  await command.fill('DESELECT');await command.press('Enter');
  await command.fill('SELECT');await command.press('Enter');
  await canvas.click({position:{x:128,y:120}});
  await command.fill('DIVIDE');await command.press('Enter');
  await dynamic.fill('4');await dynamic.press('Enter');
  await expect(viewport).toContainText('DIVIDE completed');
  await command.fill('QSAVE');await command.press('Enter');
  await expect.poll(()=>workspace.getSavedDocument('drawing')?.shapes?.length??0,{timeout:30_000}).toBe(4);
  expect(workspace.getSavedDocument('drawing').shapes.filter(shape=>shape.type==='circle')).toHaveLength(3);

  await command.fill('DESELECT');await command.press('Enter');
  await command.fill('SELECT');await command.press('Enter');
  await canvas.click({position:{x:128,y:120}});
  await command.fill('BREAK');await command.press('Enter');
  const beforeBreak=workspace.getSavedDocument('drawing').shapes.find(shape=>shape.type==='line');
  const first={x:beforeBreak.points[0].x+(beforeBreak.points[1].x-beforeBreak.points[0].x)*0.3,y:beforeBreak.points[0].y+(beforeBreak.points[1].y-beforeBreak.points[0].y)*0.3};
  const second={x:beforeBreak.points[0].x+(beforeBreak.points[1].x-beforeBreak.points[0].x)*0.6,y:beforeBreak.points[0].y+(beforeBreak.points[1].y-beforeBreak.points[0].y)*0.6};
  await dynamic.fill(first.x+','+first.y);await dynamic.press('Enter');
  await dynamic.fill(second.x+','+second.y);await dynamic.press('Enter');
  await expect(viewport).toContainText('BREAK completed');
  await command.fill('QSAVE');await command.press('Enter');
  await expect.poll(()=>workspace.getSavedDocument('drawing')?.shapes?.filter(shape=>shape.type==='line').length??0,{timeout:30_000}).toBe(2);

  const segment=workspace.getSavedDocument('drawing').shapes.find(shape=>shape.type==='line');
  await command.fill('DESELECT');await command.press('Enter');
  await command.fill('SELECT');await command.press('Enter');
  await canvas.click({position:{x:128,y:120}});
  await command.fill('ALIGN');await command.press('Enter');
  const a=segment.points[0],b=segment.points[1],length=Math.hypot(b.x-a.x,b.y-a.y);
  for(const value of [a.x+','+a.y,b.x+','+b.y,'20,20',(20+length)+',20','NO']){
    await dynamic.fill(value);await dynamic.press('Enter');
  }
  await expect(viewport).toContainText('ALIGN completed');
  await command.fill('QSAVE');await command.press('Enter');
  await expect.poll(()=>workspace.getSavedDocument('drawing')?.shapes?.find(shape=>shape.id===segment.id)?.points?.[0]?.x,{timeout:30_000}).toBeCloseTo(20,3);
});


test('OCCT PLOT PDF honours fit-to-page and monochrome plot settings',async({page})=>{
  test.setTimeout(180_000);
  await prepareWorkspace(page);
  await page.goto('/?cadEngine=occt');
  await page.getByRole('button',{name:/Projects/}).first().click();
  await page.getByRole('button',{name:/Voi Water Supply E2E/}).click();
  await page.getByRole('button',{name:/CAD & 3D workspace/}).click();
  const shell=page.frameLocator('iframe[title="AquaCAD Unified Workspace"]');
  const viewport=shell.locator('#vp [data-aquacad-occt-viewport="true"]');
  const canvas=viewport.locator('canvas[aria-label="Open CASCADE 2D model space"]');
  const command=shell.locator('#ci');
  await expect(canvas).toBeVisible();
  await expect(viewport).toContainText('OCCT kernel ready',{timeout:90_000});
  await command.fill('LINE');await command.press('Enter');
  await canvas.click({position:{x:90,y:100}});
  await canvas.click({position:{x:190,y:100}});
  await shell.getByLabel('Dynamic coordinate or polar input').press('Enter');
  const [download]=await Promise.all([
    page.waitForEvent('download'),
    (async()=>{await command.fill('PLOT PDF FIT MONOCHROME');await command.press('Enter');})()
  ]);
  expect(download.suggestedFilename()).toMatch(/aquacad-.*\.pdf$/);
  await expect(viewport).toContainText('PDF sheet exported',{timeout:30_000});
});


test('OCCT precision modes are available from the shared command line',async({page})=>{
  test.setTimeout(180_000);
  await prepareWorkspace(page);
  await page.goto('/?cadEngine=occt');
  await page.getByRole('button',{name:/Projects/}).first().click();
  await page.getByRole('button',{name:/Voi Water Supply E2E/}).click();
  await page.getByRole('button',{name:/CAD & 3D workspace/}).click();
  const shell=page.frameLocator('iframe[title="AquaCAD Unified Workspace"]');
  const viewport=shell.locator('#vp [data-aquacad-occt-viewport="true"]');
  const command=shell.locator('#ci');
  const dynamic=shell.getByLabel('Dynamic coordinate or polar input');
  await expect(viewport).toContainText('OCCT kernel ready',{timeout:90_000});
  await command.fill('OSNAP');await command.press('Enter');
  await expect(viewport).toContainText('Object snap mode toggled.');
  await expect(viewport).toContainText('OSNAP off');
  await command.fill('ORTHO');await command.press('Enter');
  await expect(viewport).toContainText('ORTHO ON');
  await command.fill('POLAR');await command.press('Enter');
  await expect(viewport).toContainText('POLAR ON');
  await command.fill('GRID');await command.press('Enter');
  await expect(viewport).toContainText('Grid display toggled.');
  await command.fill('SNAP');await command.press('Enter');
  await expect(viewport).toContainText('Grid snap toggled.');
  await command.fill('LINE');await command.press('Enter');
  await expect(dynamic).toBeVisible();
  await command.fill('DYNMODE');await command.press('Enter');
  await expect(viewport).toContainText('Dynamic input mode toggled.');
  await expect(dynamic).toHaveCount(0);
  await command.fill('DYNMODE');await command.press('Enter');
  await expect(viewport).toContainText('Dynamic input mode toggled.');
  await command.fill('LINE');await command.press('Enter');
  await expect(dynamic).toBeVisible();
  await page.keyboard.press('Escape');
});


test('OCCT drawing units convert typed coordinates into metre-based model geometry',async({page})=>{
  test.setTimeout(180_000);
  const workspace=await prepareWorkspace(page);
  await page.goto('/?cadEngine=occt');
  await page.getByRole('button',{name:/Projects/}).first().click();
  await page.getByRole('button',{name:/Voi Water Supply E2E/}).click();
  await page.getByRole('button',{name:/CAD & 3D workspace/}).click();
  const shell=page.frameLocator('iframe[title="AquaCAD Unified Workspace"]');
  const viewport=shell.locator('#vp [data-aquacad-occt-viewport="true"]');
  const command=shell.locator('#ci');
  const dynamic=shell.getByLabel('Dynamic coordinate or polar input');
  await expect(viewport).toContainText('OCCT kernel ready',{timeout:90_000});
  await command.fill('UNITS MM 2 1');await command.press('Enter');
  await expect(viewport).toContainText('Drawing units set to MM');
  await command.fill('LINE');await command.press('Enter');
  await dynamic.fill('0,0');await dynamic.press('Enter');
  await dynamic.fill('1000,0');await dynamic.press('Enter');
  await dynamic.press('Enter');
  await command.fill('QSAVE');await command.press('Enter');
  await expect.poll(()=>workspace.getSavedDocument('drawing')?.shapes?.length??0,{timeout:30_000}).toBe(1);
  const line=workspace.getSavedDocument('drawing').shapes[0];
  expect(line.points[0]).toEqual({x:0,y:0});
  expect(line.points[1].x).toBeCloseTo(1,8);
  expect(workspace.getSavedDocument('drawing').occtDocumentStore.services.units).toMatchObject({displayUnits:'mm',linearPrecision:2,angularPrecision:1});
});


test('OCCT REVERSE and MATCHPROP execute through the unified selection workflow',async({page})=>{
  test.setTimeout(180_000);
  const workspace=await prepareWorkspace(page);
  await page.goto('/?cadEngine=occt');
  await page.getByRole('button',{name:/Projects/}).first().click();
  await page.getByRole('button',{name:/Voi Water Supply E2E/}).click();
  await page.getByRole('button',{name:/CAD & 3D workspace/}).click();
  const shell=page.frameLocator('iframe[title="AquaCAD Unified Workspace"]');
  const viewport=shell.locator('#vp [data-aquacad-occt-viewport="true"]');
  const canvas=viewport.locator('canvas[aria-label="Open CASCADE 2D model space"]');
  const command=shell.locator('#ci'),dynamic=shell.getByLabel('Dynamic coordinate or polar input');
  await expect(canvas).toBeVisible();await expect(viewport).toContainText('OCCT kernel ready',{timeout:90_000});
  await command.fill('LAYER NEW SOURCE');await command.press('Enter');
  await command.fill('LAYER SET SOURCE');await command.press('Enter');
  await command.fill('LINE');await command.press('Enter');
  await canvas.click({position:{x:120,y:120}});await canvas.click({position:{x:200,y:120}});await dynamic.press('Enter');
  await command.fill('LAYER SET 0');await command.press('Enter');
  await command.fill('LINE');await command.press('Enter');
  await canvas.click({position:{x:120,y:180}});await canvas.click({position:{x:200,y:180}});await dynamic.press('Enter');
  await command.fill('QSAVE');await command.press('Enter');
  await expect.poll(()=>workspace.getSavedDocument('drawing')?.shapes?.length??0,{timeout:30_000}).toBe(2);
  const [source,target]=workspace.getSavedDocument('drawing').shapes;
  const sourceStart={...source.points[0]},sourceEnd={...source.points[1]};
  await command.fill('SELECT');await command.press('Enter');await canvas.click({position:{x:145,y:120}});
  await expect(viewport).toContainText('1 object(s) selected.');
  await command.fill('REVERSE');await command.press('Enter');
  await expect(viewport).toContainText('REVERSE completed');
  await command.fill('QSAVE');await command.press('Enter');
  await expect.poll(()=>workspace.getSavedDocument('drawing')?.shapes?.[0]?.points?.[0]?.x,{timeout:30_000}).toBe(sourceEnd.x);
  expect(workspace.getSavedDocument('drawing').shapes.find(shape=>shape.id===source.id).points).toEqual([sourceEnd,sourceStart]);
  await command.fill('DESELECT');await command.press('Enter');
  await command.fill('SELECT');await command.press('Enter');await canvas.click({position:{x:145,y:120}});
  await command.fill('MATCHPROP');await command.press('Enter');
  await expect(viewport).toContainText('Select destination objects');
  await canvas.click({position:{x:145,y:180}});await dynamic.press('Enter');
  await expect(viewport).toContainText('MATCHPROP copied source properties');
  await command.fill('QSAVE');await command.press('Enter');
  await expect.poll(()=>workspace.getSavedDocument('drawing')?.shapes?.find(shape=>shape.id===target.id)?.layer,{timeout:30_000}).toBe('SOURCE');
});


test('OCCT XREF imports SVG vector underlays into the external-reference lifecycle',async({page})=>{
  test.setTimeout(180_000);
  const workspace=await prepareWorkspace(page);
  await page.goto('/?cadEngine=occt');
  await page.getByRole('button',{name:/Projects/}).first().click();
  await page.getByRole('button',{name:/Voi Water Supply E2E/}).click();
  await page.getByRole('button',{name:/CAD & 3D workspace/}).click();
  const shell=page.frameLocator('iframe[title="AquaCAD Unified Workspace"]');
  const viewport=shell.locator('#vp [data-aquacad-occt-viewport="true"]');
  const canvas=viewport.locator('canvas[aria-label="Open CASCADE 2D model space"]');
  const command=shell.locator('#ci');
  await expect(canvas).toBeVisible();await expect(viewport).toContainText('OCCT kernel ready',{timeout:90_000});
  const svg='<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><line x1="10" y1="10" x2="90" y2="10"/><circle cx="50" cy="50" r="12"/><polygon points="10,80 90,80 50,95"/></svg>';
  const chooserEvent=page.waitForEvent('filechooser');
  await command.fill('XREF ATTACH 3,4 1 0');await command.press('Enter');
  const chooser=await chooserEvent;
  await chooser.setFiles({name:'site-underlay.svg',mimeType:'image/svg+xml',buffer:Buffer.from(svg)});
  await expect(viewport).toContainText('XREF attached: site-underlay',{timeout:30_000});
  await expect.poll(()=>workspace.getSavedDocument('drawing')?.occtDocumentStore?.services?.xrefs?.length??0,{timeout:30_000}).toBe(1);
  expect(workspace.getSavedDocument('drawing').shapes.length).toBeGreaterThanOrEqual(3);
  await command.fill('XREF HIDE site-underlay');await command.press('Enter');
  await expect(viewport).toContainText('hidden from model space');
  await command.fill('XREF DETACH site-underlay');await command.press('Enter');
  await expect(viewport).toContainText('detached.');
  await expect.poll(()=>workspace.getSavedDocument('drawing')?.occtDocumentStore?.services?.xrefs?.length??-1,{timeout:30_000}).toBe(0);
});


test('EPANET Send to AquaCAD transfers network geometry, hydraulic properties and simulation results', async ({ page }) => {
  test.setTimeout(180_000);
  const workspace = await prepareWorkspace(page);
  await page.goto('/');
  await page.getByRole('button', { name: /Projects/ }).first().click();
  await page.getByRole('button', { name: /Voi Water Supply E2E/ }).click();
  await page.getByRole('button', { name: /Engineering tools/ }).click();

  const inp = [
    '[TITLE]', 'EPANET to AquaCAD transfer acceptance model',
    '[JUNCTIONS]', 'J1 20 5',
    '[RESERVOIRS]', 'R1 100',
    '[PIPES]', 'P1 R1 J1 1000 150 130 0 OPEN',
    '[OPTIONS]', 'UNITS LPS', 'HEADLOSS H-W',
    '[TIMES]', 'DURATION 1:00', 'HYDRAULIC TIMESTEP 1:00', 'REPORT TIMESTEP 1:00',
    '[COORDINATES]', 'R1 0 0', 'J1 1000 0',
    '[END]', ''
  ].join('\n');
  await page.locator('input[type="file"][accept*=".inp"]').setInputFiles({
    name: 'epanet-to-aquacad.inp',
    mimeType: 'text/plain',
    buffer: Buffer.from(inp)
  });

  const epanet = page.locator('.ra-epanet-workspace');
  await expect(epanet).toBeVisible();
  await epanet.getByRole('tab', { name: 'Home' }).click();
  await epanet.getByRole('button', { name: 'Run', exact: true }).click();
  // Wait for the actual solver result model before opening its floating Output panel.
  await expect(epanet.locator('[data-epanet-region="results"]')).toHaveCount(1, { timeout: 90_000 });
  await epanet.getByRole('tab', { name: 'Output' }).click();
  await epanet.getByRole('button', { name: 'Results', exact: true }).click();
  await expect(epanet.locator('[data-epanet-region="results"]')).toBeVisible({ timeout: 90_000 });
  await epanet.getByRole('button', { name: 'Close panel' }).click();
  await epanet.getByRole('tab', { name: 'Integration' }).click();
  await epanet.getByRole('button', { name: 'Send to AquaCAD' }).click();

  await expect(page.locator('.aquacad-standalone-workspace')).toBeVisible({ timeout: 30_000 });
  const shell = page.frameLocator('iframe[title="AquaCAD Unified Workspace"]');
  const viewport = shell.locator('#vp [data-aquacad-occt-viewport="true"]');
  // The status strip is a sibling of .aquacad-shell in the iframe document,
  // so scope the confirmation to the iframe rather than the shell root.
  const syncStatus = shell.getByText(/Synchronized saved EPANET network into CAD/);
  await expect(viewport).toContainText('OCCT kernel ready', { timeout: 90_000 });
  // The sync confirmation is in the shell's bottom status strip, not the canvas.
  await expect(syncStatus).toContainText(/3 network objects and \d+ hydraulic result timestep/,{timeout:30_000});
  await expect(syncStatus).toContainText('saved to this drawing');
  // Verify the handoff save itself; do not depend on a later manual QSAVE.
  await expect.poll(() => workspace.getSavedDocument('drawing')?.waterCad?.components?.length ?? 0,{timeout:30_000}).toBe(3);
  const cadNetwork = workspace.getSavedDocument('drawing').waterCad;
  expect(cadNetwork.components.map(component => component.id)).toEqual(expect.arrayContaining(['R1','J1','P1']));
  const pipe = cadNetwork.components.find(component => component.id === 'P1');
  expect(pipe.properties.internalDiameterMm).toBe(150);
  expect(pipe.properties.hydraulicLengthM).toBe(1000);
  expect(pipe.fromNodeId).toBe('R1');
  expect(pipe.toNodeId).toBe('J1');
  expect(workspace.getSavedDocument('drawing').hydraulicResultSeries.length).toBeGreaterThan(0);
  expect(workspace.getSavedDocument('drawing').hydraulicResults.nodes.length).toBeGreaterThan(0);
  expect(workspace.getSavedDocument('hydraulic').inp).toContain('[PIPES]');
});

test('OCCT 3D workbench mounts as the active CAD engine and persists a pyramid plus extrusion feature',async({page})=>{
  test.setTimeout(240_000);
  const initialDrawing={
    shapes:[],units:'m',
    waterCad:{schemaVersion:1,units:'m',verticalDatum:'OCCT 3D E2E datum',horizontalCrs:'LOCAL_METRIC',horizontalUnits:'m',
      components:[{id:'PIPE-OCCT-3D',kind:'pipe',geometry:[{x:0,y:0,z:0},{x:10,y:0,z:0}],properties:{tag:'PIPE-OCCT-3D',material:'HDPE',nominalDiameterMm:110}}]}
  };
  const workspace=await prepareWorkspace(page,initialDrawing);
  await page.goto('/?cadEngine=occt');
  await page.getByRole('button',{name:/Projects/}).first().click();
  await page.getByRole('button',{name:/Voi Water Supply E2E/}).click();
  await page.getByRole('button',{name:/CAD & 3D workspace/}).click();
  const shell=page.frameLocator('iframe[title="AquaCAD Unified Workspace"]');
  const command=shell.locator('#ci'),search=shell.locator('#q');
  const workbench=page.locator('[data-aquacad-3d-viewport="true"]');
  await search.fill('Pyramid');
  await shell.getByRole('button',{name:/Pyramid/}).last().click();
  await expect(workbench).toBeVisible({timeout:30_000});
  await expect(workbench.getByTestId('occt-water-network-status')).toContainText('OCCT water network loaded: 1 engineering component(s).',{timeout:90_000});
  await expect(workbench).toContainText('OpenCascade pyramid created as a valid B-rep solid and saved into the drawing state.',{timeout:90_000});

  await search.fill('Extrude');
  await shell.getByRole('button',{name:/Extrude/}).last().click();
  await expect(workbench).toContainText('OpenCascade EXTRUDE completed as a persistent parametric feature.',{timeout:90_000});
  await command.fill('QSAVE');await command.press('Enter');
  await expect.poll(()=>workspace.getSavedDocument('drawing')?.occtStepModels?.parametricDocument?.features?.length??0,{timeout:30_000}).toBe(2);
  const saved=workspace.getSavedDocument('drawing')?.occtStepModels;
  expect(saved?.parametricDocument?.features.map(feature=>feature.operation)).toEqual(['pyramid','extrude']);

  await command.fill('CYLINDER');await command.press('Enter');
  await expect(workbench).toContainText('OpenCascade cylinder created as a valid B-rep solid and saved into the drawing state.',{timeout:90_000});
  await command.fill('THREAD');await command.press('Enter');
  await expect(workbench).toContainText('OpenCascade THREAD completed as a persistent parametric feature.',{timeout:90_000});
  await command.fill('HELIX');await command.press('Enter');
  await expect(workbench).toContainText('OpenCascade helix wire created and saved as a persistent parametric feature.',{timeout:90_000});
  await command.fill('QSAVE');await command.press('Enter');
  await expect.poll(()=>workspace.getSavedDocument('drawing')?.occtStepModels?.parametricDocument?.features?.length??0,{timeout:30_000}).toBe(5);
  const finalSaved=workspace.getSavedDocument('drawing')?.occtStepModels;
  expect(finalSaved?.parametricDocument?.features.map(feature=>feature.operation)).toEqual(['pyramid','extrude','cylinder','thread','helix']);

  await workbench.getByRole('button',{name:/cylinder/i}).last().click();
  await workbench.getByRole('button',{name:/add selected feature to assembly/i}).click();
  const parentSelect=workbench.getByLabel('Assembly parent');
  const parentLabel=(await parentSelect.locator('option').nth(1).textContent())?.trim()||'';
  await parentSelect.selectOption({label:parentLabel});
  await workbench.getByRole('button',{name:'Pyramid',exact:true}).last().click();
  await workbench.getByRole('button',{name:'Mate selected feature to parent'}).click();
  await expect(workbench).toContainText('Created a fixed OCCT assembly mate',{timeout:90_000});
  await command.fill('QSAVE');await command.press('Enter');
  await expect.poll(()=>workspace.getSavedDocument('drawing')?.occtStepModels?.parametricDocument?.assembly?.length??0,{timeout:30_000}).toBe(2);
  const mated=workspace.getSavedDocument('drawing')?.occtStepModels?.parametricDocument?.assembly;
  expect(mated?.[1]?.fixed).toBe(true);
  expect(mated?.[1]?.parentId).toBe(mated?.[0]?.id);
});

test('AquaIrrigation calculates, displays shared GIS geometry and saves without overwriting other project calculations', async ({ page }) => {
  test.setTimeout(120_000);
  const existingCalculations = {
    demand: { population: 1200, perCapita: 80, netDailyLpd: 96000 },
    tank: { requiredCapacityM3: 240, diameter: 12 },
  };
  const polygon = {
    type: 'Feature', properties: { layer: 'irrigation-field', name: 'Field A' },
    geometry: { type: 'Polygon', coordinates: [[[37.0,-1.0],[37.01,-1.0],[37.01,-1.01],[37.0,-1.01],[37.0,-1.0]]] }
  };
  const workspace = await prepareWorkspace(page, null, {
    calculations: existingCalculations,
    gis: { featureCollection: { type: 'FeatureCollection', features: [polygon] } },
    hydraulic: { network: { nodes: [{ id: 'J1' }] } },
    drawing: { shapes: [{ id: 'CAD-1', type: 'line' }] }
  });
  await page.goto('/');
  await page.getByRole('button', { name: /Projects/ }).first().click();
  await page.getByRole('button', { name: /Voi Water Supply E2E/ }).click();
  await page.getByRole('button', { name: /AquaIrrigation design workspace/ }).click();

  const irrigation = page.locator('.irrigation-workspace');
  await expect(irrigation).toBeVisible();
  await expect(irrigation).toContainText('GIS layers: 1');
  await expect(irrigation).toContainText('AquaNet: Connected');
  await expect(irrigation).toContainText('CAD: Connected');

  // The field map belongs to the Irrigation Design tab; module navigation
  // is scoped to its labelled nav because the ribbon has a second Hydraulics action.
  const modules = irrigation.getByRole('navigation', { name: 'Irrigation modules' });
  await expect(irrigation.locator('.irrigation-map-canvas')).toBeVisible();
  await modules.getByRole('button', { name: 'Crop Water' }).click();
  await expect(irrigation).toContainText('Crop ET (ETc)');
  await modules.getByRole('button', { name: 'Hydraulics' }).click();
  await expect(irrigation).toContainText('Total dynamic head');
  await modules.getByRole('button', { name: 'Reports' }).click();
  await expect(irrigation).toContainText('Calculation register & project exchange');
  await expect(irrigation).toContainText('1 saved geometry features available for field alignment');

  await irrigation.getByRole('button', { name: /Save irrigation design/ }).first().click();
  await expect.poll(() => workspace.getSavedDocument('calculations')?.irrigation?.engine).toBe('RayanAqua Irrigation Engine');
  expect(workspace.getSavedDocument('calculations').demand).toEqual(existingCalculations.demand);
  expect(workspace.getSavedDocument('calculations').tank).toEqual(existingCalculations.tank);
});


test('AquaIrrigation crop selection updates crop coefficient, calculated ETc and saved project state', async ({ page }) => {
  test.setTimeout(120_000);
  const workspace = await prepareWorkspace(page);
  await page.goto('/');
  await page.getByRole('button', { name: /Projects/ }).first().click();
  await page.getByRole('button', { name: /Voi Water Supply E2E/ }).click();
  await page.getByRole('button', { name: /AquaIrrigation design workspace/ }).click();

  const irrigation = page.locator('.irrigation-workspace');
  await expect(irrigation).toBeVisible();
  const cropSelect = irrigation.getByLabel('Crop type');
  const kcInput = irrigation.getByLabel('Reference mid-season Kc');
  const etoInput = irrigation.getByLabel('Reference ETo');

  await expect(cropSelect).toBeVisible();
  await expect(cropSelect.locator('option')).toHaveCount(25);
  await cropSelect.selectOption({ label: 'Maize — grain' });
  await expect(cropSelect).toHaveValue('Maize — grain');
  await expect(kcInput).toHaveValue('1.15');

  // A crop choice must affect the calculated crop ET, not just its label.
  await etoInput.fill('5');
  const modules = irrigation.getByRole('navigation', { name: 'Irrigation modules' });
  await modules.getByRole('button', { name: 'Crop Water' }).click();
  await expect(irrigation).toContainText('Crop ET (ETc)');
  await expect(irrigation.locator('.irrigation-detail-metrics')).toContainText('5.75');

  // The chosen crop and its coefficient must survive project save.
  await irrigation.getByRole('button', { name: /Save irrigation design/ }).first().click();
  await expect.poll(() => workspace.getSavedDocument('calculations')?.irrigation?.crop).toBe('Maize — grain');
  await expect.poll(() => workspace.getSavedDocument('calculations')?.irrigation?.inputs?.cropCoefficient).toBe(1.15);

  // Verify a second crop selection changes the coefficient and remains selectable.
  await modules.getByRole('button', { name: 'Irrigation Design' }).click();
  await cropSelect.selectOption({ label: 'Bean — dry' });
  await expect(kcInput).toHaveValue('1.1');
  await expect(cropSelect).toHaveValue('Bean — dry');
});


test('M6 field calibration matches CSV observations and runs solver-backed parameter candidates', async ({ page }) => {
  test.setTimeout(240_000);
  await prepareWorkspace(page);
  await page.goto('/');
  await page.getByRole('button', { name: /Projects/ }).first().click();
  await page.getByRole('button', { name: /Voi Water Supply E2E/ }).click();
  await page.getByRole('button', { name: /Engineering tools/ }).click();

  const simulationStartDate = new Date();
  simulationStartDate.setSeconds(0, 0);
  const pad = (value) => String(value).padStart(2, '0');
  const simulationStartLocal = simulationStartDate.getFullYear() + '-' + pad(simulationStartDate.getMonth() + 1) + '-' + pad(simulationStartDate.getDate()) + 'T' + pad(simulationStartDate.getHours()) + ':' + pad(simulationStartDate.getMinutes());
  const observationTimestamp = simulationStartDate.toISOString();
  const inp = [
    '[TITLE]', 'M6 field calibration browser model',
    '[JUNCTIONS]', 'J1 0 10',
    '[RESERVOIRS]', 'R1 100',
    '[PIPES]', 'P1 R1 J1 1000 150 130 0 OPEN',
    '[OPTIONS]', 'UNITS LPS', 'HEADLOSS H-W',
    '[TIMES]', 'DURATION 1:00', 'HYDRAULIC TIMESTEP 1:00', 'REPORT TIMESTEP 1:00',
    '[END]', ''
  ].join('\n');
  await page.locator('input[type="file"][accept*=".inp"]').setInputFiles({
    name: 'm6-field-calibration.inp', mimeType: 'text/plain', buffer: Buffer.from(inp)
  });

  const epanet = page.locator('.ra-epanet-workspace');
  await epanet.getByRole('tab', { name: 'Home' }).click();
  await epanet.getByRole('button', { name: 'Run', exact: true }).click();
  await expect(epanet.locator('[data-epanet-region="results"]')).toHaveCount(1, { timeout: 90_000 });
  await epanet.getByRole('tab', { name: 'Calibration' }).click();
  await epanet.getByRole('button', { name: 'Field calibration' }).click();

  const advanced = epanet.locator('[data-epanet-region="advanced-engineering"]').first();
  await expect(advanced).toBeVisible();
  await advanced.locator('input[type="file"]').setInputFiles({
    name: 'field-observations.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from('timestamp,element_id,metric,value,unit\n' + observationTimestamp + ',J1,pressureM,30,m\n')
  });
  await expect(advanced).toContainText('Imported 1 observation(s)');
  await advanced.getByLabel('Simulation start date and time').fill(simulationStartLocal);
  await advanced.getByLabel('Maximum time mismatch (minutes)').fill('120');
  await advanced.getByRole('button', { name: 'Compare field observations with EPANET' }).click();
  await expect(advanced).toContainText('Matched 1', { timeout: 30_000 });
  await expect(advanced).toContainText('RMSE');

  await advanced.getByLabel('Candidate multipliers').fill('0.8,1,1.2');
  await advanced.getByRole('button', { name: 'Run EPANET calibration sweep' }).click();
  await expect(advanced).toContainText('Recommended multiplier:', { timeout: 120_000 });
  await expect(advanced).toContainText('EPANET', { timeout: 30_000 });
  await expect(advanced).toContainText('RMSE');
});

test('M8 acceptance reporting distinguishes incomplete evidence and saves a traceable twelve-gate report', async ({ page }) => {
  test.setTimeout(180_000);
  const workspace = await prepareWorkspace(page);
  await page.goto('/');
  await page.getByRole('button', { name: /Projects/ }).first().click();
  await page.getByRole('button', { name: /Voi Water Supply E2E/ }).click();
  await page.getByRole('button', { name: /Engineering tools/ }).click();

  const inp = [
    '[TITLE]', 'M8 acceptance report browser model',
    '[JUNCTIONS]', 'J1 0 10',
    '[RESERVOIRS]', 'R1 100',
    '[PIPES]', 'P1 R1 J1 1000 150 130 0 OPEN',
    '[OPTIONS]', 'UNITS LPS', 'HEADLOSS H-W',
    '[TIMES]', 'DURATION 1:00', 'HYDRAULIC TIMESTEP 1:00', 'REPORT TIMESTEP 1:00',
    '[END]', ''
  ].join('\n');
  await page.locator('input[type="file"][accept*=".inp"]').setInputFiles({
    name: 'm8-acceptance-report.inp', mimeType: 'text/plain', buffer: Buffer.from(inp)
  });

  const epanet = page.locator('.ra-epanet-workspace');
  await epanet.getByRole('tab', { name: 'Home' }).click();
  await epanet.getByRole('button', { name: 'Run', exact: true }).click();
  await expect(epanet.locator('[data-epanet-region="results"]')).toHaveCount(1, { timeout: 90_000 });

  await epanet.getByRole('tab', { name: 'Reporting' }).click();
  await epanet.getByRole('button', { name: 'Acceptance report' }).click();
  const report = epanet.locator('[data-epanet-region="acceptance-report"]');
  await expect(report).toBeVisible();
  await report.getByLabel('Project ID').fill('E2E-M8');
  await report.getByLabel('Project name').fill('M8 acceptance browser project');
  await report.getByLabel('Model version').fill('test-model-v1');
  await report.getByLabel('Model fingerprint / checksum').fill('sha256:e2e-fixture');
  await report.getByLabel('Source commit SHA').fill('abcdef1234567890');
  await report.getByLabel('EPANET engine version').fill('OWA-EPANET 2.2');
  await report.getByRole('button', { name: 'Insert all required gates as NOT RUN' }).click();
  await report.getByRole('button', { name: 'Validate and build report' }).click();
  await expect(report).toContainText('Acceptance status: INCOMPLETE');
  await expect(report).toContainText('Missing passed gates: 12');

  const categories = [
    'hydraulic_reference', 'network_validation', 'hydraulic_compliance', 'water_quality',
    'pump_optimisation', 'field_calibration', 'gis_cad_alignment', 'inp_roundtrip',
    'browser_acceptance', 'mobile_acceptance', 'account_isolation', 'performance'
  ];
  const evidence = categories.map((category, index) => ({
    id: 'browser-gate-' + (index + 1),
    category,
    title: category + ' verification',
    status: 'passed',
    source: 'Playwright acceptance evidence fixture',
    recordedAt: '2026-12-23T00:00:00.000Z',
    details: 'Synthetic evidence used to verify report assembly and persistence only.'
  }));
  await report.locator('textarea').fill(JSON.stringify(evidence, null, 2));
  await report.getByRole('button', { name: 'Validate and build report' }).click();
  await expect(report).toContainText('Acceptance status: PASS');
  await expect(report).toContainText('Passed: 12 · Failed: 0 · Not run: 0');
  await expect(report).toContainText('Engineering sign-off remains required.');
  await expect.poll(() => workspace.getSavedDocument('hydraulic')?.network?.acceptanceReport?.status, { timeout: 30_000 }).toBe('PASS');
});


test('offline desktop workspace creates projects, runs EPANET locally, saves calculations and restores account-scoped GIS and hydraulic data', async ({ page }) => {
  test.setTimeout(120_000);
  await page.goto('/');
  await page.route('**/api/**', route => route.abort());
  const result = await page.evaluate(async () => {
    Object.defineProperty(navigator, 'onLine', { value: false, configurable: true });
    const store = await import('/desktop/local-workspace-store.ts');
    const { runEpanetHydraulicSimulation } = await import('/water-epanet-runner.ts');
    const userA = 'offline-e2e-user-a';
    const userB = 'offline-e2e-user-b';

    const created = await store.handleLocalWorkspaceRequest(userA, 'POST', '/api/projects', {
      title: 'Offline water supply project', location: 'Voi', projectType: 'Water supply'
    });
    const projectId = created.data.project.id;
    const simulation = await runEpanetHydraulicSimulation(`[TITLE]
Offline EPANET calculation
[JUNCTIONS]
J1 0 1
[RESERVOIRS]
R1 100
[PIPES]
P1 R1 J1 100 100 130 0 OPEN
[OPTIONS]
UNITS LPS
HEADLOSS H-W
[TIMES]
DURATION 0
HYDRAULIC TIMESTEP 1:00
[REPORT]
NODES ALL
LINKS ALL
[END]`);
    await store.handleLocalWorkspaceRequest(userA, 'POST', '/api/projects/' + projectId + '/docs/hydraulic', {
      data: { network: { nodes: [{ id: 'J1' }], links: [{ id: 'P1' }] }, revision: 'offline-simulation', simulation }
    });
    await store.handleLocalWorkspaceRequest(userA, 'POST', '/api/projects/' + projectId + '/gis-drafts', {
      name: 'Offline route survey', data: { features: [{ id: 'GIS-1', type: 'Point', properties: { diameterMm: 110 } }] }
    });

    const localGis = await import('/gis-local-store.ts');
    await localGis.saveLocalGisDraft(userA, projectId, 'large-local-draft', 'Large local terrain draft', { features: [{ id: 'LOCAL-A' }] });
    await localGis.saveLocalGisDraft(userB, projectId, 'large-local-draft', 'Other engineer terrain draft', { features: [{ id: 'LOCAL-B' }] });

    const backup = await store.createLocalWorkspaceBackup(userA);
    const backupData = JSON.parse(backup);
    await store.handleLocalWorkspaceRequest(userA, 'POST', '/api/projects/' + projectId + '/docs/hydraulic', {
      data: { network: { nodes: [{ id: 'J1' }], links: [] }, revision: 'changed-after-backup' }
    });

    let wrongAccountRestoreError = '';
    try { await store.restoreLocalWorkspaceBackup(backup, userB, 'replace'); }
    catch (error) { wrongAccountRestoreError = error instanceof Error ? error.message : String(error); }

    const beforeRestoreForB = await store.handleLocalWorkspaceRequest(userB, 'GET', '/api/projects');
    await store.restoreLocalWorkspaceBackup(backup, userA, 'replace');
    const projects = await store.handleLocalWorkspaceRequest(userA, 'GET', '/api/projects');
    const hydraulic = await store.handleLocalWorkspaceRequest(userA, 'GET', '/api/projects/' + projectId + '/docs/hydraulic');
    const drafts = await store.handleLocalWorkspaceRequest(userA, 'GET', '/api/projects/' + projectId + '/gis-drafts');
    const pending = await store.listPendingLocalMutations(userA);
    const localGisForA = await localGis.listLocalGisDrafts(userA, projectId);
    const localGisForB = await localGis.listLocalGisDrafts(userB, projectId);

    return {
      projectId,
      projectCount: projects.data.projects.length,
      projectTitle: projects.data.projects[0]?.title,
      hydraulicRevision: hydraulic.data.document?.data?.revision,
      hydraulicNodeCount: hydraulic.data.document?.data?.network?.nodes?.length,
      offline: navigator.onLine === false,
      simulationEngine: hydraulic.data.document?.data?.simulation?.engine,
      simulationPressureM: hydraulic.data.document?.data?.simulation?.results?.[0]?.nodes?.find(node => node.id === 'J1')?.pressureM,
      simulationVelocityMs: hydraulic.data.document?.data?.simulation?.results?.[0]?.links?.find(link => link.id === 'P1')?.velocityMs,
      draftName: drafts.data.drafts[0]?.name,
      draftFeatureId: drafts.data.drafts[0]?.data?.features?.[0]?.id,
      localGisDraftA: localGisForA[0]?.data?.features?.[0]?.id,
      localGisDraftB: localGisForB[0]?.data?.features?.[0]?.id,
      backupRecordCount: backupData.records.length,
      backupMutationCount: backupData.pendingMutations.length,
      pendingMutationCount: pending.length,
      otherAccountProjectCount: beforeRestoreForB.data.projects.length,
      wrongAccountRestoreError
    };
  });

  expect(result.projectCount).toBe(1);
  expect(result.projectTitle).toBe('Offline water supply project');
  expect(result.hydraulicRevision).toBe('offline-simulation');
  expect(result.hydraulicNodeCount).toBe(1);
  expect(result.offline).toBe(true);
  expect(result.simulationEngine).toContain('OWA-EPANET');
  expect(result.simulationPressureM).toBeGreaterThan(0);
  expect(result.simulationVelocityMs).toBeGreaterThan(0);
  expect(result.draftName).toBe('Offline route survey');
  expect(result.draftFeatureId).toBe('GIS-1');
  expect(result.localGisDraftA).toBe('LOCAL-A');
  expect(result.localGisDraftB).toBe('LOCAL-B');
  expect(result.backupRecordCount).toBe(4);
  expect(result.backupMutationCount).toBe(3);
  expect(result.pendingMutationCount).toBe(3);
  expect(result.otherAccountProjectCount).toBe(0);
  expect(result.wrongAccountRestoreError).toMatch(/different account/);
});


test('project owner can invite, change permissions, disable, re-enable and remove a collaborator', async ({ page }) => {
  test.setTimeout(120_000);
  await prepareWorkspace(page);
  const members = [];
  await page.route('**/api/projects/*/members', async route => {
    const request = route.request();
    if (request.method() === 'GET') {
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ canManage: true, members }) });
      return;
    }
    if (request.method() === 'POST') {
      const body = request.postDataJSON();
      const member = {
        id: 'member-e2e-1',
        invited_email: body.email,
        user_id: null,
        role: body.role,
        status: 'invited',
        created_at: new Date().toISOString(),
      };
      members.push(member);
      await route.fulfill({ status: 201, contentType: 'application/json', body: JSON.stringify({ member, invitationSent: true }) });
      return;
    }
    await route.fulfill({ status: 405, contentType: 'application/json', body: JSON.stringify({ error: 'Method not allowed' }) });
  });
  await page.route('**/api/projects/*/members/*', async route => {
    const request = route.request();
    const memberId = new URL(request.url()).pathname.split('/').pop();
    const index = members.findIndex(member => member.id === memberId);
    if (index < 0) {
      await route.fulfill({ status: 404, contentType: 'application/json', body: JSON.stringify({ error: 'Member not found' }) });
      return;
    }
    if (request.method() === 'PUT') {
      members[index] = { ...members[index], ...request.postDataJSON() };
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ member: members[index] }) });
      return;
    }
    if (request.method() === 'DELETE') {
      members.splice(index, 1);
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ deleted: true, authAccountDeleted: false, accountRetainedReason: 'The test account is retained.' }) });
      return;
    }
    await route.fulfill({ status: 405, contentType: 'application/json', body: JSON.stringify({ error: 'Method not allowed' }) });
  });

  await page.goto('/?cadEngine=occt');
  await page.getByRole('button', { name: /Projects/ }).first().click();
  await page.getByRole('button', { name: /Voi Water Supply E2E/ }).click();
  await page.getByRole('button', { name: 'Team & access', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Team & access' })).toBeVisible();
  await expect(page.getByText('No invited members yet. Invite up to four collaborators.')).toBeVisible();

  await page.getByLabel('Email address').fill('editor@example.test');
  await page.locator('.team-invite-form').getByLabel('Permission').selectOption('editor');
  await page.getByRole('button', { name: 'Send invitation' }).click();
  await expect(page.getByRole('status')).toContainText('Invitation email sent.');
  await expect(page.getByText('2 / 5 seats')).toBeVisible();
  await expect(page.getByLabel('Permission for editor@example.test')).toHaveValue('editor');

  await page.getByLabel('Permission for editor@example.test').selectOption('viewer');
  await expect(page.getByRole('status')).toContainText('Project membership updated.');
  await expect(page.getByLabel('Permission for editor@example.test')).toHaveValue('viewer');

  await page.getByRole('button', { name: 'Disable access' }).click();
  await expect(page.getByRole('button', { name: 'Enable access' })).toBeVisible();
  await expect(page.getByLabel('Permission for editor@example.test')).toBeDisabled();
  await page.getByRole('button', { name: 'Enable access' }).click();
  await expect(page.getByRole('button', { name: 'Disable access' })).toBeVisible();

  page.on('dialog', dialog => dialog.accept());
  await page.getByRole('button', { name: 'Remove editor@example.test' }).click();
  await expect(page.getByText('editor@example.test')).toHaveCount(0);
  await expect(page.getByText('1 / 5 seats')).toBeVisible();
});

test('view-only project members cannot invite, change permissions or remove collaborators', async ({ page }) => {
  test.setTimeout(120_000);
  await prepareWorkspace(page);
  const members = [{
    id: 'member-viewer-e2e',
    invited_email: 'viewer@example.test',
    user_id: '00000000-0000-4000-8000-000000000002',
    role: 'viewer',
    status: 'active',
    created_at: new Date().toISOString(),
  }];
  await page.route('**/api/projects/*/members', async route => {
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ canManage: false, members }) });
  });

  await page.goto('/?cadEngine=occt');
  await page.getByRole('button', { name: /Projects/ }).first().click();
  await page.getByRole('button', { name: /Voi Water Supply E2E/ }).click();
  await page.getByRole('button', { name: 'Team & access', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Team & access' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Invite a collaborator' })).toHaveCount(0);
  await expect(page.getByLabel('Permission for viewer@example.test')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Remove viewer@example.test' })).toHaveCount(0);
  await expect(page.locator('.team-member-row').filter({ hasText: 'viewer@example.test' })).toContainText('View only');
});


test('public consultancy website shows services, contacts and registration-first Windows access', async ({ page }) => {
  test.setTimeout(60_000);
  await page.addInitScript(() => localStorage.clear());
  await page.route('**/auth/v1/user**', route => route.fulfill({ status: 401, contentType: 'application/json', body: JSON.stringify({ message: 'No session' }) }));

  await page.goto('/');
  await expect(page.getByRole('heading', { name: /Engineering Water Solutions Through Technology, Innovation and Expertise/ })).toBeVisible();
  await page.locator('nav').getByRole('link', { name: 'RayanAqua Tool', exact: true }).click();
  await expect(page.locator('section').filter({ has: page.getByRole('heading', { name: 'RayanAqua Tool' }) }).getByRole('heading', { name: 'RayanAqua Tool' })).toBeVisible();
  const register = page.getByRole('link', { name: /Register & download for Windows/ });
  await expect(register).toHaveAttribute('href', '#workspace-register');
  await register.click();
  await expect(page.getByRole('heading', { name: 'Create your account' })).toBeVisible();
  await expect(page.getByLabel('Full name')).toBeVisible();
  await expect(page.getByLabel('Choose a security question')).toBeVisible();
  await expect(page.getByLabel('Answer to your security question')).toBeVisible();
  await expect(page.getByLabel('Email address')).toBeVisible();
  await expect(page.getByLabel('Create password')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Download Windows installer' })).toHaveCount(0);
  await page.getByRole('link', { name: 'Close registration' }).click();

  await page.getByRole('link', { name: 'Services' }).click();
  await expect(page.getByRole('heading', { name: 'Water Resources Assessment' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Pumping and Mechanical Systems' })).toBeVisible();
  await page.getByRole('link', { name: 'Contact' }).click();
  await expect(page.getByRole('link', { name: 'WhatsApp' })).toHaveAttribute('href', 'https://wa.me/254716450981');
  await expect(page.getByRole('link', { name: 'Gmail' })).toBeVisible();
});

test('public website creates a confirmed account before exposing the Windows installer', async ({ page }) => {
  test.setTimeout(60_000);
  const user = {
    id: 'd3d6b51a-8b15-4f75-8c62-5e23e6a0b8a1',
    aud: 'authenticated',
    role: 'authenticated',
    email: 'preview-customer@example.com',
    email_confirmed_at: '2026-12-30T00:00:00.000Z',
    app_metadata: { provider: 'email', providers: ['email'] },
    user_metadata: { full_name: 'Preview Customer', registration_source: 'rayanaqua-website' },
    created_at: '2026-12-30T00:00:00.000Z',
  };
  let registered = false;
  await page.addInitScript(() => localStorage.clear());
  await page.route('**/functions/v1/public-registration', route => {
    registered = true;
    return route.fulfill({ status: 201, contentType: 'application/json', body: JSON.stringify({ created: true, userId: user.id, email: user.email }) });
  });
  await page.route('**/auth/v1/token?grant_type=password', route => route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify({ access_token: 'preview-access-token', token_type: 'bearer', expires_in: 3600, refresh_token: 'preview-refresh-token', user }),
  }));
  await page.route('**/auth/v1/user**', route => registered
    ? route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(user) })
    : route.fulfill({ status: 401, contentType: 'application/json', body: JSON.stringify({ message: 'No session' }) }));
  await page.route('**/api/projects**', route => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ projects: [] }) }));

  await page.goto('/');
  await page.locator('nav').getByRole('link', { name: 'RayanAqua Tool', exact: true }).click();
  await expect(page.getByRole('link', { name: /Register & download for Windows/ })).toHaveAttribute('href', '#workspace-register');
  await expect(page.getByRole('link', { name: 'Download Windows installer' })).toHaveCount(0);
  await page.getByRole('link', { name: /Register & download for Windows/ }).click();
  await expect(page.getByRole('heading', { name: 'Create your account' })).toBeVisible();
  await page.getByLabel('Full name').fill('Preview Customer');
  await page.getByLabel('Choose a security question').selectOption('first_school');
  await page.getByLabel('Answer to your security question').fill('Green Valley Primary');
  await page.getByLabel('Email address').fill('preview-customer@example.com');
  await page.getByLabel('Create password').fill('PreviewPass!2026');
  await page.getByRole('button', { name: 'Register account' }).click();

  await expect(page.getByRole('heading', { name: 'Your RayanAqua account is ready.' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Download Windows installer' })).toHaveAttribute('href', '/download/windows');
  await expect(page.getByText(/sign in with the email and password you just created/)).toBeVisible();
});


test('website password recovery verifies the registration security question and offers email fallback', async ({ page }) => {
  await page.addInitScript(() => localStorage.clear());
  await page.route('**/auth/v1/user**', route => route.fulfill({ status: 401, contentType: 'application/json', body: JSON.stringify({ message: 'No session' }) }));
  await page.route('**/auth/v1/recover**', route => route.fulfill({ status: 200, contentType: 'application/json', body: '{}' }));
  await page.route('**/functions/v1/password-recovery', route => route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify({ accepted: true, message: 'The details could not be verified. If you cannot continue, use email recovery or contact support.' }),
  }));
  await page.goto('/?recovery=1');
  await expect(page.getByRole('heading', { name: 'Recover your password' })).toBeVisible();
  await expect(page.getByLabel('Email address')).toBeVisible();
  await expect(page.getByLabel('Security question')).toBeVisible();
  await expect(page.getByLabel('Security answer')).toBeVisible();
  await page.getByLabel('Email address').fill('preview-customer@example.com');
  await page.getByLabel('Security question').selectOption('first_school');
  await page.getByLabel('Security answer').fill('Wrong answer');
  await page.getByRole('button', { name: 'Verify security answer' }).click();
  await expect(page.getByText(/The details could not be verified/)).toBeVisible();
  await page.getByRole('button', { name: 'Send recovery email' }).click();
  await expect(page.getByText(/recovery email has been sent/i)).toBeVisible();
});


test('AquaIrrigation sends a scheduled crop-zone demand into AquaNet and invalidates stale hydraulic results', async ({ page }) => {
  test.setTimeout(180_000);
  const hydraulicNetwork = {
    nodes: [
      { id: 'R1', kind: 'R', x: 0, y: 0, elevation: 0, demand: 0, head: 110, initialLevel: 0, minLevel: 0, maxLevel: 0, diameter: 0, minVolume: 0 },
      { id: 'J1', kind: 'J', x: 100, y: 0, elevation: 95, demand: 0, head: 0, initialLevel: 0, minLevel: 0, maxLevel: 0, diameter: 0, minVolume: 0 },
    ],
    links: [{ id: 'P1', kind: 'pipe', from: 'R1', to: 'J1', length: 100, diameter: 150, roughness: 130, minorLoss: 0, status: 'Open', valveType: 'PRV', setting: 30, pumpCurve: '20:55' }],
    settings: { duration: 24, step: 1, patternStep: 1, patternStart: 0, demandPattern: '', minPressure: 15, maxPressure: 60, minVelocity: .3, maxVelocity: 2, headloss: 'H-W', demandModel: 'DDA', minimumPressure: 0, requiredPressure: 20, pressureExponent: .5, pumpEfficiency: 75, energyTariff: 30, operatingHoursPerDay: 12, qualityMode: 'none', qualityUnits: 'Chlorine', qualityStepMinutes: 5, emitterExponent: .5, qualityBulkReaction: 0, qualityWallReaction: 0, qualityBulkOrder: 1, qualityWallOrder: 1, qualityTankOrder: 1, tankControls: [], timeControls: [], ruleControls: [] },
    inpExtras: {},
  };
  const irrigation = {
    crop: 'Custom / source-backed profile',
    inputs: { areaHa: 1, flowLps: 5 },
    zones: [{ id: 'ZONE-1', name: 'Zone 1', areaHa: 1, flowLps: 5, method: 'Drip', pressureBar: 1 }],
    hydraulicDemandExchange: { mapping: { 'ZONE-1': 'J1' }, peakFactor: 1 },
    advancedEngineering: {
      input: { fieldAreaHa: 1 },
      result: { schedule: { events: [{ date: '2026-06-01', grossVolumeM3: 24 }] } },
    },
    valveSchedule: {
      eventDate: '2026-06-01', windowPass: true, pumpCapacityPass: true,
      rows: [{ zoneId: 'ZONE-1', zoneName: 'Zone 1', volumeM3: 24, flowLps: 5, runtimeHours: 2, startTime: '06:00', endTime: '08:00', endDayOffset: 0 }],
    },
  };
  const workspace = await prepareWorkspace(page, null, {
    hydraulic: { network: hydraulicNetwork, inp: '[TITLE]\nprevious model\n[END]', simulation: { at: '2026-06-01T09:00:00.000Z', periods: 25, nodes: [{ id: 'J1', pressure: 20 }], links: [] } },
    calculations: { irrigation },
  });
  await page.goto('/');
  await page.getByRole('button', { name: /Projects/ }).first().click();
  await page.getByRole('button', { name: /Voi Water Supply E2E/ }).click();
  await page.getByRole('button', { name: /Irrigation workspace/ }).first().click();

  const crop = page.getByLabel('Crop type');
  await expect(crop).toBeVisible();
  await crop.selectOption({ label: 'Maize — grain' });
  await expect(crop).toHaveValue('Maize — grain');

  await page.getByRole('button', { name: 'AquaNet Link' }).click();
  await expect(page.getByText(/Latest AquaNet run:/)).toBeVisible();
  await page.getByRole('button', { name: /Apply scheduled demands to AquaNet/ }).click();

  await expect.poll(() => workspace.getSavedDocument('hydraulic')?.simulation).toBeNull();
  const saved = workspace.getSavedDocument('hydraulic');
  const junction = saved.network.nodes.find(node => node.id === 'J1');
  expect(junction.demandCategories).toEqual([
    expect.objectContaining({ category: 'AquaIrrigation', patternId: expect.stringMatching(/^RAIIRR_/) }),
  ]);
  expect(saved.network.settings.patternStep).toBeCloseTo(5 / 60);
  expect(saved.network.inpExtras.PATTERNS.filter(line => line.startsWith(junction.demandCategories[0].patternId + ' '))).toHaveLength(24);
  expect(saved.inp).toBeNull();
  expect(saved.irrigationDemandExchange.demands[0].patternId).toBe(junction.demandCategories[0].patternId);
  await expect(page.getByText(/No current AquaNet simulation results are available/)).toBeVisible();
});
