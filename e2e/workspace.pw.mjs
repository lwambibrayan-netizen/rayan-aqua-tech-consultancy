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

  const shellFrame = page.frameLocator('iframe[title="AquaCAD Workspace Shell V3"]');
  const viewport = shellFrame.locator('#vp [data-aquacad-occt-viewport="true"]');
  await expect(page.locator('iframe[title="AquaCAD Workspace Shell V3"]')).toBeVisible();
  await expect(shellFrame.locator('#tabs')).toBeVisible();
  await expect(shellFrame.locator('#rib')).toBeVisible();
  await expect(shellFrame.locator('#cl')).toBeVisible();
  await expect(viewport).toBeVisible({timeout:45_000});
  await expect(viewport).toContainText('OCCT kernel ready',{timeout:90_000});
  await expect(shellFrame.locator('#vp iframe#cadcraft-frame')).toHaveCount(0);
});

test('master aquaCAD shell replaces legacy chrome and exposes only connected workspace tools', async ({ page }) => {
  await prepareWorkspace(page);
  await page.goto('/?cadShell=react');
  await page.getByRole('button', { name: /Projects/ }).first().click();
  await page.getByRole('button', { name: /Voi Water Supply E2E/ }).click();
  await page.getByRole('button', { name: /CAD & 3D workspace/ }).click();

  const shell = page.locator('.aquacad-shell');
  await expect(shell).toHaveCount(1);
  await expect(shell).toBeVisible();
  await expect(shell.locator('.aquacad-right-dock')).toHaveCount(0);
  await expect(shell.locator('.aquacad-quickbar')).toHaveCount(0);
  await expect(shell.locator('.aquacad-layout-tabs')).toBeVisible();
  await expect(shell.locator('.aquacad-viewcube')).toBeVisible();
  await expect(shell.getByRole('button', { name: 'Pan drawing' })).toBeVisible();
  await expect(shell.getByRole('button', { name: 'Zoom Extents' })).toBeVisible();
  await expect(shell.getByRole('button', { name: 'Save', exact: true })).toBeVisible();
  await expect(shell.getByRole('button', { name: 'Open', exact: true })).toBeVisible();
  const workspace = shell.getByLabel('CAD workspace');
  await expect(workspace).toHaveValue('Drafting & Annotation');

  const ribbon = shell.getByRole('tablist', { name: 'AquaCAD ribbon' });
  await expect(ribbon.getByRole('tab', { name: 'Home' })).toBeVisible();
  await expect(ribbon.getByRole('tab', { name: 'Manage' })).toBeVisible();
  await expect(ribbon.getByRole('tab', { name: 'Modify' })).toHaveCount(0);
  await expect(ribbon.getByRole('tab', { name: 'Drafting' })).toHaveCount(0);
  await workspace.selectOption('3D Modeling');
  await expect(ribbon.getByRole('tab', { name: '3D Tools' })).toBeVisible();
  await expect(ribbon.getByRole('tab', { name: 'Annotate' })).toBeVisible();
  await expect(ribbon.getByRole('tab', { name: 'Express Tools' })).toBeVisible();
  await expect(ribbon.getByRole('tab', { name: 'Featured Apps' })).toBeVisible();
  await expect(ribbon.getByRole('tab', { name: 'Analyze' })).toHaveCount(0);
  await ribbon.getByRole('tab', { name: 'Express Tools' }).click();
  await expect(page.locator('.aquacad-shell .aquacad-ribbon-content').getByRole('button').first()).toBeVisible();
  await ribbon.getByRole('tab', { name: 'Featured Apps' }).click();
  await expect(page.locator('.aquacad-shell .aquacad-ribbon-content').getByRole('button', { name: /Run EPANET/ })).toBeVisible();
  await workspace.selectOption('Piping & Aqua');
  await expect(ribbon.getByRole('tab', { name: 'Piping' })).toBeVisible();
  await expect(ribbon.getByRole('tab', { name: 'Aqua' })).toBeVisible();
  await expect(ribbon.getByRole('tab', { name: 'P&ID' })).toBeEnabled();
  await ribbon.getByRole('tab', { name: 'P&ID' }).click();
  await expect(page.locator('.aquacad-shell .aquacad-ribbon-content').getByRole('button', { name: 'Export P&ID SVG' })).toBeVisible();
  await expect(ribbon.getByRole('tab', { name: 'Output' })).toBeVisible();
});

