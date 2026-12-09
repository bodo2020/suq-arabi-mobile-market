import { useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import CheckoutLayout from '@/components/layout/CheckoutLayout';
import DeliveryMap, { Coordinates } from '@/components/ui/DeliveryMap';
import BrandLoader from '@/components/ui/BrandLoader';
import { ArrowRight, Check, MapPin, Pencil } from 'lucide-react';
import PlaceSearch from '@/components/address/PlaceSearch';
import MapPreview from '@/components/address/MapPreview';
import {
  composeAddressText,
  DELIVERY_OPTIONS,
  detailsFromRow,
  EMPTY_DETAILS,
  PLACE_TYPES,
  type AddressDetails,
} from '@/lib/addressDetails';
import type { ReverseResult } from '@/lib/geocode';
import '@/components/address/address-flow.css';
import { Button } from '@/components/ui/button';
import { supabase } from '@/integrations/supabase/client';
import { useUser } from '@/contexts/UserContext';
import { safeReturnTo } from '@/lib/onboarding';
import { customerRpc } from '@/lib/customerPersistence';
import { invalidateMyAddresses } from '@/lib/customerProfileCache';
import {
  findDeliveryBranch,
  readGuestAddress,
  refineWithRoadDistance,
  saveGuestAddress,
  straightLineMatch,
  type DeliveryMatch,
} from '@/lib/deliveryAddress';

type DeliveryVerificationStatus = 'idle' | 'checking' | 'valid' | 'outside' | 'error';

export default function Address() {
  const { id } = useParams();
  const [params] = useSearchParams();
  const checkout = params.get('returnTo') === '/payment';
  const onboarding = params.get('onboarding') === '1' && !id;
  const required = params.get('required') === '1' && !id;
  const returnTo = safeReturnTo(params.get('returnTo'));
  const navigate = useNavigate();
  const client = useQueryClient();
  const { user, authLoading } = useUser();
  const location = useLocation();
  const [details, setDetails] = useState<AddressDetails>(EMPTY_DETAILS);
  const [streetEdited, setStreetEdited] = useState(false);
  const [place, setPlace] = useState<ReverseResult | null>(null);
  const [coordinates, setCoordinates] = useState<Coordinates | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [verificationStatus, setVerificationStatus] = useState<DeliveryVerificationStatus>('idle');
  const [verifiedMatch, setVerifiedMatch] = useState<DeliveryMatch | null>(null);
  const [verificationRetry, setVerificationRetry] = useState(0);
  // Road distance for the current pin, still on its way after the zone check passed.
  const roadCheck = useRef<Promise<DeliveryMatch | null> | null>(null);
  const [typing, setTyping] = useState(false);
  // Step 1 = full-screen map, step 2 = details. Kept in the URL so the phone's back button
  // goes from details back to the map. Editing a saved address opens on the details.
  const stepParam = params.get('step');
  const step: 'map' | 'details' = stepParam === 'details' || (!stepParam && id) ? 'details' : 'map';
  const routeState = (location.state || {}) as { fromMap?: boolean; fromDetails?: boolean };
  const back = required || onboarding ? returnTo : checkout ? '/addresses?returnTo=%2Fpayment' : user ? '/addresses' : returnTo;
  const saveLabel = user
    ? (required ? 'حفظ العنوان وابدأ التسوق' : onboarding ? 'حفظ العنوان والمتابعة' : 'حفظ العنوان')
    : required ? 'استخدام العنوان وابدأ التسوق' : 'استخدام العنوان كضيف';

  useEffect(() => {
    if (authLoading) return;
    let active = true;
    setLoading(true);
    setLoadError('');
    setDetails(EMPTY_DETAILS);
    setStreetEdited(false);
    setCoordinates(null);
    setVerificationStatus('idle');
    setVerifiedMatch(null);

    const guest = readGuestAddress();

    if (!user) {
      if (id) setLoadError('سجّل دخولك لتعديل عنوان محفوظ في الحساب.');
      else if (guest) {
        setDetails(guest.details || detailsFromRow({ address: guest.address }));
        setStreetEdited(true);
        setCoordinates({ lat: guest.latitude, lng: guest.longitude });
      }
      setLoading(false);
      return;
    }

    if (!id) {
      if (required && guest) {
        setDetails(guest.details || detailsFromRow({ address: guest.address }));
        setStreetEdited(true);
        setCoordinates({ lat: guest.latitude, lng: guest.longitude });
      }
      setLoading(false);
      return;
    }

    void supabase.from('customer_addresses').select('*').eq('id', id).eq('user_id', user.id).single().then(({ data, error }) => {
      if (!active) return;
      if (error || !data) {
        setLoadError('تعذر تحميل العنوان. ارجع للعناوين وحاول تاني.');
        setLoading(false);
        return;
      }
      const loaded = detailsFromRow(data as Record<string, unknown>);
      setDetails(loaded);
      setStreetEdited(Boolean(loaded.street));
      if (data.latitude != null && data.longitude != null) {
        setCoordinates({ lat: Number(data.latitude), lng: Number(data.longitude) });
      }
      setLoading(false);
    });

    return () => { active = false; };
  }, [id, user?.id, authLoading, required]);

  useEffect(() => {
    if (!coordinates || loading || authLoading) {
      setVerificationStatus('idle');
      setVerifiedMatch(null);
      return;
    }

    let active = true;
    const { lat, lng } = coordinates;
    setVerificationStatus('checking');
    setVerifiedMatch(null);
    roadCheck.current = null;

    // Two steps: the zone check (~0.2 s) decides right away; the road distance follows in the
    // background and only refines the numbers (or, rarely, finds the road route too long).
    const timer = window.setTimeout(() => {
      void findDeliveryBranch(lat, lng)
        .then(candidate => {
          if (!active) return;
          if (!candidate) {
            setVerificationStatus('outside');
            return;
          }
          setVerifiedMatch(straightLineMatch(candidate));
          setVerificationStatus('valid');
          const road = refineWithRoadDistance(candidate, lat, lng);
          roadCheck.current = road;
          void road.then(match => {
            if (!active) return;
            if (!match) {
              setVerifiedMatch(null);
              setVerificationStatus('outside');
              return;
            }
            setVerifiedMatch(match);
          }).catch(() => undefined).finally(() => {
            if (roadCheck.current === road) roadCheck.current = null;
          });
        })
        .catch(verificationError => {
          if (!active) return;
          console.error('delivery verification failed', verificationError);
          setVerifiedMatch(null);
          setVerificationStatus('error');
        });
    }, 200);

    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [coordinates?.lat, coordinates?.lng, loading, authLoading, verificationRetry]);

  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    if (saving || loading || loadError) return;
    if (!coordinates) {
      setError('حدّد موقع التوصيل على الخريطة.');
      return;
    }
    if (!details.street.trim()) {
      setError('اكتب اسم الشارع أو المنطقة.');
      return;
    }
    const address = composeAddressText(details);
    if (verificationStatus === 'checking') {
      setError('استنى لحظة لحد ما نتحقق من نطاق التوصيل.');
      return;
    }
    if (verificationStatus === 'outside') {
      setError('العنوان خارج نطاق التوصيل.');
      return;
    }
    if (verificationStatus !== 'valid' || !verifiedMatch) {
      setError('تعذر التحقق من التوصيل الآن. أعد المحاولة.');
      return;
    }

    setSaving(true);
    setError('');
    try {
      // Save with the road distance when it is still on its way (it has its own 10 s limit).
      let match = verifiedMatch;
      if (roadCheck.current) {
        const refined = await roadCheck.current.catch(() => match);
        if (!refined) {
          setVerificationStatus('outside');
          setError('العنوان خارج نطاق التوصيل.');
          return;
        }
        match = refined;
      }

      if (!user) {
        saveGuestAddress({
          address,
          full_address: address,
          details,
          latitude: coordinates.lat,
          longitude: coordinates.lng,
          assigned_branch_id: match.branch_id,
          branch_name: match.branch_name,
          distance_km: Number(match.distance_km),
          road_distance_km: Number(match.road_distance_km),
          road_duration_minutes: match.road_duration_minutes,
          delivery_price: Number(match.delivery_fee || 0),
          estimated_time: match.estimated_delivery_minutes,
          is_deliverable: true,
        });
        navigate(returnTo, { replace: true });
        return;
      }

      const values = {
        user_id: user.id,
        address,
        latitude: coordinates.lat,
        longitude: coordinates.lng,
        governorate_id: null,
        city_id: null,
        area_id: null,
        neighborhood_id: null,
        road_distance_km: Number(match.road_distance_km),
        road_duration_minutes: match.road_duration_minutes,
        road_distance_checked_at: new Date().toISOString(),
      };

      const detailValues = {
        label: details.label.trim() || null,
        place_type: details.place_type,
        street: details.street.trim() || null,
        building: details.building.trim() || null,
        floor: details.floor.trim() || null,
        apartment: details.apartment.trim() || null,
        landmark: details.landmark.trim() || null,
        delivery_instructions: details.delivery_instructions.trim() || null,
        delivery_options: details.delivery_options,
      };
      const addresses = () => (supabase as any).from('customer_addresses');
      // Until the detail columns exist on the server the full text alone is still saved.
      const missingColumns = (failure: { code?: string; message?: string } | null) =>
        Boolean(failure && (failure.code === 'PGRST204' || /column .* (does not exist|of 'customer_addresses')/i.test(failure.message || '')));
      let savedAddressId: string | null = id || null;
      if (id) {
        const update = (row: object) => addresses().update(row).eq('id', id).eq('user_id', user.id).select('id').single();
        let { data, error: updateError } = await update({ ...values, ...detailValues });
        if (missingColumns(updateError)) ({ data, error: updateError } = await update(values));
        if (updateError || !data) throw updateError || new Error('Missing address');
        savedAddressId = data.id;
      } else {
        const { count, error: countError } = await supabase.from('customer_addresses').select('id', { count: 'exact', head: true }).eq('user_id', user.id);
        if (countError) throw countError;
        const insert = (row: object) => addresses().insert({ ...row, is_default: count === 0 }).select('id').single();
        let { data: created, error: insertError } = await insert({ ...values, ...detailValues });
        if (missingColumns(insertError)) ({ data: created, error: insertError } = await insert(values));
        if (insertError || !created) throw insertError || new Error('Missing address');
        savedAddressId = created.id;
        if (onboarding || required) {
          const { error: defaultError } = await customerRpc('set_default_customer_address', { p_address_id: created.id });
          if (defaultError) throw defaultError;
        }
      }

      // Drop the shared address copy first so every refetch below sees the new address.
      invalidateMyAddresses();
      await client.invalidateQueries({ queryKey: ['customerData'] });
      await client.invalidateQueries({ queryKey: ['onboarding-state', user.id] });
      await client.invalidateQueries({ queryKey: ['addresses', user.id] });
      await client.invalidateQueries({ queryKey: ['home-default-address', user.id] });
      await client.invalidateQueries({ queryKey: ['delivery-branch-id'] });
      await client.invalidateQueries({ queryKey: ['active-products'] });

      window.dispatchEvent(new CustomEvent('delivery-address-changed', { detail: { addressId: savedAddressId } }));

      if (onboarding || required) {
        window.dispatchEvent(new Event('customer-profile-ready'));
        navigate(returnTo, { replace: true });
        return;
      }
      navigate(back, { replace: true });
    } catch (saveError) {
      console.error(saveError);
      setError('تعذر حفظ العنوان. حاول مرة أخرى.');
    } finally {
      setSaving(false);
    }
  };


  const withStep = (next: 'map' | 'details') => {
    const search = new URLSearchParams(params);
    search.set('step', next);
    return `${location.pathname}?${search.toString()}`;
  };

  const goToDetails = () => {
    if (!coordinates || verificationStatus !== 'valid') return;
    if (!streetEdited && place?.label) setDetails(value => ({ ...value, street: place.label }));
    setError('');
    if (routeState.fromDetails) navigate(-1);
    else navigate(withStep('details'), { state: { fromMap: true } });
  };

  const goToMap = () => {
    setError('');
    if (routeState.fromMap) navigate(-1);
    else navigate(withStep('map'), { state: { fromDetails: true } });
  };

  const update = <K extends keyof AddressDetails>(key: K, value: AddressDetails[K]) => {
    setDetails(current => ({ ...current, [key]: value }));
    setError('');
  };

  const toggleOption = (option: string) => setDetails(current => ({
    ...current,
    delivery_options: current.delivery_options.includes(option)
      ? current.delivery_options.filter(item => item !== option)
      : [...current.delivery_options, option],
  }));

  const canSubmit = Boolean(
    !saving
    && !loading
    && !loadError
    && coordinates
    && details.street.trim()
    && verificationStatus === 'valid'
    && verifiedMatch,
  );

  const status = <div className="addr-status" aria-live="polite">
    {verificationStatus === 'checking' && <span className="addr-status__row"><BrandLoader size="sm" /> جاري التحقق من نطاق التوصيل...</span>}
    {verificationStatus === 'valid' && verifiedMatch && <span className="addr-status__row is-ok"><Check size={16} aria-hidden="true" /> التوصيل متاح من {verifiedMatch.branch_name}</span>}
    {verificationStatus === 'outside' && <span className="addr-status__row is-bad">المكان ده خارج نطاق التوصيل حاليًا.</span>}
    {verificationStatus === 'error' && <span className="addr-status__row is-bad">
      تعذر التحقق من التوصيل الآن.
      <button type="button" className="addr-status__retry" onClick={() => { setError(''); setVerificationRetry(value => value + 1); }}>إعادة المحاولة</button>
    </span>}
  </div>;

  if (loading || authLoading || loadError) {
    return <CheckoutLayout step={2} showSteps={checkout && Boolean(user)} backTo={back} backLabel="رجوع">
      {loadError
        ? <div className="cart-alert" role="alert">{loadError}<Button variant="outline" onClick={() => navigate(back)}>رجوع</Button></div>
        : <div className="cart-loading"><BrandLoader size="lg" /></div>}
    </CheckoutLayout>;
  }

  // Step 1: the map fills the screen.
  if (step === 'map' || !coordinates) {
    return <div className="addr-map-page" dir="rtl">
      <div className="addr-map-page__map">
        <DeliveryMap
          key={id || (user ? 'new-user' : 'guest')}
          fullscreen
          value={coordinates}
          autoLocate={!coordinates && !id}
          doneHint="الدبوس على باب البيت؟ اضغط تأكيد"
          onChange={value => {
            // Same point again, to about a metre (map resized, re-centred): nothing to re-check.
            if (coordinates && Math.abs(coordinates.lat - value.lat) < 1e-5 && Math.abs(coordinates.lng - value.lng) < 1e-5) return;
            setCoordinates(value);
            setError('');
            setVerifiedMatch(null);
            setVerificationStatus('checking');
          }}
          onAddressResolved={setPlace}
        />
      </div>

      <div className="addr-map-page__top">
        <button
          type="button"
          className="addr-round-btn"
          aria-label="رجوع"
          onClick={() => (routeState.fromDetails ? navigate(-1) : navigate(back))}
        >
          <ArrowRight size={20} />
        </button>
        <PlaceSearch near={coordinates} onPick={found => setCoordinates({ lat: found.lat, lng: found.lng })} />
      </div>

      <div className="addr-map-page__sheet">
        <div className="addr-map-page__place">
          <span className="addr-map-page__icon"><MapPin size={20} /></span>
          <div className="min-w-0">
            <p className="addr-map-page__title">{required ? 'حدد عنوانك' : id ? 'تعديل موقع العنوان' : 'نوصل لك فين؟'}</p>
            <p className="addr-map-page__street">{coordinates ? (place?.label || 'حرّك الخريطة لحد ما الدبوس ييجي على باب البيت') : 'بندوّر على موقعك…'}</p>
          </div>
        </div>
        {coordinates && status}
        <Button type="button" className="cart-primary addr-map-page__confirm" disabled={!coordinates || verificationStatus !== 'valid'} onClick={goToDetails}>
          تأكيد الموقع
        </Button>
      </div>
    </div>;
  }

  // Step 2: details and delivery instructions.
  return <CheckoutLayout step={2} showSteps={checkout && Boolean(user)} backTo={back} backLabel="رجوع">
    <div className="mb-5">
      <h1 className="checkout-title">{id ? 'تعديل العنوان' : 'تفاصيل العنوان'}</h1>
    </div>

    <form onSubmit={save} className={`address-form addr-details ${typing ? 'addr-typing' : ''}`} aria-busy={saving || verificationStatus === 'checking'}
      onFocus={event => { if (event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement) setTyping(true); }}
      onBlur={() => setTyping(false)}
    >
      <section className="addr-card addr-preview">
        <MapPreview value={coordinates} />
        <div className="addr-preview__row">
          <div className="min-w-0">
            <p className="addr-preview__label">موقع التوصيل</p>
            <p className="addr-preview__text">{place?.label || details.street || 'المكان اللي حددته على الخريطة'}</p>
          </div>
          <button type="button" className="addr-preview__edit" onClick={goToMap}><Pencil size={15} /> تعديل الموقع</button>
        </div>
        {status}
      </section>

      <section className="addr-card">
        <h2 className="addr-card__title">نوع المكان</h2>
        <div className="addr-chips" role="radiogroup" aria-label="نوع المكان">
          {PLACE_TYPES.map(type => (
            <button key={type.id} type="button" role="radio" aria-checked={details.place_type === type.id}
              className={`addr-chip ${details.place_type === type.id ? 'is-on' : ''}`} onClick={() => update('place_type', type.id)}>
              {type.label}
            </button>
          ))}
        </div>

        <label className="addr-field">
          <span>الشارع / المنطقة <em>*</em></span>
          <input value={details.street} maxLength={200} required placeholder="مثلاً: شارع الجمهورية"
            onChange={event => { update('street', event.target.value); setStreetEdited(true); }} />
        </label>

        <div className="addr-grid-3">
          <label className="addr-field">
            <span>{details.place_type === 'home' ? 'رقم البيت' : 'رقم العمارة'}</span>
            <input value={details.building} maxLength={40} inputMode="text" onChange={event => update('building', event.target.value)} />
          </label>
          {details.place_type !== 'home' && <label className="addr-field">
            <span>الدور</span>
            <input value={details.floor} maxLength={20} inputMode="text" onChange={event => update('floor', event.target.value)} />
          </label>}
          {details.place_type !== 'home' && <label className="addr-field">
            <span>{details.place_type === 'work' ? 'المكتب' : 'الشقة'}</span>
            <input value={details.apartment} maxLength={20} inputMode="text" onChange={event => update('apartment', event.target.value)} />
          </label>}
        </div>

        <label className="addr-field">
          <span>علامة مميزة</span>
          <input value={details.landmark} maxLength={200} placeholder="مثلاً: جنب الصيدلية، قدام المسجد"
            onChange={event => update('landmark', event.target.value)} />
        </label>

        {user && <label className="addr-field">
          <span>اسم العنوان</span>
          <input value={details.label} maxLength={40} placeholder="البيت، الشغل، بيت ماما…" onChange={event => update('label', event.target.value)} />
        </label>}
      </section>

      <section className="addr-card">
        <h2 className="addr-card__title">إرشادات للمندوب <small>(اختياري)</small></h2>
        <div className="addr-chips">
          {DELIVERY_OPTIONS.map(option => {
            const on = details.delivery_options.includes(option.id);
            return <button key={option.id} type="button" aria-pressed={on} className={`addr-chip ${on ? 'is-on' : ''}`} onClick={() => toggleOption(option.id)}>
              {on && <Check size={14} aria-hidden="true" />}{option.label}
            </button>;
          })}
        </div>
        <label className="addr-field">
          <span className="sr-only">إرشادات تانية للمندوب</span>
          <textarea value={details.delivery_instructions} maxLength={300} rows={3}
            placeholder="أي حاجة تانية تساعد المندوب يوصلك (مثلاً: الباب الجانبي، العمارة اللي ورا الجامع)"
            onChange={event => update('delivery_instructions', event.target.value)} />
        </label>
      </section>

      {error && <p id="address-error" className="text-sm text-red-700" role="alert">{error}</p>}
      <Button type="submit" disabled={!canSubmit} className="address-desktop-submit cart-primary">{saving ? <BrandLoader size="sm" tone="onGreen" /> : saveLabel}</Button>

      <div className="address-mobile-action" aria-label="حفظ العنوان">
        <Button type="submit" disabled={!canSubmit} className="cart-primary">{saving ? <BrandLoader size="sm" tone="onGreen" /> : saveLabel}</Button>
      </div>
    </form>
  </CheckoutLayout>;
}
