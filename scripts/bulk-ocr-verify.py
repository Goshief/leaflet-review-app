"""One-pass independent local raster OCR of source-card proposals. No writes or photo storage."""
import json,os,sys,subprocess,re,unicodedata,math,io,collections
from concurrent.futures import ThreadPoolExecutor,as_completed
from PIL import Image,ImageOps,ImageStat
from pathlib import Path
ROOT=Path.cwd()
os.environ['OMP_THREAD_LIMIT']='1'
def fold(s):
 return ' '.join(re.findall(r'[a-z0-9]+',unicodedata.normalize('NFD',s.lower()).encode('ascii','ignore').decode()))
def compact(s):return re.sub(r'\s+','',s).lower().replace('kč','').replace('kc','').replace(',-',',00').replace('–','-').replace('·',',')
def ocr(im,psm=7,whitelist=None):
 if im.width<1 or im.height<1:return ''
 if im.height<40:im=im.resize((max(1,round(im.width*55/im.height)),55))
 im=ImageOps.expand(im.convert('RGB'),border=12,fill='white')
 b=io.BytesIO();im.save(b,format='PNG')
 cmd=['tesseract','stdin','stdout','--tessdata-dir',str(ROOT/'tessdata'),'-l','ces+eng','--psm',str(psm)]
 if whitelist:cmd+=['-c','tessedit_char_whitelist='+whitelist]
 try:return subprocess.run(cmd,input=b.getvalue(),capture_output=True,timeout=10).stdout.decode(errors='replace').strip()
 except:return ''
def crop(img,view,b,pad=1):
 x0,y0,x1,y1=view;w,h=img.size
 x,y,bw,bh=(b[k] for k in ('x','y','width','height'))
 L=max(0,math.floor((x-x0-pad)*w/(x1-x0)));R=min(w,math.ceil((x+bw-x0+pad)*w/(x1-x0)))
 T=max(0,math.floor((y1-y-bh-pad)*h/(y1-y0)));B=min(h,math.ceil((y1-y+pad)*h/(y1-y0)))
 return img.crop((L,T,R,B))
def exact_price(s,value):
 s=compact(s).strip('•▪')
 if not re.fullmatch(r'\d{1,4}[,.]\d{2}',s):return False
 try:return abs(float(s.replace(',','.'))-value)<.00001
 except:return False
def digits_from_superscript(im):
 # Independent geometric decimal segmentation. Reject if a glyph is ambiguous or
 # printed cents do not form the last two smaller top-aligned glyphs.
 rgb=im.convert('RGB');w,h=rgb.size;pixels=list(rgb.getdata())
 if w<15 or h<15:return None
 masks=[]
 red=Image.new('L',(w,h));red.putdata([0 if r>g*1.35 and r>b*1.15 and g<180 else 255 for r,g,b in pixels]);masks.append(red)
 gray=rgb.convert('L');med=ImageStat.Stat(gray).median[0]
 for threshold in (95,140,190):
  masks.append(gray.point(lambda v:0 if v<threshold else 255))
  if med<150:masks.append(gray.point(lambda v:0 if v>max(threshold,195) else 255))
 answers=set()
 for mask in masks:
  a=mask.load()
  for y in range(h):
   if sum(a[x,y]==0 for x in range(w))>.83*w:
    for x in range(w):a[x,y]=255
  xs=[sum(a[x,y]==0 for y in range(h)) for x in range(w)]
  spans=[];start=None
  for x,n in enumerate(xs+[0]):
   if n>max(1,h*.025) and start is None:start=x
   if n<=max(1,h*.025) and start is not None:
    if x-start>=2:spans.append((start,x))
    start=None
  if not 3<=len(spans)<=6:continue
  digits=[];boxes=[]
  for l,r in spans:
   g=mask.crop((l,0,r,h));bb=ImageOps.invert(g).getbbox()
   if not bb:break
   g=g.crop(bb);boxes.append(bb)
   if g.height<8 or g.width/g.height>1.1:break
   g=g.resize((max(1,round(g.width*100/g.height)),100))
   char=ocr(g,8,'0123456789')
   if not re.fullmatch('[0-9]',char):break
   digits.append(char)
  if len(digits)!=len(spans):continue
  hs=[b[3]-b[1] for b in boxes];big=hs[:-2];small=hs[-2:]
  if not big or min(big)<max(big)*.8 or min(small)<max(small)*.78 or not (.3<=min(small)/max(big)<=max(small)/min(big)<=.8):continue
  if abs(boxes[-1][1]-boxes[-2][1])>max(big)*.15 or max(b[1] for b in boxes[-2:])>min(b[1] for b in boxes[:-2])+max(big)*.25:continue
  answers.add(''.join(digits[:-2])+','+''.join(digits[-2:]))
 return next(iter(answers)) if len(answers)==1 else None
