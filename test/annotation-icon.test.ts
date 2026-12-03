import assert from "node:assert/strict";
import { test } from "node:test";
import { deflateSync } from "node:zlib";
import { inferAnnotationTone } from "../src/drawio/annotation-icon.js";

function crc32(b:Buffer){let crc=0xffffffff;for(const v of b){crc^=v;for(let i=0;i<8;i++)crc=(crc>>>1)^((crc&1)?0xedb88320:0);}return (crc^0xffffffff)>>>0;}
function chunk(tag:string,data:Buffer){
 const len=Buffer.alloc(4);len.writeUInt32BE(data.length);
 const body=Buffer.concat([Buffer.from(tag),data]),crc=Buffer.alloc(4);crc.writeUInt32BE(crc32(body));
 return Buffer.concat([len,body,crc]);
}
function tinyPng(rgb:number[],indexed=false){
 const hdr=Buffer.alloc(13);hdr.writeUInt32BE(8,0);hdr.writeUInt32BE(8,4);hdr[8]=8;hdr[9]=indexed?3:6;
 const pixel=Buffer.from(indexed?[0]:[...rgb,255]);
 const row=Buffer.concat([Buffer.from([0]),...Array.from({length:8},()=>pixel)]);
 const bytes=Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),chunk("IHDR",hdr),...(indexed?[chunk("PLTE",Buffer.from(rgb))]:[]),
  chunk("IDAT",deflateSync(Buffer.concat(Array.from({length:8},()=>row)))),chunk("IEND",Buffer.alloc(0))]);
 return "shape=image;image=data:image/png,"+bytes.toString("base64")+";";
}
test("annotation hints only classify bounded saturated red or blue PNGs",()=>{
 assert.equal(inferAnnotationTone(tinyPng([200,12,30])),"warning");
 assert.equal(inferAnnotationTone(tinyPng([100,200,235],true)),"info");
 assert.equal(inferAnnotationTone(tinyPng([120,120,120])),undefined);
 assert.equal(inferAnnotationTone(tinyPng([20,220,30])),undefined);
 assert.equal(inferAnnotationTone("shape=image;image=https://example.invalid/icon.png"),undefined);
 assert.equal(inferAnnotationTone("image=data:image/png,"+"A".repeat(140000)),undefined);
 assert.equal(inferAnnotationTone("image=data:image/png,broken="),undefined);
});
