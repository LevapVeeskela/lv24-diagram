/** Deterministic, obstacle-aware orthogonal routing for diagram coordinates. */
import { labelAssociation } from "./label-association.js";
import { channelDeviation,type ChannelSlot } from "./channel-capacity.js";
import { routingChannels } from "./routing-channels.js";
import { buildObstacleGrid } from "./obstacle-grid.js";
export interface Point { x: number; y: number }
export interface Rect extends Point { w: number; h: number; ports?: readonly Point[]; inward?: boolean }
export interface RoutedEdge { points: Point[]; exit: Point; entry: Point; labelX: number }
const PAD = 18;
const same = (a: Point, b: Point) => a.x === b.x && a.y === b.y;
const length = (a: Point, b: Point) => Math.abs(a.x-b.x)+Math.abs(a.y-b.y);
export function segmentHitsRect(a: Point, b: Point, r: Rect): boolean {
  if (a.x === b.x) return a.x > r.x && a.x < r.x+r.w && Math.max(a.y,b.y)>r.y && Math.min(a.y,b.y)<r.y+r.h;
  if (a.y === b.y) return a.y > r.y && a.y < r.y+r.h && Math.max(a.x,b.x)>r.x && Math.min(a.x,b.x)<r.x+r.w;
  // Slab test for viewer-generated non-orthogonal segments. Touching the
  // boundary alone is allowed; intersection with open interior is not.
  let lo=0,hi=1;
  for(const [p,q,min,max] of [[a.x,b.x,r.x,r.x+r.w],[a.y,b.y,r.y,r.y+r.h]]){
    const delta=q!-p!;
    if(delta===0){if(p!<=min!||p!>=max!)return false;continue;}
    const t1=(min!-p!)/delta,t2=(max!-p!)/delta;
    lo=Math.max(lo,Math.min(t1,t2));hi=Math.min(hi,Math.max(t1,t2));
    if(lo>=hi)return false;
  }
  return hi>lo;
}
function compact(points: Point[]): Point[] {
  const out: Point[] = [];
  for (const p of points) {
    if (out.length && same(out[out.length-1]!,p)) continue;
    const a=out[out.length-2], b=out[out.length-1];
    if(a&&b&&((a.x===b.x&&b.x===p.x&&(b.y-a.y)*(p.y-b.y)>=0)||(a.y===b.y&&b.y===p.y&&(b.x-a.x)*(p.x-b.x)>=0))) out.pop();
    out.push(p);
  }
  return out;
}
export function portFractions(r:Rect,dense=false):readonly Point[]{
  return r.ports ?? [
    {x:1,y:.5},{x:0,y:.5},{x:.5,y:1},{x:.5,y:0},
    ...(dense?[.125,.25,.375,.625,.75,.875]:[.25,.75]).flatMap(p=>[{x:1,y:p},{x:0,y:p},{x:p,y:1},{x:p,y:0}])
  ];
}
function ports(r:Rect,dense=false){
  return portFractions(r,dense).map(f => ({
    fraction:f, point:{x:r.x+r.w*f.x,y:r.y+r.h*f.y},
    outer:{x:r.x+r.w*f.x+(f.x===0?-PAD:f.x===1?PAD:0)*(r.inward?-1:1),y:r.y+r.h*f.y+(f.y===0?-PAD:f.y===1?PAD:0)*(r.inward?-1:1)}
  }));
}
/** Routes use a rectangular visibility grid and A*; no segment may penetrate any node. */
export function routeOrthogonal(source: Rect, target: Rect, obstacles: readonly Rect[], used: readonly Point[][] = [], crossingPenalty=0,avoidShared=false,preferred?:{source:Point;target:Point},channels=false,slot?:ChannelSlot): RoutedEdge | undefined {
  const padded = obstacles.map(r=>({x:r.x-PAD,y:r.y-PAD,w:r.w+2*PAD,h:r.h+2*PAD}));
  const validPorts = (rect: Rect) => ports(rect,avoidShared||Boolean(preferred)).filter(p =>
    obstacles.every((r,i)=>r===rect || (!segmentHitsRect(p.point,p.outer,r) &&
      !(p.outer.x>padded[i]!.x && p.outer.x<padded[i]!.x+padded[i]!.w &&
        p.outer.y>padded[i]!.y && p.outer.y<padded[i]!.y+padded[i]!.h))));
  const sp=validPorts(source), tp=validPorts(target);
  if(!sp.length||!tp.length)return undefined;
  const extra=avoidShared?used.flatMap(p=>p):[];
  const tracks=channels?routingChannels(source,target):{xs:[],ys:[]};
  const xs=[...new Set([...tracks.xs,...(slot?.axis==="x"?[slot.track]:[]),...extra.flatMap(p=>[p.x-10,p.x+10]),...padded.flatMap(r=>[r.x,r.x+r.w]),...sp.map(p=>p.outer.x),...tp.map(p=>p.outer.x)])].sort((a,b)=>a-b);
  const ys=[...new Set([...tracks.ys,...(slot?.axis==="y"?[slot.track]:[]),...extra.flatMap(p=>[p.y-10,p.y+10]),...padded.flatMap(r=>[r.y,r.y+r.h]),...sp.map(p=>p.outer.y),...tp.map(p=>p.outer.y)])].sort((a,b)=>a-b);
  if(xs.length*ys.length>250000)return undefined;
  const blocked=buildObstacleGrid(xs,ys,padded);
  const width=xs.length, point=(i:number):Point=>({x:xs[i%width]!,y:ys[Math.floor(i/width)]!});
  const index=(p:Point)=>ys.indexOf(p.y)*width+xs.indexOf(p.x);
  const targets=new Map(tp.map(p=>[index(p.outer),p]));
  type Interval=readonly [number,number];
  const horizontal=new Map<number,Interval[]>(),vertical=new Map<number,Interval[]>();
  const add=(map:Map<number,Interval[]>,key:number,a:number,b:number)=>{
    const intervals=map.get(key)??[];intervals.push([Math.min(a,b),Math.max(a,b)]);map.set(key,intervals);
  };
  for(const path of used)for(let i=1;i<path.length;i++){
    const a=path[i-1]!,b=path[i]!;
    if(a.x===b.x)add(vertical,a.x,a.y,b.y);
    else if(a.y===b.y)add(horizontal,a.y,a.x,b.x);
  }
  const occupied=(a:Point,b:Point)=>{
    const v=a.x===b.x,intervals=(v?vertical:horizontal).get(v?a.x:a.y)??[];
    const lo=Math.min(v?a.y:a.x,v?b.y:b.x),hi=Math.max(v?a.y:a.x,v?b.y:b.x);
    return intervals.filter(([p,q])=>Math.min(q,hi)>Math.max(p,lo)).length;
  };
  // Count intersections anywhere along this grid step, not only at its
  // endpoint. Half-open traversal charges each proper crossing once.
  const hkeys=[...horizontal.keys()].sort((a,b)=>a-b),vkeys=[...vertical.keys()].sort((a,b)=>a-b);
  const crossings=(a:Point,b:Point)=>{
    if(!crossingPenalty)return 0;
    const v=a.x===b.x,map=v?horizontal:vertical,keys=v?hkeys:vkeys;
    const start=v?a.y:a.x,end=v?b.y:b.x,along=v?a.x:a.y;
    const lo=Math.min(start,end),hi=Math.max(start,end);
    let l=0,r=keys.length;
    while(l<r){const m=(l+r)>>1;if(keys[m]!<lo)l=m+1;else r=m;}
    let count=0;
    for(let i=l;i<keys.length&&keys[i]!<=hi;i++){
      const key=keys[i]!;
      if(key===start)continue;
      count+=(map.get(key)??[]).filter(([p,q])=>p<along&&along<q).length;
    }
    return count;
  };
  const nearCost=(a:Point,b:Point)=>{
    if(!channels)return 0;
    const v=a.x===b.x,axis=v?a.x:a.y,map=v?vertical:horizontal,keys=v?vkeys:hkeys;
    const lo=Math.min(v?a.y:a.x,v?b.y:b.x),hi=Math.max(v?a.y:a.x,v?b.y:b.x);
    let l=0,r=keys.length;
    while(l<r){const m=(l+r)>>1;if(keys[m]!<=axis-12)l=m+1;else r=m;}
    let cost=0;
    for(let i=l;i<keys.length&&keys[i]!<axis+12;i++){
      const k=keys[i]!,d=Math.abs(k-axis);if(!d)continue;
      for(const [p,q] of map.get(k)??[])cost+=Math.max(0,Math.min(q,hi)-Math.max(p,lo))*(12-d)/12;
    }
    return cost*3;
  };
  type State={i:number;dir:number;g:number;f:number;start:number;prev?:State};
  const heap:State[]=[];
  const push=(s:State)=>{let i=heap.push(s)-1;while(i){const p=(i-1)>>1;if(heap[p]!.f<=s.f)break;heap[i]=heap[p]!;i=p;}heap[i]=s;};
  const pop=()=>{const first=heap[0]!,last=heap.pop()!;if(heap.length){let i=0;while(2*i+1<heap.length){let j=2*i+1;if(j+1<heap.length&&heap[j+1]!.f<heap[j]!.f)j++;if(heap[j]!.f>=last.f)break;heap[i]=heap[j]!;i=j;}heap[i]=last;}return first;};
  const portUse=new Map<string,number>();
  const portKey=(p:Point)=>p.x+","+p.y;
  for(const path of used){
    if(!path.length)continue;
    for(const key of new Set([portKey(path[0]!),portKey(path[path.length-1]!)]))portUse.set(key,(portUse.get(key)??0)+240);
  }
  const portPenalty=(p:Point)=>portUse.get(portKey(p))??0;
  const preference=(p:Point,expected:Point|undefined)=>expected&&!same(p,expected)?240:0;
  const targetCosts=tp.map(t=>portPenalty(t.point)+preference(t.fraction,preferred?.target));
  const heuristicCache=new Float64Array(xs.length*ys.length).fill(-1);
  const heuristic=(i:number)=>{
    if(heuristicCache[i]!>=0)return heuristicCache[i]!;
    const p=point(i);
    let best=Infinity;
    for(let j=0;j<tp.length;j++)best=Math.min(best,length(p,tp[j]!.outer)+targetCosts[j]!);
    heuristicCache[i]=best;return best;
  };
  const best=new Map<number,number>();
  let goal:{state:State;end:typeof tp[number];cost:number}|undefined;
  const offer=(s:State)=>{const key=s.i*3+s.dir;if((best.get(key)??Infinity)<=s.g)return;best.set(key,s.g);push(s);};
  sp.forEach((p,start)=>{
    if(avoidShared&&occupied(p.point,p.outer))return;
    const g=portPenalty(p.point)+occupied(p.point,p.outer)*500+preference(p.fraction,preferred?.source);
    offer({i:index(p.outer),dir:2,g,f:g+heuristic(index(p.outer)),start});
  });
  while(heap.length){
    const s=pop(); if(best.get(s.i*3+s.dir)!==s.g)continue;
    if(preferred&&goal&&s.f>=goal.cost)break;
    const a=point(s.i), end=targets.get(s.i);
    if(end && (!avoidShared||!occupied(end.outer,end.point)) && !(source===target && same(sp[s.start]!.outer,end.outer))){
      if(preferred){
        const cost=s.g+portPenalty(end.point)+preference(end.fraction,preferred.target)+occupied(end.outer,end.point)*500;
        if(!goal||cost<goal.cost)goal={state:s,end,cost};
      }else{
      const chain:Point[]=[];for(let p:State|undefined=s;p;p=p.prev)chain.push(point(p.i));
      const start=sp[s.start]!;
      const all=compact([start.point,...chain.reverse(),end.point]);
      let total=0,max=0,mid=0;for(let i=1;i<all.length;i++){const d=length(all[i-1]!,all[i]!);if(d>max){max=d;mid=total+d/2;}total+=d;}
      return {points:all.slice(1,-1),exit:start.fraction,entry:end.fraction,labelX:total?2*mid/total-1:0};
      }
    }
    const col=s.i%width,row=Math.floor(s.i/width);
    for(const [dx,dy] of [[1,0],[-1,0],[0,1],[0,-1]] as const){
      const x=col+dx,y=row+dy;if(x<0||y<0||x>=width||y>=ys.length)continue;
      const i=y*width+x,b=point(i),dir=dx?0:1;
      if((dx?blocked.horizontal[Math.min(s.i,i)]:blocked.vertical[Math.min(s.i,i)])||(avoidShared&&occupied(a,b)))continue;
      const g=s.g+length(a,b)+(s.dir!==2&&s.dir!==dir?32:0)+occupied(a,b)*500+crossings(a,b)*crossingPenalty+nearCost(a,b)+channelDeviation(a,b,slot);
      offer({i,dir,g,f:g+heuristic(i),start:s.start,prev:s});
    }
  }
  if(goal){
    const {state,end}=goal,chain:Point[]=[];
    for(let p:State|undefined=state;p;p=p.prev)chain.push(point(p.i));
    const start=sp[state.start]!,all=compact([start.point,...chain.reverse(),end.point]);
    let total=0,max=0,mid=0;
    for(let i=1;i<all.length;i++){const d=length(all[i-1]!,all[i]!);if(d>max){max=d;mid=total+d/2;}total+=d;}
    return {points:all.slice(1,-1),exit:start.fraction,entry:end.fraction,labelX:total?2*mid/total-1:0};
  }
  return undefined;
}

