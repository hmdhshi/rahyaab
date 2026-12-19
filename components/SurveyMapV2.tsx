import { useCallback, useEffect, useMemo, useRef, useState, type ComponentType } from "react";
import { Platform, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import WebView, { type WebViewMessageEvent } from "react-native-webview";
import Constants from "expo-constants";
import type { GeoPoint, SurveyShape } from "@/lib/surveying";
import { isUTMDomainValid, toUTM } from "@/lib/surveying";

type LatLng = { latitude: number; longitude: number };
type MapPoint = Pick<GeoPoint, "id" | "name" | "latitude" | "longitude"> & Partial<Pick<GeoPoint, "altitude" | "accuracy" | "source">>;
type MapFix = LatLng & { altitude: number | null };
type Props = { initialCenter: LatLng | null; points: MapPoint[]; draftPoints: MapPoint[]; shapes?: SurveyShape[]; draftIsPolygon: boolean; drawMode: boolean; onMapTap: (latitude: number, longitude: number) => void; onLoadError: (message: string) => void; height?: number | "100%"; recenterPosition?: LatLng | null; currentFix?: MapFix | null; fixLabel?: string };
type WebViewProps = { ref?: (instance: WebView | null) => void; originWhitelist: string[]; source: { html: string; baseUrl?: string }; javaScriptEnabled: boolean; domStorageEnabled: boolean; onMessage: (event: WebViewMessageEvent) => void; onError: () => void; onHttpError: () => void; onLoadEnd: () => void; style?: object };
const NativeMapWebView = WebView as unknown as ComponentType<WebViewProps>;
const DEFAULT_CENTER = { latitude: 35.6892, longitude: 51.389 };
const mapBaseUrl = String(Constants.expoConfig?.extra?.mapsOrigin ?? "https://rahyaab-mjbhaz5u.manus.space");

function makeHtml(center: LatLng): string {
 const c=JSON.stringify(center).replace(/</g,"\\u003c");
 return \`<!doctype html><html lang="fa"><head><meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no"><link rel="stylesheet" href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css">
<style>
html,body,#map{height:100%;width:100%;margin:0;padding:0;background:#e9efed;font-family:Arial,sans-serif}
.toolbar{position:absolute;z-index:1000;top:10px;left:8px;right:8px;display:flex;flex-direction:column;align-items:flex-start;gap:6px;pointer-events:none}
.group{display:flex;flex-wrap:wrap;gap:3px;padding:4px;background:rgba(255,255,255,.97);border:1px solid #dce6e6;border-radius:12px;box-shadow:0 2px 9px #102f2c22;pointer-events:auto;max-width:100%}
.group button{border:0;border-radius:8px;padding:8px 9px;background:transparent;color:#47605d;font-size:11px;font-weight:800;white-space:nowrap}.group button.active{background:#123c43;color:white}
.leaflet-control-attribution{font-size:9px;background:rgba(255,255,255,.88)!important}.leaflet-control-zoom{border:0!important;box-shadow:0 2px 9px #102f2c22!important}.leaflet-control-zoom a{color:#123c43!important}
.point-dot{width:26px;height:26px;border-radius:50%;display:flex;align-items:center;justify-content:center;background:#123c43;border:2px solid #fff;color:#fff;font-size:10px;font-weight:900;box-shadow:0 2px 6px #0005}.point-dot.selected{background:#d58b26}
.current-dot{width:22px;height:22px;border-radius:50%;background:#2878d0;border:4px solid white;box-shadow:0 0 0 8px #2878d044,0 2px 6px #0004}
.shape-chip{background:#123c43;color:#fff;padding:6px 9px;border-radius:8px;font-size:10px;font-weight:800;white-space:nowrap;box-shadow:0 2px 7px #0004}.edge-chip{background:#fff;color:#123c43;padding:3px 5px;border-radius:6px;font-size:9px;font-weight:800;white-space:nowrap;box-shadow:0 1px 5px #0003}
.leaflet-popup-content-wrapper{border-radius:12px}.leaflet-popup-content{margin:10px 12px;font-size:12px;line-height:1.7;direction:rtl;text-align:right}
.status{position:absolute;z-index:900;bottom:8px;left:8px;background:rgba(255,255,255,.92);padding:5px 8px;border-radius:8px;font-size:9px;color:#234b49;box-shadow:0 1px 5px #0002}
</style></head><body><div id="map"></div>
<div class="toolbar"><div class="group">
<button id="sat" class="active" onclick="setBase('sat')">ماهواره‌ای</button><button id="hyb" onclick="setBase('hyb')">ترکیبی</button><button id="street" onclick="setBase('street')">خیابانی</button><button id="topo" onclick="setBase('topo')">توپوگرافی</button><button id="shade" onclick="setBase('shade')">سایه‌روشن</button>
</div><div class="group"><button id="edges" onclick="toggleEdges()">طول اضلاع</button><button onclick="zoom(1)">+</button><button onclick="zoom(-1)">−</button></div></div>
<div class="status" id="status">تصویر ماهواره‌ای · منابع Esri</div>
<script src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js"></script><script>
(function(){
var center=\${c},map=null,bases={},refLayer=null,active="sat",points=[],shapes=[],draft=[],drawMode=false,edges=false,last=null;
function send(type,data){try{window.ReactNativeWebView.postMessage(JSON.stringify(Object.assign({type:type},data||{})));}catch(e){}}
function esc(s){return String(s==null?"":s).replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;");}
function hav(a,b){var r=Math.PI/180,dl=(b.latitude-a.latitude)*r,dn=(b.longitude-a.longitude)*r,x=Math.sin(dl/2)*Math.sin(dl/2)+Math.cos(a.latitude*r)*Math.cos(b.latitude*r)*Math.sin(dn/2)*Math.sin(dn/2);return 12742017.6*Math.asin(Math.sqrt(Math.min(1,x)));}
function area(a){if(a.length<3)return 0;var lat=a[0].latitude*Math.PI/180,xy=a.map(function(p){return{x:6378137*p.longitude*Math.PI/180*Math.cos(lat),y:6378137*p.latitude*Math.PI/180};}),s=0;for(var i=0;i<xy.length;i++){var p=xy[i],q=xy[(i+1)%xy.length];s+=p.x*q.y-q.x*p.y;}return Math.abs(s)/2;}
function length(a){var n=0;for(var i=1;i<a.length;i++)n+=hav(a[i-1],a[i]);return n;}
function clear(a){a.forEach(function(x){if(map&&map.hasLayer(x))map.removeLayer(x);});a.length=0;}
function icon(html,size){return L.divIcon({className:"",html:html,iconSize:size||[26,26],iconAnchor:[13,13]});}
function draw(d){
 clear(points);clear(shapes);clear(draft);var byId={};
 (d.points||[]).forEach(function(p,i){byId[p.id]={latitude:p.latitude,longitude:p.longitude};var m=L.marker([p.latitude,p.longitude],{icon:icon('<div class="point-dot">'+(i+1)+'</div>')}).addTo(map);m.on("click",function(){send("point-selected",{id:p.id});m.bindPopup("<b>"+esc(p.name)+"</b><br>X: "+(p.x==null?"—":Number(p.x).toFixed(3))+"<br>Y: "+(p.y==null?"—":Number(p.y).toFixed(3))+"<br>Z: "+(p.z==null?"—":Number(p.z).toFixed(3))).openPopup();});points.push(m);});
 (d.shapes||[]).forEach(function(s){var a=(s.pointIds||[]).map(function(id){return byId[id];});if(a.length!==(s.pointIds||[]).length||a.length<(s.kind==="polygon"?3:2))return;var coords=a.map(function(p){return[p.latitude,p.longitude];}),l=s.kind==="polygon"?L.polygon(coords,{color:"#147d78",weight:3,fillColor:"#35a99d",fillOpacity:.15}):L.polyline(coords,{color:"#147d78",weight:4});l.addTo(map);shapes.push(l);var len=length(s.kind==="polygon"?a.concat([a[0]]):a),ar=s.kind==="polygon"?area(a):0,t=L.marker(l.getBounds().getCenter(),{icon:icon('<div class="shape-chip">'+(s.kind==="polygon"?"مساحت "+ar.toFixed(1)+" m²":"طول "+len.toFixed(1)+" m")+'</div>',[120,28]),interactive:false}).addTo(map);shapes.push(t);if(edges&&s.kind==="polygon")for(var j=0;j<a.length;j++){var x=a[j],y=a[(j+1)%a.length];var e=L.marker([(x.latitude+y.latitude)/2,(x.longitude+y.longitude)/2],{icon:icon('<div class="edge-chip">'+hav(x,y).toFixed(1)+' m</div>',[60,22]),interactive:false}).addTo(map);shapes.push(e);}});
 (d.draft||[]).forEach(function(p,i){if(i===0&&d.draft.length>1){var coords=d.draft.map(function(q){return[q.latitude,q.longitude];}),l=coords.length>=3&&d.polygon?L.polygon(coords,{color:"#d58b26",weight:3,dashArray:"7 6",fillColor:"#e9ad50",fillOpacity:.1}):L.polyline(coords,{color:"#d58b26",weight:3,dashArray:"7 6"});l.addTo(map);draft.push(l);}var m=L.marker([p.latitude,p.longitude],{icon:icon('<div class="point-dot selected">'+(i+1)+'</div>')}).addTo(map);draft.push(m);});
 if(d.fix){var f=L.marker([d.fix.latitude,d.fix.longitude],{icon:icon('<div class="current-dot"></div>',[22,22]),zIndexOffset:1000}).addTo(map);f.bindPopup("<b>موقعیت فعلی</b><br>"+esc(d.fixLabel||"GPS گوشی"));points.push(f);}
}
window.renderSurvey=function(d){last=d;draw(d);};
window.setBase=function(k){if(!bases[k])return;Object.keys(bases).forEach(function(n){if(map.hasLayer(bases[n]))map.removeLayer(bases[n]);});if(refLayer&&map.hasLayer(refLayer))map.removeLayer(refLayer);bases[k].addTo(map);if(k==="hyb")refLayer.addTo(map);active=k;["sat","hyb","street","topo","shade"].forEach(function(n){document.getElementById(n).className=n===k?"active":"";});var labels={sat:"تصویر ماهواره‌ای · منابع Esri",hyb:"تصویر ماهواره‌ای + عوارض · Esri",street:"خیابانی · OpenStreetMap",topo:"توپوگرافی · OpenTopoMap",shade:"سایه‌روشن ارتفاعی · Esri"};document.getElementById("status").textContent=labels[k];if(last)draw(last);setTimeout(function(){map.invalidateSize();},80);};
window.toggleEdges=function(){edges=!edges;document.getElementById("edges").className=edges?"active":"";if(last)draw(last);};
window.zoom=function(n){map.setZoom(map.getZoom()+n);};window.setDrawMode=function(v){drawMode=!!v;};window.centerMap=function(a,b){map.setView([a,b],18);};
function init(){if(!window.L){send("error",{message:"کتابخانه نقشه بارگذاری نشد؛ اینترنت را بررسی کنید."});return;}map=L.map("map",{zoomControl:false,attributionControl:true,preferCanvas:true}).setView([center.latitude,center.longitude],17);L.control.zoom({position:"bottomright"}).addTo(map);
bases.sat=L.tileLayer("https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}",{maxZoom:19,maxNativeZoom:19,attribution:"Sources: Esri, Maxar, Earthstar Geographics, and the GIS User Community",updateWhenIdle:true,keepBuffer:3});
bases.street=L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png",{maxZoom:19,attribution:"© OpenStreetMap contributors",updateWhenIdle:true,keepBuffer:3});
bases.topo=L.tileLayer("https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png",{maxZoom:17,attribution:"© OpenTopoMap (CC-BY-SA) · © OpenStreetMap contributors",updateWhenIdle:true,keepBuffer:3});
bases.shade=L.tileLayer("https://server.arcgisonline.com/ArcGIS/rest/services/Elevation/World_Hillshade/MapServer/tile/{z}/{y}/{x}",{maxZoom:16,maxNativeZoom:16,attribution:"Hillshade: Esri",updateWhenIdle:true,keepBuffer:3});
refLayer=L.tileLayer("https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}",{maxZoom:19,attribution:"Labels and boundaries: Esri",opacity:.95,updateWhenIdle:true,keepBuffer:3});
map.on("click",function(e){if(drawMode)send("tap",{latitude:e.latlng.lat,longitude:e.latlng.lng});});map.on("tileerror",function(){send("tile-error",{layer:active});});bases.sat.addTo(map);send("ready");}
init();
})();
</script></body></html>\`;
}

export default function GoogleSurveyMap({ initialCenter, points, draftPoints, shapes = [], draftIsPolygon, drawMode, onMapTap, onLoadError, height = 320, recenterPosition = null, currentFix = null, fixLabel = "GPS گوشی" }: Props) {
 const webView=useRef<WebView>(null);const [webReady,setWebReady]=useState(false);
 const center=useMemo(()=>initialCenter&&Number.isFinite(initialCenter.latitude)&&Number.isFinite(initialCenter.longitude)?initialCenter:DEFAULT_CENTER,[initialCenter]);
 const html=useMemo(()=>makeHtml(center),[center]);
 const data=useMemo(()=>{const enrich=(p:MapPoint)=>{const u=isUTMDomainValid(p.latitude,p.longitude)?toUTM(p.latitude,p.longitude):null;return {...p,x:u?.easting??null,y:u?.northing??null,z:p.altitude??null};};return{points:points.map(enrich),draft:draftPoints.map(enrich),polygon:draftIsPolygon,shapes,fix:currentFix&&isUTMDomainValid(currentFix.latitude,currentFix.longitude)?currentFix:null,fixLabel};},[points,draftPoints,draftIsPolygon,shapes,currentFix,fixLabel]);
 const inject=useCallback((script:string)=>{if(Platform.OS!=="web"&&webReady&&webView.current)webView.current.injectJavaScript(script+";true;");},[webReady]);
 useEffect(()=>{inject("window.renderSurvey&&window.renderSurvey("+JSON.stringify(data)+")");},[data,inject]);
 useEffect(()=>{inject("window.setDrawMode&&window.setDrawMode("+(drawMode?"true":"false")+")");},[drawMode,inject]);
 useEffect(()=>{if(recenterPosition)inject("window.centerMap&&window.centerMap("+recenterPosition.latitude+","+recenterPosition.longitude+")");},[recenterPosition,inject]);
 const handleMessage=(event:WebViewMessageEvent)=>{try{const m=JSON.parse(event.nativeEvent.data) as {type?:string;latitude?:number;longitude?:number;message?:string;layer?:string};if(m.type==="tap"&&Number.isFinite(m.latitude)&&Number.isFinite(m.longitude))onMapTap(m.latitude!,m.longitude!);if(m.type==="error")onLoadError(m.message||"بارگذاری نقشه ناموفق بود.");if(m.type==="tile-error")onLoadError("بارگذاری بخشی از نقشه ناموفق بود؛ اتصال اینترنت یا دسترسی سرویس را بررسی کنید.");}catch{onLoadError("پاسخ نقشه قابل خواندن نبود.");}};
 if(Platform.OS==="web")return <View style={{height,backgroundColor:"#e9efed",alignItems:"center",justifyContent:"center",padding:18}}><Ionicons name="map-outline" size={30} color="#123c43"/><Text style={{color:"#123c43",fontWeight:"800",marginTop:8}}>نقشه میدانی در نسخه Android</Text><Text style={{color:"#647773",textAlign:"center",marginTop:5,lineHeight:20}}>برای ثبت موقعیت، ترسیم و انتخاب لایه نقشه از نسخه Android استفاده کنید.</Text></View>;
 return <View style={{height,backgroundColor:"#e9efed",overflow:"hidden",borderRadius:16}}><NativeMapWebView ref={(instance)=>{webView.current=instance;}} originWhitelist={["https://*","about:blank"]} source={{html,baseUrl:mapBaseUrl}} javaScriptEnabled domStorageEnabled onMessage={handleMessage} onError={()=>onLoadError("بارگذاری نقشه با خطا روبه‌رو شد؛ اینترنت را بررسی کنید.")} onHttpError={()=>onLoadError("سرور نقشه پاسخ خطا داد؛ اتصال اینترنت را بررسی کنید.")} onLoadEnd={()=>{setWebReady(true);webView.current?.injectJavaScript("window.renderSurvey&&window.renderSurvey("+JSON.stringify(data)+");window.setDrawMode&&window.setDrawMode("+(drawMode?"true":"false")+");true;");}} style={{flex:1}}/></View>;
}
