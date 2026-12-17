import { useEffect, useRef } from 'react';
import L from 'leaflet';

function createPinIcon(color, label) {
  return L.divIcon({
    className: 'gh-map-pin',
    html: `<div style="display:flex;align-items:center;gap:4px;background:${color};color:#fff;padding:4px 8px;border-radius:9999px;font-size:11px;font-weight:700;border:2px solid #0f172a;box-shadow:0 4px 10px rgba(0,0,0,0.45);white-space:nowrap;">${label}</div>`,
    iconSize: [24, 24],
    iconAnchor: [12, 12],
  });
}

export function LiveMap({
  center = [83.305, 17.724],
  incidentCoords = null,
  ambulanceCoords = null,
  ambulanceLabel = 'Ambulance',
  hospitalCoords = null,
  hospitalLabel = 'Hospital',
  routeGeometry = null,
  hotspots = [],
  onSelectLocation = null,
  heightClass = 'h-80',
}) {
  const containerRef = useRef(null);
  const mapRef = useRef(null);
  const layerGroupRef = useRef(null);
  const onSelectRef = useRef(onSelectLocation);
  onSelectRef.current = onSelectLocation;

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const map = L.map(containerRef.current, {
      center: [center[1], center[0]],
      zoom: 13,
      zoomControl: true,
    });

    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; OpenStreetMap contributors',
      maxZoom: 19,
    }).addTo(map);

    const group = L.layerGroup().addTo(map);
    mapRef.current = map;
    layerGroupRef.current = group;

    map.on('click', (e) => {
      if (onSelectRef.current) {
        onSelectRef.current([
          Number(e.latlng.lng.toFixed(6)),
          Number(e.latlng.lat.toFixed(6)),
        ]);
      }
    });

    return () => {
      map.remove();
      mapRef.current = null;
      layerGroupRef.current = null;
    };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    const group = layerGroupRef.current;
    if (!map || !group) return;

    group.clearLayers();
    const boundsPoints = [];

    if (incidentCoords) {
      const latLng = [incidentCoords[1], incidentCoords[0]];
      boundsPoints.push(latLng);
      L.marker(latLng, { icon: createPinIcon('#dc2626', 'SOS') })
        .bindPopup('Incident Location')
        .addTo(group);
    }

    if (ambulanceCoords) {
      const latLng = [ambulanceCoords[1], ambulanceCoords[0]];
      boundsPoints.push(latLng);
      L.marker(latLng, { icon: createPinIcon('#0891b2', ambulanceLabel) })
        .bindPopup(`Ambulance: ${ambulanceLabel}`)
        .addTo(group);
    }

    if (hospitalCoords) {
      const latLng = [hospitalCoords[1], hospitalCoords[0]];
      boundsPoints.push(latLng);
      L.marker(latLng, { icon: createPinIcon('#059669', hospitalLabel) })
        .bindPopup(`Hospital: ${hospitalLabel}`)
        .addTo(group);
    }

    if (Array.isArray(routeGeometry) && routeGeometry.length >= 2) {
      L.polyline(
        routeGeometry.map(([lng, lat]) => [lat, lng]),
        { color: hospitalCoords ? '#10b981' : '#0891b2', weight: 4, opacity: 0.85 }
      ).addTo(group);
    } else if (ambulanceCoords && incidentCoords && !hospitalCoords) {
      L.polyline(
        [
          [ambulanceCoords[1], ambulanceCoords[0]],
          [incidentCoords[1], incidentCoords[0]],
        ],
        { color: '#22d3ee', weight: 3, dashArray: '6 6' }
      ).addTo(group);
    } else if (ambulanceCoords && hospitalCoords) {
      L.polyline(
        [
          [ambulanceCoords[1], ambulanceCoords[0]],
          [hospitalCoords[1], hospitalCoords[0]],
        ],
        { color: '#10b981', weight: 3, dashArray: '6 6' }
      ).addTo(group);
    }

    for (const spot of hotspots) {
      if (!spot.coordinates) continue;
      const latLng = [spot.coordinates[1], spot.coordinates[0]];
      boundsPoints.push(latLng);
      L.circleMarker(latLng, {
        radius: Math.min(24, 8 + (spot.count || 1) * 4),
        color: '#ef4444',
        fillColor: '#ef4444',
        fillOpacity: 0.45,
        weight: 2,
      })
        .bindPopup(`${spot.count} incident(s)`)
        .addTo(group);
    }

    if (boundsPoints.length > 1) {
      map.fitBounds(boundsPoints, { padding: [36, 36], maxZoom: 15 });
    } else if (boundsPoints.length === 1) {
      map.setView(boundsPoints[0], 14);
    }
  }, [incidentCoords, ambulanceCoords, ambulanceLabel, hospitalCoords, hospitalLabel, routeGeometry, hotspots]);

  return (
    <div
      ref={containerRef}
      aria-label="Interactive Dispatch Map"
      className={`w-full ${heightClass} rounded-xl overflow-hidden border border-gray-200 bg-gray-100 dark:border-slate-800 dark:bg-slate-950`}
    />
  );
}
