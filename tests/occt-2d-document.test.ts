import { describe, expect, it } from 'vitest';
import {
  commitOcct2DEntities,
  createOcct2DDocumentStore,
  redoOcct2DDocument,
  undoOcct2DDocument,
  validateOcct2DEntities,
  type OcctDocumentEntity,
} from '../occt-2d-document';

const line = (id: string, x2 = 1): OcctDocumentEntity => ({
  id, type: 'line', points: [{ x: 0, y: 0 }, { x: x2, y: 0 }], layer: '0',
});

describe('OCCT 2D serializable document', () => {
  it('creates a metre-based document with stable entity records', () => {
    const store = createOcct2DDocumentStore([line('l1', 2)]);
    expect(store.document).toMatchObject({
      schemaVersion: 1, units: 'm', entities: [{ id: 'l1', type: 'line' }],
    });
  });

  it('commits an atomic edit and supports undo then redo', () => {
    const initial = createOcct2DDocumentStore([line('l1')]);
    const edited = commitOcct2DEntities(initial, [line('l1'), line('l2', 3)]);
    expect(edited.document.entities).toHaveLength(2);
    const undone = undoOcct2DDocument(edited);
    expect(undone.document.entities.map(entity => entity.id)).toEqual(['l1']);
    const redone = redoOcct2DDocument(undone);
    expect(redone.document.entities.map(entity => entity.id)).toEqual(['l1', 'l2']);
  });

  it('clears redo history after a new edit following undo', () => {
    const first = createOcct2DDocumentStore([line('l1')]);
    const second = commitOcct2DEntities(first, [line('l1'), line('l2')]);
    const undone = undoOcct2DDocument(second);
    const branched = commitOcct2DEntities(undone, [line('l1'), line('l3')]);
    expect(branched.redoStack).toHaveLength(0);
    expect(redoOcct2DDocument(branched)).toBe(branched);
  });

  it('validates arc parameters and polyline segment bulges', () => {\n    expect(() => createOcct2DDocumentStore([{ id: 'a1', type: 'arc', points: [{ x: 0, y: 0 }], radius: 2, startAngle: 0, endAngle: Math.PI, layer: '0' }])).not.toThrow();\n    expect(() => createOcct2DDocumentStore([{ id: 'a2', type: 'arc', points: [{ x: 0, y: 0 }], radius: 2, startAngle: 0, endAngle: Math.PI * 2, layer: '0' }])).toThrow(/one full revolution/);\n    expect(() => createOcct2DDocumentStore([{ id: 'p1', type: 'polyline', points: [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 2, y: 0 }], bulges: [0.5], layer: '0' }])).toThrow(/one value per segment/);\n  });\n\n  it('rejects duplicate IDs, non-finite coordinates and invalid primitive geometry', () => {
    expect(() => validateOcct2DEntities([line('same'), line('same')])).toThrow(/Duplicate/);
    expect(() => validateOcct2DEntities([{ ...line('bad'), points: [{ x: Number.NaN, y: 0 }, { x: 1, y: 0 }] }])).toThrow(/finite/);
    expect(() => validateOcct2DEntities([{ ...line('zero'), points: [{ x: 1, y: 1 }, { x: 1, y: 1 }] }])).toThrow(/zero length/);
    expect(() => validateOcct2DEntities([{ id: 'c1', type: 'circle', points: [{ x: 0, y: 0 }], radius: 0, layer: '0' }])).toThrow(/radius/);
  });
});
