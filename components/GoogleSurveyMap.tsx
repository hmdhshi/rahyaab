import Constants from "expo-constants";
import { useCallback, useEffect, useMemo, useRef, useState, type ComponentType } from "react";
import { Platform, Text, View } from "react-native";
import WebView, { type WebViewMessageEvent } from "react-native-webview";
import type { GeoPoint, SurveyShape } from "@/lib/surveying";
import { isUTMDomainValid, toUTM } from "@/lib/surveying";

type NativeMapWebViewProps = {
  ref?: (instance: WebView | null) => void;
  originWhitelist: string[];
  source: { html: string; baseUrl?: string };
  javaScriptEnabled: boolean;
  domStorageEnabled: boolean;
  onMessage: (event: WebViewMessageEvent) => void;
  onError: () => void;
  onHttpError: () => void;
  onLoadEnd: () => void;
  style?: object;
};
const NativeMapWebView = WebView as unknown as ComponentType<NativeMapWebViewProps>;
type LatLng = { latitude: number; longitude: number };
type MapPoint = Pick<GeoPoint, "id" | "name" | "latitude" | "longitude"> & Partial<Pick<GeoPoint, "altitude" | "accuracy" | "source">>;
type MapFix = LatLng & { altitude: number | null };
type Props = {
  initialCenter: LatLng | null;
  points: MapPoint[];
  draftPoints: MapPoint[];
  shapes?: SurveyShape[];
  draftIsPolygon: boolean;
  drawMode: boolean;
  onMapTap: (latitude: number, longitude: number) => void;
  onLoadError: (message: string) => void;
  height?: number | `${number}%`;
  recenterPosition?: LatLng | null;
  currentFix?: MapFix | null;
  fixLabel?: string;
};
const DEFAULT_CENTER = { latitude: 35.6892, longitude: 51.389 };
const googleKey = String(Constants.expoConfig?.extra?.googleMapsBrowserKey ?? "");
const mapBaseUrl = String(Constants.expoConfig?.extra?.mapsOrigin ?? "https://rahyaab-mjbhaz5u.manus.space");

