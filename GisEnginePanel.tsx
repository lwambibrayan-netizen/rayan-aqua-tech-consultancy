import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CircleMarker, ImageOverlay, MapContainer, Polygon, Polyline, TileLayer, WMSTileLayer, useMap, useMapEvents } from 'react-leaflet';
import OfflineEngineeringGrid from './desktop/OfflineEngineeringGrid';
import L from 'leaflet';
import * as turf from '@turf/turf';
import 'leaflet/dist/leaflet.css';
import { api } from './client';
import { deleteLocalGisDraft, getLocalGisDraft, listLocalGisDrafts, saveLocalGisDraft } from './gis-local-store';
import { GIS_DRAFT_MAX_BYTES, splitGisPayload } from './gis-cloud-storage';
import { expandGisGeometry, parseGisImportFile } from './gis-import';
import { buildHydraulicGisTopology, normalizeHydraulicGisCategory } from './gis-epanet-topology';
import { connectLineEndpoint } from './gis-link-connections';
import { gisSegmentIntersectsObstacle } from './gis-routing';
import { Download, FileUp, Layers3, MapPin, MousePointer2, Pentagon, Route, Save, Trash2, Waves, Ruler, LocateFixed, Mountain, FolderOpen, Plus, Copy } from 'lucide-react';

type GisServerStatus = {
  configured: boolean;
  connected: boolean;
  projectReady?: boolean;
  projectTitle?: string;
  projectPath?: string;
  wmsUrl?: string;
  wmsLayers?: string[];
  wfsLayers?: string[];
  service?: string;
  message: string;
  httpStatus?: number;
};

type Feature = {
  id: string;
  type: 'Point' | 'LineString' | 'Polygon';
  name: string;
  category: string;
  coordinates: number[] | number[][] | number[][][];
  properties?: Record<string, unknown>;
};
const palette: Record<string, string> = {
  'Water source': '#1686c7', Reservoir: '#0d7770', Tank: '#d49b37', Junction: '#2d8a50', Pipeline: '#d36d36', Boundary: '#7456a5', Other: '#64748b'
};
const defaultCenter: [number, number] = [-3.396, 38.556];
// Keep hydraulic node snapping survey-scale; broad map snapping can create false EPANET connections.
const HYDRAULIC_TOPOLOGY_SNAP_TOLERANCE_M = 5;

function MapClick({ mode, onPoint, onLinePoint, onPolygonPoint }: {
  mode: string; onPoint: (lat: number, lng: number) => void;
  onLinePoint: (lat: number, lng: number) => void;
  onPolygonPoint: (lat: number, lng: number) => void;
}) {
  useMapEvents({ click(event) {
    if (mode === 'point') onPoint(event.latlng.lat, event.latlng.lng);
    if (mode === 'line') onLinePoint(event.latlng.lat, event.latlng.lng);
    if (mode === 'polygon') onPolygonPoint(event.latlng.lat, event.latlng.lng);
  }});
  return null;
}
function RefitMap({ features, rasterLayers = [] }: { features: Feature[]; rasterLayers?: any[] }) {
  const map = useMap();
  useEffect(() => {
    const points: [number, number][] = features.flatMap(feature => {
      const coords: any = feature.coordinates;
      if (feature.type === 'Point') return [[coords[1], coords[0]] as [number, number]];
      if (feature.type === 'LineString') return coords.map((c: number[]) => [c[1], c[0]] as [number, number]);
      return (coords[0] || []).map((c: number[]) => [c[1], c[0]] as [number, number]);
    });
    rasterLayers.forEach(layer => { const bounds = layer.bounds; if (Array.isArray(bounds) && bounds.length === 2) { points.push([Number(bounds[0][0]),Number(bounds[0][1])]); points.push([Number(bounds[1][0]),Number(bounds[1][1])]); } });
    if (points.length) map.fitBounds(L.latLngBounds(points), { padding: [30, 30], maxZoom: 15 });
  }, [features, rasterLayers, map]);
  return null;
}
function compactTerrainResults(results:any):any{
 if(!results)return null;
 return {operation:results.operation,generatedAt:results.generatedAt,dem:results.dem,
  routes:Array.isArray(results.routes)?results.routes.map((route:any)=>({id:route.id,name:route.name,profile_result:{
   length_m:route.profile_result?.length_m,minimum_elevation_m:route.profile_result?.minimum_elevation_m,
   maximum_elevation_m:route.profile_result?.maximum_elevation_m,total_ascent_m:route.profile_result?.total_ascent_m,
   total_descent_m:route.profile_result?.total_descent_m,maximum_uphill_grade_percent:route.profile_result?.maximum_uphill_grade_percent,
   profile:Array.isArray(route.profile_result?.profile)?route.profile_result.profile.map((point:any)=>({chainage_m:point.chainage_m,elevation_m:point.elevation_m})):[]}})):[]};
}
function makeFeature(name: string, category: string, type: Feature['type'], coordinates: any): Feature {
  return { id: crypto.randomUUID(), name, category, type, coordinates };
}
function featureToGeoJSON(feature: Feature): any {
  return { type: 'Feature', id: feature.id, geometry: { type: feature.type, coordinates: feature.coordinates }, properties: { name: feature.name, category: feature.category, ...feature.properties } };
}
function fromGeoJSON(input: any): Feature[] {
  const source = input?.featureCollection ?? input;
  const rows = source?.type === 'FeatureCollection' ? source.features : source?.type === 'Feature' ? [source] : [];
  const valueFor = (properties: Record<string, unknown>, names: string[]) => {
    const key = Object.keys(properties).find(item => names.includes(normalizeHydraulicGisCategory(item)));
    return key ? properties[key] : undefined;
  };
  return rows.flatMap((f: any) => {
    const properties = f.properties || {};
    const parts = expandGisGeometry(f.geometry);
    const layerValue = valueFor(properties, ['category','layer','layername','sourcelayer','assettype','featuretype','objecttype','class','type']);
    const inferred = String(layerValue ?? (parts[0]?.type === 'LineString' ? 'Pipeline' : parts[0]?.type === 'Polygon' ? 'Boundary' : 'Other')).trim();
    const categoryAliases: Record<string,string> = { pipe:'Pipeline',pipeline:'Pipeline',road:'Road',river:'River',stream:'River',drain:'Drainage',drainage:'Drainage',tank:'Tank',reservoir:'Reservoir',source:'Water source',watersource:'Water source',junction:'Junction',boundary:'Boundary',plot:'Plot boundary',plotboundary:'Plot boundary',building:'Building' };
    const normalized = normalizeHydraulicGisCategory(inferred);
    const category = categoryAliases[normalized] || inferred || 'Other';
    const baseId = String(f.id || crypto.randomUUID());
    return parts.map((part, index) => ({
      id: parts.length > 1 ? baseId + ':part:' + (index + 1) : baseId,
      type: part.type,
      name: String(valueFor(properties, ['name','title','label','assetname']) || part.type) + (parts.length > 1 ? ' · ' + (index + 1) : ''),
      category,
      coordinates: part.coordinates,
      properties: { ...properties, category, ...(parts.length > 1 ? { __sourceFeatureId: f.id ?? null, __geometryPart: index + 1 } : {}) }
    } as Feature));
  });
}
function geometryMetrics(feature: Feature) {
  try {
    const geometry: any = { type: 'Feature', properties: {}, geometry: { type: feature.type, coordinates: feature.coordinates } };
    if (feature.type === 'LineString') return { length: turf.length(geometry, { units: 'kilometers' }) * 1000 };
    if (feature.type === 'Polygon') return { area: turf.area(geometry) };
    return { coordinates: (feature.coordinates as number[]).slice(0, 2) };
  } catch { return {}; }
}
function download(name: string, content: string, type: string) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const anchor = document.createElement('a'); anchor.href = url; anchor.download = name; anchor.click(); URL.revokeObjectURL(url);
}

function downloadBase64File(name: string, content: string, type: string) {
  const binary = atob(content);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index++) bytes[index] = binary.charCodeAt(index);
  const url = URL.createObjectURL(new Blob([bytes], { type }));
  const anchor = document.createElement('a'); anchor.href = url; anchor.download = name; anchor.click(); URL.revokeObjectURL(url);
}

async function fetchTerrainElevations(points: Array<{ lat: number; lng: number }>): Promise<number[]> {
  const url = new URL('https://api.open-meteo.com/v1/elevation');
  url.searchParams.set('latitude', points.map(point => point.lat.toFixed(6)).join(','));
  url.searchParams.set('longitude', points.map(point => point.lng.toFixed(6)).join(','));
  const response = await fetch(url.toString());
  if (!response.ok) throw new Error('Terrain elevation service returned HTTP ' + response.status + '.');
  const data = await response.json();
  if (!Array.isArray(data?.elevation) || data.elevation.length !== points.length || data.elevation.some((value: unknown) => typeof value !== 'number' || !Number.isFinite(value))) {
    throw new Error('The elevation service did not return a valid height for every coordinate.');
  }
  return data.elevation as number[];
}

async function findLeastCostRoute(start: number[], end: number[], obstacles: Feature[], gridSize = 17, slopeWeight = 8) {
  // Build a corridor grid around the start/end axis, sample real public DEM heights, then run Dijkstra.
  const dx=end[0]-start[0], dy=end[1]-start[1];
  const length=Math.hypot(dx,dy); if(length < 0.0001) throw new Error('Choose distinct start and end points.');
  const latScale=Math.max(0.2,Math.cos(((start[1]+end[1])/2)*Math.PI/180));
  const pad=Math.max(length*0.22,0.003);
  const nx=gridSize, ny=gridSize;
  const nodes:{lng:number;lat:number;z:number;blocked:boolean}[]=[];
  for(let r=0;r<ny;r++) for(let c=0;c<nx;c++) {
    const t=c/(nx-1), side=(r/(ny-1)-0.5)*2*pad;
    const lng=start[0]+dx*t-(dy/latScale/length)*side;
    const lat=start[1]+dy*t+(dx*latScale/length)*side;
    const pt:any={type:'Feature',properties:{},geometry:{type:'Point',coordinates:[lng,lat]}};
    const blocked=obstacles.some(f=>f.type==='Polygon'&&turf.booleanPointInPolygon(pt as any,{type:'Feature',properties:{},geometry:{type:'Polygon',coordinates:f.coordinates as any}} as any));
    nodes.push({lng,lat,z:0,blocked});
  }
  const elevations=await fetchTerrainElevations(nodes.map(n=>({lat:n.lat,lng:n.lng})));
  nodes.forEach((n,i)=>n.z=elevations[i]);
  const at=(r:number,c:number)=>r*nx+c, source=at(Math.floor(ny/2),0), target=at(Math.floor(ny/2),nx-1);
  const obstaclePolygons = obstacles.filter(feature => feature.type === 'Polygon').map(feature => ({ type: 'Polygon' as const, coordinates: feature.coordinates as number[][][] }));
  const dist=Array(nodes.length).fill(Infinity), prev=Array(nodes.length).fill(-1), used=Array(nodes.length).fill(false); dist[source]=0;
  for(let step=0;step<nodes.length;step++) {
    let u=-1,best=Infinity; for(let i=0;i<nodes.length;i++) if(!used[i]&&dist[i]<best){best=dist[i];u=i;}
    if(u<0||u===target) break; used[u]=true;
    const r=Math.floor(u/nx),c=u%nx;
    for(let rr=Math.max(0,r-1);rr<=Math.min(ny-1,r+1);rr++) for(let cc=Math.max(0,c-1);cc<=Math.min(nx-1,c+1);cc++) {
      if(rr===r&&cc===c) continue; const v=at(rr,cc),a=nodes[u],b=nodes[v]; if(b.blocked || gisSegmentIntersectsObstacle([a.lng,a.lat],[b.lng,b.lat],obstaclePolygons)) continue;
      const horizontal=Math.hypot((b.lng-a.lng)*111320*latScale,(b.lat-a.lat)*111320);
      const grade=Math.abs(b.z-a.z)/Math.max(horizontal,0.1);
      const cost=horizontal*(1+slopeWeight*grade*grade);
      if(dist[u]+cost<dist[v]){dist[v]=dist[u]+cost;prev[v]=u;}
    }
  }
  if(!Number.isFinite(dist[target])) throw new Error('No traversable route found. Check obstacle polygons or widen the route corridor.');
  const pathIndexes:number[]=[]; for(let u=target;u!==-1;u=prev[u]) pathIndexes.push(u); pathIndexes.reverse(); const path=pathIndexes.map(u=>[nodes[u].lng,nodes[u].lat]);
  path[0]=[start[0],start[1]]; path[path.length-1]=[end[0],end[1]];
  const maxSlope=pathIndexes.slice(1).reduce((m,u,i)=>Math.max(m,Math.abs(nodes[u].z-nodes[pathIndexes[i]].z)/Math.max(1,Math.hypot((nodes[u].lng-nodes[pathIndexes[i]].lng)*111320*latScale,(nodes[u].lat-nodes[pathIndexes[i]].lat)*111320)*100)),0);
  return {coordinates:path,cost:dist[target],length_m:path.slice(1).reduce((sum,p,i)=>sum+Math.hypot((p[0]-path[i][0])*111320*latScale,(p[1]-path[i][1])*111320),0),maxSlope_percent:maxSlope};
}

