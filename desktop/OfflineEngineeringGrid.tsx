import { useEffect } from 'react';
import L from 'leaflet';
import { useMap } from 'react-leaflet';

export default function OfflineEngineeringGrid() {
  const map = useMap();
  useEffect(() => {
    const layer = L.gridLayer({ tileSize: 256, keepBuffer: 2 });
    (layer as any).createTile = (coords: L.Coords, done: (error: Error | null, tile: HTMLElement) => void) => {
      const canvas = document.createElement('canvas');
      canvas.width = 256;
      canvas.height = 256;
      const context = canvas.getContext('2d');
      if (!context) {
        done(new Error('Canvas is unavailable for the offline engineering grid.'), canvas);
        return canvas;
      }
      context.fillStyle = '#f7fafc';
      context.fillRect(0, 0, 256, 256);
      context.strokeStyle = 'rgba(71, 105, 135, 0.20)';
      context.lineWidth = 1;
      context.font = '10px sans-serif';
      context.fillStyle = 'rgba(39, 72, 101, 0.78)';
      for (let offset = 0; offset <= 256; offset += 64) {
        context.beginPath();
        context.moveTo(offset, 0);
        context.lineTo(offset, 256);
        context.moveTo(0, offset);
        context.lineTo(256, offset);
        context.stroke();
        if (offset < 256) {
          const point = map.unproject(L.point(coords.x * 256 + offset, coords.y * 256 + offset), coords.z);
          context.fillText(`${point.lat.toFixed(4)}, ${point.lng.toFixed(4)}`, offset + 3, offset + 12);
        }
      }
      context.strokeStyle = 'rgba(22, 145, 105, 0.42)';
      context.lineWidth = 2;
      context.beginPath();
      context.moveTo(128, 116);
      context.lineTo(128, 140);
      context.moveTo(116, 128);
      context.lineTo(140, 128);
      context.stroke();
      done(null, canvas);
      return canvas;
    };
    layer.addTo(map);
    return () => { map.removeLayer(layer); };
  }, [map]);
  return null;
}
