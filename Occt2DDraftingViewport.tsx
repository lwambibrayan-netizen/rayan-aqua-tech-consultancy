import { useCallback, useEffect, useRef, useState } from 'react';
import type { PointerEvent as ReactPointerEvent, WheelEvent as ReactWheelEvent } from 'react';
import { buildOcct2DGeometry, type Occt2DEntity, type Occt2DPoint } from './occt-2d-drafting';
import { getOcctWorker } from './occt-kernel';
import { acceptOcctCommandPoint, beginOcctCommand, resolveOcctCommand, type OcctCommandSession } from './occt-cad-command-core';
import { commitOcct2DEntities, createOcct2DDocumentStore, redoOcct2DDocument, undoOcct2DDocument } from './occt-2d-document';
type Shape = { id: string; type: 'line' | 'polyline' | 'rect' | 'circle'; points: Occt2DPoint[]; radius?: number; bulges?: number[]; layer: string; closed?: boolean; };

type Props = {
  targetWindow: Window;
    initialShapes: Shape[];
  onShapesChange: (shapes: Shape[]) => void;
  onSave: () => void;
};

type Tool = 'select' | 'line' | 'circle' | 'rect' | 'arc';
const GRID_MINOR = 0.2;
const GRID_MAJOR = 1;

function toOcctEntity(shape: Shape): Occt2DEntity | null {
  if (shape.type === 'circle' && shape.points[0] && shape.radius && shape.radius > 0) {
    return { id: shape.id, type: 'circle', center: shape.points[0], radius: shape.radius };
  }
  if (shape.type === 'line' && shape.points.length >= 2) {
    return { id: shape.id, type: 'line', points: [shape.points[0], shape.points[1]] };
  }
  if (shape.type === 'rect' && shape.points.length >= 2) {
    return { id: shape.id, type: 'rect', points: [shape.points[0], shape.points[1]] };
  }
  if (shape.type === 'polyline' && shape.points.length >= 2) {
    return { id: shape.id, type: 'polyline', points: shape.points, closed: shape.closed, bulges: shape.bulges };
  }
  return null;
}

