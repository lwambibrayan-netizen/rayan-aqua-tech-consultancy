import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

describe('deployment and data-boundary configuration', () => {
  it('uses supported Vercel function configuration without an invalid runtime override', () => {
    const config = JSON.parse(readFileSync(resolve(process.cwd(), 'vercel.json'), 'utf8'));
    for (const entry of ['api/projects.ts', 'api/[...path].ts']) {
      expect(config.functions[entry]?.maxDuration).toBe(30);
      expect(config.functions[entry]).not.toHaveProperty('runtime');
    }
    expect(config.buildCommand).toBe('npm run build');
    expect(config.outputDirectory).toBe('dist');
  });
  it('passes the public Supabase project identity to authenticated API routes and validates it against the access-token issuer', () => {
    const client = readFileSync(resolve(process.cwd(), 'client.ts'), 'utf8');
    const api = readFileSync(resolve(process.cwd(), 'api/[...path].ts'), 'utf8');
    expect(client).toContain("apikey: anonKey!");
    expect(client).toContain("'x-supabase-url': url!");
    expect(api).toContain("request.headers.get('x-supabase-url')");
    expect(api).toContain("request.headers.get('apikey')");
    expect(api).toContain("tokenIssuer !== `${configuredOrigin}/auth/v1`");
    expect(api).toContain('supabaseFor(token, request)');
  });
  it('enables RLS and owner predicates for every project data table', () => {
    const schema = readFileSync(resolve(process.cwd(), 'supabase/schema.sql'), 'utf8');
    for (const table of ['projects', 'project_documents', 'gis_drafts']) {
      expect(schema).toContain(`alter table public.${table} enable row level security`);
    }
    expect(schema.split('auth.uid()').length - 1).toBeGreaterThanOrEqual(6);
  });
  it('does not ship privileged database or AppDeploy credentials in the browser client', () => {
    const client = readFileSync(resolve(process.cwd(), 'client.ts'), 'utf8');
    expect(client).not.toContain('SUPABASE_SERVICE_ROLE_KEY');
    expect(client.toLowerCase()).not.toContain('appdeploy');
  });
  it('routes PyQGIS status checks separately from terrain operations', () => {
    const api = readFileSync(resolve(process.cwd(), 'api/[...path].ts'), 'utf8');
    expect(api).toContain("path[3] !== 'status'");
    expect(api).toContain("path[3] === 'status' && method === 'POST'");
    expect(api).toContain('PYQGIS_API_URL');
    expect(api).toContain('PYQGIS_API_KEY');
  });
  it('forwards validated GIS chunk metadata through the authenticated PyQGIS import proxy', () => {
    const api = readFileSync(resolve(process.cwd(), 'api/[...path].ts'), 'utf8');
    expect(api).toContain("const uploadId = String(input.uploadId ?? '')");
    expect(api).toContain("const chunkIndex = Number(input.chunkIndex ?? 0)");
    expect(api).toContain("const totalChunks = Number(input.totalChunks ?? 1)");
    expect(api).toContain("if (!/^[a-f0-9]{32}$/.test(uploadId)");
    expect(api).toContain('totalChunks > 40');
    expect(api).toContain('fileName, fileBase64, uploadId, chunkIndex, totalChunks, userId, projectId');
  });
  it('keeps hydraulic simulation on the EPANET solver rather than a display-only estimate', () => {
    const epanet = readFileSync(resolve(process.cwd(), 'EpanetEnginePanel.tsx'), 'utf8');
    expect(epanet).toContain("from 'epanet-js'");
    expect(epanet).toContain('new Workspace()');
    expect(epanet).toContain('new EpanetProject(ws)');
    expect(epanet).toContain('m.runH()');
    expect(epanet).toContain('getLinkValue');
  });
  it('distinguishes the DEM-grid routing helper from server-side PyQGIS analysis', () => {
    const gis = readFileSync(resolve(process.cwd(), 'GisEnginePanel.tsx'), 'utf8');
    expect(gis).toContain('findLeastCostRoute');
    expect(gis).toContain('fetchTerrainElevations');
    expect(gis).toContain("'/gis-terrain/' + operation");
    expect(gis).toContain('local 17');
  });
  it('calculates terrain profile chainage in metres and reports uphill grade', () => {
    const service = readFileSync(resolve(process.cwd(), 'app.py'), 'utf8');
    expect(service).toContain('QgsGeometry.fromPolylineXY(points)');
    expect(service).toContain('length=geom.length()');
    expect(service).toContain('chainage_m');
    expect(service).toContain('maximum_uphill_grade_percent');
    expect(service).not.toContain('"maximum_uphill_grade_percent":None');
  });
});
