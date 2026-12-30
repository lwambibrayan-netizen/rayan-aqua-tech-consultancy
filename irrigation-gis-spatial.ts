/**
 * Spatial measurements for AquaGIS GeoJSON field boundaries.
 * Spherical-earth geodesic area/perimeter approximations; CRS must be WGS84
 * longitude/latitude. Projected coordinates are deliberately rejected.
 */
export type GeoPosition=[number,number,...number[]];
export type FieldGeometry={type:'Polygon'|'MultiPolygon';coordinates:any};
export type FieldMeasurement={areaHa:number;perimeterM:number;centroid:[number,number];polygonCount:number;holeCount:number};
const R=6371008.8,rad=(d:number)=>d*Math.PI/180;
function validatePosition(p:any):p is GeoPosition{
 return Array.isArray(p)&&p.length>=2&&Number.isFinite(p[0])&&Number.isFinite(p[1])&&Math.abs(p[0])<=180&&Math.abs(p[1])<=90;
}
function ringMetrics(ring:any):{area:number;perimeter:number;centroid:[number,number]}{
 if(!Array.isArray(ring)||ring.length<4||!ring.every(validatePosition))throw new Error('Field boundary rings require at least four valid WGS84 positions.');
 const pts=ring.map((p:any)=>[rad(p[0]),rad(p[1])] as const);
 const first=pts[0],last=pts[pts.length-1];
 if(Math.abs(first[0]-last[0])>1e-8||Math.abs(first[1]-last[1])>1e-8)throw new Error('Field boundary rings must be closed.');
 let sum=0,perimeter=0,cx=0,cy=0;
 for(let i=0;i<pts.length-1;i++){
  const [lon1,lat1]=pts[i],[lon2,lat2]=pts[i+1];
  const delta=lon2-lon1;
  sum+=delta*(2+Math.sin(lat1)+Math.sin(lat2));
  const a=Math.sin((lat2-lat1)/2)**2+Math.cos(lat1)*Math.cos(lat2)*Math.sin(delta/2)**2;
  perimeter+=2*R*Math.asin(Math.min(1,Math.sqrt(a)));
  cx+=(ring[i][0]+ring[i+1][0])/2;cy+=(ring[i][1]+ring[i+1][1])/2;
 }
 return {area:Math.abs(sum)*R*R/2,perimeter,centroid:[cx/(ring.length-1),cy/(ring.length-1)]};
}
export function measureWgs84FieldGeometry(geometry:FieldGeometry):FieldMeasurement{
 if(!geometry||!['Polygon','MultiPolygon'].includes(geometry.type))throw new Error('A Polygon or MultiPolygon field boundary is required.');
 const polygons=geometry.type==='Polygon'?[geometry.coordinates]:geometry.coordinates;
 if(!Array.isArray(polygons)||!polygons.length)throw new Error('Field geometry contains no polygon rings.');
 let area=0,perimeter=0,holeCount=0,weightedLon=0,weightedLat=0;
 for(const polygon of polygons){
  if(!Array.isArray(polygon)||!polygon.length)throw new Error('Each polygon must contain an exterior ring.');
  const exterior=ringMetrics(polygon[0]);let polygonArea=exterior.area;
  perimeter+=exterior.perimeter;
  for(let i=1;i<polygon.length;i++){const hole=ringMetrics(polygon[i]);polygonArea-=hole.area;perimeter+=hole.perimeter;holeCount++;}
  if(polygonArea<=0)throw new Error('Interior rings must not consume the entire polygon area.');
  area+=polygonArea;weightedLon+=exterior.centroid[0]*polygonArea;weightedLat+=exterior.centroid[1]*polygonArea;
 }
 return {areaHa:area/10000,perimeterM:perimeter,centroid:[weightedLon/area,weightedLat/area],polygonCount:polygons.length,holeCount};
}
export function measureWgs84FieldFeatures(features:any[]):{featuresMeasured:number;totalAreaHa:number;largestFieldAreaHa:number;measurements:Array<{id:string|number;name:string;measurement:FieldMeasurement}>;warnings:string[]}{
 const measurements:Array<{id:string|number;name:string;measurement:FieldMeasurement}>=[];
 const warnings:string[]=[];
 for(let i=0;i<features.length;i++){
  const feature=features[i];
  if(!feature?.geometry||!['Polygon','MultiPolygon'].includes(feature.geometry.type))continue;
  try{measurements.push({id:feature.id??i,name:String(feature.properties?.name??feature.properties?.layerName??'Field boundary '+(i+1)),measurement:measureWgs84FieldGeometry(feature.geometry)});}
  catch(e){warnings.push('Feature '+(i+1)+': '+(e instanceof Error?e.message:'invalid geometry'));}
 }
 return {featuresMeasured:measurements.length,totalAreaHa:measurements.reduce((s,x)=>s+x.measurement.areaHa,0),
  largestFieldAreaHa:Math.max(0,...measurements.map(x=>x.measurement.areaHa)),measurements,warnings};
}
