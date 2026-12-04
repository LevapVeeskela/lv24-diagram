import {readFile,realpath} from "node:fs/promises";
import {dirname,resolve,sep,extname} from "node:path";
import {fileURLToPath} from "node:url";
import {chromium,type Browser,type Route} from "playwright";

const THEMES=["default","base","dark","forest","neutral"] as const;
export type MermaidTheme=typeof THEMES[number];
export function isMermaidTheme(value:string):value is MermaidTheme{return (THEMES as readonly string[]).includes(value);}
export interface RenderOptions{png?:boolean;theme?:MermaidTheme;backgroundColor?:string;fullWidth?:boolean;}
const INTRINSIC_WIDTH_CONFIG=Object.fromEntries(["flowchart","sequence","class","state","er","gantt","pie","journey","requirement","c4"].map(k=>[k,{useMaxWidth:false}]));
export interface RenderedDiagram{svg:string;png?:Buffer;width:number;height:number;layoutWidth:number;layoutHeight:number;pngWidth?:number;pngHeight?:number;}
export function pngSize(buffer:Buffer):{width:number;height:number}|undefined{
 if(buffer.length<24||buffer.subarray(0,8).toString("hex")!=="89504e470d0a1a0a")return undefined;
 return {width:buffer.readUInt32BE(16),height:buffer.readUInt32BE(20)};
}
const ORIGIN="https://lv24-render.invalid",MAX_SIDE=8192,MAX_AREA=16_000_000;
const contentTypes:Record<string,string>={".js":"text/javascript",".mjs":"text/javascript",".css":"text/css",".woff2":"font/woff2",".woff":"font/woff",".ttf":"font/ttf"};
const assets=[
 {prefix:"/mermaid/",root:dirname(fileURLToPath(import.meta.resolve("mermaid/dist/mermaid.esm.min.mjs")))},
 {prefix:"/katex/",root:dirname(fileURLToPath(import.meta.resolve("katex/dist/katex.css")))},
 {prefix:"/icons/",root:resolve(dirname(fileURLToPath(import.meta.resolve("@fortawesome/fontawesome-free/css/all.css"))),"..")}
];
const HTML='<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; script-src \'self\'; style-src \'self\' \'unsafe-inline\'; font-src \'self\'; img-src data:; connect-src \'none\'; object-src \'none\'; frame-src \'none\'; base-uri \'none\'; form-action \'none\'"><link rel="stylesheet" href="/katex/katex.css"><link rel="stylesheet" href="/icons/css/all.css"><body><div id="render"></div></body>';
async function routeAssets(route:Route){
 try{
  const u=new URL(route.request().url());
  if(u.origin!==ORIGIN||route.request().method()!=="GET"||u.search||u.hash)return await route.abort();
  if(u.pathname==="/")return await route.fulfill({status:200,contentType:"text/html; charset=utf-8",body:HTML});
  const a=assets.find(a=>u.pathname.startsWith(a.prefix));
  if(!a)return await route.abort();
  const path=decodeURIComponent(u.pathname.slice(a.prefix.length)),ext=extname(path);
  if(!contentTypes[ext]||!path||path.includes("\\")||path.split("/").some(s=>s===".."||s==="."||!s))return await route.abort();
  const root=await realpath(a.root),file=await realpath(resolve(root,path));
  if(!file.startsWith(root+sep))return await route.abort();
  return await route.fulfill({status:200,contentType:contentTypes[ext],body:await readFile(file)});
 }catch{await route.abort().catch(()=>{});}
}
let browserPromise:Promise<Browser>|undefined,users=0;
async function launch(){
 try{return await chromium.launch({headless:true});}
 catch{return await chromium.launch({headless:true,args:["--single-process"]});}
}
export async function renderMermaid(source:string,options:RenderOptions={}):Promise<RenderedDiagram>{
 if(typeof source!=="string"||!source.trim()||source.length>100_000)throw new Error("Mermaid source exceeds renderer limits or is empty");
 const theme=options.theme??"default";if(!isMermaidTheme(theme))throw new Error("unsupported Mermaid theme");
 const background=options.backgroundColor??"#ffffff";
 if(typeof background!=="string"||background.length>128)throw new Error("invalid Mermaid background color");
 users++;const pending=browserPromise??=launch();
 let context:Awaited<ReturnType<Browser["newContext"]>>|undefined;
 try{
  const browser=await pending;
  context=await browser.newContext({serviceWorkers:"block",viewport:{width:1280,height:900},acceptDownloads:false});
  await context.route("**/*",routeAssets);
  const page=await context.newPage();
  page.setDefaultTimeout(20_000);
  await page.goto(ORIGIN+"/");
  const evaluation=page.evaluate<{svg:string;width:number;height:number}>(RENDER+"("+JSON.stringify({source,theme,background,fullWidth:Boolean(options.fullWidth),config:INTRINSIC_WIDTH_CONFIG,maxSide:MAX_SIDE,maxArea:MAX_AREA})+")");
  let timer:ReturnType<typeof setTimeout>|undefined;
  const rendered=await Promise.race([evaluation,new Promise<never>((_,reject)=>{timer=setTimeout(()=>reject(new Error("Mermaid render deadline exceeded")),30_000);})]).finally(()=>{if(timer)clearTimeout(timer);});
  const png=options.png===false?undefined:await page.locator("#lv24-mermaid").screenshot({omitBackground:background==="transparent",timeout:20_000});
  const size=png?pngSize(png):undefined;if(png&&!size)throw new Error("invalid Mermaid PNG");
  return {svg:rendered.svg,...(png?{png}:{}),width:size?.width??rendered.width,height:size?.height??rendered.height,layoutWidth:rendered.width,layoutHeight:rendered.height,...(size?{pngWidth:size.width,pngHeight:size.height}:{})};
 }catch(error){throw new Error("Mermaid render failed: "+(error instanceof Error?error.message:String(error)),{cause:error});}
 finally{
  await context?.close().catch(()=>{});
  if(--users===0){browserPromise=undefined;await pending.then(b=>b.close()).catch(()=>{});}
 }
}