function makeHtml(center: LatLng, apiKey: string): string {
  const safeCenter = JSON.stringify(center).replace(/</g, "\\u003c");
  const safeKey = JSON.stringify(apiKey).replace(/</g, "\\u003c");
  return `<!doctype html><html lang="fa"><head><meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no"><link rel="stylesheet" href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css"><style>
html,body,#map,#googleMap{height:100%;width:100%;margin:0;padding:0;background:#e8eee8;font-family:Arial,sans-serif}.map-layer-switch{position:absolute;z-index:1000;top:10px;left:10px;display:flex;gap:5px;background:#fff;padding:4px;border-radius:10px;box-shadow:0 2px 9px #0003}.map-layer-switch button{border:0;border-radius:7px;padding:8px 10px;background:#edf2ed;color:#17382f;font-weight:700;font-size:12px}.map-layer-switch button.active{background:#17382f;color:white}.leaflet-control-attribution{font-size:9px}.leaflet-tooltip{font-size:10px;line-height:1.45;direction:ltr;text-align:left;white-space:pre-line}.leaflet-tooltip.point-label{border:0;background:rgba(255,255,255,.94);box-shadow:0 1px 5px #0003;border-radius:7px}.leaflet-tooltip.edge-label{border:0;background:rgba(255,255,255,.9);font-size:9px;color:#17382f;box-shadow:0 1px 4px #0002}
</style></head><body><div id="map"></div><div id="googleMap" style="display:none"></div><div class="map-layer-switch"><button id="osmBtn" class="active" onclick="switchLayer('osm')">OpenStreetMap</button><button id="googleBtn" onclick="switchLayer('google')">Google Maps</button></div>
<script src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js"></script><script>
(function(){
var center=${safeCenter},apiKey=${safeKey},map=null,gmap=null,markers=[],layers=[],gOverlays=[],drawMode=false,activeLayer='osm',googleLoading=false,googleReady=false,firstRender=true;
function send(type,data){try{window.ReactNativeWebView.postMessage(JSON.stringify(Object.assign({type:type},data||{})));}catch(_){}}
function esc(s){return String(s==null?'':s).replace(/[&<>"']/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c];});}
function dist(a,b){var r=Math.PI/180,dl=(b.latitude-a.latitude)*r,dn=(b.longitude-a.longitude)*r,x=Math.sin(dl/2)**2+Math.cos(a.latitude*r)*Math.cos(b.latitude*r)*Math.sin(dn/2)**2;return 12742017.6*Math.asin(Math.sqrt(Math.min(1,x)));}
function length(arr){var n=0;for(var i=1;i<arr.length;i++)n+=dist(arr[i-1],arr[i]);return n;}
function area(arr){if(arr.length<3)return 0;var lat0=arr[0].latitude*Math.PI/180,xy=arr.map(function(p){return {x:6378137*p.longitude*Math.PI/180*Math.cos(lat0),y:6378137*p.latitude*Math.PI/180};}),sum=0;for(var i=0;i<xy.length;i++){var a=xy[i],b=xy[(i+1)%xy.length];sum+=a.x*b.y-b.x*a.y;}return Math.abs(sum)/2;}
function pointInfo(p){return esc(p.name)+'\\nX: '+(p.x==null?'—':Number(p.x).toFixed(3))+' m\\nY: '+(p.y==null?'—':Number(p.y).toFixed(3))+' m\\nZ: '+(p.z==null?'—':Number(p.z).toFixed(3)+' m');}
function clearOsm(){markers.forEach(function(x){map.removeLayer(x)});layers.forEach(function(x){map.removeLayer(x)});markers=[];layers=[];}
function clearGoogle(){gOverlays.forEach(function(x){x.setMap(null)});gOverlays=[];}
function drawOsm(points,draft,polygon,shapes,fix,fixLabel){
 clearOsm();var byId={};
 (points||[]).forEach(function(p){var c={latitude:Number(p.latitude),longitude:Number(p.longitude)};byId[p.id]=c;var m=L.circleMarker([c.latitude,c.longitude],{radius:6,color:'#fff',weight:2,fillColor:'#176b50',fillOpacity:1}).addTo(map).bindTooltip(pointInfo(p),{direction:'top',permanent:true,className:'point-label'});markers.push(m);});
 (shapes||[]).forEach(function(s){var coords=(s.pointIds||[]).map(function(id){return byId[id]}).filter(Boolean);if(coords.length!==(s.pointIds||[]).length||coords.length<(s.kind==='polygon'?3:2))return;var ll=coords.map(function(c){return [c.latitude,c.longitude]});var layer=s.kind==='polygon'?L.polygon(ll,{color:'#176b50',weight:3,fillColor:'#29956e',fillOpacity:.14}):L.polyline(ll,{color:'#176b50',weight:3});layer.addTo(map);layers.push(layer);var len=length(coords),ar=s.kind==='polygon'?area(coords):0;var centerPt=layer.getBounds().getCenter();var label=L.marker(centerPt,{icon:L.divIcon({className:'',html:'<div style="background:#fff;padding:4px 7px;border-radius:7px;font-size:10px;font-weight:bold;box-shadow:0 1px 4px #0003;white-space:nowrap">'+esc(s.name)+' · '+(s.kind==='polygon'?ar.toFixed(1)+' m² · P '+len.toFixed(1)+' m':len.toFixed(1)+' m')+'</div>',iconSize:null}),interactive:false}).addTo(map);markers.push(label);
 if(s.kind==='polygon'){for(var i=0;i<coords.length;i++){var a=coords[i],b=coords[(i+1)%coords.length],mid={latitude:(a.latitude+b.latitude)/2,longitude:(a.longitude+b.longitude)/2};var edge=L.marker([mid.latitude,mid.longitude],{icon:L.divIcon({className:'',html:'<div style="background:rgba(255,255,255,.92);padding:2px 4px;border-radius:5px;font-size:9px;font-weight:bold;white-space:nowrap">'+dist(a,b).toFixed(1)+' m</div>',iconSize:null}),interactive:false}).addTo(map);markers.push(edge);}}
 });
 var draftCoords=(draft||[]).map(function(p){return {latitude:Number(p.latitude),longitude:Number(p.longitude)}}).filter(function(p){return isFinite(p.latitude)&&isFinite(p.longitude)});
 if(draftCoords.length){var draftLayer=polygon&&draftCoords.length>=3?L.polygon(draftCoords.map(function(p){return [p.latitude,p.longitude]}),{color:'#d88722',weight:3,dashArray:'6 5',fillOpacity:.08}):L.polyline(draftCoords.map(function(p){return [p.latitude,p.longitude]}),{color:'#d88722',weight:3,dashArray:'6 5'});draftLayer.addTo(map);layers.push(draftLayer);if(polygon&&draftCoords.length>=3){var centerD=draftLayer.getBounds().getCenter();var labelD=L.marker(centerD,{icon:L.divIcon({className:'',html:'<div style="background:#fff;padding:4px 7px;border-radius:7px;font-size:10px;font-weight:bold">مساحت '+area(draftCoords).toFixed(1)+' m² · محیط '+length(draftCoords.concat([draftCoords[0]])).toFixed(1)+' m</div>',iconSize:null}),interactive:false}).addTo(map);markers.push(labelD);}}
 if(fix&&isFinite(fix.latitude)&&isFinite(fix.longitude)){var fm=L.circleMarker([fix.latitude,fix.longitude],{radius:10,color:'#fff',weight:3,fillColor:'#1976d2',fillOpacity:1}).addTo(map).bindTooltip('موقعیت فعلی · '+esc(fixLabel||'GPS گوشی'),{permanent:true,direction:'bottom',className:'point-label'});markers.push(fm);}
}
function drawGoogle(points,draft,polygon,shapes,fix,fixLabel){
 if(!gmap)return;clearGoogle();var byId={};(points||[]).forEach(function(p){byId[p.id]={lat:Number(p.latitude),lng:Number(p.longitude)};var m=new google.maps.Marker({position:byId[p.id],map:gmap,title:pointInfo(p),label:{text:String(p.name),color:'#17382f',fontSize:'10px',fontWeight:'bold'}});gOverlays.push(m);});
 (shapes||[]).forEach(function(s){var coords=(s.pointIds||[]).map(function(id){return byId[id]}).filter(Boolean);if(coords.length!==(s.pointIds||[]).length||coords.length<(s.kind==='polygon'?3:2))return;var line=s.kind==='polygon'?new google.maps.Polygon({paths:coords,strokeColor:'#176b50',strokeOpacity:1,strokeWeight:3,fillColor:'#29956e',fillOpacity:.14,map:gmap}):new google.maps.Polyline({path:coords,strokeColor:'#176b50',strokeWeight:3,map:gmap});gOverlays.push(line);var ll=coords.map(function(p){return {latitude:p.lat,longitude:p.lng}}),len=length(ll),ar=s.kind==='polygon'?area(ll):0;var bounds=new google.maps.LatLngBounds();coords.forEach(function(p){bounds.extend(p)});var centerPt=bounds.getCenter();var label=new google.maps.Marker({position:centerPt,map:gmap,icon:{path:google.maps.SymbolPath.CIRCLE,scale:0},label:{text:s.name+' · '+(s.kind==='polygon'?ar.toFixed(1)+' m² · P '+len.toFixed(1)+' m':len.toFixed(1)+' m'),color:'#17382f',fontSize:'11px',fontWeight:'bold'}});gOverlays.push(label);if(s.kind==='polygon'){for(var i=0;i<ll.length;i++){var a=ll[i],b=ll[(i+1)%ll.length],mid={lat:(coords[i].lat+coords[(i+1)%ll.length].lat)/2,lng:(coords[i].lng+coords[(i+1)%ll.length].lng)/2};var e=new google.maps.Marker({position:mid,map:gmap,icon:{path:google.maps.SymbolPath.CIRCLE,scale:0},label:{text:dist(a,b).toFixed(1)+' m',color:'#17382f',fontSize:'9px'}});gOverlays.push(e);}}});
 if(draft&&draft.length){var dp=draft.map(function(p){return {lat:Number(p.latitude),lng:Number(p.longitude)}});var dl=draft.map(function(p){return {latitude:Number(p.latitude),longitude:Number(p.longitude)}});var draftOverlay=polygon&&dp.length>=3?new google.maps.Polygon({paths:dp,strokeColor:'#d88722',strokeWeight:3,fillColor:'#d88722',fillOpacity:.08,map:gmap}):new google.maps.Polyline({path:dp,strokeColor:'#d88722',strokeWeight:3,map:gmap});gOverlays.push(draftOverlay);}
 if(fix){var marker=new google.maps.Marker({position:{lat:fix.latitude,lng:fix.longitude},map:gmap,title:'موقعیت فعلی · '+(fixLabel||'GPS گوشی'),icon:{path:google.maps.SymbolPath.CIRCLE,scale:9,fillColor:'#1976d2',fillOpacity:1,strokeColor:'#fff',strokeWeight:3},zIndex:999});gOverlays.push(marker);}
}
var lastData=null;
window.renderSurvey=function(points,draft,polygon,shapes,fix,fixLabel){lastData=[points,draft,polygon,shapes,fix,fixLabel];drawOsm(points,draft,polygon,shapes,fix,fixLabel);if(googleReady)drawGoogle(points,draft,polygon,shapes,fix,fixLabel);if(firstRender){var loc=fix||((points||[]).length?points[points.length-1]:null);if(loc){var c=[loc.latitude,loc.longitude];map.setView(c,18);if(gmap)gmap.setCenter({lat:c[0],lng:c[1]});}firstRender=false;}};
window.centerSurveyMap=function(lat,lng){if(map&&isFinite(lat)&&isFinite(lng))map.setView([lat,lng],18);if(gmap&&isFinite(lat)&&isFinite(lng))gmap.setCenter({lat:lat,lng:lng});};
window.setSurveyDrawMode=function(value){drawMode=!!value;};
window.switchLayer=function(layer){if(layer==='google'&&!apiKey){send('google-missing');return;}if(layer==='google'){loadGoogle();if(!googleReady)return;}activeLayer=layer;document.getElementById('map').style.display=layer==='osm'?'block':'none';document.getElementById('googleMap').style.display=layer==='google'?'block':'none';document.getElementById('osmBtn').className=layer==='osm'?'active':'';document.getElementById('googleBtn').className=layer==='google'?'active':'';setTimeout(function(){if(layer==='osm')map.invalidateSize();else if(gmap){google.maps.event.trigger(gmap,'resize');}},100);};

function loadGoogle(){if(googleReady||googleLoading)return;googleLoading=true;window.googleReady=function(){googleReady=true;gmap=new google.maps.Map(document.getElementById('googleMap'),{center:center,zoom:18,mapTypeId:'roadmap',mapTypeControl:true,streetViewControl:false,fullscreenControl:false});gmap.addListener('click',function(e){if(drawMode)send('tap',{latitude:e.latLng.lat(),longitude:e.latLng.lng()});});if(lastData)drawGoogle.apply(null,lastData);window.switchLayer('google');send('google-ready');};var s=document.createElement('script');s.src='https://maps.googleapis.com/maps/api/js?key='+encodeURIComponent(apiKey)+'&callback=googleReady';s.async=true;s.defer=true;s.onerror=function(){googleLoading=false;send('google-error');};document.head.appendChild(s);}
function init(){if(!window.L){send('error',{message:'نقشهٔ پایه بارگذاری نشد؛ اتصال اینترنت را بررسی کنید.'});return;}map=L.map('map',{zoomControl:true,attributionControl:true}).setView([center.latitude,center.longitude],17);L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png',{maxZoom:20,attribution:'© OpenStreetMap'}).addTo(map);map.on('click',function(e){if(drawMode)send('tap',{latitude:e.latlng.lat,longitude:e.latlng.lng});});send('ready');}
init();
})();
</script></body></html>`;
}

