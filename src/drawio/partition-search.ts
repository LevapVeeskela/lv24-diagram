/** Deterministic capacity-constrained edge partition. Source indices are identity. */
export interface PartitionEdge {from:string;to:string}
export interface Part {ids:Set<string>;edgeIndices:number[]}
export function optimizePartitions(edges:readonly PartitionEdge[],order:readonly number[],maxNodes:number,maxEdges:number) {
  const ends=(i:number)=>[...new Set([edges[i]!.from,edges[i]!.to])];
  const part=():Part=>({ids:new Set(),edgeIndices:[]});
  const fits=(p:Part,i:number)=>p.edgeIndices.length<maxEdges&&p.ids.size+ends(i).filter(id=>!p.ids.has(id)).length<=maxNodes;
  const add=(p:Part,i:number)=>{ends(i).forEach(id=>p.ids.add(id));p.edgeIndices.push(i);};
  const baseline:Part[]=[];
  let current=part();
  for(const i of order){if(!fits(current,i)){baseline.push(current);current=part();}add(current,i);}
  if(current.edgeIndices.length)baseline.push(current);
  // Reuse an existing bin sharing endpoints instead of closing it permanently.
  function bestFit(indices:readonly number[]):Part[]{
    const result:Part[]=[],byNode=new Map<string,Set<number>>();
    const open=new Set<number>();
    for(const i of indices){
      const nodes=ends(i),related=new Set<number>();
      for(const id of nodes)for(const j of byNode.get(id)??[])if(open.has(j))related.add(j);
      let best=-1,score=-Infinity;
      const consider=(j:number)=>{
        const p=result[j]!;if(!fits(p,i))return;
        const overlap=nodes.filter(id=>p.ids.has(id)).length;
        const value=overlap*10000+p.edgeIndices.length*10+p.ids.size;
        if(value>score||(value===score&&j<best)){best=j;score=value;}
      };
      for(const j of related)consider(j);
      if(best<0)for(const j of open)consider(j);
      if(best<0){best=result.length;result.push(part());open.add(best);}
      const p=result[best]!;
      add(p,i);
      for(const id of nodes){const bins=byNode.get(id)??new Set<number>();bins.add(best);byNode.set(id,bins);}
      if(p.edgeIndices.length>=maxEdges)open.delete(best);
    }
    return result;
  }
  // Grow connected neighborhoods. Each edge is queued once per candidate;
  // a skipped frontier edge remains available as the next seed.
  function frontier(indices:readonly number[]):Part[]{
    const incident=new Map<string,number[]>();
    for(const i of indices)for(const id of ends(i)){const es=incident.get(id)??[];es.push(i);incident.set(id,es);}
    const pending=new Set(indices),result:Part[]=[];
    for(const seed of indices){
      if(!pending.has(seed))continue;
      const p=part(),queue:number[]=[],seen=new Set<number>();
      function take(i:number){
        pending.delete(i);add(p,i);
        for(const id of ends(i))for(const j of incident.get(id)??[])if(pending.has(j)&&!seen.has(j)){seen.add(j);queue.push(j);}
      }
      take(seed);
      while(p.edgeIndices.length<maxEdges){
        let best=-1,bestScore=-1;
        for(const i of queue){
          if(!pending.has(i)||!fits(p,i))continue;
          const score=ends(i).filter(id=>p.ids.has(id)).length;
          if(score>bestScore){best=i;bestScore=score;if(score===2)break;}
        }
        if(best<0)break;take(best);
      }
      result.push(p);
    }
    return result;
  }
  const stats=(parts:Part[])=>({pages:parts.length,nodeInstances:parts.reduce((n,p)=>n+p.ids.size,0)});
  const base=stats(baseline);
  const candidates=[{name:"legacy",parts:baseline},{name:"best-fit",parts:bestFit(order)},
    {name:"source-order",parts:bestFit(edges.map((_,i)=>i))},{name:"frontier",parts:frontier(order)},
    {name:"frontier-reverse",parts:frontier([...order].reverse())}].map(c=>({...c,...stats(c.parts)}));
  // Keep the legacy result if no candidate improves either objective without
  // worsening the other. No semantic edges are removed or merged.
  const winner=candidates.filter(c=>c.pages<=base.pages&&c.nodeInstances<=base.nodeInstances)
    .sort((a,b)=>a.pages-b.pages||a.nodeInstances-b.nodeInstances)[0]!;
  return {parts:winner.parts,strategy:winner.name,baseline:base,candidates:candidates.map(({parts:_,...c})=>c)};
}
