CREATE TEMP TABLE bulk_ocr_results (candidate_id uuid, retailer text, name text, state text, reason text, offer_id bigint) ON COMMIT DROP;
DO $apply$
DECLARE a jsonb; k jsonb; o jsonb; c public.leaflet_item_candidates%rowtype; saved public.leaflet_item_candidates%rowtype; d public.leaflet_documents%rowtype; v_name text; res jsonb;
BEGIN
FOR a IN SELECT value FROM jsonb_array_elements($payload$__VERIFIED_BATCH__$payload$::jsonb) LOOP
 BEGIN
 k:=a->'card'; o:=a->'ocr'; v_name:=k->>'name'; IF k->>'variant' IS NOT NULL THEN v_name:=v_name||' ('||(k->>'variant')||')'; END IF;
 SELECT * INTO c FROM public.leaflet_item_candidates WHERE id=(a->>'id')::uuid FOR UPDATE;
 IF NOT FOUND OR c.updated_at IS DISTINCT FROM (a->>'updated')::timestamptz OR c.status NOT IN ('unreviewed','quarantine') OR c.reviewed_at IS NOT NULL OR c.approved_offer_id IS NOT NULL OR coalesce(c.field_evidence,'{}'::jsonb)?'manual_edit' OR c.price_sale IS DISTINCT FROM (k->>'price')::numeric OR c.field_evidence->'price_sale'->'bbox' IS DISTINCT FROM nullif(a->'old_price_bbox','null'::jsonb) THEN 
    RAISE EXCEPTION 'changed_or_protected'; END IF;
 SELECT * INTO d FROM public.leaflet_documents WHERE id=c.leaflet_id FOR UPDATE;
 IF NOT FOUND OR d.id IS DISTINCT FROM (a->>'leaflet_id')::uuid OR d.retailer_id IS DISTINCT FROM a->>'retailer' OR d.source_url IS DISTINCT FROM a->>'source_url' OR d.valid_from IS DISTINCT FROM (a->>'valid_from')::date OR d.valid_to IS DISTINCT FROM (a->>'valid_to')::date OR c.page_no IS DISTINCT FROM (a->>'page')::int OR NOT EXISTS(SELECT 1 FROM public.leaflet_page_processing p WHERE p.leaflet_id=d.id AND p.page_no=c.page_no AND p.status='completed' AND p.source_text_hash=a->>'source_hash') THEN RAISE EXCEPTION 'edition_or_page_changed'; END IF;
 IF c.loyalty_required IS TRUE OR c.price_loyalty IS NOT NULL OR c.price_without_loyalty IS NOT NULL OR c.minimum_quantity IS NOT NULL OR c.promo_condition IS NOT NULL OR c.promo_label IS NOT NULL OR c.item_valid_from IS NOT NULL OR c.item_valid_to IS NOT NULL THEN RAISE EXCEPTION 'original_conditional_offer'; END IF;
 IF EXISTS(SELECT 1 FROM public.offers_raw r WHERE r.store_id=d.retailer_id AND r.valid_from<=d.valid_to AND r.valid_to>=d.valid_from AND lower(btrim(split_part(r.extracted_name,' (',1)))=lower(btrim(k->>'name')) AND r.price_total=(k->>'price')::numeric AND r.pack_unit=k->>'packUnit' AND r.pack_unit_qty=(k->>'packQty')::numeric) THEN RAISE EXCEPTION 'overlapping_existing_offer'; END IF;
 UPDATE public.leaflet_item_candidates SET product_name=v_name,brand=null,variant=k->>'variant',pack_qty=1,pack_unit=k->>'packUnit',pack_unit_qty=(k->>'packQty')::numeric,pack_text=(k->>'packQty')||' '||(k->>'packUnit'),price_sale=(k->>'price')::numeric,price_standard=null,price_per_unit=(k->>'unitPrice')::numeric,price_per_unit_unit=replace(k->>'unitBasis',' ',''),loyalty_required=false,source_bbox=k->'sourceBox',source_text=k->>'sourceText',status='unreviewed',review_reason='Ověřeno bezplatným OCR a tištěnou jednotkovou cenou.',revision=revision+1,updated_at=clock_timestamp(),
 field_evidence=jsonb_build_object('product_name',jsonb_build_object('raw_text',v_name,'bbox',k->'nameBox','source','pdf_text_and_raster'),'price_sale',jsonb_build_object('raw_text',k->>'price','bbox',k->'priceBox','source','pdf_text_and_raster'),'pack_unit_qty',jsonb_build_object('raw_text',(k->>'packQty')||' '||(k->>'packUnit'),'bbox',k->'packBox'),'price_per_unit',jsonb_build_object('raw_text',(k->>'unitPrice')||'/'||(k->>'unitBasis'),'bbox',k->'unitBox')),
 extraction_payload=(coalesce(extraction_payload,'{}'::jsonb)-'name_candidates')||jsonb_build_object('printed_verification',jsonb_build_object('version','printed-offer-v1','profile',d.retailer_id,'pass',true,'edition_verified',true,'document_id',d.id::text,'source_url',d.source_url,'source_sha256',a->>'sha','source_text_hash',a->>'source_hash','reasons','[]'::jsonb,'method','free_tesseract_independent_pdf_fields','ocr',o))
 WHERE id=c.id RETURNING * INTO saved;
 INSERT INTO public.leaflet_item_review_audit(candidate_id,action,previous_payload,next_payload,note) VALUES(c.id,'reread',to_jsonb(c),to_jsonb(saved),'Hromadná nezávislá kontrola originálního PDF a bezplatného OCR');
 res:=public.approve_printed_leaflet_candidate(saved.id,saved.updated_at,true);
 IF res->>'state'<>'would_approve' THEN RAISE EXCEPTION 'dry_run: %',res; END IF;
 res:=public.approve_printed_leaflet_candidate(saved.id,saved.updated_at,false);
 IF res->>'state'<>'approved' THEN RAISE EXCEPTION 'approval: %',res; END IF;
 INSERT INTO bulk_ocr_results VALUES(c.id,d.retailer_id,v_name,'approved',null,(res->>'offer_id')::bigint);
 EXCEPTION WHEN OTHERS THEN INSERT INTO bulk_ocr_results VALUES((a->>'id')::uuid,a->>'retailer',a->'card'->>'name','blocked',SQLERRM,null);
 END;
END LOOP;
END $apply$;
SELECT retailer,state,reason,count(*) AS count FROM bulk_ocr_results GROUP BY retailer,state,reason ORDER BY retailer,state,reason;