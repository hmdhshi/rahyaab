import Constants from "expo-constants";
import { useCallback, useEffect, useMemo, useRef, useState, type ComponentType } from "react";
import { Platform, Pressable, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import WebView, { type WebViewMessageEvent } from "react-native-webview";
import type { GeoPoint } from "@/lib/surveying";

// react-native-webview 14's declaration resolves to `never` under this Expo TS setup;
// retain the actual WebView instance API while narrowing the props used by this component.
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
};
const NativeMapWebView = WebView as unknown as ComponentType<NativeMapWebViewProps>;

type LatLng = { latitude: number; longitude: number };
type Props = {
  initialCenter: LatLng | null;
  currentLocation: LatLng | null;
  focusPoint?: LatLng | null;
  points: Pick<GeoPoint, "id" | "name" | "latitude" | "longitude">[];
  draftPoints: Pick<GeoPoint, "id" | "name" | "latitude" | "longitude">[];
  draftIsPolygon: boolean;
  drawMode: boolean;
  onMapTap: (latitude: number, longitude: number) => void;
  onLoadError: (message: string) => void;
};

type RuntimeExtra = { mapsApiBaseUrl?: string; mapsOrigin?: string; googleMapsBrowserKey?: string };
const DEFAULT_CENTER = { latitude: 35.6892, longitude: 51.389 };

function makeHtml(apiBaseUrl: string, browserKey: string, center: LatLng): string {
  const scriptUrl = `${apiBaseUrl.replace(/\/$/, "")}/v1/maps/proxy/maps/api/js?key=${encodeURIComponent(browserKey)}&libraries=geometry`;
  const safeScriptUrl = JSON.stringify(scriptUrl).replace(/</g, "\\u003c");
  const safeCenter = JSON.stringify(center);
  return `<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no"><style>html,body,#map{height:100%;width:100%;margin:0;padding:0;background:#edf2ec;font-family:Arial,sans-serif}#error{display:none;padding:20px;color:#6b2929}</style></head><body><div id="map"></div><div id="error"></div><script>
    (function(){
      var initialCenter=${safeCenter}, map, markers=[], shapes=[], pendingFocus=null;window.__surveyPoints=[];window.__surveyDraft=[];window.__surveyPolygon=false;window.__surveyDrawMode=false;
      function send(type,data){try{window.ReactNativeWebView.postMessage(JSON.stringify(Object.assign({type:type},data||{})));}catch(_){}}
      function fail(message){document.getElementById('map').style.display='none';var e=document.getElementById('error');e.style.display='block';e.textContent=message;send('error',{message:message});}
      window.renderSurvey=function(points,draft,polygon){ if(!map||!window.google)return; markers.forEach(function(m){m.setMap(null)}); shapes.forEach(function(s){s.setMap(null)}); markers=[];shapes=[];
        (points||[]).forEach(function(p,i){var pos={lat:Number(p.latitude),lng:Number(p.longitude)};if(!isFinite(pos.lat)||!isFinite(pos.lng))return;var marker=new google.maps.Marker({position:pos,map:map,title:String(p.name||('Point '+(i+1))),label:{text:String(p.name||('P'+(i+1))),color:'#17332d',fontSize:'11px',fontWeight:'bold'}});markers.push(marker);});
        var path=(draft||[]).map(function(p){return {lat:Number(p.latitude),lng:Number(p.longitude)}});if(path.length>1){var shape=polygon&&path.length>=3?new google.maps.Polygon({paths:path,map:map,strokeColor:'#26735c',strokeWeight:3,fillColor:'#26735c',fillOpacity:.15,clickable:false}):new google.maps.Polyline({path:path,map:map,strokeColor:'#d88722',strokeWeight:3,clickable:false});shapes.push(shape);}
      };
      window.focusSurveyPoint=function(p){if(!p)return;var lat=Number(p.latitude),lng=Number(p.longitude);if(!isFinite(lat)||!isFinite(lng))return;if(!map){pendingFocus={latitude:lat,longitude:lng};return;}var pos={lat:lat,lng:lng};map.panTo(pos);map.setZoom(17);};
      function init(){try{map=new google.maps.Map(document.getElementById('map'),{center:initialCenter,zoom:15,disableDefaultUI:false,clickableIcons:false,gestureHandling:'greedy'});map.addListener('click',function(e){if(window.__surveyDrawMode&&e.latLng)send('tap',{latitude:e.latLng.lat(),longitude:e.latLng.lng()});});window.renderSurvey(window.__surveyPoints,window.__surveyDraft,window.__surveyPolygon);if(pendingFocus)window.focusSurveyPoint(pendingFocus);send('ready');}catch(e){fail('Map could not be initialized. Check network access.');}}
      var script=document.createElement('script');script.src=${safeScriptUrl};script.async=true;script.onload=init;script.onerror=function(){fail('Google Maps could not load. Check the map key and network connection.');};document.head.appendChild(script);
    })();
  </script></body></html>`;
}

