/** Product tiles physically drawn in the original PDF; never infer a tile from a price. */
export type Frame={x:number;y:number;width:number;height:number};
type M=[number,number,number,number,number,number];
type Ops=Record<string,number>;
type OperatorList={fnArray:number[];argsArray:unknown[][]};
const identity: M=[1,0,0,1,0,0];
const mul=(a:M,b:M):M=>[a[0]*b[0]+a[2]*b[1],a[1]*b[0]+a[3]*b[1],a[0]*b[2]+a[2]*b[3],a[1]*b[2]+a[3]*b[3],a[0]*b[4]+a[2]*b[5]+a[4],a[1]*b[4]+a[3]*b[5]+a[5]];
export const contains=(f:Frame,b:Frame,eps=.5)=>b.x>=f.x-eps&&b.y>=f.y-eps&&b.x+b.width<=f.x+f.width+eps&&b.y+b.height<=f.y+f.height+eps;
const overlap=(a:Frame,b:Frame)=>Math.min(a.x+a.width,b.x+b.width)-Math.max(a.x,b.x)>.5&&Math.min(a.y+a.height,b.y+b.height)-Math.max(a.y,b.y)>.5;
const same=(a:Frame,b:Frame)=>Math.abs(a.x-b.x)<.5&&Math.abs(a.y-b.y)<.5&&Math.abs(a.width-b.width)<.5&&Math.abs(a.height-b.height)<.5;
export function sourceProductFrames(list:OperatorList,ops:Ops,view:number[]):Frame[]{
 let m:M=identity,stack:M[]=[],path:Frame|null=null;const boxes:Frame[]=[];
 const w=view[2]!-view[0]!,h=view[3]!-view[1]!;
 const fills=new Set([ops.fill,ops.eoFill,ops.fillStroke,ops.eoFillStroke,ops.closeFillStroke,ops.closeEOFillStroke]);
 const terminators=new Set([ops.endPath,ops.stroke,ops.closeStroke]);
 for(let i=0;i<list.fnArray.length;i++){
  const op=list.fnArray[i],a=list.argsArray[i];
  if(op===ops.save||op===ops.paintFormXObjectBegin){stack.push(m);if(op===ops.paintFormXObjectBegin&&a?.[0])m=mul(m,a[0] as M);}
  else if(op===ops.restore||op===ops.paintFormXObjectEnd)m=stack.pop()??identity;
  else if(op===ops.transform&&a)m=mul(m,a as M);
  else if(op===ops.constructPath){
   path=null;const codes=a?.[0] as ArrayLike<number>|undefined,b=a?.[2] as ArrayLike<number>|undefined;
   if(!codes||!b||b.length!==4||Math.abs(m[1])>.001||Math.abs(m[2])>.001)continue;
   const commands=Array.from(codes);
   const rounded=commands.length===9&&commands[0]===ops.moveTo&&commands[8]===ops.closePath&&commands.filter(n=>n===ops.curveTo).length===4&&commands.filter(n=>n===ops.lineTo).length===3;
   const rect=commands.length===1&&commands[0]===ops.rectangle;
   if(!rounded&&!rect)continue;
   const x0=m[0]*b[0]!+m[4],x1=m[0]*b[2]!+m[4],y0=m[3]*b[1]!+m[5],y1=m[3]*b[3]!+m[5];
   const f={x:Math.min(x0,x1),y:Math.min(y0,y1),width:Math.abs(x1-x0),height:Math.abs(y1-y0)};
   if(f.width>=w*.09&&f.width<=w*.48&&f.height>=h*.06&&f.height<=h*.48&&contains({x:view[0]!,y:view[1]!,width:w,height:h},f))path=f;
  }else if(op!==undefined&&fills.has(op)){if(path&&!boxes.some(b=>same(b,path!)))boxes.push(path);path=null;}
  else if(op!==undefined&&terminators.has(op))path=null;
 }
 // Only repeated, disjoint drawn tiles of the same dimensions, not decorative shapes.
 const groups=boxes.map(b=>boxes.filter(a=>Math.abs(a.width-b.width)<1&&Math.abs(a.height-b.height)<1)).map(g=>g.filter(b=>!g.some(a=>a!==b&&overlap(a,b)))).filter(g=>g.length>=3);
 groups.sort((a,b)=>b.reduce((v,f)=>v+f.width*f.height,0)-a.reduce((v,f)=>v+f.width*f.height,0));
 const result:Frame[]=[];for(const g of groups){if(g.some(f=>result.some(r=>overlap(r,f))))continue;result.push(...g);}return result;
}
export function uniqueFrame(frames:Frame[],evidence:Frame,anchor:{x:number;y:number},otherAnchors:{x:number;y:number}[]){
 const matches=frames.filter(f=>contains(f,evidence)&&contains(f,{...anchor,width:0,height:0})&&!otherAnchors.some(a=>(Math.abs(a.x-anchor.x)>.2||Math.abs(a.y-anchor.y)>.2)&&contains(f,{...a,width:0,height:0})));
 return matches.length===1?matches[0]:undefined;
}