export interface LabelPlacement {
  relativeX: number;
  offset: Point;
  box: Rect;
  crowded: boolean;
}

export function overlapArea(a: Rect, b: Rect): number {
  return Math.max(0, Math.min(a.x+a.w,b.x+b.w)-Math.max(a.x,b.x)) *
    Math.max(0, Math.min(a.y+a.h,b.y+b.h)-Math.max(a.y,b.y));
}

/** Select a deterministic label anchor and bounded offset, avoiding shapes and previous labels.
 * Width/height are estimates; a crowded result explicitly records that manual review is needed.
 */
function* labelCandidates(path: readonly Point[], size: {w:number; h:number}, blocked: readonly Rect[], otherPaths: readonly Point[][] = [], bounds?: Rect,associationAware=false):Generator<{placement:LabelPlacement;score:number}> {
  const segments=path.slice(1).map((b,i)=>({a:path[i]!,b,length:length(path[i]!,b)})).filter(s=>s.length>0);
  const total=segments.reduce((n,s)=>n+s.length,0);
  let walked=0;
  for(const s of segments){
    const horizontal=s.a.y===s.b.y;
    const count=Math.min(15,Math.max(3,Math.ceil(s.length/45)));
    for(let i=1;i<=count;i++){
      const f=i/(count+1);
      const anchor={x:s.a.x+(s.b.x-s.a.x)*f,y:s.a.y+(s.b.y-s.a.y)*f};
      for(const shift of [0,18,-18,36,-36,60,-60,90,-90,120,-120,160,-160]){
        const offset=horizontal?{x:0,y:shift}:{x:shift,y:0};
        const box={x:anchor.x+offset.x-size.w/2,y:anchor.y+offset.y-size.h/2,w:size.w,h:size.h};
        const area=blocked.reduce((n,r)=>n+overlapArea(box,r),0)+(bounds ? Math.max(0,box.w*box.h-overlapArea(box,bounds)) : 0); const occupied=area>1e-6?area:0;
        const crossings=otherPaths.reduce((n,points)=>n+points.slice(1).filter((p,j)=>segmentHitsRect(points[j]!,p,box)).length,0);
        const rel=total?2*(walked+s.length*f)/total-1:0;
        // Hard preference for clearance; then other-edge crossings, displacement and endpoint distance.
        const association=associationAware?labelAssociation(box,path,otherPaths):undefined;
        const score=(association?(Number(association.detached)+Number(association.ambiguous))*10000+association.own*2:0)+(occupied>0||crossings>0?1e9:0)+occupied*1000+crossings*100+Math.abs(shift)*1.1+Math.abs(rel)*20+60/(s.length+1);
        yield {score,placement:{relativeX:rel,offset,box,crowded:occupied>0||crossings>0}};
      }
    }
    walked+=s.length;
  }
}
export function placeEdgeLabel(path: readonly Point[], size: {w:number; h:number}, blocked: readonly Rect[], otherPaths: readonly Point[][] = [], bounds?: Rect,associationAware=false): LabelPlacement {
  let best:LabelPlacement|undefined,bestScore=Infinity;
  for(const c of labelCandidates(path,size,blocked,otherPaths,bounds,associationAware))if(c.score<bestScore){best=c.placement;bestScore=c.score;}
  const p=path[0]??{x:0,y:0};
  return best??{relativeX:0,offset:{x:0,y:0},box:{x:p.x-size.w/2,y:p.y-size.h/2,...size},crowded:true};
}
/** Individually valid, spatially diversified alternatives for bounded CSP. */
export function clearLabelChoices(path:Point[],size:{w:number;h:number},blocked:Rect[],otherPaths:Point[][],bounds:Rect,limit=24,associationAware=false):LabelPlacement[]{
  const all=[...labelCandidates(path,size,blocked,otherPaths,bounds,associationAware)].filter(c=>!c.placement.crowded).sort((a,b)=>a.score-b.score);
  const chosen:LabelPlacement[]=[];
  for(const {placement:p} of all){
    if(chosen.every(q=>overlapArea(q.box,p.box)<p.box.w*p.box.h*.75))chosen.push(p);
    if(chosen.length>=limit)break;
  }
  return chosen;
}
