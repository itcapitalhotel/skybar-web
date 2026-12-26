export interface EntTypeOption {
  id: string;
  label: string;
}

export const FALLBACK_ENT_TYPES: EntTypeOption[] = [
  { id: 'owner', label: 'ENT for Owner' },
  { id: 'hod', label: 'ENT HOD' },
  { id: 'sale_marketing', label: 'ENT for Sale & Marketing' },
  { id: 'photography', label: 'ENT for Photography' },
  { id: 'jack', label: 'ENT For Jack' },
];

export function isEntMethod(method?: string | null): boolean {
  const name = (method ?? '').trim().toLowerCase();
  if (!name) return false;
  if (name === 'ent' || name === 'entertainment' || name === 'total ent') return true;
  return name.startsWith('ent ') || name.startsWith('ent-') || name.startsWith('ent_') || name.startsWith('total ent');
}

export function normalizeEntTypes(raw: unknown): EntTypeOption[] {
  if (!Array.isArray(raw) || raw.length === 0) return FALLBACK_ENT_TYPES;
  const mapped = raw
    .map((row) => {
      const o = row as Record<string, unknown>;
      const id = String(o.id ?? o.entType ?? o.ent_type ?? '').trim();
      const label = String(o.label ?? o.name ?? o.methodLabel ?? '').trim();
      if (!id) return null;
      return { id, label: label || id };
    })
    .filter((row): row is EntTypeOption => row != null);
  return mapped.length > 0 ? mapped : FALLBACK_ENT_TYPES;
}

export function labelForEntType(id?: string | null, types: EntTypeOption[] = FALLBACK_ENT_TYPES): string {
  const key = (id ?? '').trim();
  if (!key) return 'ENT';
  const found = types.find((t) => t.id === key)
    ?? FALLBACK_ENT_TYPES.find((t) => t.id === key);
  return found?.label ?? `ENT (${key})`;
}

export function entTypeFromLabel(method?: string | null, types: EntTypeOption[] = FALLBACK_ENT_TYPES): string {
  const raw = (method ?? '').trim().toLowerCase();
  if (!raw) return '';
  const found = types.find((t) => t.id === raw || t.label.toLowerCase() === raw)
    ?? FALLBACK_ENT_TYPES.find((t) => t.id === raw || t.label.toLowerCase() === raw);
  return found?.id ?? '';
}

/** UI / receipt / history label. Prefer API methodLabel, then entType, then generic ENT. */
export function entDisplayLabel(
  method?: string | null,
  entType?: string | null,
  types: EntTypeOption[] = FALLBACK_ENT_TYPES,
): string {
  const raw = (method ?? '').trim();
  const lower = raw.toLowerCase();
  if (entType) return labelForEntType(entType, types);
  if (raw && lower !== 'ent' && lower !== 'entertainment' && isEntMethod(raw)) return raw;
  if (isEntMethod(raw)) return 'ENT';
  return raw || 'ENT';
}
