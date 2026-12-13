-- Google product feed (https://shop.super-marko.workers.dev/google-products.xml) for Google Merchant Center.
-- Merchant Center reads the feed once a day so the market's products can show on Google (Shopping tab, free listings,
-- and the Products part of the market's Google Business Profile once the two are linked).
--
-- Returns the whole feed as RSS 2.0 XML text with Google's g: fields, built here so the shop Worker only passes it on
-- (6,000+ products would not fit the Worker's CPU limit on the free plan). The shop Worker caches it at the edge.
-- Same products and prices as the customer catalog (get_customer_branch_catalog_core_v1) of our own delivering branch:
-- in stock, not archived, not internal. Only what a public listing shows: no cost price, no stock counts.
-- Products without a photo or a price are left out (Google rejects them).

create or replace function public.get_google_product_feed_v1(
  p_site text default 'https://shop.super-marko.workers.dev',
  p_cdn text default 'https://super-marko-assets.super-marko.workers.dev'
)
returns text
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_branch uuid;
  v_inventory_branch uuid;
  v_pricing_branch uuid;
  v_site text := rtrim(case when p_site ~ '^https://[A-Za-z0-9.-]+$' then p_site else 'https://shop.super-marko.workers.dev' end, '/');
  v_cdn text := rtrim(case when p_cdn ~ '^https://[A-Za-z0-9.-]+$' then p_cdn else 'https://super-marko-assets.super-marko.workers.dev' end, '/');
  v_storage text := 'https://qzvpayjaadbmpayeglon.supabase.co/storage/v1/object/public/';
  v_items text;
begin
  -- Same branch rule as get_product_share_preview_v1: the first active, delivering branch of our own market.
  select b.id into v_branch
  from public.branches b
  join public.merchants m on m.id = b.merchant_id
  where b.active and b.delivery_enabled and m.merchant_type = 'owned' and m.status = 'active'
  order by b.created_at, b.id
  limit 1;

  if v_branch is not null then
    select s.inventory_branch_id, s.pricing_branch_id
      into v_inventory_branch, v_pricing_branch
    from private.resolve_branch_sources(v_branch) s;

    with prod_rows as (
      select
        p.id,
        regexp_replace(btrim(regexp_replace(p.name, '\s+', ' ', 'g')), '[\x01-\x08\x0B\x0C\x0E-\x1F]', '', 'g') as name,
        regexp_replace(btrim(regexp_replace(coalesce(p.description, ''), '\s+', ' ', 'g')), '[\x01-\x08\x0B\x0C\x0E-\x1F]', '', 'g') as description,
        btrim(coalesce(p.image_urls[1], '')) as image,
        coalesce(bp.sale_price, p.price) as price,
        case when bp.id is not null then bp.offer_price else p.offer_price end as offer,
        btrim(coalesce(p.barcode, '')) as barcode,
        btrim(coalesce(p.manufacturer_name, '')) as brand,
        -- Same rule as isWeightedProduct (src/lib/productPurchase.ts): the price is per kilo.
        lower(btrim(coalesce(p.barcode_type, ''))) = 'scale'
          or lower(btrim(coalesce(p.unit_of_measure, ''))) in
            ('weight', 'kg', 'kgs', 'kilogram', 'kilograms', 'كيلو', 'كيلو جرام', 'كيلوجرام', 'كجم', 'كغ') as weighted,
        p.created_at
      from public.products p
      left join public.branch_product_pricing bp
        on bp.product_id = p.id and bp.branch_id = v_pricing_branch
      where p.catalog_scope = 'elmadawy'
        and p.owner_merchant_id is null
        and p.archived_at is null and not p.internal_use_only
        and private.inventory_available_quantity_v1(v_inventory_branch, p.id) > 0
    ), items as (
      select
        r.*,
        -- Product photos through the Cloudflare asset CDN, as the app and link previews do.
        case when r.image like v_storage || '%' and r.image not like '%?%'
              and substr(r.image, length(v_storage) + 1) ~ '^(products|images|banners|store)/'
             then v_cdn || '/' || substr(r.image, length(v_storage) + 1)
             else r.image end as photo,
        r.barcode ~ '^([0-9]{8}|[0-9]{12,14})$' and not r.weighted as has_gtin
      from prod_rows r
      where r.name <> '' and r.price > 0 and r.image like 'https://%'
    )
    select string_agg(
      xmlelement(name item,
        xmlelement(name "g:id", i.id::text),
        xmlelement(name "g:title", left(case when i.weighted then i.name || ' - بالكيلو' else i.name end, 150)),
        xmlelement(name "g:description", left(coalesce(nullif(i.description, ''),
          i.name || ' من ماركت المعداوي في الزعفران، الحامول. اطلبه من سوبر ماركو ويوصلك لحد البيت.'), 5000)),
        xmlelement(name "g:link", v_site || '/product/' || i.id::text),
        xmlelement(name "g:image_link", i.photo),
        xmlelement(name "g:availability", 'in_stock'),
        xmlelement(name "g:price", to_char(i.price, 'FM9999999990.00') || ' EGP'),
        case when i.offer > 0 and i.offer < i.price
             then xmlelement(name "g:sale_price", to_char(i.offer, 'FM9999999990.00') || ' EGP') end,
        case when i.weighted then xmlconcat(xmlelement(name "g:unit_pricing_measure", '1kg'),
                                            xmlelement(name "g:unit_pricing_base_measure", '1kg')) end,
        xmlelement(name "g:condition", 'new'),
        case when i.has_gtin then xmlelement(name "g:gtin", i.barcode) end,
        case when i.brand <> '' then xmlelement(name "g:brand", left(i.brand, 70)) end,
        case when not i.has_gtin and i.brand = '' then xmlelement(name "g:identifier_exists", 'no') end
      )::text, E'\n' order by i.created_at desc nulls last, i.id)
    into v_items
    from items i;
  end if;

  return '<?xml version="1.0" encoding="UTF-8"?>' || E'\n'
    || '<rss version="2.0" xmlns:g="http://base.google.com/ns/1.0">' || E'\n<channel>\n'
    || '<title>سوبر ماركو | ماركت المعداوي</title>' || E'\n'
    || '<link>' || v_site || '/</link>' || E'\n'
    || '<description>منتجات ماركت المعداوي في الزعفران، الحامول، كفر الشيخ</description>' || E'\n'
    || coalesce(v_items || E'\n', '')
    || E'</channel>\n</rss>\n';
end;
$$;

revoke all on function public.get_google_product_feed_v1(text, text) from public;
grant execute on function public.get_google_product_feed_v1(text, text) to anon, authenticated;
