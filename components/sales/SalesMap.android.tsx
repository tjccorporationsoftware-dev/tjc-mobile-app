// แผนที่งานวันนี้ (เฉพาะ Android) — ธงเวลา = ยังไม่ไป · หมุดหน้าคน = ส่งรายงานแล้ว
// วาดในหน้าเว็บเล็ก ๆ ใน WebView ด้วยภาพแผนที่ Google ชุดเดียวกับหน้าเว็บงานขาย (js/sales_ui.js SL.tiles)
// เหตุผล: แผนที่ Google แบบ native ของ Android ต้องมีคีย์ฝังในแอปตอน build (ยังไม่มี) ไม่มีแล้วแอปเด้งทันทีที่เปิดแผนที่
// iOS ใช้ SalesMap.tsx (Apple Maps) · เว็บใช้ SalesMap.web.tsx · ได้คีย์แล้วลบไฟล์นี้ Android จะกลับไปใช้ SalesMap.tsx
// props และ MapRef ต้องตรงกับ SalesMap.tsx ทุกตัว (DayTab / PlanDetail เรียกเหมือนกันทุกระบบ)
import React, { forwardRef, useEffect, useImperativeHandle, useMemo, useRef, useState } from "react";
import { StyleSheet, View } from "react-native";
import { WebView, WebViewProps } from "react-native-webview";
import { Plan } from "../../service/salesApi";
import type { LatLng } from "./device";
import { C, T, Tap } from "./ui";

export type MapRef = { fit: () => void; focus: (p: Plan) => void };
type Props = { plans: Plan[]; sel: number | null; avatar: string; me: LatLng | null; bottom: number; top: number; onPick: (id: number) => void };

// ชนิดของ ref ใน react-native-webview 14 ไม่เข้ากับ @types/react 19.3 (ฟ้อง props: never) ตัวคอมโพเนนต์ใช้ได้ปกติ
const Web = WebView as unknown as React.ComponentType<WebViewProps & { ref?: React.Ref<WebView> }>;
const pinned = (p: Plan) => p.lat !== null && p.lng !== null;

/* ---------- หน้าเว็บของแผนที่ ---------- */
const HEAD = `<!DOCTYPE html><html><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no">
<link rel="stylesheet" href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css">
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Anuphan:wght@600&display=swap">
<script src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js"></script>
<style>
html,body,#m{margin:0;padding:0;height:100%;background:${C.map}}
.leaflet-container{background:${C.map};font-family:Anuphan,sans-serif;-webkit-tap-highlight-color:transparent}
.pin{background:none;border:0}
.leaflet-marker-icon.pin svg{z-index:auto} /* leaflet.css ตั้ง svg ในแผนที่ไว้ชั้น 200 ทับตัวเลขในธง */
</style></head><body><div id="m"></div><script>
var post=function(o){window.ReactNativeWebView&&window.ReactNativeWebView.postMessage(JSON.stringify(o));};
var tiles=function(){return L.tileLayer('https://{s}.google.com/vt/lyrs=m&hl=th&x={x}&y={y}&z={z}&scale=2',{maxZoom:20,subdomains:['mt0','mt1','mt2','mt3']});};
function el(tag,css,parent){var e=document.createElement(tag);if(css)e.style.cssText=css;if(parent)parent.appendChild(e);return e;}
/* ธงแบบเดียวกับ Flag ใน ui.tsx: สี่เหลี่ยมที่ปลายขวาเว้าเข้า + เงาซ้อน 3 ชั้น */
function flagSvg(w,h,bg,shade){var n=7,s='';
  if(shade){[4,2.5,1].forEach(function(d){s+='<svg width="'+(w+2)+'" height="'+(h+d)+'" style="position:absolute;left:0;top:0"><polygon points="0,'+d+' '+(w+1)+','+d+' '+(w+1-n)+','+(h/2+d)+' '+(w+1)+','+(h+d)+' 0,'+(h+d)+'" fill="${C.ink}" fill-opacity="0.07"/></svg>';});}
  return s+'<svg width="'+w+'" height="'+h+'" style="position:absolute;left:0;top:0"><polygon points="0,0 '+w+',0 '+(w-n)+','+(h/2)+' '+w+','+h+' 0,'+h+'" fill="'+bg+'"/></svg>';}
`;
const TAIL = `</script></body></html>`;

