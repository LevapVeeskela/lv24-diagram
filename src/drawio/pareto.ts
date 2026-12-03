/** Deterministic nondominated set; equal objective vectors retain source order.
 * All objectives are minimized. This does not certify render validity. */
export function paretoFront<T>(items:readonly T[],objectives:(item:T)=>readonly number[]):T[]{
 const scored=items.map(item=>({item,values:objectives(item)}));
 return scored.filter((a,i)=>!scored.some((b,j)=>j!==i&&b.values.every((v,k)=>v<=a.values[k]!)&&
  (b.values.some((v,k)=>v<a.values[k]!)||j<i&&b.values.every((v,k)=>v===a.values[k]!)))).map(a=>a.item);
}
