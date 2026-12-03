/** Explicit human-run read-only Confluence REST client. No redirect following,
 * HTML execution, credential logging or remote mutations. */
import { createHash } from "node:crypto";

export interface ConfluenceReadOptions {
  baseUrl:string;
  pageId:string;
  token:string;
  username?:string;
}
interface Attachment {
  id:string;
  title:string;
  mediaType?:string;
  download?:string;
}
const MAX_BYTES=8*1024*1024;
const MAX_ATTACHMENTS=1000;
function object(v:unknown):Record<string,unknown>{
  if(!v||typeof v!=="object"||Array.isArray(v))throw new Error("invalid Confluence REST object");
  return v as Record<string,unknown>;
}
function required(v:unknown,label:string):string {
  if(typeof v!=="string"||!v.length)throw new Error("missing Confluence "+label);
  return v;
}
export class ConfluenceReader {
  readonly base:URL;
  private readonly auth:string;
  private readonly pageId:string;
  constructor(opts:ConfluenceReadOptions){
    const base=new URL(opts.baseUrl);
    if(base.protocol!=="https:"&&!(base.protocol==="http:"&&["localhost","127.0.0.1","[::1]"].includes(base.hostname)))throw new Error("Confluence read requires HTTPS");
    if(base.username||base.password||base.search||base.hash)throw new Error("invalid Confluence base URL");
    if(!/^\d+$/.test(opts.pageId))throw new Error("page ID must be numeric");
    if(!opts.token.trim()||/[\r\n]/.test(opts.token))throw new Error("Confluence token required");
    this.base=new URL(base.href.replace(/\/+$/,"")+"/");
    this.pageId=opts.pageId;
    this.auth=opts.username?"Basic "+Buffer.from(opts.username+":"+opts.token).toString("base64"):"Bearer "+opts.token;
  }
  private async get(url:URL,accept:string):Promise<Buffer>{
    if(url.origin!==this.base.origin||url.username||url.password||url.hash)throw new Error("nonlocal Confluence resource rejected");
    let response:Response;
    try{response=await fetch(url,{method:"GET",headers:{Authorization:this.auth,Accept:accept},redirect:"manual",signal:AbortSignal.timeout(30000)});}
    catch{throw new Error("Confluence GET failed (network or timeout)");}
    if(!response.ok){await response.body?.cancel();throw new Error("Confluence GET failed: HTTP "+response.status+" (redirects are not followed)");}
    const type=response.headers.get("content-type")??"";
    if(accept==="application/json"&&!/^application\/(?:json|[^;]+\+json)(?:;|$)/i.test(type)){
      await response.body?.cancel();throw new Error("expected JSON from Confluence; authentication or SSO may be required");
    }
    if(accept!=="application/json"&&/^text\/html\b/i.test(type)){await response.body?.cancel();throw new Error("HTML response rejected for diagram attachment");}
    if(Number(response.headers.get("content-length")??0)>MAX_BYTES){await response.body?.cancel();throw new Error("Confluence response exceeds 8 MiB");}
    const reader=response.body?.getReader();if(!reader)throw new Error("empty Confluence response");
    const chunks:Buffer[]=[];let length=0;
    try{for(;;){const item=await reader.read();if(item.done)break;length+=item.value.byteLength;
      if(length>MAX_BYTES)throw new Error("Confluence response exceeds 8 MiB");
      chunks.push(Buffer.from(item.value));}}
    finally{await reader.cancel().catch(()=>{});reader.releaseLock();}
    return Buffer.concat(chunks);
  }
  private async json(url:URL):Promise<Record<string,unknown>>{
    const bytes=await this.get(url,"application/json");
    let v:unknown;try{v=JSON.parse(bytes.toString("utf8"));}catch{throw new Error("invalid Confluence JSON");}
    return object(v);
  }
  async page(){
    const url=new URL("rest/api/content/"+this.pageId,this.base);
    url.searchParams.set("expand","body.storage,version");
    const p=await this.json(url);
    if(p.id!==this.pageId||p.type!=="page")throw new Error("unexpected Confluence page identity");
    const storage=object(object(p.body).storage);
    const version=object(p.version).number;
    if(typeof storage.value!=="string"||typeof version!=="number"||!Number.isInteger(version)||version<1)throw new Error("invalid page storage or version");
    return {id:this.pageId,title:required(p.title,"page title"),version,storage:storage.value,source:url.href};
  }
  async attachments():Promise<Attachment[]>{
    const all:Attachment[]=[];const seen=new Set<string>();
    for(let start=0;;){
      const url=new URL("rest/api/content/"+this.pageId+"/child/attachment",this.base);
      url.searchParams.set("limit","100");url.searchParams.set("start",String(start));
      const p=await this.json(url);
      if(!Array.isArray(p.results)||p.results.length>100)throw new Error("invalid Confluence attachment list");
      for(const value of p.results){
        const a=object(value),id=required(a.id,"attachment id"),title=required(a.title,"attachment title");
        if(seen.has(id))throw new Error("duplicate attachment during pagination");seen.add(id);
        const download=a._links&&typeof a._links==="object"?object(a._links).download:undefined;
        const mediaType=a.metadata&&typeof a.metadata==="object"?object(a.metadata).mediaType:undefined;
        all.push({id,title,...(typeof download==="string"?{download}:{}),...(typeof mediaType==="string"?{mediaType}:{})});
        if(all.length>MAX_ATTACHMENTS)throw new Error("attachment listing exceeds limit");
      }
      const next=p._links&&typeof p._links==="object"?object(p._links).next:undefined;
      if(!next&&p.results.length<100)break;
      if(!p.results.length||start>=MAX_ATTACHMENTS)throw new Error("attachment pagination limit or invalid next");
      start+=p.results.length;
    }
    return all;
  }
  async diagram(name:string){
    if(!name||name.length>255||/[\\/\r\n]/.test(name)||name==="."||name==="..")throw new Error("invalid exact attachment name");
    const matches=(await this.attachments()).filter(a=>a.title===name);
    if(matches.length!==1||!matches[0]!.download)throw new Error("diagram attachment absent or ambiguous");
    const attachment=matches[0]!;
    // Server may return either context-relative or origin-relative download links.
    const raw=attachment.download!;
    const context=this.base.pathname.replace(/\/$/,"");
    const url=new URL(raw.startsWith("/download/")&&context?context+raw:raw,this.base);
    const prefix=context+"/download/attachments/"+this.pageId+"/";
    if(url.origin!==this.base.origin||!url.pathname.startsWith(prefix)||url.pathname.length<=prefix.length)throw new Error("attachment download path rejected");
    let path:string;
    try{path=decodeURIComponent(url.pathname.slice(prefix.length));}catch{throw new Error("invalid attachment URL encoding");}
    if(path!==name||/[\\/\u0000]/.test(path))throw new Error("attachment download name mismatch");
    const bytes=await this.get(url,"application/octet-stream, application/xml, text/xml");
    const xml=bytes.toString("utf8").replace(/^\uFEFF/,"").trimStart();
    if(!/^<(?:\?xml\b|mxfile\b|mxGraphModel\b)/.test(xml))throw new Error("attachment is not recognized Draw.io XML");
    return {attachment,bytes,sha256:createHash("sha256").update(bytes).digest("hex")};
  }
}
