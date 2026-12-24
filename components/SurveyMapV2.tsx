import { useCallback, useEffect, useMemo, useRef, useState, type ComponentType } from "react";
import { Platform, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import WebView, { type WebViewMessageEvent } from "react-native-webview";
import Constants from "expo-constants";
import type { GeoPoint, SurveyShape } from "@/lib/surveying";
import { isUTMDomainValid, toUTM } from "@/lib/surveying";

export type MapLayer = "google" | "sat" | "hyb" | "street" | "topo" | "shade";
type LatLng = { latitude: number; longitude: number };
type MapPoint = Pick<GeoPoint, "id" | "name" | "latitude" | "longitude"> & Partial<Pick<GeoPoint, "altitude" | "accuracy" | "source">>;
type MapFix = LatLng & { altitude: number | null; accuracy?: number | null };
type Props = {
  initialCenter: LatLng | null;
  points: MapPoint[];
  draftPoints: MapPoint[];
  shapes?: SurveyShape[];
  draftIsPolygon: boolean;
  drawMode: boolean;
  onMapTap: (latitude: number, longitude: number) => void;
  onLoadError: (message: string) => void;
  onGoogleFailed?: () => void;
  height?: number | "100%";
  recenterPosition?: LatLng | null;
  currentFix?: MapFix | null;
  fixLabel?: string;
  layer?: MapLayer;
  showEdges?: boolean;
};
type WebViewProps = { ref?: (instance: WebView | null) => void; originWhitelist: string[]; source: { html: string; baseUrl?: string }; javaScriptEnabled: boolean; domStorageEnabled: boolean; onMessage: (event: WebViewMessageEvent) => void; onError: () => void; onHttpError: () => void; onLoadEnd: () => void; style?: object };
const NativeMapWebView = WebView as unknown as ComponentType<WebViewProps>;
const DEFAULT_CENTER = { latitude: 35.6892, longitude: 51.389 };
const mapBaseUrl = String(Constants.expoConfig?.extra?.mapsOrigin ?? "https://rahyaab-mjbhaz5u.manus.space");
const googleKey = String(Constants.expoConfig?.extra?.googleMapsBrowserKey ?? "");

function makeHtml(center: LatLng, apiKey: string): string {
 const c=JSON.stringify(center).replace(/</g,"\\u003c");
 const k=JSON.stringify(apiKey).replace(/</g,"\\u003c");
 const l=JSON.stringify("google");
 return `<!doctype html><html lang="fa"><head><meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no"><link rel="stylesheet" href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css">
<style>
html,body,#map{height:100%;width:100%;margin:0;padding:0;background:#e9efed;font-family:Arial,sans-serif}
#googleMap{position:absolute;inset:0;width:100%;height:100%;display:none}
.leaflet-control-attribution{font-size:9px;background:rgba(255,255,255,.88)!important}
.point-dot{width:26px;height:26px;border-radius:50%;display:flex;align-items:center;justify-content:center;background:#123c43;border:2px solid #fff;color:#fff;font-size:10px;font-weight:900;box-shadow:0 2px 6px #0005}.point-dot.selected{background:#d58b26}
@keyframes gpsPulse{0%{box-shadow:0 0 0 5px #3da5ff88,0 2px 6px #0006}70%{box-shadow:0 0 0 22px #3da5ff00,0 2px 6px #0006}100%{box-shadow:0 0 0 5px #3da5ff00,0 2px 6px #0006}}
.current-dot{width:22px;height:22px;border-radius:50%;background:#3da5ff;border:4px solid #fff;box-shadow:0 0 0 8px #3da5ff44,0 2px 6px #0006;animation:gpsPulse 2.2s infinite}
.current-tag{background:#0e1410e6;color:#78c2ff;border:1px solid #3da5ff66;border-radius:6px;padding:2px 6px;font-size:9px;font-weight:800;white-space:nowrap}
.shape-chip{background:#123c43;color:#fff;padding:6px 9px;border-radius:8px;font-size:10px;font-weight:800;white-space:nowrap;box-shadow:0 2px 7px #0004}.edge-chip{background:#fff;color:#123c43;padding:3px 5px;border-radius:6px;font-size:9px;font-weight:800;white-space:nowrap;box-shadow:0 1px 5px #0003}.draft-edge-chip{background:#fff7e9;color:#9a641b;border:1px solid #ead9b9;padding:2px 5px;border-radius:6px;font-size:9px;font-weight:800;white-space:nowrap;box-shadow:0 1px 5px #0003}
.leaflet-popup-content-wrapper{border-radius:12px}.leaflet-popup-content{margin:10px 12px;font-size:12px;line-height:1.7;direction:rtl;text-align:right}
</style></head><body><div id="map"></div><div id="googleMap"></div>
<script src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js"></script><script>
(function(){
var center=${c},latestCenter={lat:center.latitude,lng:center.longitude},apiKey=${k},wantedLayer=${l},map=null,gmap=null,bases={},refLayer=null,active="sat",points=[],shapes=[],draft=[],fixLayers=[],gOverlays=[],gFix=null,drawMode=false,edges=false,last=null,googleLoading=false,googleReady=false,pendingGoogle=false,googleTimer=null;
function send(type,data){try{window.ReactNativeWebView.postMessage(JSON.stringify(Object.assign({type:type},data||{})));}catch(e){}}
function esc(s){return String(s==null?"":s).replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;");}
function hav(a,b){var r=Math.PI/180,dl=(b.latitude-a.latitude)*r,dn=(b.longitude-a.longitude)*r,x=Math.sin(dl/2)*Math.sin(dl/2)+Math.cos(a.latitude*r)*Math.cos(b.latitude*r)*Math.sin(dn/2)*Math.sin(dn/2);return 12742017.6*Math.asin(Math.sqrt(Math.min(1,x)));}
function area(a){if(a.length<3)return 0;var lat=a[0].latitude*Math.PI/180,xy=a.map(function(p){return{x:6378137*p.longitude*Math.PI/180*Math.cos(lat),y:6378137*p.latitude*Math.PI/180};}),s=0;for(var i=0;i<xy.length;i++){var p=xy[i],q=xy[(i+1)%xy.length];s+=p.x*q.y-q.x*p.y;}return Math.abs(s)/2;}
function length(a){var n=0;for(var i=1;i<a.length;i++)n+=hav(a[i-1],a[i]);return n;}
function draftEdges(a,polygon){var out=[];for(var i=1;i<a.length;i++)out.push({a:a[i-1],b:a[i],m:hav(a[i-1],a[i])});if(polygon&&a.length>=3)out.push({a:a[a.length-1],b:a[0],m:hav(a[a.length-1],a[0])});return out;}
function clear(a){a.forEach(function(x){if(map&&map.hasLayer(x))map.removeLayer(x);});a.length=0;}
function clearG(){gOverlays.forEach(function(x){x.setMap(null);});gOverlays=[];}
function clearGFix(){if(gFix){Object.keys(gFix).forEach(function(n){gFix[n].setMap(null);});gFix=null;}}
function updateFixGoogle(d){
 var f=d.fix&&isFinite(d.fix.latitude)&&isFinite(d.fix.longitude)?d.fix:null;
 if(!f){clearGFix();return;}
 var pos={lat:Number(f.latitude),lng:Number(f.longitude)},acc=Number(f.accuracy),hasAcc=isFinite(acc)&&acc>0,title="موقعیت فعلی · "+esc(d.fixLabel||"GPS گوشی");
 if(!gFix){
  gFix={
   acc:new google.maps.Circle({center:pos,radius:hasAcc?acc:1,strokeColor:"#3da5ff",strokeOpacity:.4,strokeWeight:1,fillColor:"#3da5ff",fillOpacity:hasAcc?.12:0,visible:hasAcc,map:gmap}),
   halo:new google.maps.Circle({center:pos,radius:9,strokeColor:"#3da5ff",strokeOpacity:.7,strokeWeight:1,fillColor:"#3da5ff",fillOpacity:.35,map:gmap}),
   dot:gMarker(pos,{icon:{path:google.maps.SymbolPath.CIRCLE,scale:10,fillColor:"#3da5ff",fillOpacity:1,strokeColor:"#fff",strokeWeight:4},title:title},{zIndex:999}),
   label:gMarker(pos,{icon:{path:google.maps.SymbolPath.CIRCLE,scale:0},label:{text:"موقعیت کنونی",color:"#78c2ff",fontSize:"10px",fontWeight:"bold",anchor:{x:0,y:-22}}},{zIndex:1000})
  };
  return;
 }
 gFix.acc.setCenter(pos);gFix.acc.setRadius(hasAcc?acc:1);gFix.acc.setVisible(hasAcc);
 gFix.halo.setCenter(pos);gFix.dot.setPosition(pos);gFix.dot.setTitle(title);gFix.label.setPosition(pos);
}
function icon(html,size,anchor){return L.divIcon({className:"",html:html,iconSize:size||[26,26],iconAnchor:anchor||[13,13]});}
function gDot(n,orange){return {icon:{path:google.maps.SymbolPath.CIRCLE,scale:12,fillColor:orange?"#d58b26":"#123c43",fillOpacity:1,strokeColor:"#fff",strokeWeight:2},label:{text:String(n),color:"#fff",fontSize:"10px",fontWeight:"bold"}};}
function gMarker(position,style,extra){return new google.maps.Marker(Object.assign({position:position,map:gmap},style,extra||{}));}
function drawGoogle(d){
 clearG();var byId={};
 (d.points||[]).forEach(function(p,i){byId[p.id]={lat:Number(p.latitude),lng:Number(p.longitude)};var m=gMarker(byId[p.id],gDot(i+1,false),{title:esc(p.name)+" X:"+(p.x==null?"—":Number(p.x).toFixed(3))+" Y:"+(p.y==null?"—":Number(p.y).toFixed(3))});gOverlays.push(m);});
 (d.shapes||[]).forEach(function(s){var a=(s.pointIds||[]).map(function(id){return byId[id];}).filter(Boolean);if(a.length!==(s.pointIds||[]).length||a.length<(s.kind==="polygon"?3:2))return;
  var l=s.kind==="polygon"?new google.maps.Polygon({paths:a,strokeColor:"#147d78",strokeOpacity:1,strokeWeight:3,fillColor:"#35a99d",fillOpacity:.15,map:gmap}):new google.maps.Polyline({path:a,strokeColor:"#147d78",strokeOpacity:1,strokeWeight:4,map:gmap});gOverlays.push(l);
  var ll=a.map(function(p){return{latitude:p.lat,longitude:p.lng};}),len=length(s.kind==="polygon"?ll.concat([ll[0]]):ll),ar=s.kind==="polygon"?area(ll):0;
  var bounds=new google.maps.LatLngBounds();a.forEach(function(p){bounds.extend(p);});
  var t=gMarker(bounds.getCenter(),{icon:{path:google.maps.SymbolPath.CIRCLE,scale:0},label:{text:s.kind==="polygon"?"مساحت "+ar.toFixed(1)+" m²":"طول "+len.toFixed(1)+" m",color:"#123c43",fontSize:"11px",fontWeight:"bold"}});gOverlays.push(t);
  if(edges&&s.kind==="polygon")draftEdges(ll,true).forEach(function(e){gOverlays.push(gMarker({lat:(e.a.latitude+e.b.latitude)/2,lng:(e.a.longitude+e.b.longitude)/2},{icon:{path:google.maps.SymbolPath.CIRCLE,scale:0},label:{text:e.m.toFixed(1)+" m",color:"#123c43",fontSize:"9px",fontWeight:"bold"}}));});
 });
 var dp=(d.draft||[]).map(function(p){return{lat:Number(p.latitude),lng:Number(p.longitude)};});
 var dlLat=(d.draft||[]).map(function(p){return{latitude:Number(p.latitude),longitude:Number(p.longitude)};});
 if(dp.length>1){var dl=dp.length>=3&&d.polygon?new google.maps.Polygon({paths:dp,strokeColor:"#d58b26",strokeOpacity:.9,strokeWeight:3,fillColor:"#e9ad50",fillOpacity:.1,map:gmap}):new google.maps.Polyline({path:dp,strokeColor:"#d58b26",strokeOpacity:.9,strokeWeight:3,map:gmap});gOverlays.push(dl);}
 draftEdges(dlLat,!!d.polygon).forEach(function(e){var mid={lat:(e.a.latitude+e.b.latitude)/2,lng:(e.a.longitude+e.b.longitude)/2};gOverlays.push(gMarker(mid,{icon:{path:google.maps.SymbolPath.CIRCLE,scale:0},label:{text:e.m.toFixed(1)+" m",color:"#9a641b",fontSize:"10px",fontWeight:"bold"}}));});
 dp.forEach(function(p,i){gOverlays.push(gMarker(p,gDot(i+1,true),{zIndex:500}));});
 updateFixGoogle(d);
}
function draw(d){
 last=d;
 if(active==="google"&&gmap){drawGoogle(d);return;}
 clear(points);clear(shapes);clear(draft);var byId={};
 (d.points||[]).forEach(function(p,i){byId[p.id]={latitude:p.latitude,longitude:p.longitude};var m=L.marker([p.latitude,p.longitude],{icon:icon('<div class="point-dot">'+(i+1)+'</div>')}).addTo(map);m.on("click",function(){send("point-selected",{id:p.id});m.bindPopup("<b>"+esc(p.name)+"</b><br>X: "+(p.x==null?"—":Number(p.x).toFixed(3))+"<br>Y: "+(p.y==null?"—":Number(p.y).toFixed(3))+"<br>Z: "+(p.z==null?"—":Number(p.z).toFixed(3))).openPopup();});points.push(m);});
 (d.shapes||[]).forEach(function(s){var a=(s.pointIds||[]).map(function(id){return byId[id];});if(a.length!==(s.pointIds||[]).length||a.length<(s.kind==="polygon"?3:2))return;var coords=a.map(function(p){return[p.latitude,p.longitude];}),l=s.kind==="polygon"?L.polygon(coords,{color:"#147d78",weight:3,fillColor:"#35a99d",fillOpacity:.15}):L.polyline(coords,{color:"#147d78",weight:4});l.addTo(map);shapes.push(l);var len=length(s.kind==="polygon"?a.concat([a[0]]):a),ar=s.kind==="polygon"?area(a):0,t=L.marker(l.getBounds().getCenter(),{icon:icon('<div class="shape-chip">'+(s.kind==="polygon"?"مساحت "+ar.toFixed(1)+" m²":"طول "+len.toFixed(1)+" m")+'</div>',[120,28]),interactive:false}).addTo(map);shapes.push(t);if(edges&&s.kind==="polygon")draftEdges(a,true).forEach(function(e){var sh=L.marker([(e.a.latitude+e.b.latitude)/2,(e.a.longitude+e.b.longitude)/2],{icon:icon('<div class="edge-chip">'+e.m.toFixed(1)+' m</div>',[60,22]),interactive:false}).addTo(map);shapes.push(sh);});});
 var dd=(d.draft||[]).map(function(p){return{latitude:Number(p.latitude),longitude:Number(p.longitude)};});
 if(dd.length>1){var coords=dd.map(function(q){return[q.latitude,q.longitude];}),l=dd.length>=3&&d.polygon?L.polygon(coords,{color:"#d58b26",weight:3,dashArray:"7 6",fillColor:"#e9ad50",fillOpacity:.1}):L.polyline(coords,{color:"#d58b26",weight:3,dashArray:"7 6"});l.addTo(map);draft.push(l);}
 draftEdges(dd,!!d.polygon).forEach(function(e){var el=L.marker([(e.a.latitude+e.b.latitude)/2,(e.a.longitude+e.b.longitude)/2],{icon:icon('<div class="draft-edge-chip">'+e.m.toFixed(1)+' m</div>',[64,22]),interactive:false}).addTo(map);draft.push(el);});
 dd.forEach(function(p,i){var m=L.marker([p.latitude,p.longitude],{icon:icon('<div class="point-dot selected">'+(i+1)+'</div>')}).addTo(map);draft.push(m);});
 updateFixLeaflet(d);
}
function updateFixLeaflet(d){
 clear(fixLayers);
 if(!d.fix||!isFinite(d.fix.latitude)||!isFinite(d.fix.longitude))return;
 var acc=Number(d.fix.accuracy);
 if(isFinite(acc)&&acc>0){fixLayers.push(L.circle([d.fix.latitude,d.fix.longitude],{radius:acc,color:"#3da5ff",weight:1,opacity:.4,fillColor:"#3da5ff",fillOpacity:.12,interactive:false}).addTo(map));}
 fixLayers.push(L.circle([d.fix.latitude,d.fix.longitude],{radius:9,color:"#3da5ff",weight:1,opacity:.7,fillColor:"#3da5ff",fillOpacity:.35,interactive:false}).addTo(map));
 var f=L.marker([d.fix.latitude,d.fix.longitude],{icon:icon('<div class="current-dot"></div>',[22,22]),zIndexOffset:1000}).addTo(map);f.bindPopup("<b>موقعیت فعلی</b><br>"+esc(d.fixLabel||"GPS گوشی"));fixLayers.push(f);
 fixLayers.push(L.marker([d.fix.latitude,d.fix.longitude],{icon:icon('<div class="current-tag">موقعیت کنونی</div>',[84,20],[11,-14]),interactive:false,zIndexOffset:1001}).addTo(map));
}
window.renderSurvey=function(d){draw(d);};
function failGoogle(reason){if(googleTimer){clearTimeout(googleTimer);googleTimer=null;}googleLoading=false;pendingGoogle=false;send(reason==="missing"?"google-missing":"google-error");if(active==="google"){window.setBase("sat");send("google-failed");}}
function loadGoogle(){
 if(googleReady||googleLoading)return;
 if(!apiKey){failGoogle("missing");return;}
 googleLoading=true;
 googleTimer=setTimeout(function(){if(!googleReady)failGoogle("timeout");},14000);
 window.initMap=function(){
  if(googleTimer){clearTimeout(googleTimer);googleTimer=null;}
  googleReady=true;googleLoading=false;
  try{
   gmap=new google.maps.Map(document.getElementById("googleMap"),{center:latestCenter,zoom:17,mapTypeId:"hybrid",mapTypeControl:true,streetViewControl:false,fullscreenControl:false,zoomControl:true});
   gmap.addListener("click",function(e){if(drawMode)send("tap",{latitude:e.latLng.lat(),longitude:e.latLng.lng()});});
  }catch(err){failGoogle("error");return;}
  send("google-ready");
  pendingGoogle=false;
  window.setBase(wantedLayer);
 };
 var s=document.createElement("script");s.src="https://maps.googleapis.com/maps/api/js?key="+encodeURIComponent(apiKey)+"&libraries=places&callback=initMap";s.async=true;s.defer=true;
 s.onerror=function(){failGoogle("error");};
 document.head.appendChild(s);
}
window.setBase=function(k){
 wantedLayer=k;
 if(k==="google"){
  if(!apiKey){failGoogle("missing");return;}
  if(!googleReady){pendingGoogle=true;loadGoogle();return;}
  Object.keys(bases).forEach(function(n){if(map.hasLayer(bases[n]))map.removeLayer(bases[n]);});
  if(refLayer&&map.hasLayer(refLayer))map.removeLayer(refLayer);
  active="google";document.getElementById("map").style.display="none";document.getElementById("googleMap").style.display="block";
  google.maps.event.trigger(gmap,"resize");if(last)drawGoogle(last);return;
 }
 pendingGoogle=false;clearGFix();
 document.getElementById("googleMap").style.display="none";document.getElementById("map").style.display="block";
 if(!bases[k])return;
 Object.keys(bases).forEach(function(n){if(map.hasLayer(bases[n]))map.removeLayer(bases[n]);});
 if(refLayer&&map.hasLayer(refLayer))map.removeLayer(refLayer);
 bases[k].addTo(map);if(k==="hyb")refLayer.addTo(map);active=k;
 if(last)draw(last);
 setTimeout(function(){map.invalidateSize();},80);
};
window.setShowEdges=function(v){edges=!!v;if(last)draw(last);};
window.zoom=function(n){if(active==="google"&&gmap){gmap.setZoom(gmap.getZoom()+n);return;}map.setZoom(map.getZoom()+n);};
window.setDrawMode=function(v){drawMode=!!v;};
window.centerMap=function(a,b){if(isFinite(a)&&isFinite(b)){latestCenter={lat:a,lng:b};map.setView([a,b],18);if(gmap)gmap.setCenter(latestCenter);}};
function init(){if(!window.L){send("error",{message:"کتابخانه نقشه بارگذاری نشد؛ اینترنت را بررسی کنید."});return;}map=L.map("map",{zoomControl:true,attributionControl:true,preferCanvas:true}).setView([center.latitude,center.longitude],17);
 bases.sat=L.tileLayer("https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}",{maxZoom:19,maxNativeZoom:19,attribution:"Sources: Esri, Maxar, Earthstar Geographics, and the GIS User Community",updateWhenIdle:true,keepBuffer:3});
 bases.street=L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png",{maxZoom:19,attribution:"© OpenStreetMap contributors",updateWhenIdle:true,keepBuffer:3});
 bases.topo=L.tileLayer("https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png",{maxZoom:17,attribution:"© OpenTopoMap (CC-BY-SA) · © OpenStreetMap contributors",updateWhenIdle:true,keepBuffer:3});
 bases.shade=L.tileLayer("https://server.arcgisonline.com/ArcGIS/rest/services/Elevation/World_Hillshade/MapServer/tile/{z}/{y}/{x}",{maxZoom:16,maxNativeZoom:16,attribution:"Hillshade: Esri",updateWhenIdle:true,keepBuffer:3});
 refLayer=L.tileLayer("https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}",{maxZoom:19,attribution:"Labels and boundaries: Esri",opacity:.95,updateWhenIdle:true,keepBuffer:3});
 map.on("click",function(e){if(drawMode)send("tap",{latitude:e.latlng.lat,longitude:e.latlng.lng});});map.on("tileerror",function(){if(active!=="google"&&active!=="sat")send("tile-error",{layer:active});});bases.sat.addTo(map);
 if(wantedLayer==="google"){loadGoogle();}else{window.setBase(wantedLayer);}
 send("ready");}
 init();
})();
</script></body></html>`;
}

export default function GoogleSurveyMap({ initialCenter, points, draftPoints, shapes = [], draftIsPolygon, drawMode, onMapTap, onLoadError, onGoogleFailed, height = 320, recenterPosition = null, currentFix = null, fixLabel = "GPS گوشی", layer = "google", showEdges = false }: Props) {
 const webView=useRef<WebView>(null);const [webReady,setWebReady]=useState(false);
 const center=useMemo(()=>initialCenter&&Number.isFinite(initialCenter.latitude)&&Number.isFinite(initialCenter.longitude)?initialCenter:DEFAULT_CENTER,[initialCenter]);
 const html=useMemo(()=>makeHtml(center,googleKey),[center]);
 const data=useMemo(()=>{const enrich=(p:MapPoint)=>{const u=isUTMDomainValid(p.latitude,p.longitude)?toUTM(p.latitude,p.longitude):null;return {...p,x:u?.easting??null,y:u?.northing??null,z:p.altitude??null};};return{points:points.map(enrich),draft:draftPoints.map(enrich),polygon:draftIsPolygon,shapes,fix:currentFix&&isUTMDomainValid(currentFix.latitude,currentFix.longitude)?currentFix:null,fixLabel};},[points,draftPoints,draftIsPolygon,shapes,currentFix,fixLabel]);
 const inject=useCallback((script:string)=>{if(Platform.OS!=="web"&&webReady&&webView.current)webView.current.injectJavaScript(script+";true;");},[webReady]);
 useEffect(()=>{inject("window.renderSurvey&&window.renderSurvey("+JSON.stringify(data)+")");},[data,inject]);
 useEffect(()=>{inject("window.setDrawMode&&window.setDrawMode("+(drawMode?"true":"false")+")");},[drawMode,inject]);
 useEffect(()=>{inject("window.setBase&&window.setBase("+JSON.stringify(layer)+")");},[layer,inject]);
 useEffect(()=>{inject("window.setShowEdges&&window.setShowEdges("+(showEdges?"true":"false")+")");},[showEdges,inject]);
 useEffect(()=>{if(recenterPosition)inject("window.centerMap&&window.centerMap("+recenterPosition.latitude+","+recenterPosition.longitude+")");},[recenterPosition,inject]);
 const handleMessage=(event:WebViewMessageEvent)=>{try{const m=JSON.parse(event.nativeEvent.data) as {type?:string;latitude?:number;longitude?:number;message?:string};if(m.type==="tap"&&Number.isFinite(m.latitude)&&Number.isFinite(m.longitude))onMapTap(m.latitude!,m.longitude!);if(m.type==="error")onLoadError(m.message||"بارگذاری نقشه ناموفق بود.");if(m.type==="tile-error")onLoadError("بارگذاری بخشی از نقشه ناموفق بود؛ اتصال اینترنت یا دسترسی سرویس را بررسی کنید.");if(m.type==="google-missing")onLoadError("کلید Google Maps در تنظیمات برنامه ثبت نشده است.");if(m.type==="google-error"||m.type==="google-timeout")onLoadError("Google Maps بارگذاری نشد؛ به لایهٔ ماهواره‌ای جایگزین رفتید. برای Google Maps صورتحساب و Maps JavaScript API را در پروژهٔ Google Cloud بررسی کنید.");if(m.type==="google-failed")onGoogleFailed?.();}catch{onLoadError("پاسخ نقشه قابل خواندن نبود.");}};
 if(Platform.OS==="web")return <View style={{height,backgroundColor:"#e9efed",alignItems:"center",justifyContent:"center",padding:18}}><Ionicons name="map-outline" size={30} color="#123c43"/><Text style={{color:"#123c43",fontWeight:"800",marginTop:8}}>نقشه میدانی در نسخه Android</Text><Text style={{color:"#647773",textAlign:"center",marginTop:5,lineHeight:20}}>برای ثبت موقعیت، ترسیم و انتخاب لایه نقشه از نسخه Android استفاده کنید.</Text></View>;
 return <View style={{height,backgroundColor:"#e9efed",overflow:"hidden"}}><NativeMapWebView ref={(instance)=>{webView.current=instance;}} originWhitelist={["https://*","about:blank"]} source={{html,baseUrl:mapBaseUrl}} javaScriptEnabled domStorageEnabled onMessage={handleMessage} onError={()=>onLoadError("بارگذاری نقشه با خطا روبه‌رو شد؛ اینترنت را بررسی کنید.")} onHttpError={()=>onLoadError("سرور نقشه پاسخ خطا داد؛ اتصال اینترنت را بررسی کنید.")} onLoadEnd={()=>{setWebReady(true);const fit=data.fix?"window.centerMap&&window.centerMap("+data.fix.latitude+","+data.fix.longitude+");":"";webView.current?.injectJavaScript("window.renderSurvey&&window.renderSurvey("+JSON.stringify(data)+");window.setDrawMode&&window.setDrawMode("+(drawMode?"true":"false")+");window.setBase&&window.setBase("+JSON.stringify(layer)+");window.setShowEdges&&window.setShowEdges("+(showEdges?"true":"false")+");"+fit+"true;");}} style={{flex:1}}/></View>;
}