export default function Occt2DDraftingViewport({ targetWindow, initialShapes, onShapesChange, onSave }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const shapesRef = useRef<Shape[]>(initialShapes);
  const pathsRef = useRef<Occt2DPoint[][]>([]);
  const geometryReleaseRef = useRef<(() => Promise<void>) | null>(null);
  const documentStoreRef = useRef(createOcct2DDocumentStore(initialShapes));
  const toolRef = useRef<Tool>('select');
  const commandSessionRef = useRef<OcctCommandSession | null>(null);
  const panRef = useRef({ x: 0, y: 0, dragging: false, lastX: 0, lastY: 0 });
  const viewRef = useRef({ scale: 48, ox: 0, oy: 0 });
  const cursorWorldRef = useRef<Occt2DPoint | null>(null);
  const [status, setStatus] = useState('Open CASCADE 2D drafting ready.');
  const [tool, setTool] = useState<Tool>('select');
  const [geometryReady, setGeometryReady] = useState(false);
  const [kernelReady, setKernelReady] = useState(false);
  const [gridVisible, setGridVisible] = useState(true);
  const [objectSnapEnabled, setObjectSnapEnabled] = useState(true);
  const [gridSnapEnabled, setGridSnapEnabled] = useState(true);

  const publish = useCallback((next: Shape[]) => {
    documentStoreRef.current = commitOcct2DEntities(documentStoreRef.current, next);
    shapesRef.current = next;
    onShapesChange(next.filter(shape => !shape.id.startsWith('water-')));
  }, [onShapesChange]);

  const setActiveTool = useCallback((next: Tool) => {
    toolRef.current = next;
    commandSessionRef.current = beginOcctCommand(next === 'rect' ? 'rectangle' : next);
    setTool(next);
    setStatus(next === 'select' ? 'Select objects or enter a CAD command.' : next.toUpperCase() + ': specify first point.');
  }, []);

  const execute = useCallback((raw: string) => {
    const input = raw.trim();
    if (!input) return;
    const [name, ...args] = input.split(/\s+/);
    const command = name.toUpperCase();
    const spec = resolveOcctCommand(input);
    if (spec) { setActiveTool(spec.id === 'rectangle' ? 'rect' : spec.id); return; }
    if (command === 'U' || command === 'UNDO') {
      const nextStore = undoOcct2DDocument(documentStoreRef.current);
      if (nextStore !== documentStoreRef.current) {
        documentStoreRef.current = nextStore;
        const next = nextStore.document.entities.map(entity => ({ ...entity, points: [...entity.points] })) as Shape[];
        shapesRef.current = next;
        onShapesChange(next);
        setStatus('Undo completed.');
      } else setStatus('Nothing to undo.');
      return;
    }
    if (command === 'REDO') {
      const nextStore = redoOcct2DDocument(documentStoreRef.current);
      if (nextStore !== documentStoreRef.current) {
        documentStoreRef.current = nextStore;
        const next = nextStore.document.entities.map(entity => ({ ...entity, points: [...entity.points] })) as Shape[];
        shapesRef.current = next;
        onShapesChange(next);
        setStatus('Redo completed.');
      } else setStatus('Nothing to redo.');
      return;
    }
    if (command === 'QSAVE' || command === 'SAVE') { onSave(); setStatus('Project save requested.'); return; }
    if (command === 'NEW') {
      publish(shapesRef.current.filter(shape => shape.id.startsWith('water-')));
      setStatus('New drawing started; linked water-network geometry retained.'); return;
    }
    if (command === 'ERASE' || command === 'DELETE') {
      publish(shapesRef.current.filter(shape => shape.id.startsWith('water-')));
      setStatus('Drawing entities cleared.'); return;
    }
    if (command === 'ZOOM' && ['E', 'A'].includes((args[0] || 'E').toUpperCase())) {
      const points = shapesRef.current.flatMap(shape => shape.points || []);
      if (points.length) {
        const minX = Math.min(...points.map(point => point.x)), maxX = Math.max(...points.map(point => point.x));
        const minY = Math.min(...points.map(point => point.y)), maxY = Math.max(...points.map(point => point.y));
        const canvas = canvasRef.current;
        const width = canvas?.clientWidth || 800, height = canvas?.clientHeight || 600;
        const spanX = Math.max(1, maxX - minX), spanY = Math.max(1, maxY - minY);
        const scale = Math.max(2, Math.min(500, Math.min(width / (spanX * 1.2), height / (spanY * 1.2))));
        viewRef.current = { scale, ox: -(minX + maxX) * 0.5 * scale, oy: (minY + maxY) * 0.5 * scale };
      } else viewRef.current = { scale: 48, ox: 0, oy: 0 };
      setStatus('Zoom extents applied.'); return;
    }
    setStatus('Command not yet connected to OCCT 2D: ' + command);
  }, [onSave, onShapesChange, publish, setActiveTool]);

  useEffect(() => {
    let cancelled = false;
    setStatus('Initializing Open CASCADE WebAssembly kernel…');
    void getOcctWorker().then(() => {
      if (!cancelled) {
        setKernelReady(true);
        setStatus('OCCT kernel ready; 2D drafting commands are available.');
      }
    }).catch(error => {
      if (!cancelled) setStatus('OCCT worker initialization failed: ' + (error instanceof Error ? error.message : String(error)));
    });
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    const listener = (event: MessageEvent) => {
      if (event.source !== targetWindow.parent) return;
      const data = event.data;
      if (data?.type === 'AQUACAD_CADCRAFT_COMMAND') execute(String(data.text || ''));
      if (data?.type === 'AQUACAD_ENGINE_SYNC' && Array.isArray(data.shapes)) {
        const incoming = data.shapes as Shape[];
        shapesRef.current = incoming;
        documentStoreRef.current = createOcct2DDocumentStore(incoming);
        onShapesChange(incoming.filter(shape => !shape.id.startsWith('water-')));
      }
      if (data?.type === 'AQUACAD_SETTING') {
        if (data.key === 'GRID') { setGridVisible(Boolean(data.value)); setStatus(data.value ? 'Grid enabled.' : 'Grid hidden.'); }
        if (data.key === 'OSNAP') setObjectSnapEnabled(Boolean(data.value));
        if (data.key === 'SNAP') setGridSnapEnabled(Boolean(data.value));
      }
    };
    targetWindow.addEventListener('message', listener);
    setStatus('Open CASCADE 2D engine connected to the V3 command bridge.');
    return () => targetWindow.removeEventListener('message', listener);
  }, [execute, onShapesChange, targetWindow]);

  useEffect(() => {
    let cancelled = false;
    let nextRelease: (() => Promise<void>) | null = null;
    const entities = shapesRef.current.map(toOcctEntity).filter((item): item is Occt2DEntity => item !== null);
    if (!entities.length) {
      pathsRef.current = [];
      setGeometryReady(true);
      void geometryReleaseRef.current?.();
      geometryReleaseRef.current = null;
      return;
    }
    setGeometryReady(false);
    void buildOcct2DGeometry(entities).then(async geometry => {
      if (cancelled) { await geometry.release(); return; }
      nextRelease = geometry.release;
      const previous = geometryReleaseRef.current;
      geometryReleaseRef.current = geometry.release;
      pathsRef.current = geometry.edgePaths.map(path => [...path]);
      setGeometryReady(true);
      if (previous) await previous();
      setStatus('OCCT generated ' + geometry.edgeCount + ' analytic drawing edges.');
    }).catch(error => {
      if (!cancelled) setStatus('OCCT geometry error: ' + (error instanceof Error ? error.message : String(error)));
    });
    return () => { cancelled = true; void nextRelease; };
  }, [initialShapes]);

  const worldToScreen = (point: Occt2DPoint, width: number, height: number) => ({
    x: width / 2 + viewRef.current.ox + point.x * viewRef.current.scale,
    y: height / 2 + viewRef.current.oy - point.y * viewRef.current.scale,
  });

  const render = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const rect = canvas.getBoundingClientRect();
    const ratio = window.devicePixelRatio || 1;
    const width = Math.max(1, rect.width), height = Math.max(1, rect.height);
    if (canvas.width !== Math.round(width * ratio) || canvas.height !== Math.round(height * ratio)) {
      canvas.width = Math.round(width * ratio); canvas.height = Math.round(height * ratio);
    }
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    ctx.fillStyle = '#85898D'; ctx.fillRect(0, 0, width, height);
    const scale = viewRef.current.scale;
    const lowerX = (-width / 2 - viewRef.current.ox) / scale;
    const upperX = (width / 2 - viewRef.current.ox) / scale;
    const lowerY = (-height / 2 + viewRef.current.oy) / scale;
    const upperY = (height / 2 + viewRef.current.oy) / scale;
    const drawGrid = (step: number, color: string, lineWidth: number) => {
      ctx.beginPath(); ctx.strokeStyle = color; ctx.lineWidth = lineWidth;
      for (let x = Math.ceil(lowerX / step) * step; x <= upperX && x < lowerX + 300; x += step) {
        const sx = worldToScreen({ x, y: 0 }, width, height).x; ctx.moveTo(sx, 0); ctx.lineTo(sx, height);
      }
      for (let y = Math.ceil(lowerY / step) * step; y <= upperY && y < lowerY + 300; y += step) {
        const sy = worldToScreen({ x: 0, y }, width, height).y; ctx.moveTo(0, sy); ctx.lineTo(width, sy);
      }
      ctx.stroke();
    };
    if (gridVisible) {
      drawGrid(GRID_MINOR, '#B5BBC0', 0.55);
      drawGrid(GRID_MAJOR, '#D5D9DC', 1);
    }
    const origin = worldToScreen({ x: 0, y: 0 }, width, height);
    ctx.strokeStyle = '#D65A5A'; ctx.lineWidth = 1.2; ctx.beginPath(); ctx.moveTo(0, origin.y); ctx.lineTo(width, origin.y); ctx.stroke();
    ctx.strokeStyle = '#4A9B74'; ctx.beginPath(); ctx.moveTo(origin.x, 0); ctx.lineTo(origin.x, height); ctx.stroke();
    ctx.strokeStyle = '#152C3A'; ctx.lineWidth = 1.8; ctx.lineJoin = 'round';
    for (const path of pathsRef.current) {
      if (path.length < 2) continue;
      ctx.beginPath();
      const first = worldToScreen(path[0], width, height); ctx.moveTo(first.x, first.y);
      for (let i = 1; i < path.length; i++) { const point = worldToScreen(path[i], width, height); ctx.lineTo(point.x, point.y); }
      ctx.stroke();
    }
    const commandSession = commandSessionRef.current;
    const cursor = cursorWorldRef.current;
    if (commandSession && cursor && commandSession.points.length > 0 && commandSession.command !== 'select') {
      const first = commandSession.points[0];
      const a = worldToScreen(first, width, height);
      const b = worldToScreen(cursor, width, height);
      ctx.save();
      ctx.strokeStyle = '#F5A623'; ctx.lineWidth = 1.5; ctx.setLineDash([6, 4]); ctx.beginPath();
      if (commandSession.command === 'line') {
        ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y);
      } else if (commandSession.command === 'rectangle') {
        ctx.rect(a.x, a.y, b.x - a.x, b.y - a.y);
      } else if (commandSession.command === 'circle') {
        ctx.arc(a.x, a.y, Math.hypot(b.x - a.x, b.y - a.y), 0, Math.PI * 2);
      } else if (commandSession.command === 'arc') {
        const middle = commandSession.points[1];
        if (!middle) { ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); }
        else {
          const determinant = 2 * (first.x * (middle.y - cursor.y) + middle.x * (cursor.y - first.y) + cursor.x * (first.y - middle.y));
          if (Math.abs(determinant) > 1e-12) {
            const first2 = first.x * first.x + first.y * first.y;
            const middle2 = middle.x * middle.x + middle.y * middle.y;
            const end2 = cursor.x * cursor.x + cursor.y * cursor.y;
            const center = {
              x: (first2 * (middle.y - cursor.y) + middle2 * (cursor.y - first.y) + end2 * (first.y - middle.y)) / determinant,
              y: (first2 * (cursor.x - middle.x) + middle2 * (first.x - cursor.x) + end2 * (middle.x - first.x)) / determinant,
            };
            const radius = Math.hypot(first.x - center.x, first.y - center.y);
            const startAngle = Math.atan2(first.y - center.y, first.x - center.x);
            const midAngle = Math.atan2(middle.y - center.y, middle.x - center.x);
            const endAngle = Math.atan2(cursor.y - center.y, cursor.x - center.x);
            const positive = (angle: number) => (angle + Math.PI * 2) % (Math.PI * 2);
            const midOffset = positive(midAngle - startAngle), endOffset = positive(endAngle - startAngle);
            const sweep = midOffset <= endOffset ? endOffset : endOffset - Math.PI * 2;
            for (let step = 0; step <= 32; step++) {
              const angle = startAngle + sweep * step / 32;
              const point = worldToScreen({ x: center.x + radius * Math.cos(angle), y: center.y + radius * Math.sin(angle) }, width, height);
              if (step === 0) ctx.moveTo(point.x, point.y); else ctx.lineTo(point.x, point.y);
            }
          }
        }
      }
      ctx.stroke(); ctx.restore();
    }
    ctx.fillStyle = '#1B2832'; ctx.font = '12px Arial'; ctx.fillText(geometryReady ? 'OCCT geometry ready' : 'Building OCCT geometry…', 12, height - 12);
  }, [geometryReady, gridVisible]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const observer = new ResizeObserver(render);
    observer.observe(canvas);
    render();
    return () => observer.disconnect();
  }, [render]);

  useEffect(() => () => { void geometryReleaseRef.current?.(); }, []);

  const screenToWorld = (x: number, y: number): Occt2DPoint => {
    const canvas = canvasRef.current!;
    const rect = canvas.getBoundingClientRect();
    const scale = viewRef.current.scale;
    return {
      x: (x - rect.width / 2 - viewRef.current.ox) / scale,
      y: -(y - rect.height / 2 - viewRef.current.oy) / scale,
    };
  };

  const pointerDown = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    if (event.button === 1 || event.button === 2) {
      panRef.current = { x: viewRef.current.ox, y: viewRef.current.oy, dragging: true, lastX: event.clientX, lastY: event.clientY };
      event.currentTarget.setPointerCapture(event.pointerId); return;
    }
    if (event.button !== 0) return;
    let point = screenToWorld(event.nativeEvent.offsetX, event.nativeEvent.offsetY);
    cursorWorldRef.current = point;
    const snapCandidates = shapesRef.current.flatMap(shape => shape.points || []);
    const nearest = objectSnapEnabled ? snapCandidates
      .map(candidate => ({ candidate, distance: Math.hypot((candidate.x - point.x) * viewRef.current.scale, (candidate.y - point.y) * viewRef.current.scale) }))
      .filter(item => item.distance <= 10)
      .sort((a, b) => a.distance - b.distance)[0] : undefined;
    if (nearest) point = nearest.candidate;
    else if (gridSnapEnabled) point = { x: Math.round(point.x / GRID_MINOR) * GRID_MINOR, y: Math.round(point.y / GRID_MINOR) * GRID_MINOR };
    if (toolRef.current === 'select') {
      setStatus('Select mode: window and entity selection are the next command-core interaction.');
      return;
    }
    const session = commandSessionRef.current ?? beginOcctCommand(toolRef.current === 'rect' ? 'rectangle' : toolRef.current);
    const result = acceptOcctCommandPoint(session, point, () => 'occt-' + crypto.randomUUID());
    if (result.status === 'prompt') {
      commandSessionRef.current = result.session;
      setStatus(toolRef.current.toUpperCase() + ': ' + result.session.prompt + '.');
      render();
      return;
    }
    commandSessionRef.current = beginOcctCommand(toolRef.current === 'rect' ? 'rectangle' : toolRef.current);
    if (result.status !== 'complete') return;
    const entity = result.entity;
    const nextShape: Shape = entity.type === 'arc'
      ? (() => {
          const center = entity.points[0];
          const startAngle = entity.startAngle ?? 0;
          const endAngle = entity.endAngle ?? startAngle;
          const pointAt = (angle: number) => ({ x: center.x + (entity.radius ?? 0) * Math.cos(angle), y: center.y + (entity.radius ?? 0) * Math.sin(angle) });
          return { id: entity.id, type: 'polyline', points: [pointAt(startAngle), pointAt(endAngle)], bulges: [Math.tan((endAngle - startAngle) / 4)], layer: entity.layer };
        })()
      : { id: entity.id, type: entity.type, points: [...entity.points], radius: entity.radius, layer: entity.layer, closed: entity.closed };
    publish([...shapesRef.current, nextShape]);
    setStatus('Entity committed to the drawing document; OCCT rebuild queued.');
    render();

  };

  const pointerMove = (event: React.PointerEvent<HTMLCanvasElement>) => {
    if (panRef.current.dragging) {
      viewRef.current.ox += event.clientX - panRef.current.lastX;
      viewRef.current.oy += event.clientY - panRef.current.lastY;
      panRef.current.lastX = event.clientX; panRef.current.lastY = event.clientY;
    } else {
      cursorWorldRef.current = screenToWorld(event.nativeEvent.offsetX, event.nativeEvent.offsetY);
    }
    render();
  };
  const pointerUp = () => { panRef.current.dragging = false; };
  const wheel = (event: ReactWheelEvent<HTMLCanvasElement>) => {
    event.preventDefault();
    viewRef.current.scale = Math.max(2, Math.min(500, viewRef.current.scale * (event.deltaY < 0 ? 1.12 : 0.89)));
  };

  return <div data-aquacad-occt-viewport="true" style={{ position: 'absolute', inset: 0, background: '#85898D', overflow: 'hidden' }}>
    <canvas ref={canvasRef} aria-label="Open CASCADE 2D model space" onPointerDown={pointerDown} onPointerMove={pointerMove} onPointerUp={pointerUp} onPointerCancel={pointerUp} onWheel={wheel} style={{ display: 'block', width: '100%', height: '100%', touchAction: 'none', cursor: panRef.current.dragging ? 'grabbing' : 'crosshair' }} />
    <div style={{ position: 'absolute', left: 10, bottom: 8, padding: '4px 7px', background: '#e8ecefdd', color: '#1b2832', borderRadius: 3, font: '12px Arial', pointerEvents: 'none' }}>{status}</div>
    <div style={{ position: 'absolute', right: 10, bottom: 8, padding: '4px 7px', background: '#e8ecefdd', color: '#1b2832', borderRadius: 3, font: '12px Arial', pointerEvents: 'none' }}>{tool.toUpperCase()} · {shapesRef.current.length} entities · {objectSnapEnabled ? 'OSNAP' : 'OSNAP off'} · {!kernelReady ? 'OCCT initializing' : geometryReady ? 'OCCT ready' : 'OCCT building'}</div>
  </div>;
}
