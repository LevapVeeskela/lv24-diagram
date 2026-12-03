import type { C4Model } from "./c4ppr-types.js";

/** Minimize weighted inter-group grid distance using deterministic best-improvement
 * swaps. The original order remains the starting point; no semantic change. */
export function orderBoundaries(names:readonly string[],columns:number,model:C4Model):string[]{
  if(names.length<2||names.length>30)return [...names];
  const members=new Set(names),parent=new Map((model.laneParents??[]).map(p=>[p.lane,p.parent]));
  const owner=(lane:string|undefined)=>{
    for(let i=0;lane&&i<7;i++,lane=parent.get(lane))if(members.has(lane))return lane;
    return undefined;
  };
  const owners=new Map(model.nodes.map(n=>[n.id,owner(n.lane)]));
  const pairs=new Map<string, {a:string;b:string;w:number}>();
  for(const e of model.edges){
    const a=owners.get(e.from),b=owners.get(e.to);
    if(!a||!b||a===b)continue;
    const [x,y]=a<b?[a,b]:[b,a],key=JSON.stringify([x,y]);
    const pair=pairs.get(key)??{a:x!,b:y!,w:0};pair.w++;pairs.set(key,pair);
  }
  const order=[...names],pos=new Map(order.map((n,i)=>[n,i]));
  const distance=(a:number,b:number)=>Math.abs(a%columns-b%columns)+Math.abs(Math.floor(a/columns)-Math.floor(b/columns));
  const score=()=>[...pairs.values()].reduce((s,p)=>s+p.w*distance(pos.get(p.a)!,pos.get(p.b)!),0);
  const swap=(i:number,j:number)=>{const a=order[i]!,b=order[j]!;order[i]=b;order[j]=a;pos.set(a,j);pos.set(b,i);};
  for(let pass=0;pass<Math.min(12,names.length);pass++){
    let best=score(),bi=-1,bj=-1;
    for(let i=0;i<order.length;i++)for(let j=i+1;j<order.length;j++){
      swap(i,j);const s=score();swap(i,j);
      if(s<best){best=s;bi=i;bj=j;}
    }
    if(bi<0)break;swap(bi,bj);
  }
  return order;
}
