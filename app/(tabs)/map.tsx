import { useMemo, useState } from "react";
import { Alert, Modal, Pressable, ScrollView, Text, TextInput, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { SafeAreaView } from "react-native-safe-area-context";
import { useSurvey } from "@/components/survey-provider";
import { C, S, Page, Card, Badge, SectionTitle, AppButton, StorageNotice } from "@/components/survey-ui";
import { isUTMDomainValid, toUTM, shapeLength, polygonAreaSquareMeters } from "@/lib/surveying";
function RowAction({label,icon,onPress,selected=false}:{label:string;icon:keyof typeof Ionicons.glyphMap;onPress:()=>void;selected?:boolean}){
 return <Pressable onPress={onPress} style={{flexDirection:"row",alignItems:"center",gap:8,padding:10,borderRadius:12,backgroundColor:selected?"#e4f3f1":"#f5f7f5",borderWidth:1,borderColor:selected?"#147d78":"#e0e8e5"}}><Ionicons name={icon} size={17} color={selected?"#147d78":"#647773"}/><Text style={{fontSize:12,fontWeight:"800",color:"#123c43"}}>{label}</Text></Pressable>;
}
export default function GeometryScreen(){
 const {points,shapes,createShape,removePoint,addPoint,storageError,ready}=useSurvey();
 const [selected,setSelected]=useState<string[]>([]),[manualOpen,setManualOpen]=useState(false),[lat,setLat]=useState(""),[lng,setLng]=useState(""),[name,setName]=useState("");
 const validPoints=useMemo(()=>points.filter(p=>isUTMDomainValid(p.latitude,p.longitude)),[points]);
 const make=(kind:"line"|"polygon")=>{const needed=kind==="line"?2:3;if(selected.length<needed){Alert.alert("نقاط کافی نیست","برای خط حداقل ۲ و برای پلیگون حداقل ۳ نقطه انتخاب کنید.");return;}const result=createShape(kind,selected);if(result){setSelected([]);Alert.alert("هندسه ساخته شد",result.name+" با "+result.pointIds.length+" رأس ایجاد شد.");}};
 const saveManual=()=>{const a=Number(lat),b=Number(lng);if(!Number.isFinite(a)||!Number.isFinite(b)||a < -90||a>90||b < -180||b>180){Alert.alert("مختصات نامعتبر","عرض و طول جغرافیایی را به‌درستی وارد کنید.");return;}addPoint({latitude:a,longitude:b,altitude:null,accuracy:null,capturedAt:new Date().toISOString()},name.trim()||undefined,"manual");setLat("");setLng("");setName("");setManualOpen(false);};
 const remove=(id:string,label:string)=>Alert.alert("حذف نقطه", "نقطه "+label+" از پروژه حذف شود؟",[{text:"انصراف",style:"cancel"},{text:"حذف",style:"destructive",onPress:()=>{removePoint(id);setSelected(s=>s.filter(x=>x!==id));}}]);
 return <Page eyebrow="مدیریت داده‌های برداشت" title="نقاط و هندسه‌ها" subtitle="نقاط را انتخاب کنید و با راهنمای تعداد رأس، خط یا پلیگون بسازید.">
 <StorageNotice message={storageError}/>
 <Card style={{gap:12}}>
  <SectionTitle trailing={<Badge label={points.length+" نقطه"} tone="good"/>}>ابزار ساخت هندسه</SectionTitle>
  <Text style={S.small}>ابتدا نقاط موردنظر را از فهرست پایین انتخاب کنید. ترتیب انتخاب، ترتیب اتصال رأس‌ها خواهد بود.</Text>
  <View style={{flexDirection:"row",gap:8}}><View style={{flex:1}}><AppButton label={"ساخت خط · "+selected.length+" انتخاب"} icon="git-branch-outline" variant="secondary" onPress={()=>make("line")}/></View><View style={{flex:1}}><AppButton label={"ساخت پلیگون · "+selected.length+" انتخاب"} icon="shapes-outline" onPress={()=>make("polygon")}/></View></View>
  <View style={{flexDirection:"row",justifyContent:"space-between",alignItems:"center"}}><Text style={S.small}>{validPoints.length+" نقطه دارای مختصات UTM معتبر"}</Text><AppButton label="ثبت مختصات دستی" icon="add-circle-outline" variant="secondary" onPress={()=>setManualOpen(true)}/></View>
 </Card>
 <Card>
  <SectionTitle trailing={<Badge label={selected.length+" انتخاب"}/>} >فهرست نقاط پروژه</SectionTitle>
  {points.length===0?<View style={{padding:18,alignItems:"center",gap:8}}><Ionicons name="location-outline" size={30} color={C.muted}/><Text style={S.body}>هنوز نقطه‌ای ثبت نشده است.</Text><Text style={S.small}>از صفحه برداشت، GPS را ثبت کنید یا مختصات دستی وارد کنید.</Text></View>:points.map((p,i)=>{const u=isUTMDomainValid(p.latitude,p.longitude)?toUTM(p.latitude,p.longitude):null,chosen=selected.includes(p.id);return <View key={p.id} style={{paddingVertical:9,borderTopWidth:i?1:0,borderTopColor:C.line,gap:7}}>
   <View style={{flexDirection:"row",alignItems:"center",gap:8}}>
    <Pressable onPress={()=>u?setSelected(s=>chosen?s.filter(x=>x!==p.id):[...s,p.id]):Alert.alert("مختصات نامعتبر","این نقطه در محدوده UTM معتبر نیست.")} style={{width:32,height:32,borderRadius:10,backgroundColor:chosen?C.greenDeep:"#eef2ef",alignItems:"center",justifyContent:"center"}}><Ionicons name={chosen?"checkmark":"ellipse-outline"} size={18} color={chosen?"#fff":C.muted}/></Pressable>
    <View style={{flex:1,alignItems:"flex-end",gap:2}}><Text style={[S.body,{fontWeight:"900"}]}>{p.name}</Text><Text style={[S.small,{fontSize:10}]}>{p.source==="phone"?"ثبت با GPS":"ثبت دستی"} · {new Date(p.capturedAt).toLocaleString("fa-IR")}</Text></View>
    <Text style={[S.mono,{fontSize:11}]}>{String(i+1).padStart(2,"0")}</Text>
   </View>
   <View style={{marginRight:40,flexDirection:"row",justifyContent:"space-between",alignItems:"center"}}><Text style={{fontSize:10,color:C.muted}}>{u?"زون "+u.zone+u.band+" · Z "+(p.altitude==null?"—":p.altitude.toFixed(2)):"خارج از محدوده UTM"}</Text><Text style={{fontSize:10,color:C.ink,textAlign:"left"}}>{u?u.easting.toFixed(3)+" E  /  "+u.northing.toFixed(3)+" N":p.latitude.toFixed(5)+", "+p.longitude.toFixed(5)}</Text></View>
   <View style={{alignItems:"flex-start",marginRight:40}}><Pressable onPress={()=>remove(p.id,p.name)}><Text style={{fontSize:10,color:C.red,fontWeight:"800"}}>حذف نقطه</Text></Pressable></View>
  </View>;})}
 </Card>
 <Card>
  <SectionTitle trailing={<Badge label={shapes.length+" هندسه"} tone="good"/>}>اندازه‌گیری هندسه‌ها</SectionTitle>
  {shapes.length===0?<Text style={S.small}>پس از ساخت خط یا پلیگون، طول، محیط و مساحت در این بخش نمایش داده می‌شود.</Text>:shapes.map((shape)=>{const members=shape.pointIds.map(id=>points.find(p=>p.id===id)).filter((p):p is NonNullable<typeof p>=>Boolean(p));const valid=members.length===shape.pointIds.length&&members.every(p=>isUTMDomainValid(p.latitude,p.longitude));const len=valid?shapeLength(shape.kind==="polygon"?[...members,members[0]!]:members):0,area=valid&&shape.kind==="polygon"?polygonAreaSquareMeters(members):0;return <View key={shape.id} style={{borderTopWidth:1,borderTopColor:C.line,paddingTop:10,gap:7}}>
   <View style={{flexDirection:"row",justifyContent:"space-between",alignItems:"center"}}><Badge label={shape.kind==="polygon"?"پلیگون":"خط"} tone="good"/><Text style={[S.body,{fontWeight:"900"}]}>{shape.name}</Text></View>
   <View style={{flexDirection:"row",gap:7}}><View style={{flex:1,backgroundColor:"#f2f6f4",borderRadius:10,padding:9}}><Text style={S.small}>طول / محیط</Text><Text style={S.mono}>{valid?len.toFixed(2)+" m":"—"}</Text></View>{shape.kind==="polygon"?<View style={{flex:1,backgroundColor:"#f2f6f4",borderRadius:10,padding:9}}><Text style={S.small}>مساحت</Text><Text style={S.mono}>{valid?area.toFixed(2)+" m²":"—"}</Text></View>:null}</View>
   <Text style={S.small}>{members.length+" رأس · ترتیب نقاط مطابق ترتیب ترسیم"}</Text>
  </View>;})}
 </Card>
 <Modal visible={manualOpen} transparent animationType="slide" onRequestClose={()=>setManualOpen(false)}><View style={{flex:1,backgroundColor:"rgba(10,30,26,.45)",justifyContent:"flex-end"}}><View style={{backgroundColor:"#fff",borderTopLeftRadius:24,borderTopRightRadius:24,padding:20,gap:12}}>
  <View style={{flexDirection:"row",justifyContent:"space-between",alignItems:"center"}}><Pressable onPress={()=>setManualOpen(false)}><Ionicons name="close" size={22} color={C.ink}/></Pressable><Text style={S.sectionTitle}>ثبت نقطه با مختصات جغرافیایی</Text></View>
  <Text style={S.small}>مختصات WGS84 را وارد کنید؛ برنامه آن را به UTM تبدیل می‌کند.</Text>
  <TextInput value={name} onChangeText={setName} placeholder="نام نقطه (اختیاری)" style={S.input}/>
  <TextInput value={lat} onChangeText={setLat} placeholder="Latitude · عرض جغرافیایی" keyboardType="decimal-pad" style={S.input}/>
  <TextInput value={lng} onChangeText={setLng} placeholder="Longitude · طول جغرافیایی" keyboardType="decimal-pad" style={S.input}/>
  <AppButton label="ذخیره نقطه" icon="save-outline" onPress={saveManual}/>
 </View></View></Modal>
 </Page>;
}