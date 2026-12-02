import { describe, expect, it } from 'vitest';
import {
  createKJDrawProjectDocument,
  exportAquaCadShapes,
  importAquaCadShapes,
  openKJDrawProjectDocument,
  syncWaterCadShapes,
  waterCadToAquaCadShapes,
  type AquaCad2DShape,
} from '../kjdraw-engine-adapter';

describe('AquaCAD KJDraw 2D document bridge', () => {
  it('creates project-scoped native documents', () => {
    const first = createKJDrawProjectDocument('project-a');
    const second = createKJDrawProjectDocument('project-b');
    expect(first.document.id).not.toBe(second.document.id);
    expect(first.document.id).toContain('project-a');
    expect(second.document.id).toContain('project-b');
  });

  it('round-trips supported legacy 2D primitives through native KJDraw entities', async () => {
    const project = createKJDrawProjectDocument('round-trip-project', 'meter');
    const input: AquaCad2DShape[] = [
      { id: 'line-1', type: 'line', points: [{ x: 0, y: 0 }, { x: 12, y: 5 }], layer: '0', color: '#e53935', lineType: 'DASHED', lineWeightMm: 0.35 },
      { id: 'circle-1', type: 'circle', points: [{ x: 20, y: 15 }], radius: 4, layer: 'PIPES' },
      { id: 'rect-1', type: 'rect', points: [{ x: 30, y: 10 }, { x: 40, y: 18 }], layer: 'STRUCTURES' },
      { id: 'poly-1', type: 'polyline', points: [{ x: 1, y: 1 }, { x: 4, y: 1 }, { x: 5, y: 3 }], closed: false, layer: '0' },
    ];

    await importAquaCadShapes(project, input);
    expect(project.document.validate().valid).toBe(true);
    expect(project.document.listEntities()).toHaveLength(4);

    const output = exportAquaCadShapes(project.document);
    expect(output).toHaveLength(4);
    expect(output.find(shape => shape.id === 'line-1')).toMatchObject({
      type: 'line',
      points: [{ x: 0, y: 0 }, { x: 12, y: 5 }],
      color: '#e53935',
      lineType: 'DASHED',
      lineWeightMm: 0.35,
    });
    expect(output.find(shape => shape.id === 'circle-1')).toMatchObject({
      type: 'circle',
      points: [{ x: 20, y: 15 }],
      radius: 4,
      layer: 'PIPES',
    });
    expect(output.find(shape => shape.id === 'rect-1')).toMatchObject({
      type: 'rect',
      points: [{ x: 30, y: 10 }, { x: 40, y: 18 }],
      layer: 'STRUCTURES',
    });
    expect(output.find(shape => shape.id === 'poly-1')).toMatchObject({
      type: 'polyline',
      points: [{ x: 1, y: 1 }, { x: 4, y: 1 }, { x: 5, y: 3 }],
    });
    expect(project.warnings).toEqual([]);
  });


  it('reopens native drawings only for their owning AquaCAD project', () => {
    const owner = createKJDrawProjectDocument('owner-project');
    const saved = owner.document.serialize();
    const reopened = openKJDrawProjectDocument('owner-project', saved);
    expect(reopened.document.id).toBe(owner.document.id);
    expect(() => openKJDrawProjectDocument('other-project', saved)).toThrow(/different AquaCAD project/i);
  });

  it('projects and synchronizes water-network components into the native KJDraw document', async () => {
    const waterCad = {
      schemaVersion: 1 as const,
      units: 'm' as const,
      verticalDatum: 'Project datum',
      components: [
        { id: 'P-01', kind: 'pipe' as const, geometry: [{ x: 0, y: 0 }, { x: 10, y: 0 }], properties: { tag: 'P-01', description: '', nominalDiameterMm: 110 } },
        { id: 'T-01', kind: 'tank' as const, geometry: [{ x: 20, y: 5 }], properties: { tag: 'T-01', description: '', tankDiameterM: 6 } },
        { id: 'CH-01', kind: 'chamber' as const, geometry: [{ x: 30, y: 5 }], properties: { tag: 'CH-01', description: '', chamberLengthM: 2, chamberWidthM: 1 } },
      ],
    };
    const shapes = waterCadToAquaCadShapes(waterCad, 0.001);
    expect(shapes).toHaveLength(3);
    expect(shapes.find(shape => shape.id === 'water-P-01')).toMatchObject({
      type: 'polyline',
      layer: 'WATER_PIPE',
      points: [{ x: 0, y: 0 }, { x: 10000, y: 0 }],
    });
    expect(shapes.find(shape => shape.id === 'water-T-01')).toMatchObject({
      type: 'circle',
      radius: 3000,
      layer: 'WATER_STRUCTURE',
    });
    expect(shapes.find(shape => shape.id === 'water-CH-01')).toMatchObject({
      type: 'rect',
      points: [{ x: 29000, y: 4500 }, { x: 31000, y: 5500 }],
      layer: 'WATER_CHAMBER',
    });

    const project = createKJDrawProjectDocument('water-sync-project', 'millimeter');
    await syncWaterCadShapes(project, shapes);
    expect(project.document.listEntities().map(entity => entity.id).sort()).toEqual(['water-CH-01', 'water-P-01', 'water-T-01']);

    const moved = waterCadToAquaCadShapes({
      ...waterCad,
      components: waterCad.components.map(component => component.id === 'P-01'
        ? { ...component, geometry: [{ x: 0, y: 0 }, { x: 12, y: 0 }] }
        : component),
    }, 0.001);
    await syncWaterCadShapes(project, moved);
    expect(exportAquaCadShapes(project.document).find(shape => shape.id === 'water-P-01')?.points[1]).toEqual({ x: 12000, y: 0 });

    await syncWaterCadShapes(project, []);
    expect(project.document.listEntities().filter(entity => entity.id.startsWith('water-'))).toHaveLength(0);
  });

  it('maps ACI colors when truecolor is null and does not invent zero lineweight', async () => {
    const project = createKJDrawProjectDocument('aci-color-project');
    await project.sdk.executeCommand('CREATE', {
      type: 'LINE',
      payload: { start: [0, 0, 0], end: [5, 0, 0], color: 1, trueColor: null, lineweight: null },
      options: { id: 'aci-red-line' },
    }, { document: project.document });
    const [line] = exportAquaCadShapes(project.document);
    expect(line.color).toBe('#e53935');
    expect(line.lineWeightMm).toBeUndefined();
  });

  it('reports unsupported or malformed legacy geometry instead of silently dropping it', async () => {
    const project = createKJDrawProjectDocument('warning-project');
    await importAquaCadShapes(project, [
      { id: 'bad-circle', type: 'circle', points: [], radius: 0, layer: '0' },
      { id: 'bad-line', type: 'line', points: [{ x: 1, y: 1 }], layer: '0' },
    ]);
    expect(project.document.listEntities()).toHaveLength(0);
    expect(project.warnings).toHaveLength(2);
  });
  it('exports valid compatibility geometry for native ellipses without losing exact ellipse parameters', async () => {
    const project = createKJDrawProjectDocument('ellipse-round-trip-project');
    await importAquaCadShapes(project, [{
      id: 'ellipse-1',
      type: 'polyline',
      points: [],
      layer: '0',
      ellipse: {
        center: { x: 8, y: 12 },
        majorRadius: 10,
        minorRadius: 4,
        rotationRad: Math.PI / 6,
      },
    }]);
    const [ellipse] = exportAquaCadShapes(project.document);
    expect(ellipse.type).toBe('polyline');
    expect(ellipse.points.length).toBe(65);
    expect(ellipse.closed).toBe(true);
    expect(ellipse.ellipse).toMatchObject({
      center: { x: 8, y: 12 },
      majorRadius: 10,
      minorRadius: 4,
    });
    expect(ellipse.ellipse?.rotationRad).toBeCloseTo(Math.PI / 6, 12);
  });

});
