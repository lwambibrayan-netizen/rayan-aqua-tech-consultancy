import os,sys,json,math,hashlib,urllib.request,uuid,traceback,base64,tempfile,zipfile,shutil,re
from http.server import BaseHTTPRequestHandler,HTTPServer
from urllib.parse import urlparse,parse_qs
os.environ.setdefault("QT_QPA_PLATFORM","offscreen")
os.environ.setdefault("GDAL_DISABLE_READDIR_ON_OPEN","EMPTY_DIR")
if os.name == "nt":
 LIBRARY=os.path.join(sys.prefix,"Library")
 QGIS_PREFIX=os.environ.get("QGIS_PREFIX_PATH",LIBRARY)
 os.environ["GDAL_DATA"]=os.path.join(LIBRARY,"share","gdal")
 os.environ["PROJ_LIB"]=os.path.join(LIBRARY,"share","proj")
 os.environ["PROJ_DATA"]=os.path.join(LIBRARY,"share","proj")
 os.environ["GDAL_DRIVER_PATH"]=os.path.join(LIBRARY,"lib","gdalplugins")
 os.environ["GEOTIFF_CSV"]=os.path.join(LIBRARY,"share","epsg_csv")
 os.environ["QT_PLUGIN_PATH"]=os.pathsep.join([os.path.join(LIBRARY,"qtplugins"),os.path.join(LIBRARY,"plugins")])
 PYTHON_PATHS=[os.path.join(LIBRARY,"python"),os.path.join(LIBRARY,"python","plugins")]
 os.environ["PYTHONPATH"]=os.pathsep.join(PYTHON_PATHS)
 DLL_HANDLES=[]
 for dll_dir in (sys.prefix,os.path.join(LIBRARY,"bin"),os.path.join(LIBRARY,"qtplugins"),os.path.join(LIBRARY,"plugins")):
  if os.path.isdir(dll_dir):
   try: DLL_HANDLES.append(os.add_dll_directory(dll_dir))
   except (AttributeError,OSError): pass
 os.environ["PATH"]=os.pathsep.join([sys.prefix,os.path.join(sys.prefix,"Scripts"),os.path.join(LIBRARY,"bin"),os.environ.get("PATH","")])
 sys.path.extend([path for path in PYTHON_PATHS if os.path.isdir(path)])
else:
 QGIS_PREFIX=os.environ.get("QGIS_PREFIX_PATH","/usr")
 sys.path.extend(["/usr/share/qgis/python","/usr/share/qgis/python/plugins"])
from qgis.core import Qgis,QgsApplication,QgsCoordinateReferenceSystem,QgsCoordinateTransform,QgsPointXY,QgsGeometry,QgsRectangle,QgsProject,QgsDatumTransform
from osgeo import gdal,ogr,osr
import numpy as np
if os.name == "nt":
 DATA_ROOT=os.environ.get("LOCALAPPDATA",os.path.expanduser("~"))
 ROOT=os.path.join(DATA_ROOT,"RayanAqua","GIS","processing")
else:
 ROOT=os.environ.get("RAYANAQUA_GIS_DATA_DIR","/io/data/processing")
os.makedirs(ROOT,exist_ok=True)
QgsApplication.setPrefixPath(QGIS_PREFIX,True)
app=QgsApplication([],False); app.initQgis()
from processing.core.Processing import Processing
Processing.initialize()
gdal.UseExceptions()
def send(h,code,obj):
 raw=json.dumps(obj,allow_nan=False).encode()
 h.send_response(code); h.send_header("Content-Type","application/json"); h.send_header("Content-Length",str(len(raw))); h.end_headers(); h.wfile.write(raw)
def outdir(user,project):
 key=hashlib.sha256((user+"|"+project).encode()).hexdigest()[:32]
 p=os.path.join(ROOT,key); os.makedirs(p,exist_ok=True); return p
def persist_output(folder,operation,payload,fmt="application/json",file_name=None,metadata=None):
 output_id=uuid.uuid4().hex[:16]
 record={"id":output_id,"operation":operation,"created_at":__import__("datetime").datetime.now(__import__("datetime").timezone.utc).isoformat(),"format":fmt,"metadata":metadata or {}}
 if payload is not None: record["data"]=payload
 if file_name: record["file_name"]=os.path.basename(file_name)
 path=os.path.join(folder,"output_"+output_id+".json")
 with open(path,"w",encoding="utf-8") as stream: json.dump(record,stream,separators=(",",":"),allow_nan=False)
 return {"id":output_id,"operation":operation,"format":fmt,"created_at":record["created_at"],"saved":True}
def check_bbox(b):
 w,s,e,n=[float(b[k]) for k in ("west","south","east","north")]
 if not all(map(math.isfinite,[w,s,e,n])) or w>=e or s>=n or w< -180 or e>180 or s< -85 or n>85 or e-w>1.5 or n-s>1.5:
  raise ValueError("Use a valid WGS84 bounding box no larger than 1.5 degrees per side.")
 return w,s,e,n
def tile_url(y,x,res):
 ns=("S" if y<0 else "N")+("%02d"%abs(y))+"_00"
 ew=("W" if x<0 else "E")+("%03d"%abs(x))+"_00"
 tag="COG_10" if res==30 else "COG_30"
 bucket="copernicus-dem-30m" if res==30 else "copernicus-dem-90m"
 stem="Copernicus_DSM_"+tag+"_"+ns+"_"+ew+"_DEM"
 return "https://"+bucket+".s3.amazonaws.com/"+stem+"/"+stem+".tif"
def exists(url):
 try:
  req=urllib.request.Request(url,method="HEAD",headers={"User-Agent":"RayanAqua-PyQGIS/1.0"})
  with urllib.request.urlopen(req,timeout=15) as r:return r.status==200
 except Exception:return False
