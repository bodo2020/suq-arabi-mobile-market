-- Link previews for shared product links (https://shop.super-marko.workers.dev/product/<id>).
-- WhatsApp, Facebook, Telegram... read the page's og: tags without signing in and without running the app's
-- JavaScript, so the shop Worker (cloudflare/shop) asks this function for the product and writes its name, photo and
-- price into the page. It answers for one product whose id the caller already has, with only what a preview shows,
-- priced like the customer catalog (own delivering branch, or the partner store of a ?store= link).
-- Unknown, archived or hidden products return null, and the Worker then serves the normal page.

create or replace function public.get_product_share_preview_v1(
  p_product_id uuid,
  p_store_id uuid default null,
  p_bulk boolean default false
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_row jsonb;
  v_branch uuid;
  v_bulk boolean;
  v_price numeric;
  v_offer numeric;
  v_unit text;
begin
  if p_product_id is null then
    return null;
  end if;

  -- Partner store links carry ?store=<branch id>. A closed or unpublished store falls back to our own branches.
  if p_store_id is not null then
    begin
      select c into v_row
      from public.get_customer_marketplace_store_catalog_v2(p_store_id, p_product_id, null, 1) c
      limit 1;
    exception when others then
      v_row := null;
    end;
  end if;

  if v_row is null then
    for v_branch in
      select b.id
      from public.branches b
      join public.merchants m on m.id = b.merchant_id
      where b.active and b.delivery_enabled and m.merchant_type = 'owned' and m.status = 'active'
      order by b.created_at, b.id
    loop
      select c into v_row
      from public.get_customer_branch_catalog_core_v1(v_branch, p_product_id, null, null, null, null, null, 1) c
      limit 1;
      exit when v_row is not null;
    end loop;
  end if;

  if v_row is null or coalesce((v_row->>'internal_use_only')::boolean, false) or v_row->>'archived_at' is not null then
    return null;
  end if;

  v_unit := lower(btrim(coalesce(v_row->>'unit_of_measure', '')));
  v_bulk := coalesce(p_bulk, false)
    and coalesce((v_row->>'bulk_enabled')::boolean, false)
    and coalesce((v_row->>'bulk_quantity')::numeric, 0) > 0
    and (v_row->>'bulk_price') is not null;

  if v_bulk then
    v_price := (v_row->>'bulk_price')::numeric;
    v_offer := null;
  else
    v_price := (v_row->>'price')::numeric;
    v_offer := (v_row->>'offer_price')::numeric;
    if not (coalesce(v_offer, 0) > 0 and v_offer < coalesce(v_price, 0)) then
      v_offer := null;
    end if;
  end if;

  return jsonb_build_object(
    'id', v_row->>'id',
    'name', case when v_bulk then coalesce(nullif(btrim(v_row->>'bulk_name'), ''), v_row->>'name') else v_row->>'name' end,
    'image', case
      when v_bulk then coalesce(nullif(btrim(v_row->>'bulk_image_url'), ''), v_row->'image_urls'->>0)
      else v_row->'image_urls'->>0
    end,
    'price', v_price,
    'offer_price', v_offer,
    'bulk', v_bulk,
    -- Same rule as isWeightedProduct (src/lib/productPurchase.ts): the price is per kilo.
    'weighted', not v_bulk and (
      lower(btrim(coalesce(v_row->>'barcode_type', ''))) = 'scale'
      or v_unit in ('weight', 'kg', 'kgs', 'kilogram', 'kilograms', 'كيلو', 'كيلو جرام', 'كيلوجرام', 'كجم', 'كغ')
    ),
    'store_name', v_row->>'marketplace_branch_name'
  );
end;
$$;

revoke all on function public.get_product_share_preview_v1(uuid, uuid, boolean) from public;
grant execute on function public.get_product_share_preview_v1(uuid, uuid, boolean) to anon, authenticated;