export default function GoogleSurveyMap({ initialCenter, points, draftPoints, shapes = [], draftIsPolygon, drawMode, onMapTap, onLoadError, height = 310, recenterPosition = null, currentFix = null, fixLabel = "GPS گوشی" }: Props) {
  const webView = useRef<WebView>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const center = useMemo(() => initialCenter && Number.isFinite(initialCenter.latitude) && Number.isFinite(initialCenter.longitude) ? initialCenter : DEFAULT_CENTER, [initialCenter]);
  const [html] = useState(() => makeHtml(center, googleKey));
  const mapData = useMemo(() => {
    const enrich = (point: MapPoint) => {
      const utm = isUTMDomainValid(point.latitude, point.longitude) ? toUTM(point.latitude, point.longitude) : null;
      return { ...point, x: utm?.easting ?? null, y: utm?.northing ?? null, z: point.altitude ?? null };
    };
    const fix = currentFix && isUTMDomainValid(currentFix.latitude, currentFix.longitude) ? { ...currentFix, z: currentFix.altitude } : null;
    return { points: points.map(enrich), draft: draftPoints.map(enrich), shapes, fix, fixLabel };
  }, [points, draftPoints, shapes, currentFix, fixLabel]);
  const reportError = useCallback((message: string) => { setLoadError(message); onLoadError(message); }, [onLoadError]);
  const injectData = useCallback(() => {
    if (Platform.OS === "web" || loadError || !webView.current) return;
    webView.current.injectJavaScript(`window.renderSurvey&&window.renderSurvey(${JSON.stringify(mapData.points)},${JSON.stringify(mapData.draft)},${draftIsPolygon},${JSON.stringify(mapData.shapes)},${JSON.stringify(mapData.fix)},${JSON.stringify(mapData.fixLabel)});true;`);
  }, [mapData, draftIsPolygon, loadError]);
  useEffect(() => { injectData(); }, [injectData]);
  useEffect(() => {
    if (Platform.OS === "web" || loadError || !webView.current) return;
    webView.current.injectJavaScript(`window.setSurveyDrawMode&&window.setSurveyDrawMode(${drawMode ? "true" : "false"});true;`);
  }, [drawMode, loadError]);
  useEffect(() => {
    if (Platform.OS === "web" || loadError || !webView.current || !recenterPosition) return;
    webView.current.injectJavaScript(`window.centerSurveyMap&&window.centerSurveyMap(${recenterPosition.latitude},${recenterPosition.longitude});true;`);
  }, [recenterPosition, loadError]);
  const handleMessage = (event: WebViewMessageEvent) => {
    try {
      const message = JSON.parse(event.nativeEvent.data) as { type?: string; latitude?: number; longitude?: number; message?: string };
      if (message.type === "tap" && Number.isFinite(message.latitude) && Number.isFinite(message.longitude)) onMapTap(message.latitude!, message.longitude!);
      if (message.type === "error") reportError(message.message || "بارگذاری نقشه ناموفق بود.");
      if (message.type === "google-missing") onLoadError("برای فعال‌کردن لایه Google Maps باید کلید مجاز Google Maps JavaScript API در تنظیمات ساخت برنامه ثبت شود.");
      if (message.type === "google-error") onLoadError("بارگذاری Google Maps ناموفق بود؛ کلید API، محدودیت دامنه و فعال‌بودن صورتحساب را بررسی کنید.");
    } catch { reportError("پاسخ نامعتبر از نقشه دریافت شد."); }
  };
  if (Platform.OS === "web") return <View style={{ flex: 1, minHeight: 240, justifyContent: "center", alignItems: "center", backgroundColor: "#e8eee8", padding: 18 }}><Text style={{ color: "#52665b", textAlign: "center", lineHeight: 22 }}>نقشهٔ تعاملی در نسخهٔ وب هنوز فعال نیست. در Android لایهٔ OpenStreetMap و در صورت تنظیم کلید API، لایهٔ رسمی Google Maps در دسترس است.</Text></View>;
  if (loadError) return <View style={{ height, justifyContent: "center", padding: 18, backgroundColor: "#f3f4ed" }}><Text style={{ textAlign: "center", color: "#52665b" }}>{loadError}</Text></View>;
  return <View style={{ height, overflow: "hidden", backgroundColor: "#e8eee8" }}><NativeMapWebView ref={(instance) => { webView.current = instance; }} originWhitelist={["https://*", "about:blank"]} source={{ html, baseUrl: mapBaseUrl }} javaScriptEnabled domStorageEnabled onMessage={handleMessage} onError={() => reportError("بارگذاری نقشه ناموفق بود؛ اینترنت را بررسی کنید.")} onHttpError={() => reportError("سرور نقشه پاسخ خطا داد؛ اتصال اینترنت را بررسی کنید.")} style={{ flex: 1 }} onLoadEnd={() => {
    webView.current?.injectJavaScript(`window.setSurveyDrawMode&&window.setSurveyDrawMode(${drawMode});window.renderSurvey&&window.renderSurvey(${JSON.stringify(mapData.points)},${JSON.stringify(mapData.draft)},${draftIsPolygon},${JSON.stringify(mapData.shapes)},${JSON.stringify(mapData.fix)},${JSON.stringify(mapData.fixLabel)});${recenterPosition ? `window.centerSurveyMap&&window.centerSurveyMap(${recenterPosition.latitude},${recenterPosition.longitude});` : ""}true;`);
  }} /></View>;
}
