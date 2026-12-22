-- Server-only, transactional publication of independently verified leaflet offers.
-- No data is changed just by installing this function.
create or replace function public.approve_printed_leaflet_candidate(
  p_candidate_id uuid, p_expected_updated_at timestamptz, p_dry_run boolean default true
) returns jsonb
language plpgsql security invoker set search_path = ''
as $$
declare
 c public.leaflet_item_candidates%rowtype;
 d public.leaflet_documents%rowtype;
 saved public.leaflet_item_candidates%rowtype;
 raw_id bigint;
 quantity_in_basis numeric;
 proof jsonb;
 today date := (now() at time zone 'Europe/Prague')::date;
begin
 select * into c from public.leaflet_item_candidates where id=p_candidate_id for update;
 if not found then return jsonb_build_object('state','blocked','reason','missing_candidate'); end if;
 if c.status='approved' and c.approved_offer_id is not null then
   return jsonb_build_object('state','already_approved','offer_id',c.approved_offer_id);
 end if;
 if c.updated_at is distinct from p_expected_updated_at or c.status <> 'unreviewed'
    or c.field_evidence ? 'manual_edit' or c.approved_offer_id is not null then
   return jsonb_build_object('state','blocked','reason','changed_or_protected');
 end if;
 select * into d from public.leaflet_documents where id=c.leaflet_id for update;
 if not found or d.import_id is null or d.retailer_id not in ('albert','billa','kaufland','lidl','penny','rossmann','tesco','teta')
    or d.valid_from is null or d.valid_to is null or today not between d.valid_from and d.valid_to
    or c.leaflet_valid_from is distinct from d.valid_from or c.leaflet_valid_to is distinct from d.valid_to
    or c.item_valid_from is not null or c.item_valid_to is not null
    or d.page_count is null or c.page_no not between 1 and d.page_count then
   return jsonb_build_object('state','blocked','reason','edition_or_validity');
 end if;
 proof := c.extraction_payload->'printed_verification';
 if proof->>'version' is distinct from 'printed-offer-v1' or proof->'pass' is distinct from 'true'::jsonb
    or proof->>'profile' is distinct from d.retailer_id
    or proof->'edition_verified' is distinct from 'true'::jsonb
    or proof->>'document_id' is distinct from d.id::text
    or proof->>'source_url' is distinct from d.source_url
    or coalesce(proof->>'source_sha256','') !~ '^[a-f0-9]{64}$'
    or proof->'reasons' is distinct from '[]'::jsonb
    or c.source_bbox is null or c.field_evidence->'product_name' is null or c.field_evidence->'price_sale' is null then
   return jsonb_build_object('state','blocked','reason','missing_source_verification');
 end if;
 if c.price_sale is null or c.price_sale<=0 or c.product_name is null or length(btrim(c.product_name))<3
    or c.loyalty_required is true or c.price_loyalty is not null or c.price_without_loyalty is not null
    or c.minimum_quantity is not null or c.promo_condition is not null or c.promo_label is not null
    or c.pack_qty is distinct from 1 or c.pack_unit_qty is null or c.pack_unit_qty<=0
    or c.price_per_unit is null or c.price_per_unit<=0 then
   return jsonb_build_object('state','blocked','reason','unsupported_or_conditional_offer');
 end if;
 quantity_in_basis := case
  when regexp_replace(lower(c.price_per_unit_unit),'\\s','','g')='1kg' and c.pack_unit='g' then c.pack_unit_qty/1000
  when regexp_replace(lower(c.price_per_unit_unit),'\\s','','g')='1kg' and c.pack_unit='kg' then c.pack_unit_qty
  when regexp_replace(lower(c.price_per_unit_unit),'\\s','','g')='100g' and c.pack_unit='g' then c.pack_unit_qty/100
  when regexp_replace(lower(c.price_per_unit_unit),'\\s','','g')='100g' and c.pack_unit='kg' then c.pack_unit_qty*10
  when regexp_replace(lower(c.price_per_unit_unit),'\\s','','g')='1l' and c.pack_unit='ml' then c.pack_unit_qty/1000
  when regexp_replace(lower(c.price_per_unit_unit),'\\s','','g')='1l' and c.pack_unit='l' then c.pack_unit_qty
  when regexp_replace(lower(c.price_per_unit_unit),'\\s','','g')='100ml' and c.pack_unit='ml' then c.pack_unit_qty/100
  when regexp_replace(lower(c.price_per_unit_unit),'\\s','','g')='100ml' and c.pack_unit='l' then c.pack_unit_qty*10
  when regexp_replace(lower(c.price_per_unit_unit),'\\s','','g')='1ks' and c.pack_unit='ks' then c.pack_unit_qty
  else null end;
 if quantity_in_basis is null or abs(quantity_in_basis*c.price_per_unit-c.price_sale)>greatest(.025,quantity_in_basis*.005+.01) then
  return jsonb_build_object('state','blocked','reason','unit_arithmetic');
 end if;
 -- Existing explicit operator decisions and existing raw offers are not overwritten.
 if exists(select 1 from public.offers_raw r where r.leaflet_id=d.id and
     (strpos(coalesce(r.notes,''),'leaflet_candidate:'||c.id::text)>0
      or (lower(btrim(r.extracted_name))=lower(btrim(c.product_name)) and r.price_total=c.price_sale
       and r.pack_unit is not distinct from c.pack_unit and r.pack_unit_qty is not distinct from c.pack_unit_qty))) then
   return jsonb_build_object('state','blocked','reason','existing_offer');
 end if;
 if coalesce(p_dry_run,true) then return jsonb_build_object('state','would_approve'); end if;
 insert into public.offers_raw(import_id,store_id,source_type,source_url,leaflet_id,valid_from,valid_to,
  extracted_name,brand,price_total,price_standard,currency,pack_qty,pack_unit,pack_unit_qty,
  has_loyalty_card_price,notes)
 values(d.import_id,d.retailer_id,'leaflet',d.source_url,d.id,d.valid_from,d.valid_to,
  c.product_name,c.brand,c.price_sale,null,'CZK',c.pack_qty,c.pack_unit,c.pack_unit_qty,
  false,'leaflet_candidate:'||c.id::text||' | page:'||c.page_no::text||' | printed-offer-v1')
 returning id into raw_id;
 update public.leaflet_item_candidates set status='approved',approved_offer_id=raw_id,reviewed_at=now(),
    updated_at=now(),review_reason='Automaticky schváleno na základě nezávislé kontroly tištěných údajů.'
 where id=c.id returning * into saved;
 insert into public.leaflet_item_review_audit(candidate_id,action,previous_payload,next_payload,note)
 values(c.id,'approved',to_jsonb(c),to_jsonb(saved),'Automatická kontrola zdroje, název, cena, balení a jednotkový přepočet.');
 update public.leaflet_documents set
  candidate_count=(select count(*) from public.leaflet_item_candidates where leaflet_id=d.id),
  approved_count=(select count(*) from public.leaflet_item_candidates where leaflet_id=d.id and status='approved'),
  unreviewed_count=(select count(*) from public.leaflet_item_candidates where leaflet_id=d.id and status in ('unreviewed','needs_reread')),
  quarantine_count=(select count(*) from public.leaflet_item_candidates where leaflet_id=d.id and status='quarantine'),
  rejected_count=(select count(*) from public.leaflet_item_candidates where leaflet_id=d.id and status='rejected'),
  updated_at=now() where id=d.id;
 return jsonb_build_object('state','approved','offer_id',raw_id);
end;
$$;
revoke all on function public.approve_printed_leaflet_candidate(uuid,timestamptz,boolean) from public,anon,authenticated;
grant execute on function public.approve_printed_leaflet_candidate(uuid,timestamptz,boolean) to service_role;