def expr_pack(s,q,u):
 s=unicodedata.normalize('NFC',s).lower().strip('[]|© ' )
 m=re.fullmatch(r'\s*[•·▪]?\s*(\d+(?:[,.]\d+)?)\s*(kg|g|ml|l|ks)\s*',s)
 return bool(m and m[2]==u and abs(float(m[1].replace(',','.'))-q)<1e-8)
def expr_unit(s,val,basis):
 s=unicodedata.normalize('NFC',s).lower().replace(' ','').replace('kč','kc').strip('•·▪©()[]|')
 # Kaufland uses (=100 g 46,60), not the equality suffix.
 k=re.fullmatch(r'=(1kg|100g|1l|100ml|1ks)(\d+(?:[,.]\d{1,2})?)',s)
 if k:return k[1]==basis and abs(float(k[2].replace(',','.'))-val)<1e-8
 m=re.fullmatch(r'(1kg|100g|1l|100ml|1ks)=(\d+(?:[,.]\d{1,2})?)',s)
 if not m:m=re.fullmatch(r'(1kg|100g|1l|100ml|1ks)(\d+(?:[,.]\d{1,2})?)kc',s)
 if not m:
  k=re.fullmatch(r'(\d+(?:[,.]\d{1,2})?)kc[=/](1kg|100g|1l|100ml|1ks)',s)
  if k:return k[2]==basis and abs(float(k[1].replace(',','.'))-val)<1e-8
  return False
 # suffix Kč optional only in first syntax
 return m[1]==basis and abs(float(m[2].replace(',','.'))-val)<1e-8
# fix suffix for equations
def unit_matches(s,val,basis):
 ss=s.strip();return expr_unit(ss,val,basis) or (ss.lower().endswith(('kč','kc')) and expr_unit(ss[:-2],val,basis))
