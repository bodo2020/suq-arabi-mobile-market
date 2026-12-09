import { useEffect, useRef } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import type { Coordinates } from '@/components/ui/DeliveryMap';

const tileUrl = import.meta.env.VITE_MAP_TILE_URL?.trim()?.startsWith('https://') && import.meta.env.VITE_MAP_ATTRIBUTION?.trim()
  ? import.meta.env.VITE_MAP_TILE_URL.trim()
  : 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';

const pin = L.divIcon({
  className: 'addr-preview__pin',
  html: '<svg viewBox="0 0 48 60" width="34" height="42"><path d="M24 2C12.4 2 3 11.2 3 22.6 3 37.4 20.2 54.6 22.4 56.7a2.3 2.3 0 0 0 3.2 0C27.8 54.6 45 37.4 45 22.6 45 11.2 35.6 2 24 2Z" fill="#005931" stroke="#fff" stroke-width="3"/><circle cx="24" cy="22.5" r="8.5" fill="#FFC120"/></svg>',
  iconSize: [34, 42],
  iconAnchor: [17, 42],
});

/** Small still map of the chosen point (details page). */
export default function MapPreview({ value }: { value: Coordinates }) {
  const element = useRef<HTMLDivElement>(null);
  const map = useRef<L.Map | null>(null);
  const marker = useRef<L.Marker | null>(null);

  useEffect(() => {
    if (!element.current) return;
    const instance = L.map(element.current, {
      center: [value.lat, value.lng], zoom: 17,
      zoomControl: false, attributionControl: false,
      dragging: false, touchZoom: false, scrollWheelZoom: false, doubleClickZoom: false, boxZoom: false, keyboard: false,
    });
    L.tileLayer(tileUrl, { maxZoom: 19 }).addTo(instance);
    marker.current = L.marker([value.lat, value.lng], { icon: pin, interactive: false, keyboard: false }).addTo(instance);
    map.current = instance;
    return () => { instance.remove(); map.current = null; marker.current = null; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    map.current?.setView([value.lat, value.lng], 17, { animate: false });
    marker.current?.setLatLng([value.lat, value.lng]);
  }, [value.lat, value.lng]);

  return <div ref={element} className="addr-preview__map" aria-hidden="true" />;
}
