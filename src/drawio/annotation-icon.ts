import { inflateSync } from "node:zlib";

/** Only infer a presentation hint from a tiny static PNG. No original image
 * is ever rendered or copied into generated diagrams. Fail closed on unknown
 * encodings, oversized payloads, or malformed chunks. */
export function inferAnnotationTone(style:string):"warning"|"info"|undefined{
  const match=/(?:^|;)image=data:image\/png,(?:base64,)?([A-Za-z0-9+/=]+)(?:;|$)/.exec(style);
  if(!match||match[1]!.length>128*1024)return;
  try{
    const png=Buffer.from(match[1]!,"base64");
    if(png.length<33||!png.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]))||png.toString("ascii",12,16)!=="IHDR"||png.readUInt32BE(8)!==13)return;
    const w=png.readUInt32BE(16),h=png.readUInt32BE(20),depth=png[24],type=png[25];
    if(w<1||h<1||w>128||h>128||depth!==8||![2,3,6].includes(type!)||png[26]||png[27]||png[28])return;
    const stride=type===6?4:type===2?3:1,rowSize=w*stride,expected=h*(rowSize+1);
    const parts:Buffer[]=[];let palette:Buffer|undefined,alpha:Buffer|undefined,end=false;
    for(let i=8;i+12<=png.length;){
      const n=png.readUInt32BE(i),tag=png.toString("ascii",i+4,i+8),next=i+12+n;
      if(next>png.length)return;
      const data=png.subarray(i+8,i+8+n);
      if(tag==="PLTE"){if(n===0||n>768||n%3)return;palette=data;}
      else if(tag==="tRNS")alpha=data;
      else if(tag==="IDAT")parts.push(data);
      else if(tag==="IEND"){if(n!==0)return;end=true;break;}
      i=next;
    }
    if(!end||!parts.length||(type===3&&!palette))return;
    const raw=inflateSync(Buffer.concat(parts),{maxOutputLength:expected});
    if(raw.length!==expected)return;
    let prev=Buffer.alloc(rowSize),red=0,blue=0,colored=0,opaque=0;
    const paeth=(a:number,b:number,c:number)=>{const p=a+b-c,x=Math.abs(p-a),y=Math.abs(p-b),z=Math.abs(p-c);return x<=y&&x<=z?a:y<=z?b:c;};
    for(let y=0;y<h;y++){
      const f=raw[y*(rowSize+1)]!,row=Buffer.alloc(rowSize);
      if(f>4)return;
      for(let x=0;x<rowSize;x++){
        const a=x>=stride?row[x-stride]!:0,b=prev[x]!,c=x>=stride?prev[x-stride]!:0;
        row[x]=(raw[y*(rowSize+1)+1+x]!+(f===0?0:f===1?a:f===2?b:f===3?Math.floor((a+b)/2):paeth(a,b,c)))&255;
      }
      for(let x=0;x<rowSize;x+=stride){
        const index=row[x]!;
        if(type===3&&index*3+2>=palette!.length)return;
        const r=type===3?palette![index*3]!:index,g=type===3?palette![index*3+1]!:row[x+1]!,b=type===3?palette![index*3+2]!:row[x+2]!;
        const a=type===3?alpha?.[index]??255:type===6?row[x+3]!:255;
        if(a<128)continue;
        opaque++;
        if(Math.max(r,g,b)-Math.min(r,g,b)<50)continue;
        colored++;
        if(r>140&&r>g+60&&r>b+45)red++;
        if(b>150&&b>r+50&&g>r+40)blue++;
      }
      prev=row;
    }
    if(opaque<16||colored<opaque*.35)return;
    return red>=colored*.85?"warning":blue>=colored*.85?"info":undefined;
  }catch{return;}
}