risk=re.compile(r'clubcard|xtra|\bklub(?:em|ová|u)?\b|s\s+kartou|bez\s+karty|kup[oó]n|aplikac[ií]|při\s+koupi|max\.?\s*\d+|zdarma|nabídka\s+platí',re.I)
def check_page(group):
 d=group[0]['doc'];n=group[0]['page'];res=[]
 try:
  r=subprocess.run(['pdftoppm','-f',str(n),'-l',str(n),'-scale-to','4000','-cropbox','-png','-singlefile',d['file']],capture_output=True,timeout=35)
  if r.returncode:raise ValueError('render failed')
  image=Image.open(io.BytesIO(r.stdout)).convert('RGB')
  for x in group:
   c=x['card'];v=x['source_view'];out={'id':x['old']['id'],'retailer':d['retailer_id'],'name':c['name'],'price':c['price'],'pass':False}
   # Name must be independently read, with all words/digits preserved.
   name=ocr(crop(image,v,c['nameBox'],1.2),6)
   out['name_ocr']=name
   joint_pack=None
   if c.get('jointNamePack'):
    m=re.search(r'(\d+(?:[,.]\d+)?)\s*(kg|g|ml|l|ks)\s*$',name,re.I)
    if m and expr_pack(m[0],c['packQty'],c['packUnit']):
     joint_pack=m[0];name=name[:m.start()].strip()

   if not fold(name) or fold(name).replace(' ','')!=fold(c['name']).replace(' ',''):
    out['reason']='name_mismatch';res.append(out);continue
   if c.get('jointPackUnit'):
    raw=ocr(crop(image,v,c['packBox'],1.0),7)
    out['joint_pack_unit_ocr']=raw
    m=re.match(r'^\s*(\d+(?:[,.]\d+)?)\s*(kg|g|ml|l|ks)\s*(?:[-–]\s*)?(?:balení\s*)?[,;•]\s*(.+)$',raw,re.I)
    if m and expr_pack(m[1]+' '+m[2],c['packQty'],c['packUnit']) and unit_matches(m[3],c['unitPrice'],c['unitBasis'].replace(' ','')):
     joint_pack=m[1]+' '+m[2];joint_unit=m[3]
    else:
     out['reason']='joint_pack_unit_mismatch';res.append(out);continue
   else:joint_unit=None
   pack=joint_pack or ocr(crop(image,v,c['packBox'],1.0),7);out['pack_ocr']=pack
   if not expr_pack(pack,c['packQty'],c['packUnit']):
    pack=ocr(crop(image,v,c['packBox'],0),7);out['pack_ocr_retry']=pack
   if not expr_pack(pack,c['packQty'],c['packUnit']):
    out['reason']='pack_mismatch';res.append(out);continue
   unit=joint_unit or ocr(crop(image,v,c['unitBox'],1.0),7);out['unit_ocr']=unit
   if not unit_matches(unit,c['unitPrice'],c['unitBasis'].replace(' ','')):
    unit=ocr(crop(image,v,c['unitBox'],0),7);out['unit_ocr_retry']=unit
   if not unit_matches(unit,c['unitPrice'],c['unitBasis'].replace(' ','')):
    out['reason']='unit_mismatch';res.append(out);continue
   pimg=crop(image,v,c['priceBox'],.5);price=ocr(pimg,7);out['price_ocr']=price
   if not exact_price(price,c['price']):
    price2=ocr(pimg,8,'0123456789,.-');out['price_ocr_retry']=price2
    if exact_price(price2,c['price']):price=price2
    else:
     price=digits_from_superscript(pimg);out['price_digits']=price
   if not price or not exact_price(price,c['price']):
    # Alternative independent numerical proof: the OCR-confirmed *printed* unit
    # price and pack must uniquely imply the native exact sale price to a cent.
    # Never accept a contrary independently recognized complete price.
    if any(re.fullmatch(r'\d{1,4}[,.]\d{2}',compact(z or '')) and not exact_price(z,c['price']) for z in [out['price_ocr'],out.get('price_ocr_retry'),price]):
     out['reason']='price_conflict';res.append(out);continue
    units={'g':('mass',1),'kg':('mass',1000),'ml':('vol',1),'l':('vol',1000),'ks':('count',1)}
    bm=re.fullmatch(r'(\d+)(kg|g|ml|l|ks)',c['unitBasis'].replace(' ',''))
    q=c['packQty']*units[c['packUnit']][1]/(int(bm[1])*units[bm[2]][1]) if bm and units[c['packUnit']][0]==units[bm[2]][0] else 0
    low=(c['unitPrice']-0.005)*q;high=(c['unitPrice']+0.005)*q
    cents=list(range(math.ceil(low*100-1e-7),math.ceil(high*100-1e-7))) if q>0 and q<=1 else []
    if cents!=[round(c['price']*100)]:
     out['reason']='price_mismatch';res.append(out);continue
    out['price_proof']='exact_pdf_sale_and_independent_unique_unit_arithmetic'
   else:out['price_proof']='exact_pdf_and_raster_sale'

   if d['retailer_id']=='billa':
    pixels=list(pimg.convert('RGB').getdata());red=sum(r>g*1.35 and r>b*1.15 and g<180 for r,g,b in pixels);green=sum(g>r*1.35 and g>b*1.15 and r<180 for r,g,b in pixels)
    if red<.02*len(pixels) or green>red*.2:
     out['reason']='price_color_condition';res.append(out);continue
   # Check wider card pixels for graphically printed conditional tags.
   card=ocr(crop(image,v,c['sourceBox'],18),11)
   out['region_ocr']=card
   if risk.search(card) or risk.search(x['nearbyText']):
    out['reason']='condition';res.append(out);continue
   # If an explicit variant label is present, require it to occur in image OCR.
   if c.get('variant') and fold(c['variant']) not in fold(card):
    out['reason']='variant_unclear';res.append(out);continue
   # Text layer name must cover the entire local printed identity. Don't drop a
   # separately printed brand or descriptor simply because it is not aligned.
   residual=fold(x['nearbyText'])
   for token in [fold(c['name']),fold(c.get('variant') or ''),'nase cena','bezna cena','super cena','jedinecna nabidka','neporazitelne','akcni cena','akce']:
    if token:residual=residual.replace(token,' ')
   leftovers=[word for word in residual.split() if word.isalpha() and len(word)>=3 and word not in ('kce','baleni','pouze','kč','prumer')]
   if leftovers:
    out['reason']='incomplete_or_competing_identity';out['residual_tokens']=leftovers;res.append(out);continue
   out['pass']=True;out['reason']='verified_fields';res.append(out)
 except Exception as e:
  for x in group:res.append({'id':x['old']['id'],'retailer':d['retailer_id'],'pass':False,'reason':'render_or_ocr_failure','error':str(e)[:150]})
 return res
def main():
 props=json.load(open('bulk/proposals.json'));groups=collections.defaultdict(list)
 for p in props:groups[(p['doc']['id'],p['page'])].append(p)
 out=[];print('PROPOSALS',len(props),'PAGES',len(groups),flush=True)
 with ThreadPoolExecutor(max_workers=5) as pool:
  pending=[pool.submit(check_page,g) for g in groups.values()]
  for f in as_completed(pending):
   res=f.result();out+=res;print(json.dumps({'done':len(out),'total':len(props),'passed':sum(x['pass'] for x in out)}),flush=True)
   with open('bulk/verified.json','w') as wf:json.dump(out,wf,ensure_ascii=False)
 print(collections.Counter(x['reason'] for x in out),flush=True)
if __name__=='__main__':main()
