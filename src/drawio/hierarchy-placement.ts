import { optimizeShelf } from "./placement-search.js";
import type { C4Model,C4Node } from "./c4ppr-types.js";
import type { Rect } from "./orthogonal.js";
import type { ExternalPlacement } from "./elk-placement.js";

export interface HierarchyOptions {aspect:number;gap:number;order:"affinity"|"source"|"crossing"}
interface Item {
  key:string; node?:C4Node; lane?:string; children:Item[]; parent?:Item;
  x:number;y:number;w:number;h:number;
}
/** Pack actual-sized siblings together, preserving the declared hierarchy.
 * Affinity derives only from source edges, not names, permissions or guessed
 * dependencies. Boundary endpoint descriptors are terminals, never boxes. */
export function hierarchyPlacement(model:C4Model,options:HierarchyOptions,
  size:(node:C4Node)=>{w:number;h:number},caption:(lane:string,width:number)=>number):ExternalPlacement{
  const {aspect,gap,order}=options;
  if(!Number.isFinite(aspect)||aspect<.4||aspect>3||!Number.isFinite(gap)||gap<48||gap>240)throw new Error("invalid hierarchy layout options");
  const item=(key:string):Item=>({key,children:[],x:0,y:0,w:0,h:0});
  const root=item("root"),lanes=new Map<string,Item>(),nodes=new Map<string,Item>();
  const names=model.lanes??[...new Set([...model.nodes.flatMap(n=>n.lane?[n.lane]:[]),...(model.laneParents??[]).flatMap(p=>[p.lane,p.parent]),...(model.boundaryMetadata??[]).map(m=>m.lane)])];
  for(const name of names)lanes.set(name,{...item("lane:"+name),lane:name});
  const parents=new Map((model.laneParents??[]).map(p=>[p.lane,p.parent]));
  const attach=(child:Item,parent:Item)=>{child.parent=parent;parent.children.push(child);};
  for(const [name,lane] of lanes)attach(lane,lanes.get(parents.get(name)??"")??root);
  for(const n of model.nodes){
    const parent=lanes.get(n.lane??"")??root;
    if(model.directBoundaryEndpoints&&n.kind==="boundary-endpoint"){nodes.set(n.id,parent);continue;}
    const leaf={...item("node:"+n.id),node:n,...size(n)};
    nodes.set(n.id,leaf);attach(leaf,parent);
  }
  const weights=new Map<Item,Map<Item,number>>();
  const ancestors=(n:Item)=>{const out:Item[]=[];for(let p:Item|undefined=n;p;p=p.parent)out.push(p);return out;};
  for(const e of model.edges){
    const a=nodes.get(e.from),b=nodes.get(e.to);if(!a||!b||a===b)continue;
    const pa=ancestors(a),pb=ancestors(b),lca=pa.find(p=>pb.includes(p));
    if(!lca)continue;
    const x=pa[pa.indexOf(lca)-1],y=pb[pb.indexOf(lca)-1];
    if(!x||!y||x===y)continue;
    for(const [s,t] of [[x,y],[y,x]] as const){
      const m=weights.get(s)??new Map<Item,number>();m.set(t,(m.get(t)??0)+1);weights.set(s,m);
    }
  }
  const affinity=(a:Item,b:Item)=>weights.get(a)?.get(b)??0;
  const degree=(a:Item)=>[...(weights.get(a)?.values()??[])].reduce((n,w)=>n+w,0);
  function pack(container:Item){
    if(container.node)return;
    const children=container.children;
    children.forEach(pack);
    const remaining=[...children],ordered:Item[]=[];
    if(order==="source")ordered.push(...remaining);
    else while(remaining.length){
      const last=ordered.at(-1);
      let best=0;
      for(let i=1;i<remaining.length;i++){
        const a=remaining[i]!,b=remaining[best]!;
        const score=(n:Item)=>(last?affinity(last,n)*1000:0)+degree(n);
        if(score(a)>score(b))best=i;
      }
      ordered.push(remaining.splice(best,1)[0]!);
    }
    // Evaluate several shelf widths locally; favor compactness and proximity
    // of connected siblings. Rectangles retain exact dimensions.
    const area=ordered.reduce((s,c)=>s+(c.w+gap)*(c.h+gap),0);
    const maxW=Math.max(1,...ordered.map(c=>c.w));
    const target=Math.max(maxW,Math.sqrt(area*aspect));
    let winner:{w:number;h:number;score:number;positions:{x:number;y:number}[]}|undefined;
    for(const factor of [.8,1,1.25,1.6]){
      const width=Math.max(maxW,target*factor);
      let x=0,y=0,rowH=0,w=0;
      const positions=ordered.map(c=>{
        if(x&&x+c.w>width){x=0;y+=rowH+gap;rowH=0;}
        const p={x,y};x+=c.w+gap;rowH=Math.max(rowH,c.h);w=Math.max(w,x-gap);return p;
      });
      const h=y+rowH;
      const indices=new Map(ordered.map((c,i)=>[c,i]));
      let wire=0;
      for(const [i,c] of ordered.entries())for(const [other,weight] of weights.get(c)??[]){
        const j=indices.get(other);if(j===undefined||j<=i)continue;
        const p=positions[i]!,q=positions[j]!;
        wire+=weight*(Math.abs(p.x+c.w/2-q.x-other.w/2)+Math.abs(p.y+c.h/2-q.y-other.h/2));
      }
      const ratio=Math.max(1,w)/Math.max(1,h);
      const score=w*h+wire*80+Math.max(1,w*h)*.12*Math.abs(Math.log(ratio/aspect));
      if(!winner||score<winner.score)winner={w,h,score,positions};
    }
    if(order==="crossing"&&ordered.length<=80){
      const indices=new Map(ordered.map((c,i)=>[c,i]));
      const links=ordered.flatMap((c,i)=>[...(weights.get(c)??[])].flatMap(([other,weight])=>{
        const j=indices.get(other);return j!==undefined&&j>i?[{a:i,b:j,weight}]:[];
      }));
      if(links.length&&links.length<=160){
        const optimized=optimizeShelf(ordered,links,aspect,gap);
        winner={w:optimized.w,h:optimized.h,score:optimized.score,positions:optimized.positions};
      }
    }
    const packed=winner!,isRoot=container===root,pad=isRoot?40:58;
    const w=Math.max(isRoot?1:280,packed.w+2*pad);
    const cap=isRoot?0:caption(container.lane!,w);
    const top=isRoot?pad:model.boundaryStyle==="footer"?pad:Math.max(pad,cap+25);
    const bottom=isRoot?pad:model.boundaryStyle==="footer"?Math.max(pad,cap+25):pad;
    ordered.forEach((c,i)=>{c.x=pad+packed.positions[i]!.x;c.y=top+packed.positions[i]!.y;});
    container.w=w;container.h=Math.max(isRoot?1:200,top+packed.h+bottom);
  }
  pack(root);
  const result:ExternalPlacement={nodes:Object.create(null),lanes:Object.create(null)};
  function visit(n:Item,x:number,y:number){
    const ax=x+n.x,ay=y+n.y,rect:Rect={x:ax,y:ay,w:n.w,h:n.h};
    if(n.node)result.nodes[n.node.id]=rect;
    else if(n.lane!==undefined)result.lanes[n.lane]=rect;
    for(const c of n.children)visit(c,ax,ay);
  }
  visit(root,0,0);
  return result;
}
