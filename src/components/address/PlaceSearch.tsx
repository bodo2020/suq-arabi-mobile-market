import { useEffect, useRef, useState } from 'react';
import { Loader2, MapPin, Search, X } from 'lucide-react';
import { searchPlaces, type PlaceResult } from '@/lib/geocode';
import type { Coordinates } from '@/components/ui/DeliveryMap';

/** Search box over the map: type a street or area, pick a result, the map flies there. */
export default function PlaceSearch({ near, onPick }: { near: Coordinates | null; onPick: (place: PlaceResult) => void }) {
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  const [results, setResults] = useState<PlaceResult[]>([]);
  const input = useRef<HTMLInputElement>(null);
  const nearRef = useRef(near);
  nearRef.current = near;

  useEffect(() => {
    const q = query.trim();
    if (q.length < 2) { setResults([]); setLoading(false); setFailed(false); return; }
    let active = true;
    setLoading(true);
    const timer = window.setTimeout(() => {
      searchPlaces(q, nearRef.current)
        .then(found => { if (active) { setResults(found); setFailed(false); } })
        .catch(() => { if (active) { setResults([]); setFailed(true); } })
        .finally(() => { if (active) setLoading(false); });
    }, 450);
    return () => { active = false; window.clearTimeout(timer); };
  }, [query]);

  const showList = open && query.trim().length >= 2;

  return <div className="addr-search" role="search">
    <label className="addr-search__box">
      {loading ? <Loader2 size={18} className="addr-search__spin" aria-hidden="true" /> : <Search size={18} aria-hidden="true" />}
      <input
        ref={input}
        type="search"
        enterKeyHint="search"
        value={query}
        onChange={event => { setQuery(event.target.value); setOpen(true); }}
        onFocus={() => setOpen(true)}
        placeholder="دوّر على شارع أو منطقة"
        aria-label="دوّر على شارع أو منطقة"
        aria-expanded={showList}
        aria-controls="addr-search-results"
        autoComplete="off"
      />
      {query && <button type="button" aria-label="مسح البحث" onClick={() => { setQuery(''); input.current?.focus(); }}><X size={18} /></button>}
    </label>
    {showList && (
      <ul id="addr-search-results" className="addr-search__list" role="listbox">
        {results.map(place => (
          <li key={`${place.lat},${place.lng},${place.title}`} role="option" aria-selected="false">
            <button type="button" onClick={() => { onPick(place); setOpen(false); setQuery(place.title); input.current?.blur(); }}>
              <MapPin size={18} aria-hidden="true" />
              <span><strong>{place.title}</strong>{place.subtitle && <small>{place.subtitle}</small>}</span>
            </button>
          </li>
        ))}
        {!loading && !results.length && <li className="addr-search__empty">{failed ? 'البحث مش متاح دلوقتي. حرّك الخريطة بإيدك.' : 'مفيش نتايج. جرّب اسم تاني أو حرّك الخريطة.'}</li>}
      </ul>
    )}
  </div>;
}
