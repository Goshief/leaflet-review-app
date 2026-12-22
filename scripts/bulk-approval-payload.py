import json,re,collections
from pathlib import Path
base=Path('bulk')
batch=[]
for vf,pf in [('verified','proposals')]:
    p={a['old']['id']:a for a in json.loads((base/(pf+'.json')).read_text())}
    for v in json.loads((base/(vf+'.json')).read_text()):
        if not v['pass']: continue
        a=p[v['id']]; c=a['card']; name=c['name']
        # Normalize only known PDF character fragmentation and trailing pack labels.
        for old,new in [('P rosciutto','Prosciutto'),('S měs','Směs'),('F ilety','Filety'),('S telivo','Stelivo'),('BA N DERAS','BANDERAS'),('TO N INO','TONINO'),('CA L VIN','CALVIN')]: name=name.replace(old,new)
        name=re.sub(r'\s+(?:balení,|cena za|balené\s*\|)\s*$','',name).strip(' ,|•')
        if name in ['Lay’s','Veselá kráva','Smetanito','Peptide Power pleťový krém']: continue
        c['name']=name
        doc=a['doc'];old=a['old']
        batch.append(dict(id=old['id'],leaflet_id=doc['id'],retailer=doc['retailer_id'],page=a['page'],updated=old['updated_at'],old_price_bbox=old.get('price_bbox'),source_url=doc['source_url'],valid_from=doc['valid_from'],valid_to=doc['valid_to'],source_hash=a['source_text_hash'],sha=a['source_sha256'],card=c,ocr=v))
(base/'publish-batch.json').write_text(json.dumps(batch,ensure_ascii=False,separators=(',',':')))
print(len(batch),collections.Counter(x['retailer'] for x in batch))
