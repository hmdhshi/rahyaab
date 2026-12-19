import { useCallback, useEffect, useMemo, useRef, useState, type ComponentType } from "react";
import { Platform, Text, View } from "react-native";
import WebView, { type WebViewMessageEvent } from "react-native-webview";
import type { GeoPoint, SurveyShape } from "@/lib/surveying";

type NativeMapWebViewProps = {
  ref?: (instance: WebView | null) => void;
  originWhitelist: string[];
  source: { html: string };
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
type MapPoint = Pick<GeoPoint, "id" | "name" | "latitude" | "longitude">;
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
};
const DEFAULT_CENTER = { latitude: 35.6892, longitude: 51.389 };

function makeHtml(center: LatLng): string {
  const safeCenter = JSON.stringify(center).replace(/</g, "\\u003c");
  return `<!doctype html><html lang="fa"><head><meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no"><link rel="stylesheet" href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css"><style>html,body,#map{height:100%;width:100%;margin:0;padding:0;background:#e8eee8;font-family:Arial,sans-serif}.leaflet-control-attribution{font-size:9px}.leaflet-control-zoom a{color:#17382f}</style></head><body><div id="map"></div><script src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js"></script><script>
(function(){
var center=${safeCenter},map=null,markers=[],layers=[],drawMode=false;
function send(type,data){try{window.ReactNativeWebView.postMessage(JSON.stringify(Object.assign({type:type},data||{})));}catch(_){}}
function clearLayers(){markers.forEach(function(x){map.removeLayer(x)});layers.forEach(function(x){map.removeLayer(x)});markers=[];layers=[];}
window.renderSurvey=function(points,draft,polygon,shapes){
 if(!map)return;clearLayers();var byId={};
 (points||[]).forEach(function(p,i){var lat=Number(p.latitude),lng=Number(p.longitude);if(!isFinite(lat)||!isFinite(lng))return;byId[p.id]=[lat,lng];var marker=L.circleMarker([lat,lng],{radius:6,color:'#fff',weight:2,fillColor:'#176b50',fillOpacity:1}).addTo(map).bindTooltip(String(p.name||('P'+(i+1))),{direction:'top'});markers.push(marker);});
 (shapes||[]).forEach(function(s){var coords=(s.pointIds||[]).map(function(id){return byId[id]}).filter(Boolean);if(coords.length!==(s.pointIds||[]).length||coords.length<(s.kind==='polygon'?3:2))return;var layer=s.kind==='polygon'?L.polygon(coords,{color:'#176b50',weight:3,fillColor:'#29956e',fillOpacity:.16}):L.polyline(coords,{color:'#176b50',weight:3});layer.addTo(map).bindTooltip(String(s.name||'هندسه'));layers.push(layer);});
 var draftCoords=(draft||[]).map(function(p){return [Number(p.latitude),Number(p.longitude)]}).filter(function(p){return isFinite(p[0])&&isFinite(p[1])});
 if(draftCoords.length){var draftLayer=polygon&&draftCoords.length>=3?L.polygon(draftCoords,{color:'#d88722',weight:3,dashArray:'6 5',fillOpacity:.08}):L.polyline(draftCoords,{color:'#d88722',weight:3,dashArray:'6 5'});draftLayer.addTo(map);layers.push(draftLayer);draftCoords.forEach(function(c,i){var dot=L.circleMarker(c,{radius:5,color:'#fff',weight:2,fillColor:'#d88722',fillOpacity:1}).addTo(map);markers.push(dot);});}
 var all=[];Object.keys(byId).forEach(function(k){all.push(byId[k])});draftCoords.forEach(function(c){all.push(c)});
 if(all.length>1){map.fitBounds(L.latLngBounds(all).pad(.18),{maxZoom:19});}else if(all.length===1){map.setView(all[0],18);}
};
window.centerSurveyMap=function(lat,lng){if(map&&isFinite(lat)&&isFinite(lng))map.setView([lat,lng],18);};
function init(){if(!window.L){send('error',{message:'نقشهٔ پایه بارگذاری نشد؛ اتصال اینترنت را بررسی کنید.'});return;}map=L.map('map',{zoomControl:true,attributionControl:true}).setView([center.latitude,center.longitude],17);L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png',{maxZoom:20,attribution:'© OpenStreetMap'}).addTo(map);map.on('click',function(e){if(drawMode)send('tap',{latitude:e.latlng.lat,longitude:e.latlng.lng});});send('ready');}
window.setSurveyDrawMode=function(value){drawMode=!!value;};
init();
})();
</script></body></html>`;
}