/** แผนที่ใหญ่ของงานวันนี้ · รับคำสั่งจากแอปทาง window.S(...) · ส่งกลับ ready / fail / pick */
const BIG_HTML = `${HEAD}
if(!window.L){post({t:'fail'});}else{
var map=L.map('m',{zoomControl:false,attributionControl:false,zoomSnap:0.25}).setView([17.41,102.79],10);
var layer=tiles().addTo(map);
var marks={},meMark=null,cur={pins:[],me:null},pad={top:0,bottom:0};
function flagIcon(p){
  var root=el('div','position:relative;width:72px;height:44px');
  el('div','position:absolute;left:1px;bottom:0;width:2px;height:42px;border-radius:1px;background:${C.body}',root);
  var f=el('div','position:absolute;left:3px;top:2px;width:62px;height:26px;display:flex;align-items:center',root);
  f.innerHTML=flagSvg(62,26,p.bg,true);
  var t=el('span','position:relative;padding-left:10px;font-size:13px;font-weight:600;line-height:18px;white-space:nowrap;color:'+p.fg,f);
  t.textContent=p.label;
  return L.divIcon({html:root,className:'pin',iconSize:[72,44],iconAnchor:[2,44]});
}
function doneIcon(p){
  var root=el('div','position:relative;width:52px;height:56px');
  root.innerHTML='<svg width="44" height="52" viewBox="0 0 44 52" style="position:absolute;top:4px;left:4px"><path d="M22 51C14 41 3 33 3 21a19 19 0 0 1 38 0c0 12-11 20-19 30z" fill="'+(p.on?'${C.blue}':'#FFF')+'" stroke="rgba(15,23,42,.14)" stroke-width="1"/></svg>';
  var face=el('div','position:absolute;top:9px;left:10px;width:32px;height:32px;border-radius:16px;overflow:hidden;background:${C.ph};display:flex;align-items:center;justify-content:center',root);
  var person='<svg width="20" height="20" viewBox="0 0 24 24"><path d="M12 11.5A3.75 3.75 0 1 0 12 4a3.75 3.75 0 0 0 0 7.5zM4.8 20c.6-3.6 3.5-5.5 7.2-5.5s6.6 1.9 7.2 5.5" fill="none" stroke="${C.navy}" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  if(p.av){var img=el('img','width:32px;height:32px;object-fit:cover',face);img.onerror=function(){face.innerHTML=person;};img.src=p.av;}else face.innerHTML=person;
  var ok=el('div','position:absolute;top:0;right:2px;width:14px;height:14px;border-radius:9px;background:#16A34A;border:2px solid #FFF;display:flex;align-items:center;justify-content:center',root);
  ok.innerHTML='<svg width="10" height="10" viewBox="0 0 24 24"><path d="M5 12.5l4.5 4.5L19 7.5" fill="none" stroke="#FFF" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  return L.divIcon({html:root,className:'pin',iconSize:[52,56],iconAnchor:[26,56]});
}
function draw(){
  var seen={};
  cur.pins.forEach(function(p){
    seen[p.id]=1;var sig=JSON.stringify(p),m=marks[p.id];
    if(m&&m.sig===sig)return;
    if(m)map.removeLayer(m.mk);
    var mk=L.marker([p.lat,p.lng],{icon:p.done?doneIcon(p):flagIcon(p),zIndexOffset:p.on?1000:0,keyboard:false}).addTo(map);
    mk.on('click',function(){post({t:'pick',id:p.id});});
    marks[p.id]={mk:mk,sig:sig};
  });
  for(var k in marks)if(!seen[k]){map.removeLayer(marks[k].mk);delete marks[k];}
  if(cur.me){
    if(!meMark)meMark=L.marker([cur.me.lat,cur.me.lng],{interactive:false,keyboard:false,zIndexOffset:-500,icon:L.divIcon({className:'pin',iconSize:[22,22],iconAnchor:[11,11],
      html:'<div style="width:16px;height:16px;margin:3px;border-radius:8px;background:#1A73E8;border:3px solid #FFF;box-sizing:border-box;box-shadow:0 0 0 4px rgba(26,115,232,.18),0 1px 3px rgba(15,23,42,.3)"></div>'})}).addTo(map);
    else meMark.setLatLng([cur.me.lat,cur.me.lng]);
  }else if(meMark){map.removeLayer(meMark);meMark=null;}
}
/* วางจุดไว้กลางช่องที่แถบบนกับแผ่นรายการไม่บัง */
function center(lat,lng,z){
  var H=map.getSize().y,vc=(pad.top+H-pad.bottom)/2;
  var pt=map.project([lat,lng],z).add([0,H/2-vc]);
  map.setView(map.unproject(pt,z),z,{animate:true});
}
function fit(){
  var ps=cur.pins;
  if(!ps.length){if(cur.me)center(cur.me.lat,cur.me.lng,13);return;}
  if(ps.length===1){center(ps[0].lat,ps[0].lng,15);return;}
  map.fitBounds(ps.map(function(p){return [p.lat,p.lng];}),{paddingTopLeft:[40,pad.top+50],paddingBottomRight:[84,pad.bottom+24],maxZoom:16,animate:true});
}
var bad=0;layer.on('tileerror',function(){if(++bad===12)post({t:'tiles'});});
window.S=function(c){
  if(c.pad)pad=c.pad;
  if(c.data){cur=c.data;draw();}
  if(c.go==='fit')fit();
  if(c.go==='focus')center(c.lat,c.lng,15);
};
post({t:'ready'});
}
${TAIL}`;