export default function GisEnginePanel({ userId, projectId, projectTitle, initialData, hydraulicNetwork, hydraulicSimulation, hydraulicVersion = 0, onSave, onSendToEpanet, onTerrainResultsChange }: {
  userId: string; projectId: string; projectTitle?: string; initialData?: any; hydraulicNetwork?: any; hydraulicSimulation?: any; hydraulicVersion?: number;
  onSave: (data: any) => void | Promise<void>; onSendToEpanet?: (features: any[], metadata?: any) => void; onTerrainResultsChange?: (results:any)=>void;
}) {
  const [features, setFeatures] = useState<Feature[]>([]);
  const [rasterLayers, setRasterLayers] = useState<any[]>([]);
  const [drafts, setDrafts] = useState<any[]>([]);
  const [activeDraftId, setActiveDraftId] = useState('');
  const [draftMetadata, setDraftMetadata] = useState<any>(initialData?.epanetMetadata || null);
  const [draftBusy, setDraftBusy] = useState(false);
  const [draftNameInput, setDraftNameInput] = useState('GIS draft 1');
  const [draftsLoaded, setDraftsLoaded] = useState(false);
  const migratedLegacyProject = useRef('');
  const localGisSyncInProgress = useRef(false);
  const lastSavedDataRef = useRef('');
  const pendingImportedFeaturesRef = useRef<Feature[]>([]);
  const pendingImportProjectRef = useRef(projectId);
  if(pendingImportProjectRef.current!==projectId){pendingImportedFeaturesRef.current=[];pendingImportProjectRef.current=projectId;}
  function appendImportedFeatures(imported:Feature[]){
    if(!draftsLoaded)pendingImportedFeaturesRef.current.push(...imported);
    setFeatures(rows=>[...rows,...imported]);
  }
  const [mode, setMode] = useState('select');
  const [category, setCategory] = useState('Water source');
  const [name, setName] = useState('');
  const [pendingLine, setPendingLine] = useState<number[][]>([]);
  const [pendingPolygon, setPendingPolygon] = useState<number[][]>([]);
  const [selectedId, setSelectedId] = useState('');
  const [message, setMessage] = useState('Choose a drawing tool, then tap the map to add features.');
  const [serverStatus, setServerStatus] = useState<GisServerStatus>({ configured: false, connected: false, message: 'Checking QGIS Server and OGC services…' });
  const [checkingServer, setCheckingServer] = useState(false);
  const [selectedWmsLayer, setSelectedWmsLayer] = useState('');
  const [selectedWfsLayer, setSelectedWfsLayer] = useState('');
  const [showQgisWms, setShowQgisWms] = useState(false);
  const [wfsBusy, setWfsBusy] = useState(false);
  const [elevationBusy, setElevationBusy] = useState(false);
  const [terrainBusy, setTerrainBusy] = useState(false);
  const [terrainResults, setTerrainResults] = useState<any>(initialData?.terrainResults??null);
  const [savedTerrainOutputs, setSavedTerrainOutputs] = useState<any[]>([]);
  const [terrainOutputsAvailable, setTerrainOutputsAvailable] = useState(false);
  const [terrainServiceStatus, setTerrainServiceStatus] = useState<any>(null);
  const [terrainStatusBusy, setTerrainStatusBusy] = useState(false);
  const [contourInterval, setContourInterval] = useState('5');
  const [profileSpacing, setProfileSpacing] = useState('30');
  const [routeStartId,setRouteStartId]=useState(''); const [routeEndId,setRouteEndId]=useState(''); const [routeBusy,setRouteBusy]=useState(false); const [routeSlopeWeight,setRouteSlopeWeight]=useState('8');
  const [showSatellite, setShowSatellite] = useState(false);
  const [networkAvailable, setNetworkAvailable] = useState(() => navigator.onLine);
  const [overlayMetric, setOverlayMetric] = useState<'compliance'|'pressure'|'flow'|'velocity'|'headloss'|'quality'|'tankLevel'>('compliance');
  const [overlayStep, setOverlayStep] = useState(-1);
  const fileRef = useRef<HTMLInputElement>(null);
  const [selectedImportCrs, setSelectedImportCrs] = useState('EPSG:4326');
  const [selectedExportCrs, setSelectedExportCrs] = useState('EPSG:4326');
  const [gisRibbonTab,setGisRibbonTab] = useState('Home');
  const [gisRibbonPanel,setGisRibbonPanel] = useState('');
  const [gisMaximized,setGisMaximized] = useState(false);
  const [gisMinimized,setGisMinimized] = useState(false);
  const [hiddenGisLayers,setHiddenGisLayers] = useState<string[]>([]);
  const featureHistoryRef = useRef<Feature[][]>([]);
  const previousFeaturesRef = useRef<Feature[] | null>(null);
  useEffect(() => { if(previousFeaturesRef.current && JSON.stringify(previousFeaturesRef.current)!==JSON.stringify(features)){ featureHistoryRef.current.push(previousFeaturesRef.current); if(featureHistoryRef.current.length>40) featureHistoryRef.current.shift(); } previousFeaturesRef.current=features; },[features]);
  function undoFeatureChange(){ const previous=featureHistoryRef.current.pop(); if(!previous){setMessage('Nothing to undo yet.');return;} previousFeaturesRef.current=previous; setFeatures(previous); setSelectedId(''); setMessage('Undid the last GIS feature change.'); }
  function deleteContours(){ const contourRows=features.filter(f=>String(f.category||'').toLowerCase().includes('contour')||String(f.name||'').toLowerCase().includes('contour')); if(!contourRows.length){setMessage('No contour features are present in this draft.');return;} setFeatures(rows=>rows.filter(f=>!contourRows.some(c=>c.id===f.id))); setSelectedId(''); setMessage('Deleted '+contourRows.length+' contour feature(s) from the active draft. Save to persist this change.'); }
  useEffect(() => { setDraftMetadata(initialData?.epanetMetadata || null); }, [projectId, initialData?.epanetMetadata]);
  const selected = features.find(feature => feature.id === selectedId);
  const summary = useMemo(() => ({ points: features.filter(f => f.type === 'Point').length, lines: features.filter(f => f.type === 'LineString').length, polygons: features.filter(f => f.type === 'Polygon').length }), [features]);
  const snapshots = hydraulicSimulation?.snapshots || [];
  const selectedSnapshot = snapshots.length ? snapshots[Math.max(0,Math.min(snapshots.length-1,overlayStep<0?snapshots.length-1:overlayStep))] : null;
  const overlayData = overlayMetric === 'compliance' || overlayMetric === 'quality' ? hydraulicSimulation : selectedSnapshot || hydraulicSimulation;
  const overlayValues = useMemo(() => {
    if (overlayMetric === 'pressure') return (overlayData?.nodes || []).map((r: any) => Number(r.pressure)).filter(Number.isFinite);
    if (overlayMetric === 'flow') return (overlayData?.links || []).map((r: any) => Math.abs(Number(r.flow))).filter(Number.isFinite);
    if (overlayMetric === 'velocity') return (overlayData?.links || []).filter((r: any) => r.kind === 'pipe').map((r: any) => Math.abs(Number(r.velocity))).filter(Number.isFinite);
    if (overlayMetric === 'headloss') return (overlayData?.links || []).map((r: any) => Math.abs(Number(r.headloss))).filter(Number.isFinite);
    if (overlayMetric === 'quality') return (overlayData?.waterQuality?.nodes || []).map((r: any) => Number(r.current)).filter(Number.isFinite);
    if (overlayMetric === 'tankLevel') return (overlayData?.tanks || []).map((r: any) => Number(r.level)).filter(Number.isFinite);
    return [];
  }, [overlayData, overlayMetric]);
  const overlayRange = useMemo(() => ({ min: overlayValues.length ? Math.min(...overlayValues) : 0, max: overlayValues.length ? Math.max(...overlayValues) : 0 }), [overlayValues]);
  const overlayColor = (value: number | undefined) => {
    if (value === undefined || !Number.isFinite(value)) return '#87969a';
    if (overlayRange.max <= overlayRange.min) return '#16866b';
    const t = Math.max(0, Math.min(0.999, (value - overlayRange.min) / (overlayRange.max - overlayRange.min)));
    return ['#2563a6','#1595b5','#36a56b','#d4a72c','#c54f45'][Math.floor(t * 5)];
  };

  useEffect(() => {
    let cancelled = false;
    setDraftsLoaded(false);
    setDrafts([]);
    setActiveDraftId('');

    const mergeLocalDraftRows = (current: any[], localRows: any[]) => {
      const localById = new Map(localRows.map(row => [row.draftId, row]));
      const currentIds = new Set(current.map(row => row.draftId));
      const recovered = current.map(row => {
        const local = localById.get(row.draftId);
        return local && local.updatedAt > row.updatedAt
          ? { ...row, data: local.data, updatedAt: local.updatedAt, localBackup: true }
          : row;
      });
      const additional = localRows
        .filter(row => !currentIds.has(row.draftId))
        .map(row => row.draftId.startsWith('local-')
          ? { ...row, localOnly: true }
          : { ...row, localBackup: true });
      return [...recovered, ...additional].sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)));
    };

    const loadDrafts = async () => {
      try {
        const response = await api.get('/api/projects/' + projectId + '/gis-drafts');
        if (cancelled) return;
        const cloudRows = (response.data.drafts || []) as any[];
        setDrafts(cloudRows);
        // Restore the latest cloud draft before enabling edits. Optional device-only
        // IndexedDB recovery runs afterward and never blocks GIS import or EPANET transfer.
        if (cloudRows.length) {
          const latest = cloudRows[0];
          try {
            const latestData = await loadCloudDraftData(latest);
            if (cancelled) return;
            setActiveDraftId(latest.draftId);
            setFeatures(fromGeoJSON(latestData));
            setRasterLayers(Array.isArray(latestData?.rasterLayers) ? latestData.rasterLayers : []);
            setTerrainResults(latestData?.terrainResults ?? null);
            onTerrainResultsChange?.(latestData?.terrainResults ?? null);
            setDraftMetadata(latestData?.epanetMetadata || null);
            lastSavedDataRef.current = JSON.stringify(latestData);
            setMessage('Opened most recently saved GIS draft: ' + latest.name);
          } catch (error) {
            if (!cancelled) setMessage(error instanceof Error ? error.message : 'The latest saved GIS draft could not be opened.');
          }
        } else if (initialData) {
          setFeatures(fromGeoJSON(initialData));
          setRasterLayers(Array.isArray(initialData?.rasterLayers) ? initialData.rasterLayers : []);
          setTerrainResults(initialData?.terrainResults ?? null);
          onTerrainResultsChange?.(initialData?.terrainResults ?? null);
        } else {
          setFeatures([]);
          setRasterLayers([]);
        }
        setDraftsLoaded(true);

        // Merge device backups and local-only drafts in the background. They remain
        // visible and reopenable, but their optional lookup never blocks the workspace.
        void listLocalGisDrafts(userId, projectId).then(localRows => {
          if (cancelled) return;
          setDrafts(current => mergeLocalDraftRows(current, localRows));
        }).catch(() => undefined);
      } catch (error) {
        if (cancelled) return;
        setDraftsLoaded(true);
        if (initialData) {
          setFeatures(fromGeoJSON(initialData));
          setRasterLayers(Array.isArray(initialData?.rasterLayers) ? initialData.rasterLayers : []);
          setTerrainResults(initialData?.terrainResults ?? null);
          onTerrainResultsChange?.(initialData?.terrainResults ?? null);
        }
        setMessage(error instanceof Error ? error.message : 'Saved GIS drafts could not be loaded.');
        void listLocalGisDrafts(userId, projectId).then(localRows => {
          if (cancelled || !localRows.length) return;
          setDrafts(current => mergeLocalDraftRows(current, localRows));
        }).catch(() => undefined);
      }
    };

    void loadDrafts();
    return () => { cancelled = true; };
  }, [projectId, userId]);

  useEffect(() => {
    if (!draftsLoaded || drafts.length || !initialData || migratedLegacyProject.current === projectId) return;
    const legacyFeatures = fromGeoJSON(initialData);
    if (!legacyFeatures.length) return;
    migratedLegacyProject.current = projectId;
    const data = { format: 'GeoJSON', crs: 'OGC:CRS84 (longitude, latitude)', featureCollection: { type: 'FeatureCollection', features: legacyFeatures.map(featureToGeoJSON) }, savedAt: new Date().toISOString() };
    api.post('/api/projects/' + projectId + '/gis-drafts', { name: 'Recovered GIS draft', data }).then(response => {
      const draft = response.data.draft;
      setDrafts([draft]);
      setActiveDraftId(draft.draftId);
      setFeatures(legacyFeatures);
      lastSavedDataRef.current = JSON.stringify(data);
      setMessage('Your previously saved GIS layers were recovered into a named draft.');
    }).catch(error => setMessage(error instanceof Error ? error.message : 'The previous GIS layers could not be migrated.'));
  }, [draftsLoaded, drafts.length, initialData, projectId]);

  const refreshServerStatus = useCallback(async () => {
    setCheckingServer(true);
    try {
      const response = await api.get('/api/gis/status');
      const status = response.data as GisServerStatus;
      setServerStatus(status);
      setSelectedWmsLayer(status.wmsLayers?.[0] || '');
      setSelectedWfsLayer(status.wfsLayers?.[0] || '');
      setShowQgisWms(false);
    } catch {
      setServerStatus({ configured: false, connected: false, message: 'Connection status could not be loaded.' });
    } finally {
      setCheckingServer(false);
    }
  }, []);

  useEffect(() => {
    const updateNetwork = () => setNetworkAvailable(navigator.onLine);
    window.addEventListener('online', updateNetwork);
    window.addEventListener('offline', updateNetwork);
    return () => {
      window.removeEventListener('online', updateNetwork);
      window.removeEventListener('offline', updateNetwork);
    };
  }, []);

  useEffect(() => {
    void refreshServerStatus();
  }, [refreshServerStatus]);

  async function importQgisWfsLayer() {
    if (!selectedWfsLayer) {
      setMessage('Select a published QGIS WFS layer first.');
      return;
    }
    setWfsBusy(true);
    try {
      const response = await api.post('/api/gis/ogc/features', { projectId, typeName: selectedWfsLayer, limit: 5000 });
      const imported = fromGeoJSON(response.data.featureCollection);
      if (!imported.length) {
        setMessage('QGIS WFS connection is working, but this published layer currently contains zero features. Add or publish data to the QGIS project before importing.');
        return;
      }
      appendImportedFeatures(imported);
      setMessage('Imported ' + imported.length + ' feature(s) from the real QGIS Server WFS layer: ' + selectedWfsLayer + '. Save the active GIS draft to retain them.');
    } catch (error) {
      setMessage(error instanceof Error ? 'QGIS WFS import failed: ' + error.message : 'QGIS WFS import failed.');
    } finally {
      setWfsBusy(false);
    }
  }

  async function refreshSavedTerrainOutputs() {
    try {
      const response = await api.get('/api/projects/' + projectId + '/gis-terrain/outputs');
      setSavedTerrainOutputs(response.data.outputs || []);
      setTerrainOutputsAvailable(true);
    } catch (error) {
      setTerrainOutputsAvailable(false);
      const detail = error instanceof Error ? error.message : 'Saved terrain outputs could not be listed.';
      if (!/404|not found|unknown/i.test(detail)) setMessage('Saved terrain outputs could not be listed: ' + detail);
    }
  }

  async function downloadTerrainOutput(outputId: string) {
    try {
      const file = await api.download('/api/projects/' + projectId + '/gis-terrain/outputs/' + outputId);
      const url = URL.createObjectURL(file.blob);
      const anchor = document.createElement('a');
      anchor.href = url; anchor.download = file.filename; document.body.appendChild(anchor); anchor.click(); anchor.remove();
      URL.revokeObjectURL(url);
      setMessage('Downloaded saved PyQGIS output: ' + file.filename);
    } catch (error) {
      setMessage(error instanceof Error ? 'Terrain output download failed: ' + error.message : 'Terrain output download failed.');
    }
  }

  async function runTerrainOperation(operation: 'profile' | 'compare' | 'least-cost' | 'contours' | 'slope' | 'analyze', payload: Record<string, unknown>) {
    setTerrainBusy(true); setTerrainResults(null);
    try {
      const response = await api.post('/api/projects/' + projectId + '/gis-terrain/' + operation, payload);
      const result = response.data as any;
      const completeResult={ operation, ...result, generatedAt: new Date().toISOString() };
      setTerrainResults(completeResult);onTerrainResultsChange?.(completeResult);
      if (result.contours?.features?.length) setFeatures(rows => [...rows, ...fromGeoJSON(result.contours)]);
      setMessage('PyQGIS processing completed using ' + (result.dem?.source || 'terrain service') + '. Verify terrain resolution and survey data before design use.');
      await refreshSavedTerrainOutputs();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'PyQGIS terrain processing failed. Check service connection and retry.');
    } finally { setTerrainBusy(false); }
  }

  function pipelineRoutes() {
    return features.filter(f => f.type === 'LineString' && (f.category === 'Pipeline' || f.properties?.hydraulicLinkType === 'pipe'));
  }
  function selectedPipelineRoute() {
    return features.find(f => f.id === selectedId && f.type === 'LineString' && (f.category === 'Pipeline' || f.properties?.hydraulicLinkType === 'pipe'));
  }
  function projectTerrainBounds() {
    if (!features.length) return null;
    const b = turf.bbox({ type: 'FeatureCollection', features: features.map(featureToGeoJSON) } as any);
    return { west:b[0]-.002, south:b[1]-.002, east:b[2]+.002, north:b[3]+.002 };
  }
  async function generateSelectedPipelineProfile() {
    const route = selectedPipelineRoute();
    if (!route) { setMessage('Select a pipeline line first.'); return; }
    await runTerrainOperation('profile',{spacingM:Number(profileSpacing),routes:[{id:route.id,name:route.name,coordinates:route.coordinates}]});
  }
  async function comparePipelineRoutes() {
    const routes=pipelineRoutes();
    if(routes.length<2){setMessage('Draw at least two pipeline alternatives to compare.');return;}
    await runTerrainOperation('compare',{spacingM:Number(profileSpacing),routes:routes.slice(0,20).map(r=>({id:r.id,name:r.name,coordinates:r.coordinates}))});
  }
  async function generateLeastCostPipelineRoute() {
    const points=features.filter(f=>f.type==='Point'); const a=points.find(f=>f.id===routeStartId), b=points.find(f=>f.id===routeEndId);
    if(!a||!b){setMessage('Select start and end GIS points for routing.');return;}
    setRouteBusy(true); setTerrainResults(null); setMessage('Requesting least-cost route from the PyQGIS DEM processor…');
    try {
      const response=await api.post('/api/projects/'+projectId+'/gis-terrain/least-cost',{start:a.coordinates,end:b.coordinates,slopeWeight:Number(routeSlopeWeight),gridSize:121,obstacles:features.filter(f=>f.type==='Polygon').map(featureToGeoJSON)});
      const result=response.data?.route;
      if(!Array.isArray(result?.coordinates)||result.coordinates.length<2) throw new Error('PyQGIS returned no valid route geometry.');
      const route=makeFeature('Least-cost route','Pipeline','LineString',result.coordinates);
      route.properties={routing_method:result.routing_method||'PyQGIS/GDAL DEM Dijkstra',dem_source:result.dem_source,dem_resolution_m:result.dem_resolution_m,terrain_cost:result.terrain_cost,route_length_m:result.length_m,max_sampled_slope_percent:result.max_slope_percent,total_ascent_m:result.total_ascent_m,slope_weight:result.slope_weight,grid_cells:Number(result.grid_rows||0)*Number(result.grid_columns||0)};
      setFeatures(rows=>[...rows,route]); setSelectedId(route.id);
      setTerrainResults({operation:'least-cost',...response.data,generatedAt:new Date().toISOString()});
      await refreshSavedTerrainOutputs();
      setMessage('PyQGIS least-cost route generated from '+(result.dem_source||'the terrain DEM')+'. Review the route against survey data and construction constraints before design.');
    } catch(e){setMessage(e instanceof Error?'PyQGIS least-cost routing failed: '+e.message:'PyQGIS least-cost routing failed.');} finally{setRouteBusy(false);}
  }
  async function generateTerrainAnalysis() {
    const bbox=projectTerrainBounds();
    if(!bbox){setMessage('Add a project boundary or GIS features first.');return;}
    await runTerrainOperation('analyze',{bbox,contourIntervalM:Number(contourInterval)});
  }
  async function checkTerrainService() {
    setTerrainStatusBusy(true);
    try {
      const bounds = projectTerrainBounds();
      const lat = bounds ? (bounds.south + bounds.north) / 2 : defaultCenter[0];
      const lon = bounds ? (bounds.west + bounds.east) / 2 : defaultCenter[1];
      const response = await api.post('/api/projects/' + projectId + '/gis-terrain/status', { lat, lon });
      setTerrainServiceStatus(response.data);
      await refreshSavedTerrainOutputs();
      const dem = response.data?.demAvailability;
      setMessage(dem?.recommended_resolution_m
        ? 'PyQGIS is online. Copernicus DEM coverage is available at approximately ' + dem.recommended_resolution_m + ' m for this project area.'
        : 'PyQGIS is online, but no public Copernicus DEM tile was found for this area. Import a local GeoTIFF DEM.');
    } catch (error) {
      setTerrainServiceStatus({ error: error instanceof Error ? error.message : 'Terrain service check failed.' });
      setMessage(error instanceof Error ? error.message : 'Could not contact the PyQGIS processing service.');
    } finally {
      setTerrainStatusBusy(false);
    }
  }

  function exportTerrainContours() {
    const data=terrainResults?.contours;
    if(!data?.features?.length){setMessage('No contour lines to export.');return;}
    download('rayanaqua-terrain-contours.geojson',JSON.stringify(data,null,2),'application/geo+json');
  }
  function exportTerrainProfile() {
    const routes=terrainResults?.routes||[];
    if(!routes.length){setMessage('Run a pipeline profile first.');return;}
    const rows=[['Route','Chainage_m','Elevation_m']];
    routes.forEach((r:any)=>r.profile_result.profile.forEach((p:any)=>rows.push([r.name,p.chainage_m,p.elevation_m??''])));
    download('rayanaqua-pipeline-ground-profile.csv',rows.map(r=>r.map(v=>'"'+String(v).replace(/"/g,'""')+'"').join(',')).join('\r\n'),'text/csv');
  }

  function profileChartPoints(profile: Array<{ chainage_m: number; elevation_m: number | null }>) {
    const valid = profile.filter(point => point.elevation_m !== null && Number.isFinite(point.elevation_m));
    if (valid.length < 2) return '';
    const min = Math.min(...valid.map(point => point.elevation_m as number));
    const max = Math.max(...valid.map(point => point.elevation_m as number));
    return valid.map((point, index) => {
      const x = 10 + (index / (valid.length - 1)) * 580;
      const y = max === min ? 60 : 110 - (((point.elevation_m as number) - min) / (max - min)) * 100;
      return x.toFixed(1) + ',' + y.toFixed(1);
    }).join(' ');
  }

  function syncFromEpanet(persist = false) {
    const geo = hydraulicNetwork?.geo;
    if (!hydraulicNetwork?.nodes?.length || !geo?.nodes) {
      setMessage('No saved GIS coordinate reference is attached to this EPANET network. Import the network from GIS first; schematic-only INP coordinates cannot be treated as geographic coordinates.');
      return;
    }
    const existingByEpanetId = new Map(features.map(feature => [String(feature.properties?.epanetId || ''), feature]));
    const existingById = new Map(features.map(feature => [feature.id, feature]));
    const synchronized: Feature[] = [];
    hydraulicNetwork.nodes.forEach((node: any) => {
      const coordinate = geo.nodes[node.id];
      if (!Array.isArray(coordinate) || coordinate.length < 2) return;
      const componentId = String(geo.componentIds?.[node.id] || '');
      const previous = existingByEpanetId.get(node.id) || existingById.get(componentId);
      const id = String(geo.componentIds?.[node.id] || previous?.id || 'epanet-' + node.id);
      const properties = {
        ...(previous?.properties || {}),
        epanetId: node.id,
        rayanComponentId: id,
        hydraulicNodeType: node.kind,
        elevation_m: node.elevation,
        demand_lps: node.kind === 'J' ? node.demand : undefined,
        reservoir_head_m: node.kind === 'R' ? node.head : undefined,
        tank_initial_level_m: node.kind === 'T' ? node.initialLevel : undefined,
        tank_min_level_m: node.kind === 'T' ? node.minLevel : undefined,
        tank_max_level_m: node.kind === 'T' ? node.maxLevel : undefined,
        tank_diameter_m: node.kind === 'T' ? node.diameter : undefined,
        tank_min_volume_m3: node.kind === 'T' ? node.minVolume : undefined,
        tank_volume_curve: node.kind === 'T' ? node.volumeCurve : undefined,
      };
      synchronized.push({ id, type: 'Point', name: previous?.name || node.id, category: node.kind === 'R' ? 'Reservoir' : node.kind === 'T' ? 'Tank' : 'Junction', coordinates: coordinate, properties });
    });
    hydraulicNetwork.links.forEach((link: any) => {
      const route = geo.routes?.[link.id];
      const start = geo.nodes[link.from];
      const end = geo.nodes[link.to];
      const coordinates = Array.isArray(route) && route.length >= 2 ? route : start && end ? [start, end] : null;
      if (!coordinates) return;
      const componentId = String(geo.componentIds?.[link.id] || '');
      const previous = existingByEpanetId.get(link.id) || existingById.get(componentId);
      const id = String(geo.componentIds?.[link.id] || previous?.id || 'epanet-' + link.id);
      const properties = {
        ...(previous?.properties || {}),
        epanetId: link.id,
        rayanComponentId: id,
        hydraulicLinkType: link.kind,
        from_node_id: link.from,
        to_node_id: link.to,
        diameter_mm: link.diameter,
        link_status: link.status,
        length_m: link.length,
        roughness_c: link.roughness,
        minor_loss_k: link.minorLoss,
        valve_type: link.valveType,
        valve_setting: link.setting,
        pump_curve: link.pumpCurve,
        pump_power_hp: link.pumpPower,
      };
      synchronized.push({ id, type: 'LineString', name: previous?.name || link.id, category: link.kind === 'pump' ? 'Pump' : link.kind === 'valve' ? 'Valve' : 'Pipeline', coordinates, properties });
    });
    if (!synchronized.length) {
      setMessage('No geographically referenced EPANET components were available to synchronize.');
      return;
    }
    const synchronizedIds = new Set(synchronized.map(feature => feature.id));
    const preserved = features.filter(feature => !synchronizedIds.has(feature.id) && !feature.properties?.epanetId && !feature.properties?.hydraulicNodeType && !feature.properties?.hydraulicLinkType);
    const merged = [...preserved, ...synchronized];
    setFeatures(merged);
    setSelectedId('');
    setMessage('Synchronized ' + synchronized.length + ' hydraulic components from EPANET while retaining unrelated GIS layers.');
    if (persist) {
      const collection = { type: 'FeatureCollection', features: merged.map(featureToGeoJSON) };
      const epanetMetadata = { settings: hydraulicNetwork.settings, inpExtras: hydraulicNetwork.inpExtras };
      setDraftMetadata(epanetMetadata);
      void onSave({ format: 'GeoJSON', crs: 'OGC:CRS84 (longitude, latitude)', featureCollection: collection, epanetMetadata, syncBaseHydraulicVersion: hydraulicVersion, savedAt: new Date().toISOString(), synchronizedFromEpanet: true });
    }
  }

  useEffect(() => {
    // Wait until the saved GIS draft has loaded before merging EPANET edits;
    // otherwise an empty initial feature list can overwrite unrelated layers.
    if (!draftsLoaded) return;
    if (hydraulicNetwork?.geo?.nodes && Object.keys(hydraulicNetwork.geo.nodes).length) syncFromEpanet(true);
  }, [hydraulicNetwork, draftsLoaded]);

  async function sendToEpanet() {
    if(!draftsLoaded||pendingImportedFeaturesRef.current.length){setMessage('Wait for saved GIS draft loading and imported-feature synchronization to finish before opening EPANET.');return;}
    const collection = { type: 'FeatureCollection', features: features.map(featureToGeoJSON) };
    if (!collection.features.length) { setMessage('This GIS draft has no features to transfer.'); return; }
    if (!onSendToEpanet) { setMessage('EPANET transfer is unavailable in this workspace.'); return; }
    setDraftBusy(true); setMessage('Opening EPANET and saving the current GIS layers…');
    try {
      const data = draftData();
      const metadata = data.epanetMetadata;
      // Persist the exact feature collection before asking the parent workspace
      // to open/convert it in EPANET. Dispatching both concurrently allowed the
      // EPANET pane to read the previous saved draft during a slow cloud write.
      await onSave({ ...data, featureCollection: collection });
      await Promise.resolve(onSendToEpanet(collection.features, metadata));
      setMessage('GIS draft saved. The saved feature collection has been sent to EPANET.');
    } catch (error) {
      setMessage('GIS draft save or EPANET transfer failed: '+(error instanceof Error ? error.message : 'unknown error')+'. The saved GIS draft remains available for retry.');
    } finally { setDraftBusy(false); }
  }

  async function applyTerrainElevation(featureIds?: string[]) {
    const targets = features.filter(feature => feature.type === 'Point' && (!featureIds || featureIds.includes(feature.id)));
    if (!targets.length) { setMessage('There are no mapped point features to sample.'); return; }
    setElevationBusy(true);
    try {
      let updated = 0;
      for (let start = 0; start < targets.length; start += 100) {
        const batch = targets.slice(start, start + 100);
        const heights = await fetchTerrainElevations(batch.map(feature => {
          const c = feature.coordinates as number[];
          return { lat: c[1], lng: c[0] };
        }));
        const sampledAt = new Date().toISOString();
        setFeatures(rows => rows.map(feature => {
          const index = batch.findIndex(target => target.id === feature.id);
          if (index < 0) return feature;
          updated++;
          return { ...feature, properties: { ...feature.properties, elevation_m: heights[index], elevation_source: 'Copernicus DEM GLO-90 via Open-Meteo Elevation API', elevation_resolution_m: 90, elevation_method: 'Digital elevation model estimate', elevation_status: 'DEM_ESTIMATE', elevation_fetched_at: sampledAt } };
        }));
      }
      setMessage('Terrain elevations sampled for ' + updated + ' point(s). Source: Copernicus DEM GLO-90, approximately 90 m resolution. Check against survey levels before final design.');
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Terrain elevation lookup failed. Check your connection and retry.');
    } finally { setElevationBusy(false); }
  }


  function rebuildHydraulicDrawingTopology(sourceFeatures: Feature[], announce = true): Feature[] {
    const isHydraulicPoint = (feature: Feature) => feature.type === 'Point' && ['J','R','T'].includes(String(feature.properties?.hydraulicNodeType || (feature.category === 'Water source' || feature.category === 'Reservoir' ? 'R' : feature.category === 'Tank' ? 'T' : feature.category === 'Junction' ? 'J' : '')));
    const isPipeline = (feature: Feature) => feature.type === 'LineString' && (feature.category === 'Pipeline' || feature.properties?.hydraulicLinkType === 'pipe');
    const points = sourceFeatures.filter(isHydraulicPoint);
    const lines = sourceFeatures.filter(isPipeline);
    if (!points.length || !lines.length) { if (announce) setMessage('Topology unchanged: add or classify at least one hydraulic node and one pipeline.'); return sourceFeatures; }
    const topology = buildHydraulicGisTopology(points.map(feature => ({ ...featureToGeoJSON(feature), id: feature.id, type: feature.type, category: feature.category, name: feature.name, coordinates: feature.coordinates })), lines.map(feature => ({ ...featureToGeoJSON(feature), id: feature.id, type: feature.type, category: feature.category, name: feature.name, coordinates: feature.coordinates })), HYDRAULIC_TOPOLOGY_SNAP_TOLERANCE_M);
    const originalPoints = new Map(points.map(feature => [feature.id, feature]));
    const topologyPoints: Feature[] = topology.points.map(point => { const id = String(point.id || ''); const original = originalPoints.get(id); const coordinates = point.geometry?.coordinates || point.coordinates; return original ? { ...original, coordinates } : { id, type: 'Point', name: String(point.name || 'Generated junction'), category: 'Junction', coordinates, properties: { ...(point.properties || {}), hydraulicNodeType: 'J', demand_lps: 0 } } as Feature; });
    const topologyLines: Feature[] = topology.lines.map(line => { const id = String(line.id || crypto.randomUUID()); const sourceId = String(line.properties?.__sourceGisFeatureId || id); const original = lines.find(feature => feature.id === sourceId) || lines.find(feature => id.startsWith(feature.id + '-epanet-')); return { ...(original || {}), id, type: 'LineString', name: original?.name || String(line.name || 'Pipeline'), category: 'Pipeline', coordinates: line.geometry?.coordinates || line.coordinates, properties: { ...(original?.properties || {}), ...(line.properties || {}), hydraulicLinkType: 'pipe' } } as Feature; });
    const hydraulicIds = new Set([...points.map(feature => feature.id), ...lines.map(feature => feature.id)]);
    const result = [...sourceFeatures.filter(feature => !hydraulicIds.has(feature.id)), ...topologyPoints, ...topologyLines];
    if (announce) setMessage('GIS hydraulic topology updated with a ' + HYDRAULIC_TOPOLOGY_SNAP_TOLERANCE_M + ' m connection tolerance: ' + topologyPoints.length + ' node(s), ' + topologyLines.length + ' pipe segment(s); pipe properties preserved.');
    return result;
  }

  function addPoint(lat: number, lng: number) {
    const nodeType = category === 'Water source' || category === 'Reservoir' ? 'R' : category === 'Junction' ? 'J' : category === 'Tank' ? 'T' : '';
    const initialProperties: Record<string, unknown> = nodeType ? { hydraulicNodeType: nodeType, ...(nodeType === 'J' ? { demand_lps: 0 } : {}) } : {};
    const feature = { ...makeFeature(name.trim() || category, category, 'Point', [lng, lat]), properties: initialProperties };
    setFeatures(rows => { const next = [...rows, feature]; return nodeType ? rebuildHydraulicDrawingTopology(next, false) : next; }); setSelectedId(feature.id); setName(''); setMessage('Point added as ' + (nodeType === 'R' ? 'reservoir/source' : nodeType === 'J' ? 'junction' : nodeType === 'T' ? 'tank' : 'GIS point') + '. Looking up terrain elevation…');
    void fetchTerrainElevations([{ lat, lng }]).then(([height]) => {
      setFeatures(rows => rows.map(row => row.id === feature.id ? { ...row, properties: { ...row.properties, elevation_m: height, elevation_source: 'Copernicus DEM GLO-90 via Open-Meteo Elevation API', elevation_resolution_m: 90, elevation_method: 'Digital elevation model estimate', elevation_status: 'DEM_ESTIMATE', elevation_fetched_at: new Date().toISOString() } } : row));
      setMessage('Terrain height for ' + feature.name + ': ' + height.toFixed(2) + ' m (Copernicus DEM GLO-90, ~90 m resolution). Verify with survey data for final design.');
    }).catch(error => setMessage(error instanceof Error ? 'Point added, but terrain lookup failed: ' + error.message : 'Point added, but terrain lookup failed.'));
  }
  function addLinePoint(lat: number, lng: number) { setPendingLine(rows => [...rows, [lng, lat]]); setMessage('Pipeline vertices: ' + (pendingLine.length + 1) + '. Tap Finish pipeline when ready.'); }
  function finishLine() {
    if (pendingLine.length < 2) { setMessage('A pipeline needs at least two vertices.'); return; }
    const feature = { ...makeFeature(name.trim() || 'Pipeline ' + (summary.lines + 1), 'Pipeline', 'LineString', pendingLine), properties: { hydraulicLinkType: 'pipe', diameter_mm: 160, roughness_c: 130, minor_loss_k: 0, design_defaults_used: true } };
    setFeatures(rows => rebuildHydraulicDrawingTopology([...rows, feature], false)); setSelectedId(feature.id); setPendingLine([]); setName(''); setMessage('Pipeline created. Connecting to nearby hydraulic nodes…');
  }
  function addPolygonPoint(lat: number, lng: number) { setPendingPolygon(rows => [...rows, [lng, lat]]); setMessage('Boundary vertices: ' + (pendingPolygon.length + 1) + '. Add at least three, then finish.'); }
  function finishPolygon() {
    if (pendingPolygon.length < 3) { setMessage('A polygon needs at least three vertices.'); return; }
    const feature = makeFeature(name.trim() || 'Boundary ' + (summary.polygons + 1), 'Boundary', 'Polygon', [...pendingPolygon, pendingPolygon[0]]);
    setFeatures(rows => [...rows, feature]); setSelectedId(feature.id); setPendingPolygon([]); setName(''); setMessage('Polygon created.');
  }
  async function importFile(file?: File) {
    if (!file) return;
    try {
      const extension = file.name.toLowerCase().split('.').pop() || '';
      if (['zip','gpkg','tif','tiff'].includes(extension)) {
        if (file.size > 50 * 1024 * 1024) throw new Error('GIS files are limited to 50 MB per upload. Split larger survey datasets into manageable layers.');
        setMessage('Reading ' + file.name + ' with the PyQGIS/GDAL import service…');
        const bytes = new Uint8Array(await file.arrayBuffer());
        const chunkSize = 1.5 * 1024 * 1024;
        const totalChunks = Math.ceil(bytes.length / chunkSize);
        const uploadId = crypto.randomUUID().replace(/-/g, '');
        let response: any = null;
        for (let chunkIndex = 0; chunkIndex < totalChunks; chunkIndex++) {
          const chunk = bytes.subarray(chunkIndex * chunkSize, Math.min(bytes.length, (chunkIndex + 1) * chunkSize));
          let binary = '';
          for (let offset = 0; offset < chunk.length; offset += 0x8000) binary += String.fromCharCode(...chunk.subarray(offset, Math.min(offset + 0x8000, chunk.length)));
          response = await api.post('/api/gis/import', { projectId, fileName: file.name, uploadId, chunkIndex, totalChunks, fileBase64: btoa(binary) });
          setMessage('Uploading ' + file.name + ' · ' + (chunkIndex + 1) + '/' + totalChunks + ' chunks…');
        }
        if (response?.data?.status === 'chunk_received') throw new Error('GIS upload did not return a completed import result.');
        if (response.data?.kind === 'raster' && response.data.rasterLayer) {
          setRasterLayers(rows => [...rows, response.data.rasterLayer]);
          setMessage('Imported and displayed georeferenced GeoTIFF raster "' + file.name + '". Its CRS was transformed to WGS 84 for map placement. Save the active GIS draft to retain this raster layer.');
        } else if (response.data?.kind === 'vector' && response.data.featureCollection) {
          const imported = fromGeoJSON(response.data.featureCollection);
          if (!imported.length) throw new Error('No supported vector features were found in this dataset.');
          const sourceCrs = (response.data.sourceCrs || []).join('; ');
          const tagged = imported.map(feature => ({ ...feature, properties: { ...feature.properties, source_crs: sourceCrs || 'dataset CRS' } }));
          appendImportedFeatures(tagged);
          setMessage('Imported and plotted ' + tagged.length + ' vector feature(s) from ' + file.name + '. Attributes and source layers were retained; coordinates are now WGS 84. Save the active GIS draft.');
        } else throw new Error('PyQGIS returned an unrecognised GIS import response.');
        return;
      }
      const parsed = await parseGisImportFile(file, selectedImportCrs);
      const sourceCrs = String(parsed[0]?.properties?.__sourceCrs || 'EPSG:4326');
      const clean = parsed.map(feature => ({ ...feature, properties: { ...Object.fromEntries(Object.entries(feature.properties || {}).filter(([key]) => key !== '__sourceCrs')), source_crs: sourceCrs } }));
      let ready = clean;
      let transformedOperationLabel = 'the selected datum operation';
      if (sourceCrs !== 'EPSG:4326') {
        setMessage('Transforming ' + parsed.length + ' feature(s) from ' + sourceCrs + ' to the GIS map CRS using PyQGIS…');
        const transformed = await api.post('/api/gis/crs/transform', {
          sourceCrs, targetCrs: 'EPSG:4326', projectId,
          features: clean.map(feature => ({ type: feature.geometry.type, coordinates: feature.geometry.coordinates }))
        });
        const rows = transformed.data?.transformedFeatures;
        const op = transformed.data?.coordinateOperation;
        if (op) transformedOperationLabel = String(op.name || 'QGIS / PROJ operation') + (op.accuracy_m ? ' (nominal accuracy ' + op.accuracy_m + ' m)' : ' (accuracy not reported)');
        if (!Array.isArray(rows) || rows.length !== clean.length) throw new Error('PyQGIS returned an incomplete coordinate transformation.');
        ready = clean.map((feature, index) => ({ ...feature, geometry: { ...feature.geometry, coordinates: rows[index].coordinates }, properties: { ...feature.properties, coordinate_operation: transformed.data.coordinateOperation || null } }));
      }
      const imported = fromGeoJSON({ type: 'FeatureCollection', features: ready });
      if (!imported.length) throw new Error('No supported Point, LineString or Polygon features were found.');
      setFeatures(rows => [...rows, ...imported]);
      const format = file.name.toLowerCase().split('.').pop()?.toUpperCase() || 'GIS';
      const operation = transformedOperationLabel;
      setMessage('Imported and plotted ' + imported.length + ' ' + format + ' feature(s)' + (sourceCrs !== 'EPSG:4326' ? ' after reprojection from ' + sourceCrs + ' to EPSG:4326 using ' + operation : '') + '. Features are grouped into category layers; save the active GIS draft to retain them.');
    } catch (error) { setMessage(error instanceof Error ? error.message : 'Could not read this GIS file.'); }
    if (fileRef.current) fileRef.current.value = '';
  }
  function exportFile() {
    const collection = { type: 'FeatureCollection', features: features.map(featureToGeoJSON) };
    const url = URL.createObjectURL(new Blob([JSON.stringify(collection, null, 2)], { type: 'application/geo+json' }));
    const anchor = document.createElement('a'); anchor.href = url; anchor.download = 'rayanaqua-' + (projectTitle || 'gis-project').toLowerCase().replace(/[^a-z0-9]+/g, '-') + '.geojson'; anchor.click(); URL.revokeObjectURL(url);
    setMessage('GeoJSON export prepared in EPSG:4326 (WGS 84).');
  }
  async function exportCsv() {
    if (!features.length) return;
    try {
      const sourceRows = features.map(feature => ({ type: feature.type, coordinates: feature.coordinates }));
      let rows = sourceRows;
      if (selectedExportCrs !== 'EPSG:4326') {
        const result = await api.post('/api/gis/crs/transform', { sourceCrs: 'EPSG:4326', targetCrs: selectedExportCrs, projectId, features: sourceRows });
        if (!Array.isArray(result.data?.transformedFeatures) || result.data.transformedFeatures.length !== features.length) throw new Error('Coordinate export transformation was incomplete.');
        rows = result.data.transformedFeatures;
      }
      const quote = (value: unknown) => '"' + String(value ?? '').replace(/"/g, '""') + '"';
      const output: unknown[][] = [['feature_id','name','category','geometry_type','vertex_index','x','y','crs','properties_json']];
      features.forEach((feature, index) => {
        const geometry = rows[index];
        const vertices: number[][] = [];
        const walk = (value: any) => { if (Array.isArray(value) && value.length >= 2 && typeof value[0] === 'number' && typeof value[1] === 'number') vertices.push(value); else if (Array.isArray(value)) value.forEach(walk); };
        walk(geometry.coordinates);
        vertices.forEach((point, vertexIndex) => output.push([feature.id, feature.name, feature.category, feature.type, vertexIndex, point[0], point[1], selectedExportCrs, JSON.stringify(feature.properties || {})]));
      });
      download('rayanaqua-gis-' + selectedExportCrs.replace(/[^A-Za-z0-9]+/g,'-') + '.csv', output.map(row => row.map(quote).join(',')).join('\r\n'), 'text/csv;charset=utf-8');
      setMessage('Exported ' + features.length + ' GIS feature(s) and their vertices as CSV in ' + selectedExportCrs + '.');
    } catch (error) { setMessage(error instanceof Error ? error.message : 'CSV export failed.'); }
  }
  async function exportVectorFormat(format: 'gpkg' | 'shp') {
    if (!features.length) return;
    try {
      setMessage('Preparing ' + (format === 'gpkg' ? 'GeoPackage' : 'Shapefile ZIP') + ' export with GDAL…');
      const response = await api.post('/api/gis/export', {
        projectId, format, targetCrs: selectedExportCrs,
        features: features.map(feature => ({ type: feature.type, coordinates: feature.coordinates, properties: { name: feature.name, category: feature.category, ...(feature.properties || {}) } }))
      });
      if (!response.data?.fileBase64 || !response.data?.fileName) throw new Error('PyQGIS returned an incomplete GIS export.');
      downloadBase64File(response.data.fileName, response.data.fileBase64, response.data.mimeType || 'application/octet-stream');
      setMessage('Exported ' + response.data.featureCount + ' features as ' + response.data.fileName + ' in ' + selectedExportCrs + '.');
    } catch (error) { setMessage(error instanceof Error ? error.message : 'GIS vector export failed.'); }
  }

  function buildKml(): string {
    const xml = (value: unknown) => String(value ?? '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
    const coordinates = (value: any): string => Array.isArray(value) && typeof value[0] === 'number' ? value.slice(0,3).join(',') : Array.isArray(value) ? value.map(coordinates).join(' ') : '';
    const placemarks = features.map(feature => {
      const props = feature.properties || {};
      let geometry = '';
      if (feature.type === 'Point') geometry = '<Point><coordinates>' + coordinates(feature.coordinates) + '</coordinates></Point>';
      else if (feature.type === 'LineString') geometry = '<LineString><coordinates>' + coordinates(feature.coordinates) + '</coordinates></LineString>';
      else {
        const rings = feature.coordinates as number[][][];
        geometry = '<Polygon>' + rings.map((ring,index) => '<' + (index === 0 ? 'outerBoundaryIs' : 'innerBoundaryIs') + '><LinearRing><coordinates>' + coordinates(ring) + '</coordinates></LinearRing></' + (index === 0 ? 'outerBoundaryIs' : 'innerBoundaryIs') + '>').join('') + '</Polygon>';
      }
      return '<Placemark><name>' + xml(feature.name) + '</name><ExtendedData>' + Object.entries(props).map(([key,value]) => '<Data name="' + xml(key) + '"><value>' + xml(typeof value === 'string' ? value : JSON.stringify(value)) + '</value></Data>').join('') + '</ExtendedData>' + geometry + '</Placemark>';
    }).join('');
    return '<?xml version="1.0" encoding="UTF-8"?><kml xmlns="http://www.opengis.net/kml/2.2"><Document>' + placemarks + '</Document></kml>';
  }
  function exportKml() {
    download('rayanaqua-gis.kml', buildKml(), 'application/vnd.google-earth.kml+xml');
    setMessage('Exported GIS features and attributes as KML in WGS 84.');
  }
  function exportKmz() {
    const filename = new TextEncoder().encode('doc.kml');
    const data = new TextEncoder().encode(buildKml());
    let crc = 0xffffffff;
    for (const byte of data) { crc ^= byte; for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ (-(crc & 1) & 0xedb88320); }
    crc = (crc ^ 0xffffffff) >>> 0;
    const localSize = 30 + filename.length + data.length;
    const centralSize = 46 + filename.length;
    const archive = new Uint8Array(localSize + centralSize + 22);
    const view = new DataView(archive.buffer);
    let offset = 0;
    view.setUint32(offset,0x04034b50,true); view.setUint16(offset+4,20,true); view.setUint16(offset+6,0,true); view.setUint16(offset+8,0,true);
    view.setUint16(offset+10,0,true); view.setUint16(offset+12,0,true); view.setUint32(offset+14,crc,true);
    view.setUint32(offset+18,data.length,true); view.setUint32(offset+22,data.length,true); view.setUint16(offset+26,filename.length,true); view.setUint16(offset+28,0,true);
    archive.set(filename,offset+30); archive.set(data,offset+30+filename.length);
    offset=localSize;
    view.setUint32(offset,0x02014b50,true); view.setUint16(offset+4,20,true); view.setUint16(offset+6,20,true); view.setUint16(offset+8,0,true); view.setUint16(offset+10,0,true);
    view.setUint16(offset+12,0,true); view.setUint16(offset+14,0,true); view.setUint32(offset+16,crc,true); view.setUint32(offset+20,data.length,true); view.setUint32(offset+24,data.length,true);
    view.setUint16(offset+28,filename.length,true); view.setUint16(offset+30,0,true); view.setUint16(offset+32,0,true); view.setUint16(offset+34,0,true); view.setUint16(offset+36,0,true);
    view.setUint32(offset+38,0,true); view.setUint32(offset+42,0,true); archive.set(filename,offset+46);
    offset=localSize+centralSize;
    view.setUint32(offset,0x06054b50,true); view.setUint16(offset+4,0,true); view.setUint16(offset+6,0,true); view.setUint16(offset+8,1,true); view.setUint16(offset+10,1,true);
    view.setUint32(offset+12,centralSize,true); view.setUint32(offset+16,localSize,true); view.setUint16(offset+20,0,true);
    const blob = new Blob([archive],{type:'application/vnd.google-earth.kmz'});
    const url = URL.createObjectURL(blob); const anchor = document.createElement('a'); anchor.href=url; anchor.download='rayanaqua-gis.kmz'; anchor.click(); URL.revokeObjectURL(url);
    setMessage('Exported GIS features and attributes as KMZ in WGS 84.');
  }
  function draftData() {
    return { format: 'GeoJSON', crs: 'OGC:CRS84 (longitude, latitude)', featureCollection: { type: 'FeatureCollection', features: features.map(featureToGeoJSON) }, rasterLayers, terrainResults:compactTerrainResults(terrainResults), epanetMetadata: draftMetadata || (hydraulicNetwork ? { settings: hydraulicNetwork.settings, inpExtras: hydraulicNetwork.inpExtras } : undefined), syncBaseHydraulicVersion: hydraulicVersion, savedAt: new Date().toISOString() };
  }
  async function loadCloudDraftData(draft: any) {
    if (draft.localOnly || draft.localBackup || draft.storageMode !== 'chunked') return draft.data;
    const parts: string[] = [];
    for (let offset = 0; offset < Number(draft.chunkCount); offset += 4) {
      const path = '/api/projects/' + projectId + '/gis-drafts/' + draft.draftId + '/chunks?revisionId=' + encodeURIComponent(draft.revisionId) + '&offset=' + offset + '&limit=4';
      const response = await api.get(path);
      const page = response.data.chunks || [];
      parts.push(...page.map((chunk: any) => String(chunk.payload || '')));
      if (!page.length && offset < Number(draft.chunkCount)) throw new Error('GIS cloud draft download is incomplete. Retry opening the draft.');
    }
    if (parts.length !== Number(draft.chunkCount)) throw new Error('GIS cloud draft is missing one or more chunks.');
    const serialized = parts.join('');
    if (new TextEncoder().encode(serialized).length !== Number(draft.totalBytes)) throw new Error('GIS cloud draft failed its stored-size check.');
    try { return JSON.parse(serialized); }
    catch { throw new Error('GIS cloud draft could not be decoded. Keep the local backup and contact support.'); }
  }
  async function persistCloudDraft(draftName: string, data: any, draftId?: string) {
    const serialized = JSON.stringify(data);
    const totalBytes = new TextEncoder().encode(serialized).length;
    const base = '/api/projects/' + projectId + '/gis-drafts';
    if (totalBytes <= 700000) {
      const response = draftId
        ? await api.put(base + '/' + draftId, { data })
        : await api.post(base, { name: draftName, data });
      return response.data.draft;
    }
    if (totalBytes > GIS_DRAFT_MAX_BYTES) throw new Error('This GIS draft is larger than the 50 MB cloud limit. Keep the local backup and export a GeoPackage vector backup.');
    const chunks = splitGisPayload(serialized);
    if (chunks.length > 500) throw new Error('This GIS draft requires too many cloud chunks. Export a GeoPackage backup or split the dataset into layers.');
    setMessage('Uploading large GIS draft to cloud in ' + chunks.length + ' verified chunks…');
    const revisionId = crypto.randomUUID();
    let targetDraftId = draftId || '';
    let createdHere = false;
    if (!targetDraftId) {
      const created = await api.post(base, { name: draftName, chunked: true, revisionId, chunkCount: chunks.length, totalBytes });
      targetDraftId = created.data.draft.draftId;
      createdHere = true;
    }
    try {
      for (let chunkIndex = 0; chunkIndex < chunks.length; chunkIndex++) {
        if (chunkIndex % 10 === 0) setMessage('Uploading GIS draft · chunk ' + (chunkIndex + 1) + ' of ' + chunks.length + '…');
        await api.put(base + '/' + targetDraftId + '/chunks', {
          revisionId, chunkIndex, chunkCount: chunks.length, totalBytes, payload: chunks[chunkIndex]
        });
      }
      await api.post(base + '/' + targetDraftId + '/complete', {
        revisionId, chunkCount: chunks.length, totalBytes, name: draftName
      });
      const refreshed = await api.get(base);
      const saved = (refreshed.data.drafts || []).find((row: any) => row.draftId === targetDraftId);
      if (!saved) throw new Error('Cloud upload completed but the saved GIS draft could not be reloaded.');
      return saved;
    } catch (error) {
      if (createdHere) await api.delete(base + '/' + targetDraftId).catch(() => undefined);
      throw error;
    }
  }
  useEffect(() => {
    if (!draftsLoaded || !userId || !projectId) return;
    let cancelled = false;
    const syncLocalOnlyDrafts = async () => {
      if (cancelled || !navigator.onLine || localGisSyncInProgress.current) return;
      localGisSyncInProgress.current = true;
      try {
        try { await api.get('/api/health'); }
        catch { return; }
        const localRows = (await listLocalGisDrafts(userId, projectId)).filter(row => row.draftId.startsWith('local-'));
        for (const local of localRows) {
          if (cancelled) break;
          try {
            const saved = await persistCloudDraft(local.name, local.data);
            if (cancelled) break;
            const cloudDraftId = String(saved?.draftId || saved?.id || '');
            if (!cloudDraftId) throw new Error('The cloud service did not return a saved GIS draft ID.');
            await deleteLocalGisDraft(userId, projectId, local.draftId);
            setDrafts(rows => [{ ...saved, draftId: cloudDraftId }, ...rows.filter(row => row.draftId !== local.draftId)]);
            setActiveDraftId(current => current === local.draftId ? cloudDraftId : current);
            setMessage('Device-only GIS draft synchronized: ' + local.name);
          } catch {
            // Keep the device copy. A future reconnect or explicit Save can retry it.
            setMessage('A device-only GIS draft is still safely stored locally; cloud sync will retry when available.');
          }
        }
      } finally {
        localGisSyncInProgress.current = false;
      }
    };
    const onOnline = () => { void syncLocalOnlyDrafts(); };
    window.addEventListener('online', onOnline);
    if (navigator.onLine) void syncLocalOnlyDrafts();
    return () => {
      cancelled = true;
      window.removeEventListener('online', onOnline);
    };
  }, [draftsLoaded, userId, projectId]);

  async function createDraft(copyCurrent = false) {
    const draftName = draftNameInput.trim() || 'GIS draft ' + (drafts.length + 1);
    setDraftBusy(true);
    try {
      const sourceFeatures = copyCurrent ? features : [];
      const sourceRasterLayers = copyCurrent ? rasterLayers : [];
      const data = { ...draftData(), rasterLayers: sourceRasterLayers, featureCollection: { type: 'FeatureCollection', features: sourceFeatures.map(featureToGeoJSON) } };
      let created: any;
      try {
        created = await persistCloudDraft(draftName.trim(), data);
      } catch {
        const localId = 'local-' + crypto.randomUUID();
        const local = await saveLocalGisDraft(userId, projectId, localId, draftName.trim(), data);
        created = { ...local, draftId: localId, localOnly: true, updatedAt: local.updatedAt };
      }
      setDrafts(rows => [created, ...rows]);
      lastSavedDataRef.current = JSON.stringify(data);
      setActiveDraftId(created.draftId);
      setFeatures(sourceFeatures);
      setRasterLayers(sourceRasterLayers);
      setSelectedId(''); setPendingLine([]); setPendingPolygon([]);
      try { await onSave(data); setMessage((created.localOnly ? 'Saved this GIS draft locally on this device. Cloud sync could not complete; export a GeoPackage for a portable vector backup. ' : 'Created and saved "' + created.name + '". It will remain in this project until you delete it.')); }
      catch (backupError) { setMessage('GIS draft "' + created.name + '" was saved. The secondary project GIS document could not be updated: ' + (backupError instanceof Error ? backupError.message : 'unknown error') + '.'); }
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Could not create the GIS draft.');
    } finally { setDraftBusy(false); }
  }
  async function openDraft(draft: any) {
    if (draft.draftId === activeDraftId) return;
    if (!window.confirm('Open "' + draft.name + '"? Unsaved changes in the current working draft will be replaced. Save them first if you need them.')) return;
    setDraftBusy(true);
    try {
      if (draft.localOnly) {
        const local = await listLocalGisDrafts(userId, projectId);
        const latest = local.find(row => row.draftId === draft.draftId);
        if (!latest) throw new Error('That device-only GIS backup could not be found.');
        setActiveDraftId(latest.draftId);
        setFeatures(fromGeoJSON(latest.data));
        setRasterLayers(Array.isArray(latest.data?.rasterLayers) ? latest.data.rasterLayers : []);
        setDraftMetadata(latest.data?.epanetMetadata || null);
        lastSavedDataRef.current = JSON.stringify(latest.data);
        setMessage('Opened device-only GIS draft: ' + latest.name + '. It is stored in this browser only.');
        return;
      }
      const response = await api.get('/api/projects/' + projectId + '/gis-drafts');
      let latest = (response.data.drafts || []).find((row: any) => row.draftId === draft.draftId);
      if (!latest) throw new Error('That saved draft could not be found. Refresh the draft list.');
      try {
        const local = await getLocalGisDraft(userId, projectId, latest.draftId);
        if (local && local.updatedAt > latest.updatedAt) latest = { ...latest, data: local.data, updatedAt: local.updatedAt, localBackup: true };
      } catch { /* Continue with the cloud copy if local storage is unavailable. */ }
      const latestData = await loadCloudDraftData(latest);
      setDrafts(rows => rows.map(row => row.draftId === latest.draftId ? { ...latest, data: latestData } : row));
      setActiveDraftId(latest.draftId);
      setFeatures(fromGeoJSON(latestData));
      setRasterLayers(Array.isArray(latestData?.rasterLayers) ? latestData.rasterLayers : []);
      setDraftMetadata(latestData?.epanetMetadata || null);
      setTerrainResults(latestData?.terrainResults??null);onTerrainResultsChange?.(latestData?.terrainResults??null);
      lastSavedDataRef.current = JSON.stringify(latestData);
      setSelectedId(''); setPendingLine([]); setPendingPolygon([]);
      setMessage(latest.localBackup ? 'Opened the newer local backup for: ' + latest.name : 'Opened saved draft: ' + latest.name);
    } catch (error) { setMessage(error instanceof Error ? error.message : 'Could not open this draft.'); }
    finally { setDraftBusy(false); }
  }
  async function save() {
    const data = draftData();
    setDraftBusy(true);
    try {
      if (activeDraftId && activeDraftId.startsWith('local-')) {
        const local = await saveLocalGisDraft(userId, projectId, activeDraftId, drafts.find(row => row.draftId === activeDraftId)?.name || draftNameInput, data);
        setDrafts(rows => rows.map(row => row.draftId === activeDraftId ? { ...row, ...local, localOnly: true } : row));
        lastSavedDataRef.current = JSON.stringify(data);
        try { await onSave(data); } catch { /* Local GIS backup remains available if the secondary document is over its size cap. */ }
        setMessage('Saved the large GIS draft locally on this device. Export a GeoPackage backup for transfer or safekeeping.');
        return;
      }
      if (activeDraftId) {
        try { await saveLocalGisDraft(userId, projectId, activeDraftId, drafts.find(row => row.draftId === activeDraftId)?.name || draftNameInput, data); }
        catch { setMessage('Browser backup is unavailable; attempting the cloud save directly.'); }
        const updated = await persistCloudDraft(drafts.find(row => row.draftId === activeDraftId)?.name || draftNameInput, data, activeDraftId);
        setDrafts(rows => rows.map(row => row.draftId === activeDraftId ? updated : row).sort((a,b) => String(b.updatedAt).localeCompare(String(a.updatedAt))));
      } else {
        const draftName = draftNameInput.trim() || 'GIS draft ' + (drafts.length + 1);
        const created = await persistCloudDraft(draftName, data);
        setDrafts(rows => [created, ...rows]);
        setActiveDraftId(created.draftId);
      }
      lastSavedDataRef.current = JSON.stringify(data);
      try { await onSave(data); setMessage('Saved GIS draft. It is stored under this project and will not be removed unless you explicitly delete it.'); }
      catch (backupError) { setMessage('GIS draft was saved successfully. The secondary project GIS document could not be updated: ' + (backupError instanceof Error ? backupError.message : 'unknown error') + '.'); }
    } catch (error) { setMessage('Cloud save failed, but the last local backup was written first. ' + (error instanceof Error ? error.message : 'Retry cloud sync later or export a GeoPackage backup.')); }
    finally { setDraftBusy(false); }
  }
  async function deleteDraft(draft: any) {
    if (!window.confirm('Permanently delete the saved GIS draft "' + draft.name + '"? This cannot be undone.')) return;
    setDraftBusy(true);
    try {
      if (draft.localOnly) await deleteLocalGisDraft(userId, projectId, draft.draftId);
      else {
        await api.delete('/api/projects/' + projectId + '/gis-drafts/' + draft.draftId);
        await deleteLocalGisDraft(userId, projectId, draft.draftId).catch(() => undefined);
      }
      setDrafts(rows => rows.filter(row => row.draftId !== draft.draftId));
      if (activeDraftId === draft.draftId) setActiveDraftId('');
      setMessage('Deleted "' + draft.name + '" only after your confirmation. Other drafts are unchanged.');
    } catch (error) { setMessage(error instanceof Error ? error.message : 'Draft could not be deleted.'); }
    finally { setDraftBusy(false); }
  }
  function removeSelected() { setFeatures(rows => rows.filter(f => f.id !== selectedId)); setSelectedId(''); setMessage('Selected feature removed.'); }

  useEffect(()=>{
    if(!draftsLoaded||!pendingImportedFeaturesRef.current.length)return;
    const pending=pendingImportedFeaturesRef.current.splice(0);
    setFeatures(rows=>{
      const existing=new Set(rows.map(feature=>feature.id));
      return [...rows,...pending.filter(feature=>!existing.has(feature.id))];
    });
    setMessage('GIS import preserved after saved-draft loading completed. The imported features are now part of the active working layer.');
  },[draftsLoaded]);
  useEffect(() => {
    if (!draftsLoaded || !activeDraftId) return;
    const data = draftData();
    const serialized = JSON.stringify(data);
    if (serialized === lastSavedDataRef.current) return;
    const timer = window.setTimeout(async () => {
      try {
        let local: any = null;
        try { local = await saveLocalGisDraft(userId, projectId, activeDraftId, drafts.find(row => row.draftId === activeDraftId)?.name || draftNameInput, data); }
        catch (storageError) {
          if (activeDraftId.startsWith('local-')) throw storageError;
          setMessage('Browser backup is unavailable; attempting cloud auto-save.');
        }
        if (activeDraftId.startsWith('local-')) {
          lastSavedDataRef.current = serialized;
          setDrafts(rows => rows.map(row => row.draftId === activeDraftId ? { ...row, ...local, localOnly: true } : row));
          setMessage('GIS changes backed up locally on this device. Export GeoPackage for an independent project copy.');
          return;
        }
        const updated = await persistCloudDraft(drafts.find(row => row.draftId === activeDraftId)?.name || draftNameInput, data, activeDraftId);
        lastSavedDataRef.current = serialized;
        setDrafts(rows => rows.map(row => row.draftId === activeDraftId ? updated : row).sort((a,b) => String(b.updatedAt).localeCompare(String(a.updatedAt))));
        await onSave(data);
        setMessage('All GIS feature details automatically saved to the active draft.');
      } catch (error) {
        setMessage('Cloud auto-save failed; the local browser backup is preserved. ' + (error instanceof Error ? error.message : 'Retry cloud sync later or export a GeoPackage backup.'));
      }
    }, 1200);
    return () => window.clearTimeout(timer);
  }, [features, rasterLayers, draftMetadata, activeDraftId, draftsLoaded, projectId]);

  return (
    <div className={"gis-workspace gis-ribbon-workspace"+(gisMaximized?" gis-maximized":"")+(gisMinimized?" gis-minimized":"")} data-gis-panel={gisRibbonPanel||"none"}>
      <style>{".gis-ribbon-workspace{display:flex;flex-direction:column;min-height:calc(100vh - 110px);}.gis-ribbon-workspace .gis-layout{display:grid!important;grid-template-columns:minmax(0,1fr)!important;flex:1;min-height:0;height:calc(100vh - 245px);}.gis-ribbon-workspace .gis-map-wrap{width:100%;height:100%;min-height:540px;}position:relative;min-width:0;border:1px solid var(--line,#c9d4e5);border-radius:10px;overflow:hidden;background:var(--panel,#fff)}.gis-ribbon-title{display:flex;align-items:center;gap:10px;padding:7px 12px;background:#dde5f0;color:#16233f;border-bottom:1px solid #c9d4e5;font-size:12px;font-weight:700}.gis-ribbon-title small{margin-left:auto;font-weight:400}.gis-window-buttons{display:flex;gap:5px}.gis-window-buttons button{width:28px;height:25px;border:1px solid #bdcadb;border-radius:5px;background:#f8fafd;cursor:pointer}.gis-ribbon-tabs{display:flex;gap:2px;padding:3px 8px 0;background:#f8fafd;border-bottom:1px solid #c9d4e5;overflow-x:auto}.gis-ribbon-tabs button{padding:6px 14px;border:1px solid transparent;border-radius:5px 5px 0 0;background:none;color:#5d6c8a;white-space:nowrap}.gis-ribbon-tabs button[aria-selected=true]{background:#e9eef5;border-color:#c9d4e5;border-bottom-color:#e9eef5;color:#16233f;font-weight:700}.gis-ribbon-tools{display:flex;gap:0;min-height:74px;padding:5px 8px;background:#e9eef5;border-bottom:1px solid #c9d4e5;overflow-x:auto}.gis-ribbon-group{display:flex;flex-direction:column;padding:0 9px;border-right:1px solid #c9d4e5;min-width:max-content}.gis-ribbon-actions{display:flex;gap:3px;align-items:center;flex:1}.gis-ribbon-actions button{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:3px;min-width:56px;padding:5px 7px;border:1px solid transparent;border-radius:5px;background:transparent;color:#16233f;font-size:10px;cursor:pointer}.gis-ribbon-actions button:hover{background:#fff;border-color:#c9d4e5}.gis-ribbon-actions b{font-size:17px;color:#0b6fd6}.gis-ribbon-caption{text-align:center;font-size:9px;color:#5d6c8a;margin-top:3px}.gis-ribbon-popup{position:relative;z-index:5;margin:10px auto;padding:12px;max-width:1100px;max-height:55vh;overflow:auto;background:var(--panel,#fff);border:1px solid var(--line,#c9d4e5);border-radius:10px;box-shadow:0 12px 36px #10182833}.gis-ribbon-popup-head{display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;font-weight:700}.gis-ribbon-popup-head button{width:28px;height:28px;border:1px solid #c9d4e5;border-radius:6px;background:transparent;font-size:20px;cursor:pointer}.gis-ribbon-workspace .active-project-strip,.gis-ribbon-workspace>.gis-draft-manager,.gis-ribbon-workspace>.gis-tool-group,.gis-ribbon-workspace>.gis-toolbar{display:none!important}.gis-minimized{position:relative!important;inset:auto!important;width:auto!important;height:auto!important;max-height:none!important;overflow:visible!important;z-index:auto!important;box-shadow:none!important}.gis-minimized>*:not(.gis-ribbon-title){display:none!important}.gis-maximized{position:fixed!important;inset:8px!important;z-index:9999!important;width:auto!important;height:auto!important;max-height:none!important;overflow:auto!important;display:flex!important;flex-direction:column!important}.gis-maximized .gis-ribbon-title,.gis-maximized .gis-ribbon-tabs,.gis-maximized .gis-ribbon-tools{position:sticky;z-index:20}.gis-maximized .gis-ribbon-title{top:0}.gis-maximized .gis-ribbon-tabs{top:38px}.gis-maximized .gis-ribbon-tools{top:72px}.gis-maximized .gis-layout{display:block!important;flex:1;min-height:calc(100vh - 180px);height:calc(100vh - 180px)}.gis-map-wrap{width:100%;height:100%;min-height:440px}.gis-side-panel{display:none!important}.gis-side-panel.gis-feature-panel-open{display:block!important;position:fixed!important;z-index:10001!important;left:12px!important;top:118px!important;bottom:12px!important;width:min(440px,calc(100vw - 24px))!important;max-height:none!important;overflow:auto!important;padding:14px!important;background:#fff!important;border:1px solid #c9d4e5!important;border-radius:12px!important;box-shadow:0 18px 55px #10182855!important}.gis-feature-panel-open .gis-panel-heading{position:sticky;top:0;z-index:2;background:#fff;padding:6px 0 10px}.gis-feature-panel-open .gis-panel-heading button{font-size:22px}@media(max-width:760px){.gis-maximized{inset:0!important;border-radius:0!important}.gis-ribbon-title small{display:none}}"} </style>
      <div className="gis-ribbon-title"><Waves size={17}/> Rayan AquaTech · GIS Workspace <small>{projectTitle||"Project spatial design"}</small><div className="gis-window-buttons"><button type="button" title={gisMinimized?"Restore":"Minimize"} onClick={()=>{setGisMinimized(v=>!v);setGisMaximized(false);setGisRibbonPanel("");}}>{gisMinimized?"▢":"−"}</button><button type="button" title={gisMaximized?"Restore window":"Maximize window"} onClick={()=>{setGisMinimized(false);setGisMaximized(v=>!v);}}>{gisMaximized?"❐":"□"}</button></div></div>
      {!gisMinimized&&<>
      <div className="gis-ribbon-tabs">{["Home","Style","Terrain","PyQGIS","EPANET"].map(t=><button key={t} type="button" aria-selected={gisRibbonTab===t} onClick={()=>{setGisRibbonTab(t);setGisRibbonPanel("");}}>{t}</button>)}</div>
      <div className="gis-ribbon-tools">
      {gisRibbonTab==="Style"&&<div className="gis-ribbon-group"><div className="gis-ribbon-actions"><button type="button" onClick={()=>setGisRibbonPanel(gisRibbonPanel==="feature-layers"?"":"feature-layers")} aria-expanded={gisRibbonPanel==="feature-layers"}><b>▤</b>Feature layers</button><button type="button" onClick={()=>setGisRibbonPanel("layers")}><b>▥</b>Layer visibility</button></div><div className="gis-ribbon-caption">Feature management</div></div>}
      {gisRibbonTab==="Home"&&<>
        <div className="gis-ribbon-group"><div className="gis-ribbon-actions">{[["⌖","Select","select"],["●","Point","point"],["╱","Pipeline","line"],["▱","Area","polygon"]].map(([ico,label,val])=><button key={val} type="button" onClick={()=>{setMode(val);setGisRibbonPanel("");}}><b>{ico}</b>{label}</button>)}<button type="button" onClick={finishLine} disabled={mode!=="line"||pendingLine.length<2}><b>✓</b>Finish pipe</button><button type="button" onClick={finishPolygon} disabled={mode!=="polygon"||pendingPolygon.length<3}><b>✓</b>Finish area</button></div><div className="gis-ribbon-caption">Draw / finish</div></div><div className="gis-ribbon-group"><div className="gis-ribbon-actions"><button type="button" onClick={()=>setFeatures(rows=>rebuildHydraulicDrawingTopology(rows))} disabled={!features.some(f=>f.type==='LineString'&&(f.category==='Pipeline'||f.properties?.hydraulicLinkType==='pipe'))||!features.some(f=>f.type==='Point'&&['J','R','T'].includes(String(f.properties?.hydraulicNodeType||'')))}><b>⌁</b>Connect / rebuild network</button></div><div className="gis-ribbon-caption">Hydraulic topology</div></div><div className="gis-ribbon-group"><div className="gis-ribbon-actions"><button type="button" onClick={()=>selectedId?removeSelected():setMessage("Select a map feature first, then delete it.")} disabled={!selectedId}><b>⌫</b>Delete</button><button type="button" onClick={undoFeatureChange}><b>↶</b>Undo</button><button type="button" onClick={()=>{setGisRibbonPanel("drafts");setDraftNameInput("GIS draft "+(drafts.length+1));}}><b>▣</b>Save As</button></div><div className="gis-ribbon-caption">Edit / save</div></div>
        <div className="gis-ribbon-group"><div className="gis-ribbon-actions"><button onClick={()=>setGisRibbonPanel("drafts")}><b>▤</b>GIS drafts</button><button onClick={()=>setGisRibbonPanel("layers")}><b>▥</b>Layers</button><button onClick={()=>setGisRibbonPanel("contours")}><b>≋</b>Contours</button><button onClick={()=>setGisRibbonPanel("import")}><b>⇧</b>Import / Export</button></div><div className="gis-ribbon-caption">Project data</div></div>
      </>}
      {gisRibbonTab==="Terrain"&&<div className="gis-ribbon-group"><div className="gis-ribbon-actions"><button onClick={()=>setGisRibbonPanel("terrain")}><b>⛰</b>Elevation</button><button onClick={()=>setGisRibbonPanel("terrain")}><b>≋</b>Contours</button><button onClick={()=>setGisRibbonPanel("terrain")}><b>⌁</b>Pipeline ground profile</button><button onClick={()=>setGisRibbonPanel("terrain")}><b>⇄</b>Route alternatives</button></div><div className="gis-ribbon-caption">Terrain analysis</div></div>}
      {gisRibbonTab==="PyQGIS"&&<div className="gis-ribbon-group"><div className="gis-ribbon-actions"><button onClick={()=>setGisRibbonPanel("services")}><b>◉</b>QGIS services</button><button onClick={()=>setGisRibbonPanel("terrain")}><b>⚙</b>Processing</button><button onClick={()=>setGisRibbonPanel("services")}><b>⇩</b>WMS / WFS</button></div><div className="gis-ribbon-caption">PyQGIS tools</div></div>}
      {gisRibbonTab==="EPANET"&&<div className="gis-ribbon-group"><div className="gis-ribbon-actions"><button onClick={()=>setGisRibbonPanel("simulation")}><b>◉</b>Result overlays</button><button onClick={()=>syncFromEpanet()} disabled={!hydraulicNetwork?.geo?.nodes}><b>↻</b>Sync EPANET</button><button onClick={sendToEpanet} disabled={!draftsLoaded||pendingImportedFeaturesRef.current.length>0||!features.length||draftBusy}><b>⇢</b>Open EPANET</button></div><div className="gis-ribbon-caption">Hydraulic integration</div></div>}
      </div>
      {gisRibbonPanel&&<div className="gis-ribbon-popup"><div className="gis-ribbon-popup-head"><span>{{drafts:"Saved GIS drafts",layers:"Layer visibility",contours:"Contour layer controls",import:"Import and export",terrain:"Terrain processing",services:"QGIS Server / OGC services",simulation:"EPANET result overlays"}[gisRibbonPanel]}</span><button type="button" aria-label="Close panel" title="Close and return to map" onClick={()=>setGisRibbonPanel("")}>×</button></div>
      {gisRibbonPanel==="drafts"&&<div style={{display:"flex",gap:8,alignItems:"center",flexWrap:"wrap"}}><input className="gis-input" value={draftNameInput} onChange={e=>setDraftNameInput(e.target.value)} aria-label="GIS draft name"/><button className="secondary-button" onClick={()=>void createDraft(false)} disabled={draftBusy}>+ New blank draft</button><button className="secondary-button" onClick={()=>void createDraft(true)} disabled={draftBusy||!features.length}>Save as new draft</button><button className="primary-button" onClick={save} disabled={draftBusy}>Save active draft</button>{drafts.map(d=><button key={d.draftId} className="secondary-button" onClick={()=>void openDraft(d)} disabled={draftBusy||d.draftId===activeDraftId}>Open {d.name}{d.localOnly ? ' · This device' : d.localBackup ? ' · Local backup' : ''}</button>)}</div>}
      {gisRibbonPanel==="layers"&&<div style={{display:"flex",gap:14,flexWrap:"wrap"}}><label><input type="checkbox" checked={!showSatellite} onChange={()=>setShowSatellite(false)}/> Street map</label><label><input type="checkbox" checked={showSatellite} onChange={()=>setShowSatellite(true)}/> Satellite imagery</label><label><input type="checkbox" checked={showQgisWms} onChange={e=>setShowQgisWms(e.target.checked)} disabled={!serverStatus.projectReady}/> QGIS WMS</label>{Array.from(new Set(features.map(f=>f.category))).map(layer=><label key={layer}><input type="checkbox" checked={!hiddenGisLayers.includes(layer)} onChange={e=>setHiddenGisLayers(rows=>e.target.checked?rows.filter(x=>x!==layer):[...rows,layer])}/> {layer}</label>)}<span>{features.length} features · {summary.points} points · {summary.lines} lines · {summary.polygons} areas</span></div>}{gisRibbonPanel==="contours"&&<div style={{display:"flex",gap:12,alignItems:"center",flexWrap:"wrap"}}><label><input type="checkbox" checked={!hiddenGisLayers.includes("Contour")} onChange={e=>{const contourCategories=Array.from(new Set(features.filter(f=>String(f.category||"").toLowerCase().includes("contour")||String(f.name||"").toLowerCase().includes("contour")).map(f=>f.category)));setHiddenGisLayers(rows=>e.target.checked?rows.filter(x=>x!=="Contour"&&!contourCategories.includes(x)):Array.from(new Set([...rows,"Contour",...contourCategories])));}}/> Enable contour layer</label><button type="button" className="secondary-button" onClick={()=>setGisRibbonPanel("terrain")}>Generate / update contours</button><button type="button" className="secondary-button" onClick={deleteContours}>Delete contours</button><span>{features.filter(f=>String(f.category||"").toLowerCase().includes("contour")||String(f.name||"").toLowerCase().includes("contour")).length} contour features</span></div>}
      {gisRibbonPanel==="import"&&<div style={{display:"flex",gap:8,flexWrap:"wrap"}}><label className="gis-label">CSV source CRS<select className="gis-input" value={selectedImportCrs} onChange={e=>setSelectedImportCrs(e.target.value)}><option value="EPSG:4326">WGS 84 · geographic (4326)</option><option value="EPSG:21037">Arc 1960 / UTM 37S · Kenya coast (21037)</option><option value="EPSG:21036">Arc 1960 / UTM 36S (21036)</option><option value="EPSG:21097">Arc 1960 / UTM 37N (21097)</option><option value="EPSG:21096">Arc 1960 / UTM 36N (21096)</option><option value="EPSG:32737">WGS 84 / UTM 37S (32737)</option><option value="EPSG:32736">WGS 84 / UTM 36S (32736)</option><option value="EPSG:32637">WGS 84 / UTM 37N (32637)</option><option value="EPSG:32636">WGS 84 / UTM 36N (32636)</option><option value="EPSG:3857">WGS 84 / Web Mercator (3857)</option><option value="EPSG:4210">Arc 1960 geographic (4210)</option></select></label><button className="secondary-button" onClick={()=>fileRef.current?.click()}>Import GIS file</button><button className="secondary-button" onClick={exportFile} disabled={!features.length}>Export GeoJSON</button><label className="gis-label">Vector / CSV export CRS<select className="gis-input" value={selectedExportCrs} onChange={e=>setSelectedExportCrs(e.target.value)}><option value="EPSG:4326">WGS 84 (4326)</option><option value="EPSG:21037">Arc 1960 / UTM 37S (21037)</option><option value="EPSG:21036">Arc 1960 / UTM 36S (21036)</option><option value="EPSG:21097">Arc 1960 / UTM 37N (21097)</option><option value="EPSG:21096">Arc 1960 / UTM 36N (21096)</option><option value="EPSG:32737">WGS 84 / UTM 37S (32737)</option><option value="EPSG:32736">WGS 84 / UTM 36S (32736)</option><option value="EPSG:32637">WGS 84 / UTM 37N (32637)</option><option value="EPSG:32636">WGS 84 / UTM 36N (32636)</option><option value="EPSG:4210">Arc 1960 geographic (4210)</option><option value="EPSG:3857">Web Mercator (3857)</option></select></label><button className="secondary-button" onClick={()=>void exportCsv()} disabled={!features.length}>Export CSV</button><button className="secondary-button" onClick={exportKml} disabled={!features.length}>Export KML</button><button className="secondary-button" onClick={exportKmz} disabled={!features.length}>Export KMZ</button><button className="secondary-button" onClick={()=>void exportVectorFormat("gpkg")} disabled={!features.length}>Export GeoPackage</button><button className="secondary-button" onClick={()=>void exportVectorFormat("shp")} disabled={!features.length}>Export Shapefile ZIP</button><button className="primary-button" onClick={save}>Save layers</button></div>}
      {gisRibbonPanel==="services"&&<div style={{display:"flex",gap:8,alignItems:"center",flexWrap:"wrap"}}><strong>QGIS Server: {serverStatus.projectReady?"WMS / WFS ready":serverStatus.connected?"Online · project not ready":serverStatus.configured?"Unavailable":"Setup pending"}</strong><button className="secondary-button" onClick={refreshServerStatus} disabled={checkingServer}>{checkingServer?"Checking…":"Check QGIS services"}</button><label>WMS layer<select className="gis-input" value={selectedWmsLayer} onChange={e=>setSelectedWmsLayer(e.target.value)}>{(serverStatus.wmsLayers||[]).map(l=><option key={l}>{l}</option>)}</select></label><button className="secondary-button" onClick={()=>setShowQgisWms(v=>!v)} disabled={!serverStatus.projectReady}>Toggle WMS</button><label>WFS layer<select className="gis-input" value={selectedWfsLayer} onChange={e=>setSelectedWfsLayer(e.target.value)}>{(serverStatus.wfsLayers||[]).map(l=><option key={l}>{l}</option>)}</select></label><button className="secondary-button" onClick={()=>void importQgisWfsLayer()} disabled={!selectedWfsLayer||wfsBusy}>Import WFS</button><small>{serverStatus.message}</small></div>}
      {gisRibbonPanel==="simulation"&&<div style={{display:"flex",gap:12,alignItems:"center",flexWrap:"wrap"}}>{hydraulicSimulation?<><label className="gis-label">Simulation time<select className="gis-input" value={String(overlayStep<0?snapshots.length-1:overlayStep)} onChange={e=>setOverlayStep(Number(e.target.value))}>{snapshots.map((shot:any,i:number)=><option key={i} value={i}>Period {i+1} · {Number(shot.timeHours).toFixed(2)} h</option>)}</select></label><label className="gis-label">Map result<select className="gis-input" value={overlayMetric} onChange={e=>setOverlayMetric(e.target.value as typeof overlayMetric)}><option value="compliance">Compliance</option><option value="pressure">Pressure</option><option value="flow">Flow</option><option value="velocity">Velocity</option><option value="headloss">Headloss</option><option value="quality">Water quality</option><option value="tankLevel">Tank level</option></select></label></>:<span>No EPANET simulation is attached to this GIS project.</span>}</div>}
      {gisRibbonPanel==="terrain"&&<div style={{display:"flex",gap:9,flexWrap:"wrap",alignItems:"end"}}><label className="gis-label">Route start<select className="gis-input" value={routeStartId} onChange={e=>setRouteStartId(e.target.value)}><option value="">Choose point</option>{features.filter(f=>f.type==="Point").map(f=><option key={f.id} value={f.id}>{f.name}</option>)}</select></label><label className="gis-label">Route end<select className="gis-input" value={routeEndId} onChange={e=>setRouteEndId(e.target.value)}><option value="">Choose point</option>{features.filter(f=>f.type==="Point").map(f=><option key={f.id} value={f.id}>{f.name}</option>)}</select></label><label className="gis-label">Slope weight<input className="gis-input" type="number" value={routeSlopeWeight} onChange={e=>setRouteSlopeWeight(e.target.value)}/></label><button className="primary-button" onClick={()=>void generateLeastCostPipelineRoute()} disabled={routeBusy}>Generate route</button><label className="gis-label">Profile spacing (m)<input className="gis-input" type="number" value={profileSpacing} onChange={e=>setProfileSpacing(e.target.value)}/></label><button className="secondary-button" onClick={()=>void generateSelectedPipelineProfile()} disabled={terrainBusy}>Pipeline profile</button><button className="secondary-button" onClick={()=>void comparePipelineRoutes()} disabled={terrainBusy}>Compare routes</button><label className="gis-label">Contour interval (m)<input className="gis-input" type="number" value={contourInterval} onChange={e=>setContourInterval(e.target.value)}/></label><button className="primary-button" onClick={()=>void generateTerrainAnalysis()} disabled={terrainBusy||!features.length}>Contours + slope</button><button className="secondary-button" onClick={()=>void checkTerrainService()} disabled={terrainStatusBusy}>Check PyQGIS / DEM coverage</button><button className="secondary-button" onClick={()=>void applyTerrainElevation()} disabled={elevationBusy||!features.some(f=>f.type==="Point")}>Fetch elevations</button><small>{terrainServiceStatus?.error||terrainServiceStatus?.service?.status||"DEM outputs require a configured verified source."}</small></div>}
      </div>}
      <div className="active-project-strip">
        <span>
          <Waves size={16} />
          <strong>QGIS Server: {serverStatus.projectReady ? 'WMS / WFS ready' : serverStatus.connected ? 'Server online · project not ready' : serverStatus.configured ? 'Unavailable' : 'Setup pending'}</strong>
          <small>{serverStatus.message}</small>
        </span>
        <button className="secondary-button" onClick={refreshServerStatus} disabled={checkingServer}>
          {checkingServer ? 'Checking…' : 'Check QGIS services'}
        </button>
      </div>
      {serverStatus.projectReady && <div className="gis-tool-group" style={{margin:'0 0 12px',padding:12,border:'1px solid var(--line, #d8e1e8)',borderRadius:10,background:'var(--panel, #fff)',display:'flex',alignItems:'center',gap:8,flexWrap:'wrap'}}>
        <strong style={{fontSize:13}}>Live QGIS OGC services</strong>
        <label style={{fontSize:12}}>WMS map layer
          <select className="gis-input" style={{minWidth:145,marginLeft:6}} value={selectedWmsLayer} onChange={e => setSelectedWmsLayer(e.target.value)}>
            {(serverStatus.wmsLayers || []).map(layer => <option key={layer} value={layer}>{layer}</option>)}
          </select>
        </label>
        <button className={showQgisWms ? 'primary-button' : 'secondary-button'} onClick={() => setShowQgisWms(value => !value)} disabled={!selectedWmsLayer}>
          {showQgisWms ? 'Hide QGIS WMS overlay' : 'Show QGIS WMS overlay'}
        </button>
        <label style={{fontSize:12}}>WFS feature layer
          <select className="gis-input" style={{minWidth:145,marginLeft:6}} value={selectedWfsLayer} onChange={e => setSelectedWfsLayer(e.target.value)}>
            {(serverStatus.wfsLayers || []).map(layer => <option key={layer} value={layer}>{layer}</option>)}
          </select>
        </label>
        <button className="secondary-button" onClick={() => void importQgisWfsLayer()} disabled={!selectedWfsLayer || wfsBusy}>
          {wfsBusy ? 'Reading WFS…' : 'Import WFS features'}
        </button>
        <small style={{flexBasis:'100%',fontSize:11,opacity:.72}}>WMS displays the QGIS Server-rendered map. WFS reads published vector features into this project draft. The starter QGIS project contains empty engineering layers until you add data.</small>
      </div>}
      <div className="gis-draft-manager" style={{marginBottom:16,padding:16,border:'1px solid var(--line, #d8e1e8)',borderRadius:12,background:'var(--panel, #fff)'}}>
        <div style={{display:'flex',justifyContent:'space-between',alignItems:'center',gap:12,flexWrap:'wrap'}}>
          <div><strong><FolderOpen size={16} style={{verticalAlign:'middle',marginRight:7}}/>Saved GIS drafts</strong><div style={{fontSize:12,opacity:.72,marginTop:4}}>{drafts.length} saved draft(s) · device-only drafts are not synced to the cloud · {activeDraftId ? 'Active: ' + (drafts.find(row => row.draftId === activeDraftId)?.name || 'working copy') : 'No saved draft selected'}</div></div>
          <div style={{display:'flex',gap:8,flexWrap:'wrap'}}>
            <input aria-label="GIS draft name" value={draftNameInput} onChange={e => setDraftNameInput(e.target.value)} placeholder={'GIS draft ' + (drafts.length + 1)} maxLength={100} className="gis-input" style={{minWidth:150,maxWidth:220}} />
            <button className="secondary-button" onClick={() => void createDraft(false)} disabled={draftBusy}><Plus size={15}/> New blank draft</button>
            <button className="secondary-button" onClick={() => void createDraft(true)} disabled={draftBusy || !features.length}><Copy size={15}/> Save as new draft</button>
            <button className="primary-button" onClick={save} disabled={draftBusy}><Save size={15}/> {draftBusy ? 'Saving…' : 'Save active draft'}</button>
          </div>
        </div>
        <div style={{display:'flex',gap:8,flexWrap:'wrap',marginTop:12}}>
          {!drafts.length && <span style={{fontSize:13,opacity:.7}}>No named drafts yet. Create a draft before starting a new design.</span>}
          {drafts.map(draft => <div key={draft.draftId} style={{display:'flex',alignItems:'center',gap:6,padding:'7px 9px',borderRadius:9,border:'1px solid ' + (draft.draftId === activeDraftId ? '#16866b' : 'var(--line, #d8e1e8)'),background:draft.draftId === activeDraftId ? 'rgba(22,134,107,.08)' : 'transparent'}}>
            <button className="secondary-button" style={{padding:'5px 8px'}} onClick={() => void openDraft(draft)} disabled={draftBusy || draft.draftId === activeDraftId} title={draft.draftId === activeDraftId ? 'This draft is currently open' : 'Open this saved GIS draft for editing'}><FolderOpen size={14}/>{draft.draftId === activeDraftId ? 'Open: ' : 'Open draft: '}{draft.name}{draft.localOnly ? ' · This device' : draft.localBackup ? ' · Local backup' : ''}</button>
            <span style={{fontSize:11,opacity:.65}}>{new Date(draft.updatedAt).toLocaleDateString()}</span>
            <button className="icon-button" title={'Delete ' + draft.name} aria-label={'Delete ' + draft.name} onClick={() => void deleteDraft(draft)} disabled={draftBusy}><Trash2 size={14}/></button>
          </div>)}
        </div>
      </div>
      {hydraulicSimulation && <div className="gis-tool-group" style={{margin:'0 0 12px',padding:12,border:'1px solid var(--line, #d8e1e8)',borderRadius:10,background:'var(--panel, #fff)'}}>
        <div style={{display:'flex',alignItems:'center',gap:10,flexWrap:'wrap'}}>
          <strong style={{fontSize:13}}>EPANET simulation result overlays</strong>
          {snapshots.length>0 && overlayMetric!=='compliance' && overlayMetric!=='quality' && <label className="gis-label">Simulation time<select className="gis-input" value={String(overlayStep<0?snapshots.length-1:overlayStep)} onChange={e=>setOverlayStep(Number(e.target.value))}>{snapshots.map((shot:any,i:number)=><option key={i} value={i}>Period {i+1} · {Number(shot.timeHours).toFixed(2)} h</option>)}</select></label>}
          <label className="gis-label">Map result<select className="gis-input" value={overlayMetric} onChange={e=>setOverlayMetric(e.target.value as typeof overlayMetric)}><option value="compliance">Engineering compliance</option><option value="pressure">Junction pressure (m)</option><option value="flow">Link flow (L/s)</option><option value="velocity">Pipe velocity (m/s)</option><option value="headloss">Link headloss (EPANET units)</option>{hydraulicSimulation?.waterQuality&&<option value="quality">Water quality ({hydraulicSimulation.waterQuality.mode} · {hydraulicSimulation.waterQuality.units})</option>}{hydraulicSimulation?.tankResults?.length>0&&<option value="tankLevel">Tank water level (m)</option>}</select></label>
          <span style={{fontSize:11,opacity:.7}}>{overlayMetric==='compliance'?'Red = outside configured criteria · green = pass':overlayValues.length?`Range ${overlayRange.min.toFixed(2)}–${overlayRange.max.toFixed(2)} · low to high`:'No matching simulation results'}</span>
        </div>
        {overlayMetric!=='compliance' && <div style={{display:'flex',gap:4,alignItems:'center',marginTop:8}}>{['#2563a6','#1595b5','#36a56b','#d4a72c','#c54f45'].map(c=><span key={c} style={{height:8,flex:1,background:c,borderRadius:4}}/>)}<small style={{fontSize:10,opacity:.7,marginLeft:5}}>Low → High</small></div>}
        <small style={{display:'block',fontSize:10,opacity:.7,marginTop:6}}>{overlayMetric==='quality'?'Water quality displays the final EPANET quality period. ':snapshots.length>0&&overlayMetric!=='compliance'?'Map values show the selected hydraulic time step. ':'Map values show the final hydraulic period or full-run compliance envelope. '}Pressure is shown at junctions and link metrics on mapped pipes, pumps and valves.</small>
      </div>}
      <div className="gis-tool-group" style={{margin:'0 0 12px',padding:12,border:'1px solid var(--line, #d8e1e8)',borderRadius:10,background:'var(--panel, #fff)'}}>
        <div style={{display:'flex',alignItems:'center',gap:8,flexWrap:'wrap'}}>
          <strong style={{fontSize:13,flexBasis:'100%'}}>Terrain analysis and pipeline routing</strong>
          <label className="gis-label">Route start<select className="gis-input" value={routeStartId} onChange={e=>setRouteStartId(e.target.value)}><option value="">Choose point…</option>{features.filter(f=>f.type==='Point').map(f=><option key={f.id} value={f.id}>{f.name}</option>)}</select></label>
          <label className="gis-label">Route end<select className="gis-input" value={routeEndId} onChange={e=>setRouteEndId(e.target.value)}><option value="">Choose point…</option>{features.filter(f=>f.type==='Point').map(f=><option key={f.id} value={f.id}>{f.name}</option>)}</select></label>
          <label className="gis-label">Slope cost weight<input className="gis-input" type="number" min="0" max="100" step="1" value={routeSlopeWeight} onChange={e=>setRouteSlopeWeight(e.target.value)} style={{width:90}}/></label>
          <button className="primary-button" onClick={()=>void generateLeastCostPipelineRoute()} disabled={routeBusy}>{routeBusy?'Finding route…':'Generate DEM-grid least-cost route'}</button>
          <label className="gis-label">Profile spacing (m)<input className="gis-input" type="number" min="5" max="500" step="5" value={profileSpacing} onChange={e=>setProfileSpacing(e.target.value)} style={{width:120}}/></label>
          <button className="secondary-button" onClick={()=>void generateSelectedPipelineProfile()} disabled={terrainBusy}>{terrainBusy?'Processing…':'Pipeline ground profile'}</button>
          <button className="secondary-button" onClick={()=>void comparePipelineRoutes()} disabled={terrainBusy}>Compare routes ({pipelineRoutes().length})</button>
          <label className="gis-label">Contour interval (m)<input className="gis-input" type="number" min="0.5" max="100" step="0.5" value={contourInterval} onChange={e=>setContourInterval(e.target.value)} style={{width:120}}/></label>
          <button className="primary-button" onClick={()=>void generateTerrainAnalysis()} disabled={terrainBusy||!features.length}>{terrainBusy?'Running PyQGIS…':'Generate contours + slope'}</button>
          <button className="secondary-button" onClick={()=>void checkTerrainService()} disabled={terrainStatusBusy}>{terrainStatusBusy?'Checking DEM…':'Check PyQGIS / DEM coverage'}</button>
        </div>
        <small style={{display:'block',marginTop:6,opacity:.72}}>The least-cost route uses a local 17 × 17 grid and public DEM elevation samples. Ground profiles, route comparisons, contours and slope analysis are separate PyQGIS-service operations. DEM values are terrain estimates, not surveyed ground levels; verify with survey data before final design.</small>
        {terrainServiceStatus&&<small style={{display:'block',marginTop:6}}>
          {terrainServiceStatus.error ? 'PyQGIS status: '+terrainServiceStatus.error :
            'PyQGIS '+(terrainServiceStatus.service?.status==='ok'?'online':'unavailable')+' · GLO-30 '+(terrainServiceStatus.demAvailability?.copernicus_glo30_available?'available':'not available')+' · GLO-90 '+(terrainServiceStatus.demAvailability?.copernicus_glo90_available?'available':'not available')+' · tile '+terrainServiceStatus.demAvailability?.tile}
        </small>}
        {terrainOutputsAvailable ? <div style={{marginTop:10,paddingTop:10,borderTop:'1px solid var(--line, #d8e1e8)'}}>
          <div style={{display:'flex',alignItems:'center',gap:8,flexWrap:'wrap'}}>
            <strong style={{fontSize:12}}>Saved PyQGIS project outputs · {savedTerrainOutputs.length}</strong>
            <button className="secondary-button" onClick={()=>void refreshSavedTerrainOutputs()}>Refresh saved outputs</button>
          </div>
          {savedTerrainOutputs.map((output:any)=><div key={output.id} style={{display:'flex',alignItems:'center',justifyContent:'space-between',gap:8,flexWrap:'wrap',padding:'7px 0',borderBottom:'1px solid var(--line, #e3e9ed)'}}>
            <span style={{fontSize:11}}><strong>{String(output.operation||'Terrain output').replace('-',' ')}</strong> · {output.format==='image/tiff'?'GeoTIFF raster':'JSON / GeoJSON'} · {output.created_at?new Date(output.created_at).toLocaleString():'Saved'}</span>
            <button className="secondary-button" onClick={()=>void downloadTerrainOutput(output.id)}>Download output</button>
          </div>)}
          {!savedTerrainOutputs.length&&<small style={{fontSize:11,opacity:.7}}>No saved terrain outputs for this project yet.</small>}
        </div> : <div style={{marginTop:10,paddingTop:10,borderTop:'1px solid var(--line, #d8e1e8)',display:'flex',alignItems:'center',gap:8,flexWrap:'wrap'}}>
          <small style={{fontSize:11,opacity:.7}}>Persistent terrain-output downloads become available after the staged PyQGIS service update is deployed.</small>
          <button className="secondary-button" onClick={()=>void refreshSavedTerrainOutputs()}>Check output archive</button>
        </div>}
        {terrainResults&&<div style={{marginTop:10,paddingTop:10,borderTop:'1px solid var(--line, #d8e1e8)'}}>
          <div style={{display:'flex',gap:8,alignItems:'center',flexWrap:'wrap'}}>
            <strong>{terrainResults.operation==='compare'?'Pipeline route comparison':terrainResults.operation==='profile'?'Pipeline ground profile':'Terrain analysis results'}</strong>
            <span style={{fontSize:11,opacity:.7}}>{terrainResults.dem?.source} · {terrainResults.dem?.resolution_m} m · {terrainResults.dem?.crs}</span>
            {terrainResults.contours?.features?.length>0&&<button className="secondary-button" onClick={exportTerrainContours}>Export contours GeoJSON</button>}
            {terrainResults.routes?.length>0&&<button className="secondary-button" onClick={exportTerrainProfile}>Export profile CSV</button>}
          </div>
          {terrainResults.routes?.map((r:any)=><div key={r.id} style={{marginTop:8,padding:8,border:'1px solid var(--line, #d8e1e8)',borderRadius:8}}>
            <strong>{r.rank?'Rank '+r.rank+' · ':''}{r.name}</strong>
            <div style={{fontSize:12,display:'flex',gap:12,flexWrap:'wrap',marginTop:4}}>
              <span>Length {r.profile_result.length_m.toFixed(1)} m</span><span>Elevation {r.profile_result.minimum_elevation_m.toFixed(1)}–{r.profile_result.maximum_elevation_m.toFixed(1)} m</span><span>Rise {r.profile_result.total_ascent_m.toFixed(1)} m</span><span>Fall {r.profile_result.total_descent_m.toFixed(1)} m</span><span>Max uphill {r.profile_result.maximum_uphill_grade_percent.toFixed(1)}%</span>
            </div>
            <svg viewBox="0 0 600 120" role="img" aria-label={'Terrain elevation profile for '+r.name} style={{width:'100%',height:120,marginTop:8,background:'var(--surface, #f4f7f9)',borderRadius:6}}>
              <polyline fill="none" stroke="#1686b4" strokeWidth="3" points={profileChartPoints(r.profile_result.profile)}/>
            </svg>
            <div style={{display:'flex',justifyContent:'space-between',fontSize:10,opacity:.7}}><span>0 m chainage</span><span>{r.profile_result.length_m.toFixed(1)} m</span><span>{r.profile_result.minimum_elevation_m.toFixed(1)}–{r.profile_result.maximum_elevation_m.toFixed(1)} m elevation</span></div>
          </div>)}
          {terrainResults.slope&&<div style={{marginTop:8,fontSize:12}}><strong>Slope analysis</strong>: mean {terrainResults.slope.mean_slope_degrees}°, maximum {terrainResults.slope.maximum_slope_degrees}° across {terrainResults.slope.cell_count.toLocaleString()} cells
            <div style={{display:'flex',gap:10,flexWrap:'wrap',marginTop:4}}>{Object.entries(terrainResults.slope.slope_classes_percent).map(([k,v])=><span key={k}>{k.replaceAll('_','–')}°: {String(v)}%</span>)}</div>
          </div>}
          {terrainResults.contours&&<small style={{display:'block',marginTop:6}}>{terrainResults.contours.features.length} contour lines generated and added to the GIS layer list.</small>}
        </div>}
      </div>
      <div className="gis-toolbar">
        <div className="gis-tool-group">
          <button className="secondary-button" onClick={() => void applyTerrainElevation()} disabled={elevationBusy || !features.some(feature => feature.type === 'Point')}><Mountain size={15}/>{elevationBusy ? 'Sampling elevations…' : 'Fetch terrain elevations'}</button>
          <button className="secondary-button" onClick={() => syncFromEpanet()} disabled={!hydraulicNetwork?.geo?.nodes}>Synchronize from EPANET</button>
          <button className="primary-button" onClick={sendToEpanet} disabled={!draftsLoaded||pendingImportedFeaturesRef.current.length>0||!features.length||draftBusy}>{draftBusy ? "Opening EPANET…" : "Save and open EPANET"}</button>
        </div>
        <div className="gis-tool-group">
          <button className={mode === 'select' ? 'gis-tool active' : 'gis-tool'} onClick={() => setMode('select')}><MousePointer2 size={16}/> Select</button>
          <button className={mode === 'point' ? 'gis-tool active' : 'gis-tool'} onClick={() => setMode('point')}><MapPin size={16}/> Point</button>
          <button className={mode === 'line' ? 'gis-tool active' : 'gis-tool'} onClick={() => setMode('line')}><Route size={16}/> Pipeline</button>
          <button className={mode === 'polygon' ? 'gis-tool active' : 'gis-tool'} onClick={() => setMode('polygon')}><Pentagon size={16}/> Area</button>
        </div>
        <div className="gis-tool-group">
          <button className="secondary-button" onClick={() => setShowSatellite(v => !v)}><Layers3 size={15}/>{showSatellite ? 'Street map' : 'Satellite'}</button>
          <button className="secondary-button" onClick={() => fileRef.current?.click()}><FileUp size={15}/> Import</button>
          <input ref={fileRef} type="file" accept=".geojson,.json,.csv,.kml,.kmz,.zip,.gpkg,.tif,.tiff,application/geo+json,application/json,text/csv,application/vnd.google-earth.kml+xml,application/vnd.google-earth.kmz,application/geopackage+sqlite3,image/tiff" hidden onChange={e => importFile(e.target.files?.[0])}/>
          <button className="secondary-button" onClick={exportFile} disabled={!features.length}><Download size={15}/> Export</button>
          <button className="primary-button" onClick={save}><Save size={15}/> Save layers</button>
        </div>
      </div>
      <div className="gis-layout">
        <aside className={gisRibbonPanel==="feature-layers" ? "gis-side-panel gis-feature-panel-open" : "gis-side-panel"}>
          <div className="gis-panel-heading"><strong>Feature layers</strong><span>{features.length} items</span><button type="button" className="gis-delete" aria-label="Close feature layers" title="Close and return to map" onClick={()=>setGisRibbonPanel("")}>×</button></div>
          <label className="gis-label">Feature name</label>
          <input className="gis-input" value={name} onChange={e => setName(e.target.value)} placeholder="e.g. Voi River intake"/>
          <label className="gis-label">Feature category</label>
          <select className="gis-input" value={category} onChange={e => setCategory(e.target.value)}>{Object.keys(palette).map(item => <option key={item}>{item}</option>)}</select>
          <div className="gis-counts"><span>{summary.points} points</span><span>{summary.lines} lines</span><span>{summary.polygons} areas</span></div>
          {mode === 'line' && <button className="primary-button full" onClick={finishLine} disabled={pendingLine.length < 2}>Finish pipeline ({pendingLine.length} vertices)</button>}
          {mode === 'polygon' && <button className="primary-button full" onClick={finishPolygon} disabled={pendingPolygon.length < 3}>Finish boundary ({pendingPolygon.length} vertices)</button>}
          {rasterLayers.length > 0 && <div className="gis-feature-list"><strong>Raster layers</strong>{rasterLayers.map(layer => <div key={layer.id} className="gis-feature"><span className="gis-swatch" style={{background:'#8b9b78'}}/><span><strong>{layer.name}</strong><small>GeoTIFF · {layer.sourceCrs || layer.crs} · {layer.width} × {layer.height}</small></span><button type="button" className="gis-delete" aria-label={'Remove raster layer ' + layer.name} onClick={()=>setRasterLayers(rows=>rows.filter(item=>item.id!==layer.id))}><Trash2 size={13}/></button></div>)}</div>}
          <div className="gis-feature-list">
            {features.map(feature => <button key={feature.id} className={selectedId === feature.id ? 'gis-feature selected' : 'gis-feature'} onClick={() => setSelectedId(feature.id)}><span className="gis-swatch" style={{background: palette[feature.category] || palette.Other}}/><span><strong>{feature.name}</strong><small>{feature.category} · {feature.type}</small></span></button>)}
            {!features.length && <p className="gis-empty">No features yet. Add a point, pipeline or area on the map.</p>}
          </div>
          {selected && <div className="gis-inspector">
            <div className="gis-panel-heading"><strong>Feature details</strong><button className="gis-delete" onClick={removeSelected}><Trash2 size={14}/></button></div>
            <strong>{selected.name}</strong><small>{selected.category}</small>
            {selected.type === 'LineString' && <p>Mapped length: {((geometryMetrics(selected) as any).length || 0).toFixed(2)} m</p>}
            {selected.type === 'Polygon' && <p>Area: {(((geometryMetrics(selected) as any).area || 0) / 10000).toFixed(3)} ha</p>}
            {selected.type === 'Point' && <>
              <p>Coordinates: {((geometryMetrics(selected) as any).coordinates || [0,0])[1].toFixed(6)}, {((geometryMetrics(selected) as any).coordinates || [0,0])[0].toFixed(6)}</p>
              <label className="gis-label">EPANET node type</label>
              <select className="gis-input" value={String(selected.properties?.hydraulicNodeType || '')} onChange={e => setFeatures(rows => rows.map(f => f.id === selected.id ? {...f, properties:{...f.properties, hydraulicNodeType:e.target.value}} : f))}>
                <option value="">Not assigned</option><option value="J">Junction</option><option value="R">Reservoir</option><option value="T">Tank</option>
              </select>
              <label className="gis-label">Ground / node elevation (m)</label>
              <input className="gis-input" type="number" step="any" placeholder="Fetch from terrain or enter survey level" value={String(selected.properties?.elevation_m ?? '')} onChange={e => setFeatures(rows => rows.map(f => f.id === selected.id ? {...f, properties:{...f.properties, elevation_m:e.target.value === '' ? '' : Number(e.target.value), elevation_status:'MANUAL_OVERRIDE', elevation_source:'User-entered value'}} : f))}/>
              {selected.properties?.elevation_source && <small>Source: {String(selected.properties.elevation_source)}{selected.properties?.elevation_resolution_m ? ' · ~' + String(selected.properties.elevation_resolution_m) + ' m grid' : ''}{selected.properties?.elevation_status === 'DEM_ESTIMATE' ? ' · DEM estimate, not surveyed' : ' · manually entered'}</small>}
              <button className="secondary-button" onClick={() => void applyTerrainElevation([selected.id])} disabled={elevationBusy}><Mountain size={14}/> {elevationBusy ? 'Sampling…' : 'Refresh terrain height'}</button>
              {selected.properties?.hydraulicNodeType === 'J' && <><label className="gis-label">Demand (L/s)</label><input className="gis-input" type="number" min="0" step="any" value={String(selected.properties?.demand_lps ?? '')} onChange={e => setFeatures(rows => rows.map(f => f.id === selected.id ? {...f, properties:{...f.properties, demand_lps:e.target.value === '' ? '' : Number(e.target.value)}} : f))}/></>}
              {selected.properties?.hydraulicNodeType === 'R' && <><label className="gis-label">Reservoir hydraulic head (m)</label><input className="gis-input" type="number" step="any" value={String(selected.properties?.reservoir_head_m ?? '')} onChange={e => setFeatures(rows => rows.map(f => f.id === selected.id ? {...f, properties:{...f.properties, reservoir_head_m:e.target.value === '' ? '' : Number(e.target.value)}} : f))}/></>}
              {selected.properties?.hydraulicNodeType === 'T' && <>
                {(['tank_initial_level_m','tank_min_level_m','tank_max_level_m','tank_diameter_m'] as const).map((key,i)=><label className="gis-label" key={key}>{['Initial water level (m)','Minimum water level (m)','Maximum water level (m)','Tank diameter (m)'][i]}<input className="gis-input" type="number" step="any" value={String(selected.properties?.[key] ?? '')} onChange={e => setFeatures(rows => rows.map(f => f.id === selected.id ? {...f, properties:{...f.properties, [key]:e.target.value === '' ? '' : Number(e.target.value)}} : f))}/></label>)}
                <label className="gis-label">Minimum volume (m³)<input className="gis-input" type="number" min="0" step="any" value={String(selected.properties?.tank_min_volume_m3 ?? '0')} onChange={e => setFeatures(rows => rows.map(f => f.id === selected.id ? {...f, properties:{...f.properties, tank_min_volume_m3:e.target.value === '' ? '' : Number(e.target.value)}} : f))}/></label>
              </>}
            </>}
            {selected.type === 'LineString' && <>
              <label className="gis-label">Hydraulic link component</label>
              <select className="gis-input" value={String(selected.properties?.hydraulicLinkType || 'pipe')} onChange={e => setFeatures(rows => rows.map(f => f.id === selected.id ? {...f, properties:{...f.properties, hydraulicLinkType:e.target.value}} : f))}><option value="pipe">Pipe</option><option value="pump">Pump</option><option value="valve">Valve</option></select>
                            <label className="gis-label">Upstream node</label><select className="gis-input" value={String(selected.properties?.from_node_id || '')} onChange={e => setFeatures(rows => connectLineEndpoint(rows, selected.id, e.target.value, 'from'))}><option value="">Select upstream node</option>{features.filter(f => f.type === 'Point' && f.properties?.hydraulicNodeType).map(f => <option key={f.id} value={String(f.properties?.epanetId || f.id)}>{f.name}</option>)}</select>
              <label className="gis-label">Downstream node</label><select className="gis-input" value={String(selected.properties?.to_node_id || '')} onChange={e => setFeatures(rows => connectLineEndpoint(rows, selected.id, e.target.value, 'to'))}><option value="">Select downstream node</option>{features.filter(f => f.type === 'Point' && f.properties?.hydraulicNodeType).map(f => <option key={f.id} value={String(f.properties?.epanetId || f.id)}>{f.name}</option>)}</select>
              {selected.properties?.hydraulicLinkType === 'valve' && <><label className="gis-label">Valve type</label><select className="gis-input" value={String(selected.properties?.valve_type || 'PRV')} onChange={e => setFeatures(rows => rows.map(f => f.id === selected.id ? {...f, properties:{...f.properties, valve_type:e.target.value}} : f))}>{['PRV','PSV','PBV','FCV','TCV','GPV'].map(v => <option key={v}>{v}</option>)}</select>{selected.properties?.valve_type === 'GPV' ? <><label className="gis-label">GPV flow : headloss curve (L/s : m)</label><input className="gis-input" value={String(selected.properties?.valve_curve || '10:5, 20:10, 30:18')} onChange={e => setFeatures(rows => rows.map(f => f.id === selected.id ? {...f, properties:{...f.properties, valve_curve:e.target.value}} : f))}/></> : <><label className="gis-label">Valve setting</label><input className="gis-input" type="number" step="any" value={String(selected.properties?.valve_setting ?? '')} onChange={e => setFeatures(rows => rows.map(f => f.id === selected.id ? {...f, properties:{...f.properties, valve_setting:Number(e.target.value)}} : f))}/></>}</>}
              {selected.properties?.hydraulicLinkType === 'pump' && <><label className="gis-label">Pump design flow (L/s)</label><input className="gis-input" type="number" min="0" step="any" value={String(selected.properties?.pump_flow_lps ?? '')} onChange={e => setFeatures(rows => rows.map(f => f.id === selected.id ? {...f, properties:{...f.properties, pump_flow_lps:e.target.value === '' ? '' : Number(e.target.value), pump_curve:e.target.value === '' ? '' : e.target.value + ':' + String(f.properties?.pump_head_m ?? '')}} : f))}/><label className="gis-label">Pump design head (m)</label><input className="gis-input" type="number" min="0" step="any" value={String(selected.properties?.pump_head_m ?? '')} onChange={e => setFeatures(rows => rows.map(f => f.id === selected.id ? {...f, properties:{...f.properties, pump_head_m:e.target.value === '' ? '' : Number(e.target.value), pump_curve:String(f.properties?.pump_flow_lps ?? '') + ':' + e.target.value}} : f))}/></>}
              <label className="gis-label">Link status</label><select className="gis-input" value={String(selected.properties?.link_status || 'Open')} onChange={e => setFeatures(rows => rows.map(f => f.id === selected.id ? {...f, properties:{...f.properties, link_status:e.target.value}} : f))}><option>Open</option><option>Closed</option><option>CV</option></select>
              <label className="gis-label">Pipe / link material</label><input className="gis-input" value={String(selected.properties?.material || '')} placeholder="e.g. HDPE PE100" onChange={e => setFeatures(rows => rows.map(f => f.id === selected.id ? {...f, properties:{...f.properties, material:e.target.value}} : f))}/>
              <label className="gis-label">Pipe internal diameter (mm)</label><input className="gis-input" type="number" min="1" step="any" value={String(selected.properties?.diameter_mm ?? '')} onChange={e => setFeatures(rows => rows.map(f => f.id === selected.id ? {...f, properties:{...f.properties, diameter_mm:e.target.value === '' ? '' : Number(e.target.value)}} : f))}/>
              <label className="gis-label">Hazen–Williams roughness C</label><input className="gis-input" type="number" min="1" step="any" value={String(selected.properties?.roughness_c ?? '')} onChange={e => setFeatures(rows => rows.map(f => f.id === selected.id ? {...f, properties:{...f.properties, roughness_c:e.target.value === '' ? '' : Number(e.target.value)}} : f))}/>
              <label className="gis-label">Minor loss coefficient K (optional)</label><input className="gis-input" type="number" min="0" step="any" value={String(selected.properties?.minor_loss_k ?? '0')} onChange={e => setFeatures(rows => rows.map(f => f.id === selected.id ? {...f, properties:{...f.properties, minor_loss_k:e.target.value === '' ? '' : Number(e.target.value)}} : f))}/>
            </>}
          </div>}
        </aside>
        <div className="gis-map-wrap">
          <MapContainer center={defaultCenter} zoom={10} scrollWheelZoom style={{height: '100%', minHeight: 440, width: '100%'}}>
            {networkAvailable ? (showSatellite ? <TileLayer attribution='Tiles &copy; Esri' url='https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}' eventHandlers={{tileerror:()=>setNetworkAvailable(false)}}/> : <TileLayer attribution='&copy; OpenStreetMap contributors' url='https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png' eventHandlers={{tileerror:()=>setNetworkAvailable(false)}}/>) : <OfflineEngineeringGrid/>}
            {rasterLayers.map(layer => <ImageOverlay key={layer.id} url={layer.imageDataUrl} bounds={layer.bounds} opacity={0.72} />)}\n            {showQgisWms && serverStatus.projectReady && serverStatus.wmsUrl && selectedWmsLayer && <WMSTileLayer key={selectedWmsLayer} url={serverStatus.wmsUrl} layers={selectedWmsLayer} format="image/png" transparent={true} version="1.3.0" attribution="QGIS Server"/>}
            <MapClick mode={mode} onPoint={addPoint} onLinePoint={addLinePoint} onPolygonPoint={addPolygonPoint}/>
            <RefitMap features={features} rasterLayers={rasterLayers}/>
            {features.filter(feature => !hiddenGisLayers.includes(feature.category)).map(feature => {
              const color = palette[feature.category] || palette.Other;
              if (feature.type === 'Point') {
                const c = feature.coordinates as number[];
                const isTank = feature.properties?.hydraulicNodeType === 'T' || feature.category === 'Tank';
                const result = overlayMetric === 'quality' ? overlayData?.waterQuality?.nodes?.find((item: any) => item.id === feature.properties?.epanetId)
                  : overlayMetric === 'tankLevel' ? overlayData?.tanks?.find((item: any) => item.id === feature.properties?.epanetId)
                  : isTank ? hydraulicSimulation?.tankResults?.find((item: any) => item.id === feature.properties?.epanetId)
                  : overlayData?.nodes?.find((item: any) => item.id === feature.properties?.epanetId);
                const pressureFail = result && !isTank && (result.minPressure < (hydraulicNetwork?.settings?.minPressure ?? 15) || result.maxPressure > (hydraulicNetwork?.settings?.maxPressure ?? 60));
                const resultColor = overlayMetric === 'compliance'
                  ? result ? isTank ? result.assessment === 'FAIL' ? '#c54f45' : '#16866b' : pressureFail ? '#c54f45' : '#16866b' : color
                  : (overlayMetric === 'pressure' && result) ? overlayColor(Number(result.pressure)) : (overlayMetric === 'quality' && result) ? overlayColor(Number(result.current)) : (overlayMetric === 'tankLevel' && result) ? overlayColor(Number(result.level)) : color;
                return <CircleMarker key={feature.id} center={[c[1], c[0]]} radius={7} pathOptions={{color: resultColor, fillColor: resultColor, fillOpacity: 0.9}} eventHandlers={{click: () => setSelectedId(feature.id)}}/>;
              }
              if (feature.type === 'LineString') {
                const result = overlayData?.links?.find((item: any) => item.id === feature.properties?.epanetId);
                const minVelocity = hydraulicNetwork?.settings?.minVelocity ?? 0.3;
                const maxVelocity = hydraulicNetwork?.settings?.maxVelocity ?? 2;
                const metric = overlayMetric === 'flow' ? Math.abs(Number(result?.flow))
                  : overlayMetric === 'velocity' ? Math.abs(Number(result?.velocity))
                  : overlayMetric === 'headloss' ? Math.abs(Number(result?.headloss)) : undefined;
                const applicable = result && (overlayMetric === 'flow' || overlayMetric === 'headloss' || (overlayMetric === 'velocity' && result.kind === 'pipe'));
                const complianceFail = result && result.kind === 'pipe' && (result.maxVelocity > maxVelocity || result.minVelocity < minVelocity);
                const resultColor = overlayMetric === 'compliance'
                  ? result && result.kind === 'pipe' ? complianceFail ? '#c54f45' : '#16866b' : color
                  : applicable ? overlayColor(metric) : color;
                return <Polyline key={feature.id} positions={(feature.coordinates as number[][]).map(c => [c[1], c[0]])} pathOptions={{color: resultColor, weight: 5}} eventHandlers={{click: () => setSelectedId(feature.id)}}/>;
              }
              return <Polygon key={feature.id} positions={(feature.coordinates as number[][][]).map(ring => ring.map(c => [c[1], c[0]] as [number, number])) as L.LatLngExpression[][]} pathOptions={{color, fillOpacity: 0.18}} eventHandlers={{click: () => setSelectedId(feature.id)}}/>;
            })}
            {pendingLine.length > 0 && <Polyline positions={pendingLine.map(c => [c[1], c[0]])} pathOptions={{color: '#e58b2d', dashArray: '6 6'}}/>}
            {pendingPolygon.length > 0 && <Polyline positions={pendingPolygon.map(c => [c[1], c[0]])} pathOptions={{color: '#8b6bc0', dashArray: '6 6'}}/>}
          </MapContainer>
          <div className="gis-map-hint"><LocateFixed size={14}/> {mode === 'select' ? 'Tap a feature to inspect it' : mode === 'point' ? 'Tap map to place a point' : mode === 'line' ? 'Tap map to add pipeline vertices' : 'Tap map to draw boundary vertices'}</div>
        </div>
      </div>
      <div className="gis-status"><span><Waves size={15}/> {message}</span><span>Map CRS: EPSG:4326 · WGS 84 (source and export CRS selectable)</span></div>
      {hydraulicSimulation && <div className="gis-disclaimer"><Waves size={15}/> Hydraulic result overlay: green = within configured screening criteria; red = pressure or velocity criteria exceeded. Select a simulation revision and verify all time-step results before design approval.</div>}
      <div className="gis-disclaimer"><Ruler size={15}/> Length and area are calculated from geographic coordinates using Turf.js. Confirm the project CRS and survey accuracy before using measurements for construction quantities or setting out.</div>
      </>}
    </div>
  );
}