const RENDER=String.raw`(async({source,theme,background,fullWidth,config,maxSide,maxArea})=>{
   const {default:mermaid}=await import("/mermaid/mermaid.esm.min.mjs");
   mermaid.initialize({startOnLoad:false,theme,fontFamily:"arial,sans-serif",securityLevel:"strict",
    secure:["secure","securityLevel","startOnLoad","maxTextSize","maxEdges","suppressErrorRendering","themeCSS","themeVariables","fontFamily"],
    maxTextSize:100000,maxEdges:1000,suppressErrorRendering:true,...(fullWidth?config:{})});
   if(!CSS.supports("color",background))throw new Error("invalid Mermaid background color");
   document.body.style.margin="8px";document.body.style.backgroundColor=background;
   await document.fonts.ready;
   const container=document.getElementById("render");
   const result=await mermaid.render("lv24-mermaid",source,container);
   // Mermaid foreignObject HTML can contain non-self-closing void elements.
   // Parse in an inert template, then inspect the SVG before attaching it.
   const template=document.createElement("template");template.innerHTML=result.svg;
   const svg=template.content.querySelector("svg");
   if(!svg||svg.namespaceURI!=="http://www.w3.org/2000/svg")throw new Error("invalid Mermaid SVG");
   const unsafeCss=value=>{
    // Do not permit escaped tokens or comments that could conceal resource
    // loading constructs. Fragment-only references are required for markers.
    if(/\\|\/\*|@import|image-set\s*\(|expression\s*\(/i.test(value))return true;
    const rest=value.replace(/url\(\s*(?:"#[-\w:.]+"|'#[-\w:.]+'|#[-\w:.]+)\s*\)/gi,"");
    return /url\s*\(/i.test(rest);
   };
   // Strict mode is not the only boundary: exported SVG may be opened outside
   // this browser context. Remove all external/active references as well.
   for(const el of [svg,...svg.querySelectorAll("*")]){
    if(["script","iframe","object","embed","audio","video","animate","animateMotion","animateTransform","set","link","base","meta","form","input","button"].includes(el.localName)){el.remove();continue;}
    for(const a of [...el.attributes]){
     const name=a.localName.toLowerCase(),value=a.value.trim();
     if(name.startsWith("on")||["srcset","action","formaction","poster"].includes(name)||(["href","src"].includes(name)&&value&&!value.startsWith("#")&&!/^data:image\/(png|jpeg|gif|webp);base64,[a-z0-9+/=]+$/i.test(value))||name==="base"||/javascript\s*:/i.test(value)||((name==="style"||["fill","stroke","filter","clip-path","mask","marker","marker-start","marker-mid","marker-end","cursor"].includes(name))&&unsafeCss(value)))el.removeAttributeNode(a);
    }
    if(el.localName==="style"&&unsafeCss(el.textContent??""))el.remove();
   }
   const view=svg.getAttribute("viewBox")?.trim().split(/\s+/).map(Number)??[];
   const width=view[2],height=view[3];
   if(view.length!==4||!view.every(Number.isFinite)||width<=0||height<=0||width>maxSide||height>maxSide||width*height>maxArea)throw new Error("Mermaid canvas exceeds 8192 / 16 MP budget");
   const output=document.importNode(svg,true);container.replaceChildren(output);
   await document.fonts.ready;
   const bounds=output.getBoundingClientRect();
   if(!bounds.width||!bounds.height||bounds.width>maxSide||bounds.height>maxSide||bounds.width*bounds.height>maxArea)throw new Error("Mermaid screenshot canvas exceeds budget");
   return {svg:new XMLSerializer().serializeToString(output),width,height};
  })`;