/** แผนที่ย่อในรายละเอียดแผน เลื่อนไม่ได้ · เลขพิกัดเป็นตัวเลขล้วน ใส่ลงหน้าเว็บตรง ๆ ได้ */
const miniHtml = (lat: number, lng: number) => `${HEAD}
if(window.L){
var map=L.map('m',{zoomControl:false,attributionControl:false,dragging:false,touchZoom:false,doubleClickZoom:false,scrollWheelZoom:false,boxZoom:false,keyboard:false,tap:false})
  .setView([${Number(lat)},${Number(lng)}],16,{animate:false});
map.panBy([0,-20],{animate:false});
tiles().addTo(map);
var root=el('div','position:relative;width:42px;height:44px');
el('div','position:absolute;left:1px;bottom:0;width:2px;height:44px;background:${C.body}',root);
var f=el('div','position:absolute;left:3px;top:0;width:36px;height:24px',root);
f.innerHTML=flagSvg(36,24,'${C.blue}',false);
L.marker([${Number(lat)},${Number(lng)}],{interactive:false,keyboard:false,icon:L.divIcon({html:root,className:'pin',iconSize:[42,44],iconAnchor:[2,44]})}).addTo(map);
}
${TAIL}`;

export const SalesMap = forwardRef<MapRef, Props>(function SalesMap({ plans, sel, avatar, me, bottom, top, onPick }, ref) {
  const wv = useRef<WebView | null>(null);
  // นับครั้งที่หน้าแผนที่โหลดเสร็จ (0 = ยังไม่พร้อม) · หน้าโหลดใหม่เมื่อไรต้องส่งหมุดให้ใหม่ทุกครั้ง
  const [ready, setReady] = useState(0);
  const [fail, setFail] = useState(false);
  const [gen, setGen] = useState(0); // เปลี่ยนเลข = โหลดหน้าแผนที่ใหม่ (เน็ตหลุด / ระบบปิดตัวแสดงเว็บเพราะแรมไม่พอ)
  const pick = useRef(onPick);
  pick.current = onPick;
  const pts = plans.filter(pinned);
  const key = pts.map((p) => `${p.id}:${p.lat},${p.lng}`).join("|");
  const pins = pts.map((p) => {
    const bg = p.state === "missed" ? "#DC2626" : p.id === sel ? C.blue : "#FFF";
    return { id: p.id, lat: p.lat!, lng: p.lng!, done: p.state === "done", on: p.id === sel, bg, fg: bg === "#FFF" ? C.ink : "#FFF", label: p.time || `คิว ${plans.indexOf(p) + 1}`, av: avatar };
  });
  const data = JSON.stringify({ pins, me: me ? { lat: me.lat, lng: me.lng } : null });

  const send = (c: object) => wv.current?.injectJavaScript(`window.S&&window.S(${JSON.stringify(c)});true;`);
  const fit = () => send({ go: "fit" });
  const focus = (p: Plan) => {
    if (pinned(p)) send({ go: "focus", lat: p.lat, lng: p.lng });
  };
  useImperativeHandle(ref, () => ({ fit, focus }));
  // ส่งหมุดก่อน แล้วค่อยจัดมุมมอง (effect ทำงานตามลำดับที่เขียน)
  useEffect(() => {
    if (ready) send({ pad: { top, bottom }, data: JSON.parse(data) });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, data, top, bottom]);
  useEffect(() => {
    if (!ready) return;
    const t = setTimeout(fit, 120);
    return () => clearTimeout(t);
    // จัดมุมมองใหม่เฉพาะตอนชุดหมุดเปลี่ยน ไม่ใช่ทุกครั้งที่แตะ (เหมือน SalesMap.tsx)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, key, bottom, !pts.length && !!me]);

  const reload = () => {
    setReady(0);
    setFail(false);
    setGen((g) => g + 1);
  };

  return (
    <View style={[StyleSheet.absoluteFill, { backgroundColor: C.map }]}>
      <Web
        key={gen}
        ref={wv}
        source={{ html: BIG_HTML }}
        originWhitelist={["*"]}
        javaScriptEnabled
        mixedContentMode="always"
        setSupportMultipleWindows={false}
        overScrollMode="never"
        setBuiltInZoomControls={false}
        style={{ flex: 1, backgroundColor: C.map }}
        onMessage={(e) => {
          let m: { t?: string; id?: number };
          try {
            m = JSON.parse(String(e.nativeEvent.data || ""));
          } catch {
            return;
          }
          if (m.t === "ready") setReady((n) => n + 1);
          else if (m.t === "fail" || m.t === "tiles") setFail(true);
          else if (m.t === "pick" && m.id) pick.current(Number(m.id));
        }}
        onError={() => setFail(true)}
        onRenderProcessGone={reload}
      />
      {fail ? (
        <View style={{ position: "absolute", left: 0, right: 0, top: top + 12, alignItems: "center" }} pointerEvents="box-none">
          <Tap onPress={reload} label="โหลดแผนที่ใหม่" style={{ backgroundColor: "#FFF", borderRadius: 12, paddingVertical: 8, paddingHorizontal: 12, borderWidth: 1, borderColor: C.edge }}>
            <T s={13} w={600} c={C.body}>
              โหลดแผนที่ไม่ได้ แตะเพื่อลองใหม่
            </T>
          </Tap>
        </View>
      ) : null}
    </View>
  );
});

/** แผนที่ย่อในรายละเอียดแผน เลื่อนไม่ได้ */
export function MiniMap({ lat, lng }: { lat: number; lng: number }) {
  const html = useMemo(() => miniHtml(lat, lng), [lat, lng]);
  return (
    <View style={{ height: 104, marginTop: 10, borderRadius: 14, borderWidth: 1, borderColor: "#E4EAF3", overflow: "hidden", backgroundColor: "#EDF1F5", pointerEvents: "none" }}>
      <WebView
        source={{ html }}
        originWhitelist={["*"]}
        javaScriptEnabled
        mixedContentMode="always"
        scrollEnabled={false}
        overScrollMode="never"
        style={{ flex: 1, backgroundColor: "#EDF1F5" }}
      />
    </View>
  );
}