export default function GoogleSurveyMap({ initialCenter, points, draftPoints, shapes = [], draftIsPolygon, drawMode, onMapTap, onLoadError, height = 310, recenterPosition = null }: Props) {
  const webView = useRef<WebView>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const center = useMemo(() => initialCenter && Number.isFinite(initialCenter.latitude) && Number.isFinite(initialCenter.longitude) ? initialCenter : DEFAULT_CENTER, [initialCenter]);
  const [html] = useState(() => makeHtml(center));
  const reportError = useCallback((message: string) => { setLoadError(message); onLoadError(message); }, [onLoadError]);
  useEffect(() => {
    if (Platform.OS === "web" || loadError || !webView.current) return;
    const serialized = JSON.stringify(points).replace(/</g, "\\u003c");
    const draft = JSON.stringify(draftPoints).replace(/</g, "\\u003c");
    const savedShapes = JSON.stringify(shapes).replace(/</g, "\\u003c");
    webView.current.injectJavaScript(`window.renderSurvey&&window.renderSurvey(${serialized},${draft},${draftIsPolygon},${savedShapes});true;`);
  }, [points, draftPoints, shapes, draftIsPolygon, loadError]);
  useEffect(() => {
    if (Platform.OS === "web" || loadError || !webView.current) return;
    webView.current.injectJavaScript(`window.setSurveyDrawMode&&window.setSurveyDrawMode(${drawMode ? "true" : "false"});true;`);
  }, [drawMode, loadError]);
  useEffect(() => {
    if (Platform.OS === "web" || loadError || !webView.current || !recenterPosition) return;
    webView.current.injectJavaScript("window.centerSurveyMap&&window.centerSurveyMap(" + recenterPosition.latitude + "," + recenterPosition.longitude + ");true;");
  }, [recenterPosition?.latitude, recenterPosition?.longitude, loadError]);
  const handleMessage = (event: WebViewMessageEvent) => {
    try {
      const message = JSON.parse(event.nativeEvent.data) as { type?: string; latitude?: number; longitude?: number; message?: string };
      if (message.type === "tap" && Number.isFinite(message.latitude) && Number.isFinite(message.longitude)) onMapTap(message.latitude!, message.longitude!);
      if (message.type === "error") reportError(message.message || "بارگذاری نقشه ناموفق بود.");
    } catch { reportError("پاسخ نامعتبر از نقشه دریافت شد."); }
  };
  if (Platform.OS === "web") return <View style={{ flex: 1, minHeight: 240, justifyContent: "center", alignItems: "center", backgroundColor: "#e8eee8", padding: 18 }}><Text style={{ color: "#52665b", textAlign: "center", lineHeight: 22 }}>نقشهٔ آنلاین در نسخهٔ وب به اتصال نقشهٔ وب نیاز دارد. در نسخهٔ Android نقشهٔ OpenStreetMap بدون کلید Google نمایش داده می‌شود.</Text></View>;
  if (loadError) return <View style={{ height, justifyContent: "center", padding: 18, backgroundColor: "#f3f4ed" }}><Text style={{ textAlign: "center", color: "#52665b" }}>{loadError}</Text></View>;
  return <View style={{ height, overflow: "hidden", backgroundColor: "#e8eee8" }}><NativeMapWebView ref={(instance) => { webView.current = instance; }} originWhitelist={["https://*", "about:blank"]} source={{ html }} javaScriptEnabled domStorageEnabled onMessage={handleMessage} onError={() => reportError("بارگذاری نقشه ناموفق بود؛ اینترنت را بررسی کنید.")} onHttpError={() => reportError("سرور نقشه پاسخ خطا داد؛ اتصال اینترنت را بررسی کنید.")} style={{ flex: 1 }} onLoadEnd={() => {
    const serialized = JSON.stringify(points).replace(/</g, "\\u003c");
    const draft = JSON.stringify(draftPoints).replace(/</g, "\\u003c");
    const savedShapes = JSON.stringify(shapes).replace(/</g, "\\u003c");
    webView.current?.injectJavaScript(`window.setSurveyDrawMode&&window.setSurveyDrawMode(${drawMode});window.renderSurvey&&window.renderSurvey(${serialized},${draft},${draftIsPolygon},${savedShapes});${recenterPosition ? `window.centerSurveyMap&&window.centerSurveyMap(${recenterPosition.latitude},${recenterPosition.longitude});` : ""}true;`);
  }} /></View>;
}
