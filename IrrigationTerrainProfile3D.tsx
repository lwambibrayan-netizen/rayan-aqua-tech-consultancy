import {useEffect,useRef} from 'react';
import * as THREE from 'three';
import {OrbitControls} from 'three/examples/jsm/controls/OrbitControls.js';
type Point={chainage_m:number;elevation_m:number};
export default function IrrigationTerrainProfile3D({points}:{points:Point[]}){
 const host=useRef<HTMLDivElement|null>(null);
 useEffect(()=>{
  const element=host.current;if(!element||points.length<2)return;
  const valid=points.filter(p=>Number.isFinite(p.chainage_m)&&Number.isFinite(p.elevation_m));
  if(valid.length<2)return;
  const minX=Math.min(...valid.map(p=>p.chainage_m)),maxX=Math.max(...valid.map(p=>p.chainage_m));
  const minY=Math.min(...valid.map(p=>p.elevation_m)),maxY=Math.max(...valid.map(p=>p.elevation_m));
  const xSpan=Math.max(1,maxX-minX),ySpan=Math.max(1,maxY-minY);
  const scene=new THREE.Scene();scene.background=new THREE.Color('#0b1424');
  const camera=new THREE.PerspectiveCamera(45,1,.1,2000);
  camera.position.set(0,Math.max(35,ySpan*1.8),Math.max(90,xSpan*.85));
  const renderer=new THREE.WebGLRenderer({antialias:true,alpha:false});
  renderer.setPixelRatio(Math.min(window.devicePixelRatio||1,2));
  renderer.outputColorSpace=THREE.SRGBColorSpace;
  element.replaceChildren(renderer.domElement);
  const controls=new OrbitControls(camera,renderer.domElement);controls.enableDamping=true;controls.target.set(0,ySpan*.25,0);
  scene.add(new THREE.HemisphereLight(0xddeeff,0x24344a,2));
  const light=new THREE.DirectionalLight(0xffffff,1.5);light.position.set(30,80,50);scene.add(light);
  const grid=new THREE.GridHelper(Math.max(100,xSpan),20,0x42617b,0x263c55);grid.position.y=-2;scene.add(grid);
  const axis=new THREE.AxesHelper(25);scene.add(axis);
  const geometry=new THREE.BufferGeometry();
  const coords:number[]=[];
  for(const p of valid)coords.push(((p.chainage_m-minX)/xSpan-.5)*100,((p.elevation_m-minY)/ySpan)*Math.max(8,ySpan*.65),0);
  geometry.setAttribute('position',new THREE.Float32BufferAttribute(coords,3));
  const line=new THREE.Line(geometry,new THREE.LineBasicMaterial({color:0x55d69e,linewidth:2}));
  scene.add(line);
  const pointsMesh=new THREE.Points(geometry,new THREE.PointsMaterial({color:0xa4f3cf,size:1.7,sizeAttenuation:true}));scene.add(pointsMesh);
  const resize=()=>{const w=Math.max(1,element.clientWidth),h=Math.max(1,element.clientHeight);camera.aspect=w/h;camera.updateProjectionMatrix();renderer.setSize(w,h,false);};
  const observer=new ResizeObserver(resize);observer.observe(element);resize();
  let frame=0;const animate=()=>{frame=requestAnimationFrame(animate);controls.update();renderer.render(scene,camera);};animate();
  return ()=>{cancelAnimationFrame(frame);observer.disconnect();controls.dispose();geometry.dispose();(line.material as THREE.Material).dispose();(pointsMesh.material as THREE.Material).dispose();renderer.dispose();renderer.domElement.remove();};
 },[points]);
 return <div ref={host} role="img" aria-label="Interactive 3D ground elevation profile" style={{width:'100%',height:300,borderRadius:12,overflow:'hidden',background:'#0b1424'}}/>;
}