export default function GoogleSurveyMap({ initialCenter, currentLocation, focusPoint, points, draftPoints, draftIsPolygon, drawMode, onMapTap, onLoadError }: Props) {
  const webView = useRef<WebView>(null);
  const setWebView = useCallback((instance: WebView | null) => { webView.current = instance; }, []);
  const [loadError, setLoadError] = useState<string | null>(null);
  const extra = (Constants.expoConfig?.extra ?? {}) as RuntimeExtra;
  const apiBaseUrl = extra.mapsApiBaseUrl?.trim() ?? "";
  const mapsOrigin = extra.mapsOrigin?.trim() ?? "";
  const browserKey = extra.googleMapsBrowserKey?.trim() ?? "";
  const [mapInitialCenter] = useState<LatLng>(() => initialCenter && Number.isFinite(initialCenter.latitude) && Number.isFinite(initialCenter.longitude) ? initialCenter : DEFAULT_CENTER);
  const html = useMemo(() => apiBaseUrl && browserKey ? makeHtml(apiBaseUrl, browserKey, mapInitialCenter) : "", [apiBaseUrl, browserKey, mapInitialCenter]);
  const webViewSource = useMemo(() => ({ html, baseUrl: mapsOrigin }), [html, mapsOrigin]);
  const focusLatitude = focusPoint?.latitude;
  const focusLongitude = focusPoint?.longitude;
  const reportError = useCallback((message: string) => { setLoadError(message); onLoadError(message); }, [onLoadError]);
  const focusCurrentLocation = () => {
    if (!currentLocation) return;
    const serialized = JSON.stringify(currentLocation).replace(/</g, "\\u003c");
    webView.current?.injectJavaScript(`window.focusSurveyPoint&&window.focusSurveyPoint(${serialized});true;`);
  };
  const configError = Platform.OS === "web" ? null : !browserKey ? "کلید مرورگری Google Maps در این build تنظیم نشده است." : !apiBaseUrl ? "نشانی پراکسی نقشه در build تنظیم نشده است؛ MANUS_API_URL لازم است." : !mapsOrigin ? "مبدأ مجاز WebView نقشه تنظیم نشده است." : null;
  const activeError = loadError ?? configError;
  useEffect(() => { if (configError) onLoadError(configError); }, [configError, onLoadError]);
  useEffect(() => {
    if (Platform.OS === "web" || activeError || !webView.current) return;
    const serialized = JSON.stringify(points).replace(/</g, "\\u003c");
    const draft = JSON.stringify(draftPoints).replace(/</g, "\\u003c");
    webView.current.injectJavaScript(`window.__surveyPoints=${serialized};window.__surveyDraft=${draft};window.__surveyPolygon=${draftIsPolygon};window.renderSurvey&&window.renderSurvey(window.__surveyPoints,window.__surveyDraft,window.__surveyPolygon);true;`);
  }, [points, draftPoints, draftIsPolygon, activeError]);
  useEffect(() => {
    if (Platform.OS === "web" || activeError || !webView.current) return;
    webView.current.injectJavaScript(`window.__surveyDrawMode=${drawMode ? "true" : "false"};true;`);
  }, [drawMode, activeError]);
  useEffect(() => {
    if (Platform.OS === "web" || activeError || !webView.current || focusLatitude == null || focusLongitude == null) return;
    const serialized = JSON.stringify({ latitude: focusLatitude, longitude: focusLongitude }).replace(/</g, "\\u003c");
    webView.current.injectJavaScript(`window.focusSurveyPoint&&window.focusSurveyPoint(${serialized});true;`);
  }, [focusLatitude, focusLongitude, activeError]);
  const handleMessage = (event: WebViewMessageEvent) => {
    try {
      const message = JSON.parse(event.nativeEvent.data) as { type?: string; latitude?: number; longitude?: number; message?: string };
      if (message.type === "tap" && Number.isFinite(message.latitude) && Number.isFinite(message.longitude)) onMapTap(message.latitude!, message.longitude!);
      if (message.type === "error") reportError(message.message || "Google Maps failed to load.");
    } catch { reportError("Invalid response received from the map."); }
  };
  if (Platform.OS === "web") return <Fallback message="Interactive Google Maps is available in the native app only. The schematic survey map remains available below." />;
  if (activeError || !html) return <Fallback message={activeError || "Google Maps is unavailable. Check the browser key and network connection."} />;
  return <View style={{ height: 310, overflow: "hidden", borderRadius: 14, backgroundColor: "#edf2ec" }}><NativeMapWebView ref={setWebView} originWhitelist={["https://*", "file://*"]} source={webViewSource} javaScriptEnabled domStorageEnabled onMessage={handleMessage} onError={() => reportError("بارگذاری Google Maps ناموفق بود؛ اینترنت و کلید مرورگری را بررسی کنید.")} onHttpError={() => reportError("پراکسی نقشه پاسخ خطا داد؛ اتصال یا پیکربندی پراکسی را بررسی کنید.")} onLoadEnd={() => {
    const serialized = JSON.stringify(points).replace(/</g, "\\u003c");
    const draft = JSON.stringify(draftPoints).replace(/</g, "\\u003c");
    const focus = focusPoint ? JSON.stringify({ latitude: focusPoint.latitude, longitude: focusPoint.longitude }).replace(/</g, "\\u003c") : "null";
    webView.current?.injectJavaScript(`window.__surveyDrawMode=${drawMode};window.__surveyPoints=${serialized};window.__surveyDraft=${draft};window.__surveyPolygon=${draftIsPolygon};window.renderSurvey&&window.renderSurvey(window.__surveyPoints,window.__surveyDraft,window.__surveyPolygon);window.focusSurveyPoint&&window.focusSurveyPoint(${focus});true;`);
  }} /><Pressable onPress={focusCurrentLocation} disabled={!currentLocation} accessibilityRole="button" accessibilityLabel="رفتن به محل کنونی روی نقشه" accessibilityState={{ disabled: !currentLocation }} style={({ pressed }) => [{ position: "absolute", top: 8, right: 8, zIndex: 2, flexDirection: "row", alignItems: "center", gap: 5, paddingHorizontal: 10, paddingVertical: 8, borderRadius: 10, backgroundColor: "#FFFFFF", borderWidth: 1, borderColor: "#dce5df", elevation: 4, shadowColor: "#000000", shadowOpacity: 0.18, shadowRadius: 4, shadowOffset: { width: 0, height: 2 }, opacity: currentLocation ? 1 : 0.55 }, pressed && currentLocation ? { opacity: 0.78 } : null]}><Ionicons name="locate" size={17} color="#15382f" /><Text style={{ color: "#15382f", fontSize: 12, fontWeight: "800" }}>محل کنونی</Text></Pressable>{drawMode ? <View pointerEvents="none" style={{ position: "absolute", top: 8, left: 8, right: 132, padding: 7, borderRadius: 8, backgroundColor: "rgba(21,56,47,.88)" }}><Text style={{ color: "white", textAlign: "center", fontSize: 12 }}>روی نقشه بزنید تا نقطهٔ دستی ثبت شود</Text></View> : null}</View>;
}

function Fallback({ message }: { message: string }) { return <View style={{ minHeight: 100, justifyContent: "center", padding: 16, borderRadius: 14, backgroundColor: "#f3f4ed" }}><Text style={{ textAlign: "center", color: "#52665b", lineHeight: 22 }}>{message}</Text></View>; }