def utm(lon,lat):
 zone=max(1,min(60,int((lon+180)//6)+1))
 return (32700 if lat<0 else 32600)+zone
def dem_for(b,folder):
 w,s,e,n=check_bbox(b)
 epsg=utm((w+e)/2,(s+n)/2)
 tr=QgsCoordinateTransform(QgsCoordinateReferenceSystem("EPSG:4326"),QgsCoordinateReferenceSystem("EPSG:"+str(epsg)),QgsProject.instance())
 r=tr.transformBoundingBox(QgsRectangle(w,s,e,n))
 dataset_dir=os.path.join(folder,"datasets")
 if os.path.isdir(dataset_dir):
  for name in sorted(os.listdir(dataset_dir)):
   if not name.lower().endswith((".tif",".tiff")):continue
   source_path=os.path.join(dataset_dir,name)
   source=gdal.Open(source_path,gdal.GA_ReadOnly)
   if source is None or not source.GetProjection():continue
   source_gt=source.GetGeoTransform()
   source_srs=osr.SpatialReference(); source_srs.ImportFromWkt(source.GetProjection())
   unit_factor=source_srs.GetLinearUnits() if source_srs.IsProjected() else 111000
   source_resolution=max(1.0,min(90.0,min(abs(source_gt[1]),abs(source_gt[5]))*unit_factor))
   local_path=os.path.join(folder,"dem_local_"+uuid.uuid4().hex+".tif")
   local=gdal.Warp(local_path,source,dstSRS="EPSG:"+str(epsg),outputBounds=(r.xMinimum(),r.yMinimum(),r.xMaximum(),r.yMaximum()),outputBoundsSRS="EPSG:"+str(epsg),xRes=source_resolution,yRes=source_resolution,resampleAlg="bilinear",outputType=gdal.GDT_Float32,dstNodata=-9999,multithread=True)
   source=None
   if local is not None and local.RasterXSize>=2 and local.RasterYSize>=2:
    band=local.GetRasterBand(1); values=band.ReadAsArray(); nodata=band.GetNoDataValue()
    valid=np.isfinite(values)
    if nodata is not None:valid &= values!=nodata
    valid_count=int(valid.sum())
    local=None
    if valid_count>=4:return local_path,source_resolution,epsg
   else:local=None
   if os.path.exists(local_path):os.remove(local_path)
 tiles=[(y,x) for y in range(math.floor(s),math.floor(n)+1) for x in range(math.floor(w),math.floor(e)+1)]
 if len(tiles)>9:raise ValueError("Split this analysis into smaller terrain areas.")
 sources=[]; res=30
 for y,x in tiles:
  u=tile_url(y,x,30)
  if not exists(u):
   u=tile_url(y,x,90); res=90
   if not exists(u):raise RuntimeError("No public Copernicus DEM tile for "+str((y,x))+". Upload a local GeoTIFF DEM for this area.")
  sources.append("/vsicurl/"+u)
 vrtpath="/vsimem/ra_"+uuid.uuid4().hex+".vrt"; vrt=gdal.BuildVRT(vrtpath,sources)
 if vrt is None:raise RuntimeError("GDAL could not read the Copernicus DEM tiles.")
 path=os.path.join(folder,"dem_"+uuid.uuid4().hex+".tif")
 ds=gdal.Warp(path,vrt,dstSRS="EPSG:"+str(epsg),outputBounds=(r.xMinimum(),r.yMinimum(),r.xMaximum(),r.yMaximum()),outputBoundsSRS="EPSG:"+str(epsg),xRes=res,yRes=res,resampleAlg="bilinear",outputType=gdal.GDT_Float32,dstNodata=-9999,multithread=True)
 vrt=None; gdal.Unlink(vrtpath)
 if ds is None or ds.RasterXSize<2 or ds.RasterYSize<2:raise RuntimeError("DEM clipping and UTM reprojection failed.")
 ds=None
 return path,res,epsg
def sample(ds,x,y):
 gt=ds.GetGeoTransform(); col=int((x-gt[0])/gt[1]); row=int((y-gt[3])/gt[5])
 if col<0 or row<0 or col>=ds.RasterXSize or row>=ds.RasterYSize:return None
 a=ds.GetRasterBand(1).ReadAsArray(col,row,1,1)
 if a is None:return None
 z=float(a[0,0]); return z if math.isfinite(z) and z>-9990 else None
def terrain_grid(path,max_dimension=64,epsg=None):
 if not isinstance(max_dimension,int) or max_dimension<16 or max_dimension>96:raise ValueError("Terrain grid maxDimension must be an integer from 16 to 96.")
 source=gdal.Open(path)
 if source is None:raise RuntimeError("Terrain DEM could not be opened for CAD surface export.")
 width,height=source.RasterXSize,source.RasterYSize
 scale=max(1.0,max(width,height)/max_dimension)
 out_width=max(2,min(max_dimension,int(round(width/scale))))
 out_height=max(2,min(max_dimension,int(round(height/scale))))
 sampled=gdal.Warp("",source,format="MEM",width=out_width,height=out_height,resampleAlg="bilinear",outputType=gdal.GDT_Float32,dstNodata=-9999)
 if sampled is None:raise RuntimeError("GDAL could not resample the terrain DEM for CAD.")
 band=sampled.GetRasterBand(1); values=band.ReadAsArray().astype("float64"); nodata=band.GetNoDataValue()
 valid=np.isfinite(values)
 if nodata is not None:valid &= values!=nodata
 values=np.where(valid,values,np.nan)[::-1,:]
 gt=sampled.GetGeoTransform()
 if gt[1]<=0 or gt[5]>=0:raise RuntimeError("Terrain grid requires a north-up projected DEM with positive X and negative Y pixel spacing.")
 elevations=[None if not math.isfinite(float(v)) else round(float(v),3) for v in values.reshape(-1)]
 if sum(v is not None for v in elevations)<4:raise RuntimeError("Terrain DEM has fewer than four valid elevation samples.")
 grid={"width":out_width,"height":out_height,"originX":round(float(gt[0]+gt[1]*0.5),3),"originY":round(float(gt[3]+gt[5]*(out_height-0.5)),3),"cellSizeX":round(float(gt[1]),3),"cellSizeY":round(float(-gt[5]),3),"elevationsM":elevations,"crs":"EPSG:"+str(epsg),"verticalDatum":"EGM2008 (Copernicus DEM)"}
 sampled=None; source=None
 if not epsg:raise RuntimeError("Terrain grid export requires a verified projected DEM EPSG code.")
 return grid
def profile(ds,coords,spacing):
 if not isinstance(coords,list) or len(coords)<2 or len(coords)>20000:raise ValueError("Each route needs at least two coordinate vertices.")
 if spacing<5 or spacing>500:raise ValueError("Profile spacing must be between 5 m and 500 m.")
 target=QgsCoordinateReferenceSystem(); target.createFromWkt(ds.GetProjection())
 tr=QgsCoordinateTransform(QgsCoordinateReferenceSystem("EPSG:4326"),target,QgsProject.instance())
 points=[]
 for pair in coords:
  lon,lat=float(pair[0]),float(pair[1])
  if not math.isfinite(lon+lat) or abs(lon)>180 or abs(lat)>85:raise ValueError("Invalid route coordinate.")
  points.append(tr.transform(QgsPointXY(lon,lat)))
 geom=QgsGeometry.fromPolylineXY(points); length=geom.length()
 if length<=0:raise ValueError("Pipeline route has zero length.")
 distances=list(np.arange(0,length,spacing))
 if not distances or length-distances[-1]>.01:distances.append(length)
 rows=[]
 for d in distances:
  p=geom.interpolate(float(d)).asPoint(); z=sample(ds,p.x(),p.y())
  rows.append({"chainage_m":round(float(d),2),"elevation_m":None if z is None else round(z,2)})
 valid=[r["elevation_m"] for r in rows if r["elevation_m"] is not None]
 if len(valid)<2:raise RuntimeError("Insufficient valid DEM samples along the route.")
 up=down=0.0; grades=[]
 for a,b in zip(rows,rows[1:]):
  if a["elevation_m"] is None or b["elevation_m"] is None:continue
  dz=b["elevation_m"]-a["elevation_m"]; up+=max(0,dz); down+=max(0,-dz)
  dx=b["chainage_m"]-a["chainage_m"]
  if dx:grades.append(dz/dx*100)
 return {"length_m":round(length,2),"sample_spacing_m":spacing,"sample_count":len(rows),"valid_sample_count":len(valid),
 "minimum_elevation_m":round(min(valid),2),"maximum_elevation_m":round(max(valid),2),
 "start_elevation_m":rows[0]["elevation_m"],"end_elevation_m":rows[-1]["elevation_m"],
 "net_elevation_change_m":round(valid[-1]-valid[0],2),"total_ascent_m":round(up,2),"total_descent_m":round(down,2),
 "maximum_uphill_grade_percent":round(max([g for g in grades if g>0],default=0),2),
 "maximum_downhill_grade_percent":round(min([g for g in grades if g<0],default=0),2),"profile":rows}
def contour_geojson(path,interval,res):
 if interval<=0 or interval>100:raise ValueError("Contour interval must be between 0 and 100 metres.")
 dem=gdal.Open(path); mem=ogr.GetDriverByName("Memory").CreateDataSource("contours")
 src=osr.SpatialReference(); src.ImportFromWkt(dem.GetProjection())
 layer=mem.CreateLayer("contours",src,ogr.wkbLineString)
 layer.CreateField(ogr.FieldDefn("ID",ogr.OFTInteger)); layer.CreateField(ogr.FieldDefn("ELEV_M",ogr.OFTReal))
 gdal.ContourGenerate(dem.GetRasterBand(1),float(interval),0.0,[],0,-9999,layer,0,1)
 dst=osr.SpatialReference(); dst.ImportFromEPSG(4326); ct=osr.CoordinateTransformation(src,dst)
 features=[]; layer.ResetReading()
 while True:
  f=layer.GetNextFeature()
  if f is None:break
  g=f.GetGeometryRef().Clone(); g.Transform(ct); z=float(f.GetField("ELEV_M"))
  features.append({"type":"Feature","id":int(f.GetField("ID")),"geometry":json.loads(g.ExportToJson()),
   "properties":{"name":"Contour "+str(z)+" m","category":"Contour","contour_elevation_m":z,"elevation_source":"Copernicus DEM GLO-"+str(res)}})
 mem=None; dem=None
 return {"type":"FeatureCollection","features":features}
def slope_stats(path):
 dem=gdal.Open(path); target=os.path.join(os.path.dirname(path),"slope_"+uuid.uuid4().hex+".tif")
 ds=gdal.DEMProcessing(target,dem,"slope",computeEdges=True,slopeFormat="degree")
 if ds is None:raise RuntimeError("GDAL slope calculation failed.")
 band=ds.GetRasterBand(1); a=band.ReadAsArray().astype("float64"); nd=band.GetNoDataValue()
 valid=np.isfinite(a)
 if nd is not None:valid &= a!=nd
 v=a[valid]
 if not v.size:raise RuntimeError("No valid slope cells.")
 pct=lambda mask:round(float(np.mean(mask)*100),2)
 result={"cell_count":int(v.size),"minimum_slope_degrees":round(float(v.min()),2),"maximum_slope_degrees":round(float(v.max()),2),"mean_slope_degrees":round(float(v.mean()),2),
 "slope_classes_percent":{"0_to_2":pct((v>=0)&(v<2)),"2_to_5":pct((v>=2)&(v<5)),"5_to_10":pct((v>=5)&(v<10)),"10_to_20":pct((v>=10)&(v<20)),"above_20":pct(v>=20)}}
 ds=None; dem=None
 result["raster_file"]=os.path.basename(target)
 ds=None; dem=None
 return result

def least_cost_route(body,folder):
 start=body.get("start"); end=body.get("end")
 if not isinstance(start,list) or len(start)<2 or not isinstance(end,list) or len(end)<2: raise ValueError("Provide start and end as [longitude, latitude].")
 sx,sy=float(start[0]),float(start[1]); ex,ey=float(end[0]),float(end[1])
 if not all(map(math.isfinite,[sx,sy,ex,ey])) or max(abs(sx),abs(ex))>180 or max(abs(sy),abs(ey))>85: raise ValueError("Invalid route start or end coordinate.")
 if math.hypot((ex-sx)*111320*math.cos(math.radians((sy+ey)/2)),(ey-sy)*111320)<1: raise ValueError("Choose start and end points at least 1 m apart.")
 pad=max(0.003,math.hypot(ex-sx,ey-sy)*0.25)
 bb={"west":min(sx,ex)-pad,"south":min(sy,ey)-pad,"east":max(sx,ex)+pad,"north":max(sy,ey)+pad}
 dem,res,epsg=dem_for(bb,folder); src=gdal.Open(dem); band=src.GetRasterBand(1); arr=band.ReadAsArray().astype("float64")
 nd=band.GetNoDataValue(); valid=np.isfinite(arr)
 if nd is not None: valid &= arr!=nd
 gt=src.GetGeoTransform()
 wgs=osr.SpatialReference(); wgs.ImportFromEPSG(4326)
 target=osr.SpatialReference(); target.ImportFromEPSG(int(epsg))
 to_dem=osr.CoordinateTransformation(wgs,target); to_wgs=osr.CoordinateTransformation(target,wgs)
 def rc(lon,lat):
  x,y,_=to_dem.TransformPoint(lon,lat)
  return int((y-gt[3])/gt[5]),int((x-gt[0])/gt[1])
 sr,sc=rc(sx,sy); tr,tc=rc(ex,ey)
 rows,cols=arr.shape
 if not(0<=sr<rows and 0<=sc<cols and 0<=tr<rows and 0<=tc<cols): raise ValueError("Route endpoints fall outside the downloaded DEM coverage.")
 grid_n=max(41,min(201,int(body.get("gridSize",121))))
 rlo=max(0,min(sr,tr)-max(8,int(abs(tr-sr)*0.25))); rhi=min(rows-1,max(sr,tr)+max(8,int(abs(tr-sr)*0.25)))
 clo=max(0,min(sc,tc)-max(8,int(abs(tc-sc)*0.25))); chi=min(cols-1,max(sc,tc)+max(8,int(abs(tc-sc)*0.25)))
 rr=np.unique(np.rint(np.linspace(rlo,rhi,min(grid_n,max(2,rhi-rlo+1)))).astype(int))
 cc=np.unique(np.rint(np.linspace(clo,chi,min(grid_n,max(2,chi-clo+1)))).astype(int))
 if len(rr)<2 or len(cc)<2: raise ValueError("DEM coverage is too small for route analysis.")
 sidx=(int(np.argmin(abs(rr-sr))),int(np.argmin(abs(cc-sc))))
 tidx=(int(np.argmin(abs(rr-tr))),int(np.argmin(abs(cc-tc))))
 elev=arr[np.ix_(rr,cc)]; ok=valid[np.ix_(rr,cc)]
 if not ok[sidx] or not ok[tidx]: raise ValueError("A route endpoint has no valid DEM elevation.")
 obs=[]
 for f in body.get("obstacles",[]) if isinstance(body.get("obstacles",[]),list) else []:
  geom=f.get("geometry",f) if isinstance(f,dict) else None
  if geom and geom.get("type")=="Polygon":
   g=ogr.CreateGeometryFromJson(json.dumps(geom))
   if g: obs.append(g)
 if obs:
  for i,r in enumerate(rr):
   for j,c in enumerate(cc):
    if (i,j)==sidx or (i,j)==tidx: continue
    x=gt[0]+(c+0.5)*gt[1]; y=gt[3]+(r+0.5)*gt[5]
    lon,lat,_=to_wgs.TransformPoint(x,y); pt=ogr.Geometry(ogr.wkbPoint); pt.AddPoint(lon,lat)
    if any(g.Contains(pt) for g in obs): ok[i,j]=False
 weight=float(body.get("slopeWeight",8))
 if not math.isfinite(weight) or weight<0 or weight>1000: raise ValueError("Slope weight must be from 0 to 1000.")
 import heapq
 dist={sidx:0.0}; prev={}; heap=[(0.0,sidx)]; dirs=[(-1,-1),(-1,0),(-1,1),(0,-1),(0,1),(1,-1),(1,0),(1,1)]
 while heap:
  cost,u=heapq.heappop(heap)
  if cost!=dist.get(u): continue
  if u==tidx: break
  i,j=u
  for di,dj in dirs:
   ni,nj=i+di,j+dj
   if ni<0 or nj<0 or ni>=len(rr) or nj>=len(cc) or not ok[ni,nj]: continue
   dz=abs(float(elev[ni,nj]-elev[i,j])); dx=abs(float(gt[1])*(cc[nj]-cc[j])); dy=abs(float(gt[5])*(rr[ni]-rr[i]))
   horizontal=math.hypot(dx,dy)
   if horizontal<=0: continue
   nc=cost+horizontal*(1+weight*dz/horizontal); v=(ni,nj)
   if nc<dist.get(v,float("inf")): dist[v]=nc; prev[v]=u; heapq.heappush(heap,(nc,v))
 if tidx not in dist: raise ValueError("No route found through valid DEM cells; widen the corridor or review obstacles.")
 path=[tidx]
 while path[-1]!=sidx:path.append(prev[path[-1]])
 path.reverse(); coords=[]; length=0.0; ascent=0.0; max_grade=0.0
 for k,(i,j) in enumerate(path):
  x=gt[0]+(cc[j]+0.5)*gt[1]; y=gt[3]+(rr[i]+0.5)*gt[5]
  lon,lat,_=to_wgs.TransformPoint(x,y); coords.append([round(lon,7),round(lat,7)])
  if k:
   pi,pj=path[k-1]; d=math.hypot(float(gt[1])*(cc[j]-cc[pj]),float(gt[5])*(rr[i]-rr[pi]))
   dz=float(elev[i,j]-elev[pi,pj]); length+=d; ascent+=max(0,dz); max_grade=max(max_grade,abs(dz)/max(d,1e-9)*100)
 coords[0]=[sx,sy]; coords[-1]=[ex,ey]
 return {"coordinates":coords,"length_m":round(length,2),"terrain_cost":round(dist[tidx],2),"total_ascent_m":round(ascent,2),"max_slope_percent":round(max_grade,2),"dem_source":"Copernicus DEM GLO-"+str(res),"dem_resolution_m":res,"grid_rows":len(rr),"grid_columns":len(cc),"routing_method":"PyQGIS/GDAL DEM Dijkstra","slope_weight":weight}

class Handler(BaseHTTPRequestHandler):
 def log_message(self,fmt,*args):print("PYQGIS "+(fmt%args),flush=True)
 def do_GET(self):
  path=urlparse(self.path).path
  if path=="/terrain/outputs" or path.startswith("/terrain/outputs/"):
   if self.headers.get("Authorization","")!="Bearer "+os.environ.get("PYQGIS_API_KEY",""):return send(self,401,{"error":"Unauthorized"})
   q=parse_qs(urlparse(self.path).query); user=q.get("userId",[""])[0]; project=q.get("projectId",[""])[0]
   if not user or not project:return send(self,400,{"error":"Authenticated user and project IDs are required."})
   folder=outdir(user,project)
   if path=="/terrain/outputs":
    outputs=[]
    for name in os.listdir(folder):
     if not name.startswith("output_") or not name.endswith(".json"):continue
     try:
      with open(os.path.join(folder,name),encoding="utf-8") as stream:item=json.load(stream)
      outputs.append({k:item.get(k) for k in ("id","operation","created_at","format","metadata")})
     except Exception:continue
    outputs.sort(key=lambda x:x.get("created_at",""),reverse=True)
    return send(self,200,{"outputs":outputs})
   output_id=path.rsplit("/",1)[-1]
   if len(output_id)!=16 or any(c not in "0123456789abcdef" for c in output_id):return send(self,400,{"error":"Invalid terrain output ID."})
   manifest=os.path.join(folder,"output_"+output_id+".json")
   if not os.path.isfile(manifest):return send(self,404,{"error":"Terrain output not found in this project."})
   with open(manifest,encoding="utf-8") as stream:item=json.load(stream)
   if item.get("file_name"):
    file_path=os.path.realpath(os.path.join(folder,item["file_name"]))
    if not file_path.startswith(os.path.realpath(folder)+os.sep) or not os.path.isfile(file_path):return send(self,404,{"error":"Saved terrain raster is missing."})
    raw=open(file_path,"rb").read(); self.send_response(200); self.send_header("Content-Type","image/tiff"); self.send_header("Content-Disposition",'attachment; filename="'+os.path.basename(file_path)+'"'); self.send_header("Content-Length",str(len(raw))); self.end_headers(); self.wfile.write(raw); return
   raw=json.dumps(item,allow_nan=False).encode(); self.send_response(200); self.send_header("Content-Type","application/json"); self.send_header("Content-Disposition",'attachment; filename="rayanaqua-'+item.get("operation","terrain")+'-'+output_id+'.json"'); self.send_header("Content-Length",str(len(raw))); self.end_headers(); self.wfile.write(raw); return
  elif path=="/health":
   send(self,200,{"status":"ok","qgisVersion":Qgis.QGIS_VERSION,"gdalVersion":gdal.VersionInfo("--version"),"service":"RayanAqua PyQGIS Processing API","qgis_version":"QGIS","processing_initialized":True,"dem_source":"Copernicus DEM GLO-30 with GLO-90 fallback"})
  elif path=="/dem/check":
   q=parse_qs(urlparse(self.path).query)
   lat=float(q.get("lat",["-3.4"])[0]); lon=float(q.get("lon",["38.5"])[0])
   if not math.isfinite(lat+lon) or abs(lat)>85 or abs(lon)>180: raise ValueError("Provide a valid latitude and longitude.")
   y=math.floor(lat); x=math.floor(lon)
   u30=tile_url(y,x,30); u90=tile_url(y,x,90)
   a30=exists(u30); a90=exists(u90)
   check={"tile":str(y)+","+str(x),"location":{"latitude":lat,"longitude":lon},"copernicus_glo30_available":a30,"copernicus_glo90_available":a90,"recommended_resolution_m":30 if a30 else 90 if a90 else None,"status":"available" if a30 or a90 else "no_public_tile"}
   print("COPERNICUS_TILE_CHECK "+json.dumps(check),flush=True)
   send(self,200,check)
  elif path=="/algorithms":
   ids=[a.id() for a in QgsApplication.processingRegistry().algorithms()]
   send(self,200,{"count":len(ids),"algorithms":ids[:250]})
  elif path=="/selftest":
   folder=outdir("rayan-aqua-self-test","voi-terrain")
   bb={"west":38.50,"south":-3.40,"east":38.51,"north":-3.39}
   dem,res,epsg=dem_for(bb,folder)
   contour_result=contour_geojson(dem,10,res)
   slope_result=slope_stats(dem)
   ds=gdal.Open(dem)
   profile_result=profile(ds,[[38.501,-3.399],[38.509,-3.391]],30)
   ds=None
   cad_grid=terrain_grid(dem,32,epsg); grid_count=len(cad_grid["elevationsM"])
   if grid_count!=cad_grid["width"]*cad_grid["height"] or cad_grid["cellSizeX"]<=0 or cad_grid["cellSizeY"]<=0:raise RuntimeError("CAD terrain-grid self-test failed its dimensions or cell-size checks.")
   if sum(value is not None for value in cad_grid["elevationsM"])<4:raise RuntimeError("CAD terrain-grid self-test found insufficient valid elevation samples.")
   with tempfile.TemporaryDirectory(prefix="gis-io-selftest-",dir=folder) as io_dir:
    wgs=osr.SpatialReference(); wgs.ImportFromEPSG(4326); wgs.SetAxisMappingStrategy(osr.OAMS_TRADITIONAL_GIS_ORDER)
    gpkg_path=os.path.join(io_dir,"sample.gpkg")
    gpkg_ds=ogr.GetDriverByName("GPKG").CreateDataSource(gpkg_path)
    gpkg_layer=gpkg_ds.CreateLayer("survey_points",wgs,ogr.wkbPoint)
    gpkg_layer.CreateField(ogr.FieldDefn("asset_name",ogr.OFTString)); gpkg_layer.CreateField(ogr.FieldDefn("diameter_mm",ogr.OFTInteger))
    gpkg_feature=ogr.Feature(gpkg_layer.GetLayerDefn()); gpkg_feature.SetField("asset_name","Intake"); gpkg_feature.SetField("diameter_mm",200)
    gpkg_geometry=ogr.Geometry(ogr.wkbPoint); gpkg_geometry.AddPoint_2D(38.5,-3.4); gpkg_geometry.AssignSpatialReference(wgs); gpkg_feature.SetGeometry(gpkg_geometry); gpkg_layer.CreateFeature(gpkg_feature)
    gpkg_feature=None; gpkg_ds=None
    gpkg_check=ogr.Open(gpkg_path,0)
    gpkg_count=gpkg_check.GetLayerByName("survey_points").GetFeatureCount() if gpkg_check else 0
    gpkg_check=None
    if gpkg_count!=1: raise RuntimeError("GIS GeoPackage round-trip self-test failed.")
    shp_path=os.path.join(io_dir,"roads.shp")
    shp_ds=ogr.GetDriverByName("ESRI Shapefile").CreateDataSource(shp_path)
    shp_layer=shp_ds.CreateLayer("roads",wgs,ogr.wkbLineString); shp_layer.CreateField(ogr.FieldDefn("road_name",ogr.OFTString))
    shp_feature=ogr.Feature(shp_layer.GetLayerDefn()); shp_feature.SetField("road_name","Access road")
    shp_geometry=ogr.Geometry(ogr.wkbLineString); shp_geometry.AddPoint_2D(38.5,-3.4); shp_geometry.AddPoint_2D(38.501,-3.401); shp_geometry.AssignSpatialReference(wgs); shp_feature.SetGeometry(shp_geometry); shp_layer.CreateFeature(shp_feature)
    shp_feature=None; shp_ds=None
    shp_files=[name for name in os.listdir(io_dir) if name.lower().startswith("roads.")]
    sidecars={os.path.splitext(name)[1].lower() for name in shp_files}
    if not {".shp",".shx",".dbf",".prj"}.issubset(sidecars): raise RuntimeError("GIS Shapefile export omitted required sidecars.")
    shp_zip=os.path.join(io_dir,"roads.zip")
    with zipfile.ZipFile(shp_zip,"w",zipfile.ZIP_DEFLATED) as archive:
     for name in shp_files: archive.write(os.path.join(io_dir,name),name)
    shp_extract=os.path.join(io_dir,"shp-extract"); os.makedirs(shp_extract)
    with zipfile.ZipFile(shp_zip) as archive: archive.extractall(shp_extract)
    shp_check=ogr.Open(os.path.join(shp_extract,"roads.shp"),0)
    shp_count=shp_check.GetLayer().GetFeatureCount() if shp_check else 0
    shp_check=None
    if shp_count!=1: raise RuntimeError("GIS Shapefile ZIP round-trip self-test failed.")
    tif_path=os.path.join(io_dir,"sample.tif")
    tif_driver=gdal.GetDriverByName("GTiff"); tif_ds=tif_driver.Create(tif_path,4,4,1,gdal.GDT_Float32)
    tif_ds.SetGeoTransform((38.5,0.0001,0,-3.39,0,-0.0001)); tif_ds.SetProjection(wgs.ExportToWkt())
    tif_ds.GetRasterBand(1).WriteArray(np.arange(16,dtype=np.float32).reshape((4,4))); tif_ds=None
    tif_check=gdal.Open(tif_path,gdal.GA_ReadOnly)
    tif_warp=gdal.Warp("",tif_check,format="MEM",dstSRS="EPSG:4326",outputBounds=(38.5,-3.3904,38.5004,-3.39),width=16,height=16,resampleAlg="bilinear")
    if tif_warp is None: raise RuntimeError("GIS GeoTIFF reprojection self-test failed.")
    tif_preview=os.path.join(io_dir,"sample.png"); tif_stats=tif_warp.GetRasterBand(1).ComputeRasterMinMax(0)
    gdal.Translate(tif_preview,tif_warp,format="PNG",bandList=[1],scaleParams=[[tif_stats[0],tif_stats[1] if tif_stats[1]>tif_stats[0] else tif_stats[0]+1,0,255]])
    tif_warp=None; tif_check=None
    if not os.path.isfile(tif_preview): raise RuntimeError("GIS GeoTIFF preview self-test failed.")
    arc1960=osr.SpatialReference()
    if arc1960.ImportFromEPSG(21037)!=0: raise RuntimeError("Arc 1960 / UTM 37S CRS is unavailable in PROJ.")
    arc1960.SetAxisMappingStrategy(osr.OAMS_TRADITIONAL_GIS_ORDER)
    test_point=ogr.Geometry(ogr.wkbPoint); test_point.AddPoint_2D(38.5,-3.4); test_point.AssignSpatialReference(wgs)
    if test_point.TransformTo(arc1960)!=0 or not (100000<test_point.GetX()<900000 and 0<test_point.GetY()<10000000): raise RuntimeError("Arc 1960 / UTM 37S coordinate transform self-test failed.")
    gis_io={"status":"passed","geopackage_features":gpkg_count,"shapefile_zip_features":shp_count,"geotiff_preview":"passed","arc1960_utm_37s_transform":"passed"}
   report={"status":"passed","dem_source":"Copernicus DEM GLO-"+str(res),"resolution_m":res,"crs":"EPSG:"+str(epsg),"contour_features":len(contour_result["features"]),"slope_mean_degrees":slope_result["mean_slope_degrees"],"profile_sample_count":profile_result["sample_count"],"profile_valid_samples":profile_result["valid_sample_count"],"profile_min_elevation_m":profile_result["minimum_elevation_m"],"profile_max_elevation_m":profile_result["maximum_elevation_m"],"cad_grid_width":cad_grid["width"],"cad_grid_height":cad_grid["height"],"cad_grid_valid_samples":sum(value is not None for value in cad_grid["elevationsM"]),"cad_grid_crs":"EPSG:"+str(epsg),"cad_grid_vertical_datum":cad_grid["verticalDatum"],"gis_io":gis_io}
   print("PYQGIS_SELF_TEST "+json.dumps(report),flush=True)
   send(self,200,report)
  else:send(self,404,{"error":"Not found"})
 def do_POST(self):
  if self.headers.get("Authorization","")!="Bearer "+os.environ.get("PYQGIS_API_KEY",""):return send(self,401,{"error":"Unauthorized"})
  try:
   size=int(self.headers.get("Content-Length","0"))
   if size<1 or size>10000000:return send(self,413,{"error":"Request body must be 1 byte to 10 MB."})
   b=json.loads(self.rfile.read(size)); user=str(b.get("userId","")); project=str(b.get("projectId",""))
   if not user or not project:return send(self,400,{"error":"Authenticated user and project IDs are required."})
   folder=outdir(user,project); op=urlparse(self.path).path.rstrip("/")
   if op=="/terrain/status":
    lat=float(b.get("lat")); lon=float(b.get("lon"))
    if not math.isfinite(lat+lon) or abs(lat)>85 or abs(lon)>180:raise ValueError("Provide a valid latitude and longitude.")
    available=None
    dataset_dir=os.path.join(folder,"datasets")
    if os.path.isdir(dataset_dir):
     for name in sorted(os.listdir(dataset_dir)):
      if not name.lower().endswith((".tif",".tiff")):continue
      source=gdal.Open(os.path.join(dataset_dir,name),gdal.GA_ReadOnly)
      if source is None or not source.GetProjection():continue
      preview=gdal.Warp("",source,format="MEM",dstSRS="EPSG:4326",outputBounds=(lon-0.0001,lat-0.0001,lon+0.0001,lat+0.0001),width=2,height=2,resampleAlg="near")
      source=None
      if preview is not None:
       values=preview.GetRasterBand(1).ReadAsArray(); nodata=preview.GetRasterBand(1).GetNoDataValue()
       valid=np.isfinite(values)
       if nodata is not None:valid &= values!=nodata
       if int(valid.sum())>0:available={"available":True,"source":name,"status":"local_dem_available","message":"A local GeoTIFF DEM covers this location."}; preview=None; break
       preview=None
    if available is None:available={"available":False,"source":None,"status":"local_dem_required","message":"Import a local GeoTIFF DEM covering this location to run terrain analysis offline."}
    send(self,200,available)
   elif op.endswith("/terrain/grid"):
    w,s,e,n=check_bbox(b.get("bbox",{})); bb={"west":w,"south":s,"east":e,"north":n}
    dem,res,epsg=dem_for(bb,folder); grid=terrain_grid(dem,int(b.get("maxDimension",64)),epsg)
    payload={"grid":grid,"dem":{"source":"Copernicus DEM GLO-"+str(res),"resolution_m":res,"type":"Digital Surface Model","crs":"EPSG:"+str(epsg),"bbox":bb}}
    output=persist_output(folder,"terrain-grid",payload,metadata={"crs":grid["crs"],"width":grid["width"],"height":grid["height"]})
    send(self,200,{**payload,"output":output})
   elif op.endswith("/terrain/least-cost"):
    result=least_cost_route(b,folder); dem={"source":result["dem_source"],"resolution_m":result["dem_resolution_m"]}
    output=persist_output(folder,"least-cost",{"route":result,"dem":dem})
    send(self,200,{"route":result,"dem":dem,"output":output})
   elif op in ("/terrain/profile","/terrain/compare"):
    routes=b.get("routes")
    if not isinstance(routes,list) or not routes or len(routes)>20:raise ValueError("Provide 1 to 20 pipeline routes.")
    pts=[p for r in routes for p in r.get("coordinates",[]) if isinstance(p,list) and len(p)>=2]
    if len(pts)<2:raise ValueError("At least two route vertices are required.")
    xs=[float(p[0]) for p in pts]; ys=[float(p[1]) for p in pts]; pad=max(.002,float(b.get("bufferDegrees",.003)))
    bb={"west":min(xs)-pad,"south":min(ys)-pad,"east":max(xs)+pad,"north":max(ys)+pad}
    dem,res,epsg=dem_for(bb,folder); ds=gdal.Open(dem); results=[]
    for r in routes:results.append({"id":str(r.get("id","")),"name":str(r.get("name","Pipeline")),"profile_result":profile(ds,r.get("coordinates",[]),float(b.get("spacingM",30)))})
    ds=None
    if op.endswith("compare"):
     results.sort(key=lambda r:(r["profile_result"]["length_m"],r["profile_result"]["total_ascent_m"]))
     for i,r in enumerate(results):r["rank"]=i+1
    payload={"dem":{"source":"Copernicus DEM GLO-"+str(res),"resolution_m":res,"type":"Digital Surface Model","crs":"EPSG:"+str(epsg),"bbox":bb},"routes":results,"comparison":op.endswith("compare")}
    output=persist_output(folder,"compare" if op.endswith("compare") else "profile",payload)
    payload["output"]=output
    send(self,200,payload)
   elif op in ("/terrain/contours","/terrain/slope","/terrain/analyze"):
    w,s,e,n=check_bbox(b.get("bbox",{})); bb={"west":w,"south":s,"east":e,"north":n}
    dem,res,epsg=dem_for(bb,folder)
    result={"dem":{"source":"Copernicus DEM GLO-"+str(res),"resolution_m":res,"type":"Digital Surface Model","crs":"EPSG:"+str(epsg),"bbox":bb}}
    if op in ("/terrain/contours","/terrain/analyze"):result["contours"]=contour_geojson(dem,float(b.get("contourIntervalM",5)),res)
    raster_output=None
    if op in ("/terrain/slope","/terrain/analyze"):
     result["slope"]=slope_stats(dem)
     raster_file=result["slope"].get("raster_file")
     if raster_file:raster_output=persist_output(folder,"slope-raster",None,"image/tiff",raster_file,result["slope"])
    output=persist_output(folder,op.rsplit("/",1)[-1],result)
    result["output"]=output
    if raster_output:result["raster_output"]=raster_output
    send(self,200,result)
   elif op == "/gis/import":
    filename=os.path.basename(str(b.get("fileName","upload"))).strip()
    raw_value=str(b.get("fileBase64","")); upload_id=str(b.get("uploadId","")); chunk_index=int(b.get("chunkIndex",0)); total_chunks=int(b.get("totalChunks",1))
    if not filename or len(raw_value)>2200000: raise ValueError("GIS upload chunk is empty or exceeds its 1.5 MB chunk limit.")
    if total_chunks<1 or total_chunks>40 or chunk_index<0 or chunk_index>=total_chunks or not re.fullmatch(r"[a-f0-9]{32}",upload_id): raise ValueError("GIS upload session metadata is invalid.")
    try: raw=base64.b64decode(raw_value,validate=True)
    except Exception: raise ValueError("The GIS file upload chunk is not valid base64 data.")
    if not raw or len(raw)>1600000: raise ValueError("GIS upload chunks are limited to 1.5 MB.")
    upload_dir=os.path.join(folder,"upload-"+upload_id); os.makedirs(upload_dir,exist_ok=True)
    chunk_path=os.path.join(upload_dir,"chunk-"+str(chunk_index))
    with open(chunk_path,"wb") as stream: stream.write(raw)
    if chunk_index<total_chunks-1: return send(self,200,{"status":"chunk_received","chunkIndex":chunk_index,"totalChunks":total_chunks})
    missing=[index for index in range(total_chunks) if not os.path.isfile(os.path.join(upload_dir,"chunk-"+str(index)))]
    if missing: raise ValueError("GIS upload is incomplete; missing chunk(s): "+", ".join(map(str,missing)))
    assembled=os.path.join(upload_dir,filename)
    with open(assembled,"wb") as output:
     for index in range(total_chunks):
      with open(os.path.join(upload_dir,"chunk-"+str(index)),"rb") as stream: shutil.copyfileobj(stream,output)
    if os.path.getsize(assembled)>50000000: raise ValueError("GIS uploads are limited to 50 MB per file.")
    path=assembled
    extension=os.path.splitext(filename.lower())[1]
    if extension not in (".zip",".gpkg",".tif",".tiff",".kml",".kmz",".geojson",".json"): raise ValueError("Upload a zipped Shapefile, GeoPackage, GeoTIFF, KML/KMZ, or GeoJSON dataset.")
    with tempfile.TemporaryDirectory(prefix="gis-import-",dir=folder) as temp:
     import_path=path
     path=os.path.join(temp,filename)
     shutil.copyfile(import_path,path)
     dataset_dir=os.path.join(folder,"datasets"); os.makedirs(dataset_dir,exist_ok=True)
     persistent_dataset=os.path.join(dataset_dir,filename)
     shutil.copyfile(path,persistent_dataset)
     if extension in (".tif",".tiff"):
      ds=gdal.Open(path,gdal.GA_ReadOnly)
      if ds is None: raise ValueError("GDAL could not open this GeoTIFF.")
      projection=ds.GetProjection()
      if not projection: raise ValueError("This GeoTIFF has no CRS. Assign its correct CRS before importing.")
      source=osr.SpatialReference(); source.ImportFromWkt(projection)
      target=osr.SpatialReference(); target.ImportFromEPSG(4326)
      source.SetAxisMappingStrategy(osr.OAMS_TRADITIONAL_GIS_ORDER); target.SetAxisMappingStrategy(osr.OAMS_TRADITIONAL_GIS_ORDER)
      transform=osr.CoordinateTransformation(source,target)
      gt=ds.GetGeoTransform(); width=ds.RasterXSize; height=ds.RasterYSize
      corners=[(0,0),(width,0),(width,height),(0,height)]
      points=[transform.TransformPoint(gt[0]+x*gt[1]+y*gt[2],gt[3]+x*gt[4]+y*gt[5]) for x,y in corners]
      west=min(p[0] for p in points); east=max(p[0] for p in points); south=min(p[1] for p in points); north=max(p[1] for p in points)
      if not all(math.isfinite(v) for v in (west,east,south,north)) or east<=west or north<=south: raise ValueError("GeoTIFF georeferencing could not be transformed to WGS 84.")
      preview=os.path.join(temp,"preview.png")
      preview_width=256; preview_height=max(1,min(256,int(preview_width*(north-south)/max(east-west,0.000001))))
      warped=gdal.Warp("",ds,format="MEM",dstSRS="EPSG:4326",outputBounds=(west,south,east,north),width=preview_width,height=preview_height,resampleAlg="bilinear")
      if warped is None: raise ValueError("GeoTIFF could not be reprojected to the GIS map CRS.")
      selected_bands=[1,2,3] if warped.RasterCount>=3 else [1]
      scale_params=[]
      for band_index in selected_bands:
       stats=warped.GetRasterBand(band_index).ComputeRasterMinMax(0)
       scale_params.append([float(stats[0]),float(stats[1]) if stats[1]>stats[0] else float(stats[0])+1,0,255])
      gdal.Translate(preview,warped,format="PNG",width=preview_width,height=preview_height,bandList=selected_bands,scaleParams=scale_params)
      band_count=ds.RasterCount
      warped=None; ds=None
      image=base64.b64encode(open(preview,"rb").read()).decode("ascii")
      send(self,200,{"kind":"raster","rasterLayer":{"id":uuid.uuid4().hex,"name":filename,"crs":"EPSG:4326","sourceCrs":source.GetAuthorityCode(None) or projection,"bounds":[[south,west],[north,east]],"imageDataUrl":"data:image/png;base64,"+image,"width":width,"height":height,"bands":band_count,"sourceType":"GeoTIFF"}})
     else:
      if extension==".zip":
       with zipfile.ZipFile(path) as archive:
        entries=[item for item in archive.infolist() if not item.is_dir()]
        if len(entries)>200 or sum(item.file_size for item in entries)>30000000: raise ValueError("Shapefile ZIP has too many files or expands beyond 30 MB.")
        for item in entries:
         name=item.filename.replace("\\","/")
         if name.startswith("/") or ".." in name.split("/") or os.path.splitext(name)[1].lower() not in (".shp",".shx",".dbf",".prj",".cpg",".qix"): continue
         target_path=os.path.join(temp,os.path.basename(name))
         with archive.open(item) as src,open(target_path,"wb") as dst: shutil.copyfileobj(src,dst)
       shp=[os.path.join(temp,n) for n in os.listdir(temp) if n.lower().endswith(".shp")]
       if not shp: raise ValueError("The ZIP must contain a .shp file and its matching .shx/.dbf files.")
       if len(shp)>1: raise ValueError("Upload one Shapefile dataset per ZIP so each dataset becomes its own GIS layer.")
       stem=os.path.splitext(os.path.basename(shp[0]))[0].lower(); sidecars={}
       for sidecar_name in os.listdir(temp):
        sidecar_base,sidecar_ext=os.path.splitext(sidecar_name); sidecars.setdefault(sidecar_base.lower(),set()).add(sidecar_ext.lower())
       required={".shx",".dbf",".prj"}; present=sidecars.get(stem,set())
       missing=required-present
       if missing: raise ValueError("The Shapefile ZIP is missing matching sidecar(s): "+", ".join(sorted(missing))+". Include .shp, .shx, .dbf and .prj files with the same base name.")
       vector_path=shp[0]
      else: vector_path=path
      dataset=ogr.Open(vector_path,0)
      if dataset is None: raise ValueError("GDAL/OGR could not open this vector dataset.")
      target=osr.SpatialReference(); target.ImportFromEPSG(4326); target.SetAxisMappingStrategy(osr.OAMS_TRADITIONAL_GIS_ORDER)
      features=[]; source_crs_names=[]
      def add_geometry(geometry,properties,layer_name,fid,srs):
       if geometry is None or geometry.IsEmpty(): return
       geom_name=geometry.GetGeometryName().upper()
       if geom_name in ("MULTIPOINT","MULTILINESTRING","MULTIPOLYGON","GEOMETRYCOLLECTION"):
        for child_index in range(geometry.GetGeometryCount()): add_geometry(geometry.GetGeometryRef(child_index),properties,layer_name,str(fid)+"_"+str(child_index),srs)
        return
       mapping={"POINT":"Point","LINESTRING":"LineString","LINEARRING":"LineString","POLYGON":"Polygon"}
       kind=mapping.get(geom_name)
       if not kind: return
       clone=geometry.Clone(); clone.AssignSpatialReference(srs)
       if clone.TransformTo(target)!=0: raise ValueError("A vector feature could not be reprojected to WGS 84.")
       parsed=json.loads(clone.ExportToJson())
       features.append({"type":"Feature","id":str(fid),"geometry":parsed,"properties":{**properties,"source_layer":layer_name,"source_crs":srs.GetAuthorityName(None)+":"+str(srs.GetAuthorityCode(None)) if srs.GetAuthorityCode(None) else srs.ExportToWkt()}})
      for layer_index in range(dataset.GetLayerCount()):
       layer=dataset.GetLayerByIndex(layer_index); srs=layer.GetSpatialRef()
       if srs is None: raise ValueError("Layer '"+layer.GetName()+"' has no CRS definition; assign its correct CRS before importing.")
       srs=srs.Clone(); srs.SetAxisMappingStrategy(osr.OAMS_TRADITIONAL_GIS_ORDER); source_crs_names.append(srs.GetAuthorityName(None)+":"+str(srs.GetAuthorityCode(None)) if srs.GetAuthorityCode(None) else srs.ExportToWkt())
       layer.ResetReading()
       for item in layer:
        definition=layer.GetLayerDefn(); props={}
        for field_index in range(definition.GetFieldCount()):
         field=definition.GetFieldDefn(field_index); props[field.GetName()]=item.GetField(field_index)
        add_geometry(item.GetGeometryRef(),props,layer.GetName(),item.GetFID(),srs)
        if len(features)>10000: raise ValueError("Vector import is limited to 10,000 features per file.")
      dataset=None
      send(self,200,{"kind":"vector","sourceCrs":sorted(set(source_crs_names)),"targetCrs":"EPSG:4326","featureCollection":{"type":"FeatureCollection","features":features},"featureCount":len(features)})
    shutil.rmtree(upload_dir,ignore_errors=True)
   elif op == "/gis/export":
    export_format=str(b.get("format","")).lower()
    rows=b.get("features")
    if export_format not in ("gpkg","shp") or not isinstance(rows,list) or not rows or len(rows)>10000: raise ValueError("Export requires 1 to 10,000 features and format gpkg or shp.")
    with tempfile.TemporaryDirectory(prefix="gis-export-",dir=folder) as temp:
     source_spatial=osr.SpatialReference(); source_spatial.ImportFromEPSG(4326); source_spatial.SetAxisMappingStrategy(osr.OAMS_TRADITIONAL_GIS_ORDER)
     target_code=str(b.get("targetCrs","EPSG:4326")).strip(); spatial=osr.SpatialReference()
     if spatial.SetFromUserInput(target_code)!=0: raise ValueError("The selected GIS export CRS is not recognized by GDAL/PROJ.")
     spatial.SetAxisMappingStrategy(osr.OAMS_TRADITIONAL_GIS_ORDER)
     driver=ogr.GetDriverByName("GPKG" if export_format=="gpkg" else "ESRI Shapefile")
     output_path=os.path.join(temp,"rayanaqua.gpkg" if export_format=="gpkg" else "rayanaqua")
     dataset=driver.CreateDataSource(output_path)
     if dataset is None: raise ValueError("GDAL could not create the requested GIS export.")
     definitions={"Point":ogr.wkbPoint,"LineString":ogr.wkbLineString,"Polygon":ogr.wkbPolygon}
     grouped={kind:[] for kind in definitions}
     for row in rows:
      if not isinstance(row,dict) or row.get("type") not in definitions or not isinstance(row.get("coordinates"),list): continue
      grouped[row["type"]].append(row)
     layer_names={"Point":"points","LineString":"lines","Polygon":"polygons"}; field_mappings={}
     for kind,items in grouped.items():
      if not items: continue
      layer_name=layer_names[kind]
      layer=dataset.CreateLayer(layer_name,spatial,definitions[kind])
      if layer is None: raise ValueError("Could not create "+layer_name+" export layer.")
      keys=[]
      for row in items:
       for key in (row.get("properties") or {}):
        clean=str(key)
        if clean and clean not in keys: keys.append(clean)
      if export_format=="shp": keys=keys[:200]
      field_map={}; field_types={}; used_names=set()
      for key in keys:
       values=[(row.get("properties") or {}).get(key) for row in items if (row.get("properties") or {}).get(key) is not None]
       if values and all(isinstance(value,bool) for value in values): field_types[key]=ogr.OFTInteger
       elif values and all(isinstance(value,int) and not isinstance(value,bool) for value in values): field_types[key]=ogr.OFTInteger64
       elif values and all(isinstance(value,(int,float)) and not isinstance(value,bool) for value in values): field_types[key]=ogr.OFTReal
       else: field_types[key]=ogr.OFTString
       if export_format=="shp":
        base=re.sub(r"[^A-Za-z0-9_]","_",key).upper()[:10] or "FIELD"
        candidate=base; suffix=1
        while candidate.lower() in used_names:
         tail=str(suffix); candidate=base[:10-len(tail)]+tail; suffix+=1
        used_names.add(candidate.lower())
       else: candidate=key
       field_map[key]=candidate
       layer.CreateField(ogr.FieldDefn(candidate,field_types[key]))
      if export_format=="shp": field_mappings[layer_name]=field_map
      definition=layer.GetLayerDefn()
      for row in items:
       geometry=ogr.CreateGeometryFromJson(json.dumps({"type":kind,"coordinates":row["coordinates"]}))
       if geometry is None: raise ValueError("A feature geometry could not be encoded for export.")
       geometry.AssignSpatialReference(source_spatial)
       if geometry.TransformTo(spatial)!=0: raise ValueError("A feature could not be transformed into the selected export CRS.")
       item=ogr.Feature(definition); item.SetGeometry(geometry)
       props=row.get("properties") or {}
       for key,field_name in field_map.items():
        value=props.get(key)
        if value is not None: item.SetField(field_name,value if field_types[key] in (ogr.OFTInteger,ogr.OFTInteger64,ogr.OFTReal) else (str(value) if isinstance(value,(dict,list)) else str(value)))
       if layer.CreateFeature(item)!=0: raise ValueError("A GIS feature could not be written to the export.")
       item=None
      layer=None
     dataset=None
     if export_format=="gpkg":
      output_file=output_path; filename="rayanaqua-gis.gpkg"; mime="application/geopackage+sqlite3"
     else:
      zip_path=os.path.join(temp,"rayanaqua-gis-shapefile.zip")
      with zipfile.ZipFile(zip_path,"w",zipfile.ZIP_DEFLATED) as archive:
       for name in os.listdir(temp):
        if name.lower().endswith((".shp",".shx",".dbf",".prj",".cpg")): archive.write(os.path.join(temp,name),name)
       archive.writestr("rayanaqua-fields.json",json.dumps(field_mappings,ensure_ascii=False,indent=2))
      output_file=zip_path; filename="rayanaqua-gis-shapefile.zip"; mime="application/zip"
     exported=open(output_file,"rb").read()
     if len(exported)>3000000: raise ValueError("The export exceeds the 3 MB transfer limit. Export fewer features or split the layer.")
     send(self,200,{"fileName":filename,"mimeType":mime,"fileBase64":base64.b64encode(exported).decode("ascii"),"featureCount":len(rows),"crs":target_code})
   elif op == "/crs/transform":
    source_code=str(b.get("sourceCrs","")).strip(); target_code=str(b.get("targetCrs","EPSG:4326")).strip()
    if not source_code or not target_code: raise ValueError("Select both the source and target coordinate reference systems.")
    source_crs=QgsCoordinateReferenceSystem(source_code); target_crs=QgsCoordinateReferenceSystem(target_code)
    if not source_crs.isValid() or not target_crs.isValid(): raise ValueError("The selected coordinate reference system is not recognized by the installed EPSG/PROJ database.")
    rows=b.get("features")
    if not isinstance(rows,list) or not rows or len(rows)>10000: raise ValueError("Provide 1 to 10,000 GIS features for coordinate transformation.")
    transform=QgsCoordinateTransform(source_crs,target_crs,QgsProject.instance())
    selected_operation=None
    # Prefer Kenya's EPSG:1284 Arc 1960 to WGS 84 operation (about 6 m) when PROJ exposes it.
    # Otherwise retain QGIS/PROJ's preferred available operation and report its accuracy.
    if source_crs.authid().startswith("EPSG:21") or source_crs.authid()=="EPSG:4210" or target_crs.authid().startswith("EPSG:21") or target_crs.authid()=="EPSG:4210":
     try:
      operations=QgsDatumTransform.operations(source_crs,target_crs)
      selected_operation=next((item for item in operations if item.authority=="EPSG" and item.code=="1284" and item.isAvailable),None)
      if selected_operation and selected_operation.proj: transform.setCoordinateOperation(selected_operation.proj)
     except Exception: selected_operation=None
    vertex_count=[0]
    def transform_coordinates(value):
     if not isinstance(value,list) or not value: raise ValueError("A GIS geometry contains an empty or invalid coordinate array.")
     if isinstance(value[0],(int,float)):
      if len(value)<2: raise ValueError("A coordinate must contain at least X and Y values.")
      x=float(value[0]); y=float(value[1])
      if not math.isfinite(x) or not math.isfinite(y): raise ValueError("A coordinate contains a non-finite value.")
      vertex_count[0]+=1
      if vertex_count[0]>250000: raise ValueError("Coordinate transformation is limited to 250,000 vertices per request.")
      point=transform.transform(QgsPointXY(x,y))
      result=[round(point.x(),9),round(point.y(),9)]
      if len(value)>2: result.extend(value[2:])
      return result
     return [transform_coordinates(item) for item in value]
    converted=[]
    for row in rows:
     if not isinstance(row,dict) or row.get("type") not in ("Point","LineString","Polygon","MultiPoint","MultiLineString","MultiPolygon"):
      raise ValueError("A feature has an unsupported geometry type.")
     converted.append({**row,"coordinates":transform_coordinates(row.get("coordinates"))})
    operation_meta={"name":selected_operation.name,"authority":selected_operation.authority,"code":selected_operation.code,"accuracy_m":selected_operation.accuracy,"remarks":selected_operation.remarks} if selected_operation else {"name":"QGIS / PROJ preferred available operation","authority":None,"code":None,"accuracy_m":None,"remarks":"No explicit EPSG:1284 operation selected; inspect survey control before engineering use."}
    send(self,200,{"sourceCrs":source_crs.authid() or source_code,"targetCrs":target_crs.authid() or target_code,"transformedFeatures":converted,"transformedVertexCount":vertex_count[0],"coordinateOperation":operation_meta})
   else:send(self,404,{"error":"Unknown terrain operation"})
  except ValueError as ex:
   if "upload_dir" in locals(): shutil.rmtree(upload_dir,ignore_errors=True)
   send(self,400,{"error":str(ex)})
  except Exception as ex:
   if "upload_dir" in locals(): shutil.rmtree(upload_dir,ignore_errors=True)
   print(traceback.format_exc(),flush=True); send(self,500,{"error":"PyQGIS processing failed: "+str(ex)[:450]})
port=int(os.environ.get("PORT","8080"))
host="127.0.0.1" if os.environ.get("RAYANAQUA_LOCAL_WORKER")=="1" else "0.0.0.0"
print("Starting RayanAqua PyQGIS Processing API on",host,port,flush=True)
HTTPServer((host,port),Handler).serve_forever()
