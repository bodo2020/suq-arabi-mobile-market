export type PlaceType = 'home' | 'apartment' | 'work' | 'other';

export type AddressDetails = {
  label: string;
  place_type: PlaceType;
  street: string;
  building: string;
  floor: string;
  apartment: string;
  landmark: string;
  delivery_instructions: string;
  delivery_options: string[];
};

export const EMPTY_DETAILS: AddressDetails = {
  label: '',
  place_type: 'apartment',
  street: '',
  building: '',
  floor: '',
  apartment: '',
  landmark: '',
  delivery_instructions: '',
  delivery_options: [],
};

export const PLACE_TYPES: Array<{ id: PlaceType; label: string }> = [
  { id: 'apartment', label: 'شقة' },
  { id: 'home', label: 'بيت' },
  { id: 'work', label: 'شغل' },
  { id: 'other', label: 'تاني' },
];

/** Quick delivery instructions. The id is stored; the text is what the delivery person reads. */
export const DELIVERY_OPTIONS: Array<{ id: string; label: string }> = [
  { id: 'call_on_arrival', label: 'اتصل لما توصل' },
  { id: 'leave_at_door', label: 'سيب الطلب على الباب' },
  { id: 'no_bell', label: 'ماتضربش الجرس' },
  { id: 'security', label: 'سيبه مع الأمن / البواب' },
];

const optionLabel = (id: string) => DELIVERY_OPTIONS.find(option => option.id === id)?.label;

export const deliveryNote = (details: Pick<AddressDetails, 'delivery_options' | 'delivery_instructions'>) =>
  [...details.delivery_options.map(optionLabel).filter(Boolean), details.delivery_instructions.trim()]
    .filter(Boolean)
    .join('، ');

/**
 * The one-line address that orders, the cashier and the delivery app show.
 * Example: «شارع الجمهورية، عمارة 12، الدور 3، شقة 7 · علامة مميزة: جنب الصيدلية · للمندوب: اتصل لما توصل»
 */
export function composeAddressText(details: AddressDetails): string {
  const main = [
    details.street.trim(),
    details.building.trim() && `${details.place_type === 'home' ? 'بيت' : 'عمارة'} ${details.building.trim()}`,
    details.floor.trim() && `الدور ${details.floor.trim()}`,
    details.apartment.trim() && `${details.place_type === 'work' ? 'مكتب' : 'شقة'} ${details.apartment.trim()}`,
  ].filter(Boolean).join('، ');
  const note = deliveryNote(details);
  return [
    main,
    details.landmark.trim() && `علامة مميزة: ${details.landmark.trim()}`,
    note && `للمندوب: ${note}`,
  ].filter(Boolean).join(' · ').slice(0, 1000);
}

type Row = Partial<Record<keyof AddressDetails, unknown>> & { address?: string | null };

/** Details from a saved row. Old rows only have the text: it goes in the street box. */
export function detailsFromRow(row: Row): AddressDetails {
  const text = (value: unknown) => (typeof value === 'string' ? value : '');
  const structured = Boolean(row.street || row.building || row.floor || row.apartment || row.landmark);
  const placeType = text(row.place_type) as PlaceType;
  return {
    label: text(row.label),
    place_type: PLACE_TYPES.some(type => type.id === placeType) ? placeType : 'apartment',
    street: structured ? text(row.street) : text(row.address),
    building: text(row.building),
    floor: text(row.floor),
    apartment: text(row.apartment),
    landmark: text(row.landmark),
    delivery_instructions: text(row.delivery_instructions),
    delivery_options: Array.isArray(row.delivery_options) ? row.delivery_options.filter((id): id is string => typeof id === 'string' && Boolean(optionLabel(id))) : [],
  };
}