test('AquaCAD V3 routes 2D commands into the Open CASCADE viewport and saves the drawing', async ({ page }) => {
  test.setTimeout(180_000);
  const workspace = await prepareWorkspace(page);
  await page.goto('/?cadEngine=occt');
  await page.getByRole('button', { name: /Projects/ }).first().click();
  await page.getByRole('button', { name: /Voi Water Supply E2E/ }).click();
  await page.getByRole('button', { name: /CAD & 3D workspace/ }).click();

  const shellFrame = page.frameLocator('iframe[title="AquaCAD Workspace Shell V3"]');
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
  await commandSearch.fill('CIRCLE');
  await commandSearch.press('Enter');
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
  const shellFrame = page.frameLocator('iframe[title="AquaCAD Workspace Shell V3"]');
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
    const now = Math.floor(Date.now() / 1000);
    localStorage.setItem('sb-crqvhmcnsktxlpteiryk-auth-token', JSON.stringify({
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

  const shell = page.frameLocator('iframe[title="AquaCAD Workspace Shell V3"]');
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
  await dynamicInput.fill('1,1');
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

test('engineer opens a project, verifies precision drafting, saves and opens 3D', async ({ page }) => {
  test.setTimeout(180_000);
  const workspace = await prepareWorkspace(page);
  await page.goto('/?cadShell=react');
  await expect(page.getByRole('button', { name: /Projects/ }).first()).toBeVisible();
  await page.getByRole('button', { name: /Projects/ }).first().click();
  await page.getByRole('button', { name: /Voi Water Supply E2E/ }).click();
  await page.getByRole('button', { name: /CAD & 3D workspace/ }).click();

  const ribbon = page.getByRole('tablist', { name: 'AquaCAD ribbon' });
  const cadShell = page.locator('.aquacad-shell');
  const drawingArea = cadShell.locator('.aquacad-canvas-layout');
  const cadCanvas = page.getByRole('application', { name: /AquaCAD drawing canvas/ });
  await expect(drawingArea).toBeVisible();

  await ribbon.getByRole('tab', { name: 'Home' }).click();
  await expect(page.locator('.aquacad-shell .aquacad-ribbon-content').getByText('Move', { exact: true })).toBeVisible();
  await expect(drawingArea.getByRole('button', { name: /Move/ })).toHaveCount(0);
  await page.getByLabel('CAD workspace').selectOption('3D Modeling');
  await ribbon.getByRole('tab', { name: '3D Tools' }).click();
  await expect(page.locator('.aquacad-shell .aquacad-ribbon-content').getByRole('button', { name: /Check pipe clashes/ })).toBeVisible();
  await page.getByLabel('CAD workspace').selectOption('Drafting & Annotation');
  await ribbon.getByRole('tab', { name: 'Home' }).click();
  await expect(page.locator('.aquacad-shell .aquacad-ribbon-content').getByText('Line', { exact: true })).toBeVisible();
  const ribbonContent = page.locator('.aquacad-shell .aquacad-ribbon-content');
  await expect(ribbonContent.getByRole('button', { name: 'Circle' })).toBeVisible();
  await expect(ribbonContent.getByRole('button', { name: 'Ellipse' })).toBeVisible();
  await expect(ribbonContent.getByRole('button', { name: 'Arc' })).toBeVisible();
  const snapSettings = ribbonContent.locator('.aquacad-snap-options');
  await snapSettings.locator('summary').click();
  const tangentSnap = snapSettings.getByLabel('TANGENT');
  await expect(tangentSnap).toBeChecked();
  await tangentSnap.uncheck();
  await expect(tangentSnap).not.toBeChecked();
  await tangentSnap.check();
  const isometricToggle = ribbonContent.getByRole('button', { name: 'Isometric' });
  await isometricToggle.click();
  await expect(isometricToggle).toHaveClass(/selected/);
  const isoplane = ribbonContent.getByLabel('Isoplane');
  await isoplane.selectOption('RIGHT');
  await expect(isoplane).toHaveValue('RIGHT');
  await ribbonContent.getByRole('button', { name: /F5 · Next/ }).click();
  await expect(isoplane).toHaveValue('LEFT');
  await cadCanvas.focus();
  await page.keyboard.press('F5');
  await expect(isoplane).toHaveValue('TOP');
  await ribbon.getByRole('tab', { name: 'Manage' }).click();
  await ribbonContent.getByLabel('Text / note').fill('ISO TEXT CHECK');
  await ribbonContent.getByRole('button', { name: 'Place text' }).click();
  await cadCanvas.click({ position: { x: 180, y: 160 } });
  const isoText = cadCanvas.locator('text').filter({ hasText: 'ISO TEXT CHECK' });
  await expect(isoText).toHaveAttribute('transform', /rotate\(30/);
  await ribbon.getByRole('tab', { name: 'Home' }).click();
  await isometricToggle.click();
  await expect(isometricToggle).not.toHaveClass(/selected/);
  const currentLayer = ribbonContent.getByLabel('Current drawing layer');
  await expect(currentLayer).toHaveValue('0');
  await ribbonContent.locator('button[title="Line"]').click();
  await cadCanvas.click({ position: { x: 70, y: 80 } });
  await cadCanvas.click({ position: { x: 110, y: 80 } });
  await expect(cadCanvas.locator('line[data-shape-id]').first()).toHaveAttribute('stroke', '#ffffff');
  const gripLine = cadCanvas.locator('line[data-shape-id]').first();
  const originalGripX = await gripLine.getAttribute('x2');
  await gripLine.dispatchEvent('click', { bubbles: true });
  await cadCanvas.hover({ position: { x: 150, y: 120 } });
  await ribbon.getByRole('tab', { name: 'Home' }).click();
  await ribbonContent.getByLabel('Grip index').fill('1');
  await ribbonContent.getByRole('button', { name: 'Move Grip' }).click();
  await ribbonContent.getByRole('button', { name: 'Apply Preview' }).click();
  expect(await cadCanvas.locator('line[data-shape-id]').first().getAttribute('x2')).not.toBe(originalGripX);
  await ribbon.getByRole('tab', { name: 'Home' }).click();
  await currentLayer.selectOption('WATER_PIPE');
  await expect(currentLayer).toHaveValue('WATER_PIPE');
  await ribbonContent.locator('button[title="Line"]').click();
  await cadCanvas.click({ position: { x: 140, y: 120 } });
  await cadCanvas.click({ position: { x: 190, y: 120 } });
  const waterPipeLine = cadCanvas.locator('line[data-shape-id]').last();
  await expect(waterPipeLine).toHaveAttribute('stroke', '#087e83');
  await waterPipeLine.dispatchEvent('click', { bubbles: true });
  await ribbonContent.getByRole('button', { name: 'Circle' }).click();
  const circleMethod = ribbonContent.getByLabel('Circle method');
  await circleMethod.selectOption('three-point');
  await expect(circleMethod).toHaveValue('three-point');
  await ribbonContent.getByRole('button', { name: 'Ellipse' }).click();
  const ellipseMethod = ribbonContent.getByLabel('Ellipse method');
  await ellipseMethod.selectOption('axis-endpoints');
  await expect(ellipseMethod).toHaveValue('axis-endpoints');
  await expect(ribbonContent.getByRole('button', { name: 'Manage Layers' })).toBeVisible();
  await ribbonContent.getByRole('button', { name: 'Arc' }).click();
  const arcMethod = ribbonContent.getByLabel('Arc method');
  await arcMethod.selectOption('center-start-angle');
  await expect(ribbonContent.getByLabel('Sweep °')).toHaveValue('90');
  await ribbon.getByRole('tab', { name: 'Home' }).click();
  await expect(ribbonContent.getByRole('button', { name: 'Trim' })).toHaveAttribute('title', /cutting edge first, then Shift-select the target/);
  await ribbon.getByRole('tab', { name: 'Home' }).click();
  await expect(drawingArea.getByRole('button', { name: /Line/ })).toHaveCount(0);
  await ribbon.getByRole('tab', { name: 'Manage' }).click();
  await expect(page.locator('.aquacad-shell [data-cad-ribbon-panel="drafting"]')).toBeVisible();
  await expect(page.locator('.aquacad-shell [data-cad-ribbon-panel="drafting"]')).toContainText('Dimensions, annotations, layers & drawing sheets');
  const draftingPanel = page.locator('.aquacad-shell [data-cad-ribbon-panel="drafting"]');
  await draftingPanel.getByLabel('Drafting standard').selectOption('ASME');
  await expect(draftingPanel.getByLabel('Lineweight WATER_PIPE')).toHaveValue('0.5');
  await draftingPanel.getByLabel('Drafting standard').selectOption('ISO');
  await expect(draftingPanel.getByLabel('Lineweight WATER_PIPE')).toHaveValue('0.35');
  await draftingPanel.getByLabel('Drawing sheet template').selectOption('WATER_ISOMETRIC');
  await draftingPanel.getByRole('button', { name: 'Apply sheet template' }).click();
  await expect(draftingPanel.getByLabel('Drawing title')).toHaveValue('Water Pipe Isometric');
  await expect(draftingPanel.getByLabel('Plot scale')).toHaveValue('1:20');
  await draftingPanel.getByRole('button', { name: 'Add sheet' }).click();
  await draftingPanel.locator('details').filter({ hasText: 'Drawing index' }).locator('summary').click();
  await expect(draftingPanel.getByLabel('Search drawing index')).toBeVisible();
  await draftingPanel.getByLabel('Search drawing index').fill('RA-WTR-002');
  await expect(draftingPanel.getByRole('button', { name: 'RA-WTR-002' })).toBeVisible();
  await draftingPanel.getByLabel('Search drawing index').fill('');
  await page.getByLabel('New layer name').fill('QA_TEMP');
  await page.locator('.aquacad-shell [data-cad-ribbon-panel="drafting"]').getByRole('button', { name: 'Add layer' }).click();
  await expect(page.locator('.aquacad-shell [data-cad-ribbon-panel="drafting"] [data-layer-name="QA_TEMP"]')).toBeVisible();
  await page.getByLabel('Rename QA_TEMP').click();
  await page.getByLabel('Rename layer to').fill('QA_TEMP_RENAMED');
  await page.locator('.aquacad-shell [data-cad-ribbon-panel="drafting"] [data-layer-name="QA_TEMP"]').getByRole('button', { name: 'Apply' }).click();
  await expect(page.locator('.aquacad-shell [data-cad-ribbon-panel="drafting"] [data-layer-name="QA_TEMP_RENAMED"]')).toBeVisible();
  await page.getByLabel('Filter layers').fill('QA_TEMP_RENAMED');
  await expect(page.locator('.aquacad-shell [data-cad-ribbon-panel="drafting"] [data-layer-name="QA_TEMP_RENAMED"]')).toBeVisible();
  await page.getByLabel('Filter layers').fill('');
  await page.getByLabel('Delete QA_TEMP_RENAMED').click();
  await expect(page.locator('.aquacad-shell [data-cad-ribbon-panel="drafting"] [data-layer-name="QA_TEMP_RENAMED"]')).toHaveCount(0);
  const layerPanel = page.locator('.aquacad-shell [data-cad-ribbon-panel="drafting"]');
  await layerPanel.getByRole('button', { name: 'Isolate current' }).click();
  await expect(page.getByLabel('Toggle visibility WATER_PIPE')).toContainText('●');
  await expect(page.getByLabel('Toggle visibility 0')).toContainText('○');
  await layerPanel.getByRole('button', { name: 'Show all' }).click();
  await expect(page.getByLabel('Toggle visibility 0')).toContainText('●');
  await layerPanel.getByRole('button', { name: 'Hide all' }).click();
  await expect(page.getByLabel('Toggle visibility WATER_PIPE')).toContainText('○');
  await layerPanel.getByRole('button', { name: 'Show all' }).click();
  await cadCanvas.focus();
  await page.keyboard.press('Escape');
  await waterPipeLine.dispatchEvent('click', { bubbles: true });
  await expect(page.locator('.aquacad-shell .alert').first()).toContainText('Entity selected.');
  await ribbon.getByRole('tab', { name: 'Home' }).click();
  await currentLayer.selectOption('0');
  await ribbon.getByRole('tab', { name: 'Manage' }).click();
  await page.getByLabel('Lock WATER_PIPE').check();
  await ribbon.getByRole('tab', { name: 'Home' }).click();
  await ribbonContent.getByRole('button', { name: '⌫ Erase', exact: true }).click();
  await expect(page.locator('.aquacad-shell .alert').first()).toContainText('locked-layer');
  const beforeExternalDxf = await cadCanvas.locator('[data-shape-id]').count();
  const externalDxf = ['0','SECTION','2','HEADER','9','$ACADVER','1','AC1018','9','$INSUNITS','70','4','0','ENDSEC',
    '0','SECTION','2','ENTITIES','0','LINE','8','EXT_PIPE','10','0','20','0','11','1000','21','0',
    '0','CIRCLE','8','EXT_VALVE','10','1000','20','500','40','100',
    '0','ELLIPSE','8','EXT_TANK','10','1500','20','500','11','400','21','200','40','0.5','41','0','42',String(Math.PI*2),
    '0','TEXT','8','EXT_LABEL','10','1000','20','500','40','100','1','External valve','0','ENDSEC','0','EOF'].join('\n');
  await page.locator('input[accept=".dxf,.json"]').setInputFiles({ name: 'external-engineering.dxf', mimeType: 'application/dxf', buffer: Buffer.from(externalDxf) });
  await expect(page.locator('.aquacad-shell .alert').first()).toContainText('Imported 3 editable drawing entities and restored 0 water-network component records.');
  expect(await cadCanvas.locator('[data-shape-id]').count()).toBeGreaterThan(beforeExternalDxf);
  await ribbon.getByRole('tab', { name: 'Output' }).click();
  const dxfDownloadPromise = page.waitForEvent('download');
  await ribbonContent.getByRole('button', { name: 'Export DXF' }).click();
  const dxfDownload = await dxfDownloadPromise;
  expect(dxfDownload.suggestedFilename()).toBe('rayanaqua-drawing.dxf');
  const exportedDxfPath = await dxfDownload.path();
  expect(exportedDxfPath).toBeTruthy();
  const exportedDxfText = await readFile(exportedDxfPath, 'utf8');
  expect(exportedDxfText).toContain('ELLIPSE');
  const beforeDxfRoundTrip = await cadCanvas.locator('[data-shape-id]').count();
  await page.locator('input[accept=".dxf,.json"]').setInputFiles(exportedDxfPath);
  await expect(page.locator('.aquacad-shell .alert').first()).toContainText('Imported');
  expect(await cadCanvas.locator('[data-shape-id]').count()).toBeGreaterThan(beforeDxfRoundTrip);
  await ribbon.getByRole('tab', { name: 'Insert' }).click();
  await expect(page.locator('.aquacad-shell [data-cad-ribbon-panel="blocks"]')).toContainText('Engineering object library');
  const objectLibrary = page.locator('.aquacad-shell [data-cad-ribbon-panel="blocks"]');
  await objectLibrary.getByLabel('Engineering object', { exact: true }).selectOption('BALL_VALVE');
  await expect(objectLibrary.getByLabel('Block attribute tag')).toHaveValue('BV-001');
  await objectLibrary.getByLabel('Block attribute tag').fill('BV-E2E-01');
  await objectLibrary.getByLabel('Block attribute nominalDiameterMm').fill('150');
  await objectLibrary.getByLabel('Block attribute spec').fill('PN25');
  await expect(objectLibrary.getByLabel('Block attribute nominalDiameterMm')).toHaveValue('150');
  await expect(objectLibrary.getByLabel('Block attribute spec')).toHaveValue('PN25');
  await page.getByLabel('CAD workspace').selectOption('Piping & Aqua');
  await ribbon.getByRole('tab', { name: 'Piping' }).click();
  await expect(page.locator('.aquacad-shell [data-cad-ribbon-panel="water-network"]')).toContainText('Network component library');
  await page.getByLabel('CAD workspace').selectOption('3D Modeling');
  await ribbon.getByRole('tab', { name: '3D Tools' }).click();
  await expect(page.locator('.aquacad-shell .aquacad-ribbon-content').getByRole('button', { name: /Fetch DEM from GIS/ })).toBeVisible();
  await ribbon.getByRole('tab', { name: 'Home' }).click();

  await ribbonContent.getByRole('button', { name: 'Polyline' }).click();
  await cadCanvas.click({ position: { x: 260, y: 200 } });
  await cadCanvas.click({ position: { x: 300, y: 200 } });
  await expect(ribbonContent.getByRole('button', { name: 'Finish Polyline' })).toBeVisible();
  await cadCanvas.click({ position: { x: 300, y: 240 } });
  await ribbonContent.getByRole('button', { name: 'Finish Polyline' }).click();
  await expect(page.getByText(/Polyline finished/).first()).toBeVisible();
  await expect(currentLayer).toHaveValue('0');
  await expect(cadCanvas.locator('path[data-shape-id]').last()).toHaveAttribute('stroke', '#ffffff');

  await ribbonContent.getByRole('button', { name: 'Circle' }).click();
  await ribbonContent.getByLabel('Circle method').selectOption('center-radius');
  await cadCanvas.click({ position: { x: 120, y: 120 } });
  await cadCanvas.click({ position: { x: 160, y: 120 } });
  await expect(page.getByText(/Circle created using center-radius/).first()).toBeVisible();
  const circleEntity = cadCanvas.locator('circle[data-shape-id]').last();
  await cadCanvas.hover({ position: { x: 120, y: 120 } });
  await cadCanvas.focus();
  await page.keyboard.press('Tab');
  await expect(page.locator('.aquacad-shell .alert').first()).toContainText(/Snap cycled to/);
  await circleEntity.dispatchEvent('click', { bubbles: true });
  await expect(page.getByText(/Entity selected/).first()).toBeVisible();
  await expect(page.getByText(/Radius: .*Diameter:/).first()).toBeVisible();
  await ribbonContent.getByRole('button', { name: 'Same Layer' }).click();
  await expect(page.locator('.aquacad-shell .alert').first()).toContainText(/Selected [1-9]\d* visible entities on layer 0\./);
  await ribbon.getByRole('tab', { name: 'Annotate' }).click();
  const shapesBeforeRadius = await cadCanvas.locator('[data-shape-id]').count();
  await ribbonContent.getByRole('button', { name: 'Radius' }).click();
  await expect(page.locator('.aquacad-shell .alert').first()).toContainText(/Radius dimension placed from selected circle/);
  const shapesAfterRadius = await cadCanvas.locator('[data-shape-id]').count();
  expect(shapesAfterRadius).toBeGreaterThan(shapesBeforeRadius);
  await ribbonContent.getByRole('button', { name: 'Diameter' }).click();
  await expect(page.locator('.aquacad-shell .alert').first()).toContainText(/Diameter dimension placed from selected circle/);
  expect(await cadCanvas.locator('[data-shape-id]').count()).toBeGreaterThan(shapesAfterRadius);
  await ribbon.getByRole('tab', { name: 'Home' }).click();

  const pan = page.getByRole('button', { name: 'Pan drawing' });
  await expect(pan).toBeVisible();
  await expect(pan).toHaveAttribute('aria-pressed', 'false');
  await pan.click();
  await expect(pan).toHaveAttribute('aria-pressed', 'true');
  const viewBeforePan = await cadCanvas.getAttribute('viewBox');
  await cadCanvas.dragTo(cadCanvas, { sourcePosition: { x: 500, y: 300 }, targetPosition: { x: 540, y: 330 } });
  const viewAfterPan = await cadCanvas.getAttribute('viewBox');
  expect(viewAfterPan).not.toBe(viewBeforePan);
  await page.getByRole('button', { name: 'Zoom Extents' }).click();
  const viewAfterExtents = await cadCanvas.getAttribute('viewBox');
  expect(viewAfterExtents).not.toBe(viewAfterPan);
  const fittedView = viewAfterExtents.split(/\s+/).map(Number);
  expect(fittedView).toHaveLength(4);
  expect(fittedView[2]).toBeGreaterThan(0);
  expect(fittedView[3]).toBeGreaterThan(0);

  await ribbon.getByRole('tab', { name: 'Manage' }).click();
  await page.getByLabel('Toggle visibility WATER_PIPE').click();
  await ribbon.getByRole('tab', { name: 'Home' }).click();
  await page.getByRole('button', { name: 'Save', exact: true }).first().click();
  await expect(page.locator('.aquacad-shell .alert').first()).toContainText('Drawing, water network and drafting annotations saved to this project.');
  await expect.poll(() => workspace.getSavedCadDocument()?.drafting?.layers?.find(layer => layer.name === 'WATER_PIPE')?.visible).toBe(false);

  await ribbon.getByRole('tab', { name: '3D Tools' }).click();
  await page.getByRole('button', { name: /Open 3D View/ }).click();
  await expect(page.getByText('Interactive 3D model viewport')).toBeVisible();
  const kernelPanel = page.locator('section.panel').filter({ hasText: 'Parametric feature history' });
  await expect(kernelPanel).toBeVisible();
  await kernelPanel.getByRole('button', { name: 'Create 2 m box' }).click();
  await expect(kernelPanel.getByText(/Valid OpenCascade solid/)).toBeVisible({ timeout: 60_000 });
  await expect(kernelPanel.getByText('8.0000 m³')).toBeVisible({ timeout: 60_000 });
  await expect(kernelPanel.getByLabel('widthM').count()).resolves.toBeGreaterThan(0);
  const widthInput=kernelPanel.locator('input[aria-label="widthM"]').last();
  await widthInput.fill('3');
  await expect(widthInput).toHaveValue('3');
  await kernelPanel.getByRole('button', { name: /Apply parameters & rebuild/ }).click();
  await expect(kernelPanel.getByText('12.0000 m³')).toBeVisible({ timeout: 60_000 });
  await kernelPanel.getByLabel('Driving dimension').selectOption('widthM');
  await kernelPanel.getByLabel('Target value (m)').fill('4');
  await kernelPanel.getByRole('button', { name: 'Add driving dimension' }).click();
  await expect(kernelPanel.getByText('16.0000 m³')).toBeVisible({ timeout: 60_000 });
  await kernelPanel.getByRole('button', { name: /Add selected feature to assembly/ }).click();
  await expect(kernelPanel.getByText(/1 solid\(s\)/)).toBeVisible({ timeout: 60_000 });
  await kernelPanel.getByRole('button', { name: 'Generate 4-view drawing' }).click();
  await expect(kernelPanel.getByText(/OCCT-generated technical drawing/)).toBeVisible({ timeout: 60_000 });
  await expect(kernelPanel.locator('svg').last()).toContainText('FRONT');
  await kernelPanel.getByRole('button', { name: 'BOX', exact: true }).click();
  await kernelPanel.locator('input[aria-label="widthM"]').last().fill('5');
  await kernelPanel.getByRole('button', { name: /Apply parameters & rebuild/ }).click();
  await expect(kernelPanel.getByText('16.0000 m³')).toBeVisible({ timeout: 60_000 });
  await expect(kernelPanel.getByText(/associative four-view drawing was regenerated/)).toBeVisible({ timeout: 60_000 });
  await expect(kernelPanel.getByText(/OCCT-generated technical drawing/)).toBeVisible();
  // Re-select the source primitive after graph rebuild: rebuild keeps the
  // active assembly output selected, while the next instance must reference
  // the intended BOX feature rather than the previous TRANSLATE output.
  await kernelPanel.getByRole('button', { name: 'BOX', exact: true }).click();
  await kernelPanel.getByLabel('Assembly parent').selectOption({ label: 'BOX instance 1' });
  await kernelPanel.getByRole('button', { name: /Add selected feature to assembly \(1\)/ }).click();
  await expect(kernelPanel.getByText(/BOX instance 2 · X 2\.00 m · child/)).toBeVisible({ timeout: 60_000 });
  await expect(kernelPanel.getByText(/Valid OpenCascade compound/)).toBeVisible({ timeout: 60_000 });
  await expect(kernelPanel.getByText(/associative four-view drawing was regenerated/)).toBeVisible({ timeout: 60_000 });
  await kernelPanel.getByRole('button', { name: 'Create cylinder' }).click();
  await expect(kernelPanel.getByText(/Operand B loaded/)).toBeVisible({ timeout: 60_000 });
  await kernelPanel.getByRole('button', { name: 'Cut', exact: true }).click();
  await expect(kernelPanel.getByText(/OpenCascade cut completed/)).toBeVisible({timeout:60_000});
  // The cutter intersects one member of a two-solid assembly; the disconnected
  // member must remain, so the correct result contains two solids.
  await expect(kernelPanel.getByText(/2 solid\(s\)/)).toBeVisible();
  const [stepDownload] = await Promise.all([
    page.waitForEvent('download'),
    kernelPanel.getByRole('button', { name: 'Export STEP' }).click(),
  ]);
  expect(stepDownload.suggestedFilename().toLowerCase().endsWith('.step')).toBe(true);
  const exportedStepPath = await stepDownload.path();
  expect(exportedStepPath).toBeTruthy();
  await kernelPanel.locator('input[type="file"]').setInputFiles(exportedStepPath);
  await expect(kernelPanel.getByText(/STEP model imported, checked and saved/)).toBeVisible({ timeout: 60_000 });
  await page.getByRole('button', { name: 'Save', exact: true }).first().click();
  await expect.poll(() => workspace.getSavedCadDocument()?.occtStepModels?.a, { timeout: 60_000 }).toBeTruthy();

  await page.reload();
  await page.getByRole('button', { name: /Projects/ }).first().click();
  await page.getByRole('button', { name: /Voi Water Supply E2E/ }).click();
  await page.getByRole('button', { name: /CAD & 3D workspace/ }).click();
  await page.getByLabel('CAD workspace').selectOption('3D Modeling');
  await page.getByRole('tab', { name: '3D Tools' }).click();
  await page.getByRole('button', { name: /Open 3D View/ }).click();
  const restoredKernelPanel = page.locator('section.panel').filter({ hasText: 'OpenCascade solid kernel' });
  await expect(restoredKernelPanel.getByText(/Saved STEP solids restored/)).toBeVisible({ timeout: 60_000 });
  await expect(restoredKernelPanel.getByText('Shape valid')).toBeVisible({ timeout: 60_000 });

  await page.getByRole('button', { name: 'Exit CAD', exact: true }).click();
  await expect(page.getByText('CAD / 3D coordination')).toHaveCount(0);
});

test('water engineering design assistant calculates demand, pipe sizing, pump power and storage', async ({ page }) => {
  const workspace = await prepareWorkspace(page);
  await page.goto('/?cadShell=react');
  await page.getByRole('button', { name: /Projects/ }).first().click();
  await page.getByRole('button', { name: /Voi Water Supply E2E/ }).click();
  await page.getByRole('button', { name: /CAD & 3D workspace/ }).click();
  await page.locator('.aquacad-engineering-tools > summary').click();
  const assistant = page.locator('.aquacad-engineering-tools details').filter({ hasText: 'Water engineering design assistant' }).first();
  await assistant.locator('summary').click();

  await assistant.getByRole('button', { name: 'Calculate demand' }).click();
  await expect(assistant.getByText('5625.00 m³/day')).toBeVisible();
  await assistant.getByRole('button', { name: 'Screen pipe sizes' }).click();
  await expect(assistant.getByText('Recommended candidate: DN 110')).toBeVisible();
  await assistant.getByRole('button', { name: 'Calculate pump power' }).click();
  await expect(assistant.getByText('2.18 kW')).toBeVisible();
  await assistant.getByRole('button', { name: 'Size storage tank' }).click();
  await expect(assistant.getByText('611.11 m³')).toBeVisible();
});

test('PyQGIS service exposes a healthy processor and passing self-test', async ({ request }) => {
  const base = process.env.PYQGIS_API_URL || 'https://rayanaqua-pyqgis-processing-api-production.up.railway.app';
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
  const base = process.env.PYQGIS_API_URL || 'https://rayanaqua-pyqgis-processing-api-production.up.railway.app';
  const response = await request.post(base + '/terrain/grid', {
    data: { userId: 'e2e-user', projectId: 'e2e-project', bbox: { west: 38.5, south: -3.4, east: 38.51, north: -3.39 }, maxDimension: 32 },
  });
  expect(response.status()).toBe(401);
});


test('3D pipe clash review identifies intersecting pipes in the project browser workflow', async ({ page }) => {
  test.setTimeout(180_000);
  const initialDrawing = {
    waterCad: {
      schemaVersion: 1, units: 'm', horizontalUnits: 'm',
      horizontalCrs: 'EPSG:32737', verticalDatum: 'EGM2008',
      components: [
        { id: 'PIPE-A', kind: 'pipe', geometry: [{ x: 0, y: 0, z: 100 }, { x: 10, y: 10, z: 100 }], properties: { tag: 'PIPE-A', description: 'Test main', externalDiameterMm: 110, nominalDiameterMm: 110 } },
        { id: 'PIPE-B', kind: 'pipe', geometry: [{ x: 0, y: 10, z: 100 }, { x: 10, y: 0, z: 100 }], properties: { tag: 'PIPE-B', description: 'Test crossing', externalDiameterMm: 110, nominalDiameterMm: 110 } },
      ],
    },
  };
  const workspace = await prepareWorkspace(page, initialDrawing);
  await page.goto('/?cadShell=react');
  await page.getByRole('button', { name: /Projects/ }).first().click();
  await page.getByRole('button', { name: /Voi Water Supply E2E/ }).click();
  await page.getByRole('button', { name: /CAD & 3D workspace/ }).click();
  const ribbon = page.getByRole('tablist', { name: 'AquaCAD ribbon' });
  await page.getByLabel('CAD workspace').selectOption('3D Modeling');
  await ribbon.getByRole('tab', { name: '3D Tools' }).click();
  await page.getByRole('button', { name: /Check pipe clashes/ }).click();
  const results = page.getByRole('region', { name: '3D pipe clearance results' });
  await expect(results).toBeVisible();
  await expect(results).toContainText('PIPE-A');
  await expect(results).toContainText('PIPE-B');
  await expect(results).toContainText('CLASH');
  await expect(results).toContainText('0.410 m');
  await page.locator('button[title="Save drawing"]').click();
  await expect(page.locator('.aquacad-shell .alert').first()).toContainText('Drawing, water network and drafting annotations saved to this project.');
  expect(workspace.getSavedCadDocument()?.pipeClashResults?.[0]?.status).toBe('clash');
});


test('AquaCAD water engineering pack exports P&ID, profiles and isometric and persists pipe catalogue', async ({ page }) => {
  test.setTimeout(180_000);
  const initialDrawing = {
    waterCad: {
      schemaVersion: 1, units: 'm', horizontalUnits: 'm',
      horizontalCrs: 'EPSG:32737', verticalDatum: 'EGM2008',
      components: [
        { id: 'SRC-01', kind: 'source', geometry: [{ x: 0, y: 0, z: 120 }], properties: { tag: 'SRC-01', description: 'Test source', hydraulicHeadM: 120 } },
        { id: 'J-01', kind: 'junction', geometry: [{ x: 100, y: 0, z: 110 }], properties: { tag: 'J-01', description: 'Test junction', hydraulicElevationM: 110 } },
        { id: 'P-01', kind: 'pipe', fromNodeId: 'SRC-01', toNodeId: 'J-01',
          geometry: [{ x: 0, y: 0, z: 108, groundLevelM: 120, invertLevelM: 108 }, { x: 100, y: 0, z: 98, groundLevelM: 110, invertLevelM: 98 }],
          properties: { tag: 'P-01', description: 'Test HDPE main', material: 'HDPE', nominalDiameterMm: 110, internalDiameterMm: 96, externalDiameterMm: 110, pressureClass: 'PN16', roughness: 140, invertInletM: 108, invertOutletM: 98, velocityMinMs: 0.3, velocityMaxMs: 2.0 } },
        { id: 'V-01', kind: 'valve', geometry: [{ x: 40, y: 0, z: 105 }], properties: { tag: 'V-01', description: 'Test PRV', valveType: 'PRV', valveSetting: 3.5, nominalDiameterMm: 110, pressureClass: 'PN16' } },
        { id: 'V-02', kind: 'valve', geometry: [{ x: 60, y: 0, z: 103 }], properties: { tag: 'V-02', description: 'Second valve', valveType: 'gate', valveSetting: 100, nominalDiameterMm: 110 } },
      ],
    },
    terrainGrid: {
      width: 2, height: 2, originX: 0, originY: 0, cellSizeX: 10, cellSizeY: 10,
      elevationsM: [120, 119, 118, 117], crs: 'EPSG:32737', verticalDatum: 'EGM2008',
    },
  };
  const workspace = await prepareWorkspace(page, initialDrawing);
  await page.goto('/?cadShell=react');
  await page.getByRole('button', { name: /Projects/ }).first().click();
  await page.getByRole('button', { name: /Voi Water Supply E2E/ }).click();
  await page.getByRole('button', { name: /CAD & 3D workspace/ }).click();
  const ribbon = page.getByRole('tablist', { name: 'AquaCAD ribbon' });
  const waterPanel = page.locator('.aquacad-shell [data-cad-ribbon-panel="water-network"]');
  await page.getByLabel('CAD workspace').selectOption('Piping & Aqua');
  await ribbon.getByRole('tab', { name: 'Piping' }).click();
  await waterPanel.getByLabel('Component register').selectOption('P-01');
  await waterPanel.getByLabel('Catalogue description').first().fill('HDPE DN110 PN16 E2E');
  await waterPanel.getByLabel('Manufacturer / supplier').first().fill('Test supplier');
  await waterPanel.getByLabel('Datasheet / standard reference').first().fill('E2E datasheet rev 1');
  await waterPanel.getByRole('button', { name: 'Save current pipe specification' }).click();
  await expect(page.locator('.aquacad-shell .alert').first()).toContainText('saved as unverified');
  await expect(waterPanel.getByLabel('Apply saved specification').locator('option').filter({ hasText: 'HDPE DN110 PN16 E2E' })).toHaveCount(1);

  await waterPanel.getByLabel('Component register').selectOption('V-01');
  await waterPanel.getByLabel('Catalogue description').last().fill('PRV DN110 PN16');
  await waterPanel.getByLabel('Manufacturer / supplier').last().fill('Valve supplier');
  await waterPanel.getByLabel('Datasheet / standard reference').last().fill('PRV datasheet rev 2');
  await waterPanel.getByRole('button', { name: 'Save component specification' }).click();
  await expect(page.locator('.aquacad-shell .alert').first()).toContainText('valve specification saved');
  await waterPanel.getByLabel('Component register').selectOption('V-02');
  await waterPanel.getByLabel('Apply saved specification').last().selectOption({ label: 'PRV DN110 PN16 · Valve supplier · unverified' });
  await waterPanel.getByRole('button', { name: 'Apply component specification' }).click();
  await expect(waterPanel.getByLabel('Tag')).toHaveValue('V-02');
  await expect(waterPanel.getByLabel('Valve type')).toHaveValue('PRV');

  await waterPanel.getByLabel('Component register').selectOption('P-01');
  const profileDownloadPromise = page.waitForEvent('download');
  await waterPanel.getByRole('button', { name: 'Export all pipe profiles CSV' }).click();
  const profileDownload = await profileDownloadPromise;
  expect(profileDownload.suggestedFilename()).toBe('rayanaqua-pipeline-profiles.csv');
  const profilePath = await profileDownload.path();
  const profileText = await readFile(profilePath, 'utf8');
  expect(profileText).toContain('Ground RL (m)');
  expect(profileText).toContain('P-01');
  expect(profileText).toContain('120.000');

  const isoDownloadPromise = page.waitForEvent('download');
  await waterPanel.getByRole('button', { name: 'Export water isometric SVG' }).click();
  const isoDownload = await isoDownloadPromise;
  expect(isoDownload.suggestedFilename()).toBe('rayanaqua-water-isometric.svg');
  const isoPath = await isoDownload.path();
  const isoText = await readFile(isoPath, 'utf8');
  expect(isoText).toContain('P-01');
  expect(isoText).toContain('AXONOMETRIC SCHEMATIC');

  await ribbon.getByRole('tab', { name: 'Output' }).click();
  const outputPanel = page.locator('.aquacad-shell .aquacad-ribbon-content');
  const pidDownloadPromise = page.waitForEvent('download');
  await outputPanel.getByRole('button', { name: 'Export P&ID SVG' }).click();
  const pidDownload = await pidDownloadPromise;
  expect(pidDownload.suggestedFilename()).toBe('RayanAqua-water-PID.svg');
  const pidPath = await pidDownload.path();
  const pidText = await readFile(pidPath, 'utf8');
  expect(pidText).toContain('SRC-01');
  expect(pidText).toContain('P-01');
  expect(pidText).toContain('MODEL REGISTER');

  await page.locator('button[title="Save drawing"]').click();
  await expect(page.locator('.aquacad-shell .alert').first()).toContainText('Drawing, water network and drafting annotations saved to this project.');
  expect(workspace.getSavedCadDocument()?.waterCad?.pipeCatalogue).toHaveLength(1);
  expect(workspace.getSavedCadDocument()?.waterCad?.pipeCatalogue?.[0]?.sourceReference).toBe('E2E datasheet rev 1');
  expect(workspace.getSavedCadDocument()?.waterCad?.componentCatalogue).toHaveLength(1);
  expect(workspace.getSavedCadDocument()?.waterCad?.components?.find(component => component.id === 'V-02')?.properties?.valveType).toBe('PRV');

  // Reopen the project through its document GET route and verify the saved engineering data hydrates.
  await page.reload();
  await page.getByRole('button', { name: /Projects/ }).first().click();
  await page.getByRole('button', { name: /Voi Water Supply E2E/ }).click();
  await page.getByRole('button', { name: /CAD & 3D workspace/ }).click();
  await page.getByLabel('CAD workspace').selectOption('Piping & Aqua');
  await ribbon.getByRole('tab', { name: 'Piping' }).click();
  await waterPanel.getByLabel('Component register').selectOption('P-01');
  await expect(waterPanel.getByLabel('Apply saved specification').locator('option').filter({ hasText: 'HDPE DN110 PN16 E2E' })).toHaveCount(1);
  await waterPanel.getByLabel('Component register').selectOption('V-02');
  await expect(waterPanel.getByLabel('Valve type')).toHaveValue('PRV');
  expect(workspace.getSavedCadDocument()?.waterCad?.pipeCatalogue?.[0]?.sourceReference).toBe('E2E datasheet rev 1');
  expect(workspace.getSavedCadDocument()?.terrainGrid).toMatchObject({
    width: 2, height: 2, crs: 'EPSG:32737', verticalDatum: 'EGM2008',
  });
  expect(workspace.getSavedCadDocument()?.waterCad?.components?.map(component => component.id)).toEqual(
    expect.arrayContaining(['SRC-01', 'J-01', 'P-01', 'V-01', 'V-02'])
  );

  const reopenedProfilePromise = page.waitForEvent('download');
  await waterPanel.getByRole('button', { name: 'Export all pipe profiles CSV' }).click();
  const reopenedProfile = await reopenedProfilePromise;
  const reopenedProfileText = await readFile(await reopenedProfile.path(), 'utf8');
  expect(reopenedProfileText).toContain('P-01');
  expect(reopenedProfileText).toContain('120.000');

  await ribbon.getByRole('tab', { name: 'Output' }).click();
  const reopenedOutputPanel = page.locator('.aquacad-shell .aquacad-ribbon-content');
  const reopenedPidPromise = page.waitForEvent('download');
  await reopenedOutputPanel.getByRole('button', { name: 'Export P&ID SVG' }).click();
  const reopenedPid = await reopenedPidPromise;
  const reopenedPidText = await readFile(await reopenedPid.path(), 'utf8');
  expect(reopenedPidText).toContain('SRC-01');
  expect(reopenedPidText).toContain('P-01');
  expect(reopenedPidText).toContain('V-01');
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
  await draftPanel.getByRole('button', { name: /New blank draft/ }).click();
  await expect(draftPanel.getByRole('button', { name: 'Open Voi Mainline Survey Draft', exact: true })).toBeVisible();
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


test('mobile engineer can open AquaCAD and reach core drawing controls without page overflow', async ({ page }) => {
  test.setTimeout(90_000);
  await page.setViewportSize({ width: 390, height: 844 });
  await prepareWorkspace(page);
  await page.goto('/?cadShell=react');
  console.log('MOBILE_STEP page-ready');
  const mobileMenu = page.getByRole('button', { name: 'Open navigation' });
  await expect(mobileMenu).toBeVisible();
  await mobileMenu.click();
  console.log('MOBILE_STEP drawer-clicked');
  await expect(page.locator('.sidebar.sidebar-open')).toBeVisible();
  const projectsNav = page.locator('.sidebar.sidebar-open').getByRole('button', { name: /Projects/ });
  await expect(projectsNav).toBeVisible();
  await projectsNav.click();
  console.log('MOBILE_STEP projects-opened');
  await expect(page.getByRole('button', { name: /Voi Water Supply E2E/ })).toBeVisible();
  await page.getByRole('button', { name: /Voi Water Supply E2E/ }).click();
  const projectTools = page.locator('.project-launch-grid');
  const cadToolCard = projectTools.getByRole('button', { name: /CAD & 3D engineering workspace/ });
  await expect(cadToolCard).toBeVisible();
  await cadToolCard.evaluate(element => element.click());
  const shell = page.locator('.aquacad-shell');
  await expect(shell).toBeVisible({ timeout: 30_000 });
  await expect(shell).toBeVisible({ timeout: 30_000 });
  console.log('MOBILE_STEP shell-visible');
  const canvas = shell.getByRole('application', { name: /AquaCAD drawing canvas/ });
  await expect(canvas).toBeVisible({ timeout: 30_000 });
  console.log('MOBILE_STEP canvas-visible');
  const pan = page.getByRole('button', { name: 'Pan drawing' });
  await expect(pan).toBeVisible();
  await expect(page.getByRole('button', { name: 'Zoom Extents' })).toBeVisible();
  await pan.click();
  await expect(pan).toHaveAttribute('aria-pressed', 'true');
  const beforePan = await canvas.getAttribute('viewBox');
  await canvas.dragTo(canvas, { sourcePosition: { x: 150, y: 150 }, targetPosition: { x: 180, y: 175 } });
  expect(await canvas.getAttribute('viewBox')).not.toBe(beforePan);

  for (const width of [390, 360]) {
    await page.setViewportSize({ width, height: 844 });
    const dimensions = await page.evaluate(() => ({
      viewport: document.documentElement.clientWidth,
      document: document.documentElement.scrollWidth,
      body: document.body.scrollWidth,
      offenders: [...document.querySelectorAll('body *')].map(el => ({ tag: el.tagName, cls: typeof el.className === 'string' ? el.className.slice(0,100) : '', id: el.id, left: Math.round(el.getBoundingClientRect().left), right: Math.round(el.getBoundingClientRect().right), width: Math.round(el.getBoundingClientRect().width) })).filter(el => el.right > document.documentElement.clientWidth + 1 || el.left < -1).sort((a,b) => b.right-a.right).slice(0,12),
    }));
    console.log('MOBILE_OVERFLOW_DIAGNOSTIC', JSON.stringify(dimensions));
    expect(dimensions.document, `document overflow at ${width}px`).toBeLessThanOrEqual(dimensions.viewport + 1);
    expect(dimensions.body, `body overflow at ${width}px`).toBeLessThanOrEqual(dimensions.viewport + 1);
  }
});

test('advanced CAD command groups expose functional block, layer, table, inquiry, exchange and water workflows', async ({ page }) => {
  test.setTimeout(180_000);
  const workspace=await prepareWorkspace(page);
  await page.goto('/?cadShell=react');
  await page.getByRole('button', { name: /Projects/ }).first().click();
  await page.getByRole('button', { name: /Voi Water Supply E2E/ }).click();
  await page.getByRole('button', { name: /CAD & 3D workspace/ }).click();
  const shell=page.locator('.aquacad-shell');
  const ribbon=shell.getByRole('tablist',{name:'AquaCAD ribbon'});
  await ribbon.getByRole('tab',{name:'Insert'}).click();
  await expect(shell.getByText('Project Blocks')).toBeVisible();
  await expect(shell.getByRole('button',{name:'Create Block'})).toBeVisible();
  await expect(shell.getByRole('button',{name:'Write Block'})).toBeVisible();
  await ribbon.getByRole('tab',{name:'Manage'}).click();
  await expect(shell.getByText('Layer States & Translation')).toBeVisible();
  await expect(shell.getByRole('button',{name:'Save State'})).toBeVisible();
  await expect(shell.getByRole('button',{name:'Migrate & Delete'})).toBeVisible();
  await ribbon.getByRole('tab',{name:'Annotate'}).click();
  await expect(shell.getByText('Annotation Styles')).toBeVisible();
  await expect(shell.getByText('Editable Project Tables')).toBeVisible();
  await expect(shell.getByRole('button',{name:'Create Water Schedule'})).toBeVisible();
  await page.getByLabel('CAD workspace').selectOption('Piping & Aqua');
  await ribbon.getByRole('tab',{name:'Aqua'}).click();
  await expect(shell.getByText('Automatic Pipe Routing')).toBeVisible();
  await expect(shell.getByRole('button',{name:'Generate Route'})).toBeDisabled();
  await ribbon.getByRole('tab',{name:'Output'}).click();
  await expect(shell.getByRole('button',{name:'Export IGES Wireframe'})).toBeVisible();
  await expect(shell.getByRole('button',{name:'Import SVG'})).toBeVisible();
  await expect(shell.getByRole('button',{name:'Attach PDF'})).toBeVisible();

  await page.getByLabel('CAD workspace').selectOption('Drafting & Annotation');
  await ribbon.getByRole('tab',{name:'Home'}).click();
  const cadCanvas=page.getByRole('application',{name:/AquaCAD drawing canvas/});
  await shell.locator('.aquacad-ribbon-content button[title="Line"]').click();
  await cadCanvas.click({position:{x:110,y:110}});
  await cadCanvas.click({position:{x:190,y:110}});
  await expect(cadCanvas.locator('line[data-shape-id]')).toHaveCount(1);
  await cadCanvas.locator('line[data-shape-id]').last().dispatchEvent('click',{bubbles:true});
  await ribbon.getByRole('tab',{name:'Insert'}).click();
  await shell.getByLabel('Project block name').fill('E2E_PUMP_BLOCK');
  await shell.getByRole('button',{name:'Create Block'}).click();
  await expect(shell.getByRole('combobox',{name:'Saved project block'}).locator('option').filter({hasText:'E2E_PUMP_BLOCK'})).toHaveCount(1);
  await ribbon.getByRole('tab',{name:'Annotate'}).click();
  await shell.getByRole('button',{name:'Create Water Schedule'}).click();
  const tableCell=shell.getByLabel('Water Pipe Schedule row 1 column 1');
  await expect(tableCell).toHaveValue('Tag');
  await tableCell.fill('Asset Tag');
  await page.locator('button[title="Save drawing"]').click();
  await expect(page.locator('.aquacad-shell .alert').first()).toContainText('Drawing, water network and drafting annotations saved to this project.');
  expect(workspace.getSavedCadDocument()?.blockDefinitions?.some(item=>item.name==='E2E_PUMP_BLOCK')).toBe(true);
  expect(workspace.getSavedCadDocument()?.cadTables?.[0]?.rows?.[0]?.[0]).toBe('Asset Tag');
});

test('Measure Volume opens the B-rep inspector and reports the computed volume of a solid', async ({ page }) => {
  test.setTimeout(180_000);
  await prepareWorkspace(page);
  await page.goto('/?cadShell=react');
  await page.getByRole('button', { name: /Projects/ }).first().click();
  await page.getByRole('button', { name: /Voi Water Supply E2E/ }).click();
  await page.getByRole('button', { name: /CAD & 3D workspace/ }).click();
  const shell=page.locator('.aquacad-shell');
  const command=shell.locator('input[placeholder^="Search commands…"]');
  await command.fill('Measure: Volume');
  await shell.locator('#aquacad-command-suggestions').getByRole('option',{name:/^Measure: Volume/}).click();
  await expect(shell.getByText('OpenCascade solid kernel')).toBeVisible();
  await shell.getByRole('button',{name:'Create 2 m box'}).click();
  await expect(shell.getByText('8.0000 m³')).toBeVisible({timeout:60_000});
  const stepDownloadPromise=page.waitForEvent('download');
  await shell.getByRole('button',{name:'Export STEP'}).click();
  const stepDownload=await stepDownloadPromise;
  const stepPath=await stepDownload.path();
  expect(stepPath).toBeTruthy();
  const commandInput=shell.locator('input[placeholder^="Search commands…"]');
  await commandInput.fill('STEP Import');
  await shell.locator('#aquacad-command-suggestions').getByRole('option',{name:/^STEP Import/}).click();
  const stepInput=shell.locator('input[accept=".step,.stp,application/step"]');
  await stepInput.setInputFiles(stepPath);
  await expect(shell.getByText(/STEP model imported, checked and saved/)).toBeVisible({timeout:60_000});
  await expect(shell.getByText('8.0000 m³')).toBeVisible({timeout:60_000});
});

test('Aqua auto-route creates a clearance-checked pipe and spool export uses the saved network geometry', async ({ page }) => {
  test.setTimeout(180_000);
  const initialDrawing={
    waterCad:{
      schemaVersion:1,units:'m',horizontalUnits:'m',horizontalCrs:'EPSG:32737',verticalDatum:'EGM2008',
      components:[
        {id:'SRC-A',kind:'source',geometry:[{x:0,y:0,z:120}],properties:{tag:'SRC-A',hydraulicHeadM:120}},
        {id:'J-A',kind:'junction',geometry:[{x:100,y:20,z:110}],properties:{tag:'J-A',hydraulicElevationM:110}},
        {id:'V-A',kind:'valve',geometry:[{x:40,y:0,z:115}],properties:{tag:'V-A',valveType:'gate'}},
        {id:'V-B',kind:'valve',geometry:[{x:60,y:0,z:114}],properties:{tag:'V-B',valveType:'gate'}},
      ],
    },
  };
  const workspace=await prepareWorkspace(page,initialDrawing);
  await page.goto('/?cadShell=react');
  await page.getByRole('button',{name:/Projects/}).first().click();
  await page.getByRole('button',{name:/Voi Water Supply E2E/}).click();
  await page.getByRole('button',{name:/CAD & 3D workspace/}).click();
  await page.getByLabel('CAD workspace').selectOption('Piping & Aqua');
  const ribbon=page.getByRole('tablist',{name:'AquaCAD ribbon'});
  await ribbon.getByRole('tab',{name:'Aqua'}).click();
  const waterPanel=page.locator('.aquacad-shell .aquacad-ribbon-content');
  await waterPanel.getByLabel('Auto route start component').selectOption('SRC-A');
  await waterPanel.getByLabel('Auto route end component').selectOption('J-A');
  await waterPanel.getByRole('button',{name:'Generate Route'}).click();
  await expect(page.locator('.aquacad-shell .alert').first()).toContainText('Auto-Route created');
  const downloadPromise=page.waitForEvent('download');
  await waterPanel.getByRole('button',{name:'Export Spool Takeoff'}).click();
  const download=await downloadPromise;
  expect(download.suggestedFilename()).toBe('rayanaqua-spool-takeoff.csv');
  const content=await readFile(await download.path(),'utf8');
  expect(content).toContain('AUTO-');
  expect(content).toContain('Length (m)');
  await page.locator('button[title="Save drawing"]').click();
  await expect(page.locator('.aquacad-shell .alert').first()).toContainText('Drawing, water network and drafting annotations saved to this project.');
  expect(workspace.getSavedCadDocument()?.waterCad?.components?.some(component=>component.kind==='pipe'&&component.fromNodeId==='SRC-A'&&component.toNodeId==='J-A')).toBe(true);
});


test('AquaCAD unified command interpreter executes MOVE and preserves undo/redo transactions',async({page})=>{
  test.setTimeout(180_000);
  const workspace=await prepareWorkspace(page);
  await page.goto('/?cadEngine=occt');
  await page.getByRole('button',{name:/Projects/}).first().click();
  await page.getByRole('button',{name:/Voi Water Supply E2E/}).click();
  await page.getByRole('button',{name:/CAD & 3D workspace/}).click();
  const shell=page.frameLocator('iframe[title="AquaCAD Workspace Shell V3"]');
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
  const reopenedShell=page.frameLocator('iframe[title="AquaCAD Workspace Shell V3"]');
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
  const shell=page.frameLocator('iframe[title="AquaCAD Workspace Shell V3"]');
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
  const shell=page.frameLocator('iframe[title="AquaCAD Workspace Shell V3"]');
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
  const shell=page.frameLocator('iframe[title="AquaCAD Workspace Shell V3"]');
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
  await prepareWorkspace(page);
  await page.goto('/?cadEngine=occt');
  await page.getByRole('button',{name:/Projects/}).first().click();
  await page.getByRole('button',{name:/Voi Water Supply E2E/}).click();
  await page.getByRole('button',{name:/CAD & 3D workspace/}).click();
  const shell=page.frameLocator('iframe[title="AquaCAD Workspace Shell V3"]');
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
  await selectBothLines();
  await command.fill('JOIN');await command.press('Enter');
  // JOIN operates on the preselected set and completes synchronously; it does not open a dynamic-input prompt.
  await expect(viewport).toContainText('JOIN completed',{timeout:15_000});
  await expect(viewport).toContainText('2 entities');
  await expect(viewport).toContainText('JOIN completed');

  await command.fill('DESELECT');await command.press('Enter');
  await command.fill('SELECT');await command.press('Enter');
  await canvas.click({position:{x:144,y:120}});
  await expect(viewport).toContainText('1 selected');
  await command.fill('EXPLODE');await command.press('Enter');
  // EXPLODE also consumes the preselected entity immediately.
  await expect(viewport).toContainText('EXPLODE completed',{timeout:15_000});
  await expect(viewport).toContainText('3 entities');
  await expect(viewport).toContainText('EXPLODE completed');

  await selectBothLines();
  await command.fill('ERASE');await command.press('Enter');
  // ERASE consumes the preselected set immediately; verify the remaining unrelated entity.
  await expect(viewport).toContainText('ERASE completed',{timeout:15_000});
  await expect(viewport).toContainText('1 entities');
  await expect(viewport).toContainText('ERASE completed');
});


test('AquaCAD OFFSET supports straight lines and bulged polyline curves through the command interpreter',async({page})=>{
  test.setTimeout(180_000);
  const workspace=await prepareWorkspace(page);
  await page.goto('/?cadEngine=occt');
  await page.getByRole('button',{name:/Projects/}).first().click();
  await page.getByRole('button',{name:/Voi Water Supply E2E/}).click();
  await page.getByRole('button',{name:/CAD & 3D workspace/}).click();
  const shell=page.frameLocator('iframe[title="AquaCAD Workspace Shell V3"]');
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
  const shell=page.frameLocator('iframe[title="AquaCAD Workspace Shell V3"]');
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
  const shell=page.frameLocator('iframe[title="AquaCAD Workspace Shell V3"]');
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
  const shell=page.frameLocator('iframe[title="AquaCAD Workspace Shell V3"]');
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
  const shell=page.frameLocator('iframe[title="AquaCAD Workspace Shell V3"]');
  const viewport=shell.locator('#vp [data-aquacad-occt-viewport="true"]');
  const canvas=viewport.locator('canvas[aria-label="Open CASCADE 2D model space"]');
  const command=shell.locator('#ci');
  const dynamic=shell.getByLabel('Dynamic coordinate or polar input');
  await expect(canvas).toBeVisible();
  await expect(viewport).toContainText('OCCT kernel ready',{timeout:90_000});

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

  // Verify the OCCT canvas has painted the active-layer circle stroke colour,
  // not merely stored the geometry in the project document.
  await expect.poll(()=>canvas.evaluate(element=>{
    const ctx=element.getContext('2d');
    if(!ctx)return 0;
    const pixels=ctx.getImageData(0,0,element.width,element.height).data;
    let count=0;
    for(let i=0;i<pixels.length;i+=4){
      if(pixels[i]===21&&pixels[i+1]===44&&pixels[i+2]===58&&pixels[i+3]>0)count++;
    }
    return count;
  })).toBeGreaterThan(20);
});


test('OCCT CIRCLE supports AutoCAD 2-point and 3-point construction methods', async ({ page }) => {
  test.setTimeout(180_000);
  const workspace = await prepareWorkspace(page);
  await page.goto('/?cadEngine=occt');
  await page.getByRole('button', { name: /Projects/ }).first().click();
  await page.getByRole('button', { name: /Voi Water Supply E2E/ }).click();
  await page.getByRole('button', { name: /CAD & 3D workspace/ }).click();

  const shell = page.frameLocator('iframe[title="AquaCAD Workspace Shell V3"]');
  const viewport = shell.locator('#vp [data-aquacad-occt-viewport="true"]');
  const command = shell.locator('#ci');
  const dynamic = shell.getByLabel('Dynamic coordinate or polar input');
  await expect(viewport).toContainText('OCCT kernel ready', { timeout: 90_000 });

  await command.fill('CIRCLE'); await command.press('Enter');
  await command.fill('2P'); await command.press('Enter');
  await expect(viewport).toContainText('first endpoint of circle diameter');
  await dynamic.fill('0,0'); await dynamic.press('Enter');
  await dynamic.fill('4,0'); await dynamic.press('Enter');
  await expect(viewport).toContainText('CIRCLE: 1 OCCT drawing entity/entities committed.', { timeout: 30_000 });

  await command.fill('CIRCLE'); await command.press('Enter');
  await command.fill('3P'); await command.press('Enter');
  await dynamic.fill('10,0'); await dynamic.press('Enter');
  await dynamic.fill('12,0'); await dynamic.press('Enter');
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
  const shell=page.frameLocator('iframe[title="AquaCAD Workspace Shell V3"]');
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
  const shell=page.frameLocator('iframe[title="AquaCAD Workspace Shell V3"]');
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
  const shell=page.frameLocator('iframe[title="AquaCAD Workspace Shell V3"]');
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
  const shell=page.frameLocator('iframe[title="AquaCAD Workspace Shell V3"]');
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
  const shell=page.frameLocator('iframe[title="AquaCAD Workspace Shell V3"]');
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
  const shell=page.frameLocator('iframe[title="AquaCAD Workspace Shell V3"]');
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
  const shell=page.frameLocator('iframe[title="AquaCAD Workspace Shell V3"]');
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
  const shell=page.frameLocator('iframe[title="AquaCAD Workspace Shell V3"]');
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
  const shell=page.frameLocator('iframe[title="AquaCAD Workspace Shell V3"]');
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
  const shell=page.frameLocator('iframe[title="AquaCAD Workspace Shell V3"]');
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
  const shell = page.frameLocator('iframe[title="AquaCAD Workspace Shell V3"]');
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
