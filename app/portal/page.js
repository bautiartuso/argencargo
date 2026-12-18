"use client";
import { useState, useEffect, useRef } from "react";
import { ToastStack, toast, Skeleton, SkeletonTable, EmptyState, WhatsAppFab, confirmDialog, DialogHost } from "../../lib/ui";
import DatePicker from "../components/DatePicker";
import { PROVINCIAS } from "../../lib/provincias";
import { applyAntidumpingFloor, calcOpBudget, costoPuestoEnArgentina, minKgAereoDe, bateriaUsdKg, recargoItems, tarifaAplica, tablaDesaduanaje, esPkBd, svcAereoDe, SVC_PK_BD, TARIFA_PK_BD , TASA_IVA_ADICIONAL, TASA_IIGG, TASA_IIBB, seguroCarga, tasaInternos } from "../../lib/calc";
import QueEs from "../components/QueEs";
import HolidayBanner from "../components/HolidayBanner";
import NuevasTarifas from "./components/NuevasTarifas";
import MaritimeCargoCards from "./components/MaritimeCargoCards";
import { useT, LANGS } from "../../lib/i18n-portal";
import { CARRIER_LOGOS } from "../../lib/carrier-logos";
import { armarDatosPortal, abrirCotizacionPdf } from "../../lib/cotizacion-pdf";
import SupportPage from "./components/SupportPage";
import { hoyAR } from "../../lib/fecha-ar";
import { reciboHtml, documentoHtml } from "../../lib/pdf-templates";
import { instalarAuthFetch } from "../../lib/auth-fetch";
import { filtrosSeguros } from "../../lib/columnas-seguras";
import { armarLibro } from "../../lib/cuenta-libro";
// Portal abierto desde el admin (?admin_preview=…): la sesión es la del admin (ac_admin), no la del cliente.
instalarAuthFetch(typeof window!=="undefined"&&/[?&]admin_preview=/.test(window.location.search)?["ac_admin","ac_s"]:["ac_s"],{refrescar:(t)=>ensureFreshToken(t)});

const SB_URL="https://nhfslvixhlbiyfmedmbr.supabase.co";
const SB_KEY="eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Im5oZnNsdml4aGxiaXlmbWVkbWJyIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzU4MzM5NjEsImV4cCI6MjA5MTQwOTk2MX0.5TDSTpaPBHDGc2ML5u-UT3ct8_a4rwy6SSEQkbJy3cY";
const LOGO=`${SB_URL}/storage/v1/object/public/assets/logo_argencargo.png`;
const B={primary:"#1B4F8A",accent:"#4A90D9"};
// Navy Argencargo SÓLIDO + radiales sutiles (idéntico al mockup)
const DARK_BG="radial-gradient(1200px 600px at 80% -10%, rgba(184,149,106,0.10), transparent 60%), radial-gradient(900px 700px at -10% 100%, rgba(96,165,250,0.06), transparent 50%), #0A1628";
const GOLD="#B8956A", GOLD_LIGHT="#E8D098", GOLD_DEEP="#A68456";
const GOLD_GRADIENT="linear-gradient(135deg, #B8956A 0%, #E8D098 50%, #B8956A 100%)";
const GOLD_GLOW="0 0 20px rgba(184,149,106,0.25)";
// Modo ayuda del portal (07/11/2026): textos guía opcionales por paso, celda y rubro. Se recuerda
// en localStorage y la primera vez viene prendido. Un solo estado para todo el panel (evento).
const AYUDA_KEY="ac_portal_ayuda";
const useAyuda=()=>{
  const [on,setOn]=useState(()=>{try{const v=localStorage.getItem(AYUDA_KEY);return v==null?true:v==="1";}catch{return true;}});
  useEffect(()=>{const h=e=>setOn(!!e.detail);window.addEventListener("ac_ayuda_change",h);return()=>window.removeEventListener("ac_ayuda_change",h);},[]);
  const set=v=>{setOn(v);try{localStorage.setItem(AYUDA_KEY,v?"1":"0");}catch{}window.dispatchEvent(new CustomEvent("ac_ayuda_change",{detail:v}));};
  return [on,set];
};
const AyudaToggle=({on,set,label})=>{return <button onClick={()=>set(!on)} aria-pressed={on} style={{display:"inline-flex",alignItems:"center",gap:8,height:34,padding:"0 13px 0 7px",borderRadius:999,border:`1px solid ${on?"rgba(232,208,152,0.6)":"rgba(255,255,255,0.2)"}`,background:on?"rgba(184,149,106,0.18)":"rgba(255,255,255,0.05)",color:on?GOLD_LIGHT:"rgba(255,255,255,0.75)",fontSize:12,fontWeight:800,letterSpacing:"0.08em",textTransform:"uppercase",cursor:"pointer",fontFamily:"inherit",transition:"all 150ms",flexShrink:0}}><span style={{width:20,height:20,borderRadius:"50%",display:"inline-flex",alignItems:"center",justifyContent:"center",fontSize:12,fontWeight:900,background:on?GOLD_GRADIENT:"rgba(255,255,255,0.14)",color:on?"#0A1628":"#fff",lineHeight:1}}>?</span>{label}</button>;};
const AYUDA_I=<span aria-hidden style={{flexShrink:0,width:16,height:16,borderRadius:"50%",border:"1px solid rgba(140,200,245,0.75)",color:"#8CC8F5",fontSize:10,fontWeight:900,display:"inline-flex",alignItems:"center",justifyContent:"center",marginTop:2,lineHeight:1,fontStyle:"normal"}}>i</span>;
const Guia=({on,children,center,style})=>{if(!on||!children)return null;return <p style={{display:"flex",alignItems:"flex-start",gap:8,fontSize:13,color:"#CFE4F7",margin:center?"-4px auto 16px":"-4px 0 14px",lineHeight:1.55,justifyContent:center?"center":"flex-start",textAlign:center?"center":"left",maxWidth:720,...style}}>{AYUDA_I}<span>{children}</span></p>;};
const GuiaCols=({on,items})=>{if(!on)return null;return <div style={{display:"flex",flexWrap:"wrap",gap:"6px 16px",margin:"0 0 12px",padding:"12px 14px",borderRadius:12,background:"rgba(140,200,245,0.07)",border:"1px solid rgba(140,200,245,0.22)"}}>{items.map(([k,v])=><div key={k} style={{flex:"1 1 230px",fontSize:12.5,lineHeight:1.5,color:"#CFE4F7"}}><b style={{color:"#8CC8F5",fontWeight:800}}>{k}</b> <span style={{color:"rgba(255,255,255,0.45)"}}>·</span> {v}</div>)}</div>;};
const Pista=({on,children})=>on&&children?<span style={{display:"block",fontSize:11.5,color:"rgba(207,228,247,0.85)",fontWeight:400,lineHeight:1.45,marginTop:2,letterSpacing:0,textTransform:"none"}}>{children}</span>:null;
const GOLD_GLOW_STRONG="0 0 28px rgba(184,149,106,0.4)";
const IC=GOLD_LIGHT; // IC (accent) alias al oro claro
// Aviso único al cliente (se muestra una sola vez; se recuerda en clients.announcement_seen).
// Para un aviso futuro, cambiar la KEY y el contenido → vuelve a aparecer una vez por cliente.
// La clave es un identificador (se guarda en clients.announcement_seen), no texto: va aparte.
const ANUNCIO_KEY="courier_price_drop_2026_06";
// Apagado el 15/12/2026 (pedido de Bautista): esos valores del courier ya no corren y el cartel se seguía
// mostrando a cada cliente nuevo. Para un aviso nuevo: cambiar KEY y contenido y volver a ponerlo en true.
const ANUNCIO_ACTIVO=false;
// Funcion, no constante: los textos se traducen y una constante de modulo se evalua al
// cargar el archivo, cuando todavia no hay traductor.
const anuncio=(t)=>({
  key:ANUNCIO_KEY,
  emoji:"✈️",
  title:t("promo.title"),
  intro:t("promo.body"),
  rows:[["0 – 60 kg","USD 14 / kg"],["60 – 100 kg","USD 13 / kg"],[t("promo.over100"),"USD 12 / kg"]],
  foot:t("promo.footer"),
});
// Tier system: Silver / Gold / Diamond
const TIERS={
  standard:{label:"Standard",min:0,next:100,color:"#94a3b8",light:"rgba(148,163,184,0.9)",gradient:"linear-gradient(135deg,#475569,#64748b,#475569)",glow:"0 0 18px rgba(100,116,139,0.2)",bonus:0,discount:0,icon:"○"},
  silver:{label:"Silver",min:100,next:500,color:"#C0C0C0",light:"#E8E8E8",gradient:"linear-gradient(135deg,#8A8A8A,#E8E8E8,#8A8A8A)",glow:"0 0 18px rgba(192,192,192,0.28)",bonus:2,discount:10,icon:"🥈"},
  gold:{label:"Gold",min:500,next:1000,color:GOLD,light:GOLD_LIGHT,gradient:GOLD_GRADIENT,glow:GOLD_GLOW,bonus:10,discount:25,icon:"🥇"},
  diamond:{label:"Diamond",min:1000,next:null,color:"#B9F2FF",light:"#E0F7FF",gradient:"linear-gradient(135deg,#6BC5E0,#B9F2FF,#6BC5E0)",glow:"0 0 22px rgba(185,242,255,0.35)",bonus:15,discount:50,icon:"💠"},
};
const getTierInfo=(t)=>TIERS[t||"standard"]||TIERS.standard;
const AC_KEYFRAMES=`@keyframes ac_pulse_gold{0%{box-shadow:0 0 0 0 rgba(184,149,106,.55)}70%{box-shadow:0 0 0 10px rgba(184,149,106,0)}100%{box-shadow:0 0 0 0 rgba(184,149,106,0)}}@keyframes ac_shimmer{0%{background-position:-200% 0}100%{background-position:200% 0}}@keyframes ac_fade_in{from{opacity:0;transform:translateY(4px)}to{opacity:1;transform:none}}@keyframes acGiPulse{0%,100%{box-shadow:0 0 16px rgba(184,149,106,0.35), inset 0 1px 0 rgba(255,255,255,0.4)}50%{box-shadow:0 0 28px rgba(232,208,152,0.65), inset 0 1px 0 rgba(255,255,255,0.4)}}.ac-gi-pulse{animation:acGiPulse 2.4s ease-in-out infinite}`;
const sf=async(p,o={})=>{const r=await fetch(`${SB_URL}${p}`,{...o,headers:{apikey:SB_KEY,"Content-Type":"application/json",...(o.headers||{})}});return r.json();};
const ac=async(e,b)=>sf(`/auth/v1/${e}`,{method:"POST",body:JSON.stringify(b)});
const saveSession=(d)=>{try{localStorage.setItem("ac_s",JSON.stringify(d));}catch(e){}};
const loadSession=()=>{try{const d=localStorage.getItem("ac_s");return d?JSON.parse(d):null;}catch(e){return null;}};
const clearSession=()=>{try{localStorage.removeItem("ac_s");}catch(e){}};
// JWT exp (ms). 0 si falla.
const jwtExp=(t)=>{try{return JSON.parse(atob(t.split(".")[1].replace(/-/g,"+").replace(/_/g,"/"))).exp*1000;}catch{return 0;}};
let _refreshingPromise=null;
const refreshToken=async()=>{
  if(_refreshingPromise)return _refreshingPromise;
  _refreshingPromise=(async()=>{
    const s=loadSession();if(!s?.refresh_token)return null;
    const r=await ac("token?grant_type=refresh_token",{refresh_token:s.refresh_token});
    if(r?.access_token){const ns={...s,token:r.access_token,refresh_token:r.refresh_token||s.refresh_token,user:r.user||s.user};saveSession(ns);return ns.token;}
    clearSession();if(typeof window!=="undefined")window.location.reload();return null;
  })();
  try{return await _refreshingPromise;}finally{_refreshingPromise=null;}
};
const ensureFreshToken=async(token)=>{
  const exp=jwtExp(token);
  if(exp&&Date.now()>exp-60000){
    const s=loadSession();
    if(s?.token&&jwtExp(s.token)>Date.now()+60000)return s.token;
    const nt=await refreshToken();if(nt)return nt;
  }
  return token;
};
// Por qué no se pudo leer la factura, en palabras del cliente (no el código del servidor).
const motivoFactura=(status,j,t)=>{
  const e=String(j?.error||"");
  if(status===401||e==="no_auth")return t("pdf.errSesion");
  if(status===413)return t("pdf.errPesada");
  if(status===429||e==="rate_limited")return t("pdf.errMuchos");
  if(/max 10 pages/i.test(e))return t("pdf.errPaginas");
  if(/missing images/i.test(e))return t("pdf.errFile");
  if(/invalid JSON/i.test(e))return t("pdf.errIlegible");
  return t("pdf.errServidor");
};
// Avisa al admin de un evento del cliente: deja la notificacion in-app (la campanita del panel)
// y dispara el push. Antes ninguno de estos eventos notificaba nada, asi que el admin se enteraba
// solo si entraba a mirar. Es best-effort: si falla el aviso, la accion del cliente ya se guardo.
const avisarAdmin=async(token,{title,body,url="/admin"})=>{
  try{
    const adm=await dq("profiles",{token,filters:"?role=eq.admin&select=id"});
    const ids=(Array.isArray(adm)?adm:[]).map(a=>a.id).filter(Boolean);
    await Promise.all(ids.flatMap(id=>[
      dq("notifications",{method:"POST",token,body:{user_id:id,portal:"admin",title,body,link:url}}).catch(()=>{}),
      fetch("/api/push/send",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({user_id:id,portal:"admin",title,body,url})}).catch(()=>{}),
    ]));
  }catch(e){console.error("avisar admin",e);}
};
const dq=async(t,{method="GET",body,token,filters="",headers})=>{
  const fresh=await ensureFreshToken(token);
  const doReq=async(tk)=>{
    // El cliente lee sin costos: select=* pasa a la lista de columnas seguras (lib/columnas-seguras).
    const r=await fetch(`${SB_URL}/rest/v1/${t}${filtrosSeguros(t,filters,method)}`,{method,body:body?JSON.stringify(body):undefined,headers:{apikey:SB_KEY,"Content-Type":"application/json",Authorization:`Bearer ${tk}`,...(method==="POST"?{Prefer:"return=representation"}:{}),...(headers||{})}});
    const body2=await r.json().catch(()=>null);
    return {status:r.status,body:body2};
  };
  let r=await doReq(fresh);
  if(r.status===401){const nt=await refreshToken();if(nt){r=await doReq(nt);}}
  return r.body;
};
// El valor "ninguna" es el del enum tax_condition en la DB. La etiqueta visible es "Consumidor final"
// (resuelta por i18n via tax.ninguna). Mantenemos el valor interno para no romper la columna enum.
const TX=[{value:"responsable_inscripto",tk:"tax.responsable_inscripto"},{value:"monotributista",tk:"tax.monotributista"},{value:"ninguna",tk:"tax.ninguna"}];
const INIT={first_name:"",last_name:"",whatsapp:"",dni:"",email:"",password:"",confirm_password:"",street:"",floor_apt:"",postal_code:"",city:"",province:"",tax_condition:"ninguna",company_name:"",cuit:""};
const SP={proveedor:["M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z","M3.27 6.96 12 12.01l8.73-5.05","M12 22.08V12"],warehouse:["M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z","M9 22V12h6v10"],documentacion:["M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z","M14 2v6h6","M16 13H8","M16 17H8","M10 9H8"],en_transito_aereo:["M17.8 19.2L16 11l3.5-3.5C21 6 21.5 4 21 3c-1-.5-3 0-4.5 1.5L13 8 4.8 6.2c-.5-.1-.9.1-1.1.5l-.3.5c-.2.4-.1.9.3 1.1L11 12l-2 3H6l-1 1 3 2 2 3 1-1v-3l3-2 3.7 7.3c.2.4.7.5 1.1.3l.5-.3c.4-.2.5-.6.4-1.1z"],en_transito_maritimo:["M2 21c.6.5 1.2 1 2.5 1 2.5 0 2.5-2 5-2 2.5 0 2.5 2 5 2 2.5 0 2.5-2 5-2 1.3 0 1.9.5 2.5 1","M4 18l-1-5h18l-1 5","M5 13V7h14v6","M9 7V4h6v3"],arribo:["M12 22s-8-4.5-8-11.8A8 8 0 0 1 12 2a8 8 0 0 1 8 8.2c0 7.3-8 11.8-8 11.8z","M12 13a3 3 0 1 0 0-6 3 3 0 0 0 0 6z"],aduana:["M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z","M9 12l2 2 4-4"],liberacion:["M9 11l3 3L22 4","M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11"],entrega:["M1 3h15v13H1z","M16 8h4l3 3v5h-7V8z","M5.5 21a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5z","M18.5 21a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5z"],cerrada:["M22 11.08V12a10 10 0 1 1-5.93-9.14","M22 4 12 14.01l-3-3"]};
const OS=[{k:"proveedor",tk:"stage.proveedor"},{k:"warehouse",tk:"stage.warehouse"},{k:"documentacion",tk:"stage.documentacion"},{k:"preparacion",tk:"stage.preparacion"},{k:"en_transito",tk:"stage.transito"},{k:"arribo",tk:"stage.arribo"},{k:"aduana",tk:"stage.aduana"},{k:"entrega",tk:"stage.entrega"},{k:"cerrada",tk:"stage.cerrada"}];
// Etapas visibles según la vía: el courier aéreo pasa por Mercadería (el cliente la carga) y Preparación
// (la confirmó, Argencargo presupuesta y arma el vuelo); el resto no tiene esos dos pasos.
const stageSteps=(showDoc)=>showDoc?OS:OS.filter(s=>s.k!=="documentacion"&&s.k!=="preparacion");
// Perdida que no es de aduana (09/12/2026): el courier extravió la carga. Se marca igual que la
// pérdida en aduana (lost_in_customs_at) y se distingue por el motivo, que empieza con "Extrav".
const esExtravio=(op)=>!!op?.lost_in_customs_at&&/^extrav/i.test(op.lost_in_customs_reason||"");
const stageKeyOf=(status,showDoc,docsConfirmed,lost)=>{if(lost)return "aduana";const m={pendiente:"proveedor",en_deposito_origen:"warehouse",en_preparacion:showDoc?(docsConfirmed?"preparacion":"documentacion"):"warehouse",en_transito:"en_transito",arribo_argentina:"arribo",en_aduana:"aduana",entregada:"entrega",operacion_cerrada:"cerrada"};return m[status]||"proveedor";};
// La mercadería deja de ser editable cuando la op entra a un vuelo o cuando ya tiene presupuesto
// cargado: desde ahí la etapa de documentación está cerrada aunque el cliente nunca haya apretado
// "Confirmar la mercadería" (la cargó Argencargo, o el vuelo se armó antes). Sin esto el portal le
// seguía pidiendo confirmar algo que el servidor ya rechaza (21/09/2026).
const docsCerradas=(op,inFlight)=>!!op.docs_confirmed_at||!!inFlight||Number(op.budget_total||0)>0;
// Vuelo de la op (05/11/2026, vía /api/portal/vuelos): mientras la base la tiene "en_preparacion", el
// cliente la ve EN TRÁNSITO apenas el vuelo está listo para despachar (factura presentada) o ya
// despachado y pendiente de recolección. "Documentación" queda solo para la op que sigue en el
// depósito, sin vuelo; con vuelo armado pero sin factura es "En preparación".
const vueloEnCamino=(v)=>!!v&&(v.status==="despachado"||v.status==="recibido"||!!v.dispatched_at||!!v.invoice_presented_at);
const estadoVisible=(op,v)=>op?.status==="en_preparacion"&&vueloEnCamino(v)?"en_transito":op?.status;
// Op que no se retira en la oficina: ya se entregó (delivery_completed_at) o es un RI con entrega
// directa a domicilio (misma regla que esRiDir del admin). En "entregada" no corresponde decir
// "Lista para retirar": ya la tiene; lo que queda es el pago (19/10/2026).
const entregadaDirecta=(op,client)=>!!op.delivery_completed_at||(op.channel==="aereo_blanco"&&op.ri_entrega_directa!==false&&(op.ri_entrega_directa===true||client?.tax_condition==="responsable_inscripto"));
// Seguimiento del courier en el portal (19/10/2026): arrancó de prueba con un cliente (más AC-0293
// explícita); desde el 07/12/2026 lo ven también todos los responsables inscriptos. Siempre en ops
// creadas desde `desde`. El resto sigue viendo las novedades mezcladas como hasta ahora.
const SEG_COURIER={desde:"2026-10-19",clientes:["DIEMAG"],ops:["AC-0293"]};
const segCourierCliente=(client)=>SEG_COURIER.clientes.includes(client?.client_code)||client?.tax_condition==="responsable_inscripto";
// portal_hide_tracking (06/11/2026): el admin esconde el seguimiento del courier de una op (FL-0165, guía compartida).
const muestraCourier=(op,client)=>!op?.portal_hide_tracking&&!!op?.international_tracking&&!!op?.international_carrier&&(SEG_COURIER.ops.includes(op.operation_code)||(segCourierCliente(client)&&String(op.created_at||"").slice(0,10)>=SEG_COURIER.desde));
const courierKey=(c)=>{const x=String(c||"").toLowerCase();return x.includes("dhl")?"dhl":x.includes("fedex")?"fedex":x.includes("ups")?"ups":null;};
const courierUrl=(c,n)=>({dhl:`https://www.dhl.com/ar-es/home/tracking/tracking-express.html?submit=1&tracking-id=${encodeURIComponent(n)}`,fedex:`https://www.fedex.com/fedextrack/?trknbr=${encodeURIComponent(n)}`,ups:`https://www.ups.com/track?tracknum=${encodeURIComponent(n)}`})[courierKey(c)]||null;
const courierNombre=(c)=>({dhl:"DHL",fedex:"FedEx",ups:"UPS"})[courierKey(c)]||String(c||"");
// Courier + guía en la fila de la lista (09/12/2026): mismo criterio que el bloque de seguimiento
// (muestraCourier): responsables inscriptos, sin guía oculta. Logo real del courier, no una sigla.
const CourierGuia=({op,onClick,title})=>{const ck=courierKey(op.international_carrier);const lg=ck?CARRIER_LOGOS[ck]:null;const tam={dhl:[36,6],fedex:[30,9],ups:[12,14]}[ck];
  return <span onClick={onClick} title={title} className="ol-guia" style={{display:"inline-flex",alignItems:"center",gap:6,maxWidth:"100%",marginTop:6,padding:"2px 8px 2px 2px",borderRadius:7,border:"1px solid rgba(140,200,245,0.28)",background:"rgba(140,200,245,0.07)",cursor:"pointer",transition:"border-color 150ms, background 150ms"}}>
    {lg?<span style={{height:17,minWidth:ck==="ups"?20:0,padding:ck==="ups"?0:"0 4px",borderRadius:5,background:lg.bg,display:"inline-flex",alignItems:"center",justifyContent:"center",flexShrink:0}}><svg viewBox={lg.vb} width={tam[0]} height={tam[1]} style={{display:"block"}}><path d={lg.d} fill={lg.fill}/></svg></span>
      :<span style={{height:17,padding:"0 6px",borderRadius:5,background:"rgba(255,255,255,0.12)",display:"inline-flex",alignItems:"center",fontSize:10,fontWeight:800,color:"#fff",flexShrink:0}}>{courierNombre(op.international_carrier)}</span>}
    <span style={{fontSize:11,fontWeight:700,color:"rgba(255,255,255,0.88)",fontFamily:"'JetBrains Mono','SF Mono',monospace",letterSpacing:"0.02em",whiteSpace:"nowrap",overflow:"hidden",textOverflow:"ellipsis",minWidth:0}}>{op.international_tracking}</span>
  </span>;};
const stLabelOf=(op,t,client,vuelo)=>{const s=estadoVisible(op,vuelo);return s==="en_preparacion"&&(op.docs_confirmed_at||vuelo)?t("opStatus.prep_confirmed"):s==="entregada"&&entregadaDirecta(op,client)?t("ol.delivered"):(SM[s]?t(SM[s].tk):s);};
const banderaOrigen=(o)=>({USA:"🇺🇸","España":"🇪🇸","Pakistán":"🇵🇰",Bangladesh:"🇧🇩"})[o]||"🇨🇳";
const S2S={pendiente:0,en_deposito_origen:1,en_preparacion:2,en_transito:3,arribo_argentina:4,en_aduana:5,entregada:6,operacion_cerrada:7,cancelada:-1};
const SM={pendiente:{tk:"opStatus.pendiente",c:"#94a3b8"},en_deposito_origen:{tk:"opStatus.warehouse_ac",c:"#fbbf24"},en_preparacion:{tk:"opStatus.en_preparacion",c:"#a78bfa"},en_transito:{tk:"opStatus.en_transito",c:"#60a5fa"},arribo_argentina:{tk:"opStatus.arribo_argentina",c:"#818cf8"},en_aduana:{tk:"opStatus.en_aduana",c:"#fb923c"},entregada:{tk:"opStatus.entregada",c:"#22c55e"},operacion_cerrada:{tk:"opStatus.operacion_cerrada",c:"#10b981"},cancelada:{tk:"opStatus.cancelada",c:"#f87171"}};
const CM={aereo_blanco:"channel.aereo_blanco",maritimo_blanco:"channel.maritimo_blanco",maritimo_negro:"channel.maritimo_negro"};
// Nav portal cliente — estructura definida por el usuario, sentence case
const CN_SECTIONS=[
  {section:"Operaciones",skey:"nav.sec.operations",items:[
    {key:"imports",tkey:"nav.imports",label:"Importaciones",p:["M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z","M3.27 6.96 12 12.01l8.73-5.05","M12 22.08V12"]},
    {key:"deposito",tkey:"nav.deposito",label:"Depósito",p:["M3 9l9-6 9 6v11a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1z","M9 21V12h6v9","M3 9h18"]},
  ]},
  {section:"Herramientas",skey:"nav.sec.tools",items:[
    {key:"calculator",tkey:"nav.calculator",label:"Calculadora",p:["M4 4h16v16H4z","M4 8h16","M8 4v16"]},
    {key:"quotes",tkey:"nav.quotes",label:"Cotizaciones",p:["M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z","M14 2v6h6","M16 13H8","M16 17H8","M10 9H8"]},
  ]},
  {section:"Servicios",skey:"nav.sec.services",items:[
    {key:"payments",tkey:"nav.payments",label:"Pagos internacionales",p:["M12 1v22","M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6"]},
  ]},
  {section:"Mi cuenta",skey:"nav.sec.account",items:[
    {key:"account",tkey:"nav.account",label:"Cuenta corriente",p:["M3 3h18v18H3z","M3 9h18","M9 21V9"]},
    // Puntos y Referidos removidos del nav (11/06/2026): sistema de puntos/recompensas/referidos desactivado.
    {key:"profile",tkey:"nav.profile",label:"Mi perfil",p:["M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2","M12 3a4 4 0 1 0 0 8 4 4 0 0 0 0-8z"]},
  ]},
];
// Backward-compat: lista plana del nav (usada en bottom-nav mobile y otras refs)
const CN=CN_SECTIONS.flatMap(s=>s.items);
// Las fotos de los bultos se borran a los 90 días (22/10/2026): sin foto pero ya subida, o con el bulto
// de más de 90 días, es "Foto caducada" y no "Sin foto".
// Notas de un cobro que ve el cliente: las internas de la acreditación automática (Argy) no.
const notaCliente=(n)=>/acreditado autom[aá]ticamente|argy/i.test(String(n||""))?"":String(n||"").trim();
const fotoCaducada=(p)=>!p?.photo_url&&(!!p?.photo_uploaded_at||(p?.created_at&&(Date.now()-new Date(p.created_at).getTime())/86400000>=90));
// Varias fotos por bulto (03/11/2026): photo_urls es la lista completa y photo_url la primera.
const fotosBulto=(p)=>Array.isArray(p?.photo_urls)&&p.photo_urls.length?p.photo_urls.filter(Boolean):(p?.photo_url?[p.photo_url]:[]);
const NAV_FOTO={width:34,height:34,borderRadius:999,border:"1px solid rgba(255,255,255,0.2)",background:"rgba(255,255,255,0.08)",color:"#fff",fontSize:18,cursor:"pointer",lineHeight:1,padding:0};
const NavFotos=({k,n,ir})=>n>1?<div style={{display:"flex",justifyContent:"center",alignItems:"center",gap:12,marginTop:10}}>
  <button onClick={()=>ir((k-1+n)%n)} aria-label="‹" style={NAV_FOTO}>‹</button>
  <span style={{fontSize:12,fontWeight:700,color:"#fff",fontVariantNumeric:"tabular-nums"}}>{k+1} / {n}</span>
  <button onClick={()=>ir((k+1)%n)} aria-label="›" style={NAV_FOTO}>›</button>
</div>:null;

// Legajo de la importación (22/10/2026): lo que existe — facturas de Argencargo, factura del courier,
// DSI y los recibos de cada pago. Visibilidad y links firmados los resuelve /api/portal/legajo.
// Se pide apenas se abre la op (precargarLegajo), así la solapa ya está lista cuando la tocan.
// Monotributo y consumidor final también lo ven (23/10/2026), pero solo con la guía aérea y los recibos.
const legajoVisible=(op,client)=>op?.service_type!=="gestion_integral"&&op?.channel==="aereo_blanco"&&(client?.tax_condition!=="responsable_inscripto"||op.legajo_visible===true||(op.legajo_visible==null&&op.ri_entrega_directa!==false&&!op.ri_argencargo_collects_taxes));
const legajoCache=new Map();
function precargarLegajo(opId,token,forzar=false){
  const c=legajoCache.get(opId);
  if(c&&!forzar&&Date.now()-c.ts<50*60000)return c.p;
  const p=(async()=>{const r=await fetch(`/api/portal/legajo?op_id=${opId}`,{headers:{Authorization:`Bearer ${await ensureFreshToken(token)}`}});return r.json();})().catch(()=>({error:true}));
  legajoCache.set(opId,{p,ts:Date.now()});
  return p;
}
function LegajoPortal({opId,token,t}){
  const PANEL={background:"linear-gradient(180deg, rgba(13,24,45,0.96), rgba(8,16,32,0.96))",border:"1px solid rgba(255,255,255,0.1)",borderRadius:18,padding:"22px 24px",marginBottom:16,boxShadow:"0 16px 40px rgba(0,0,0,0.3)"};
  const H3={fontSize:12.5,fontWeight:800,color:"#fff",margin:0,letterSpacing:"0.1em",textTransform:"uppercase"};
  const [d,setD]=useState(null);
  const [bajando,setBajando]=useState(null);
  useEffect(()=>{let vivo=true;precargarLegajo(opId,token).then(j=>{if(vivo)setD(j);});return()=>{vivo=false;};},[opId,token]);
  const fecha=(v)=>v?new Date(String(v).slice(0,10)+"T12:00:00").toLocaleDateString("es-AR",{day:"2-digit",month:"short",year:"numeric"}):"";
  // Recibos, facturas y "todo" salen del servidor en PDF: se piden con la sesión y se bajan como archivo.
  const bajarPdf=async(doc,clave)=>{
    if(bajando)return;setBajando(clave);
    try{const r=await fetch(`/api/portal/legajo/pdf?op_id=${opId}&doc=${encodeURIComponent(doc)}`,{headers:{Authorization:`Bearer ${await ensureFreshToken(token)}`}});
      if(!r.ok)throw new Error("x");
      const nombre=(/filename="([^"]+)"/.exec(r.headers.get("content-disposition")||"")||[])[1]||"legajo.pdf";
      const url=URL.createObjectURL(await r.blob());const a=document.createElement("a");a.href=url;a.download=nombre;document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),60000);
    }catch{toast(t("leg.error"),"error");}
    setBajando(null);
  };
  const verRecibo=(p)=>{const {title,html}=reciboHtml({op:d.op,payment:p,client:d.cliente,settings:d.settings,saldoRestante:saldo});const w=window.open("","_blank");if(!w)return;w.document.write(documentoHtml(title,html));w.document.close();};
  const BTN={height:36,padding:"0 14px",borderRadius:10,display:"inline-flex",alignItems:"center",justifyContent:"center",gap:6,fontSize:12.5,fontWeight:800,textDecoration:"none",cursor:"pointer",whiteSpace:"nowrap",fontFamily:"inherit",boxSizing:"border-box"};
  const ver=(props)=><a {...props} target={props.href?"_blank":undefined} rel="noopener noreferrer" style={{...BTN,border:"1px solid rgba(255,255,255,0.16)",background:"rgba(255,255,255,0.05)",color:"#fff"}}>{t("leg.view")}</a>;
  const bajar=(props,clave)=><a {...props} style={{...BTN,border:"1px solid rgba(140,200,245,0.5)",background:"rgba(140,200,245,0.12)",color:"#8cc8f5",opacity:bajando&&bajando!==clave?0.5:1}}>{bajando===clave?t("leg.preparing"):`↓ ${t("leg.download")}`}</a>;
  const fila=(k,icono,titulo,sub,botones)=><div key={k} style={{display:"flex",alignItems:"center",gap:14,padding:"13px 14px",borderRadius:14,background:"rgba(0,0,0,0.22)",border:"1px solid rgba(255,255,255,0.08)",marginBottom:8,flexWrap:"wrap"}}>
    <span style={{width:40,height:40,borderRadius:12,flexShrink:0,display:"inline-flex",alignItems:"center",justifyContent:"center",background:"rgba(140,200,245,0.1)",fontSize:18}}>{icono}</span>
    <div style={{flex:"1 1 160px",minWidth:0}}><p style={{margin:0,fontSize:14,fontWeight:800,color:"#fff"}}>{titulo}</p>{sub&&<p style={{margin:"2px 0 0",fontSize:12,color:"rgba(255,255,255,0.55)"}}>{sub}</p>}</div>
    <div style={{display:"flex",gap:6,flexShrink:0}}>{botones}</div>
  </div>;
  if(!d)return <div style={PANEL}><h3 style={{...H3,marginBottom:14}}>{t("leg.title")}</h3>{[0,1,2].map(i=><div key={i} style={{height:66,borderRadius:14,background:"rgba(255,255,255,0.04)",marginBottom:8}}/>)}</div>;
  if(d.error||!d.visible)return <div style={PANEL}><p style={{margin:0,color:"rgba(255,255,255,0.5)",fontSize:13}}>{t("leg.empty")}</p></div>;
  const doc=(tipo)=>d.docs.find(x=>x.tipo===tipo);
  const pagado=(d.pagos||[]).reduce((a,p)=>a+Number(p.amount_usd||0),0);
  const saldo=Math.round(Math.max(0,Number(d.op.budget_total||0)+Number(d.op.debt_applied_usd||0)-Number(d.op.total_anticipos||0)-Number(d.op.credit_applied_usd||0)-Number(d.op.discount_applied_usd||0)-pagado)*100)/100;
  const hay=d.facturas.length+d.docs.length+d.pagos.length;
  const adj=(tipo,icono,titulo)=>{const x=doc(tipo);return x&&fila(tipo,icono,titulo,fecha(x.fecha),<>{ver({href:x.url})}{bajar({href:x.descarga},tipo)}</>);};
  return <div style={PANEL}>
    <div style={{display:"flex",alignItems:"flex-start",justifyContent:"space-between",gap:12,flexWrap:"wrap",marginBottom:16}}>
      <div><h3 style={{...H3,marginBottom:6}}>{t("leg.title")}</h3><p style={{margin:0,fontSize:12.5,color:"rgba(255,255,255,0.55)"}}>{t("leg.desc")}</p></div>
      {hay>0&&<button onClick={()=>bajarPdf("todo","todo")} disabled={!!bajando} style={{...BTN,height:40,padding:"0 18px",border:"none",background:`linear-gradient(135deg,${GOLD_LIGHT},${GOLD})`,color:"#0A1628",fontSize:13,cursor:bajando?"wait":"pointer",opacity:bajando&&bajando!=="todo"?0.6:1}}>{bajando==="todo"?t("leg.preparing"):`↓ ${t("leg.downloadAll")}`}</button>}
    </div>
    {!hay&&<p style={{margin:0,color:"rgba(255,255,255,0.5)",fontSize:13}}>{t("leg.empty")}</p>}
    {d.facturas.map((f,i)=>fila(`f${i}`,"🧾",`${f.tipo} ${f.numero}`,`${t("leg.invoiceAc")} · ${fecha(f.fecha)}`,<>{ver({href:f.url})}{bajar({onClick:()=>bajarPdf(`factura:${f.token}`,`f${i}`)},`f${i}`)}</>))}
    {adj("factura_courier","📑",t("leg.courierInvoice"))}
    {adj("dsi","🛃",t("leg.dsi"))}
    {adj("dsi_ac","🧮",t("leg.liquidacion"))}
    {adj("guia_aerea","✈️",t("leg.awb"))}
    {adj("factura_comercial","🧾",t("leg.commercialInvoice"))}
    {d.pagos.map(p=>fila(p.id,"✅",`${t("leg.receipt")}${p.receipt_number?` N.º ${String(p.receipt_number).padStart(5,"0")}`:""}`,`${fecha(p.payment_date)} · USD ${Number(p.amount_usd||0).toLocaleString("es-AR",{minimumFractionDigits:2,maximumFractionDigits:2})}`,<>{ver({onClick:()=>verRecibo(p)})}{bajar({onClick:()=>bajarPdf(`recibo:${p.id}`,p.id)},p.id)}</>))}
  </div>;
}

function WorldMap(){const d=[[120,80],[135,85],[150,78],[165,90],[180,85],[200,95],[215,88],[230,92],[250,100],[265,95],[280,105],[300,98],[320,110],[335,105],[350,115],[370,108],[390,120],[410,112],[430,125],[450,118],[470,130],[490,122],[510,135],[530,128],[550,140],[570,132],[590,145],[610,138],[630,150],[140,120],[160,130],[180,125],[200,140],[220,135],[240,145],[260,138],[280,150],[300,142],[320,155],[340,148],[360,158],[380,152],[400,162],[420,155],[440,165],[460,158],[480,170],[500,162],[520,175],[540,168],[560,180],[580,172],[600,185],[620,178]];const l=[[200,95,450,118],[300,98,520,135],[180,125,400,162],[280,150,500,208],[350,115,570,132]];return <svg width="100%" height="100%" viewBox="0 0 750 320" preserveAspectRatio="xMidYMid slice" style={{position:"absolute",inset:0,opacity:0.05,pointerEvents:"none"}}>{l.map((v,i)=><line key={i} x1={v[0]} y1={v[1]} x2={v[2]} y2={v[3]} stroke="#4A90D9" strokeWidth="0.5" opacity="0.4"/>)}{d.map((v,i)=><circle key={i} cx={v[0]} cy={v[1]} r={1.5} fill="#4A90D9" opacity="0.5"/>)}</svg>;}
// Cuando type="decimal", usamos type=text + inputMode=decimal: muestra el keyboard numérico en mobile
// y permite tipear tanto coma como punto como separador (con type=number puro, iOS rechaza la coma).
function Inp({label,type="text",value,onChange,placeholder,req,error}){
  const isDecimal=type==="decimal";
  const inputType=isDecimal?"text":type;
  const inputMode=isDecimal?"decimal":undefined;
  return <div style={{marginBottom:14}}><label style={{display:"block",fontSize:12,fontWeight:600,color:"rgba(255,255,255,0.55)",marginBottom:5,textTransform:"uppercase",letterSpacing:"0.06em"}}>{label}{req&&<span style={{color:"#ff6b6b"}}> *</span>}</label><input type={inputType} inputMode={inputMode} value={value||""} onChange={e=>{
    // Si es decimal: aceptar solo dígitos + máximo un separador (. o ,). Guardamos lo que tipeó (preserva la coma visible).
    if(isDecimal){const v=e.target.value;if(v!==""&&!/^\d*[.,]?\d*$/.test(v))return;onChange(v);}
    else onChange(e.target.value);
  }} placeholder={placeholder} style={{width:"100%",padding:"11px 14px",fontSize:14,boxSizing:"border-box",border:`1px solid ${error?"#ff6b6b":"rgba(255,255,255,0.12)"}`,borderRadius:10,background:"rgba(255,255,255,0.06)",color:"#fff",outline:"none",transition:"all 180ms"}} onFocus={e=>{if(!error){e.target.style.borderColor=GOLD;e.target.style.boxShadow="0 0 0 3px rgba(184,149,106,0.18)";e.target.style.background="rgba(255,255,255,0.09)";}}} onBlur={e=>{e.target.style.borderColor=error?"#ff6b6b":"rgba(255,255,255,0.12)";e.target.style.boxShadow="none";e.target.style.background="rgba(255,255,255,0.06)";}}/>{error&&<p style={{fontSize:11,color:"#ff6b6b",margin:"4px 0 0"}}>{error}</p>}</div>;
}
// Helper: parsea string (con coma o punto) a number, tolerante a vacío/NaN. Usar en toda la calc.
const toN=(v)=>{if(v===""||v==null)return 0;const n=Number(String(v).replace(",","."));return isNaN(n)?0:n;};
// Desplegable propio (regla: nada nativo del navegador). Misma estética que los inputs del portal.
function Sel({label,value,onChange,options,req,ph}){
  const [abierto,setAbiertoRaw]=useState(false);
  const [arriba,setArriba]=useState(false);const [altoMax,setAltoMax]=useState(280);
  const boxRef=useRef(null);
  const setAbierto=(v)=>{const next=typeof v==="function"?v(abierto):v;
    if(next&&boxRef.current){const r=boxRef.current.getBoundingClientRect();const abajo=window.innerHeight-r.bottom-12;const encima=r.top-12;
      // Abre hacia el lado con más lugar y no mide más que ese espacio, así siempre se ve entero.
      const haciaArriba=abajo<220&&encima>abajo;setArriba(haciaArriba);setAltoMax(Math.max(150,Math.min(300,(haciaArriba?encima:abajo))));}
    setAbiertoRaw(next);};
  const ops=options.map(o=>typeof o==="string"?{value:o,label:o}:o);
  const sel=ops.find(o=>o.value===value);
  return <div ref={boxRef} style={{marginBottom:14,position:"relative"}}>
    <label style={{display:"block",fontSize:12,fontWeight:600,color:"rgba(255,255,255,0.55)",marginBottom:5,textTransform:"uppercase",letterSpacing:"0.06em"}}>{label}{req&&<span style={{color:"#ff6b6b"}}> *</span>}</label>
    <button type="button" onClick={()=>setAbierto(v=>!v)} style={{width:"100%",padding:"11px 14px",fontSize:14,boxSizing:"border-box",border:`1px solid ${abierto?GOLD:"rgba(255,255,255,0.12)"}`,borderRadius:10,background:"rgba(255,255,255,0.06)",color:sel?"#fff":"rgba(255,255,255,0.45)",outline:"none",cursor:"pointer",textAlign:"left",display:"flex",alignItems:"center",gap:8,boxShadow:abierto?"0 0 0 3px rgba(184,149,106,0.18)":"none",fontFamily:"inherit"}}><span style={{flex:1}}>{sel?sel.label:(ph||"—")}</span><span style={{fontSize:11,opacity:0.6}}>▾</span></button>
    {abierto&&<><div onClick={()=>setAbierto(false)} style={{position:"fixed",inset:0,zIndex:40}}/><div style={{position:"absolute",left:0,right:0,...(arriba?{bottom:"100%",marginBottom:6}:{top:"100%",marginTop:6}),zIndex:41,background:"#0F1F3A",border:"1px solid rgba(184,149,106,0.35)",borderRadius:12,boxShadow:"0 18px 50px rgba(0,0,0,0.5)",maxHeight:altoMax,overflowY:"auto",WebkitOverflowScrolling:"touch"}}>{ops.map(o=><button key={o.value} type="button" onClick={()=>{onChange(o.value);setAbierto(false);}} style={{display:"block",width:"100%",textAlign:"left",padding:"10px 14px",border:"none",background:o.value===value?"rgba(184,149,106,0.18)":"transparent",color:"#fff",cursor:"pointer",fontSize:14,fontWeight:o.value===value?700:500,fontFamily:"inherit"}}>{o.label}</button>)}</div></>}
  </div>;
}
function PBtn({children,onClick,disabled,variant="gold"}){
  const [h,setH]=useState(false);
  const isGold=variant==="gold"&&!disabled;
  return <button onClick={onClick} disabled={disabled} onMouseEnter={()=>setH(true)} onMouseLeave={()=>setH(false)} style={{width:"100%",padding:"13px",fontSize:14,fontWeight:700,border:isGold?`1px solid ${GOLD_DEEP}`:"none",borderRadius:10,cursor:disabled?"not-allowed":"pointer",background:disabled?"rgba(255,255,255,0.08)":(isGold?GOLD_GRADIENT:`linear-gradient(135deg,${B.accent},${B.primary})`),color:disabled?"rgba(255,255,255,0.45)":(isGold?"#0A1628":"#fff"),letterSpacing:"0.02em",transition:"all 180ms cubic-bezier(0.4,0,0.2,1)",boxShadow:disabled?"none":(isGold?(h?GOLD_GLOW_STRONG:GOLD_GLOW):"0 4px 14px rgba(184,149,106,0.25)"),transform:h&&!disabled?"translateY(-1px)":"none",backgroundSize:isGold?"200% 100%":undefined,backgroundPosition:isGold?(h?"100% 0":"0 0"):undefined}}>{children}</button>;
}
function SBtn({children,onClick}){return <button onClick={onClick} style={{width:"100%",padding:"13px",fontSize:14,fontWeight:500,background:"rgba(255,255,255,0.06)",color:"rgba(255,255,255,0.6)",border:"1.5px solid rgba(255,255,255,0.12)",borderRadius:10,cursor:"pointer"}}>{children}</button>;}
function ErrBox({msg}){return msg?<div style={{padding:"10px 14px",background:"rgba(255,80,80,0.12)",border:"1px solid rgba(255,80,80,0.25)",borderRadius:10,fontSize:13,color:"#ff6b6b",marginBottom:14}}>{msg}</div>:null;}
function formatDate(d){if(!d)return"—";const s=String(d).slice(0,10);if(s.match(/^\d{4}-\d{2}-\d{2}$/)){const[y,m,day]=s.split("-");return new Date(y,m-1,day).toLocaleDateString("es-AR",{day:"2-digit",month:"short",year:"numeric"});}return new Date(d).toLocaleDateString("es-AR",{day:"2-digit",month:"short",year:"numeric"});}
function AuthPage({children}){
  const {t,lang,setLang}=useT();
  return <div style={{minHeight:"100vh",display:"flex",position:"relative",overflow:"hidden",fontFamily:"'Inter','Segoe UI','Helvetica Neue',Arial,sans-serif"}}>
  <style dangerouslySetInnerHTML={{__html:AC_KEYFRAMES}}/>
  <div style={{position:"absolute",inset:0,background:DARK_BG}}/>
  <div style={{position:"absolute",inset:0}}><WorldMap/></div>
  {/* Selector de idioma flotante — desktop top-right, mobile bottom centered */}
  <div className="ac-lang-switcher" style={{position:"absolute",top:18,right:18,zIndex:10,display:"flex",gap:6,background:"rgba(10,22,40,0.75)",backdropFilter:"blur(14px)",padding:"6px 8px",borderRadius:10,border:"1px solid rgba(255,255,255,0.08)"}}>
    {LANGS.map(L=><button key={L.code} onClick={()=>setLang(L.code)} title={L.label} style={{padding:"4px 8px",fontSize:14,background:lang===L.code?"rgba(184,149,106,0.25)":"transparent",border:"none",borderRadius:6,cursor:"pointer"}}>{L.flag}</button>)}
  </div>
  {/* Glows decorativos */}
  <div style={{position:"absolute",top:"-15%",right:"-8%",width:500,height:500,background:"radial-gradient(circle, rgba(184,149,106,0.14) 0%, transparent 70%)",pointerEvents:"none",zIndex:1}}/>
  <div style={{position:"absolute",bottom:"-15%",left:"-8%",width:540,height:540,background:"radial-gradient(circle, rgba(184,149,106,0.10) 0%, transparent 70%)",pointerEvents:"none",zIndex:1}}/>
  <div style={{flex:1,display:"flex",alignItems:"center",justifyContent:"center",padding:"2rem 1rem",position:"relative",zIndex:3}}>
    <div style={{maxWidth:420,width:"100%",animation:"ac_fade_in 400ms ease-out"}}>
      <div style={{textAlign:"center",marginBottom:32}}>
        <img src={LOGO} alt="AC" style={{width:230,height:"auto",filter:"drop-shadow(0 4px 24px rgba(184,149,106,0.28))"}}/>
        <p style={{fontSize:11,color:GOLD_LIGHT,margin:"14px 0 0",letterSpacing:"0.25em",textTransform:"uppercase",fontWeight:600}}>{t("home.tagline")}</p>
      </div>
      <div style={{background:"rgba(10,22,40,0.72)",backdropFilter:"blur(28px)",borderRadius:16,padding:"2rem 1.75rem",border:"1px solid rgba(255,255,255,0.06)",boxShadow:"0 20px 50px rgba(0,0,0,0.4), inset 0 1px 0 rgba(255,255,255,0.028)",position:"relative",overflow:"hidden"}}>
        <div style={{position:"absolute",top:0,left:0,right:0,height:2,background:GOLD_GRADIENT,opacity:0.85}}/>
        {children}
      </div>
      <p style={{textAlign:"center",fontSize:11,color:"rgba(232,208,152,0.35)",marginTop:18,letterSpacing:"0.15em"}}>ARGENCARGO © 2026</p>
    </div>
  </div>
</div>;}
function SI({k,a,cur,isA,sz=20,alert}){let key=k;if(k==="en_transito")key=isA?"en_transito_aereo":"en_transito_maritimo";const ps=SP[key]||[];const co=alert?"#fbbf24":cur?GOLD_LIGHT:a?"rgba(232,208,152,0.55)":"rgba(255,255,255,0.18)";return <svg width={sz} height={sz} viewBox="0 0 24 24" fill="none" stroke={co} strokeWidth={alert?2:1.6} strokeLinecap="round" strokeLinejoin="round">{ps.map((d,i)=><path key={i} d={d}/>)}</svg>;}
function NI({p,a,sz=17}){return <svg width={sz} height={sz} viewBox="0 0 24 24" fill="none" stroke={a?GOLD_LIGHT:"rgba(255,255,255,0.4)"} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">{p.map((d,i)=><path key={i} d={d}/>)}</svg>;}
// Progress steps estilo mockup: dots limpios (sin íconos), líneas conectoras gold cuando done,
// dot relleno gold para done, dot pulsante gold gradient para current, dot vacío para pending.
function OpProgress({status,isAereo,onActionClick,isGI,channel,hasItems,lostInCustoms,docsConfirmed}){
  const {t}=useT();
  const showDoc=!isGI&&channel==="aereo_blanco";
  const STEPS=stageSteps(showDoc);
  const key=stageKeyOf(status,showDoc,!!docsConfirmed,!!lostInCustoms);
  const si=STEPS.findIndex(s=>s.k===key);
  const isDoc=status==="en_preparacion"&&showDoc&&!docsConfirmed;
  const n=STEPS.length;
  const pct=n>1?(si/(n-1))*100:0;
  const cur=STEPS[si]||STEPS[0];
  const next=STEPS[si+1]||null;
  const done=si>=n-1;
  const curLabel=isDoc?(hasItems?t("op.confirmGoodsBtn"):t("op.loadGoodsBtn")):t(cur.tk);
  return <div style={{padding:"16px 0 12px",borderTop:"1px solid rgba(255,255,255,0.06)",borderBottom:"1px solid rgba(255,255,255,0.06)",margin:"12px 0 14px"}}>
    <div style={{display:"flex",justifyContent:"space-between",alignItems:"baseline",gap:10,flexWrap:"wrap",marginBottom:12}}>
      <span onClick={isDoc&&onActionClick?(e)=>{e.stopPropagation();onActionClick();}:undefined} style={{display:"inline-flex",alignItems:"center",gap:8,padding:"5px 13px",borderRadius:999,background:isDoc?"rgba(251,191,36,0.12)":"rgba(184,149,106,0.10)",border:`1px solid ${isDoc?"rgba(251,191,36,0.4)":"rgba(184,149,106,0.35)"}`,cursor:isDoc&&onActionClick?"pointer":"default"}}>
        <span className={done?"":"ac-live-dot"} style={{width:7,height:7,borderRadius:"50%",background:isDoc?"#fbbf24":GOLD_LIGHT,display:"inline-block"}}/>
        <span style={{fontSize:12.5,fontWeight:700,color:isDoc?"#fbbf24":GOLD_LIGHT,letterSpacing:"0.02em"}}>{curLabel}</span>
      </span>
      <span style={{fontSize:11,color:"rgba(255,255,255,0.4)",fontVariantNumeric:"tabular-nums"}}>
        Etapa {si+1} de {n}{next?<span> {t("op.then")} <b style={{color:"rgba(255,255,255,0.6)",fontWeight:600}}>{t(next.tk)}</b></span>:null}
      </span>
    </div>
    <div style={{position:"relative",height:26}}>
      <div style={{position:"absolute",left:0,right:0,top:11,height:4,borderRadius:999,background:"rgba(255,255,255,0.07)"}}/>
      <div style={{position:"absolute",left:0,top:11,height:4,borderRadius:999,width:`${pct}%`,background:`linear-gradient(90deg, ${GOLD} 0%, ${GOLD_LIGHT} 100%)`,boxShadow:"0 0 10px rgba(232,208,152,0.35)",transition:"width 400ms ease"}}/>
      {STEPS.map((st,i2)=>{
        const x=n>1?(i2/(n-1))*100:0;
        const d=i2<si,c=i2===si;
        return <div key={st.k} title={t(st.tk)} style={{position:"absolute",left:`${x}%`,top:13,transform:"translate(-50%,-50%)",width:c?13:d?9:8,height:c?13:d?9:8,borderRadius:"50%",background:d?GOLD:c?GOLD_LIGHT:"#0E1B30",border:d?"none":c?"none":"1.5px solid rgba(255,255,255,0.2)",boxShadow:c?"0 0 0 4px rgba(232,208,152,0.18), 0 0 12px rgba(232,208,152,0.4)":"none",zIndex:1,transition:"all 200ms"}}/>;
      })}
    </div>
    <div className="op-progress" style={{display:"flex",marginTop:6}}>
      {STEPS.map((st,i2)=>{
        const d=i2<si,c=i2===si;
        return <span key={st.k} style={{flex:1,fontSize:10.5,fontWeight:c?700:500,color:c?GOLD_LIGHT:d?"rgba(255,255,255,0.6)":"rgba(255,255,255,0.28)",textAlign:i2===0?"left":i2===n-1?"right":"center",whiteSpace:"nowrap",overflow:"hidden",textOverflow:"ellipsis"}}>{t(st.tk)}</span>;
      })}
    </div>
  </div>;
}
// ═══ RECLAMO DE BULTO (20/10/2026) ═══
// El cliente tiene un bulto que no le figura en el depósito: carga el tracking y lo reclama. El
// reclamo les llega a todos los agentes de China; el que lo tenga lo registra. No se puede rechazar.
function ReclamoBulto({token,client}){
  const {t}=useT();
  const [open,setOpen]=useState(false);const [trk,setTrk]=useState("");const [nota,setNota]=useState("");const [busy,setBusy]=useState(false);
  const [lista,setLista]=useState(null);
  const HAIR="1px solid rgba(255,255,255,0.13)";
  const cargar=async()=>{try{const r=await fetch(`/api/portal/reclamar-bulto${client?.id?`?client_id=${client.id}`:""}`,{headers:{Authorization:`Bearer ${await ensureFreshToken(token)}`}});const d=await r.json();setLista(Array.isArray(d?.reclamos)?d.reclamos:[]);}catch{setLista([]);}};
  useEffect(()=>{cargar();},[token,client?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const pendientes=(lista||[]).filter(x=>x.status==="pendiente");
  useEffect(()=>{if(pendientes.length)setOpen(true);},[pendientes.length]);
  const reclamar=async()=>{
    if(busy)return;const x=trk.trim();if(x.replace(/[^A-Za-z0-9]/g,"").length<6){toast(t("dep.claimErrTrk"),"error");return;}
    setBusy(true);
    try{const r=await fetch("/api/portal/reclamar-bulto",{method:"POST",headers:{"Content-Type":"application/json",Authorization:`Bearer ${await ensureFreshToken(token)}`},body:JSON.stringify({tracking:x,note:nota.trim(),client_id:client?.id})});const d=await r.json().catch(()=>null);
      if(!r.ok||!d?.ok){toast(d?.error==="ya_reclamado"?t("dep.claimErrDup"):d?.error==="ya_recibido"?t("dep.claimErrRec"):d?.error==="ya_registrado"?t("dep.claimErrReg"):t("dep.claimErr"),"error");setBusy(false);return;}
      toast(t("dep.claimSent"),"success");setTrk("");setNota("");await cargar();
    }catch{toast(t("dep.claimErr"),"error");}
    setBusy(false);};
  const fd=d=>{const x=new Date(d);return `${String(x.getDate()).padStart(2,"0")}/${String(x.getMonth()+1).padStart(2,"0")}`;};
  const inp={flex:"1 1 220px",height:44,padding:"0 14px",fontSize:14,border:HAIR,borderRadius:11,background:"rgba(0,0,0,0.25)",color:"#fff",outline:"none",fontFamily:"inherit",boxSizing:"border-box"};
  return <div style={{marginTop:14,borderRadius:16,border:open?"1px solid rgba(232,208,152,0.35)":HAIR,background:"linear-gradient(180deg, rgba(13,24,45,0.96), rgba(8,16,32,0.96))",overflow:"hidden"}}>
    <button type="button" onClick={()=>setOpen(v=>!v)} style={{width:"100%",display:"flex",alignItems:"center",gap:12,padding:"14px 18px",border:"none",background:"transparent",color:"#fff",cursor:"pointer",fontFamily:"inherit",textAlign:"left"}}>
      <span style={{fontSize:20}}>🔎</span>
      <span style={{flex:1,minWidth:0}}><span style={{display:"block",fontSize:14,fontWeight:800}}>{t("dep.claimTitle")}{pendientes.length?<span style={{marginLeft:8,fontSize:11,fontWeight:800,padding:"2px 8px",borderRadius:999,background:"rgba(251,191,36,0.15)",color:"#fbbf24"}}>{pendientes.length}</span>:null}</span><span style={{display:"block",fontSize:12.5,color:"rgba(255,255,255,0.55)",marginTop:2}}>{t("dep.claimDesc")}</span></span>
      <span style={{fontSize:12,color:"rgba(255,255,255,0.5)"}}>{open?"▲":"▼"}</span>
    </button>
    {open&&<div style={{padding:"0 18px 16px"}}>
      <div style={{display:"flex",gap:8,flexWrap:"wrap"}}>
        <input value={trk} onChange={e=>setTrk(e.target.value)} onKeyDown={e=>{if(e.key==="Enter")reclamar();}} placeholder={t("dep.claimTracking")} style={{...inp,fontFamily:"'JetBrains Mono',monospace",letterSpacing:"0.03em"}}/>
        <input value={nota} onChange={e=>setNota(e.target.value)} placeholder={t("dep.claimNote")} style={inp}/>
        <button type="button" onClick={reclamar} disabled={busy} style={{flex:"0 0 auto",height:44,padding:"0 20px",fontSize:13,fontWeight:900,letterSpacing:"0.05em",textTransform:"uppercase",borderRadius:11,border:"1px solid rgba(232,208,152,0.6)",background:"linear-gradient(135deg,#B8956A,#E8C99B)",color:"#0A1628",cursor:busy?"wait":"pointer",fontFamily:"inherit",opacity:busy?0.7:1}}>{busy?"…":t("dep.claimBtn")}</button>
      </div>
      {lista&&lista.length>0&&<div style={{marginTop:12,display:"flex",flexDirection:"column",gap:6}}>
        {lista.map((c,i)=><div key={i} style={{display:"flex",alignItems:"center",gap:10,flexWrap:"wrap",padding:"9px 12px",borderRadius:10,background:"rgba(255,255,255,0.03)",border:HAIR}}>
          <span style={{fontFamily:"'JetBrains Mono',monospace",fontSize:13,fontWeight:700,color:"#fff",wordBreak:"break-all",flex:"1 1 200px"}}>{c.tracking}</span>
          <span style={{fontSize:12,fontWeight:800,color:c.status==="recibido"?"#4ade80":c.status==="cancelado"?"rgba(255,255,255,0.4)":"#fbbf24",whiteSpace:"nowrap"}}>{c.status==="recibido"?`✓ ${t("dep.claimDone")} · ${fd(c.resolved_at||c.created_at)}`:c.status==="cancelado"?t("dep.claimCancelled"):`${t("dep.claimWaiting")} · ${fd(c.created_at)}`}</span>
        </div>)}
      </div>}
    </div>}
  </div>;
}

// ═══ DEPÓSITO (13/09/2026) ═══
// Los bultos llegan al depósito sin operación. El cliente ve lo que le llegó, elige cuáles
// viajan juntos y crea la importación; puede armar varias. El agente no interviene.
function DepositoView({pkgs,token,client,onCreated}){
  const {t}=useT();
  const [sel,setSel]=useState([]);const [open,setOpen]=useState(null);const [creating,setCreating]=useState(false);
  const HAIR="1px solid rgba(255,255,255,0.13)";const SKY="#8CC8F5";
  const PANEL={background:"linear-gradient(180deg, rgba(13,24,45,0.96), rgba(8,16,32,0.96))",border:HAIR,borderRadius:18,padding:"24px 26px",boxShadow:"0 16px 40px rgba(0,0,0,0.3)"};
  const LBL={fontSize:10.5,fontWeight:800,letterSpacing:"0.1em",textTransform:"uppercase",color:SKY,margin:0};
  const f2=n=>Number(n||0).toLocaleString("es-AR",{minimumFractionDigits:2,maximumFractionDigits:2});
  const fd=d=>{const x=new Date(d);return `${String(x.getDate()).padStart(2,"0")}/${String(x.getMonth()+1).padStart(2,"0")}/${String(x.getFullYear()).slice(2)}`;};
  const m=(p)=>{const q=Number(p.quantity||1),gw=Number(p.gross_weight_kg||0),l=Number(p.length_cm||0),w=Number(p.width_cm||0),h=Number(p.height_cm||0);const bruto=gw*q;const vol=l&&w&&h?((l*w*h)/5000)*q:0;const m3=l&&w&&h?((l*w*h)/1e6)*q:0;return{bruto,vol,m3,fact:Math.max(bruto,vol),dims:l&&w&&h?`${l}×${w}×${h} cm`:"—"};};
  const chosen=pkgs.filter(p=>sel.includes(p.id));
  const tot=chosen.reduce((a,p)=>{const x=m(p);a.bruto+=x.bruto;a.vol+=x.vol;a.m3+=x.m3;a.fact+=x.fact;return a;},{bruto:0,vol:0,m3:0,fact:0});
  const toggle=id=>setSel(s=>s.includes(id)?s.filter(x=>x!==id):[...s,id]);
  const allSel=pkgs.length>0&&sel.length===pkgs.length;
  const crear=async()=>{if(!sel.length||creating)return;
    if(!await confirmDialog(`¿Creamos una importación con ${sel.length===1?t("dep.onePackage"):`estos ${sel.length} bultos`}? El paso siguiente es cargar la mercadería.`,{confirmText:t("dep.createImport")}))return;
    setCreating(true);
    try{const r=await fetch("/api/portal/crear-importacion",{method:"POST",headers:{"Content-Type":"application/json",Authorization:`Bearer ${await ensureFreshToken(token)}`},body:JSON.stringify({package_ids:sel,client_id:client?.id})});const d=await r.json().catch(()=>null);
      if(!r.ok||!d?.op){toast(d?.error==="bultos_invalidos"?t("dep.errGone"):t("dep.errCreate"),"error");setCreating(false);return;}
      toast(`Importación ${d.op.operation_code} creada`,"success");setSel([]);onCreated?.(d.op);
    }catch(e){toast(t("dep.errCreate"),"error");}
    setCreating(false);};
  if(pkgs.length===0)return <div style={{...PANEL,textAlign:"center",padding:"46px 24px"}}>
    <p style={{fontSize:30,margin:"0 0 10px"}}>📦</p>
    <p style={{fontSize:15.5,fontWeight:800,color:"#fff",margin:"0 0 8px",letterSpacing:"0.04em"}}>{t("dep.empty")}</p>
    <p style={{fontSize:13,color:"rgba(255,255,255,0.65)",margin:"0 auto",lineHeight:1.6,maxWidth:540}}>{t("dep.emptyDesc")}</p>
  </div>;
  const COLS="30px 96px minmax(0,1fr) 84px 130px 104px 104px 112px";
  return <div style={PANEL}>
    <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",gap:12,flexWrap:"wrap",marginBottom:16}}>
      <div>
        <h3 style={{fontSize:13,fontWeight:800,color:"#fff",margin:0,letterSpacing:"0.1em",textTransform:"uppercase"}}>{t("dep.title")} <span style={{color:SKY,marginLeft:6}}>{pkgs.length}</span></h3>
        <p style={{fontSize:12.5,color:"rgba(255,255,255,0.62)",margin:"4px 0 0"}}>{t("dep.subtitle")}</p>
      </div>
      <button onClick={()=>setSel(allSel?[]:pkgs.map(p=>p.id))} style={{padding:"8px 14px",fontSize:12,fontWeight:700,borderRadius:9,border:HAIR,background:"rgba(255,255,255,0.06)",color:"#fff",cursor:"pointer"}}>{allSel?t("dep.deselectAll"):t("dep.selectAll")}</button>
    </div>
    <div className="dep-head" style={{display:"grid",gridTemplateColumns:COLS,gap:10,padding:"0 12px 8px"}}>{["",t("imports.packages"),"Tracking",t("dep.arrived"),t("calc.dimensions"),t("imports.grossWeight"),t("dep.volumetric"),t("dep.scanTitle")].map((h,i)=><p key={i} style={{...LBL,textAlign:i>=3?"center":"left"}}>{h}</p>)}</div>
    {pkgs.map((p,i)=>{const on=sel.includes(p.id);const x=m(p);const hot=x.vol>x.bruto;
      return <div key={p.id} style={{marginBottom:8,borderRadius:12,border:`1px solid ${on?"rgba(232,208,152,0.6)":"rgba(255,255,255,0.12)"}`,background:on?"rgba(184,149,106,0.1)":"rgba(255,255,255,0.04)",transition:"border-color 150ms, background 150ms"}}>
        <div className="dep-row" onClick={()=>toggle(p.id)} style={{display:"grid",gridTemplateColumns:COLS,gap:10,alignItems:"center",padding:"12px",cursor:"pointer"}}>
          <span style={{width:20,height:20,borderRadius:6,border:`2px solid ${on?GOLD_LIGHT:"rgba(255,255,255,0.35)"}`,background:on?GOLD_GRADIENT:"transparent",display:"flex",alignItems:"center",justifyContent:"center",fontSize:12,fontWeight:900,color:"#0A1628",flexShrink:0}}>{on?"✓":""}</span>
          <span style={{fontSize:13,fontWeight:800,color:"#fff",whiteSpace:"nowrap"}}>{p.origin==="USA"?"🇺🇸":"🇨🇳"} Bulto {i+1}</span>
          <span className="dep-track" style={{fontFamily:"'JetBrains Mono','SF Mono',monospace",fontSize:12,color:"rgba(255,255,255,0.8)",overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap"}} title={p.national_tracking||""}>{p.national_tracking||"—"}</span>
          <span style={{fontSize:12.5,color:SKY,fontWeight:600,textAlign:"center",fontVariantNumeric:"tabular-nums"}}>{fd(p.created_at)}</span>
          <span style={{fontSize:12.5,color:"#fff",textAlign:"center",fontVariantNumeric:"tabular-nums",whiteSpace:"nowrap"}}>{x.dims}</span>
          <span style={{fontSize:13,fontWeight:700,color:!hot&&x.bruto>0?GOLD_LIGHT:"#fff",textAlign:"center",fontVariantNumeric:"tabular-nums",whiteSpace:"nowrap"}}>{x.bruto>0?`${f2(x.bruto)} kg`:"—"}</span>
          <span style={{fontSize:13,fontWeight:700,color:hot?GOLD_LIGHT:"#fff",textAlign:"center",fontVariantNumeric:"tabular-nums",whiteSpace:"nowrap"}}>{x.vol>0?`${f2(x.vol)} kg`:"—"}</span>
          <span style={{textAlign:"center"}}>{p.photo_url
            ?<button onClick={e=>{e.stopPropagation();setOpen({id:p.id,i:0});}} style={{padding:"6px 12px",fontSize:11.5,fontWeight:700,borderRadius:8,border:"1px solid rgba(140,200,245,0.6)",background:"rgba(140,200,245,0.14)",color:SKY,cursor:"pointer",whiteSpace:"nowrap"}}>{t("dep.viewScan")}</button>
            :<span style={{fontSize:11,color:"rgba(255,255,255,0.35)"}}>{t(fotoCaducada(p)?"dep.photoExpired":"dep.noPhoto")}</span>}</span>
        </div>
      </div>;})}
    {open&&(()=>{const p=pkgs.find(x=>x.id===open.id);const fotos=fotosBulto(p);if(!fotos.length)return null;const idx=pkgs.indexOf(p);const k=Math.min(open.i||0,fotos.length-1);
      return <div onClick={()=>setOpen(null)} style={{position:"fixed",inset:0,zIndex:9999,background:"rgba(4,9,20,0.82)",backdropFilter:"blur(4px)",display:"flex",alignItems:"center",justifyContent:"center",padding:20}}>
        <div onClick={e=>e.stopPropagation()} style={{background:"linear-gradient(180deg, #16243E, #101B31)",border:"1px solid rgba(255,255,255,0.14)",borderRadius:16,padding:14,maxWidth:"min(560px, 92vw)",boxShadow:"0 30px 70px rgba(0,0,0,0.6)"}}>
          <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",gap:12,marginBottom:10}}>
            <span style={{fontSize:12,fontWeight:800,letterSpacing:"0.08em",textTransform:"uppercase",color:"#fff"}}>Escaneo · Bulto {idx+1}<span style={{marginLeft:10,fontFamily:"'JetBrains Mono',monospace",fontWeight:600,color:SKY,textTransform:"none",letterSpacing:0}}>{p.national_tracking||""}</span></span>
            <button onClick={()=>setOpen(null)} style={{height:30,padding:"0 12px",fontSize:12,fontWeight:700,borderRadius:8,border:HAIR,background:"rgba(255,255,255,0.07)",color:"#fff",cursor:"pointer"}}>Cerrar</button>
          </div>
          <img src={fotos[k]} alt={t("dep.scanTitle")} style={{display:"block",maxWidth:"100%",maxHeight:"62vh",borderRadius:10,border:HAIR,objectFit:"contain"}}/>
          <NavFotos k={k} n={fotos.length} ir={(i)=>setOpen({id:p.id,i})}/>
        </div>
      </div>;})()}
    <div style={{display:"flex",alignItems:"stretch",gap:10,flexWrap:"wrap",marginTop:16,paddingTop:16,borderTop:HAIR}}>
      {[["Bultos",String(sel.length),false],["Peso bruto",`${f2(tot.bruto)} kg`,false],[t("dep.volumetric"),`${f2(tot.vol)} kg`,false],["Facturable",`${f2(tot.fact)} kg`,true],["Volumen",`${tot.m3.toFixed(3)} m³`,false]].map(([l,v,hot])=>
        <div key={l} style={{flex:"1 1 110px",padding:"9px 12px",borderRadius:10,border:`1px solid ${hot?"rgba(232,208,152,0.45)":"rgba(255,255,255,0.14)"}`,background:hot?"rgba(184,149,106,0.12)":"rgba(255,255,255,0.04)"}}><p style={{...LBL,color:hot?GOLD_LIGHT:SKY}}>{l}</p><p style={{margin:"3px 0 0",fontSize:15,fontWeight:800,color:hot?GOLD_LIGHT:"#fff",fontVariantNumeric:"tabular-nums",whiteSpace:"nowrap"}}>{v}</p></div>)}
      <button onClick={crear} disabled={!sel.length||creating} style={{flex:"1 1 240px",minHeight:54,fontSize:13,fontWeight:900,letterSpacing:"0.07em",textTransform:"uppercase",borderRadius:12,border:`1px solid ${GOLD_DEEP}`,cursor:!sel.length||creating?"not-allowed":"pointer",opacity:!sel.length?0.45:1,background:GOLD_GRADIENT,color:"#0A1628",boxShadow:sel.length?GOLD_GLOW:"none"}}>{creating?"Creando…":`Crear importación${sel.length?` · ${sel.length} bulto${sel.length!==1?"s":""}`:""} →`}</button>
    </div>
  </div>;
}

function OperationsList({ops,onSelect,client,token,onReload,itemsByOp={},pmtsByOp={},cliPmtsByOp={},ccOps=new Set(),mCargo=[],mCargoLoading=false,vuelos={}}){
  const {t}=useT();
  // Orden: más cerca de la entrega primero. ETA asc como desempate (antes = más urgente).
  const STATUS_WEIGHT={entregada:8,en_aduana:7,arribo_argentina:6,en_transito:5,en_preparacion:4,en_deposito_origen:3,pendiente:2,operacion_cerrada:0,cancelada:0};
  const sortByProximity=(a,b)=>{const wa=STATUS_WEIGHT[a.status]??-1,wb=STATUS_WEIGHT[b.status]??-1;if(wa!==wb)return wb-wa;const ea=a.eta?String(a.eta).slice(0,10):"9999-12-31";const eb=b.eta?String(b.eta).slice(0,10):"9999-12-31";if(ea!==eb)return ea.localeCompare(eb);return String(b.created_at||"").localeCompare(String(a.created_at||""));};
  const act=ops.filter(o=>o.status!=="operacion_cerrada"&&o.status!=="cancelada").sort(sortByProximity);
  const past=ops.filter(o=>o.status==="operacion_cerrada"||o.status==="cancelada").sort((a,b)=>String(b.closed_at||b.updated_at||b.created_at||"").localeCompare(String(a.closed_at||a.updated_at||a.created_at||"")));
  const name=client?`${client.first_name} ${client.last_name}`:"";
  const code=client?.client_code||"";
  const stats=[{l:t("home.totalImports"),v:ops.length,c:"#fff"},{l:t("home.inProgress"),v:act.length+mCargo.length,c:GOLD_LIGHT},{l:t("home.completed"),v:past.length,c:"#22c55e"},{l:t("home.reports"),v:null,btn:true}];
  const gd=(o)=>{const d=(o.description||"").trim();if(!d)return o.channel?.includes("maritimo")?t("ol.seaCargo"):o.channel?.includes("aereo")?t("ol.airCargo"):t("ol.import");return d.length>60?(t("imports.consolidated")||"Consolidado"):d;};
  // renderOp con clases .ac-cli-* del mockup (cards alargadas, espaciosas)
  // ── Lista de importaciones (rediseño 13/09/2026): una línea por importación, sin tarjetas ──
  const HAIR="1px solid rgba(255,255,255,0.13)";const SKY="#8CC8F5";
  const LBL={fontSize:10.5,fontWeight:800,letterSpacing:"0.1em",textTransform:"uppercase",color:SKY,margin:0};
  const usd=v=>`USD ${Number(v||0).toLocaleString("es-AR",{minimumFractionDigits:2,maximumFractionDigits:2})}`;
  const fShort=d=>{if(!d)return "—";const x=new Date(String(d).length<=10?d+"T12:00:00":d);return `${String(x.getDate()).padStart(2,"0")}/${String(x.getMonth()+1).padStart(2,"0")}/${String(x.getFullYear()).slice(2)}`;};
  const saldoDe=(op)=>{const bt=Number(op.budget_total||0);
    if(op.lost_in_customs_at)return{txt:"USD 0,00",tone:"ok",l:t("ol.noBalance")};
    if(ccOps.has(op.id))return{txt:usd(bt),tone:"cc",l:t("ol.toAccount")};
    if(op.is_collected||op.status==="operacion_cerrada")return{txt:bt>0?usd(bt):"—",tone:"ok",l:"Abonado"};
    if(bt<=0)return{txt:"Pendiente",tone:"muted",l:"A abonar"};
    const pmtTot=Number(pmtsByOp[op.id]||0);const ant=Number(op.total_anticipos||0);const cliPaid=Number(cliPmtsByOp[op.id]||0);
    // Igual que el detalle y la cuenta corriente (14/12/2026): el saldo a favor aplicado y el descuento restan,
    // la deuda anterior suma. Antes la lista los ignoraba y una operación cubierta con saldo a favor decía "Falta abonar".
    const saldo=Math.round(Math.max(0,bt+Number(op.debt_applied_usd||0)-Number(op.credit_applied_usd||0)-Number(op.discount_applied_usd||0)-cliPaid+Math.max(0,pmtTot-ant))*100)/100;
    if(saldo<0.01)return{txt:usd(bt),tone:"ok",l:"Abonado"};
    return{txt:usd(saldo),tone:"due",l:"Falta abonar"};};
  const accionDe=(op)=>{const isGI=op.service_type==="gestion_integral";const hasItems=(itemsByOp[op.id]||0)>0;
    if(op.lost_in_customs_at)return{c:"#f87171",t:t(esExtravio(op)?"ol.lostCourier":"ol.heldCustoms")};
    const sv=estadoVisible(op,vuelos[op.id]);
    if(!isGI&&op.channel==="aereo_blanco"&&["en_deposito_origen","en_preparacion"].includes(sv)&&!docsCerradas(op,!!vuelos[op.id]))return{c:GOLD_LIGHT,t:hasItems?t("opq.confirmGoodsShort"):t("opq.loadGoodsShort"),strong:true};
    if(sv==="en_preparacion"&&Number(op.budget_total||0)<=0)return{c:SKY,t:t("ol.inPreparation")};
    if(op.status==="entregada"){if(entregadaDirecta(op,client)){const s=saldoDe(op);return s.tone==="due"?{c:GOLD_LIGHT,t:t("ol.deliveredPending")}:{c:"#4ade80",t:t("ol.delivered")};}return{c:"#4ade80",t:t("ol.readyPickup")};}
    // Mientras la carga viaja el chip dice DONDE esta, no "saldo pendiente" (16/09/2026): estos
    // tres estados no tenian caso propio y caian al fallback del saldo, asi que una op que recien
    // habia despegado aparecia como si el cliente estuviera atrasado con un pago. El saldo se sigue
    // viendo en la columna A ABONAR; el chip queda para el estado operativo.
    if(SM[sv]&&["en_transito","arribo_argentina","en_aduana"].includes(sv))return{c:SM[sv].c,t:t(SM[sv].tk)};
    const s=saldoDe(op);if(s.tone==="due"&&!["operacion_cerrada","cancelada"].includes(op.status))return{c:GOLD_LIGHT,t:"Saldo pendiente"};
    return null;};
  const verGuias=segCourierCliente(client)&&ops.some(o=>muestraCourier(o,client));
  const COLS=`${verGuias?178:150}px minmax(0,1.5fr) 200px 88px 150px 34px`;
  const head=<div className="ol-head" style={{display:"grid",gridTemplateColumns:COLS,gap:12,padding:"0 16px 8px"}}>{[t("ol.import"),t("ol.colGoods"),t("ol.colStage"),"ETA",t("ol.colDue"),""].map((h,i)=><p key={i} style={{...LBL,textAlign:i>=2?"center":"left"}}>{h}</p>)}</div>;
  const renderRow=(op)=>{const isGI=op.service_type==="gestion_integral";const showDoc=!isGI&&op.channel==="aereo_blanco";const steps=stageSteps(showDoc);const key=stageKeyOf(estadoVisible(op,vuelos[op.id]),showDoc,docsCerradas(op,!!vuelos[op.id]),!!op.lost_in_customs_at);const si=Math.max(0,steps.findIndex(s=>s.k===key));const cur=steps[si]||steps[0];
    const done=["operacion_cerrada","cancelada"].includes(op.status);const s=saldoDe(op);const ac=accionDe(op);
    return <div key={op.id} onClick={()=>onSelect(op)} className="ol-row" style={{display:"grid",gridTemplateColumns:COLS,gap:12,alignItems:"center",padding:"14px 16px",marginBottom:8,borderRadius:13,border:ac?.strong?"1px solid rgba(232,208,152,0.5)":HAIR,background:"linear-gradient(180deg, rgba(13,24,45,0.96), rgba(8,16,32,0.96))",boxShadow:"0 10px 26px rgba(0,0,0,0.25)",cursor:"pointer",opacity:done?0.75:1,transition:"border-color 150ms"}} onMouseEnter={e=>{e.currentTarget.style.borderColor="rgba(140,200,245,0.55)";}} onMouseLeave={e=>{e.currentTarget.style.borderColor=ac?.strong?"rgba(232,208,152,0.5)":"rgba(255,255,255,0.13)";}}>
      <div className="ol-cod" style={{minWidth:0}}>
        <p style={{margin:0,fontSize:14,fontWeight:800,color:"#fff",fontFamily:"'JetBrains Mono','SF Mono',monospace",letterSpacing:"0.04em"}}>{op.operation_code}</p>
        <p style={{margin:"4px 0 0",fontSize:11,color:"rgba(255,255,255,0.55)",whiteSpace:"nowrap",overflow:"hidden",textOverflow:"ellipsis"}}>{op.origin==="USA"?"🇺🇸":"🇨🇳"} {op.channel?t("channel."+op.channel).replace(" Comercial","").replace(" Carga LCL/FCL",""):"—"}{isGI?" · GI":""}</p>
        {muestraCourier(op,client)&&<CourierGuia op={op} title={t("op.courierTrack").replace("{carrier}",courierNombre(op.international_carrier))} onClick={e=>{e.stopPropagation();onSelect(op,"seg");}}/>}
      </div>
      <div className="ol-desc" style={{minWidth:0}}>
        <p style={{margin:0,fontSize:14,fontWeight:700,color:op.description?"#fff":"rgba(255,255,255,0.45)",fontStyle:op.description?"normal":"italic",whiteSpace:"nowrap",overflow:"hidden",textOverflow:"ellipsis"}}>{gd(op)}</p>
        {ac&&<span style={{display:"inline-flex",alignItems:"center",gap:6,marginTop:5,fontSize:10.5,fontWeight:800,letterSpacing:"0.06em",textTransform:"uppercase",padding:"3px 9px",borderRadius:999,color:ac.c,background:`${ac.c}1c`,border:`1px solid ${ac.c}66`}}>{ac.strong&&<span className="ac-live-dot" style={{width:6,height:6,borderRadius:"50%",background:ac.c,display:"inline-block"}}/>}{ac.t}{ac.strong?" →":""}</span>}
      </div>
      <div className="ol-stage" style={{textAlign:"center"}}>
        <div style={{display:"flex",justifyContent:"center",gap:4,marginBottom:5}}>{steps.map((st,i)=><span key={st.k} title={t(st.tk)} style={{width:i===si?18:9,height:5,borderRadius:999,background:i<si?GOLD:i===si?GOLD_LIGHT:"rgba(255,255,255,0.14)",boxShadow:i===si?"0 0 8px rgba(232,208,152,0.55)":"none",transition:"width 200ms"}}/>)}</div>
        <p style={{margin:0,fontSize:11.5,fontWeight:700,color:op.lost_in_customs_at?"#f87171":GOLD_LIGHT,whiteSpace:"nowrap"}}>{op.lost_in_customs_at?t(esExtravio(op)?"ol.lostCourier":"ol.heldCustoms"):cur.k==="entrega"&&entregadaDirecta(op,client)?t("ol.delivered"):t(cur.tk)}<span style={{color:"rgba(255,255,255,0.4)",fontWeight:600}}> · {si+1}/{steps.length}</span></p>
      </div>
      <p className="ol-eta" style={{margin:0,textAlign:"center",fontSize:12.5,fontWeight:700,color:op.eta?SKY:"rgba(255,255,255,0.35)",fontVariantNumeric:"tabular-nums"}}>{fShort(op.eta)}</p>
      <div className="ol-saldo" style={{textAlign:"center"}}>
        <p style={{margin:0,fontSize:14,fontWeight:800,fontVariantNumeric:"tabular-nums",whiteSpace:"nowrap",color:s.tone==="ok"?"#4ade80":s.tone==="due"?GOLD_LIGHT:s.tone==="cc"?SKY:"rgba(255,255,255,0.5)"}}>{s.txt}</p>
        <p style={{margin:"2px 0 0",fontSize:10,fontWeight:700,letterSpacing:"0.06em",textTransform:"uppercase",color:"rgba(255,255,255,0.45)"}}>{s.l}</p>
      </div>
      <span className="ol-arrow" style={{textAlign:"right",color:SKY,fontSize:18,fontWeight:700}}>→</span>
    </div>;};
  const secTitle=(l,n,muted)=><div style={{display:"flex",alignItems:"center",justifyContent:"center",gap:10,margin:"6px 0 12px"}}><h2 style={{fontSize:14,fontWeight:800,color:muted?"rgba(255,255,255,0.7)":"#fff",margin:0,letterSpacing:"0.14em",textTransform:"uppercase"}}>{l}</h2><span style={{fontSize:12,fontWeight:800,padding:"2px 9px",borderRadius:999,color:muted?"rgba(255,255,255,0.55)":SKY,background:muted?"rgba(255,255,255,0.06)":"rgba(140,200,245,0.14)"}}>{n}</span></div>;
  return <div>
    {secTitle(t("ol.inProgress"),act.length+mCargo.length)}
    <MaritimeCargoCards cargo={mCargo} cargando={mCargoLoading}/>
    {act.length>0?<>{head}{act.map(renderRow)}</>:mCargo.length===0&&!mCargoLoading&&<p style={{textAlign:"center",color:"rgba(255,255,255,0.5)",padding:"1.6rem 0",fontSize:13}}>{t("ol.emptyActive")}</p>}
    {past.length>0&&<div style={{marginTop:30}}>{secTitle(t("ol.finished"),past.length,true)}{head}{past.map(renderRow)}</div>}
    {ops.length===0&&mCargo.length===0&&<p style={{textAlign:"center",color:"rgba(255,255,255,0.5)",padding:"2rem 0",fontSize:13}}>{t("ol.emptyActiveDesc")}</p>}
  </div>;
}

// === PDF INVOICE READER === (compartido entre cotización y declaración)
// Carga pdf.js desde CDN (no agrega al bundle), renderiza páginas a imagen,
// llama /api/parse-invoice-pdf, devuelve items detectados para confirmar.
let _pdfjsPromise=null;
function loadPdfJs(){
  if(_pdfjsPromise)return _pdfjsPromise;
  _pdfjsPromise=new Promise((resolve,reject)=>{
    if(typeof window==="undefined")return reject(new Error("ssr"));
    if(window.pdfjsLib)return resolve(window.pdfjsLib);
    // UMD build (no ESM) — expone window.pdfjsLib
    const s=document.createElement("script");
    s.src="https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js";
    s.onload=()=>{
      if(!window.pdfjsLib)return reject(new Error("pdfjsLib not on window"));
      window.pdfjsLib.GlobalWorkerOptions.workerSrc="https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js";
      resolve(window.pdfjsLib);
    };
    s.onerror=()=>reject(new Error("pdf.js failed to load"));
    document.head.appendChild(s);
  });
  return _pdfjsPromise;
}

function PdfInvoiceReader({onItemsConfirmed,onCancel,labels={},token}){
  const {t}=useT();
  const L={
    upload_pdf:labels.upload_pdf||"Subir PDF",
    drop_or_pick:labels.drop_or_pick||t("pdf.drop"),
    processing:labels.processing||t("pdf.reading"),
    rendering:labels.rendering||t("pdf.processing"),
    extracting:labels.extracting||t("pdf.detecting"),
    no_items:labels.no_items||t("pdf.none"),
    confirm_items:labels.confirm_items||t("pdf.review"),
    confirm:labels.confirm||"Confirmar e importar",
    cancel:labels.cancel||"Cancelar",
    select_all:labels.select_all||t("dep.selectAll"),
    deselect_all:labels.deselect_all||"Deseleccionar",
  };
  const [stage,setStage]=useState("idle"); // idle | rendering | extracting | review | error
  const [error,setError]=useState("");
  const [items,setItems]=useState([]);
  const [prog,setProg]=useState({i:0,n:0}); // archivo en curso / total (varias facturas a la vez)
  const [docs,setDocs]=useState(0); // facturas ya leídas (para "agregar otra")
  const [selected,setSelected]=useState({});
  const fileRef=useRef(null);const moreRef=useRef(null);
  const [pasteHint,setPasteHint]=useState(false);

  // Soporte para pegar archivo desde portapapeles (Cmd/Ctrl+V) cuando la zona de drop está visible.
  useEffect(()=>{
    if(stage!=="idle")return;
    const onPaste=(e)=>{
      const items=e.clipboardData?.items;
      if(!items||items.length===0)return;
      for(const it of items){
        if(it.kind==="file"){
          const f=it.getAsFile();
          if(f){
            e.preventDefault();
            setPasteHint(true);
            setTimeout(()=>setPasteHint(false),900);
            handleFiles([f]);
            return;
          }
        }
      }
    };
    window.addEventListener("paste",onPaste);
    return ()=>window.removeEventListener("paste",onPaste);
  },[stage]);

  // Convierte un File de imagen (jpg/png/heic/webp) a dataURL JPEG con un cap de tamaño
  // razonable. La API de OCR espera images como dataURL (mismo formato que PDF rendered).
  const imageFileToDataUrl=(file)=>new Promise((resolve,reject)=>{
    const reader=new FileReader();
    reader.onload=()=>{
      const img=new Image();
      img.onload=()=>{
        // Reescalar si es muy grande (max 2400px del lado más largo) — OCR mejora con menos ruido
        const MAX=2400;const w=img.naturalWidth,h=img.naturalHeight;
        const scale=Math.min(1,MAX/Math.max(w,h));
        const cw=Math.round(w*scale),ch=Math.round(h*scale);
        const canvas=document.createElement("canvas");canvas.width=cw;canvas.height=ch;
        const ctx=canvas.getContext("2d");ctx.drawImage(img,0,0,cw,ch);
        resolve(canvas.toDataURL("image/jpeg",0.88));
      };
      img.onerror=reject;img.src=reader.result;
    };
    reader.onerror=reject;reader.readAsDataURL(file);
  });

  // Varias facturas de una (20/10/2026): se leen una por una y los productos se juntan en una sola
  // lista para revisar. Con append=true se suman a los que ya estaban (botón "agregar otra factura").
  const handleFiles=async(lista,{append=false}={})=>{
    const files=Array.from(lista||[]).filter(Boolean);
    if(!files.length)return;
    const esValido=(file)=>{const name=file.name.toLowerCase();return name.endsWith(".pdf")||file.type==="application/pdf"||file.type.startsWith("image/")||/\.(jpe?g|png|webp|heic|heif)$/i.test(name);};
    if(!files.every(esValido)){setError(t("pdf.uploadOne"));return;}
    setError("");setStage("rendering");
    const acumulados=append?[...items]:[];
    for(let k=0;k<files.length;k++){
      setProg({i:k+1,n:files.length});
      const its=await leerArchivo(files[k]);
      if(its===null)return; // ya se mostró el error
      acumulados.push(...its);
    }
    if(acumulados.length===0){setError(L.no_items);setStage("error");return;}
    setItems(acumulados);
    const sel={};acumulados.forEach((_,i)=>sel[i]=true);
    setSelected(sel);
    setDocs(d=>(append?d:0)+files.length);
    setStage("review");
  };
  // Lee un PDF o imagen y devuelve sus productos; null si falló (deja el error puesto).
  const leerArchivo=async(file)=>{
    const name=file.name.toLowerCase();
    const isImage=file.type.startsWith("image/")||/\.(jpe?g|png|webp|heic|heif)$/i.test(name);
    setStage("rendering");
    try{
      let images=[];
      if(isImage){
        // Imagen suelta: una sola "página"
        const dataUrl=await imageFileToDataUrl(file);
        images=[dataUrl];
      } else {
        const pdfjs=await loadPdfJs();
        const arrayBuffer=await file.arrayBuffer();
        const pdf=await pdfjs.getDocument({data:arrayBuffer}).promise;
        const pages=Math.min(pdf.numPages,10);
        for(let i=1;i<=pages;i++){
          const page=await pdf.getPage(i);
          const vp=page.getViewport({scale:2}); // 2x for better OCR
          const canvas=document.createElement("canvas");
          canvas.width=vp.width;canvas.height=vp.height;
          const ctx=canvas.getContext("2d");
          await page.render({canvasContext:ctx,viewport:vp}).promise;
          images.push(canvas.toDataURL("image/jpeg",0.85));
        }
      }
      setStage("extracting");
      // La sesión va explícita (10/11/2026): el fetch global solo conoce la del cliente (ac_s) y desde el
      // portal abierto por el admin (admin_preview) no hay ninguna → el servidor respondía "sesión vencida".
      const auth=token?{Authorization:`Bearer ${await ensureFreshToken(token)}`}:{};
      const r=await fetch("/api/parse-invoice-pdf",{method:"POST",headers:{"Content-Type":"application/json",...auth},body:JSON.stringify({images})});
      const j=await r.json().catch(()=>({}));
      // Motivo claro del rechazo (29/10/2026): antes se mostraba el código crudo ("no_auth").
      if(!r.ok||!j.ok){setError(motivoFactura(r.status,j,t));setStage("error");return null;}
      return Array.isArray(j.items)?j.items:[];
    }catch(e){console.error(e);setError(/pdf|password|invalid/i.test(String(e?.message||e))?t("pdf.errFile"):t("pdf.errRed"));setStage("error");return null;}
  };

  const updateItem=(i,f,v)=>setItems(p=>p.map((it,j)=>j===i?{...it,[f]:v}:it));
  const toggleAll=(checked)=>{const sel={};items.forEach((_,i)=>sel[i]=checked);setSelected(sel);};
  const confirm=()=>{
    const final=items.filter((_,i)=>selected[i]).map(it=>({description:it.description,quantity:Number(it.quantity)||1,unit_price_usd:Number(String(it.unit_price_usd).replace(",","."))||0,hs_code:it.hs_code?String(it.hs_code).trim():null}));
    if(final.length===0){setError(t("pdf.pickOne"));return;}
    onItemsConfirmed(final);
  };

  if(stage==="rendering"||stage==="extracting"){
    return <div style={{padding:"40px 20px",textAlign:"center"}}>
      <div style={{fontSize:36,marginBottom:12}}>📄</div>
      <p style={{fontSize:14,fontWeight:700,color:"#fff",margin:"0 0 6px"}}>{L.processing}</p>
      <p style={{fontSize:12,color:"rgba(255,255,255,0.5)",margin:0}}>{stage==="rendering"?L.rendering:L.extracting}...{prog.n>1?` · ${t("pdf.fileOf").replace("{i}",prog.i).replace("{n}",prog.n)}`:""}</p>
      <div style={{width:120,height:3,background:"rgba(255,255,255,0.08)",borderRadius:2,margin:"16px auto 0",overflow:"hidden"}}>
        <div style={{width:"40%",height:"100%",background:GOLD_GRADIENT,borderRadius:2,animation:"pdfBar 1.2s ease-in-out infinite"}}/>
      </div>
      <style dangerouslySetInnerHTML={{__html:`@keyframes pdfBar{0%{margin-left:-40%}100%{margin-left:100%}}`}}/>
    </div>;
  }

  if(stage==="review"){
    return <div>
      <p style={{fontSize:13,color:"rgba(255,255,255,0.7)",margin:"0 0 12px",lineHeight:1.5}}>✅ {L.confirm_items}</p>
      <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:8}}>
        <span style={{fontSize:11,color:"rgba(255,255,255,0.45)"}}>{Object.values(selected).filter(Boolean).length}/{items.length}</span>
        <div style={{display:"flex",gap:6}}>
          <button onClick={()=>toggleAll(true)} style={{fontSize:10,padding:"4px 8px",borderRadius:5,border:"1px solid rgba(255,255,255,0.1)",background:"transparent",color:"rgba(255,255,255,0.6)",cursor:"pointer"}}>{L.select_all}</button>
          <button onClick={()=>toggleAll(false)} style={{fontSize:10,padding:"4px 8px",borderRadius:5,border:"1px solid rgba(255,255,255,0.1)",background:"transparent",color:"rgba(255,255,255,0.6)",cursor:"pointer"}}>{L.deselect_all}</button>
        </div>
      </div>
      <div style={{maxHeight:"50vh",overflowY:"auto",border:"1px solid rgba(255,255,255,0.06)",borderRadius:8,marginBottom:12}}>
        {items.map((it,i)=><div key={i} style={{padding:"10px 12px",borderBottom:i<items.length-1?"1px solid rgba(255,255,255,0.04)":"none",background:selected[i]?"transparent":"rgba(0,0,0,0.2)",opacity:selected[i]?1:0.5}}>
          <div style={{display:"flex",gap:8}}>
            <input type="checkbox" checked={!!selected[i]} onChange={e=>setSelected(p=>({...p,[i]:e.target.checked}))} style={{cursor:"pointer",marginTop:6}}/>
            <div style={{flex:1,display:"grid",gridTemplateColumns:"3fr 1fr 1.2fr",gap:6}}>
              <input value={it.description} onChange={e=>updateItem(i,"description",e.target.value)} placeholder={t("common.description")} style={{padding:"6px 8px",fontSize:12,background:"rgba(255,255,255,0.04)",border:"1px solid rgba(255,255,255,0.08)",borderRadius:5,color:"#fff",outline:"none"}}/>
              <input type="number" value={it.quantity} onChange={e=>updateItem(i,"quantity",e.target.value)} placeholder="Cant" style={{padding:"6px 8px",fontSize:12,background:"rgba(255,255,255,0.04)",border:"1px solid rgba(255,255,255,0.08)",borderRadius:5,color:"#fff",outline:"none"}}/>
              <input type="text" inputMode="decimal" value={it.unit_price_usd} onChange={e=>updateItem(i,"unit_price_usd",e.target.value.replace(/[^0-9.,]/g,""))} placeholder="USD c/u" style={{padding:"6px 8px",fontSize:12,background:"rgba(255,255,255,0.04)",border:"1px solid rgba(255,255,255,0.08)",borderRadius:5,color:"#fff",outline:"none"}}/>
            </div>
          </div>
          {it.hs_code&&<div style={{marginLeft:24,marginTop:6,display:"flex",alignItems:"center",gap:8}}>
            <span style={{fontSize:9,fontWeight:700,padding:"2px 6px",borderRadius:4,background:"rgba(34,197,94,0.12)",color:"#22c55e",border:"1px solid rgba(34,197,94,0.3)",textTransform:"uppercase"}}>HS detectado</span>
            <input value={it.hs_code} onChange={e=>updateItem(i,"hs_code",e.target.value)} placeholder="HS Code" style={{padding:"4px 8px",fontSize:11,fontFamily:"monospace",background:"rgba(34,197,94,0.05)",border:"1px solid rgba(34,197,94,0.2)",borderRadius:5,color:"#fff",outline:"none",width:140}}/>
          </div>}
        </div>)}
      </div>
      <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",gap:8,flexWrap:"wrap"}}>
        <div style={{display:"flex",alignItems:"center",gap:10}}>
          <input ref={moreRef} type="file" multiple accept=".pdf,application/pdf,image/*,.jpg,.jpeg,.png,.webp,.heic" onChange={e=>{handleFiles(e.target.files,{append:true});e.target.value="";}} style={{display:"none"}}/>
          <button onClick={()=>moreRef.current?.click()} style={{padding:"9px 14px",fontSize:12,fontWeight:700,borderRadius:8,border:"1px dashed rgba(184,149,106,0.5)",background:"rgba(184,149,106,0.08)",color:GOLD_LIGHT,cursor:"pointer"}}>+ {t("pdf.addAnother")}</button>
          {docs>1&&<span style={{fontSize:11.5,color:"rgba(255,255,255,0.45)"}}>{t("pdf.docsRead").replace("{n}",docs)}</span>}
        </div>
        <div style={{display:"flex",gap:8}}>
          <button onClick={onCancel} style={{padding:"9px 16px",fontSize:12,fontWeight:600,borderRadius:8,border:"1px solid rgba(255,255,255,0.12)",background:"transparent",color:"rgba(255,255,255,0.6)",cursor:"pointer"}}>{L.cancel}</button>
          <button onClick={confirm} style={{padding:"9px 18px",fontSize:13,fontWeight:700,borderRadius:8,border:`1px solid ${GOLD_DEEP}`,background:GOLD_GRADIENT,color:"#0A1628",cursor:"pointer"}}>✓ {L.confirm}</button>
        </div>
      </div>
    </div>;
  }

  // idle / error
  return <div>
    <input ref={fileRef} type="file" multiple accept=".pdf,application/pdf,image/*,.jpg,.jpeg,.png,.webp,.heic" onChange={e=>{handleFiles(e.target.files);e.target.value="";}} style={{display:"none"}}/>
    <div onClick={()=>fileRef.current?.click()} onDragOver={e=>{e.preventDefault();e.currentTarget.style.borderColor=GOLD;e.currentTarget.style.background="rgba(184,149,106,0.08)";}} onDragLeave={e=>{e.currentTarget.style.borderColor="rgba(184,149,106,0.3)";e.currentTarget.style.background="rgba(184,149,106,0.04)";}} onDrop={e=>{e.preventDefault();e.currentTarget.style.borderColor="rgba(184,149,106,0.3)";handleFiles(e.dataTransfer.files);}} style={{border:`2px dashed ${pasteHint?GOLD:"rgba(184,149,106,0.3)"}`,background:pasteHint?"rgba(184,149,106,0.15)":"rgba(184,149,106,0.04)",borderRadius:12,padding:"32px 20px",textAlign:"center",cursor:"pointer",transition:"all 200ms"}}>
      <div style={{fontSize:42,marginBottom:8}}>{pasteHint?"📥":"📄"}</div>
      <p style={{fontSize:13,fontWeight:600,color:"#fff",margin:"0 0 4px"}}>{pasteHint?t("pdf.pasted"):L.drop_or_pick}</p>
      <p style={{fontSize:11,color:"rgba(255,255,255,0.45)",margin:0}}>{t("pdf.hint")}  <strong style={{color:GOLD_LIGHT}}>pegar (Cmd/Ctrl+V)</strong> directamente · {t("pdf.multi")}</p>
    </div>
    {error&&<p style={{fontSize:12,color:"#ff6b6b",margin:"10px 0 0",textAlign:"center"}}>{error}</p>}
    {onCancel&&<div style={{display:"flex",justifyContent:"center",marginTop:10}}>
      <button onClick={onCancel} style={{fontSize:11,color:"rgba(255,255,255,0.5)",background:"transparent",border:"none",cursor:"pointer"}}>{t("pdf.manualInstead")}</button>
    </div>}
  </div>;
}

// Selector grande arriba: PDF vs manual. Modo exclusivo.
function InputModeSelector({mode,onChange,labels={}}){
  const {t}=useT();
  const L={pdf_title:labels.pdf_title||"📄 Subir PDF",pdf_desc:labels.pdf_desc||t("merc.modeInvoice"),manual_title:labels.manual_title||"✍️ Cargar a mano",manual_desc:labels.manual_desc||t("merc.modeManual")};
  if(mode)return null;
  const Card=({k,title,desc,color})=><button onClick={()=>onChange(k)} style={{flex:"1 1 240px",minWidth:200,padding:"22px 20px",background:"rgba(255,255,255,0.028)",border:`2px solid ${color}30`,borderRadius:14,cursor:"pointer",textAlign:"center",transition:"all 200ms"}} onMouseEnter={e=>{e.currentTarget.style.borderColor=color;e.currentTarget.style.background=`${color}10`;e.currentTarget.style.transform="translateY(-2px)";}} onMouseLeave={e=>{e.currentTarget.style.borderColor=`${color}30`;e.currentTarget.style.background="rgba(255,255,255,0.028)";e.currentTarget.style.transform="none";}}>
    <p style={{fontSize:18,fontWeight:700,color:"#fff",margin:"0 0 6px"}}>{title}</p>
    <p style={{fontSize:12,color:"rgba(255,255,255,0.55)",margin:0,lineHeight:1.4}}>{desc}</p>
  </button>;
  return <div style={{display:"flex",gap:14,flexWrap:"wrap",marginBottom:18}}>
    <Card k="pdf" title={L.pdf_title} desc={L.pdf_desc} color="#5b9bd5"/>
    <Card k="manual" title={L.manual_title} desc={L.manual_desc} color="#B8956A"/>
  </div>;
}

// Fila editable inline para items declarados (cliente)
function EditableItemRow({item,editable,token,onChange}){
  const [desc,setDesc]=useState(item.description||"");
  const [qty,setQty]=useState(String(item.quantity||""));
  const [price,setPrice]=useState(String(item.unit_price_usd||""));
  const [hs,setHs]=useState(item.ncm_code||"");
  const [saving,setSaving]=useState(false);
  const tRef=useRef(null);
  useEffect(()=>{setDesc(item.description||"");setQty(String(item.quantity||""));setPrice(String(item.unit_price_usd||""));setHs(item.ncm_code||"");},[item.id]);
  const persist=async(patch)=>{
    setSaving(true);
    try{await dq("operation_items",{method:"PATCH",token,filters:`?id=eq.${item.id}`,body:patch});}
    catch(e){console.error(e);}
    setSaving(false);
  };
  const debouncedSave=(patch)=>{
    if(tRef.current)clearTimeout(tRef.current);
    tRef.current=setTimeout(async()=>{await persist(patch);if(onChange)await onChange();},700);
  };
  const onDel=async()=>{if(!confirm(`¿Eliminar "${item.description}"?`))return;await dq("operation_items",{method:"DELETE",token,filters:`?id=eq.${item.id}`});if(onChange)await onChange();};
  const subtotal=(Number(qty)||0)*(Number(price)||0);
  if(!editable){
    return <div style={{display:"grid",gridTemplateColumns:"3fr 0.9fr 0.7fr 1fr 1fr",gap:8,padding:"8px 12px",borderBottom:"1px solid rgba(255,255,255,0.04)",fontSize:13,color:"rgba(255,255,255,0.85)",alignItems:"center"}}>
      <span>{item.description}</span>
      <span style={{fontFamily:"monospace",fontSize:12,color:item.ncm_code?"#22c55e":"rgba(255,255,255,0.3)"}}>{item.ncm_code||"—"}</span>
      <span style={{textAlign:"right"}}>{Number(item.quantity||0)}</span>
      <span style={{textAlign:"right"}}>USD {Number(item.unit_price_usd||0).toLocaleString("es-AR",{minimumFractionDigits:2,maximumFractionDigits:2})}</span>
      <span style={{textAlign:"right",fontWeight:700}}>USD {subtotal.toLocaleString("es-AR",{minimumFractionDigits:2,maximumFractionDigits:2})}</span>
    </div>;
  }
  const inputStyle={width:"100%",padding:"6px 8px",fontSize:12,boxSizing:"border-box",border:"1px solid rgba(255,255,255,0.1)",borderRadius:5,background:"rgba(255,255,255,0.04)",color:"#fff",outline:"none"};
  return <div style={{display:"grid",gridTemplateColumns:"3fr 0.9fr 0.7fr 1fr 1fr 36px",gap:8,padding:"8px 12px",borderBottom:"1px solid rgba(255,255,255,0.04)",fontSize:13,color:"rgba(255,255,255,0.85)",alignItems:"center"}}>
    <input value={desc} onChange={e=>{setDesc(e.target.value);debouncedSave({description:e.target.value});}} style={inputStyle}/>
    <input value={hs} onChange={e=>{setHs(e.target.value);debouncedSave({ncm_code:e.target.value||null});}} placeholder="HS Code" style={{...inputStyle,fontFamily:"monospace"}}/>
    <input type="number" value={qty} onChange={e=>{const v=e.target.value;setQty(v);debouncedSave({quantity:Number(v)||0});}} style={{...inputStyle,textAlign:"right"}}/>
    <input type="text" inputMode="decimal" value={price} onChange={e=>{const v=e.target.value.replace(/[^0-9.,]/g,"");setPrice(v);debouncedSave({unit_price_usd:Number(String(v).replace(",","."))||0});}} style={{...inputStyle,textAlign:"right"}}/>
    <span style={{textAlign:"right",fontWeight:700,opacity:saving?0.5:1}}>USD {subtotal.toLocaleString("es-AR",{minimumFractionDigits:2,maximumFractionDigits:2})}</span>
    <button onClick={onDel} title="Eliminar" style={{padding:"4px 6px",fontSize:11,borderRadius:4,border:"1px solid rgba(255,80,80,0.25)",background:"rgba(255,80,80,0.08)",color:"#ff6b6b",cursor:"pointer"}}>✕</button>
  </div>;
}

// ═══ MERCADERÍA DE LA IMPORTACIÓN (13/09/2026) ═══
// La misma tabla que la calculadora: descripción, USD c/u, cantidad, NCM sugerida (opcional) y
// NCM Argencargo con clasificación por IA; debajo las alícuotas. Se puede cargar a mano o
// leyendo la factura (PDF / foto / pegar imagen). Cada producto puede decir en qué bulto viaja,
// para que el costo puesto en Argentina se prorratee por bulto; si no, se prorratea por FOB.
// El aviso de baterías sobrevive al congelamiento de la mercadería: es un dato operativo del vuelo,
// no plata. Guarda por /api/portal/baterias, que avisa al admin y deja el hito en el seguimiento.
// Sí / No de baterías (11/10/2026): un selector de dos partes, prolijo, sin texto de ejemplos.
function SiNoBaterias({value,onChange,disabled,lockNo}){
  const {t}=useT();
  const opt=(v,l,c)=>{const on=value===v;const off=disabled||(lockNo&&v===false);return <button type="button" disabled={off} onClick={()=>{if(!off)onChange(v);}} style={{minWidth:96,height:38,padding:"0 18px",borderRadius:9,border:"none",cursor:disabled?"wait":"pointer",fontFamily:"inherit",fontSize:13.5,fontWeight:800,display:"inline-flex",alignItems:"center",justifyContent:"center",gap:7,background:on?c:"transparent",color:on?"#0A1628":"rgba(255,255,255,0.65)",boxShadow:on?`0 4px 14px ${c}55`:"none",transition:"background 150ms, color 150ms"}}>{on&&<span aria-hidden="true">✓</span>}{l}</button>;};
  return <div role="radiogroup" style={{display:"inline-flex",gap:4,padding:4,borderRadius:12,background:"rgba(0,0,0,0.25)",border:"1px solid rgba(255,255,255,0.12)"}}>
    {opt(true,t("common.yes"),"#fbbf24")}{opt(false,t("common.no"),"#4ade80")}
  </div>;
}
function BateriasAviso({op,token,onSaved,fotos=null}){
  const {t}=useT();
  const [val,setVal]=useState(op.has_battery==null?null:!!op.has_battery);
  const [saving,setSaving]=useState(false);const [okAt,setOkAt]=useState(false);
  // Ya viajó declarada con baterías: el "No" se traba (15/10/2026, AC-0327). Pasar a "Sí" se puede.
  const bloqueado=!!op.has_battery&&["en_transito","arribo_argentina","en_aduana"].includes(op.status);
  const guardar=async(v)=>{if(saving||v===val||(bloqueado&&v===false))return;setVal(v);setSaving(true);setOkAt(false);
    try{const r=await fetch("/api/portal/baterias",{method:"POST",headers:{"Content-Type":"application/json",Authorization:`Bearer ${await ensureFreshToken(token)}`},body:JSON.stringify({op_id:op.id,has_battery:v})});
      const d=await r.json().catch(()=>null);
      if(!r.ok){toast(t("merc.saveError"),"error");setVal(op.has_battery==null?null:!!op.has_battery);}
      else{setOkAt(true);toast(t("merc.battSavedOk"),"success");onSaved?.();}
    }catch(e){toast(t("merc.saveError"),"error");setVal(op.has_battery==null?null:!!op.has_battery);}
    setSaving(false);};
  return <div style={{marginTop:14,padding:"12px 16px",borderRadius:12,border:"1px solid rgba(255,255,255,0.14)",background:"rgba(255,255,255,0.04)"}}>
    <div style={{display:"flex",alignItems:"center",gap:12,flexWrap:"wrap"}}>
      <span style={{fontSize:11,fontWeight:700,letterSpacing:"0.1em",textTransform:"uppercase",color:"#fff"}}>{t("calc.goodsQ")}</span>
      <SiNoBaterias value={val} onChange={guardar} disabled={saving} lockNo={bloqueado}/>
      {okAt&&<span style={{fontSize:11.5,color:"#4ade80",fontWeight:700}}>✓</span>}
    </div>
    {bloqueado&&<p style={{margin:"8px 0 0",fontSize:12,color:"rgba(255,255,255,0.6)"}}>{t("merc.battLocked")}</p>}
    {!!op.has_battery&&(fotos||[]).length>0&&<div style={{marginTop:12}}>
      <p style={{margin:"0 0 8px",fontSize:12,color:"rgba(255,255,255,0.7)"}}>{t("merc.battAgentPhoto")}</p>
      <div style={{display:"flex",gap:8,flexWrap:"wrap"}}>{fotos.map(u=><a key={u} href={u} target="_blank" rel="noreferrer"><img src={u} alt="" style={{width:96,height:96,objectFit:"cover",borderRadius:10,border:"1px solid rgba(255,255,255,0.2)",display:"block"}}/></a>)}</div>
    </div>}
  </div>;
}
function MercaderiaEditor({op,pkgs,items,token,client,onSaved}){
  const {t}=useT();
  const HAIR="1px solid rgba(255,255,255,0.13)";const SKY="#8CC8F5";const SUB="rgba(255,255,255,0.8)";
  const LBL={fontSize:11,fontWeight:700,letterSpacing:"0.1em",textTransform:"uppercase",color:"#fff",margin:0};
  const INP={width:"100%",boxSizing:"border-box",height:40,padding:"0 12px",fontSize:14,border:"1px solid rgba(255,255,255,0.2)",borderRadius:9,background:"rgba(255,255,255,0.07)",color:"#fff",outline:"none",textAlign:"center",fontFamily:"inherit"};
  const onF=e=>{e.currentTarget.style.borderColor="rgba(232,208,152,0.7)";};const onB=e=>{e.currentTarget.style.borderColor="rgba(255,255,255,0.2)";};
  const SMALL_GHOST={height:32,padding:"0 12px",fontSize:12,fontWeight:600,borderRadius:8,border:"1px solid rgba(255,255,255,0.24)",background:"rgba(255,255,255,0.06)",color:"#fff",cursor:"pointer",textDecoration:"none",display:"inline-flex",alignItems:"center",whiteSpace:"nowrap"};
  const SMALL_GOLD={...SMALL_GHOST,border:"1px solid rgba(232,208,152,0.55)",background:"rgba(184,149,106,0.16)",color:GOLD_LIGHT};
  const usd=v=>`USD ${Number(v||0).toLocaleString("es-AR",{minimumFractionDigits:2,maximumFractionDigits:2})}`;
  const numIn=({value,onChange,placeholder})=><input type="text" inputMode="decimal" value={value??""} onChange={e=>{const v=e.target.value;if(v===""||/^\d*[.,]?\d*$/.test(v))onChange(v);}} placeholder={placeholder} style={INP} onFocus={onF} onBlur={onB}/>;
  const fromItem=it=>({id:it.id,description:it.description||"",unit_price:it.unit_price_usd!=null?String(it.unit_price_usd).replace(".",","):"",quantity:it.quantity!=null?String(it.quantity):"1",ncm_hint:"",ncm:it.ncm_code||it.import_duty_rate!=null?{ncm_code:it.ncm_code||"MANUAL",import_duty_rate:Number(it.import_duty_rate??0),statistics_rate:Number(it.statistics_rate??0),iva_rate:Number(it.iva_rate??21),internos_rate:Number(it.internos_rate||0),
    // Reconstruir el aviso de antidumping desde lo guardado: si no, el ⚠ y el texto
    // solo se veían en la sesión en la que se clasificó el producto y desaparecían al recargar.
    ...(it.antidumping_note?{antidumping:{producto:String(it.antidumping_note).split(" · ")[0],medidaTexto:String(it.antidumping_note).split(" · ").slice(1).join(" · ")||""}}:{})}:null,ncmLoading:false,ncmError:false,package_ids:Array.isArray(it.package_ids)?it.package_ids:[]});
  const empty=()=>({description:"",unit_price:"",quantity:"1",ncm_hint:"",ncm:null,ncmLoading:false,ncmError:false,package_ids:[]});
  const [rows,setRows]=useState(()=>items.length?items.map(fromItem):[empty()]);
  const [mode,setMode]=useState(items.length?"manual":null);
  const [batt,setBatt]=useState(!!op.has_battery);
  const [classifyingAll,setClassifyingAll]=useState(false);const [saving,setSaving]=useState(false);const [savedAt,setSavedAt]=useState(null);
  const dirtyRef=useRef(false);const timerRef=useRef(null);const lastSavedRef=useRef(null);
  const ch=(i,f,v)=>{dirtyRef.current=true;setRows(p=>p.map((x,j)=>j===i?{...x,[f]:v}:x));};
  const add=()=>setRows(p=>[...p,empty()]);
  // Borrar el último producto vuelve al inicio (cargar a mano / leer factura) y vacía el borrador.
  const rm=i=>{if(rows.length<=1){dirtyRef.current=false;clearTimeout(timerRef.current);setRows([empty()]);setMode(null);lastSavedRef.current="";
      (async()=>{try{const r=await fetch("/api/portal/guardar-mercaderia",{method:"POST",headers:{"Content-Type":"application/json",Authorization:`Bearer ${await ensureFreshToken(token)}`},body:JSON.stringify({op_id:op.id,client_id:client?.id,items:[],vaciar:true})});if(r.ok)onSaved?.();}catch{}})();return;}
    dirtyRef.current=true;setRows(p=>p.filter((_,j)=>j!==i));};
  const classifyOne=async(i)=>{const p=rows[i];if(!p?.description?.trim())return;
    setRows(pr=>pr.map((x,j)=>j===i?{...x,ncmLoading:true,ncmError:false}:x));
    try{const r=await fetch("/api/ncm",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({description:p.description,hint:p.ncm_hint||undefined})});const d=await r.json();
      if(d.fallback||d.error)setRows(pr=>pr.map((x,j)=>j===i?{...x,ncmLoading:false,ncmError:true,ncm:null}:x));
      else{dirtyRef.current=true;setRows(pr=>pr.map((x,j)=>j===i?{...x,ncmLoading:false,ncmError:false,ncm:d}:x));}
    }catch{setRows(pr=>pr.map((x,j)=>j===i?{...x,ncmLoading:false,ncmError:true,ncm:null}:x));}};
  const classifyAll=async()=>{const idxs=rows.map((p,i)=>(!p.ncm&&p.description?.trim())?i:-1).filter(i=>i>=0);if(!idxs.length)return;setClassifyingAll(true);try{await Promise.all(idxs.map(classifyOne));}finally{setClassifyingAll(false);}};
  const valid=rows.filter(r=>r.description.trim()&&toN(r.unit_price)>0&&toN(r.quantity)>0);
  const totalFob=valid.reduce((s,r)=>s+toN(r.unit_price)*toN(r.quantity),0);
  const sinNcm=rows.filter(p=>p.description?.trim()&&!p.ncm&&!p.ncmLoading);
  const pendingClass=valid.some(r=>!r.ncm);
  // Filas a medias (con descripción pero sin precio o cantidad) frenan la confirmación, no el borrador.
  const aMedias=rows.filter(r=>r.description.trim()&&!(toN(r.unit_price)>0&&toN(r.quantity)>0));
  const payload=()=>({op_id:op.id,client_id:client?.id,has_battery:batt,items:valid.map(x=>({description:x.description.trim(),quantity:toN(x.quantity),unit_price_usd:toN(x.unit_price),ncm_code:x.ncm?.ncm_code||null,import_duty_rate:x.ncm?.import_duty_rate??0,statistics_rate:x.ncm?.statistics_rate??0,iva_rate:x.ncm?.iva_rate??21,package_ids:x.package_ids?.length?x.package_ids:null,antidumping_note:x.ncm?.antidumping?`${x.ncm.antidumping.producto} · ${x.ncm.antidumping.medidaTexto||t("merc.noAmountLoaded")}`:null}))});
  const persist=async(confirm)=>{const body=payload();const ser=JSON.stringify(body);
    if(!confirm&&ser===lastSavedRef.current)return true;
    setSaving(true);
    try{const r=await fetch("/api/portal/guardar-mercaderia",{method:"POST",headers:{"Content-Type":"application/json",Authorization:`Bearer ${await ensureFreshToken(token)}`},body:JSON.stringify({...body,confirm:!!confirm})});
      const d=await r.json().catch(()=>null);
      if(!r.ok){toast(d?.error==="ya_en_vuelo"?t("merc.frozenFlight"):d?.error==="mercaderia_confirmada"?t("merc.alreadyConfirmed"):t("merc.saveError"),"error");setSaving(false);return false;}
      lastSavedRef.current=ser;dirtyRef.current=false;setSavedAt(new Date());
      if(d?.quote_error)toast(t("quotes.saveFailed"),"error");
      if(confirm)toast(t("merc.confirmedOk"),"success");
      onSaved?.();setSaving(false);return true;
    }catch(e){toast(t("merc.saveError"),"error");setSaving(false);return false;}};
  // Borrador automático: en cuanto hay productos válidos y clasificados, se guarda solo (sin botón).
  useEffect(()=>{if(!dirtyRef.current)return;if(!(valid.length>0&&!pendingClass))return;clearTimeout(timerRef.current);timerRef.current=setTimeout(()=>{persist(false);},900);return()=>clearTimeout(timerRef.current);},[rows,batt]); // eslint-disable-line react-hooks/exhaustive-deps
  const canConfirm=valid.length>0&&!pendingClass&&aMedias.length===0&&!saving&&!classifyingAll;
  const confirmar=async()=>{if(!canConfirm)return;
    if(!await confirmDialog(`¿Confirmamos la mercadería? ${valid.length} ${valid.length!==1?t("merc.confirmProductsPl"):t("merc.confirmProducts")} ${t("merc.confirmHead")} ${usd(totalFob)} FOB. ${t("merc.confirmTail")}`,{confirmText:"Sí, está completa"}))return;
    clearTimeout(timerRef.current);await persist(true);};
  const PROD_COLS="1fr 110px 90px 150px 170px";
  const ncmCell=(p)=>p.ncmLoading?<span style={{fontSize:11.5,color:GOLD_LIGHT,fontWeight:600,whiteSpace:"nowrap"}}>Clasificando…</span>
    :p.ncm?.ncm_code?<span style={{height:40,display:"inline-flex",alignItems:"center",padding:"0 12px",borderRadius:9,background:"rgba(184,149,106,0.16)",border:"1px solid rgba(232,208,152,0.5)",color:GOLD_LIGHT,fontFamily:"'JetBrains Mono',monospace",fontSize:13,fontWeight:600,whiteSpace:"nowrap"}}>{p.ncm.ncm_code==="MANUAL"?"Estimado":p.ncm.ncm_code}{p.ncm.antidumping&&<span title="Antidumping" style={{marginLeft:6,color:"#f87171"}}>⚠</span>}</span>
    :<span style={{height:40,display:"inline-flex",alignItems:"center",padding:"0 12px",borderRadius:9,border:"1px dashed rgba(255,255,255,0.35)",color:"rgba(255,255,255,0.7)",fontSize:11,fontWeight:700,letterSpacing:"0.05em",whiteSpace:"nowrap"}}>PENDIENTE</span>;
  const delBtn=(onClick,disabled)=><button onClick={onClick} disabled={disabled} title="Quitar" style={{width:32,height:32,borderRadius:8,border:"1px solid rgba(255,255,255,0.2)",background:"rgba(255,255,255,0.06)",color:"rgba(255,255,255,0.7)",cursor:disabled?"not-allowed":"pointer",opacity:disabled?0.35:1,fontSize:13,flexShrink:0}}>✕</button>;
  return <div>
    {mode==="manual"&&<div style={{display:"flex",alignItems:"center",justifyContent:"space-between",gap:12,flexWrap:"wrap",marginBottom:12}}>
      <p style={{...LBL,fontSize:12}}>Productos</p>
      <div style={{display:"flex",alignItems:"center",gap:10}}>
        {saving?<span style={{fontSize:11.5,color:SKY,fontWeight:600}}>Guardando…</span>:savedAt?<span style={{fontSize:11.5,color:"rgba(255,255,255,0.5)"}}>Borrador guardado {savedAt.toLocaleTimeString("es-AR",{hour:"2-digit",minute:"2-digit"})}</span>:null}
        <button onClick={add} style={SMALL_GOLD}>+ Producto</button>
      </div>
    </div>}
    {mode===null&&<InputModeSelector mode={mode} onChange={setMode} labels={{pdf_title:t("merc.readInvoice"),pdf_desc:t("merc.readInvoiceSub"),manual_title:"✍️ Cargar a mano",manual_desc:t("merc.manualSub")}}/>}
    {mode==="pdf"&&<PdfInvoiceReader token={token} onCancel={()=>setMode("manual")} onItemsConfirmed={(detected)=>{setRows(detected.map(it=>({...empty(),description:it.description||"",quantity:String(it.quantity||"1"),unit_price:String(it.unit_price_usd||"").replace(".",","),ncm_hint:String(it.hs_code||"").replace(/[^\d.]/g,"")})));setMode("manual");}}/>}
    {mode==="manual"&&<>
      <div className="pc-head" style={{display:"grid",gridTemplateColumns:PROD_COLS,gap:8,padding:"0 4px 6px"}}>{[t("common.description"),"USD c/u","Cantidad","NCM / HS sugerida","NCM Argencargo"].map((h,i)=><span key={i} style={{...LBL,fontSize:10,color:SKY,textAlign:i>0?"center":"left",paddingRight:i===4?40:0}}>{h}</span>)}</div>
      {rows.map((p,i)=><div key={i}>
        <div className="pc-row" style={{display:"grid",gridTemplateColumns:PROD_COLS,gap:8,alignItems:"center",padding:"6px 4px",borderTop:i>0?HAIR:"none"}}>
          <input className="pc-desc" value={p.description||""} onChange={e=>ch(i,"description",e.target.value)} placeholder="Sé específico. Ej: Auriculares inalámbricos bluetooth" style={{...INP,textAlign:"left"}} onFocus={onF} onBlur={onB}/>
          {numIn({value:p.unit_price,onChange:v=>ch(i,"unit_price",v),placeholder:"USD c/u"})}
          {numIn({value:p.quantity,onChange:v=>ch(i,"quantity",v),placeholder:"Cant."})}
          <input className="pc-hint" value={p.ncm_hint||""} onChange={e=>{const v=e.target.value;if(/^[\d.]*$/.test(v))ch(i,"ncm_hint",v);}} placeholder="(OPCIONAL)" title={t("merc.hsHint")} style={{...INP,fontFamily:"'JetBrains Mono',monospace",fontSize:13}} onFocus={onF} onBlur={onB}/>
          <div className="pc-tail" style={{display:"flex",alignItems:"center",gap:8,justifyContent:"center",minWidth:0}}>{ncmCell(p)}{delBtn(()=>rm(i),false)}</div>
        </div>
        {(()=>{const est=()=>ch(i,"ncm",{ncm_code:"MANUAL",ncm_description:p.description,import_duty_rate:35,statistics_rate:3,iva_rate:21});const n=p.ncm;
          return <div style={{padding:"0 4px 8px"}}>
            <div style={{display:"flex",gap:8,flexWrap:"wrap",marginTop:6,alignItems:"center"}}>
              {n?.ncm_code&&[[t("quotes.duties"),n.import_duty_rate],[t("merc.statRate"),n.statistics_rate],["IVA",n.iva_rate]].map(([l,v])=><span key={l} style={{display:"inline-flex",alignItems:"center",gap:8,height:30,padding:"0 12px",borderRadius:8,border:HAIR,background:"rgba(255,255,255,0.07)"}}><span style={{fontSize:10,fontWeight:700,letterSpacing:"0.08em",textTransform:"uppercase",color:SKY}}>{l}</span><span style={{fontSize:13,fontWeight:800,color:"#fff",fontVariantNumeric:"tabular-nums"}}>{v}%</span></span>)}{n?.iva_nota&&<span title="Bien de capital con IVA reducido (planilla anexa art. 28 inc. e)" style={{display:"inline-flex",alignItems:"center",height:30,padding:"0 10px",borderRadius:8,border:"1px solid rgba(251,191,36,0.35)",background:"rgba(251,191,36,0.08)",fontSize:11.5,fontWeight:600,color:"#fcd34d"}}>IVA 10,5% · {n.iva_nota}</span>}
            </div>
            {n?.hint_verdict==="diff"&&<p style={{fontSize:12,color:"#fbbf24",margin:"6px 0 0",lineHeight:1.5}}>Tu posición sugerida ({n.hint_code}) no corresponde para esta mercadería{n.hint_note?`: ${n.hint_note}`:"."}</p>}
            {n?.hint_verdict==="ok"&&<p style={{fontSize:12,color:"#4ade80",margin:"6px 0 0"}}>{t("merc.hsMatch")}</p>}
            {(n?.internos||Number(n?.internos_rate)>0)&&<p style={{fontSize:12,color:"#fbbf24",margin:"6px 0 0",lineHeight:1.5}}>⚠ {t(n.internos?.solo_aviso?"internos.may":"internos.carries")} ({String(n.internos?.tasa??n.internos_rate).replace(".",",")} %)<QueEs titulo={t("internos.title")}>{t("internos.que")}</QueEs></p>}
            {n?.antidumping&&<p style={{fontSize:12,color:"#f87171",margin:"6px 0 0",lineHeight:1.5}}>⚠ Este producto tiene medidas antidumping para origen China ({n.antidumping.producto}{n.antidumping.medidaTexto?` · ${n.antidumping.medidaTexto}`:""}). El costo es estimativo: el equipo lo revisa antes de confirmar.</p>}
            {p.ncmError&&<div style={{marginTop:8,padding:"10px 12px",borderRadius:10,border:"1px solid rgba(255,107,107,0.35)",background:"rgba(255,107,107,0.08)"}}>
              <p style={{fontSize:12.5,color:"#ff8a8a",margin:"0 0 8px",fontWeight:600}}>No pudimos clasificar “{p.description}” automáticamente</p>
              <div style={{display:"flex",gap:8,flexWrap:"wrap",alignItems:"center"}}>
                <button onClick={est} style={SMALL_GOLD}>Usar valores estimados (35 % derechos)</button>
                <a href={`https://wa.me/5491125088580?text=${encodeURIComponent("Hola! Necesito ayuda para clasificar: "+p.description)}`} target="_blank" rel="noopener noreferrer" style={{...SMALL_GHOST,color:"#4ade80"}}>{t("merc.askWA")}</a>
              </div>
            </div>}
          </div>;})()}
      </div>)}
      <div style={{display:"flex",alignItems:"center",justifyContent:"space-between",gap:12,flexWrap:"wrap",marginTop:10,paddingTop:14,borderTop:HAIR}}>
        <div style={{display:"inline-flex",alignItems:"center",gap:14,padding:"8px 16px",borderRadius:10,border:"1px solid rgba(232,208,152,0.35)",background:"rgba(184,149,106,0.1)"}}><span style={{fontSize:13,fontWeight:800,color:"#fff",letterSpacing:"0.08em",textTransform:"uppercase",lineHeight:1}}>{t("merc.fobGoods")}</span><span style={{fontSize:22,fontWeight:800,color:totalFob>0?GOLD_LIGHT:"rgba(255,255,255,0.4)",fontVariantNumeric:"tabular-nums",lineHeight:1}}>{totalFob>0?usd(totalFob):"—"}</span></div>
        <div style={{display:"flex",gap:10,alignItems:"center",flexWrap:"wrap"}}>
          {pendingClass&&!classifyingAll&&sinNcm.length>0&&<span style={{fontSize:12,fontWeight:800,letterSpacing:"0.06em",textTransform:"uppercase",color:"#f87171"}}>{t("merc.tapClassify")}</span>}
          {sinNcm.length>0&&<button onClick={classifyAll} disabled={classifyingAll} style={{height:40,padding:"0 20px",fontSize:12.5,fontWeight:800,letterSpacing:"0.06em",borderRadius:9,cursor:classifyingAll?"wait":"pointer",background:GOLD_GRADIENT,color:"#0A1628",border:`1px solid ${GOLD_DEEP}`,opacity:classifyingAll?0.6:1,boxShadow:GOLD_GLOW}}>{classifyingAll?"CLASIFICANDO…":`CLASIFICAR NCM${sinNcm.length>1?` (${sinNcm.length})`:""}`}</button>}
        </div>
      </div>
      {/* Baterías + confirmación final */}
      <div style={{marginTop:18,paddingTop:16,borderTop:HAIR,display:"flex",flexDirection:"column",alignItems:"center",gap:14}}>
        <div style={{display:"flex",alignItems:"center",gap:12,flexWrap:"wrap",justifyContent:"center"}}>
          <span style={{...LBL,fontSize:12}}>{t("calc.goodsQ")}</span>
          <SiNoBaterias value={batt} onChange={(v)=>{dirtyRef.current=true;setBatt(v);}}/>
        </div>
        {aMedias.length>0&&<span style={{fontSize:12,fontWeight:700,color:"#fbbf24",textAlign:"center"}}>Hay {aMedias.length===1?t("merc.oneProduct"):`${aMedias.length} productos`} sin precio o cantidad: completalo o quitalo para confirmar.</span>}
        <button onClick={confirmar} disabled={!canConfirm} style={{minHeight:52,padding:"0 30px",fontSize:13,fontWeight:900,letterSpacing:"0.08em",textTransform:"uppercase",borderRadius:12,border:`1px solid ${GOLD_DEEP}`,cursor:canConfirm?"pointer":"not-allowed",background:GOLD_GRADIENT,color:"#0A1628",opacity:canConfirm?1:0.45,boxShadow:canConfirm?GOLD_GLOW:"none"}}>{t("merc.docsDone")}</button>
      </div>
    </>}
  </div>;
}

function OperationDetail({op:opProp,token,client,onBack,vuelo=null,fotosBateria=null,tabInicial=null}){
  const {t}=useT();
  // La op se refresca sola después de cada guardado (descripción, baterías, confirmación).
  const [opFresh,setOpFresh]=useState(null);const op=opFresh||opProp;
  const [tabDet,setTabDet]=useState(tabInicial);const [pkOpenDet,setPkOpenDet]=useState(null);
  // Desglose de impuestos abierto/cerrado en el Resumen: el cliente quiere ver que paga por cada
  // producto (derechos, tasa estadistica, IVA) y el desaduanaje, no solo el total.
  const [impOpen,setImpOpen]=useState(false);
  const [escOrig,setEscOrig]=useState([]);
  // Escaneos originales (24/11/2026): bultos que ya no están (reempaque) pero cuya foto de llegada se conserva.
  useEffect(()=>{let ok=true;dq("operation_package_scans",{token,filters:`?operation_id=eq.${op.id}&select=id,national_tracking,length_cm,width_cm,height_cm,gross_weight_kg,quantity,photo_urls,registered_at&order=package_number.asc,archived_at.asc`}).then(r=>{if(ok)setEscOrig(Array.isArray(r)?r:[]);}).catch(()=>{});return()=>{ok=false;};},[op.id,token]);
  const [items,setItems]=useState([]);const [events,setEvents]=useState([]);const [pkgs,setPkgs]=useState([]);const [pmts,setPmts]=useState([]);const [cliPmts,setCliPmts]=useState([]);const [loading,setLoading]=useState(true);const [expItem,setExpItem]=useState(null);const [openSections,setOpenSections]=useState({budget:true,products:true,packages:true,tracking:true,payments:true});const [showDocPanel,setShowDocPanel]=useState(false);const [docItems,setDocItems]=useState([]);const [savingDocs,setSavingDocs]=useState(false);const [lightboxPhoto,setLightboxPhoto]=useState(null);const [repackInfo,setRepackInfo]=useState(null);const [ccMov,setCcMov]=useState(null);const [showRepackDetail,setShowRepackDetail]=useState(false);const [declaredItems,setDeclaredItems]=useState([]);
  // Cliente tocó t("op.waitingPackages"): ack visual, sigue en depósito hasta confirmar consolidación.
  const [waitingMore,setWaitingMore]=useState(false);
  // Tarifas/config/overrides para recomputar el desglose de impuestos (misma cuenta que el admin)
  const [calcCtx,setCalcCtx]=useState(null);
  const [docInputMode,setDocInputMode]=useState(null); // 'pdf' | 'manual'
  const [localConfirmed,setLocalConfirmed]=useState(false);
  const [inFlightDb,setInFlight]=useState(false);const inFlight=inFlightDb||!!vuelo;
  // El panel de documentación se desbloquea recién cuando el cliente confirma que llegaron TODOS los bultos
  // (consolidation_confirmed) o cuando lo hizo en esta sesión (localConfirmed). Antes de eso no se puede
  // cargar la factura para evitar declaraciones por partes.
  const canDocument=op.consolidation_confirmed||localConfirmed;
  const [deshaciendo,setDeshaciendo]=useState(false);
  const deshacerImportacion=async()=>{
    if(!await confirmDialog(t("op.undoImportConfirm",{op:op.operation_code,n:pkgs.length}),{confirmText:t("op.undoImport"),danger:true}))return;
    setDeshaciendo(true);
    try{const r=await fetch("/api/portal/eliminar-importacion",{method:"POST",headers:{"Content-Type":"application/json",Authorization:`Bearer ${await ensureFreshToken(token)}`},body:JSON.stringify({operation_id:op.id,client_id:client?.id})});const d=await r.json().catch(()=>({}));
      if(!r.ok||!d.ok)throw new Error(d.error||"x");
      toast(t("op.undoImportDone"),"success");onBack();}
    catch(e){toast(t("op.undoImportError"),"error");}
    setDeshaciendo(false);
  };
  const addDocItem=()=>setDocItems(p=>[...p,{description:"",quantity:"1",unit_price_usd:""}]);
  const rmDocItem=(i)=>setDocItems(p=>p.filter((_,j)=>j!==i));
  const chDocItem=(i,f,v)=>setDocItems(p=>p.map((x,j)=>j===i?{...x,[f]:v}:x));
  const saveDocs=async()=>{const nP=(v)=>Number(String(v??"").replace(",","."))||0;const valid=docItems.filter(d=>d.description?.trim()&&Number(d.quantity)>0&&nP(d.unit_price_usd)>0);if(valid.length===0){alert("Completá al menos un producto");return;}setSavingDocs(true);
    for(const d of valid){const body={operation_id:op.id,description:d.description,quantity:Number(d.quantity),unit_price_usd:nP(d.unit_price_usd)};if(d.hs_code)body.ncm_code=d.hs_code;await dq("operation_items",{method:"POST",token,body});}
    setShowDocPanel(false);setDocItems([]);await loadAll();setSavingDocs(false);
  };
  const toggleSection=(s)=>setOpenSections(p=>({...p,[s]:!p[s]}));
  const loadAll=async()=>{dq("operations",{token,filters:`?id=eq.${op.id}&select=*`}).then(r=>{if(Array.isArray(r)&&r[0])setOpFresh(r[0]);}).catch(()=>{});
  dq("client_account_movements",{token,filters:`?operation_id=eq.${op.id}&type=eq.debt&select=amount_usd,description,created_at&order=created_at.desc&limit=1`}).then(r=>{const x=Array.isArray(r)&&r[0];setCcMov(x&&/cuenta corriente/i.test(x.description||"")?x:null);}).catch(()=>{});const [it,ev,pk,pm,cp,rk,fl,fii,tf,cf,ov]=await Promise.all([dq("operation_items",{token,filters:`?operation_id=eq.${op.id}&select=*&order=created_at.asc`}),dq("tracking_events",{token,filters:`?operation_id=eq.${op.id}&select=*&order=occurred_at.desc`}),dq("operation_packages",{token,filters:`?operation_id=eq.${op.id}&select=*&order=package_number.asc`}),dq("payment_management",{token,filters:`?operation_id=eq.${op.id}&select=*&order=created_at.asc`}),dq("operation_client_payments",{token,filters:`?operation_id=eq.${op.id}&select=*&order=payment_date.asc`}),dq("repack_requests",{token,filters:`?operation_id=eq.${op.id}&status=eq.done&order=completed_at.desc&limit=1`}),dq("flight_operations",{token,filters:`?operation_id=eq.${op.id}&select=flight_id&limit=1`}),dq("flight_invoice_items",{token,filters:`?operation_id=eq.${op.id}&select=description,hs_code,quantity,unit_price_declared_usd,sort_order&order=sort_order.asc`}),dq("tarifas_publicas",{token,filters:"?select=*"}),dq("calc_config",{token,filters:"?select=*"}),client?.id?dq("client_tariff_overrides",{token,filters:`?client_id=eq.${client.id}&select=*`}):Promise.resolve([])]);
  {const cfg={};(Array.isArray(cf)?cf:[]).forEach(r=>{cfg[r.key]=Number(r.value);});setCalcCtx({tariffs:Array.isArray(tf)?tf:[],config:cfg,overrides:Array.isArray(ov)?ov:[]});}
  setDeclaredItems(Array.isArray(fii)?fii:[]);

  setInFlight(Array.isArray(fl)&&fl.length>0);
  const conCourier=muestraCourier(op,client);
  setRepackInfo(Array.isArray(rk)&&rk[0]?rk[0]:null);setItems(Array.isArray(it)?it:[]);setEvents((Array.isArray(ev)?ev:[]).filter(e=>{
  // Seguimiento oculto por el admin (06/11/2026): ningún movimiento del courier, solo lo interno.
  if(op?.portal_hide_tracking&&e.source!=="internal")return false;
  // Filtrar eventos internos auto-generados por cambio de status (ya están en la barra de progreso)
  if(e.source==="internal"&&String(e.title||"").startsWith("Estado actualizado"))return false;
  // Con el bloque del courier se muestran TODOS sus movimientos (hasta el "datos recibidos")
  if(conCourier&&e.source!=="internal")return true;
  // Filtrar eventos de pre-clearance aduanero de DHL: marcan location ARGENTINA aunque la carga esté en origen
  if(e.source==="dhl"&&/customs clearance status updated|actualizaci.n del estado de (?:despacho|aduana)/i.test(`${e.description||""} ${e.title||""}`))return false;
  // Filtrar eventos DHL con title "SD" (Shipment Data — meta-evento sin valor real)
  if(e.source==="dhl"&&String(e.title||"").trim()==="SD")return false;
  return true;
}));setPkgs(Array.isArray(pk)?pk:[]);setPmts(Array.isArray(pm)?pm:[]);setCliPmts(Array.isArray(cp)?cp:[]);setLoading(false);};
  useEffect(()=>{if(legajoVisible(op,client))precargarLegajo(op.id,token);},[op.id,op.legajo_visible,client?.tax_condition]);
  useEffect(()=>{loadAll();let last=Date.now();const onFocus=()=>{if(document.visibilityState==="visible"&&Date.now()-last>5000){last=Date.now();loadAll();}};document.addEventListener("visibilitychange",onFocus);window.addEventListener("focus",onFocus);return()=>{document.removeEventListener("visibilitychange",onFocus);window.removeEventListener("focus",onFocus);};},[op.id,token]);
  const sv=estadoVisible(op,vuelo);const st=SM[sv]||{l:sv,c:"#999"};const isA=op.channel?.includes("aereo");
  const isGI=op.service_type==="gestion_integral";
  // Al cliente RI le mostramos la declaración del despacho, salvo que en esta op se le cobre
  // sobre el valor que declaró él: ahí ve su propia mercadería y no dos totales distintos.
  // La declaración a Aduana del RI ya no se muestra (22/10/2026: "ya no aplica más").
  const muestraAduana=false;
  // ── Rediseño 13/09/2026: tres zonas (cabecera + qué hacer ahora · mercadería y costos · bultos y seguimiento) ──
  const HAIR="1px solid rgba(255,255,255,0.13)";const SKY="#8CC8F5";
  const PANEL={background:"linear-gradient(180deg, rgba(13,24,45,0.96), rgba(8,16,32,0.96))",border:HAIR,borderRadius:18,padding:"22px 26px",marginBottom:16,boxShadow:"0 16px 40px rgba(0,0,0,0.3)"};
  const LBL={fontSize:10.5,fontWeight:800,letterSpacing:"0.1em",textTransform:"uppercase",color:SKY,margin:0};
  const H3={fontSize:12.5,fontWeight:800,color:"#fff",margin:0,letterSpacing:"0.1em",textTransform:"uppercase"};
  const usd=v=>`USD ${Number(v||0).toLocaleString("es-AR",{minimumFractionDigits:2,maximumFractionDigits:2})}`;
  const f2=v=>Number(v||0).toLocaleString("es-AR",{minimumFractionDigits:2,maximumFractionDigits:2});
  const fd=d=>d?formatDate(d):"—";
  const isAer=!!op.channel?.includes("aereo");const isMar=!!op.channel?.includes("maritimo");const isB=!!op.channel?.includes("negro");
  const pkData=pkgs.map(pk=>{const q=Number(pk.quantity||1);const l=Number(pk.length_cm||0),w=Number(pk.width_cm||0),h=Number(pk.height_cm||0),gw=Number(pk.gross_weight_kg||0)*q;const vw=l&&w&&h?((l*w*h)/5000)*q:0;const cbm=l&&w&&h?((l*w*h)/1e6)*q:0;return{...pk,l,w,h,gw,vw,cbm};});
  const totGW=pkData.reduce((s,p)=>s+p.gw,0),totVW=pkData.reduce((s,p)=>s+p.vw,0),totCBM=pkData.reduce((s,p)=>s+p.cbm,0),pf=pkData.reduce((s,p)=>s+Math.max(p.gw,p.vw),0);
  const nBultos=pkgs.length>0?pkgs.reduce((s,p)=>s+Number(p.quantity||1),0):(op.total_quantity||0);
  const isEditable=!isGI&&op.channel==="aereo_blanco"&&["en_deposito_origen","en_preparacion"].includes(op.status)&&(op.consolidation_confirmed||localConfirmed)&&!inFlight&&!op.docs_confirmed_at;
  const bt=Number(op.budget_total||0);const bTax=Number(op.budget_taxes||0);const bFlete=Number(op.budget_flete||0);const bSeg=Number(op.budget_seguro||0);const shipCost=op.shipping_to_door?Number(op.shipping_cost||0):0;
  const riPagaImpuestosDirecto=op.channel==="aereo_blanco"&&client?.tax_condition==="responsable_inscripto"&&!op.ri_argencargo_collects_taxes;
  const pmtTotal=pmts.reduce((s,p)=>s+Number(p.client_amount_usd||0),0);const pmtAnticipado=Number(op.total_anticipos||0);const pmtPendiente=Math.max(0,pmtTotal-pmtAnticipado);
  const giTotalItems=items.reduce((s,it)=>s+Number(it.unit_price_usd||0)*Number(it.quantity||1),0);
  const totalAbonar=isGI?giTotalItems:(bt+pmtPendiente);const hasBudget=isGI?giTotalItems>0:bt>0;
  const totalCli=cliPmts.reduce((s,p)=>s+Number(p.amount_usd||0),0);const saldoReal=Math.max(0,totalAbonar-totalCli);
  const fobItems=giTotalItems;
  // El estimado se calcula en todas las vías, no solo en aéreo blanco: en marítimo también hace
  // falta para repartir flete e impuestos por producto (21/09/2026 — el panel COSTO POR PRODUCTO
  // de una op marítima salía vacío porque est quedaba en null). Mostrarlo como estimado sigue
  // siendo solo de aéreo blanco: en marítimo el número lo pone Argencargo.
  let est=null;try{if(!isGI&&items.length>0&&calcCtx)est=calcOpBudget(op,items,pkgs,calcCtx.tariffs,calcCtx.config,calcCtx.overrides,client,declaredItems);}catch(e){est=null;}
  // Reembalaje (22/10/2026): cartel con la plata ahorrada bien grande; se muestra en Resumen y en Bultos.
  const repackBanner=()=>{if(!repackInfo)return null;const before=Number(repackInfo.original_billable_kg||0);const after=Number(repackInfo.new_billable_kg||0);const delta=before-after;const pct=before>0?(delta/before*100):0;if(!(delta>0.01))return null;
          // Ahorro en plata: flete + recargo por sobrepeso con los bultos de antes, menos los de ahora
          // (respeta el cambio de tramo de tarifa y el mínimo de kilos). El sobrepeso se sumó el
          // 03/11/2026: AC-0356 bajó 8,5 kg pero pasó del tramo +100 kg (USD 14) al de 25-100 (USD 15)
          // y el cartel decía USD 25,78 ignorando los USD 80 de las dos cajas grandes.
          // Sin presupuesto calculable: kilos × valor por kilo.
          let ahorroUsd=null;
          try{
            const snap=Array.isArray(repackInfo.original_packages_snapshot)?repackInfo.original_packages_snapshot:null;
            if(est&&snap&&snap.length&&calcCtx){const estAntes=calcOpBudget(op,items,snap,calcCtx.tariffs,calcCtx.config,calcCtx.overrides,client,declaredItems);const d=(Number(estAntes?.flete||0)+Number(estAntes?.overweightSurcharge||0))-(Number(est.flete||0)+Number(est.overweightSurcharge||0));if(d>0.005)ahorroUsd=d;}
            if(ahorroUsd==null){const rate=Number(est?.fleteRate||0)||(Number(op.budget_flete||0)>0&&after>0?Number(op.budget_flete)/after:0);if(rate>0)ahorroUsd=delta*rate;}
          }catch{ahorroUsd=null;}
          return <div style={{marginBottom:12,padding:"11px 14px",borderRadius:14,border:"1px solid rgba(74,222,128,0.5)",background:"linear-gradient(135deg,rgba(34,197,94,0.2),rgba(34,197,94,0.05))",color:"#fff",display:"flex",gap:12,alignItems:"center",flexWrap:"wrap"}}>
            <span style={{width:38,height:38,borderRadius:11,background:"rgba(74,222,128,0.18)",border:"1px solid rgba(74,222,128,0.4)",display:"inline-flex",alignItems:"center",justifyContent:"center",color:"#4ade80",flexShrink:0}}><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M21 8 12 3 3 8v8l9 5 9-5V8Z"/><path d="m3 8 9 5 9-5"/><path d="M12 13v8"/><path d="m7.5 5.5 9 5"/></svg></span>
            <div style={{flex:"1 1 220px",minWidth:0}}>
              <p style={{margin:0,fontSize:10.5,fontWeight:900,letterSpacing:"0.1em",textTransform:"uppercase",color:"#4ade80"}}>{String(t("op.repackDone")).replace(/[.。]$/,"")}</p>
              <p style={{margin:"2px 0 0",display:"flex",alignItems:"baseline",gap:8,flexWrap:"wrap"}}><span style={{fontSize:13.5,fontWeight:800,color:"rgba(255,255,255,0.85)"}}>{t("op.repackYouSaved")}</span><span style={{fontSize:22,fontWeight:900,color:"#4ade80",letterSpacing:"-0.02em",lineHeight:1.1,fontVariantNumeric:"tabular-nums"}}>{ahorroUsd>0?`USD ${f2(ahorroUsd)}`:`${f2(delta)} kg`}</span></p>
              <p style={{margin:"3px 0 0",fontSize:12,color:"rgba(255,255,255,0.68)"}}>{ahorroUsd>0&&<><b style={{color:"#fff"}}>{t("op.repackKgLess",{kg:f2(delta)})}</b> · </>}{t("op.repackBilled")}: {f2(before)} kg → <b style={{color:"#fff"}}>{f2(after)} kg</b></p>
            </div>
            <span style={{padding:"5px 11px",borderRadius:10,background:"rgba(74,222,128,0.16)",border:"1px solid rgba(74,222,128,0.4)",fontSize:15,fontWeight:900,color:"#4ade80",fontVariantNumeric:"tabular-nums",flexShrink:0}}>−{pct.toFixed(0)}%</span>
          </div>;};
  // Lo que el cliente paga por fuera de Argencargo. Para el RI de aereo blanco son los impuestos
  // Y el desaduanaje: los abona directo al despachante, asi que no entran en el total de
  // Argencargo. Se muestra aparte para que el "estimado total de la importacion" cierre.
  const fueraDeAC=riPagaImpuestosDirecto&&est?Number(est.totalTax||0):0;
  const showEstimate=!!est&&!hasBudget&&op.channel==="aereo_blanco";
  // Costo de cada producto puesto en Argentina. Si hay presupuesto cargado y difiere del
  // estimado, se escala para que la suma cierre contra lo que el cliente realmente paga.
  const escalaCosto=hasBudget&&est&&est.totalAbonar>0&&Math.abs(est.totalAbonar-bt)>1?bt/est.totalAbonar:1;
  const costoPorProducto=costoPuestoEnArgentina(items,pkgs,est,{deliveryCost:op.delivery_cost_usd,scale:escalaCosto,repartirPor:isMar?"volumen":"peso",...(isMar?{impuestosTotal:Number(est?.totalTax||0)}:{})});
  const accion=(()=>{
    if(op.lost_in_customs_at||["operacion_cerrada","cancelada"].includes(op.status))return null;
    if(isEditable&&items.length===0)return{c:GOLD_LIGHT,t:t("opq.loadTitle"),s:t("opq.loadDesc")};
    if(isEditable&&items.length>0)return{c:GOLD_LIGHT,t:t("opq.confirmTitle"),s:t("opq.confirmDesc")};
    if(docsCerradas(op,inFlight)&&sv==="en_preparacion"&&!hasBudget)return{c:SKY,t:t("opq.quotingTitle"),s:t("opq.quotingDesc")};
    if(hasBudget&&saldoReal>0.01&&op.status!=="entregada")return{c:GOLD_LIGHT,t:`${t("opq.balanceDue")}: ${usd(saldoReal)}`,s:t("opq.payDesc")};
    if(op.status==="entregada")return{c:"#4ade80",t:t("opq.readyTitle"),s:t("opq.readyDesc")};
    if(sv==="en_transito")return{c:SKY,t:t("opq.transitTitle"),s:op.eta?`${t("opq.eta")}: ${fd(op.eta)}.`:t("opq.transitDesc")};
    if(op.status==="arribo_argentina"||op.status==="en_aduana")return{c:SKY,t:t("opq.customsTitle"),s:t("opq.customsDesc")};
    return null;})();
  const fila=(l,v,opts={})=><div style={{display:"flex",justifyContent:"space-between",gap:12,padding:"8px 0",borderBottom:opts.last?"none":"1px solid rgba(255,255,255,0.08)"}}><span style={{fontSize:13,color:opts.muted?"rgba(255,255,255,0.55)":"#fff",opacity:0.94}}>{l}</span><span style={{fontSize:13.5,fontWeight:opts.bold?800:600,color:opts.color||"#fff",fontVariantNumeric:"tabular-nums",whiteSpace:"nowrap"}}>{v}</span></div>;
  const kpi=(l,v,hot)=><div style={{flex:"1 1 120px",padding:"10px 14px",borderRadius:10,border:`1px solid ${hot?"rgba(232,208,152,0.45)":"rgba(255,255,255,0.14)"}`,background:hot?"rgba(184,149,106,0.12)":"rgba(255,255,255,0.04)"}}><p style={{...LBL,color:hot?GOLD_LIGHT:SKY}}>{l}</p><p style={{margin:"4px 0 0",fontSize:15,fontWeight:800,color:hot?GOLD_LIGHT:"#fff",fontVariantNumeric:"tabular-nums",whiteSpace:"nowrap"}}>{v}</p></div>;
  // Desglose de impuestos por producto, desplegable. Vale tanto para el estimado como para el
  // presupuesto ya confirmado: antes vivía dentro de showEstimate, así que el cliente lo veía
  // mientras era un estimado y lo perdía justo cuando Argencargo confirmaba y tenía que pagar,
  // que es cuando más quiere saber de dónde sale cada peso.
  const subImp=(x)=>Number(x.derechos||0)+Number(x.tasaE||0)+Number(x.iva||0)+Number(x.internos||0)+Number(x.gastoDoc||0);
  const desgloseImpuestos=(label,monto,td,muted)=>{
    const detItems=Array.isArray(td?.items)?td.items.filter(x=>subImp(x)>0.005):[];
    if(detItems.length===0)return fila(label,usd(monto),{muted});
    // El desaduanaje y su IVA van discriminados abajo de la tabla y NO como columna prorrateada
    // por producto: son un fijo de la operación, no dependen de la mercadería, y prorratearlos
    // escondía dos conceptos distintos en una sola cifra.
    const des=Number(td.desembolso||0);
    const ivaDes=Number(td.ivaDesembolso||0);
    const pctIvaDes=des>0.005?Math.round(ivaDes/des*1000)/10:null;
    const otros=Number(td.ivaAdic||0)+Number(td.iigg||0)+Number(td.iibb||0);
    const internos=Number(td.internos||0);
    const COLS="minmax(130px,1fr) 92px 92px 92px 96px";
    const cel={fontSize:11.5,fontVariantNumeric:"tabular-nums",whiteSpace:"nowrap",textAlign:"right"};
    const pctTxt=(n)=>`${Number(n||0).toLocaleString("es-AR",{maximumFractionDigits:1})}%`;
    const celda=(monto,pct)=><span style={{...cel,color:"rgba(255,255,255,0.75)"}}>{usd(monto)}{pct!=null&&<span style={{display:"block",fontSize:9.5,color:"rgba(255,255,255,0.35)"}}>{pctTxt(pct)}</span>}</span>;
    const pie=(l,v)=><div style={{display:"flex",justifyContent:"space-between",gap:12,padding:"7px 0 0",fontSize:11.5,color:"rgba(255,255,255,0.72)"}}><span>{l}</span><span style={{fontVariantNumeric:"tabular-nums"}}>{usd(v)}</span></div>;
    return <div style={{borderBottom:"1px solid rgba(255,255,255,0.08)"}}>
      <button onClick={()=>setImpOpen(x=>!x)} style={{display:"flex",justifyContent:"space-between",alignItems:"center",gap:12,width:"100%",padding:"8px 0",background:"none",border:"none",cursor:"pointer",textAlign:"left",font:"inherit"}}>
        <span style={{fontSize:13,color:muted?"rgba(255,255,255,0.55)":"#fff",opacity:0.94,display:"inline-flex",alignItems:"center",gap:7}}>
          {label}{td?.confirmado&&<span style={{fontSize:9.5,fontWeight:800,padding:"2px 8px",borderRadius:999,background:"rgba(34,197,94,0.14)",color:"#4ade80",border:"1px solid rgba(34,197,94,0.35)",letterSpacing:"0.04em"}}>✓ {t("imp.dsiConfirmed")}</span>}<span style={{fontSize:9,color:GOLD_LIGHT}}>{impOpen?"▲":"▼"}</span>
        </span>
        <span style={{fontSize:13.5,fontWeight:600,color:"#fff",fontVariantNumeric:"tabular-nums",whiteSpace:"nowrap"}}>{usd(monto)}</span>
      </button>
      {impOpen&&<div style={{margin:"0 0 12px",padding:"10px 12px",borderRadius:10,background:"rgba(0,0,0,0.22)",border:HAIR,overflowX:"auto"}}>
        <div style={{display:"grid",gridTemplateColumns:COLS,gap:8,padding:"0 0 6px",borderBottom:"1px solid rgba(255,255,255,0.09)"}}>
          <span style={{...LBL,fontSize:9}}>{t("imp.colProduct")}</span>
          <span style={{...LBL,fontSize:9,textAlign:"right"}}>{t("imp.colDuties")}</span>
          <span style={{...LBL,fontSize:9,textAlign:"right"}}>{t("imp.colStat")}</span>
          <span style={{...LBL,fontSize:9,textAlign:"right"}}>{t("imp.colIva")}</span>
          <span style={{...LBL,fontSize:9,textAlign:"right"}}>{t("imp.colSubtotal")}</span>
        </div>
        {detItems.map((x,j)=><div key={j} style={{display:"grid",gridTemplateColumns:COLS,gap:8,alignItems:"baseline",padding:"7px 0",borderBottom:j<detItems.length-1?"1px solid rgba(255,255,255,0.045)":"none"}}>
          <span style={{fontSize:12,color:"rgba(255,255,255,0.8)",overflow:"hidden",textOverflow:"ellipsis"}}>{x.description||`${t("imp.colProduct")} ${j+1}`}{Number(x.internos||0)>0.005&&<span style={{display:"block",marginTop:2,fontSize:10.5,fontWeight:700,color:"#fbbf24",whiteSpace:"nowrap"}}>+ {t("internos.title")} {usd(x.internos)}</span>}</span>
          {celda(x.derechos,td.confirmado?null:x.drPct)}
          {celda(x.tasaE,td.confirmado?null:x.tePct)}
          {celda(x.iva,td.confirmado?null:x.ivaPct)}
          <span style={{...cel,fontWeight:700,color:"#fff"}}>{usd(Number(x.derechos||0)+Number(x.tasaE||0)+Number(x.iva||0))}</span>
        </div>)}
        {td.confirmado&&<p style={{margin:"8px 0 0",fontSize:11,color:"#4ade80"}}>✓ {t("imp.confirmedNote")}</p>}
        {!td.confirmado&&Number(td.franquicia||0)>0&&<p style={{margin:"8px 0 0",fontSize:11,color:"#4ade80"}}>✓ {t("imp.franchiseNote").replace("{n}",usd(td.franquicia))}</p>}
        {des>0.005&&pie(t("op.customsClearance"),des)}
        {ivaDes>0.005&&pie(pctIvaDes!=null?`${t("op.customsClearanceIva")} (${String(pctIvaDes).replace(".",",")}%)`:t("op.customsClearanceIva"),ivaDes)}
        {internos>0.005&&pie(<>{t("internos.title")}<QueEs titulo={t("internos.title")}>{t("internos.que")}</QueEs></>,internos)}
        {otros>0.005&&pie(t("op.otherTaxes"),otros)}
        <div style={{display:"flex",justifyContent:"space-between",gap:12,marginTop:8,paddingTop:8,borderTop:"1px solid rgba(255,255,255,0.14)"}}>
          <span style={{fontSize:11.5,fontWeight:800,color:"#fff"}}>{t("common.total")}</span>
          <span style={{...cel,fontWeight:800,color:GOLD_LIGHT}}>{usd(monto)}</span>
        </div>
      </div>}
    </div>;
  };
  // Qué detalle usar con el presupuesto ya confirmado: el que guardó el admin (es el que se
  // cobró de verdad) y, si esa op es vieja y no lo tiene, el recalculado escalado para que sume
  // exactamente los impuestos presupuestados.
  const tdConfirmado=(()=>{
    if(!(bTax>0))return null;
    for(const e of [op.budget_tax_detail,est?.taxDetail]){
      if(!e||!Array.isArray(e.items)||!e.items.length)continue;
      const suma=Number(e.derechos||0)+Number(e.tasaE||0)+Number(e.iva||0)+Number(e.internos||0)+Number(e.ivaAdic||0)+Number(e.iigg||0)+Number(e.iibb||0)+Number(e.desembolso||0)+Number(e.ivaDesembolso||0);
      if(!(suma>0))continue;
      const k=bTax/suma;
      // Cuando Bautista fija el presupuesto a mano (bonifica impuestos, por ejemplo), el detalle
      // guardado se queda con la cuenta automática y no explica lo que se cobró: hay ops con
      // 1.740 de desglose contra 0,02 cobrados. Ahí no se muestra desglose, porque no existe.
      // Una diferencia chica sí se escala: son redondeos.
      if(Math.abs(k-1)>0.02)continue;
      if(Math.abs(k-1)<0.0005)return e;
      const esc=(v)=>Number(v||0)*k;
      return {...e,derechos:esc(e.derechos),tasaE:esc(e.tasaE),iva:esc(e.iva),internos:esc(e.internos),ivaAdic:esc(e.ivaAdic),iigg:esc(e.iigg),iibb:esc(e.iibb),desembolso:esc(e.desembolso),ivaDesembolso:esc(e.ivaDesembolso),
        items:e.items.map(x=>({...x,derechos:esc(x.derechos),tasaE:esc(x.tasaE),iva:esc(x.iva),...(x.internos?{internos:esc(x.internos)}:{}),gastoDoc:esc(x.gastoDoc)}))};
    }
    return null;
  })();
  const saldoKpi=(()=>{if(op.lost_in_customs_at)return "USD 0,00";if(!hasBudget)return "Pendiente";return usd(saldoReal);})();
  return <div>
    <button onClick={onBack} style={{fontSize:12,color:"rgba(255,255,255,0.6)",background:"rgba(255,255,255,0.05)",border:HAIR,cursor:"pointer",fontWeight:700,marginBottom:16,padding:"7px 13px",borderRadius:9,letterSpacing:"0.04em"}}>← Volver</button>

    {/* Cabecera: código, estado, nombre, progreso y qué hacer ahora */}
    <div style={PANEL}>
      <div style={{display:"flex",alignItems:"center",gap:12,flexWrap:"wrap"}}>
        <span style={{fontSize:20,fontWeight:800,color:"#fff",fontFamily:"'JetBrains Mono','SF Mono',monospace",letterSpacing:"0.05em"}}>{op.operation_code}</span>
        {isGI&&<span className="ac-gi-pulse" style={{fontSize:10.5,fontWeight:800,padding:"5px 12px",borderRadius:8,background:GOLD_GRADIENT,color:"#0A1628",letterSpacing:"0.12em",textTransform:"uppercase",border:`1px solid ${GOLD_DEEP}`}}>{t("op.gi")}</span>}
        {(()=>{const active=!["operacion_cerrada","cancelada"].includes(op.status)&&!op.lost_in_customs_at;const color=op.lost_in_customs_at?"#f87171":st.c;return <span style={{fontSize:10.5,fontWeight:800,letterSpacing:"0.08em",textTransform:"uppercase",padding:"5px 12px",borderRadius:999,color,border:`1px solid ${color}66`,background:`${color}1f`,display:"inline-flex",alignItems:"center",gap:7}}>{active&&<span className="ac-live-dot" style={{width:6,height:6,borderRadius:"50%",background:color,display:"inline-block"}}/>}{op.lost_in_customs_at?t(esExtravio(op)?"ol.lostCourier":"ol.heldCustoms"):stLabelOf(op,t,client,vuelo)}</span>;})()}
        <span style={{marginLeft:"auto",fontSize:12,color:"rgba(255,255,255,0.6)",fontWeight:600}}>{banderaOrigen(op.origin)} {t("origin."+(op.origin||"china").toLowerCase())||op.origin||"China"}{op.channel?<> · {t("channel."+op.channel)}</>:null}{op.eta?<> · <span style={{color:SKY}}>{["entregada","operacion_cerrada"].includes(op.status)?t("op.arrived"):"ETA"} {fd(op.eta)}</span></>:null}</span>
      </div>
      <h2 style={{fontSize:19,fontWeight:700,color:op.description?"#fff":"rgba(255,255,255,0.4)",margin:"12px 0 4px",fontStyle:op.description?"normal":"italic"}}>{op.description||(items.length?items.map(i=>i.description).filter(Boolean).slice(0,3).join(", "):t("op.noGoods"))}</h2>
      <OpProgress status={sv} isAereo={isAer} isGI={isGI} channel={op.channel} hasItems={items.length>0} lostInCustoms={!!op.lost_in_customs_at} docsConfirmed={docsCerradas(op,inFlight)}/>
      {op.lost_in_customs_at&&<div style={{marginBottom:6,padding:"12px 16px",background:"rgba(248,113,113,0.08)",border:"1.5px solid rgba(248,113,113,0.4)",borderRadius:12}}>
        <p style={{fontSize:12,fontWeight:800,color:"#fca5a5",margin:0,letterSpacing:"0.05em",textTransform:"uppercase"}}>{t(esExtravio(op)?"op.lostCourierTitle":"op.heldTitle")}</p>
        <p style={{fontSize:12.5,color:"rgba(255,255,255,0.75)",margin:"4px 0 0",lineHeight:1.5}}>{t(esExtravio(op)?"op.lostCourierDesc":"op.heldDesc")}</p>
      </div>}
      {accion&&<div style={{padding:"14px 18px",borderRadius:12,border:`1px solid ${accion.c}66`,background:`${accion.c}14`,display:"flex",alignItems:"center",gap:14,flexWrap:"wrap"}}>
        <span style={{width:10,height:10,borderRadius:"50%",background:accion.c,boxShadow:`0 0 12px ${accion.c}`,flexShrink:0}}/>
        <div style={{flex:1,minWidth:220}}><p style={{margin:0,fontSize:14.5,fontWeight:800,color:accion.c}}>{accion.t}</p><p style={{margin:"3px 0 0",fontSize:12.5,color:"rgba(255,255,255,0.75)",lineHeight:1.5}}>{accion.s}</p></div>
      </div>}
    </div>

    {/* Solapas */}
    {!loading&&(()=>{const def=isEditable?"merc":"resumen";const tabCur=tabDet||def;
      // Legajo (22/10/2026): solo aéreo courier, solo RI; automático con entrega directa que paga los impuestos.
      const verLegajo=legajoVisible(op,client);
      const tabs=[["resumen",t("op.tabResumen")],["merc",t("imports.product")],["bultos",`${t("op.tabBultos")}${pkgs.length?` · ${pkgs.length}`:""}`],["seg",t("op.tabSeg")],...(!isGI&&items.length>0?[["costos",t("op.costPerProduct")]]:[]),...(verLegajo?[["legajo",t("leg.tab")]]:[])];
      // Asignar mercadería a bultos se puede en cualquier etapa: no cambia valores, solo el reparto del costo.
      const canAsig=!isGI&&op.channel==="aereo_blanco"&&items.length>1&&pkgs.length>0;
      const toggleAsig=async(it,pkId)=>{const orig=Array.isArray(it.package_ids)?it.package_ids:[];const vivos=new Set(pkgs.map(p=>p.id));const cur=orig.filter(x=>vivos.has(x));const next=cur.includes(pkId)?cur.filter(x=>x!==pkId):[...cur,pkId];
        setItems(p=>p.map(x=>x.id===it.id?{...x,package_ids:next.length?next:null}:x));
        try{const r=await fetch("/api/portal/asignar-bulto",{method:"POST",headers:{"Content-Type":"application/json",Authorization:`Bearer ${await ensureFreshToken(token)}`},body:JSON.stringify({item_id:it.id,package_ids:next,client_id:client?.id})});if(!r.ok)throw new Error("x");}
        catch(e){toast(t("op.assignError"),"error");setItems(p=>p.map(x=>x.id===it.id?{...x,package_ids:orig.length?orig:null}:x));}};
      return <>
      <div style={{display:"flex",justifyContent:"center",marginBottom:14}}><div style={{display:"flex",gap:6,padding:5,borderRadius:13,background:"rgba(0,0,0,0.32)",border:"1px solid rgba(255,255,255,0.1)",flexWrap:"wrap",justifyContent:"center"}}>
        {tabs.map(([k,l])=><button key={k} onClick={()=>setTabDet(k)} style={{padding:"10px 18px",fontSize:12,fontWeight:900,letterSpacing:"0.09em",textTransform:"uppercase",borderRadius:10,cursor:"pointer",border:"none",background:tabCur===k?"rgba(255,255,255,0.1)":"transparent",color:tabCur===k?"#fff":"rgba(255,255,255,0.5)",boxShadow:tabCur===k?"inset 0 0 0 1px rgba(255,255,255,0.14)":"none"}}>{l}</button>)}
      </div></div>

      {tabCur==="legajo"&&<LegajoPortal opId={op.id} token={token} t={t}/>}
      {/* RESUMEN */}
      {tabCur==="resumen"&&<div style={PANEL}>
        <h3 style={{...H3,marginBottom:14}}>Resumen</h3>
        {repackBanner()}
        <div style={{display:"flex",gap:9,flexWrap:"wrap"}}>
          {kpi(t("ol.import"),op.operation_code)}
          {isGI?<>{kpi("Productos",String(items.length))}{kpi(t("op.totalLanded"),usd(giTotalItems),true)}</>
          :<>{kpi("Bultos",String(nBultos||"—"))}{isAer?<>{kpi("Peso bruto",totGW?`${f2(totGW)} kg`:"—")}{kpi("Peso facturable",pf?`${f2(pf)} kg`:"—",true)}</>:kpi("Volumen",totCBM?`${totCBM.toFixed(3)} m³`:"—",true)}{kpi(t("merc.fobGoods"),fobItems>0?usd(fobItems):"—")}</>}
        </div>
        {(hasBudget||showEstimate)?<div style={{marginTop:22,paddingTop:18,borderTop:HAIR}}>
          <div style={{display:"flex",alignItems:"center",gap:10,flexWrap:"wrap",marginBottom:6}}>
            <p style={LBL}>{hasBudget?(isGI?t("op.priceLanded"):"Presupuesto"):"Costo estimado"}</p>
            {showEstimate&&<span title={t("imp.estimateTitle")} style={{fontSize:10,fontWeight:800,letterSpacing:"0.08em",textTransform:"uppercase",padding:"3px 9px",borderRadius:999,color:"#fbbf24",background:"rgba(251,191,36,0.14)",border:"1px solid rgba(251,191,36,0.45)"}}>Estimado · lo confirma Argencargo</span>}{hasBudget&&!isGI&&<span title={t("imp.confirmedTitle")} style={{fontSize:10,fontWeight:800,letterSpacing:"0.08em",textTransform:"uppercase",padding:"3px 9px",borderRadius:999,color:"#4ade80",background:"rgba(74,222,128,0.12)",border:"1px solid rgba(74,222,128,0.45)"}}>{t(saldoReal<=0.01&&totalCli>0.005?"imp.confirmedPaid":"imp.confirmed")}</span>}
            <span style={{flex:1}}/>
          </div>
          {isGI&&hasBudget&&<div>{items.map((it,i)=>{const qty=Number(it.quantity||0);const unit=Number(it.unit_price_usd||0);return <div key={it.id||i}>{fila(<>{it.description} <span style={{color:"rgba(255,255,255,0.5)"}}>× {qty} · {usd(unit)} c/u</span></>,usd(qty*unit),{last:i===items.length-1})}</div>;})}</div>}
          {!isGI&&hasBudget&&<div>
            {!isB&&bTax>0&&desgloseImpuestos(riPagaImpuestosDirecto?t("op.taxesToAirline"):t("imports.taxes"),bTax,tdConfirmado,riPagaImpuestosDirecto)}
            {(isB?(bt-shipCost):bFlete)>0&&fila(isB?t("op.integralService"):t("imports.freight"),usd(isB?(bt-shipCost):bFlete))}
            {!isB&&bSeg>0&&fila(t("op.cargoInsurance"),usd(bSeg))}
            {!isB&&isAer&&Number(op.budget_surcharge||0)>0&&fila(t("op.overweight"),usd(op.budget_surcharge))}
            {shipCost>0&&fila(t("op.homeDelivery"),usd(shipCost))}
            {pmtTotal>0&&fila(`Gestión de pagos${pmtAnticipado>0?` (cobrado ${usd(pmtAnticipado)} de ${usd(pmtTotal)})`:""}`,usd(pmtPendiente),{color:pmtPendiente>0?"#fb923c":"#4ade80"})}
          </div>}
          {showEstimate&&(()=>{const td=est.taxDetail||{};const bat=Number(est.battExtra||0);const itx=Number(est.itemsExtra||0);
            // Impuestos y gasto documental en una sola fila, con el desglose por producto adentro:
            // antes el desaduanaje iba en una fila aparte Y se repetía adentro del desglose.
            const impYGastos=Number(td.derechos||0)+Number(td.tasaE||0)+Number(td.iva||0)+Number(td.internos||0)+Number(td.ivaAdic||0)+Number(td.iigg||0)+Number(td.iibb||0)+Number(td.desembolso||0)+Number(td.ivaDesembolso||0);
            const rows=[
              [t("op.airFreight"),Number(est.flete||0)-bat-itx,{}],
              [t("op.batterySurcharge"),bat,{}],
              [t("op.itemsSurcharge"),itx,{}],
              [t("op.overweight"),Number(est.overweightSurcharge||0),{}],
              [t("op.cargoInsurance"),Number(est.seguro||0),{}],
              [riPagaImpuestosDirecto?t("op.taxesAndFeesDirect"):t("op.taxesAndFees"),impYGastos,{imp:true,muted:riPagaImpuestosDirecto}],
            ].filter(([l,v,o])=>o.imp||Number(v||0)>0.005);
            return <div>{rows.map(([l,v,o],k)=><div key={k}>
              {o.imp?desgloseImpuestos(l,v,td,o.muted):fila(l,usd(v),{muted:o.muted})}
            </div>)}</div>;})()}
          {(()=>{const tot=hasBudget?totalAbonar:Number(est?.totalAbonar||0);
            const label=hasBudget?(cliPmts.length===0?(pmtAnticipado>0?"Saldo a abonar":"A abonar a Argencargo"):"Total a abonar"):"Estimado a abonar a Argencargo";
            // Cuando el cliente paga impuestos por fuera (RI), el total de Argencargo NO es lo
            // que le cuesta la importacion: se muestran los dos numeros separados.
            // El dorado va en el TOTAL DE LA IMPORTACION, no en lo que se le paga a Argencargo:
            // al cliente le importa cuanto le sale la importacion completa. Cuando no hay nada
            // por fuera los dos numeros son el mismo y queda una sola barra dorada.
            const totalImpo=tot+fueraDeAC;
            const aparte=fueraDeAC>0.005;
            const barraDorada=(etiqueta,monto,nota)=><div style={{display:"flex",justifyContent:"space-between",alignItems:"center",gap:12,flexWrap:"wrap",marginTop:aparte?8:12,padding:"14px 18px",borderRadius:12,background:GOLD_GRADIENT,boxShadow:GOLD_GLOW}}>
              <span style={{minWidth:0}}>
                <span style={{display:"block",fontSize:11.5,fontWeight:900,color:"#0A1628",textTransform:"uppercase",letterSpacing:"0.1em"}}>{etiqueta}</span>
                {nota&&<span style={{display:"block",fontSize:11,color:"rgba(10,22,40,0.66)",marginTop:3,lineHeight:1.45,fontWeight:600}}>{nota}</span>}
              </span>
              <span style={{fontSize:24,fontWeight:900,color:"#0A1628",fontVariantNumeric:"tabular-nums",whiteSpace:"nowrap"}}>{usd(monto)}</span>
            </div>;
            if(!aparte)return barraDorada(label,tot,null);
            return <>
              <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",gap:12,flexWrap:"wrap",marginTop:12,padding:"13px 18px",borderRadius:12,background:"rgba(140,200,245,0.09)",border:"1px solid rgba(140,200,245,0.32)"}}>
                <span style={{fontSize:11.5,fontWeight:900,color:SKY,textTransform:"uppercase",letterSpacing:"0.1em"}}>{label}</span>
                <span style={{fontSize:21,fontWeight:900,color:SKY,fontVariantNumeric:"tabular-nums",whiteSpace:"nowrap"}}>{usd(tot)}</span>
              </div>
              {barraDorada(t(hasBudget?"imp.totalImport":"imp.totalImportEst"),totalImpo,t("imp.totalImportNote"))}
            </>;})()}
          {/* Cerrada a cuenta corriente (11/10/2026): lo que faltaba de ESTA importación pasó a la cuenta. */}
          {hasBudget&&ccMov&&(()=>{const cred=Number(op.credit_applied_usd||0);const disc=Number(op.discount_applied_usd||0);const propio=Math.max(0,Math.round((totalAbonar-totalCli-cred-disc)*100)/100);return <div style={{marginTop:12}}>
            {totalCli>0.005&&fila("Pagado",usd(totalCli),{color:"#4ade80"})}
            {cred>0.005&&fila(t("op.creditUsed"),usd(cred),{color:"#4ade80"})}
            {fila(t("op.ccMoved"),usd(propio),{bold:true,color:SKY,last:true})}
          </div>;})()}
          {hasBudget&&!ccMov&&cliPmts.length>0&&<div style={{marginTop:12}}>
            {/* Pagó todo (o un poquito de más): una sola fila con lo que pagó, sin "USD 0,00" (22/10/2026). */}
            {saldoReal>0.01?<>{fila("Pagado",usd(totalCli),{color:"#4ade80"})}{fila("Saldo pendiente",usd(saldoReal),{bold:true,color:GOLD_LIGHT,last:true})}</>
              :fila(<>✓ {t("op.fullyPaid")}</>,usd(totalCli),{bold:true,color:"#4ade80",last:true})}
            <div style={{height:7,background:"rgba(255,255,255,0.08)",borderRadius:999,overflow:"hidden",margin:"8px 0 12px"}}><div style={{width:`${totalAbonar>0?Math.min(100,(totalCli/totalAbonar)*100):0}%`,height:"100%",background:saldoReal<=0.01?"#4ade80":GOLD_LIGHT}}/></div>
            <p style={{...LBL,marginBottom:6}}>Pagos realizados</p>
            {cliPmts.map((p,i)=><div key={p.id} style={{display:"flex",justifyContent:"space-between",gap:10,padding:"7px 0",borderTop:i?"1px solid rgba(255,255,255,0.08)":"none",fontSize:12.5,flexWrap:"wrap"}}><span style={{color:"#fff"}}>{new Date(p.payment_date+"T12:00:00").toLocaleDateString("es-AR",{day:"2-digit",month:"short",year:"numeric"})} · <span style={{textTransform:"capitalize",color:"rgba(255,255,255,0.7)"}}>{p.payment_method}</span>{notaCliente(p.notes)?<span style={{color:"rgba(255,255,255,0.5)"}}> · {notaCliente(p.notes)}</span>:null}</span><span style={{fontWeight:700,color:"#4ade80",fontVariantNumeric:"tabular-nums"}}>{usd(p.amount_usd)}</span></div>)}
          </div>}
        </div>:<p style={{marginTop:18,fontSize:13,color:"rgba(255,255,255,0.55)",lineHeight:1.5}}>{items.length===0?t("op.estWhenLoaded"):t("op.budgetPending")}</p>}
      </div>}

      {/* MERCADERÍA */}
      {tabCur==="merc"&&<div style={PANEL}>
        <h3 style={{...H3,marginBottom:14}}>{t("imports.product")}</h3>
        {isEditable
          ?<>
            <MercaderiaEditor key={op.id} op={op} pkgs={pkgs} items={items} token={token} client={client} onSaved={loadAll}/>
            {/* Deshacer la importación (18/10/2026): mientras no hay mercadería ni presupuesto, el
                cliente puede desarmarla y los bultos vuelven a su depósito (se equivocó al armarla).
                El presupuesto "auto" (flete estimado por peso) no cuenta como presupuesto (03/11/2026). */}
            {items.length===0&&(!hasBudget||op.budget_mode==="auto")&&<div style={{marginTop:18,paddingTop:14,borderTop:HAIR,display:"flex",alignItems:"center",justifyContent:"space-between",gap:12,flexWrap:"wrap"}}>
              <p style={{margin:0,fontSize:12.5,color:"rgba(255,255,255,0.55)",lineHeight:1.5,flex:"1 1 260px"}}>{t("op.undoImportDesc")}</p>
              <button disabled={deshaciendo} onClick={deshacerImportacion} style={{padding:"9px 14px",fontSize:12.5,fontWeight:700,borderRadius:9,border:"1px solid rgba(248,113,113,0.45)",background:"rgba(248,113,113,0.08)",color:"#fca5a5",cursor:deshaciendo?"wait":"pointer",whiteSpace:"nowrap"}}>{deshaciendo?"…":t("op.undoImport")}</button>
            </div>}
          </>
          :<>{op.docs_confirmed_at&&!isGI&&op.channel==="aereo_blanco"&&["en_deposito_origen","en_preparacion"].includes(sv)&&<p style={{margin:"0 0 12px",padding:"10px 14px",borderRadius:10,border:"1px solid rgba(74,222,128,0.4)",background:"rgba(74,222,128,0.08)",fontSize:12.5,color:"#fff",lineHeight:1.5}}><b style={{color:"#4ade80"}}>{t("op.goodsConfirmed")}</b> el {formatDate(op.docs_confirmed_at)}. Si necesitás cambiar algo, escribinos por WhatsApp y la destrabamos.</p>}
          {items.length===0&&<p style={{fontSize:13,color:"rgba(255,255,255,0.55)",margin:0}}>{t("op.noGoodsYet")}</p>}
          {items.length>0&&!muestraAduana&&<div style={{overflowX:"auto",borderRadius:12,border:HAIR,background:"rgba(255,255,255,0.04)"}}><table style={{width:"100%",borderCollapse:"collapse",fontSize:12.5,minWidth:520}}>
            <thead><tr>{["Producto","Cant.","USD c/u","FOB","NCM",...(isGI?[]:["Derechos","Tasa est.","IVA"])].map((h,i)=><th key={i} style={{textAlign:i?"right":"left",padding:"8px 10px",fontSize:10,fontWeight:700,letterSpacing:"0.08em",textTransform:"uppercase",color:SKY,borderBottom:"1px solid rgba(255,255,255,0.18)",whiteSpace:"nowrap"}}>{h}</th>)}</tr></thead>
            <tbody>{items.map((it,i)=>{const qty=Number(it.quantity||1);const fob=Number(it.unit_price_usd||0)*qty;const last=i===items.length-1;const td=(c,ci,hot)=><td key={ci} style={{textAlign:ci?"right":"left",padding:"9px 10px",color:hot?GOLD_LIGHT:"#fff",fontWeight:hot?800:ci?500:600,borderBottom:last?"none":"1px solid rgba(255,255,255,0.1)",fontVariantNumeric:"tabular-nums",whiteSpace:ci?"nowrap":"normal"}}>{c}</td>;
              return <tr key={it.id||i}>{[it.description||"—",String(qty),usd(it.unit_price_usd),usd(fob),it.ncm_code&&it.ncm_code!=="MANUAL"?it.ncm_code:(it.import_duty_rate!=null?"Estimado":"—"),...(isGI?[]:[`${it.import_duty_rate??0}%`,`${it.statistics_rate??0}%`,`${it.iva_rate??21}%`])].map((c,ci)=>td(c,ci,ci===4&&it.ncm_code))}</tr>;})}</tbody>
          </table></div>}
          {items.length>0&&!muestraAduana&&<div style={{display:"inline-flex",alignItems:"center",gap:14,marginTop:12,padding:"8px 16px",borderRadius:10,border:"1px solid rgba(232,208,152,0.35)",background:"rgba(184,149,106,0.1)"}}><span style={{fontSize:12,fontWeight:800,color:"#fff",letterSpacing:"0.08em",textTransform:"uppercase"}}>{t("merc.fobGoods")}</span><span style={{fontSize:20,fontWeight:800,color:GOLD_LIGHT,fontVariantNumeric:"tabular-nums"}}>{usd(fobItems)}</span></div>}
          {!isGI&&op.channel==="aereo_blanco"&&!["entregada","operacion_cerrada","cancelada"].includes(op.status)&&<BateriasAviso key={`bat-${op.id}-${String(op.has_battery)}`} op={op} token={token} onSaved={loadAll} fotos={fotosBateria}/>}
          </>}
        {muestraAduana&&(()=>{const declTotal=declaredItems.reduce((s,d)=>s+Number(d.quantity||0)*Number(d.unit_price_declared_usd||0),0);
          return <div style={{marginTop:isEditable?18:0}}>
            <p style={{...LBL,marginBottom:8}}>{t("op.customsDecl")}</p>
            <div style={{overflowX:"auto",borderRadius:12,border:HAIR,background:"rgba(255,255,255,0.04)"}}><table style={{width:"100%",borderCollapse:"collapse",fontSize:12.5,minWidth:480}}>
              <thead><tr>{["Producto","HS","Cant.","Unit.","Subtotal"].map((h,i)=><th key={i} style={{textAlign:i>1?"right":"left",padding:"8px 10px",fontSize:10,fontWeight:700,letterSpacing:"0.08em",textTransform:"uppercase",color:SKY,borderBottom:"1px solid rgba(255,255,255,0.18)",whiteSpace:"nowrap"}}>{h}</th>)}</tr></thead>
              <tbody>{declaredItems.map((d,i)=>{const sub=Number(d.quantity||0)*Number(d.unit_price_declared_usd||0);const bb="1px solid rgba(255,255,255,0.1)";return <tr key={i}><td style={{padding:"9px 10px",color:"#fff",borderBottom:bb}}>{d.description||"—"}</td><td style={{padding:"9px 10px",fontFamily:"monospace",color:GOLD_LIGHT,borderBottom:bb}}>{d.hs_code||"—"}</td><td style={{padding:"9px 10px",textAlign:"right",color:"#fff",borderBottom:bb}}>{Number(d.quantity||0)}</td><td style={{padding:"9px 10px",textAlign:"right",color:"#fff",borderBottom:bb}}>{usd(d.unit_price_declared_usd)}</td><td style={{padding:"9px 10px",textAlign:"right",fontWeight:700,color:"#fff",borderBottom:bb}}>{usd(sub)}</td></tr>;})}
                <tr><td colSpan={4} style={{padding:"10px",fontSize:11.5,fontWeight:800,color:"#fff",letterSpacing:"0.06em"}}>TOTAL DECLARADO</td><td style={{padding:"10px",textAlign:"right",fontWeight:800,color:GOLD_LIGHT}}>{usd(declTotal)}</td></tr>
              </tbody></table></div>
          </div>;})()}
        {Array.isArray(op.items_backup_json)&&op.items_backup_json.length>0&&!isGI&&op.channel!=="aereo_blanco"&&<details style={{marginTop:12,padding:"8px 12px",borderRadius:10,border:HAIR,background:"rgba(255,255,255,0.03)"}}>
          <summary style={{cursor:"pointer",fontSize:12,fontWeight:700,color:"rgba(255,255,255,0.7)"}}>Ver detalle original ({op.items_backup_json.length} productos antes de agrupar)</summary>
          <p style={{fontSize:11.5,color:"rgba(255,255,255,0.6)",margin:"8px 0 8px",lineHeight:1.5}}>{t("op.customsDeclDesc")}</p>
          {op.items_backup_json.map((it,i)=><div key={i} style={{display:"flex",justifyContent:"space-between",gap:10,padding:"5px 0",fontSize:12,color:"rgba(255,255,255,0.8)",borderTop:"1px solid rgba(255,255,255,0.06)"}}><span>{it.description} <span style={{color:"rgba(255,255,255,0.45)"}}>× {Number(it.quantity||0)}</span></span><span style={{fontVariantNumeric:"tabular-nums"}}>{usd(Number(it.quantity||0)*Number(it.unit_price_usd||0))}</span></div>)}
        </details>}
      </div>}

      {/* BULTOS */}
      {tabCur==="bultos"&&<div style={PANEL}>
        <h3 style={{...H3,marginBottom:6}}>Bultos</h3>
        {canAsig&&<p style={{fontSize:12.5,color:"rgba(255,255,255,0.62)",margin:"0 0 14px",lineHeight:1.5}}>{t("op.pkgAssignDesc")}</p>}
        {!canAsig&&<div style={{marginBottom:12}}/>}
        {pkgs.length===0&&<p style={{fontSize:13,color:"rgba(255,255,255,0.5)",margin:0}}>{t("op.noPkgsYet")}</p>}
        {/* Reembalaje (del agente o al despachar el vuelo): solo se muestra si bajó el peso facturable. */}
        {repackBanner()}
        {pkgs.length>0&&<>
          <div className="op-pk-head" style={{display:"grid",gridTemplateColumns:"96px minmax(0,1fr) 130px 104px 104px 90px 112px",gap:10,padding:"0 12px 8px"}}>{["Bulto","Tracking","Medidas","Peso bruto",t("dep.volumetric"),"m³","Escaneo"].map((h,i)=><p key={i} style={{...LBL,textAlign:i>=2?"center":"left"}}>{h}</p>)}</div>
          {pkData.map((p,i)=>{const hot=p.vw>p.gw;const enEste=items.filter(it=>Array.isArray(it.package_ids)&&it.package_ids.includes(p.id));
            return <div key={p.id} style={{marginBottom:8,borderRadius:11,border:HAIR,background:"rgba(255,255,255,0.04)"}}>
              <div className="op-pk-row" style={{display:"grid",gridTemplateColumns:"96px minmax(0,1fr) 130px 104px 104px 90px 112px",gap:10,alignItems:"center",padding:"11px 12px"}}>
                <span style={{fontSize:13,fontWeight:800,color:"#fff",whiteSpace:"nowrap"}}>Bulto {i+1}{Number(p.quantity)>1?<span style={{color:"rgba(255,255,255,0.5)",fontWeight:600}}> ×{p.quantity}</span>:null}</span>
                <span className="op-pk-track" style={{display:"flex",alignItems:"center",gap:6,minWidth:0}}><span style={{fontFamily:"'JetBrains Mono','SF Mono',monospace",fontSize:12,color:"rgba(255,255,255,0.8)",overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap"}} title={p.national_tracking||""}>{p.national_tracking||"—"}</span>{p.national_tracking&&<button onClick={()=>{navigator.clipboard?.writeText(p.national_tracking);toast("Tracking copiado","success");}} title="Copiar" style={{height:22,padding:"0 7px",fontSize:10,fontWeight:700,borderRadius:5,border:HAIR,background:"rgba(255,255,255,0.06)",color:SKY,cursor:"pointer",flexShrink:0}}>copiar</button>}</span>
                <span style={{fontSize:12.5,color:"#fff",textAlign:"center",fontVariantNumeric:"tabular-nums",whiteSpace:"nowrap"}}>{p.l&&p.w&&p.h?`${p.l}×${p.w}×${p.h} cm`:"—"}</span>
                <span style={{fontSize:13,fontWeight:700,color:!hot&&p.gw>0?GOLD_LIGHT:"#fff",textAlign:"center",fontVariantNumeric:"tabular-nums",whiteSpace:"nowrap"}}>{p.gw>0?`${f2(p.gw)} kg`:"—"}</span>
                <span style={{fontSize:13,fontWeight:700,color:hot?GOLD_LIGHT:"#fff",textAlign:"center",fontVariantNumeric:"tabular-nums",whiteSpace:"nowrap"}}>{p.vw>0?`${f2(p.vw)} kg`:"—"}</span>
                <span style={{fontSize:12.5,color:"#fff",textAlign:"center",fontVariantNumeric:"tabular-nums"}}>{p.cbm>0?p.cbm.toFixed(3):"—"}</span>
                <span style={{textAlign:"center"}}>{p.photo_url?<button onClick={()=>setLightboxPhoto({urls:fotosBulto(p),i:0,n:i+1,trk:p.national_tracking})} style={{padding:"6px 12px",fontSize:11.5,fontWeight:700,borderRadius:8,border:"1px solid rgba(140,200,245,0.6)",background:"rgba(140,200,245,0.14)",color:SKY,cursor:"pointer",whiteSpace:"nowrap"}}>{t("dep.viewScan")}</button>:<span style={{fontSize:11,color:"rgba(255,255,255,0.35)"}}>{t(fotoCaducada(p)||op?.status==="operacion_cerrada"?"dep.photoExpired":"dep.noPhoto")}</span>}</span>
              </div>
              {canAsig&&(()=>{const open=pkOpenDet===p.id;const label=enEste.length===0?t("op.variousUnassigned"):enEste.map(it=>it.description||t("calc.product")).join(", ");
                return <div style={{display:"flex",alignItems:"center",gap:10,padding:"0 12px 11px",flexWrap:"wrap"}}>
                  <span style={{fontSize:10,fontWeight:700,letterSpacing:"0.08em",textTransform:"uppercase",color:SKY}}>{t("imports.product")}</span>
                  <div style={{position:"relative",flex:"1 1 260px",maxWidth:460,minWidth:0}}>
                    <button onClick={()=>setPkOpenDet(open?null:p.id)} style={{width:"100%",boxSizing:"border-box",height:38,padding:"0 12px",fontSize:13,borderRadius:9,background:"rgba(255,255,255,0.07)",textAlign:"left",display:"flex",alignItems:"center",justifyContent:"space-between",gap:8,cursor:"pointer",color:enEste.length?GOLD_LIGHT:"rgba(255,255,255,0.65)",fontWeight:enEste.length?700:500,border:`1px solid ${open?"rgba(232,208,152,0.85)":"rgba(255,255,255,0.2)"}`}}><span style={{overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap"}}>{label}</span><span style={{fontSize:10,color:SKY,flexShrink:0}}>{open?"▲":"▼"}</span></button>
                    {open&&<><div onClick={()=>setPkOpenDet(null)} style={{position:"fixed",inset:0,zIndex:40}}/><div style={{position:"absolute",left:0,top:42,zIndex:41,minWidth:"100%",width:"max-content",maxWidth:420,maxHeight:320,overflowY:"auto",padding:6,borderRadius:12,background:"#0E1B30",border:"1px solid rgba(232,208,152,0.5)",boxShadow:"0 16px 40px rgba(0,0,0,0.55)"}}>
                      {items.map(it=>{const on=Array.isArray(it.package_ids)&&it.package_ids.includes(p.id);return <button key={it.id} onClick={()=>toggleAsig(it,p.id)} style={{display:"flex",alignItems:"center",gap:10,width:"100%",padding:"9px 10px",borderRadius:8,border:"none",background:on?"rgba(184,149,106,0.16)":"transparent",color:on?GOLD_LIGHT:"#fff",fontSize:13,fontWeight:on?700:500,cursor:"pointer",textAlign:"left"}}><span style={{width:16,height:16,borderRadius:4,border:`1.5px solid ${on?GOLD_LIGHT:"rgba(255,255,255,0.45)"}`,background:on?GOLD_GRADIENT:"transparent",display:"flex",alignItems:"center",justifyContent:"center",flexShrink:0,fontSize:11,color:"#0A1628",fontWeight:900}}>{on?"✓":""}</span><span style={{overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap"}}>{it.description||"Producto"}</span></button>;})}
                    </div></>}
                  </div>
                </div>;})()}
            </div>;})}
          <div style={{display:"flex",gap:9,flexWrap:"wrap",marginTop:10}}>
            {isAer?<>{kpi("Peso bruto total",`${f2(totGW)} kg`,totGW>=totVW&&totGW>0)}{kpi(t("op.volTotal"),`${f2(totVW)} kg`,totVW>totGW)}{kpi("Facturable",`${f2(pf)} kg`,true)}{kpi("Volumen",`${totCBM.toFixed(3)} m³`)}</>:<>{kpi("Volumen total",`${totCBM.toFixed(3)} m³`,true)}{kpi("Peso bruto",`${f2(totGW)} kg`)}</>}
          </div>
        </>}
        {(()=>{const enUso=new Set(pkgs.flatMap(p=>fotosBulto(p)));const ver=escOrig.filter(f=>(f.photo_urls||[]).some(u=>!enUso.has(u)));if(!ver.length)return null;
          return <div style={{marginTop:18,paddingTop:16,borderTop:HAIR}}>
            <p style={{...LBL,marginBottom:4}}>{t("op.originalScans")}</p>
            <p style={{fontSize:12.5,color:"rgba(255,255,255,0.6)",margin:"0 0 10px",lineHeight:1.45}}>{t("op.originalScansSub")}</p>
            <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fill,minmax(230px,1fr))",gap:8}}>
              {ver.map((f,i)=><button key={f.id} onClick={()=>setLightboxPhoto({urls:f.photo_urls,i:0,n:i+1,trk:f.national_tracking})} style={{display:"flex",alignItems:"center",gap:10,padding:8,borderRadius:11,border:HAIR,background:"rgba(255,255,255,0.04)",cursor:"pointer",textAlign:"left",fontFamily:"inherit",minWidth:0}}>
                <img src={f.photo_urls[0]} alt="" loading="lazy" style={{width:56,height:56,objectFit:"cover",borderRadius:8,flexShrink:0,display:"block"}}/>
                <span style={{minWidth:0,flex:1}}>
                  <span style={{display:"block",fontFamily:"'JetBrains Mono','SF Mono',monospace",fontSize:12,fontWeight:700,color:"#fff",overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap"}}>{f.national_tracking||"—"}</span>
                  <span style={{display:"block",marginTop:2,fontSize:11.5,color:"rgba(255,255,255,0.6)",fontVariantNumeric:"tabular-nums"}}>{f.length_cm&&f.width_cm&&f.height_cm?`${Number(f.length_cm)}×${Number(f.width_cm)}×${Number(f.height_cm)} cm`:""}{Number(f.gross_weight_kg)>0?`${f.length_cm?" · ":""}${f2(Number(f.gross_weight_kg))} kg`:""}</span>
                </span>
              </button>)}
            </div>
          </div>;})()}
      </div>}

      {/* SEGUIMIENTO */}
      {tabCur==="seg"&&(()=>{const conCourier=muestraCourier(op,client);const evCourier=conCourier?events.filter(e=>e.source!=="internal"):[];const evNov=conCourier?events.filter(e=>e.source==="internal"):events;const ck=courierKey(op.international_carrier);const lg=ck?CARRIER_LOGOS[ck]:null;const cn=courierNombre(op.international_carrier);
        // Título legible: DHL manda códigos ("SD") con la explicación en description.
        const tituloEv=(e)=>{const tt=String(e.title||"").trim();return /^[A-Z]{1,3}$/.test(tt)&&e.description?e.description:tt||e.description||"";};
        return <div style={PANEL}>
        <h3 style={{...H3,marginBottom:14}}>Seguimiento</h3>
        {conCourier&&<div style={{marginBottom:18,padding:"14px 16px",borderRadius:14,border:"1px solid rgba(255,255,255,0.12)",background:"rgba(255,255,255,0.03)"}}>
          <div style={{display:"flex",alignItems:"center",justifyContent:"space-between",gap:10,flexWrap:"wrap",marginBottom:12}}>
            <div style={{display:"flex",alignItems:"center",gap:10,minWidth:0}}>
              {lg&&<span style={{width:40,height:40,borderRadius:10,background:lg.bg,display:"inline-flex",alignItems:"center",justifyContent:"center",flexShrink:0}}><svg viewBox={lg.vb} width="30" height="30" style={{display:"block"}}><path d={lg.d} fill={lg.fill}/></svg></span>}
              <div style={{minWidth:0}}><p style={{margin:0,fontSize:14,fontWeight:800,color:"#fff"}}>{t("op.courierTrack").replace("{carrier}",cn)}</p><p style={{margin:"2px 0 0",fontSize:12,color:"rgba(255,255,255,0.6)",fontFamily:"'JetBrains Mono',monospace",letterSpacing:"0.04em"}}>{op.international_tracking}</p></div>
            </div>
            {courierUrl(op.international_carrier,op.international_tracking)&&<a href={courierUrl(op.international_carrier,op.international_tracking)} target="_blank" rel="noopener noreferrer" style={{fontSize:12,fontWeight:700,color:SKY,textDecoration:"none",border:"1px solid rgba(140,200,245,0.35)",borderRadius:999,padding:"6px 12px",whiteSpace:"nowrap"}}>{t("op.courierSee").replace("{carrier}",cn)} ↗</a>}
          </div>
          {evCourier.length===0?<p style={{margin:0,fontSize:12.5,color:"rgba(255,255,255,0.5)"}}>{t("op.courierNoMoves").replace("{carrier}",cn)}</p>
          :<div style={{position:"relative",paddingLeft:22}}><div style={{position:"absolute",left:6,top:8,bottom:8,width:2,background:"rgba(255,255,255,0.1)"}}/>
            {evCourier.map((ev,i)=><div key={ev.id} style={{position:"relative",paddingBottom:i<evCourier.length-1?14:0}}><div style={{position:"absolute",left:-21,top:5,width:12,height:12,borderRadius:"50%",background:i===0?SKY:"rgba(255,255,255,0.18)",boxShadow:i===0?"0 0 0 4px rgba(140,200,245,0.2)":"none"}}/>
              <div style={{display:"flex",justifyContent:"space-between",gap:10,flexWrap:"wrap"}}><p style={{fontSize:13.5,fontWeight:700,color:i===0?"#fff":"rgba(255,255,255,0.7)",margin:0}}>{tituloEv(ev)}</p><p style={{fontSize:11.5,color:SKY,margin:0,fontWeight:600,whiteSpace:"nowrap"}}>{ev.occurred_at?new Date(ev.occurred_at).toLocaleString("es-AR",{day:"2-digit",month:"short",hour:"2-digit",minute:"2-digit"}):""}</p></div>
              {(ev.location||(ev.description&&tituloEv(ev)!==ev.description))&&<p style={{fontSize:12,color:"rgba(255,255,255,0.55)",margin:"2px 0 0",lineHeight:1.45}}>{tituloEv(ev)!==ev.description&&ev.description?ev.description:""}{ev.location?`${tituloEv(ev)!==ev.description&&ev.description?" · ":""}${ev.location}`:""}</p>}
            </div>)}
          </div>}
        </div>}
        {evNov.length===0&&pmts.length===0&&!conCourier&&<p style={{fontSize:13,color:"rgba(255,255,255,0.5)",margin:0}}>{t("op.noNews")}</p>}
        {pmts.length>0&&<div>
          <p style={{...LBL,marginBottom:8}}>{t("op.supplierPayments")}</p>
          {pmts.map((pm,i)=>{const gs={pendiente:["Pendiente","#fbbf24"],enviado:["Enviado",SKY],confirmado:["Confirmado","#4ade80"]}[pm.giro_status]||[pm.giro_status,"#fff"];return <div key={pm.id} style={{display:"flex",justifyContent:"space-between",alignItems:"center",gap:10,flexWrap:"wrap",padding:"8px 0",borderTop:i?"1px solid rgba(255,255,255,0.08)":"none"}}>
            <span style={{fontSize:13,color:"#fff",fontWeight:600}}>{pm.description||`Pago ${i+1}`}{pm.client_paid_date?<span style={{color:"rgba(255,255,255,0.5)",fontWeight:500}}> · pagado el {fd(pm.client_paid_date)}</span>:null}</span>
            <span style={{display:"flex",gap:8,alignItems:"center"}}><span style={{fontSize:10,fontWeight:800,letterSpacing:"0.05em",textTransform:"uppercase",padding:"3px 9px",borderRadius:999,color:pm.client_paid?"#4ade80":"#fbbf24",background:pm.client_paid?"rgba(74,222,128,0.12)":"rgba(251,191,36,0.12)"}}>{pm.client_paid?"Pagado":t("op.paymentPending")}</span><span style={{fontSize:10,fontWeight:800,letterSpacing:"0.05em",textTransform:"uppercase",padding:"3px 9px",borderRadius:999,color:gs[1],background:`${gs[1]}1f`}}>Giro {gs[0]}</span><span style={{fontSize:14,fontWeight:800,color:GOLD_LIGHT,fontVariantNumeric:"tabular-nums"}}>{usd(pm.client_amount_usd)}</span></span>
          </div>;})}
        </div>}
        {evNov.length>0&&<div style={{marginTop:pmts.length?20:0,paddingTop:pmts.length?16:0,borderTop:pmts.length?HAIR:"none"}}>
          <p style={{...LBL,marginBottom:12}}>Novedades</p>
          <div style={{position:"relative",paddingLeft:22}}><div style={{position:"absolute",left:6,top:8,bottom:8,width:2,background:"rgba(255,255,255,0.1)"}}/>
            {evNov.map((ev,i)=><div key={ev.id} style={{position:"relative",paddingBottom:i<evNov.length-1?16:0}}><div style={{position:"absolute",left:-21,top:5,width:12,height:12,borderRadius:"50%",background:i===0?GOLD_LIGHT:"rgba(255,255,255,0.18)",boxShadow:i===0?"0 0 0 4px rgba(232,208,152,0.2)":"none"}}/>
              <div style={{display:"flex",justifyContent:"space-between",gap:10,flexWrap:"wrap"}}><p style={{fontSize:13.5,fontWeight:700,color:i===0?"#fff":"rgba(255,255,255,0.65)",margin:0}}>{ev.title}</p><p style={{fontSize:11.5,color:SKY,margin:0,fontWeight:600,whiteSpace:"nowrap"}}>{ev.occurred_at?new Date(ev.occurred_at).toLocaleString("es-AR",{day:"2-digit",month:"short",hour:"2-digit",minute:"2-digit"}):""}</p></div>
              {(()=>{const lugar=ev.location&&ev.source!=="dhl"&&ev.source!=="internal"&&!String(ev.title||"").toLowerCase().includes(String(ev.location).toLowerCase())?ev.location:"";const sub=ev.description?`${ev.description}${ev.location?` · ${ev.location}`:""}`:lugar;return sub?<p style={{fontSize:12,color:"rgba(255,255,255,0.6)",margin:"2px 0 0",lineHeight:1.45}}>{sub}</p>:null;})()}
            </div>)}
          </div>
        </div>}
      </div>;})()}

      {/* COSTO POR PRODUCTO */}
      {tabCur==="costos"&&<div style={PANEL}>
        <h3 style={{...H3,marginBottom:6}}>{t("op.costPerProductLanded")}</h3>
        <p style={{fontSize:12.5,color:"rgba(255,255,255,0.62)",margin:"0 0 14px",lineHeight:1.5}}>{items.some(it=>Array.isArray(it.package_ids)&&it.package_ids.length)?t("op.costByPkg"):t("op.costByFob")}{showEstimate?" "+t("op.costEstNote"):""}</p>
        {costoPorProducto.length===0?<p style={{fontSize:13,color:"rgba(255,255,255,0.5)",margin:0}}>{items.length===0?t("op.loadToSeeCost"):t("op.cantCalcCost")}</p>
        :<div style={{overflowX:"auto",borderRadius:12,border:HAIR,background:"rgba(255,255,255,0.04)"}}><table style={{width:"100%",borderCollapse:"collapse",fontSize:12.5,minWidth:680}}>
          <thead><tr>{["Producto","Cant.","FOB c/u","Impuestos c/u","Flete y gastos c/u",t("op.landedEach"),"Total"].map((h,i)=><th key={i} style={{textAlign:i?"right":"left",padding:"8px 10px",fontSize:10,fontWeight:700,letterSpacing:"0.08em",textTransform:"uppercase",color:i===5?GOLD_LIGHT:SKY,borderBottom:"1px solid rgba(255,255,255,0.18)",whiteSpace:"nowrap"}}>{h}</th>)}</tr></thead>
          <tbody>{costoPorProducto.map((r,i)=>{const last=i===costoPorProducto.length-1;const td=(c,ci,hot)=><td key={ci} style={{textAlign:ci?"right":"left",padding:"9px 10px",color:hot?GOLD_LIGHT:"#fff",fontWeight:hot?800:ci?500:600,borderBottom:last?"none":"1px solid rgba(255,255,255,0.1)",fontVariantNumeric:"tabular-nums",whiteSpace:ci?"nowrap":"normal"}}>{c}</td>;
            const bultos=pkData.map((p,k)=>Array.isArray(r.it.package_ids)&&r.it.package_ids.includes(p.id)?k+1:null).filter(Boolean);
            return <tr key={r.it.id||i}>{[<>{r.it.description||"—"}{bultos.length>0&&<span style={{display:"block",fontSize:10.5,color:SKY,fontWeight:600}}>Bulto {bultos.join(", ")}</span>}</>,String(r.qty),usd(r.fobUnit),usd(r.taxUnit),usd(r.svcUnit),usd(r.totalUnit),usd(r.total)].map((c,ci)=>td(c,ci,ci===5))}</tr>;})}
            <tr><td colSpan={6} style={{padding:"11px 10px",fontSize:11.5,fontWeight:800,color:"#fff",letterSpacing:"0.06em",textTransform:"uppercase",borderTop:"1px solid rgba(232,208,152,0.4)"}}>{t("op.totalLanded")}</td><td style={{padding:"11px 10px",textAlign:"right",fontWeight:900,fontSize:14,color:GOLD_LIGHT,fontVariantNumeric:"tabular-nums",borderTop:"1px solid rgba(232,208,152,0.4)",whiteSpace:"nowrap"}}>{usd(costoPorProducto.reduce((s,r)=>s+r.total,0))}</td></tr>
          </tbody>
        </table></div>}
      </div>}
      </>;})()}
    {loading&&<p style={{textAlign:"center",color:"rgba(255,255,255,0.5)",padding:"2rem 0"}}>Cargando…</p>}

    {/* Visor de escaneo */}
    {lightboxPhoto&&<div onClick={()=>setLightboxPhoto(null)} style={{position:"fixed",inset:0,zIndex:9999,background:"rgba(4,9,20,0.82)",backdropFilter:"blur(4px)",display:"flex",alignItems:"center",justifyContent:"center",padding:20}}>
      <div onClick={e=>e.stopPropagation()} style={{background:"linear-gradient(180deg, #16243E, #101B31)",border:"1px solid rgba(255,255,255,0.14)",borderRadius:16,padding:14,maxWidth:"min(560px, 92vw)",boxShadow:"0 30px 70px rgba(0,0,0,0.6)"}}>
        <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",gap:12,marginBottom:10}}>
          <span style={{fontSize:12,fontWeight:800,letterSpacing:"0.08em",textTransform:"uppercase",color:"#fff"}}>Escaneo{lightboxPhoto.n?` · Bulto ${lightboxPhoto.n}`:""}{lightboxPhoto.trk&&<span style={{marginLeft:10,fontFamily:"'JetBrains Mono',monospace",fontWeight:600,color:SKY,textTransform:"none",letterSpacing:0}}>{lightboxPhoto.trk}</span>}</span>
          <button onClick={()=>setLightboxPhoto(null)} style={{height:30,padding:"0 12px",fontSize:12,fontWeight:700,borderRadius:8,border:HAIR,background:"rgba(255,255,255,0.07)",color:"#fff",cursor:"pointer"}}>Cerrar</button>
        </div>
        {(()=>{const fotos=Array.isArray(lightboxPhoto.urls)&&lightboxPhoto.urls.length?lightboxPhoto.urls:[lightboxPhoto.url||lightboxPhoto];const k=Math.min(lightboxPhoto.i||0,fotos.length-1);return <>
          <img src={fotos[k]} alt={t("dep.scanTitle")} style={{display:"block",maxWidth:"100%",maxHeight:"62vh",borderRadius:10,border:HAIR,objectFit:"contain"}}/>
          <NavFotos k={k} n={fotos.length} ir={(i)=>setLightboxPhoto({...lightboxPhoto,i})}/>
        </>;})()}
      </div>
    </div>}
  </div>;
}

function ProfilePage({client,token}){
  const {t}=useT();
  if(!client)return null;
  const f=[{l:t("auth.firstName"),v:`${client.first_name} ${client.last_name}`},{l:t("profile.code"),v:client.client_code,m:true},{l:t("auth.email"),v:client.email},{l:t("auth.whatsapp"),v:client.whatsapp},{l:"DNI",v:client.dni||"—"},{l:t("profile.address"),v:`${client.street}${client.floor_apt?`, ${client.floor_apt}`:""}`},{l:t("profile.locality"),v:`${client.city}, ${client.province}`},{l:t("profile.zip"),v:client.postal_code},{l:t("profile.vat"),v:t("tax."+(client.tax_condition||"consumidor_final"))}];
  const [exporting,setExporting]=useState(false);
  const [pwd1,setPwd1]=useState("");const [pwd2,setPwd2]=useState("");const [pwdMsg,setPwdMsg]=useState("");const [pwdErr,setPwdErr]=useState("");const [pwdSaving,setPwdSaving]=useState(false);
  const changePwd=async()=>{
    setPwdMsg("");setPwdErr("");
    if(!pwd1||pwd1.length<6){setPwdErr(t("profile.min6"));return;}
    if(pwd1!==pwd2){setPwdErr(t("auth.reset.passwordsDontMatch"));return;}
    setPwdSaving(true);
    try{
      const r=await fetch(`${SB_URL}/auth/v1/user`,{method:"PUT",headers:{apikey:SB_KEY,Authorization:`Bearer ${await ensureFreshToken(token)}`,"Content-Type":"application/json"},body:JSON.stringify({password:pwd1})}).then(x=>x.json());
      if(r?.error||r?.msg||r?.error_description){setPwdErr(r.msg||r.error_description||t("profile.pwdError"));}
      else{setPwdMsg(t("profile.changed"));setPwd1("");setPwd2("");setTimeout(()=>setPwdMsg(""),3000);}
    }catch(e){setPwdErr(t("common.connError"));}
    setPwdSaving(false);
  };
  const exportHistory=async(format)=>{
    setExporting(true);
    try{
      const ops=await dq("operations",{token,filters:`?client_id=eq.${client.id}&select=operation_code,description,channel,origin,status,budget_total,collected_amount,is_collected,created_at,closed_at,delivered_at,eta&order=created_at.desc`});
      const opsArr=Array.isArray(ops)?ops:[];
      if(opsArr.length===0){alert("No tenés importaciones para exportar todavía.");setExporting(false);return;}
      const chLbl={aereo_blanco:t("channel.aereo_blanco"),maritimo_blanco:t("hist.seaLcl"),maritimo_negro:t("channel.maritimo_negro")};
      const stLbl={pendiente:t("hist.pending"),en_deposito_origen:t("hist.inWarehouse"),en_preparacion:t("ol.inPreparation"),en_transito:t("stage.transito"),arribo_argentina:t("op.arrived"),en_aduana:t("hist.inCustoms"),entregada:"Entregada",operacion_cerrada:"Cerrada",cancelada:"Cancelada"};
      if(format==="csv"){
        const headers=[t("hist.code"),t("common.description"),"Origen","Canal","Estado",t("hist.created"),"Fecha entrega","Presupuesto USD","Cobrado USD","Cobrada"];
        const rows=opsArr.map(o=>[o.operation_code,`"${(o.description||"").replace(/"/g,'""')}"`,o.origin||"",chLbl[o.channel]||o.channel||"",stLbl[o.status]||o.status||"",o.created_at?o.created_at.slice(0,10):"",o.delivered_at?o.delivered_at.slice(0,10):"",Number(o.budget_total||0).toLocaleString("es-AR",{minimumFractionDigits:2,maximumFractionDigits:2}),Number(o.collected_amount||0).toLocaleString("es-AR",{minimumFractionDigits:2,maximumFractionDigits:2}),o.is_collected?"Sí":"No"].join(","));
        const csv=[headers.join(","),...rows].join("\n");
        const blob=new Blob(["﻿"+csv],{type:"text/csv;charset=utf-8;"});
        const url=URL.createObjectURL(blob);const a=document.createElement("a");a.href=url;a.download=`mis-importaciones-${client.client_code}-${hoyAR()}.csv`;a.click();URL.revokeObjectURL(url);
      } else {
        // PDF: imprimir HTML simple
        const total=opsArr.reduce((s,o)=>s+Number(o.budget_total||0),0);
        const cobrado=opsArr.reduce((s,o)=>s+Number(o.collected_amount||0),0);
        const w=window.open("","_blank");if(!w){alert("Permití pop-ups para descargar el PDF");setExporting(false);return;}
        const tbl=opsArr.map(o=>`<tr><td><strong>${o.operation_code}</strong></td><td>${o.description||"—"}</td><td>${o.origin||""}</td><td>${chLbl[o.channel]||""}</td><td><span class="badge">${stLbl[o.status]||""}</span></td><td>${o.created_at?o.created_at.slice(0,10):""}</td><td class="r">USD ${Number(o.budget_total||0).toLocaleString("es-AR",{minimumFractionDigits:2,maximumFractionDigits:2})}</td><td class="c">${o.is_collected?"✓":"—"}</td></tr>`).join("");
        w.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>Histórico ${client.client_code}</title><style>
          *{box-sizing:border-box;margin:0;padding:0;-webkit-print-color-adjust:exact}
          @page{size:A4;margin:1.5cm}
          body{font-family:'Helvetica Neue',Arial,sans-serif;color:#1a1a1a;font-size:11px;line-height:1.5;padding:20px}
          .header{display:flex;justify-content:space-between;align-items:flex-start;border-bottom:3px solid #1B4F8A;padding-bottom:14px;margin-bottom:20px}
          .header img{max-width:160px;height:auto}
          .header .meta{text-align:right;font-size:10px;color:#666}
          .header .meta .code{color:#1B4F8A;font-size:13px;font-weight:700;font-family:monospace;display:block;margin-bottom:4px}
          h1{font-size:20px;color:#1B4F8A;margin:0 0 6px}
          .sub{color:#666;margin-bottom:18px}
          .stats{display:grid;grid-template-columns:repeat(4,1fr);gap:10px;margin-bottom:20px}
          .stats div{padding:12px;background:#f5f7fa;border-radius:6px}
          .stats b{display:block;color:#1B4F8A;font-size:16px;margin-top:2px}
          .stats span{font-size:9px;color:#666;text-transform:uppercase;letter-spacing:0.05em;font-weight:700}
          table{width:100%;border-collapse:collapse;font-size:10px}
          th,td{padding:8px 10px;border-bottom:1px solid #e5e7eb;text-align:left}
          th{background:#1B4F8A;color:#fff;font-size:9px;text-transform:uppercase;letter-spacing:0.05em}
          td.c{text-align:center}td.r{text-align:right}
          .badge{display:inline-block;padding:2px 8px;background:#e0e7ff;color:#1e40af;border-radius:4px;font-size:9px;font-weight:600}
          tr:nth-child(even) td{background:#fafbfc}
          .footer{margin-top:24px;padding:14px;background:#152D54;color:#fff;border-radius:8px;text-align:center;font-size:10px}
        </style></head><body>
          <div class="header"><img src="https://nhfslvixhlbiyfmedmbr.supabase.co/storage/v1/object/public/assets/logo_argencargo_color.png" alt="Argencargo"/><div class="meta"><span class="code">${client.client_code}</span>${client.first_name} ${client.last_name}<br/>Generado ${new Date().toLocaleDateString("es-AR",{day:"2-digit",month:"long",year:"numeric"})}</div></div>
          <h1>${t("hist.title")}</h1>
          <p class="sub">${t("hist.subtitle")}</p>
          <div class="stats">
            <div><span>Total ops</span><b>${opsArr.length}</b></div>
            <div><span>Cerradas</span><b>${opsArr.filter(o=>o.is_collected).length}</b></div>
            <div><span>USD facturado</span><b>USD ${total.toLocaleString("es-AR",{minimumFractionDigits:2,maximumFractionDigits:2})}</b></div>
            <div><span>USD pagado</span><b>USD ${cobrado.toLocaleString("es-AR",{minimumFractionDigits:2,maximumFractionDigits:2})}</b></div>
          </div>
          <table><thead><tr><th>{t("hist.code")}</th><th>{t("imports.product")}</th><th>Origen</th><th>Canal</th><th>Estado</th><th>Fecha</th><th class="r">Monto</th><th class="c">Pagada</th></tr></thead><tbody>${tbl}</tbody></table>
          <div class="footer"><strong>ARGENCARGO</strong> · +54 9 11 2508-8580 · info@argencargo.com.ar · Virrey Loreto 2428, Belgrano CABA</div>
          <script>setTimeout(()=>window.print(),400)</script>
        </body></html>`);w.document.close();
      }
    }catch(e){alert("Error: "+e.message);}
    setExporting(false);
  };
  const ti=getTierInfo(client.tier);
  return <div><h2 style={{fontSize:26,fontWeight:700,color:"#fff",margin:"0 0 24px",letterSpacing:"-0.02em"}}>{t("profile.title")}</h2>
  {/* Badge de categoría — solo etiqueta visual, sin beneficios (sistema de puntos desactivado 11/06/2026). */}
  <div style={{display:"flex",alignItems:"center",gap:12,marginBottom:20,padding:"16px 20px",background:`linear-gradient(135deg, ${ti.color}1a, rgba(255,255,255,0.02))`,border:`1px solid ${ti.color}55`,borderRadius:14}}>
    <span style={{fontSize:30,lineHeight:1}}>{ti.icon}</span>
    <div>
      <p style={{fontSize:10,fontWeight:700,color:"rgba(255,255,255,0.45)",margin:"0 0 3px",textTransform:"uppercase",letterSpacing:"0.1em"}}>{t("profile.yourTier")}</p>
      <p style={{fontSize:20,fontWeight:800,margin:0,letterSpacing:"-0.01em",background:ti.gradient,WebkitBackgroundClip:"text",WebkitTextFillColor:"transparent",backgroundClip:"text"}}>{ti.label}</p>
    </div>
  </div>
  <div style={{background:"rgba(255,255,255,0.025)",borderRadius:16,border:"1px solid rgba(255,255,255,0.06)",padding:"1.75rem 2rem"}}><div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:"24px 28px"}}>{f.map((x,i)=><div key={i}><p style={{fontSize:10,fontWeight:600,color:"rgba(255,255,255,0.45)",margin:"0 0 6px",textTransform:"uppercase",letterSpacing:"0.08em"}}>{x.l}</p><p style={{fontSize:15,color:"#fff",margin:0,fontWeight:500,...(x.m?{fontFamily:"'JetBrains Mono','SF Mono',monospace",fontSize:18,color:GOLD_LIGHT,letterSpacing:"0.04em"}:{})}}>{x.v||<span style={{color:"rgba(255,255,255,0.3)"}}>—</span>}</p></div>)}</div></div>
    <div style={{background:"rgba(184,149,106,0.06)",borderRadius:12,border:"1px solid rgba(184,149,106,0.18)",padding:"14px 20px",marginTop:16,display:"flex",alignItems:"center",gap:12}}><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke={GOLD_LIGHT} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z"/><path d="M3.27 6.96 12 12.01l8.73-5.05"/><path d="M12 22.08V12"/></svg><p style={{fontSize:13,color:"rgba(255,255,255,0.65)",margin:0,lineHeight:1.5}}>{t("profile.codeNote",{code:client.client_code})}</p></div>
    {/* Cambiar contraseña */}
    <div style={{background:"rgba(255,255,255,0.025)",borderRadius:16,border:"1px solid rgba(255,255,255,0.06)",padding:"1.5rem 2rem",marginTop:16}}>
      <h3 style={{fontSize:14,fontWeight:700,color:"#fff",margin:"0 0 6px",textTransform:"uppercase",letterSpacing:"0.06em"}}>🔒 {t("profile.changePassword")}</h3>
      <p style={{fontSize:13,color:"rgba(255,255,255,0.55)",margin:"0 0 14px",lineHeight:1.5}}>{t("profile.min6Session")}</p>
      <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:12,marginBottom:12}}>
        <div><p style={{fontSize:10,fontWeight:600,color:"rgba(255,255,255,0.45)",margin:"0 0 6px",textTransform:"uppercase",letterSpacing:"0.08em"}}>{t("profile.newPassword")}</p><input type="password" value={pwd1} onChange={e=>setPwd1(e.target.value)} autoComplete="new-password" style={{width:"100%",padding:"10px 12px",fontSize:14,background:"rgba(0,0,0,0.25)",border:"1px solid rgba(255,255,255,0.08)",borderRadius:8,color:"#fff",outline:"none"}}/></div>
        <div><p style={{fontSize:10,fontWeight:600,color:"rgba(255,255,255,0.45)",margin:"0 0 6px",textTransform:"uppercase",letterSpacing:"0.08em"}}>{t("auth.passwordConfirm")}</p><input type="password" value={pwd2} onChange={e=>setPwd2(e.target.value)} autoComplete="new-password" style={{width:"100%",padding:"10px 12px",fontSize:14,background:"rgba(0,0,0,0.25)",border:"1px solid rgba(255,255,255,0.08)",borderRadius:8,color:"#fff",outline:"none"}}/></div>
      </div>
      {pwdErr&&<p style={{fontSize:12,color:"#f87171",margin:"0 0 10px"}}>{pwdErr}</p>}
      {pwdMsg&&<p style={{fontSize:12,color:"#22c55e",margin:"0 0 10px"}}>✓ {pwdMsg}</p>}
      <button onClick={changePwd} disabled={pwdSaving} style={{padding:"10px 18px",fontSize:13,fontWeight:700,borderRadius:10,border:`1px solid ${GOLD_DEEP}`,background:GOLD_GRADIENT,color:"#0A1628",cursor:pwdSaving?"wait":"pointer",opacity:pwdSaving?0.5:1}}>{pwdSaving?"Guardando...":t("profile.changePassword")}</button>
    </div>
    {/* Exportar histórico */}
    <div style={{background:"rgba(255,255,255,0.025)",borderRadius:16,border:"1px solid rgba(255,255,255,0.06)",padding:"1.5rem 2rem",marginTop:16}}>
      <h3 style={{fontSize:14,fontWeight:700,color:"#fff",margin:"0 0 6px",textTransform:"uppercase",letterSpacing:"0.06em"}}>📥 {t("profile.exportTitle")}</h3>
      <p style={{fontSize:13,color:"rgba(255,255,255,0.55)",margin:"0 0 14px",lineHeight:1.5}}>{t("profile.exportDesc")}</p>
      <div style={{display:"flex",gap:8,flexWrap:"wrap"}}>
        <button onClick={()=>exportHistory("pdf")} disabled={exporting} style={{padding:"10px 18px",fontSize:13,fontWeight:700,borderRadius:10,border:`1px solid ${GOLD_DEEP}`,background:GOLD_GRADIENT,color:"#0A1628",cursor:exporting?"wait":"pointer",opacity:exporting?0.5:1}}>📄 {t("profile.downloadPdf")}</button>
        <button onClick={()=>exportHistory("csv")} disabled={exporting} style={{padding:"10px 18px",fontSize:13,fontWeight:700,borderRadius:10,border:"1px solid rgba(34,197,94,0.4)",background:"rgba(34,197,94,0.08)",color:"#22c55e",cursor:exporting?"wait":"pointer",opacity:exporting?0.5:1}}>📊 {t("profile.downloadCsv")}</button>
      </div>
    </div>
  </div>;
}
// Funcion y no constante: las etiquetas se traducen, y una constante de modulo se evalua
// al cargar el archivo, cuando todavia no existe ningun traductor.
const serviciosC=(tr)=>[{key:"aereo_a_china",label:tr("rates.airTitle"),info:tr("rates.airSub"),unit:"kg"},{key:"maritimo_a_china",label:"Marítimo Carga LCL/FCL — China",unit:"cbm",info:""},{key:"maritimo_b",label:"Marítimo Integral AC",unit:"cbm",info:""}];
function RatesPage({token,client}){
  const {t:tr}=useT();
  const [tariffs,setTariffs]=useState([]);const [overrides,setOverrides]=useState([]);const [lo,setLo]=useState(true);
  useEffect(()=>{(async()=>{const [t,ov]=await Promise.all([dq("tarifas_publicas",{token,filters:"?select=*&order=service_key.asc,sort_order.asc"}),client?dq("client_tariff_overrides",{token,filters:`?client_id=eq.${client.id}&select=*`}):Promise.resolve([])]);setTariffs(Array.isArray(t)?t:[]);setOverrides(Array.isArray(ov)?ov:[]);setLo(false);})();},[token,client?.id]);
  const getRate=(t)=>{const ov=overrides.find(o=>o.tariff_id===t.id);return ov?{rate:ov.custom_rate,promo:true,base:t.rate}:{rate:t.rate,promo:false,base:t.rate};};
  const hideRanges=svc=>svc==="maritimo_b";
  // Solo la versión vigente HOY de cada tarifa (oculta versiones históricas).
  const _tnow=Date.now();const tariffsNow=tariffs.filter(t=>(t.effective_from==null||Date.parse(t.effective_from)<=_tnow)&&(t.effective_to==null||_tnow<Date.parse(t.effective_to)));
  if(lo)return <p style={{color:"rgba(255,255,255,0.4)",textAlign:"center",padding:"2rem 0"}}>{tr("common.loading")}</p>;
  return <div><h2 style={{fontSize:26,fontWeight:700,color:"#fff",margin:"0 0 24px",letterSpacing:"-0.02em"}}>{tr("rates.title")}</h2>
    {serviciosC(tr).map(svc=>{const rates=tariffsNow.filter(t=>t.service_key===svc.key&&t.type==="rate"&&tarifaAplica(t,client?.tax_condition==="responsable_inscripto"));const specials=tariffsNow.filter(t=>t.service_key===svc.key&&t.type==="special");if(!rates.length)return null;
    return <div key={svc.key} style={{background:"rgba(255,255,255,0.028)",borderRadius:14,border:"1px solid rgba(255,255,255,0.06)",padding:"1.25rem 1.5rem",marginBottom:16}}>
      <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:14}}><h3 style={{fontSize:15,fontWeight:700,color:"#fff",margin:0}}>{svc.label}</h3>{svc.info&&<span style={{fontSize:11,color:"rgba(255,255,255,0.45)",padding:"4px 10px",background:"rgba(255,255,255,0.028)",borderRadius:6}}>{svc.info}</span>}</div>
      {hideRanges(svc.key)?<div style={{textAlign:"center",padding:"16px 0"}}><p style={{fontSize:13,color:"rgba(255,255,255,0.4)",margin:"0 0 8px"}}>{tr("rates.varies")}</p><p style={{fontSize:14,fontWeight:600,color:IC,margin:0}}>{tr("rates.askForQuote")}</p></div>:
      <table style={{width:"100%",borderCollapse:"collapse"}}><tbody>
        {/* Tramos seguidos con el mismo precio van en una sola fila y el texto sale de los kilos o m³
            ("Hasta 25 kg" / "Más de 25 kg"), no del nombre interno del tramo (08/10/2026: salía
            "+100 kg · Responsable Inscripto" y dos filas de USD 15). */}
        {(()=>{const u=svc.unit==="kg"?"kg":"m³";const nf=(v)=>Number(v).toLocaleString("es-AR",{maximumFractionDigits:2});const out=[];
          for(const t of [...rates].sort((a,b)=>Number(a.min_qty||0)-Number(b.min_qty||0))){const r=getRate(t);const last=out[out.length-1];
            if(last&&Number(last.rate)===Number(r.rate)&&last.promo===r.promo&&Number(last.base)===Number(r.base))last.max=t.max_qty;else out.push({id:t.id,min:Number(t.min_qty||0),max:t.max_qty,...r});}
          return out.map(f=>({...f,label:f.min<=0&&f.max!=null?tr("rates.upTo",{n:`${nf(f.max)} ${u}`}):f.max==null?tr("rates.over",{n:`${nf(f.min)} ${u}`}):`${nf(f.min)} - ${nf(f.max)} ${u}`}));})().map(t=>{const{rate,promo,base}=t;return <tr key={t.id} style={{borderBottom:"1px solid rgba(255,255,255,0.04)"}}><td style={{padding:"10px 0",fontSize:13,color:"rgba(255,255,255,0.6)"}}>{t.label}</td><td style={{padding:"10px 0",textAlign:"right",fontSize:14,fontWeight:700,color:promo?IC:"#fff"}}>{promo&&<span style={{fontSize:12,color:"rgba(255,255,255,0.4)",textDecoration:"line-through",marginRight:8}}>${Number(base).toLocaleString("es-AR")}</span>}${Number(rate).toLocaleString("es-AR")} / {svc.unit}{promo&&<span style={{fontSize:10,marginLeft:8,padding:"2px 6px",borderRadius:4,background:"rgba(184,149,106,0.15)",color:IC}}>{tr("rates.promo")}</span>}</td></tr>;})}
      </tbody></table>}
      {specials.length>0&&<div style={{borderTop:"1px solid rgba(255,255,255,0.06)",marginTop:8,paddingTop:10}}>{specials.map(s=><div key={s.id} style={{display:"flex",justifyContent:"space-between",padding:"6px 0"}}><span style={{fontSize:12,color:"rgba(255,255,255,0.5)"}}>{s.label}</span><span style={{fontSize:12,fontWeight:600,color:"#fff"}}>${Number(s.rate).toLocaleString("es-AR")} / {svc.unit}{s.notes&&<span style={{fontSize:10,color:"rgba(255,255,255,0.4)",marginLeft:8}}>{s.notes}</span>}</span></div>)}</div>}
    </div>;})}
  </div>;
}
// Genera la hoja A4 imprimible de la cotización desde la calculadora del portal cliente.
// Misma estética y layout que el printPdf del admin — el cliente puede descargar el
// mismo PDF que se le envía manualmente. Recibe el canal expandido + contexto.
// NOTA: el nombre "printPortalCalcPdf" evita colisión con el printQuotePdf de
// lib/pdf-templates.js (que es para PDF de cotizaciones cerradas con op).
// PDF de cotización (18/10/2026): el mismo que exporta Bautista desde la calculadora del admin
// (lib/cotizacion-pdf.js). Dos hojas A4: resumen y detalle por producto con NCM e impuestos.
function printPortalCalcPdf({ch,products,pkgs,origin,client,delivCost=0,codigo}){
  abrirCotizacionPdf(armarDatosPortal({ch,products,pkgs,origin,client,delivCost,codigo}));
}

// Marítimo Carga LCL/FCL (15/12/2026): al avanzar, la operación se crea sola en el servidor con los productos y
// bultos de la cotización. keepalive: el pedido termina aunque se abra WhatsApp encima. Las otras vías no hacen nada.
const avanzarCotizacion=async(token,quoteId,key)=>{if(!quoteId||!key)return;
  try{await fetch("/api/portal/avanzar",{method:"POST",keepalive:true,headers:{"Content-Type":"application/json",Authorization:`Bearer ${await ensureFreshToken(token)}`},body:JSON.stringify({quote_id:quoteId,channel_key:key})});}catch(e){console.error("[cotizaciones] avanzar:",e?.message||e);}};
function CalculatorPage({token,client,preset}){
  const {t}=useT();
  const [ayuda,setAyuda]=useAyuda();
  const [step,setStep]=useState(0);const [origin,setOrigin]=useState("");
  // USA flow
  const [products,setProducts]=useState([{type:"general",description:"",unit_price:"",quantity:"1",ncm:null,ncmLoading:false,ncmError:false,ncm_hint:""}]);
  const [pkgs,setPkgs]=useState([{qty:"1",length:"",width:"",height:"",weight:""}]);const [noDims,setNoDims]=useState(false);const clientAutoZone=(()=>{if(!client)return"oficina";const c=(client.city||"").toLowerCase();const p=(client.province||"").toLowerCase();const isCABA=c.includes("capital")||c.includes("caba")||p.includes("capital")||p==="caba";if(isCABA)return"caba";return"oficina";})();const [delivery,setDelivery]=useState(clientAutoZone);
  const [hasBattery,setHasBattery]=useState(null);const hasBrand=false;const [expandedCh,setExpandedCh]=useState(null);
  // Sub-paso dentro del paso 1 (China): 1=batería, 2=productos. Aparece una pregunta a la vez.
  // (la pregunta de "marca" se sacó del flujo — hasBrand queda fijo en false, ver arriba)
  const [step1Sub,setStep1Sub]=useState(1);
  const [calcInputMode,setCalcInputMode]=useState(null); // 'pdf' | 'manual'
  // Keep global ncm for backward compat in calculations (use first product's NCM)
  const ncm=products.find(p=>p.ncm?.ncm_code)?.ncm||null;const ncmManual=false;
  const [tariffs,setTariffs]=useState([]);const [overrides,setOverrides]=useState([]);const [config,setConfig]=useState({});const [results,setResults]=useState(null);
  useEffect(()=>{(async()=>{const [t,c,ov]=await Promise.all([dq("tarifas_publicas",{token,filters:"?select=*&order=sort_order.asc"}),dq("calc_config",{token,filters:"?select=*"}),client?.id?dq("client_tariff_overrides",{token,filters:`?client_id=eq.${client.id}&select=*`}):Promise.resolve([])]);setTariffs(Array.isArray(t)?t:[]);setOverrides(Array.isArray(ov)?ov:[]);const cfg={};(Array.isArray(c)?c:[]).forEach(r=>{cfg[r.key]=Number(r.value);});setConfig(cfg);})();},[token,client?.id]);
  // Historial de productos del cliente: para sugerir "repetir" en nueva cotización
  const [productHistory,setProductHistory]=useState([]);
  useEffect(()=>{if(!client?.id)return;(async()=>{
    const ops=await dq("operations",{token,filters:`?client_id=eq.${client.id}&select=id,operation_code,description,created_at&order=created_at.desc&limit=10`});
    if(!Array.isArray(ops)||ops.length===0)return;
    const opIds=ops.map(o=>o.id).join(",");
    const items=await dq("operation_items",{token,filters:`?operation_id=in.(${opIds})&select=description,unit_price_usd,quantity,ncm_code,import_duty_rate,statistics_rate,iva_rate,internos_rate,operation_id&order=created_at.desc`});
    if(!Array.isArray(items))return;
    // Dedup por descripción, último uso primero
    const seen={};const dedup=[];
    items.forEach(it=>{const k=(it.description||"").trim().toLowerCase();if(!k||seen[k])return;seen[k]=true;dedup.push(it);});
    setProductHistory(dedup.slice(0,8));
  })();},[client?.id,token]);
  const addFromHistorical=(it)=>{
    setProducts(p=>[...p,{type:"general",description:it.description||"",unit_price:String(it.unit_price_usd||""),quantity:String(it.quantity||"1"),ncm:it.ncm_code?{ncm_code:it.ncm_code,ncm_description:it.description,import_duty_rate:it.import_duty_rate??35,statistics_rate:it.statistics_rate??3,iva_rate:it.iva_rate??21,internos_rate:Number(it.internos_rate||0)}:null,ncmLoading:false,ncmError:false}]);
  };

  const addProduct=()=>setProducts(p=>[...p,{type:"general",description:"",unit_price:"",quantity:"1",ncm:null,ncmLoading:false,ncmError:false,ncm_hint:""}]);
  const rmProduct=i=>setProducts(p=>p.filter((_,j)=>j!==i));
  const chProd=(i,f,v)=>setProducts(p=>p.map((x,j)=>j===i?{...x,[f]:v}:x));
  const addPkg=()=>setPkgs(p=>[...p,{qty:"1",length:"",width:"",height:"",weight:"",product_ids:null}]);
  const rmPkg=i=>setPkgs(p=>p.filter((_,j)=>j!==i));
  const chPkg=(i,f,v)=>setPkgs(p=>p.map((x,j)=>j===i?{...x,[f]:v}:x));

  const totalFob=products.reduce((s,p)=>s+(toN(p.unit_price)*(toN(p.quantity)||1)),0);
  const hasPhones=products.some(p=>p.type==="celulares");
  const prodSummary=products.map(p=>`${p.description||p.type} x${p.quantity}`).join(", ");
  const mercType=products.every(p=>p.type==="celulares")?"Celulares":"Carga General";

  const calcTotals=()=>{
    let totWeight=0,totVol=0,totCBM=0;
    pkgs.forEach(pk=>{const q=toN(pk.qty)||1,l=toN(pk.length),w=toN(pk.width),h=toN(pk.height),gw=toN(pk.weight);totWeight+=gw*q;if(l&&w&&h){totVol+=((l*w*h)/5000)*q;totCBM+=((l*w*h)/1000000)*q;}});
    return{totWeight,totVol,totCBM,billable:Math.max(totWeight,totVol)};
  };
  // Detección de ropa/textiles + calzado. Por NCM (caps 50-63 textiles, 64 calzado) o keywords.
  // Capítulos NCM textiles, calzado y tocados (sombreros/gorras): 50-65.
  // Agregado capítulo 65 (Sombreros y demás tocados) que estaba faltando.
  const RESTRICTED_CHAPTERS=new Set(["50","51","52","53","54","55","56","57","58","59","60","61","62","63","64","65"]);
  // Keywords ampliadas: incluye gorras, sombreros, boinas, vinchas, tocados.
  const RESTRICTED_KEYWORDS=/\b(ropa|remer[ao]s?|camiset[ao]s?|pantal[oó]n(es)?|vestido?s?|buzo?s?|camper[ao]s?|blus[ao]s?|poller[ao]s?|sweater|sueter|cardigan|jean(s)?|short(s)?|legging(s)?|hoodie|jacket|t-?shirt|polo|bermudas?|trajes?|abrigos?|tapado|blazer|chaleco|cinturones?|underwear|ropa interior|calzon(es|cillos?)?|bombach(as?|ones?)|sost[eé]n(es)?|brassiere|panties|boxers?|medias?|socks|joggings?|conjunto[s]? deportivo|deportiva|calzados?|zapat(o|illa)s?|zapatill?as?|botas?|botines?|bot[ií]n(es)?|sandalias?|ojotas?|chinelas?|pantuflas?|mocasines?|sneakers?|tenis|trainers?|running\s*shoes?|footwear|alpargatas?|crocs?|gorr(a|o)s?|gorrit[ao]s?|sombrer[ao]s?|boin[ao]s?|vinch[ao]s?|tocados?|caps?|hats?|beanie|bandanas?|panuelos?|bufand[ao]s?|guantes?|mitones?)\b/i;
  // Umbral mínimo FOB para ofrecer Marítimo LCL/FCL: 250 USD por m³ (mínimo 0,5 m³ facturable).
  // Por debajo de esa densidad de valor no conviene marítimo (costos fijos de despacho + tránsito
  // comen el ahorro vs aéreo/courier). Ej: 0,5 m³ → mín. USD 125; 3 m³ → mín. USD 750.
  // Peso facturable mínimo para aéreo desde China (canal A Courier y canal B Integral): 5 kg.
  const MIN_KG_AEREO_CHINA=minKgAereoDe("China",undefined,client); // 10 kg desde el 25/09/2026 (antes 5); el cliente puede tener uno propio
  // Courier comercial desde USA (habilitado 12/09/2026): misma tarifa que China, mínimo 25 kg.
  const MIN_KG_AEREO_USA=25;
  const isRestricted=products.some(p=>{
    const ncm=(p.ncm?.ncm_code||"").replace(/[^0-9]/g,"");
    const chapter=ncm.slice(0,2);
    if(RESTRICTED_CHAPTERS.has(chapter))return true;
    // Con NCM asignada manda el capítulo: las palabras clave son solo para productos sin NCM.
    // (09/10/2026: "guantes de box", NCM 9506 = deporte, caía como ropa por "guantes" y se
    // escondía el LCL aunque era la opción más barata.)
    if(ncm.length>=6)return false;
    const d=(p.description||"").toLowerCase();
    return RESTRICTED_KEYWORDS.test(d);
  });

  const getEffRate=(t)=>{const ov=overrides.find(o=>o.tariff_id===t.id);return ov?Number(ov.custom_rate):Number(t.rate);};
  // Cotización nueva → tarifa vigente HOY (ignora versiones históricas).
  const tariffNowOk=t=>{const n=Date.now();return (t.effective_from==null||Date.parse(t.effective_from)<=n)&&(t.effective_to==null||n<Date.parse(t.effective_to));};
  const getFleteRate=(svcKey,amount)=>{let rates=tariffs.filter(t=>t.service_key===svcKey&&t.type==="rate"&&tariffNowOk(t)&&tarifaAplica(t,client?.tax_condition==="responsable_inscripto"));if(!rates.length&&svcKey===SVC_PK_BD)rates=TARIFA_PK_BD;for(const r of rates){const min=Number(r.min_qty||0),max=r.max_qty!=null?Number(r.max_qty):Infinity;if(amount>=min&&amount<max)return getEffRate(r);}return rates.length?getEffRate(rates[rates.length-1]):0;};
  const getSurcharge=(svcKey,totalVal,amount)=>{const surcharges=tariffs.filter(t=>t.service_key===svcKey&&t.type==="surcharge").sort((a,b)=>Number(b.min_qty)-Number(a.min_qty));if(amount<=0)return{pct:0,amt:0};const vpu=totalVal/amount;for(const s of surcharges){if(vpu>=Number(s.min_qty))return{pct:Number(s.rate),amt:totalVal*(Number(s.rate)/100)};}return{pct:0,amt:0};};

  const calculateSpain=()=>{
    const{totWeight,totVol,totCBM,billable}=calcTotals();const channels=[];
    // España: solo Aéreo Integral AC, USD 55/kg, ÚNICO canal B donde se cobra
    // peso facturable = max(bruto, volumétrico) por bulto. Divisor 5000.
    const RATE_SPAIN=55;
    let facturable=0;let volWeightTotal=0;
    pkgs.forEach(pk=>{
      const q=(toN(pk.qty)||1),l=toN(pk.length),w=toN(pk.width),h=toN(pk.height),gw=toN(pk.weight);
      const bruto=gw*q;const vol=l&&w&&h?((l*w*h)/5000)*q:0;
      facturable+=Math.max(bruto,vol);volWeightTotal+=vol;
    });
    if(facturable>0){const bw=Math.max(facturable,1);const flete=bw*RATE_SPAIN;
      channels.push({key:"aereo_b_spain",name:"Aéreo Integral AC",info:"5-7 días hábiles",flete,surcharge:0,surchargePct:0,total:flete,pesoBruto:totWeight,pesoVol:volWeightTotal,pesoFact:facturable,unit:`${facturable.toFixed(1)} kg`});}
    setResults({channels,totWeight,totVol,totCBM,billable:facturable,isRestricted});setStep(4);
  };

  const classifyProduct=async(idx)=>{const p=products[idx];if(!p.description?.trim())return;
    setProducts(pr=>pr.map((x,j)=>j===idx?{...x,ncmLoading:true,ncmError:false}:x));
    try{const r=await fetch("/api/ncm",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({description:p.description,hint:p.ncm_hint||undefined})});const d=await r.json();
      if(d.fallback||d.error){setProducts(pr=>pr.map((x,j)=>j===idx?{...x,ncmLoading:false,ncmError:true,ncm:null}:x));}
      else{setProducts(pr=>pr.map((x,j)=>j===idx?{...x,ncmLoading:false,ncmError:false,ncm:d}:x));}
    }catch{setProducts(pr=>pr.map((x,j)=>j===idx?{...x,ncmLoading:false,ncmError:true,ncm:null}:x));}};

  // Un solo botón "Clasificar NCM" al pie (pedido 08/09/2026): clasifica en paralelo todos los
  // productos con descripción que todavía no tienen NCM (los ya clasificados no se tocan).
  const [classifyingAll,setClassifyingAll]=useState(false);
  const classifyAll=async()=>{
    const idxs=products.map((p,i)=>(!p.ncm&&p.description?.trim())?i:-1).filter(i=>i>=0);
    if(!idxs.length)return;
    setClassifyingAll(true);
    try{await Promise.all(idxs.map(i=>classifyProduct(i)));}finally{setClassifyingAll(false);}
  };

  // Clasificación por foto: convierte file a base64 y manda a /api/ncm con {image, description}
  // No persistimos la imagen — solo se usa en memoria del request.
  const classifyByPhoto=async(idx,file)=>{
    if(!file)return;
    if(file.size>5*1024*1024){alert("La imagen es muy grande. Máximo 5 MB.");return;}
    setProducts(pr=>pr.map((x,j)=>j===idx?{...x,ncmLoading:true,ncmError:false}:x));
    try{
      // Re-encodear a JPEG max 1600px si el formato no es soportado por Claude o pesa mucho.
      const needsRecode=file.size>1024*1024||!/^image\/(png|jpe?g|gif|webp)$/.test(file.type);
      let finalBlob=file;let finalMime=file.type||"image/jpeg";
      if(needsRecode){
        const bmp=await createImageBitmap(file).catch(()=>null);
        if(bmp){
          const maxDim=1600;const scale=Math.min(1,maxDim/Math.max(bmp.width,bmp.height));
          const w=Math.round(bmp.width*scale),h=Math.round(bmp.height*scale);
          const canvas=document.createElement("canvas");canvas.width=w;canvas.height=h;
          canvas.getContext("2d").drawImage(bmp,0,0,w,h);
          finalBlob=await new Promise(res=>canvas.toBlob(res,"image/jpeg",0.85));
          finalMime="image/jpeg";
        }
      }
      const reader=new FileReader();
      const base64=await new Promise((res,rej)=>{reader.onload=ev=>res(ev.target.result);reader.onerror=rej;reader.readAsDataURL(finalBlob);});
      const currentDesc=products[idx]?.description||"";
      const r=await fetch("/api/ncm",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({image:base64,description:currentDesc,image_mime:finalMime})});
      const d=await r.json();
      if(d.fallback||d.error){setProducts(pr=>pr.map((x,j)=>j===idx?{...x,ncmLoading:false,ncmError:true,ncm:null}:x));return;}
      // Si vino guess_description y no había descripción, rellenamos
      setProducts(pr=>pr.map((x,j)=>{
        if(j!==idx)return x;
        const newDesc=(!x.description||!x.description.trim())&&d.guess_description?d.guess_description:x.description;
        return {...x,description:newDesc,ncmLoading:false,ncmError:false,ncm:d};
      }));
    }catch(e){setProducts(pr=>pr.map((x,j)=>j===idx?{...x,ncmLoading:false,ncmError:true,ncm:null}:x));}
  };

  // China y USA comparten flujo y tarifas. Unica diferencia: USA no tiene Maritimo LCL/FCL
  // y su minimo facturable aereo es de 25 kg. Pakistán y Bangladesh (04/10/2026): solo aéreo
  // courier, mínimo 50 kg y tarifa propia (aereo_a_pk_bd).
  const calculateChina=()=>{
    const{totWeight,totCBM}=calcTotals();const channels=[];
    const conLcl=origin==="China";
    const pkBd=esPkBd(origin);
    const minKgAereo=pkBd?minKgAereoDe(origin):origin==="USA"?MIN_KG_AEREO_USA:MIN_KG_AEREO_CHINA;
    const transitoAereo=pkBd?"":origin==="USA"?"3-5 días hábiles":"7-10 días hábiles";
    // Peso facturable = suma del max(bruto, vol) POR BULTO, no global
    let facturable=0;let volWeightTotal=0;
    const pkgDetails=pkgs.map(pk=>{const q=(toN(pk.qty)||1),l=toN(pk.length),w=toN(pk.width),h=toN(pk.height),gw=toN(pk.weight);
      const bruto=gw*q;const vol=l&&w&&h?((l*w*h)/5000)*q:0;const fact=Math.max(bruto,vol);volWeightTotal+=vol;
      return{bruto,vol,fact,isVolumetric:vol>bruto};});
    facturable=pkgDetails.reduce((s,p)=>s+p.fact,0);
    const getDesembolso=(cif)=>{const t=tablaDesaduanaje(Date.now());for(const[max,amt]of t)if(cif<max)return amt;return 120;};
    const isRI=client?.tax_condition==="responsable_inscripto";
    const certAerReal=config.cert_flete_aereo_real||2.5;const certAerFict=config.cert_flete_aereo_ficticio||3.5;
    const certMarFict=config.cert_flete_maritimo_ficticio||100;

    // Antidumping calzado (NCM cap. 64): la base imponible para DIE/TE/IVA usa el piso
    // aunque el precio real cargado sea menor — el FOB real ("fob" acá abajo) no se toca.
    const floorTaxUnitPrice=(prods)=>{
      const inputs=prods.map(p=>({unit_price:toN(p.unit_price),quantity:toN(p.quantity)||1,ncm_code:p.ncm?.ncm_code}));
      const floored=applyAntidumpingFloor(inputs,config);
      return prods.map((_,i)=>floored[i].unit_price);
    };
    // Per-item tax calculation helper. taxUnitPrice (si viene) reemplaza p.unit_price SOLO
    // para calcular la base imponible — el fob devuelto sigue siendo el real.
    const calcItemTaxes=(p,certFleteTotal,isMaritimo,totalCif,taxUnitPrice)=>{
      const qty=toN(p.quantity)||1;
      const itemFob=toN(p.unit_price)*qty;
      const itemFobTax=(taxUnitPrice!=null?taxUnitPrice:toN(p.unit_price))*qty;
      const pct=totalFob>0?itemFob/totalFob:1;
      const itemCertFl=certFleteTotal*pct;const itemSeg=(itemFobTax+itemCertFl)*0.01;const itemCif=itemFobTax+itemCertFl+itemSeg;
      const dr=Number(p.ncm?.import_duty_rate||0)/100;const te=Number(p.ncm?.statistics_rate||0)/100;const ivaR=Number(p.ncm?.iva_rate??21)/100;
      const derechos=itemCif*dr;const tasa_e=itemCif*te;const baseImp=itemCif+derechos+tasa_e;const iva=baseImp*ivaR;
      // Impuestos internos (11/12/2026): misma base que el IVA; concepto aparte (espejo de lib/calc.js).
      const internos=baseImp*tasaInternos(p.ncm?.internos_rate);
      let totalImp=derechos+tasa_e+iva+internos;let extras={};
      if(isMaritimo){const ivaAdic=baseImp*0.20;const iigg=baseImp*0.06;const iibb=baseImp*0.05;totalImp+=ivaAdic+iigg+iibb;extras={ivaAdic,iigg,iibb};}
      else{const fullTasa=getDesembolso(totalCif);const propTasa=fullTasa*pct;const ivaD=propTasa*0.21;totalImp+=propTasa+ivaD;extras={desembolso:propTasa,ivaDesemb:ivaD};}
      return{desc:p.description||"Producto",fob:itemFob,cif:itemCif,seguro:itemSeg,derechos,tasa_e,iva,internos,intPct:Number(p.ncm?.internos_rate||0),totalImp,drPct:p.ncm?.import_duty_rate||0,tePct:p.ncm?.statistics_rate||0,ivaPct:p.ncm?.iva_rate??21,...extras};
    };

    // Aéreo Courier Comercial (canal A) — peso facturable (max bruto/vol).
    // Omitido si: hay marca registrada, o algún bulto unitario supera los 45 kg
    // (límite operativo del canal courier — no importa el total, sino el peso por bulto)
    const overweightPkg=pkgs.find(pk=>toN(pk.weight)>=46);
    if(!hasBrand&&!overweightPkg&&facturable>0){const facturableBill=Math.max(facturable,minKgAereo);const fleteRate=getFleteRate(svcAereoDe(origin),facturableBill);const flete=facturableBill*fleteRate;
      const certFlete=isRI?(totWeight*certAerReal):(facturableBill*certAerFict);
      const seguro=seguroCarga({fob:totalFob,certFlete,kg:totWeight}).seguro;const battExtra=hasBattery?facturableBill*bateriaUsdKg(isRI):0; // desde 25/09/2026: USD 1/kg para todos
      const validProds=products.filter(p=>toN(p.unit_price)>0);
      const taxUnitPrices=floorTaxUnitPrice(validProds);
      const taxFob=validProds.reduce((s,p,i)=>s+taxUnitPrices[i]*(toN(p.quantity)||1),0);
      const totalCif=taxFob+certFlete+(taxFob+certFlete)*0.01;
      const items=validProds.map((p,i)=>calcItemTaxes(p,certFlete,false,totalCif,taxUnitPrices[i]));
      const totalImp=items.reduce((s,it)=>s+it.totalImp,0);
      // Recargo por sobrepeso del courier: USD 40 por pieza si el bulto pesa más de 24 kg o su
      // girth (lado más largo + 2×(los otros dos)) supera 260 cm. Ítem separado, no dentro del flete.
      const owPieces=pkgs.reduce((n,pk)=>{const q=(toN(pk.qty)||1);const gw=toN(pk.weight);const l=toN(pk.length),w=toN(pk.width),h=toN(pk.height);const mx=Math.max(l,w,h);const girth=l&&w&&h?mx+2*(l+w+h-mx):0;return n+((gw>24||girth>260)?q:0);},0);
      const overweightSurcharge=owPieces*40; // USD 40 por pieza desde el 03/10/2026
      const itemsExtra=recargoItems(validProds.length); // 26/10/2026: USD 5 por cada ítem de más de 8
      const totalSvc=flete+seguro+battExtra+overweightSurcharge+itemsExtra;
      channels.push({key:"aereo_a_china",name:"Aéreo Courier Comercial",info:transitoAereo,isBlanco:true,
        flete,seguro,battExtra,itemsExtra,overweightSurcharge,owPieces,totalImp,totalSvc,total:totalImp+totalSvc,items,
        pesoBruto:totWeight,pesoVol:volWeightTotal,pesoFact:facturableBill,pkgDetails,unit:`${facturableBill.toFixed(1)} kg`});}

    // Aéreo Integral AC (B) China: OCULTO para clientes (pedido 11/06/2026). El canal
    // sigue existiendo en la calculadora del admin — acá no se ofrece más.

    const blockMaritimoLclRestricted=false; // 16/10/2026: sin restricción por mercadería (ropa/calzado entran como todo)
    // La regla de FOB minimo por m³ (USD 250/m³) se elimino el 03/08/2026 a pedido del usuario:
    // hacia desaparecer el LCL sin explicacion al agregar un bulto (la cotizacion de mochilas
    // caia justo en el borde). El LCL se ofrece por volumen, no por densidad de valor.
    const requiredFobMaritimo=0;
    const blockMaritimoLclLowFob=false;
    // Marítimo LCL/FCL solo a partir de 0,50 m³ (bajó de 0,90 el 10/08/2026) — por debajo,
    // únicamente Marítimo Integral AC. El LCL factura mínimo 1 m³ (USD 600 a tarifa estándar).
    const blockMaritimoLclMinCbm=totCBM>0&&totCBM<0.5;

    // Marítimo Carga LCL/FCL (A) — SIEMPRE ficticio. Omitido si hay marca.
    // Si totCBM>0 hay dimensiones cargadas (noDims puede haber quedado true del UX previo, lo ignoramos).
    if(conLcl&&!hasBrand&&!blockMaritimoLclRestricted&&!blockMaritimoLclLowFob&&!blockMaritimoLclMinCbm&&totCBM>0){const cbmFact=Math.max(totCBM,1);const fleteRate=getFleteRate("maritimo_a_china",cbmFact);const flete=cbmFact*fleteRate;
      const certFlete=totCBM*certMarFict;
      const seguro=seguroCarga({fob:totalFob,certFlete,kg:totWeight}).seguro;
      const validProdsMar=products.filter(p=>toN(p.unit_price)>0);
      const taxUnitPricesMar=floorTaxUnitPrice(validProdsMar);
      const items=validProdsMar.map((p,i)=>calcItemTaxes(p,certFlete,true,0,taxUnitPricesMar[i]));
      const totalImp=items.reduce((s,it)=>s+it.totalImp,0);const totalSvc=flete+seguro;
      channels.push({key:"maritimo_a_china",name:"Marítimo Carga LCL/FCL",info:"",isBlanco:true,isMar:true,
        flete,seguro,totalImp,totalSvc,total:totalImp+totalSvc,items,cbm:totCBM,unit:`${totCBM.toFixed(4)} CBM`});}

    // Marítimo Integral AC (B) — siempre disponible.
    // Si totCBM>0 hay dimensiones cargadas. No chequeamos noDims porque puede estar en true por edge UX.
    if(totCBM>0&&!pkBd){const fleteRate=getFleteRate("maritimo_b",totCBM);let flete=totCBM*fleteRate;const sur=getSurcharge("maritimo_b",totalFob,totCBM);
      // Mínimo de servicio del Integral: USD 100 (10/08/2026). Se ajusta el flete para que
      // las líneas sumen el total.
      let negroTotal=flete+sur.amt;
      if(negroTotal>0&&negroTotal<100){flete+=100-negroTotal;negroTotal=100;}
      // Reglas de visibilidad (10/08/2026):
      //  - RI desde China: el Integral solo se ofrece con carga < 0,5 m³. Con 0,5+ va por LCL/FCL.
      //  - No-RI con 0,5+ m³: se muestra UNA sola opción marítima, la más barata (Integral o
      //    LCL/FCL con su mínimo de 1 m³). Con menos de 0,5 solo existe el Integral.
      const mBlanco=channels.find(c=>c.key==="maritimo_a_china");
      let hideNegro=false;
      if(conLcl&&isRI){
        hideNegro=totCBM>=0.5;
      }else if(conLcl&&totCBM>=0.5&&mBlanco){
        if(mBlanco.total<negroTotal)hideNegro=true;
        else channels.splice(channels.indexOf(mBlanco),1); // gana el Integral: fuera el LCL
      }
      if(!hideNegro)channels.push({key:"maritimo_b",name:"Marítimo Integral AC",info:"",isBlanco:false,
        flete,surcharge:sur.amt,surchargePct:sur.pct,total:negroTotal,cbm:totCBM,unit:`${totCBM.toFixed(4)} CBM`});}
    setResults({channels,totWeight,totCBM,blockMaritimoLclRestricted,blockMaritimoLclLowFob,blockMaritimoLclMinCbm,requiredFobMaritimo,isRestricted,totalFob});setStep(4);
  };

  // Política de envíos:
  // - Cliente de CABA: ofrece "Retiro por Oficina" + "Envío CABA" (precio fijo según peso).
  // - Cliente fuera de CABA (GBA, provincia BA, interior): ofrece "Retiro por Oficina" + "Envío a coordinar"
  //   (sin precio, se cotiza por separado vía Andreani / OCA / acordado con el cliente).
  const getShipCost=(zone,weight)=>{if(zone==="oficina"||zone==="coordinar")return 0;const ranges=[[25,config.envio_caba_0_25||20],[50,config.envio_caba_25_50||30],[100,config.envio_caba_50_100||50],[Infinity,config.envio_caba_100||75]];let cost=0;for(const[max,amt]of ranges){if(weight<max){cost=amt;break;}}return cost;};
  const clientIsCABA=(()=>{if(!client)return false;const c=(client.city||"").toLowerCase();const p=(client.province||"").toLowerCase();return c.includes("capital")||c.includes("caba")||p.includes("capital")||p==="caba";})();
  // Mantengo clientZone para retrocompat (otros lados del código pueden usarlo).
  const clientZone=clientIsCABA?"caba":(client?"interior":null);
  const autoDelivLabel=(()=>{if(delivery==="oficina")return t("calc.pickupOfficeFree");if(delivery==="coordinar")return t("calc.deliveryTBD");const{totWeight}=calcTotals();const cost=getShipCost(delivery,totWeight);return `Envío CABA (USD ${cost})`;})();
  const DELIV={oficina:t("calc.pickupOfficeFree"),caba:t("calc.shipCaba"),coordinar:t("calc.deliveryTBD")};
  const [savedMsg,setSavedMsg]=useState("");
  // Tiempo de tránsito por canal (para la lista de resultados y la cotización guardada).
  const transitOf=ch=>esPkBd(origin)&&ch?.key==="aereo_a_china"?"":ch?.info||({aereo_a_china:origin==="USA"?"3-5 días hábiles":"7-10 días hábiles",maritimo_a_china:"60-70 días",maritimo_b:origin==="USA"?"40 días":"60-70 días",aereo_b_usa:"48-72 hs",aereo_b_spain:"5-7 días hábiles"})[ch?.key]||"";
  // Guardado automático (11/09/2026): al llegar a Resultados se guarda UNA cotización con todas las
  // alternativas (channel_alternatives). Si el cliente vuelve atrás y recalcula, se actualiza la misma
  // fila. "Nueva cotización" resetea el id y la próxima crea otra fila.
  const savedQuoteIdRef=useRef(null);
  const [savedQuoteNum,setSavedQuoteNum]=useState(null); // AGC-xxxxx de la cotización guardada (va en el WhatsApp)
  const saveChainRef=useRef(Promise.resolve());
  // Desglose línea por línea de cada vía (se guarda en channel_alternatives.detail: lo lee Mis cotizaciones y el link público).
  const detailOf=(ch)=>{const its=ch.items||[];const sm=f=>its.reduce((a,it)=>a+Number(f(it)||0),0);const d=[];
    if(ch.isBlanco){d.push(["Flete internacional",Number(ch.flete||0)]);if(Number(ch.battExtra)>0)d.push(["Recargo por baterías",Number(ch.battExtra)]);if(Number(ch.itemsExtra)>0)d.push(["Recargo por ítems de factura",Number(ch.itemsExtra)]);if(Number(ch.overweightSurcharge)>0)d.push(["Recargo por sobrepeso",Number(ch.overweightSurcharge)]);d.push(["Seguro",Number(ch.seguro||0)]);d.push(["Derechos de importación",sm(it=>it.derechos)]);d.push(["Tasa estadística",sm(it=>it.tasa_e)]);d.push(["IVA",sm(it=>it.iva)]);if(sm(it=>it.internos)>0.005)d.push(["Impuestos internos",sm(it=>it.internos)]);if(ch.isMar){d.push([`IVA adicional (${Math.round(TASA_IVA_ADICIONAL*100)}%)`,sm(it=>it.ivaAdic||0)]);d.push([`Ganancias · IIGG (${Math.round(TASA_IIGG*100)}%)`,sm(it=>it.iigg||0)]);d.push([`Ingresos brutos · IIBB (${Math.round(TASA_IIBB*100)}%)`,sm(it=>it.iibb||0)]);}else{d.push(["Gasto documental",sm(it=>it.desembolso)]);if(sm(it=>it.ivaDesemb)>0)d.push(["IVA sobre gasto documental",sm(it=>it.ivaDesemb)]);}}
    else{d.push([ch.key==="maritimo_a_china"?"Servicio marítimo de importación":"Servicio integral de importación",Number(ch.flete||0)+Number(ch.surcharge||0)]);if(Number(ch.battExtra)>0)d.push(["Recargo por baterías",Number(ch.battExtra)]);if(Number(ch.overweightSurcharge)>0)d.push(["Recargo por sobrepeso",Number(ch.overweightSurcharge)]);}
    return d.map(([l,v])=>[l,Math.round(v*100)/100]);};
  const buildQuoteBody=(channels,chosen)=>{
    const{totWeight,totCBM}=calcTotals();const delivCost=getShipCost(delivery,totWeight);
    const productsToSave=products.map(p=>({...p,unit_price:toN(p.unit_price),quantity:toN(p.quantity)||1}));
    const calc=channels.filter(c=>!c.noCalc);
    const alts=calc.map(ch=>({key:ch.key,name:ch.name,info:transitOf(ch),totalAbonar:ch.total+delivCost,flete:Number(ch.flete||0)+Number(ch.surcharge||0),seguro:Number(ch.seguro||0),totalTax:Number(ch.totalImp||0),shipCost:delivCost,overweight:Number(ch.overweightSurcharge||0),detail:detailOf(ch),isBlanco:!!ch.isBlanco}));
    const main=chosen||(calc.length?calc.reduce((a,b)=>a.total<b.total?a:b):null);
    return{client_id:client?.id||null,client_name:client?`${client.first_name} ${client.last_name}`:"Anónimo",client_code:client?.client_code||"—",origin,channel_key:main?.key||null,channel_name:main?.name||null,products:productsToSave,packages:pkgs,delivery,total_fob:totalFob,total_weight:totWeight,total_cbm:totCBM,total_cost:main?main.total+delivCost:0,channel_alternatives:alts,has_battery:!!hasBattery,expires_at:new Date(Date.now()+15*864e5).toISOString(),...(chosen?{client_selected_channel:chosen.key}:{})};
  };
  // dq() NO lanza en error HTTP: devuelve el cuerpo de la respuesta. PostgREST contesta
  // {code, message, details} y eso no es un array, asi que el `id` quedaba null, el catch
  // nunca corria y el fallo era invisible. Entre el 12 y el 14/09/2026 se perdieron todas
  // las cotizaciones del portal asi (el trigger de numeracion chocaba contra el indice
  // unico) sin un solo log. De aca en adelante un guardado que falla se ve y se avisa.
  const errorDeApi=(r)=>{
    if(Array.isArray(r))return null;
    if(r&&typeof r==="object"&&(r.message||r.code))return `${r.code||""} ${r.message||""}`.trim();
    return null;
  };
  const persistQuote=(body)=>{
    saveChainRef.current=saveChainRef.current.then(async()=>{
      try{
        if(savedQuoteIdRef.current){
          const r=await dq("quotes",{method:"PATCH",token,filters:`?id=eq.${savedQuoteIdRef.current}&select=id`,body,headers:{Prefer:"return=representation"}});
          const err=errorDeApi(r);if(err)throw new Error(err);
          // Un PATCH que no toca ninguna fila (RLS sin permiso de update, o la fila borrada)
          // vuelve como [] y no como error: el 18/10/2026 GABMIR recalculó y el WhatsApp
          // decía USD 2.500 mientras la base guardaba la primera cuenta. En ese caso se crea
          // una cotización nueva en vez de perder la actual.
          if(Array.isArray(r)&&r.length===0){console.warn("[cotizaciones] el update no tocó la fila, se crea otra");savedQuoteIdRef.current=null;}
        }
        if(!savedQuoteIdRef.current){
          const r=await dq("quotes",{method:"POST",token,body,headers:{Prefer:"return=representation"}});
          const err=errorDeApi(r);if(err)throw new Error(err);
          const id=Array.isArray(r)&&r[0]?r[0].id:null;
          if(!id)throw new Error("la base no devolvio la cotizacion creada");
          savedQuoteIdRef.current=id;setSavedQuoteNum(r[0].quote_number?`AGC-${String(r[0].quote_number).padStart(5,"0")}`:null);
        }
      }catch(e){
        console.error("[cotizaciones] no se pudo guardar:",e?.message||e);
        toast(t("quotes.saveFailed"),"error");
        avisarAdmin(token,{title:"⚠️ No se pudo guardar una cotización del portal",body:`${client?.client_code||"?"} (${client?.first_name||""}): ${e?.message||"error desconocido"}`,url:"/admin"});
      }
    });
    return saveChainRef.current;
  };
  useEffect(()=>{if(step===4&&results?.channels?.some(c=>!c.noCalc))persistQuote(buildQuoteBody(results.channels));},[results]); // eslint-disable-line react-hooks/exhaustive-deps
  const saveQuote=(ch)=>{if(!results?.channels||ch?.noCalc)return;const guardado=persistQuote(buildQuoteBody(results.channels,ch));
    // La cotización ya suele estar guardada (se guarda sola al ver el resultado): se avanza sin esperar. Si no, apenas se guarda.
    if(savedQuoteIdRef.current)avanzarCotizacion(token,savedQuoteIdRef.current,ch.key);else guardado.then(()=>avanzarCotizacion(token,savedQuoteIdRef.current,ch.key));};
  // Editar una cotización guardada: carga productos, bultos y origen; el recálculo actualiza la misma fila.
  useEffect(()=>{if(!preset)return;
    const prods=(typeof preset.products==="string"?JSON.parse(preset.products):preset.products)||[];
    const pk=(typeof preset.packages==="string"?JSON.parse(preset.packages):preset.packages)||[];
    setResults(null);setExpandedCh(null);setOrigin(preset.origin||"China");setHasBattery(preset.has_battery??false);setStep(1);
    setProducts(prods.length?prods.map(p=>({type:p.type||"general",description:p.description||"",unit_price:p.unit_price!=null?String(p.unit_price).replace(".",","):"",quantity:p.quantity!=null?String(p.quantity):"1",ncm:p.ncm||null,ncmLoading:false,ncmError:false,ncm_hint:p.ncm_hint||""})):[{type:"general",description:"",unit_price:"",quantity:"1",ncm:null,ncmLoading:false,ncmError:false,ncm_hint:""}]);
    setPkgs(pk.length?pk.map(x=>({qty:x.qty!=null?String(x.qty):"1",length:x.length!=null?String(x.length):"",width:x.width!=null?String(x.width):"",height:x.height!=null?String(x.height):"",weight:x.weight!=null?String(x.weight):"",product_ids:Array.isArray(x.product_ids)?x.product_ids:null})):[{qty:"1",length:"",width:"",height:"",weight:"",product_ids:null}]);
    setNoDims(!pk.some(x=>Number(x.length)>0&&Number(x.width)>0&&Number(x.height)>0)&&pk.some(x=>Number(x.weight)>0));
    savedQuoteIdRef.current=preset.id||null;setSavedQuoteNum(preset.quote_number?`AGC-${String(preset.quote_number).padStart(5,"0")}`:null);
    if(typeof window!=="undefined")window.scrollTo({top:0,behavior:"smooth"});
  },[preset]); // eslint-disable-line react-hooks/exhaustive-deps
  // Una sola pantalla (11/09/2026): si el cliente toca cualquier dato después de calcular, los
  // resultados se ocultan hasta que vuelva a calcular; al calcular, se scrollea a Resultados.
  const resultsRef=useRef(null);
  useEffect(()=>{if(results){setResults(null);setExpandedCh(null);}},[products,pkgs,delivery,hasBattery,noDims,origin]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(()=>{if(results&&resultsRef.current)resultsRef.current.scrollIntoView({behavior:"smooth",block:"start"});},[results]);
  // Mensaje de WhatsApp (rehecho el 18/10/2026): habla el cliente, no va dirigido a Bautista, lleva el
  // número de cotización para encontrarla en el admin y el desglose de lo que paga. Sin bandera
  // emoji: en WhatsApp de escritorio salía como "�".
  const makeWAMsg=(ch)=>{const{totWeight,totCBM}=calcTotals();const name=client?`${client.first_name||""} ${client.last_name||""}`.trim():"";const code=client?.client_code||"—";const isAereo=ch.key?.includes("aereo");const delivCost=getShipCost(delivery,totWeight);const total=ch.total+delivCost;
    const usdF=v=>`USD ${Number(v||0).toLocaleString("es-AR",{minimumFractionDigits:2,maximumFractionDigits:2})}`;
    const cant=isAereo?`${totWeight.toLocaleString("es-AR",{minimumFractionDigits:2,maximumFractionDigits:2})} kg`:`${totCBM.toFixed(4)} m³`;
    const entrega=delivery==="oficina"?"Retiro por oficina (gratis)":delivery==="coordinar"?"Envío a coordinar":`Envío a domicilio CABA (${usdF(delivCost)})`;
    const desglose=ch.isBlanco?`\n   · Impuestos: ${usdF(ch.totalImp||0)}\n   · ${ch.key==="maritimo_a_china"?"Servicio marítimo":"Flete internacional"}: ${usdF(ch.flete||0)}\n   · Seguro: ${usdF(ch.seguro||0)}${Number(ch.battExtra)>0?`\n   · Baterías: ${usdF(ch.battExtra)}`:""}${Number(ch.overweightSurcharge)>0?`\n   · Sobrepeso: ${usdF(ch.overweightSurcharge)}`:""}${delivCost>0?`\n   · Envío: ${usdF(delivCost)}`:""}`:"";
    return encodeURIComponent(`Hola! Hice una cotización en el portal y quiero avanzar con la importación 🚀\n\n📋 Cotización *${savedQuoteNum||"nueva"}* · Cliente *${code}*${name?` (${name})`:""}\n\n🌏 Origen: *${origin}*\n📦 Mercadería: *${prodSummary}*\n💰 Valor de la mercadería: *${usdF(totalFob)}*\n${isAereo?"✈️":"🚢"} Vía: *${ch.name}* · ${cant}\n🏠 Entrega: *${entrega}*\n\n💵 *Costo de importación: ${usdF(total)}*${desglose}\n\n¿Cómo seguimos?`);};

  const usd=v=>`USD ${v.toLocaleString("es-AR",{minimumFractionDigits:2,maximumFractionDigits:2})}`;
  const row=(l,v,bold,accent)=><div style={{display:"flex",justifyContent:"space-between",padding:"5px 0",...(bold?{borderTop:"1px solid rgba(255,255,255,0.08)",marginTop:4,paddingTop:8}:{})}}><span style={{fontSize:12,color:bold?"#fff":"rgba(255,255,255,0.45)",fontWeight:bold?700:400}}>{l}</span><span style={{fontSize:12,fontWeight:bold?700:600,color:accent?IC:bold?"#fff":"rgba(255,255,255,0.7)"}}>{usd(v)}</span></div>;

  // ───────────────────────── UI (rediseño 11/09/2026 v4: una sola pantalla progresiva, resultados en vista aparte, rentabilidad separada) ─────────────────────────
  const HAIR="1px solid rgba(255,255,255,0.13)";
  const PANEL={background:"linear-gradient(180deg, rgba(13,24,45,0.96), rgba(8,16,32,0.96))",border:HAIR,borderRadius:16,padding:"22px 24px",marginBottom:14,boxShadow:"0 14px 34px rgba(0,0,0,0.28)"};
  const LBL={fontSize:11,fontWeight:700,letterSpacing:"0.1em",textTransform:"uppercase",color:"#fff",margin:0};
  const SUB="rgba(255,255,255,0.8)";
  const SKY="#8CC8F5";
  const INP={width:"100%",boxSizing:"border-box",height:40,padding:"0 12px",fontSize:14,border:"1px solid rgba(255,255,255,0.2)",borderRadius:9,background:"rgba(255,255,255,0.07)",color:"#fff",outline:"none",fontVariantNumeric:"tabular-nums",transition:"border-color 150ms, background 150ms",textAlign:"center"};
  const onF=e=>{e.target.style.borderColor="rgba(232,208,152,0.85)";e.target.style.background="rgba(255,255,255,0.1)";};
  const onB=e=>{e.target.style.borderColor="rgba(255,255,255,0.2)";e.target.style.background="rgba(255,255,255,0.07)";};
  const decOk=v=>v===""||/^\d*[.,]?\d*$/.test(v);
  const numIn=({value,onChange,placeholder,disabled,style,className})=><input className={className} type="text" inputMode="decimal" disabled={disabled} value={value||""} onChange={e=>{if(decOk(e.target.value))onChange(e.target.value);}} placeholder={placeholder} style={{...INP,...(disabled?{opacity:0.35,cursor:"not-allowed"}:{}),...style}} onFocus={onF} onBlur={onB}/>;
  const fmt2=v=>Number(v||0).toLocaleString("es-AR",{minimumFractionDigits:2,maximumFractionDigits:2});
  const SMALL_GHOST={height:32,padding:"0 12px",fontSize:12,fontWeight:600,borderRadius:8,border:"1px solid rgba(255,255,255,0.24)",background:"rgba(255,255,255,0.1)",color:"#fff",cursor:"pointer",whiteSpace:"nowrap",display:"inline-flex",alignItems:"center",gap:6,textDecoration:"none"};
  const SMALL_GOLD={...SMALL_GHOST,border:"1px solid rgba(232,208,152,0.55)",background:"rgba(184,149,106,0.16)",color:GOLD_LIGHT};
  const btnGhost=(label,onClick)=><button onClick={onClick} style={{padding:"11px 18px",fontSize:13,fontWeight:600,borderRadius:10,background:"rgba(255,255,255,0.09)",color:"#fff",border:"1px solid rgba(255,255,255,0.22)",cursor:"pointer"}}>{label}</button>;
  const btnGold=(label,onClick,disabled)=><button onClick={onClick} disabled={disabled} style={{padding:"12px 26px",fontSize:13.5,fontWeight:800,borderRadius:10,border:`1px solid ${GOLD_DEEP}`,cursor:disabled?"not-allowed":"pointer",background:GOLD_GRADIENT,color:"#0A1628",opacity:disabled?0.4:1,boxShadow:disabled?"none":GOLD_GLOW_STRONG}}>{label}</button>;
  const delBtn=(onClick,disabled)=><button onClick={onClick} disabled={disabled} title="Quitar" style={{width:32,height:32,borderRadius:8,border:HAIR,background:"rgba(255,255,255,0.06)",color:"rgba(255,255,255,0.8)",cursor:disabled?"default":"pointer",fontSize:16,lineHeight:1,opacity:disabled?0.25:1,flexShrink:0}}>×</button>;
  const lockedRow=(label)=><div style={{...PANEL,padding:"14px 24px",opacity:0.5,boxShadow:"none"}}><p style={{...LBL,color:"rgba(255,255,255,0.6)"}}>{label}</p></div>;
  // China y USA comparten todo el flujo: NCM, pregunta de baterias y Courier comercial.
  const isChina=origin==="China"||origin==="USA"||esPkBd(origin);
  const isRI=client?.tax_condition==="responsable_inscripto";
  const battRate=bateriaUsdKg(isRI);
  const flagOf=o=>o==="China"?"🇨🇳":o==="España"?"🇪🇸":"🇺🇸";
  const chTitle=ch=>({aereo_a_china:[t("calc.air"),"Courier comercial"],maritimo_a_china:[t("calc.sea"),"Carga FCL/LCL"],maritimo_b:[t("calc.sea"),"Integral AC"],aereo_b_spain:[t("calc.air"),"Integral AC"],aereo_b_usa:[t("calc.air"),"Integral AC"]})[ch.key]||[ch.key?.includes("aereo")?t("calc.air"):t("calc.sea"),ch.name];
  const resetAll=()=>{setResults(null);setOrigin("");setStep(0);setProducts([{type:"general",description:"",unit_price:"",quantity:"1",ncm:null,ncmLoading:false,ncmError:false,ncm_hint:""}]);setPkgs([{qty:"1",length:"",width:"",height:"",weight:"",product_ids:null}]);setNoDims(false);setDelivery("oficina");setHasBattery(null);setExpandedCh(null);savedQuoteIdRef.current=null;setSavedQuoteNum(null);if(typeof window!=="undefined")window.scrollTo({top:0,behavior:"smooth"});};
  const pickOrigin=k=>{if(k===origin)return;setOrigin(k);setHasBattery(null);setResults(null);setExpandedCh(null);setStep(1);};
  const PROD_COLS=isChina?"1fr 110px 90px 150px 170px":"1fr 110px 90px 230px";
  const validIdx=products.map((p,i)=>toN(p.unit_price)>0?i:-1).filter(i=>i>=0);
  const multi=validIdx.length>1;
  const PK_COLS=multi?"minmax(240px,1.2fr) 72px 1fr 1fr 1fr 1fr 34px 330px":"72px 1fr 1fr 1fr 1fr 34px 330px";
  const [pkOpen,setPkOpen]=useState(null); // índice del bulto con el desplegable de mercaderías abierto
  const [helpOpen,setHelpOpen]=useState(false);
  const helpShownRef=useRef(false);const helpThenOpenRef=useRef(null);
  const openPkDropdown=(i)=>{if(!helpShownRef.current){helpShownRef.current=true;try{const k=`ac_calc_help_${client?.id||"anon"}`;const n=Number(localStorage.getItem(k)||0);if(n<3){localStorage.setItem(k,String(n+1));helpThenOpenRef.current=i;setHelpOpen(true);return;}}catch{}}setPkOpen(i);};
  const closeHelp=()=>{setHelpOpen(false);if(helpThenOpenRef.current!=null){setPkOpen(helpThenOpenRef.current);helpThenOpenRef.current=null;}};
  useEffect(()=>{if(delivery!=="oficina")setDelivery("oficina");},[delivery]); // sin bloque de entrega: el envío a domicilio se habla cuando llega la carga
  const pkIds=pk=>Array.isArray(pk.product_ids)?pk.product_ids.filter(i=>validIdx.includes(i)):[];
  const pkChosen=pk=>Array.isArray(pk.product_ids); // null/undefined = todavía no eligió; [] = t("op.variousUnassigned") explícito
  const togglePkProd=(i,idx)=>setPkgs(p=>p.map((x,j)=>{if(j!==i)return x;const cur=pkIds(x);return{...x,product_ids:cur.includes(idx)?cur.filter(k=>k!==idx):[...cur,idx]};}));
  const clearPkProd=(i)=>setPkgs(p=>p.map((x,j)=>j===i?{...x,product_ids:[]}:x));

  // Desbloqueo progresivo
  const hasPriced=validIdx.length>0;
  const sinNcm=isChina?products.filter(p=>p.description?.trim()&&!p.ncm&&!p.ncmLoading):[];
  const pendingClass=isChina&&products.some(p=>toN(p.unit_price)>0&&!p.ncm);
  const pkgOk=pkgs.some(p=>toN(p.weight)>0||(toN(p.length)>0&&toN(p.width)>0&&toN(p.height)>0));
  const anyAssigned=multi&&pkgs.some(pk=>pkIds(pk).length>0);
  const unassignedProds=anyAssigned?validIdx.filter(idx=>!pkgs.some(pk=>pkIds(pk).includes(idx))):[];
  const pkgsSinElegir=multi&&pkgs.some(pk=>!pkChosen(pk));
  const unlockProducts=!!origin&&(!isChina||hasBattery!==null);
  const canCalc=unlockProducts&&hasPriced&&!pendingClass&&pkgOk&&unassignedProds.length===0&&!pkgsSinElegir;
  const tot=calcTotals();
  const volWins=!noDims&&tot.totVol>tot.totWeight;
  const owPk=pkgs.find(pk=>toN(pk.weight)>=46);
  const doCalc=()=>origin==="España"?calculateSpain():calculateChina();

  // ── Costo por producto puesto en Argentina ──
  // Impuestos: por producto (items del canal). Servicio (flete, seguro, recargos): prorrateado por el
  // peso facturable (aéreo) o m³ (marítimo) de los bultos asignados a cada mercadería (si un bulto tiene
  // varias, se reparte entre ellas por FOB). Sin asignación → todo se reparte por valor FOB.
  const costPerProduct=(ch)=>{
    const valid=validIdx.map(i=>({p:products[i],i}));
    if(!valid.length)return[];
    const isAereo=ch.key.includes("aereo");
    const fobOf=({p})=>toN(p.unit_price)*(toN(p.quantity)||1);
    const fobTot=valid.reduce((s,v)=>s+fobOf(v),0)||1;
    const wOf=pk=>{const q=toN(pk.qty)||1,l=toN(pk.length),w=toN(pk.width),h=toN(pk.height),gw=toN(pk.weight);const dims=!noDims&&l&&w&&h;return isAereo?Math.max(gw*q,dims?((l*w*h)/5000)*q:0):(dims?((l*w*h)/1e6)*q:0);};
    const assigned={};let unassigned=0,wTot=0;
    pkgs.forEach(pk=>{const w=wOf(pk);wTot+=w;const ids=multi?pkIds(pk):[];if(!ids.length){unassigned+=w;return;}const sub=valid.filter(v=>ids.includes(v.i));const subFob=sub.reduce((s,v)=>s+fobOf(v),0)||1;sub.forEach(v=>{assigned[v.i]=(assigned[v.i]||0)+w*(fobOf(v)/subFob);});});
    const items=ch.items||[];
    const impOf=(k)=>ch.isBlanco?Number(items[k]?.totalImp||0):0;
    const service=Number(ch.total||0)-(ch.isBlanco?items.reduce((s,it)=>s+Number(it.totalImp||0),0):0);
    return valid.map((v,k)=>{const fobShare=fobOf(v)/fobTot;const share=wTot>0?((assigned[v.i]||0)+unassigned*fobShare)/wTot:fobShare;const qty=toN(v.p.quantity)||1;const imp=service*share+impOf(k);const fob=fobOf(v);
      return{desc:v.p.description||`Producto ${v.i+1}`,qty,fob,fobUnit:fob/qty,imp,impUnit:imp/qty,total:fob+imp,totalUnit:(fob+imp)/qty};});
  };

  // ══════════ VISTA RESULTADOS ══════════
  if(results){
    const delivCost=getShipCost(delivery,tot.totWeight);
    const chans=results.channels||[];const calc=chans.filter(c=>!c.noCalc);
    const cheapest=calc.length?calc.reduce((a,b)=>a.total<b.total?a:b):null;
    const facturable=Math.max(tot.totWeight,noDims?0:tot.totVol);
    // Vías no disponibles: se muestran igual, con el motivo (solo dos motivos posibles).
    const hasAereo=calc.some(c=>c.key.includes("aereo")),hasMar=calc.some(c=>c.key.includes("maritimo"));
    const noDimsReason=noDims||tot.totCBM===0;
    const unavailable=[];
    if(isChina&&!hasAereo)unavailable.push({key:"aereo_a_china",name:"Aéreo Courier Comercial",motivo:owPk?<>Uno de los bultos de tu envío ({fmt2(toN(owPk.weight))} kg) supera los 50 kg por pieza.<br/>{t("calc.courierMax50")}<br/>{t("calc.courierSplit")}</>:t("calc.noWeightDims")});
    // Sin marítimo: no se nombra el canal (se ofrece uno solo de los dos según las reglas) y se
    // explica el motivo concreto.
    const motivoMar=noDimsReason?t("calc.noDimsSea"):(esPkBd(origin)||origin==="España")?t("calc.seaAirOnlyOrigin",{o:origin}):t("calc.noSeaForCargo");
    if(!hasMar)unavailable.push({key:"maritimo",name:null,motivo:motivoMar});
    const ordered=[...calc.filter(c=>c.key.includes("aereo")),...calc.filter(c=>!c.key.includes("aereo"))];
    const RES_PANEL={...PANEL,padding:"24px"};
    const line=(l,v,opts={})=><div style={{display:"flex",justifyContent:"space-between",alignItems:"baseline",gap:12,padding:opts.total?"12px 0 0":"7px 0",borderTop:opts.total?"1px solid rgba(255,255,255,0.22)":"none",marginTop:opts.total?8:0}}><span style={{fontSize:opts.total?14:13,color:"#fff",fontWeight:opts.total?700:500,opacity:opts.total?1:0.92,minWidth:0}}>{l}<Pista on={ayuda}>{opts.h}</Pista></span><span style={{fontSize:opts.total?18:13.5,fontWeight:opts.total?800:600,color:opts.total?GOLD_LIGHT:"#fff",fontVariantNumeric:"tabular-nums",whiteSpace:"nowrap"}}>{usd(v)}</span></div>;
    const sum=(items,f)=>items.reduce((s,it)=>s+Number(f(it)||0),0);
    const BOX={padding:"6px 16px 12px",borderRadius:12,background:"rgba(255,255,255,0.05)",border:"1px solid rgba(255,255,255,0.14)"};
    const TH=(h,i)=><th key={i} style={{textAlign:i?"right":"left",padding:"8px 8px",fontSize:10,fontWeight:700,letterSpacing:"0.08em",textTransform:"uppercase",color:SKY,borderBottom:"1px solid rgba(255,255,255,0.18)",whiteSpace:"nowrap"}}>{h}</th>;
    const TD=(c,ci,hot,last)=><td key={ci} style={{textAlign:ci?"right":"left",padding:"9px 8px",color:hot?GOLD_LIGHT:"#fff",fontWeight:hot?800:ci?500:600,borderBottom:last?"none":"1px solid rgba(255,255,255,0.1)",fontVariantNumeric:"tabular-nums",whiteSpace:ci?"nowrap":"normal"}}>{c}</td>;
    const breakdown=(ch,total)=>{const its=ch.items||[];return <div style={BOX}>
      {ch.isBlanco?<>
        {line("Flete internacional",ch.flete,{h:t("calc.help.res.flete")})}
        {ch.battExtra>0&&line("Recargo por baterías",ch.battExtra,{h:t("calc.help.res.batt")})}
        {Number(ch.overweightSurcharge||0)>0&&line(t("op.overweight"),ch.overweightSurcharge,{h:t("calc.help.res.overweight")})}
        {line("Seguro",ch.seguro,{h:t("calc.help.res.seguro")})}
        {line(its.length===1?`Derechos de importación (${its[0].drPct}%)`:"Derechos de importación",sum(its,it=>it.derechos),{h:t("calc.help.res.derechos")})}
        {line(its.length===1?`${t("merc.statRate")} (${its[0].tePct}%)`:t("merc.statRate"),sum(its,it=>it.tasa_e),{h:t("calc.help.res.te")})}
        {line(its.length===1?`IVA (${its[0].ivaPct}%)`:"IVA",sum(its,it=>it.iva),{h:t("calc.help.res.iva")})}
        {sum(its,it=>it.internos)>0.005&&line(<>{t("internos.title")}<QueEs titulo={t("internos.title")}>{t("internos.que")}</QueEs></>,sum(its,it=>it.internos))}
        {ch.isMar?<>{line(`IVA adicional (${Math.round(TASA_IVA_ADICIONAL*100)}%)`,sum(its,it=>it.ivaAdic||0),{h:t("calc.help.res.ivaAdic")})}{line(`Ganancias · IIGG (${Math.round(TASA_IIGG*100)}%)`,sum(its,it=>it.iigg||0),{h:t("calc.help.res.iigg")})}{line(`Ingresos brutos · IIBB (${Math.round(TASA_IIBB*100)}%)`,sum(its,it=>it.iibb||0),{h:t("calc.help.res.iibb")})}</>:<>{line("Gasto documental",sum(its,it=>it.desembolso),{h:t("calc.help.res.doc")})}{sum(its,it=>it.ivaDesemb)>0&&line("IVA sobre gasto documental",sum(its,it=>it.ivaDesemb),{h:t("calc.help.res.ivaDoc")})}</>}
        {delivCost>0&&line(t("op.homeDelivery"),delivCost,{h:t("calc.help.res.delivery")})}
      </>:<>
        {line(ch.key==="maritimo_a_china"?t("quotes.seaService"):t("op.integralService"),Number(ch.flete||0)+Number(ch.surcharge||0),{h:t("calc.help.res.allin")})}
        {ch.battExtra>0&&line("Recargo por baterías",ch.battExtra,{h:t("calc.help.res.batt")})}
        {Number(ch.overweightSurcharge||0)>0&&line(t("op.overweight"),ch.overweightSurcharge,{h:t("calc.help.res.overweight")})}
        {delivCost>0&&line(t("op.homeDelivery"),delivCost,{h:t("calc.help.res.delivery")})}
      </>}
      {line("Total",total,{total:true,h:t("calc.help.res.total")})}
      {!ch.isBlanco&&<p style={{fontSize:12,color:SUB,margin:"10px 0 0",lineHeight:1.5}}>{t("calc.allInNote")}</p>}
    </div>;};
    const waMedidaMsg=(()=>{const prodLines=products.filter(p=>(p.description||"").trim()||toN(p.unit_price)>0).map((p,i)=>`🏷️ *Mercadería ${i+1}*\nDescripción: ${p.description||"—"}\nCantidad: ${p.quantity||1}\nValor unitario: USD ${fmt2(toN(p.unit_price))}`).join("\n\n");
      const pkgLines=pkgs.filter(p=>toN(p.weight)>0||toN(p.length)>0).map((p,i)=>{const dims=(toN(p.length)&&toN(p.width)&&toN(p.height))?`${p.length}×${p.width}×${p.height} cm`:t("calc.noDimsShort");return `📦 *Bulto ${i+1}*\nDimensiones: ${dims}\nPeso unitario: ${toN(p.weight)||0} kg\nCantidad: ${p.qty||1}`;}).join("\n\n");
      return encodeURIComponent(`Hola! Coticé en el portal pero mi carga necesita cotización a medida.${prodLines?`\n\n${prodLines}`:""}${pkgLines?`\n\n${pkgLines}`:""}`);})();
    const chHead=(ch,extraRight,sub,dim)=>{const isAereo=ch.key.includes("aereo");const [big,small]=chTitle(ch);return <>
      <span style={{width:44,height:44,borderRadius:12,border:HAIR,background:"rgba(255,255,255,0.08)",display:"flex",alignItems:"center",justifyContent:"center",fontSize:20,flexShrink:0,opacity:dim?0.5:1}}>{isAereo?"✈️":"🚢"}</span>
      <span style={{flex:1,minWidth:0}}>
        <span style={{display:"flex",alignItems:"center",gap:10,flexWrap:"wrap"}}><span style={{fontSize:16,color:"#fff",letterSpacing:"-0.01em",opacity:dim?0.7:1}}><b style={{fontWeight:800,letterSpacing:"0.02em"}}>{big}</b>{small&&<><span style={{color:"rgba(255,255,255,0.45)",margin:"0 8px"}}>—</span><span style={{fontWeight:500}}>{small}</span></>}</span>{extraRight}</span>
        <span style={{display:"block",fontSize:12.5,color:dim?"#fca5a5":SKY,marginTop:4,lineHeight:1.5}}>{sub}</span>
      </span>
    </>;};
    const unavailRow=(list)=>list.map(u=><div key={u.key} className="rs-head" style={{display:"flex",alignItems:"center",gap:16,padding:"18px 20px",border:"1px dashed rgba(248,113,113,0.5)",borderRadius:14,marginTop:10,background:"rgba(248,113,113,0.06)"}}>
      {chHead(u,null,<><strong style={{color:"#f87171"}}>Motivo:</strong> {u.motivo}</>,true)}
      <span style={{fontSize:10,fontWeight:800,letterSpacing:"0.08em",textTransform:"uppercase",padding:"6px 10px",borderRadius:999,background:"rgba(248,113,113,0.16)",color:"#f87171",border:"1px solid rgba(248,113,113,0.5)",whiteSpace:"nowrap"}}>{t("calc.wayUnavailable")}</span>
    </div>);
    const tagPill=(tag)=>{const barata=tag==="cheapest";return <span style={{fontSize:10,fontWeight:800,letterSpacing:"0.08em",textTransform:"uppercase",padding:"4px 9px",borderRadius:999,background:barata?"rgba(34,197,94,0.2)":"rgba(184,149,106,0.24)",color:barata?"#4ade80":GOLD_LIGHT,border:`1px solid ${barata?"rgba(34,197,94,0.5)":"rgba(232,208,152,0.55)"}`}}>{t(barata?"calc.cheapestTag":"calc.fastestTag")}</span>;};
    return <div ref={resultsRef}>
      <div style={{marginBottom:16,display:"flex",alignItems:"center",justifyContent:"space-between",gap:12,flexWrap:"wrap"}}>{btnGhost("← Volver a editar",()=>{setResults(null);setExpandedCh(null);})}<AyudaToggle on={ayuda} set={setAyuda} label={t("calc.help.toggle")}/></div>
      <div style={RES_PANEL}>
        <div className="rs-stats" style={{display:"flex",justifyContent:"center",flexWrap:"wrap",marginBottom:20,padding:"14px 0",borderRadius:12,background:"rgba(255,255,255,0.05)",border:HAIR}}>
          {[["Total FOB",usd(totalFob),t("calc.help.res.fob")],["Peso facturable",facturable>0?`${fmt2(facturable)} kg`:"—",t("calc.help.res.billable")],["Volumen",!noDims&&tot.totCBM>0?`${tot.totCBM.toFixed(3)} m³`:"—",t("calc.help.res.volume")],[t("calc.validUntil"),new Date(Date.now()+15*864e5).toLocaleDateString("es-AR",{day:"2-digit",month:"2-digit",year:"numeric"}),t("calc.help.res.validUntil")]].map(([l,v,h],i)=><div key={i} style={{flex:"1 1 140px",textAlign:"center",padding:"4px 16px",borderLeft:i?"1px solid rgba(255,255,255,0.16)":"none"}}><p style={{...LBL,fontSize:10,color:SKY}}>{l}</p><p style={{margin:"5px 0 0",fontSize:19,fontWeight:800,color:"#fff",fontVariantNumeric:"tabular-nums",letterSpacing:"-0.01em"}}>{v}</p>{ayuda&&<p style={{margin:"4px auto 0",fontSize:11.5,color:"rgba(207,228,247,0.85)",lineHeight:1.45,maxWidth:220}}>{h}</p>}</div>)}
        </div>
        {ordered.map((ch,i)=>{const open=expandedCh===ch.key;const total=ch.total+delivCost;const tag=calc.length>1&&cheapest&&ch.key===cheapest.key?"cheapest":calc.length>1&&ch.key==="aereo_a_china"?"fastest":null;
          const its=ch.items||[];const svc=Number(ch.flete||0)+Number(ch.surcharge||0)+Number(ch.seguro||0)+Number(ch.battExtra||0)+Number(ch.overweightSurcharge||0);const imp=ch.isBlanco?sum(its,it=>it.totalImp):0;
          const half=(l,v,extra)=><div style={{flex:"1 1 260px",padding:"14px 18px",borderRadius:12,border:"1px solid rgba(255,255,255,0.14)",background:"#0B1628",textAlign:"center"}}><p style={{...LBL,fontSize:10.5,color:SKY}}>{l}</p>{v!=null&&<p style={{margin:"6px 0 0",fontSize:18,fontWeight:800,color:"#fff",fontVariantNumeric:"tabular-nums"}}>{usd(v)}</p>}{extra}</div>;
          return <div key={ch.key} style={{border:`1px solid ${open?"rgba(232,208,152,0.65)":"rgba(140,200,245,0.25)"}`,borderRadius:16,marginTop:i?14:0,background:open?"linear-gradient(180deg, rgba(184,149,106,0.14), rgba(184,149,106,0.06))":"linear-gradient(180deg, rgba(140,200,245,0.1), rgba(140,200,245,0.04))",transition:"border-color 150ms",boxShadow:"0 10px 26px rgba(0,0,0,0.28)"}}>
            <div className="rs-head" style={{display:"flex",alignItems:"center",gap:18,padding:"20px 22px 14px"}}>
              {chHead(ch,tag&&tagPill(tag),transitOf(ch)?`Llega en ${transitOf(ch)}`:"Tiempo de tránsito a coordinar",false)}
            </div>
            <div style={{display:"flex",gap:12,flexWrap:"wrap",padding:"0 22px 12px"}}>
              {ch.isBlanco?<>{half(t("quotes.freightIns"),svc)}{half(t("imports.taxes"),imp)}</>:<>{half(ch.key==="maritimo_a_china"?t("quotes.seaService"):t("op.integralService"),svc)}{half("Tarifa ALL IN",null,<p style={{margin:"6px 0 0",fontSize:12.5,color:"#fff",lineHeight:1.5,fontWeight:500}}>{t("calc.closedCost")}</p>)}</>}
            </div>
            <div style={{margin:"0 22px 12px",padding:"14px 20px",borderRadius:12,border:"1px solid rgba(232,208,152,0.55)",background:"rgba(184,149,106,0.16)",display:"flex",alignItems:"center",justifyContent:"space-between",gap:12,flexWrap:"wrap"}}><span style={{fontSize:13,fontWeight:800,color:"#fff",letterSpacing:"0.14em",textTransform:"uppercase"}}>Total</span><span className="rs-price" style={{fontSize:30,fontWeight:900,color:GOLD_LIGHT,fontVariantNumeric:"tabular-nums",letterSpacing:"-0.02em",whiteSpace:"nowrap",lineHeight:1}}><span style={{fontSize:12,fontWeight:700,color:"rgba(255,255,255,0.8)",marginRight:8,letterSpacing:"0.06em"}}>USD</span>{fmt2(total)}</span></div>
            {ch.isBlanco&&<div style={{padding:"0 22px 18px"}}><button onClick={()=>setExpandedCh(open?null:ch.key)} style={{width:"100%",height:44,borderRadius:10,fontSize:13.5,fontWeight:800,letterSpacing:"0.04em",cursor:"pointer",border:"1px solid rgba(140,200,245,0.7)",background:open?SKY:"rgba(140,200,245,0.16)",color:open?"#0A1628":SKY}}>{open?"Ocultar desglose ▲":t("calc.viewBreakdown")+" ▼"}</button></div>}
            {(open||!ch.isBlanco)&&<div style={{padding:"0 22px 20px"}}>
              {ch.isBlanco&&breakdown(ch,total)}
              <div style={{display:"flex",gap:10,marginTop:ch.isBlanco?14:0,flexWrap:"wrap"}}>
                <a href={`https://wa.me/5491125088580?text=${makeWAMsg(ch)}`} onClick={()=>saveQuote(ch)} target="_blank" rel="noopener noreferrer" style={{flex:"1 1 240px",padding:"14px 18px",fontSize:14.5,fontWeight:800,borderRadius:10,background:"#22c55e",color:"#062012",textAlign:"center",textDecoration:"none",letterSpacing:"0.01em",boxShadow:"0 6px 22px rgba(34,197,94,0.35)"}}>{t("calc.goWithThis")}</a>
                <button onClick={()=>printPortalCalcPdf({ch,products,pkgs,origin:origin||results.origin,client,delivCost,codigo:savedQuoteNum})} style={{padding:"13px 18px",fontSize:13,fontWeight:700,borderRadius:10,border:"1px solid rgba(255,255,255,0.32)",background:"rgba(255,255,255,0.14)",color:"#fff",cursor:"pointer"}}>📄 Exportar PDF</button>
              </div>
            </div>}
          </div>;})}
        {unavailRow(unavailable)}
      </div>

      {calc.length===0&&<div style={{...RES_PANEL,textAlign:"center",padding:"32px 24px"}}>
        <p style={{fontSize:14,fontWeight:800,color:"#fff",margin:"0 0 8px",letterSpacing:"0.14em",textTransform:"uppercase"}}>{t("calc.customQuote")}</p>
        <p style={{fontSize:13.5,color:SUB,margin:"0 auto 18px",maxWidth:560,lineHeight:1.6}}>{t("calc.customQuoteDesc")}</p>
        <a href={`https://wa.me/5491125088580?text=${waMedidaMsg}`} target="_blank" rel="noreferrer" style={{display:"inline-block",padding:"13px 28px",fontSize:14.5,fontWeight:800,borderRadius:10,background:"#22c55e",color:"#062012",textDecoration:"none",boxShadow:"0 6px 22px rgba(34,197,94,0.35)"}}>{t("calc.customQuoteCta")}</a>
      </div>}

      {/* Cálculo de costos: separado de la cotización */}
      {calc.length>0&&validIdx.length>0&&<div style={RES_PANEL}>
        <p style={{fontSize:16,fontWeight:800,color:"#fff",margin:"0 0 6px",letterSpacing:"0.14em",textTransform:"uppercase",textAlign:"center"}}>{t("calc.unitCosts")}</p>
        <p style={{fontSize:13,color:SUB,margin:"0 auto 18px",lineHeight:1.5,textAlign:"center",maxWidth:760}}>Cuánto te cuesta cada producto puesto en Argentina según la vía de importación. Costo unitario = lo que le pagás al proveedor (FOB) · Importación = flete, seguro, impuestos y gastos{multi?(anyAssigned?t("calc.proratedByPkg"):t("calc.proratedByFob")):""}.</p>
        <Guia on={ayuda} center style={{margin:"-8px auto 18px"}}>{t("calc.help.res.unit")}</Guia>
        {ordered.map((ch,i)=>{const cpp=costPerProduct(ch);const [big,small]=chTitle(ch);return <div key={ch.key} style={{marginTop:i?16:0}}>
          <p style={{margin:"0 0 8px",fontSize:13.5,color:"#fff"}}><span style={{marginRight:8}}>{ch.key.includes("aereo")?"✈️":"🚢"}</span><b style={{fontWeight:800,letterSpacing:"0.02em"}}>{big}</b><span style={{color:"rgba(255,255,255,0.45)",margin:"0 8px"}}>—</span>{small}</p>
          <div style={{...BOX,padding:"4px 8px",overflowX:"auto"}}><table style={{width:"100%",borderCollapse:"collapse",fontSize:12.5,minWidth:640}}>
            <thead><tr>{["Producto","Cantidad","Costo unitario",t("calc.unitImport"),t("calc.unitLanded"),"Total"].map(TH)}</tr></thead>
            <tbody>{cpp.map((r,ri)=><tr key={ri}>{[r.desc,String(r.qty),usd(r.fobUnit),usd(r.impUnit),usd(r.totalUnit),usd(r.total)].map((c,ci)=>TD(c,ci,ci===4,ri===cpp.length-1))}</tr>)}</tbody>
          </table></div>
        </div>;})}
      </div>}
    </div>;
  }

  // ══════════ VISTA CARGA ══════════
  // Bandera de fondo de cada origen (China, USA, Pakistán, Bangladesh).
  const flagBg=(k)=>k==="China"
    ?<div aria-hidden style={{position:"absolute",inset:0,background:"#C8102E",opacity:0.55}}><span style={{position:"absolute",left:14,top:2,fontSize:42,color:"#FFDE00",lineHeight:1}}>★</span>{[[62,6],[72,16],[72,30],[62,40]].map(([x,y],i)=><span key={i} style={{position:"absolute",left:x,top:y,fontSize:12,color:"#FFDE00",lineHeight:1}}>★</span>)}</div>
    :k==="Pakistán"
    ?<div aria-hidden style={{position:"absolute",inset:0,background:"linear-gradient(90deg,#FFFFFF 0 25%,#01411C 25% 100%)",opacity:0.6}}><span style={{position:"absolute",left:"52%",top:"50%",transform:"translate(-50%,-50%)",width:52,height:52,borderRadius:"50%",boxShadow:"inset 9px -6px 0 0 #fff"}}/><span style={{position:"absolute",left:"60%",top:"18%",fontSize:16,color:"#fff",lineHeight:1}}>★</span></div>
    :k==="Bangladesh"
    ?<div aria-hidden style={{position:"absolute",inset:0,background:"#006A4E",opacity:0.6}}><span style={{position:"absolute",left:"45%",top:"50%",transform:"translate(-50%,-50%)",width:58,height:58,borderRadius:"50%",background:"#F42A41"}}/></div>
    :<div aria-hidden style={{position:"absolute",inset:0,background:"repeating-linear-gradient(180deg,#B22234 0 7.69%,#FFFFFF 7.69% 15.38%)",opacity:0.55}}><div style={{position:"absolute",left:0,top:0,width:"40%",height:"53.8%",background:"#3C3B6E",backgroundImage:"radial-gradient(circle,#fff 1.1px,transparent 1.6px)",backgroundSize:"10px 10px",backgroundPosition:"5px 5px"}}/></div>;
  return <div><div style={{display:"flex",alignItems:"center",justifyContent:"center",gap:14,flexWrap:"wrap",margin:"0 0 22px"}}><h2 style={{fontSize:22,fontWeight:800,color:"#fff",margin:0,letterSpacing:"0.14em",textTransform:"uppercase",textAlign:"center"}}>{t("calc.title")}</h2><AyudaToggle on={ayuda} set={setAyuda} label={t("calc.help.toggle")}/></div>

    {/* País de origen */}
    <div style={PANEL}>
      <p style={{fontSize:14,fontWeight:800,color:"#fff",margin:"0 0 14px",textAlign:"center",letterSpacing:"0.14em",textTransform:"uppercase"}}>{t("calc.originCountry")}</p>
      <Guia on={ayuda} center>{t("calc.help.origin")}</Guia>
      <div className="origin-picker" style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:14,maxWidth:680,margin:"0 auto"}}>{["China","USA","Pakistán","Bangladesh"].map(k=>{const on=origin===k;const dim=!!origin&&!on;return <button key={k} onClick={()=>pickOrigin(k)} style={{position:"relative",overflow:"hidden",height:96,borderRadius:14,border:`2px solid ${on?GOLD_LIGHT:"rgba(255,255,255,0.22)"}`,background:"#0B1628",cursor:"pointer",padding:0,opacity:dim?0.5:1,boxShadow:on?"0 0 0 3px rgba(232,208,152,0.25), 0 12px 28px rgba(0,0,0,0.35)":"0 8px 20px rgba(0,0,0,0.25)",transition:"all 160ms"}}>
        {flagBg(k)}
        <span aria-hidden style={{position:"absolute",inset:0,background:"linear-gradient(180deg, rgba(6,12,24,0.25), rgba(6,12,24,0.7))"}}/>
        <span style={{position:"relative",display:"flex",alignItems:"center",justifyContent:"center",gap:16,height:"100%"}}>
          <span className="origin-name" style={{fontSize:k.length>6?25:32,fontWeight:900,color:"#fff",letterSpacing:k.length>6?"0.14em":"0.22em",textTransform:"uppercase",textShadow:"0 2px 6px rgba(0,0,0,0.95), 0 4px 18px rgba(0,0,0,0.9), 0 0 3px rgba(0,0,0,1)"}}>{k}</span>
        </span>
      </button>;})}</div>
    </div>

    {/* Batería (solo China) */}
    {isChina&&<div style={PANEL}>
      <p style={{fontSize:14,fontWeight:800,color:"#fff",margin:"0 0 14px",textAlign:"center",letterSpacing:"0.14em",textTransform:"uppercase"}}>{t("calc.batteryQ")}</p>
      <Guia on={ayuda} center>{t("calc.help.battery")}</Guia>
      <div className="batt-picker" style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:14,maxWidth:680,margin:"0 auto"}}>{[[true,"⚡",t("calc.batteryYes"),t("calc.batteryYesSub")],[false,"✓",t("calc.batteryNo"),t("calc.batteryNoSub")]].map(([v,ic,l,sub])=>{const on=hasBattery===v;return <button key={String(v)} onClick={()=>setHasBattery(v)} style={{position:"relative",overflow:"hidden",padding:"18px 74px",borderRadius:14,border:`2px solid ${on?GOLD_LIGHT:"rgba(255,255,255,0.22)"}`,background:v?"radial-gradient(220px 120px at 8% 50%, rgba(251,191,36,0.28), rgba(11,22,40,0) 70%), #0B1628":"radial-gradient(220px 120px at 8% 50%, rgba(140,200,245,0.22), rgba(11,22,40,0) 70%), #0B1628",cursor:"pointer",textAlign:"center",boxShadow:on?"0 0 0 3px rgba(232,208,152,0.25), 0 12px 28px rgba(0,0,0,0.35)":"0 8px 20px rgba(0,0,0,0.25)",transition:"all 160ms"}}>
        <span style={{position:"absolute",left:16,top:"50%",transform:"translateY(-50%)",width:44,height:44,borderRadius:"50%",border:`1px solid ${on?"rgba(232,208,152,0.7)":"rgba(255,255,255,0.25)"}`,background:"rgba(255,255,255,0.08)",display:"flex",alignItems:"center",justifyContent:"center",fontSize:v?21:19,color:on?GOLD_LIGHT:"#fff",boxShadow:on&&v?"0 0 18px rgba(232,208,152,0.45)":"none"}}>{ic}</span>
        <span style={{display:"block",fontSize:14,fontWeight:800,color:"#fff",letterSpacing:"0.1em",textTransform:"uppercase"}}>{l}</span><span style={{display:"block",fontSize:12.5,color:SKY,marginTop:3}}>{sub}</span>
      </button>;})}</div>
      {hasBattery===true&&<p style={{fontSize:13,color:"#fff",margin:"20px 0 4px",lineHeight:1.5,textAlign:"center",opacity:0.92}}>{t("calc.batterySurchargeNote")} <strong style={{color:GOLD_LIGHT}}>USD {battRate} por kg</strong> facturable.</p>}
    </div>}

    {/* Productos + bultos */}
    {!unlockProducts?lockedRow(t("calc.productsAndPackages")):(()=>{
      const chip=(l,v,hot)=><div style={{flex:"1 1 120px",padding:"10px 14px",borderRadius:10,border:`1px solid ${hot?"rgba(232,208,152,0.55)":"rgba(255,255,255,0.16)"}`,background:hot?"rgba(184,149,106,0.14)":"rgba(255,255,255,0.05)"}}><p style={{...LBL,fontSize:10,color:hot?GOLD_LIGHT:SKY}}>{l}</p><p style={{margin:"4px 0 0",fontSize:16,fontWeight:700,color:hot?GOLD_LIGHT:"#fff",fontVariantNumeric:"tabular-nums"}}>{v}</p></div>;
      const ncmCell=(p)=>p.ncmLoading?<span style={{fontSize:11.5,color:GOLD_LIGHT,fontWeight:600,whiteSpace:"nowrap"}}>Clasificando…</span>
        :p.ncm?.ncm_code?<span style={{height:40,display:"inline-flex",alignItems:"center",padding:"0 12px",borderRadius:9,background:"rgba(184,149,106,0.16)",border:"1px solid rgba(232,208,152,0.5)",color:GOLD_LIGHT,fontFamily:"'JetBrains Mono',monospace",fontSize:13,fontWeight:600,whiteSpace:"nowrap"}}>{p.ncm.ncm_code==="MANUAL"?"Estimado":p.ncm.ncm_code}{p.ncm.antidumping&&<span title="Antidumping" style={{marginLeft:6,color:"#f87171"}}>⚠</span>}</span>
        :<span style={{height:40,display:"inline-flex",alignItems:"center",padding:"0 12px",borderRadius:9,border:"1px dashed rgba(255,255,255,0.35)",color:"rgba(255,255,255,0.7)",fontSize:11,fontWeight:700,letterSpacing:"0.05em",whiteSpace:"nowrap"}}>PENDIENTE</span>;
      const typeCell=(p,i)=><div style={{display:"inline-flex",background:"rgba(255,255,255,0.06)",border:HAIR,borderRadius:9,padding:2,flex:1,justifyContent:"center"}}>{[["general","Carga general"]].map(([k,l])=><button key={k} onClick={()=>chProd(i,"type",k)} style={{padding:"7px 10px",fontSize:11.5,fontWeight:600,borderRadius:7,border:"none",cursor:"pointer",background:p.type===k?"rgba(184,149,106,0.24)":"transparent",color:p.type===k?GOLD_LIGHT:"rgba(255,255,255,0.75)",whiteSpace:"nowrap"}}>{l}</button>)}</div>;
      return <div style={PANEL}>
        <div style={{display:"flex",alignItems:"center",justifyContent:"space-between",gap:10,marginBottom:12,flexWrap:"wrap"}}>
          <p style={{...LBL,fontSize:13}}>Productos</p>
          <button onClick={addProduct} style={SMALL_GOLD}>+ Producto</button>
        </div>
        <Guia on={ayuda} style={{margin:"0 0 12px"}}>{t("calc.help.products")}</Guia>
        <GuiaCols on={ayuda} items={isChina?[[t("common.description"),t("calc.help.col.desc")],["USD c/u",t("calc.help.col.price")],["Cantidad",t("calc.help.col.qty")],["NCM / HS sugerida",t("calc.help.col.hs")],["NCM Argencargo",t("calc.help.col.ncm")]]:[[t("common.description"),t("calc.help.col.desc")],["USD c/u",t("calc.help.col.price")],["Cantidad",t("calc.help.col.qty")],["Tipo",t("calc.help.col.type")]]}/>
        <div className="pc-head" style={{display:"grid",gridTemplateColumns:PROD_COLS,gap:8,padding:"0 4px 6px"}}>{(isChina?[t("common.description"),"USD c/u","Cantidad","NCM / HS sugerida","NCM Argencargo"]:[t("common.description"),"USD c/u","Cantidad","Tipo"]).map((h,i)=><span key={i} style={{...LBL,fontSize:10,color:SKY,textAlign:i>0?"center":"left",paddingRight:i===(isChina?4:3)?40:0}}>{h}</span>)}</div>
        {products.map((p,i)=><div key={i}>
          <div className="pc-row" style={{display:"grid",gridTemplateColumns:PROD_COLS,gap:8,alignItems:"center",padding:"6px 4px",borderTop:i>0?HAIR:"none"}}>
            <input className="pc-desc" value={p.description||""} onChange={e=>chProd(i,"description",e.target.value)} placeholder={isChina?"Sé específico. Ej: Auriculares inalámbricos bluetooth":t("calc.productPlaceholder")} style={{...INP,textAlign:"left"}} onFocus={onF} onBlur={onB}/>
            {numIn({value:p.unit_price,onChange:v=>chProd(i,"unit_price",v),placeholder:"USD c/u"})}
            {numIn({value:p.quantity,onChange:v=>chProd(i,"quantity",v),placeholder:"Cant."})}
            {isChina&&<input className="pc-hint" value={p.ncm_hint||""} onChange={e=>{const v=e.target.value;if(/^[\d.]*$/.test(v))chProd(i,"ncm_hint",v);}} placeholder="(OPCIONAL)" title={t("merc.hsHint")} style={{...INP,fontFamily:"'JetBrains Mono',monospace",fontSize:13}} onFocus={onF} onBlur={onB}/>}
            <div className={isChina?"pc-tail":"pc-tail pc-tail-full"} style={{display:"flex",alignItems:"center",gap:8,justifyContent:"center",minWidth:0}}>
              {isChina?ncmCell(p):typeCell(p,i)}
              {delBtn(()=>rmProduct(i),products.length<=1)}
            </div>
          </div>
          {isChina&&(()=>{const est=()=>chProd(i,"ncm",{ncm_code:"MANUAL",ncm_description:p.description,import_duty_rate:35,statistics_rate:3,iva_rate:21});const n=p.ncm;
            return <div style={{padding:"0 4px 8px"}}>
              {n?.ncm_code&&<div style={{display:"flex",gap:8,flexWrap:"wrap",marginTop:6}}>{[[t("quotes.duties"),n.import_duty_rate],[t("merc.statRate"),n.statistics_rate],["IVA",n.iva_rate]].map(([l,v])=><span key={l} style={{display:"inline-flex",alignItems:"center",gap:8,height:30,padding:"0 12px",borderRadius:8,border:HAIR,background:"rgba(255,255,255,0.07)"}}><span style={{fontSize:10,fontWeight:700,letterSpacing:"0.08em",textTransform:"uppercase",color:SKY}}>{l}</span><span style={{fontSize:13,fontWeight:800,color:"#fff",fontVariantNumeric:"tabular-nums"}}>{v}%</span></span>)}{n?.iva_nota&&<span title="Bien de capital con IVA reducido (planilla anexa art. 28 inc. e)" style={{display:"inline-flex",alignItems:"center",height:30,padding:"0 10px",borderRadius:8,border:"1px solid rgba(251,191,36,0.35)",background:"rgba(251,191,36,0.08)",fontSize:11.5,fontWeight:600,color:"#fcd34d"}}>IVA 10,5% · {n.iva_nota}</span>}</div>}
              {n?.hint_verdict==="diff"&&<p style={{fontSize:12,color:"#fbbf24",margin:"6px 0 0",lineHeight:1.5}}>Tu posición sugerida ({n.hint_code}) no corresponde para esta mercadería{n.hint_note?`: ${n.hint_note}`:"."}</p>}
              {n?.hint_verdict==="ok"&&<p style={{fontSize:12,color:"#4ade80",margin:"6px 0 0"}}>{t("merc.hsMatch")}</p>}
              {(n?.internos||Number(n?.internos_rate)>0)&&<p style={{fontSize:12,color:"#fbbf24",margin:"6px 0 0",lineHeight:1.5}}>⚠ {t(n.internos?.solo_aviso?"internos.may":"internos.carries")} ({String(n.internos?.tasa??n.internos_rate).replace(".",",")} %)<QueEs titulo={t("internos.title")}>{t("internos.que")}</QueEs></p>}
              {n?.antidumping&&<p style={{fontSize:12,color:"#f87171",margin:"6px 0 0",lineHeight:1.5}}>⚠ Este producto tiene medidas antidumping para origen China ({n.antidumping.producto}{n.antidumping.medidaTexto?` · ${n.antidumping.medidaTexto}`:""}). La cotización es estimativa: el equipo la revisa antes de confirmar.</p>}
              {p.ncmError&&<div style={{marginTop:8,padding:"10px 12px",borderRadius:10,border:"1px solid rgba(255,107,107,0.35)",background:"rgba(255,107,107,0.08)"}}>
                <p style={{fontSize:12.5,color:"#ff8a8a",margin:"0 0 8px",fontWeight:600}}>No pudimos clasificar “{p.description}” automáticamente</p>
                <div style={{display:"flex",gap:8,flexWrap:"wrap",alignItems:"center"}}>
                  <button onClick={est} style={SMALL_GOLD}>Usar valores estimados (35 % derechos)</button>
                  <a href={`https://wa.me/5491125088580?text=${encodeURIComponent("Hola! Necesito ayuda para clasificar: "+p.description)}`} target="_blank" rel="noopener noreferrer" style={{...SMALL_GHOST,color:"#4ade80"}}>{t("merc.askWA")}</a>
                  <span style={{fontSize:11,color:SUB}}>{t("calc.orLoadRates")}</span>
                  {[["Derechos %","import_duty_rate",35],["TE %","statistics_rate",3],["IVA %","iva_rate",21]].map(([l,f,def])=><input key={f} type="text" inputMode="decimal" placeholder={l} onChange={e=>{const v=e.target.value===""?def:toN(e.target.value);chProd(i,"ncm",{ncm_code:"MANUAL",ncm_description:p.description,import_duty_rate:p.ncm?.import_duty_rate??35,statistics_rate:p.ncm?.statistics_rate??3,iva_rate:p.ncm?.iva_rate??21,[f]:v});}} style={{...INP,width:96,height:32,fontSize:12}} onFocus={onF} onBlur={onB}/>)}
                </div>
              </div>}
            </div>;})()}
        </div>)}
        <div style={{display:"flex",alignItems:"center",justifyContent:"space-between",gap:12,flexWrap:"wrap",marginTop:10,paddingTop:14,borderTop:HAIR}}>
          <div style={{display:"inline-flex",alignItems:"center",gap:14,padding:"8px 16px",borderRadius:10,border:"1px solid rgba(232,208,152,0.35)",background:"rgba(184,149,106,0.1)"}}><span style={{fontSize:13,fontWeight:800,color:"#fff",letterSpacing:"0.08em",textTransform:"uppercase",lineHeight:1}}>{t("merc.fobGoods")}</span><span style={{fontSize:22,fontWeight:800,color:totalFob>0?GOLD_LIGHT:"rgba(255,255,255,0.4)",fontVariantNumeric:"tabular-nums",lineHeight:1}}>{totalFob>0?usd(totalFob):"—"}</span></div>
          {pendingClass&&!classifyingAll&&<span style={{flex:"1 1 200px",fontSize:12,fontWeight:800,letterSpacing:"0.06em",textTransform:"uppercase",color:"#f87171",textAlign:"right"}}>{t("calc.classifyFirst")}</span>}
          {isChina&&sinNcm.length>0&&<button onClick={classifyAll} disabled={classifyingAll} style={{height:40,padding:"0 20px",fontSize:12.5,fontWeight:800,letterSpacing:"0.06em",borderRadius:9,cursor:classifyingAll?"wait":"pointer",background:GOLD_GRADIENT,color:"#0A1628",border:`1px solid ${GOLD_DEEP}`,opacity:classifyingAll?0.6:1,boxShadow:GOLD_GLOW}}>{classifyingAll?"CLASIFICANDO…":`CLASIFICAR NCM${sinNcm.length>1?` (${sinNcm.length})`:""}`}</button>}
        </div>

        {/* Bultos */}
        <div style={{display:"flex",alignItems:"center",justifyContent:"space-between",marginTop:22,paddingTop:20,borderTop:HAIR,marginBottom:12}}>
          <p style={{...LBL,fontSize:13}}>Bultos <span style={{color:SKY,letterSpacing:0,textTransform:"none",fontWeight:500}}>· cm / kg</span></p>
          <button onClick={addPkg} style={SMALL_GOLD}>+ Bulto</button>
        </div>
        <Guia on={ayuda} style={{margin:"0 0 12px"}}>{t("calc.help.packages")}</Guia>
        <GuiaCols on={ayuda} items={[...(multi?[[t("imports.product"),t("calc.help.col.pkprod")]]:[]),[t("imports.colQty"),t("calc.help.col.pkqty")],[`${t("calc.length")} / ${t("calc.width")} / ${t("calc.height")}`,t("calc.help.col.dims")],[t("calc.weight"),t("calc.help.col.weight")],["Desconozco las medidas",t("calc.help.col.nodims")]]}/>
        <div className="pk-head" style={{display:"grid",gridTemplateColumns:PK_COLS,gap:8,padding:"0 4px 6px"}}>{[...(multi?[t("imports.product")]:[]),t("imports.colQty"),t("calc.length"),t("calc.width"),t("calc.height"),t("calc.weight"),"",""].map((h,i)=><span key={i} style={{...LBL,fontSize:10,color:SKY,textAlign:"center",position:"relative"}}>{h}{multi&&i===0&&<span style={{position:"relative",display:"inline-block",marginLeft:8,verticalAlign:"middle"}}>
          <button onClick={()=>setHelpOpen(v=>!v)} title={t("calc.whatFor")} style={{width:18,height:18,borderRadius:"50%",border:`1px solid ${helpOpen?GOLD_LIGHT:"rgba(140,200,245,0.7)"}`,background:helpOpen?"rgba(184,149,106,0.25)":"rgba(140,200,245,0.15)",color:helpOpen?GOLD_LIGHT:SKY,fontSize:11,fontWeight:800,cursor:"pointer",lineHeight:1,padding:0}}>?</button>
          {helpOpen&&<div onClick={closeHelp} style={{position:"fixed",inset:0,zIndex:1000,background:"rgba(4,10,22,0.78)",backdropFilter:"blur(6px)",display:"flex",alignItems:"center",justifyContent:"center",padding:20,textTransform:"none",letterSpacing:0,textAlign:"left"}}>
            <div onClick={e=>e.stopPropagation()} style={{width:"min(560px, 100%)",padding:"28px 30px",borderRadius:18,background:"linear-gradient(180deg,#132340,#0B1628)",border:"1px solid rgba(232,208,152,0.55)",boxShadow:"0 30px 70px rgba(0,0,0,0.6)"}}>
              <p style={{fontSize:13,fontWeight:800,color:GOLD_LIGHT,margin:"0 0 14px",letterSpacing:"0.14em",textTransform:"uppercase",textAlign:"center"}}>{t("calc.unitCostTitle")}</p>
              <p style={{fontSize:14,color:"#fff",margin:"0 0 12px",lineHeight:1.65,fontWeight:500}}>{t("calc.unitCostP1")}</p>
              <p style={{fontSize:14,color:"#fff",margin:"0 0 12px",lineHeight:1.65,fontWeight:500}}>{t("calc.unitCostP2")}</p>
              <p style={{fontSize:14,color:"#fff",margin:"0 0 12px",lineHeight:1.65,fontWeight:500}}><strong style={{color:GOLD_LIGHT}}>{t("calc.whatFor")}</strong> {t("calc.unitCostP3")}</p>
              <p style={{fontSize:12.5,color:SKY,margin:"0 0 20px",lineHeight:1.6}}>{t("calc.unitCostP4")}</p>
              <div style={{display:"flex",justifyContent:"center"}}>{btnGold("Entendido",closeHelp)}</div>
            </div>
          </div>}
        </span>}</span>)}</div>
        {pkgs.map((pk,i)=>{const q=toN(pk.qty)||1,l=toN(pk.length),w=toN(pk.width),h=toN(pk.height),gw=toN(pk.weight);const bruto=gw*q;const vol=!noDims&&l&&w&&h?((l*w*h)/5000)*q:0;const m3=!noDims&&l&&w&&h?((l*w*h)/1e6)*q:0;const ids=pkIds(pk);
          return <div key={i} className="pk-row" style={{display:"grid",gridTemplateColumns:PK_COLS,gap:8,alignItems:"center",padding:"6px 4px",borderTop:i>0?HAIR:"none"}}>
          {multi&&(()=>{const open=pkOpen===i;const chosen=pkChosen(pk);const label=!chosen?t("calc.pickGoods"):ids.length===0?t("op.variousUnassigned"):ids.map(idx=>products[idx].description||`Producto ${idx+1}`).join(", ");
            return <div className="pk-prod" style={{position:"relative",minWidth:0}}>
              <button onClick={()=>open?setPkOpen(null):openPkDropdown(i)} style={{...INP,textAlign:"left",display:"flex",alignItems:"center",justifyContent:"space-between",gap:8,cursor:"pointer",color:!chosen?"rgba(255,255,255,0.5)":ids.length?GOLD_LIGHT:"#fff",fontWeight:ids.length?700:500,borderColor:open?"rgba(232,208,152,0.85)":!chosen?"rgba(140,200,245,0.5)":"rgba(255,255,255,0.2)"}}><span style={{overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap"}}>{label}</span><span style={{fontSize:10,color:SKY,flexShrink:0}}>{open?"▲":"▼"}</span></button>
              {open&&<><div onClick={()=>setPkOpen(null)} style={{position:"fixed",inset:0,zIndex:40}}/><div style={{position:"absolute",left:0,top:44,zIndex:41,minWidth:"100%",width:"max-content",maxWidth:360,padding:6,borderRadius:12,background:"#0E1B30",border:"1px solid rgba(232,208,152,0.5)",boxShadow:"0 16px 40px rgba(0,0,0,0.55)"}}>
                <button onClick={()=>{clearPkProd(i);setPkOpen(null);}} style={{display:"flex",alignItems:"center",gap:10,width:"100%",padding:"9px 10px",borderRadius:8,border:"none",background:chosen&&ids.length===0?"rgba(140,200,245,0.14)":"transparent",color:chosen&&ids.length===0?SKY:"#fff",fontSize:13,fontWeight:600,cursor:"pointer",textAlign:"left"}}><span style={{width:16,height:16,borderRadius:"50%",border:`1.5px solid ${chosen&&ids.length===0?SKY:"rgba(255,255,255,0.4)"}`,display:"flex",alignItems:"center",justifyContent:"center",flexShrink:0}}>{chosen&&ids.length===0&&<span style={{width:8,height:8,borderRadius:"50%",background:SKY}}/>}</span>{t("op.variousUnassigned")}</button>
                <div style={{height:1,background:"rgba(255,255,255,0.12)",margin:"4px 6px"}}/>
                {validIdx.map(idx=>{const on=ids.includes(idx);const d=products[idx].description||`Producto ${idx+1}`;return <button key={idx} onClick={()=>togglePkProd(i,idx)} style={{display:"flex",alignItems:"center",gap:10,width:"100%",padding:"9px 10px",borderRadius:8,border:"none",background:on?"rgba(184,149,106,0.16)":"transparent",color:on?GOLD_LIGHT:"#fff",fontSize:13,fontWeight:on?700:500,cursor:"pointer",textAlign:"left"}}><span style={{width:16,height:16,borderRadius:4,border:`1.5px solid ${on?GOLD_LIGHT:"rgba(255,255,255,0.45)"}`,background:on?GOLD_GRADIENT:"transparent",display:"flex",alignItems:"center",justifyContent:"center",flexShrink:0,fontSize:11,color:"#0A1628",fontWeight:900}}>{on?"✓":""}</span><span style={{overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap"}}>{d}</span></button>;})}
              </div></>}
            </div>;})()}
          {numIn({value:pk.qty,onChange:v=>chPkg(i,"qty",v),placeholder:"1"})}
          {numIn({value:pk.length,onChange:v=>chPkg(i,"length",v),placeholder:noDims?"—":"cm",disabled:noDims})}
          {numIn({value:pk.width,onChange:v=>chPkg(i,"width",v),placeholder:noDims?"—":"cm",disabled:noDims})}
          {numIn({value:pk.height,onChange:v=>chPkg(i,"height",v),placeholder:noDims?"—":"cm",disabled:noDims})}
          {numIn({value:pk.weight,onChange:v=>chPkg(i,"weight",v),placeholder:"kg"})}
          {delBtn(()=>rmPkg(i),pkgs.length<=1)}
          <div className="pk-info" style={{display:"grid",gridTemplateColumns:"1fr 1fr 1fr",gap:6,minWidth:0}}>{[["Peso bruto",bruto>0?`${fmt2(bruto)} kg`:"—",bruto>0&&bruto>=vol],["Peso volumétrico",vol>0?`${fmt2(vol)} kg`:"—",vol>bruto],["m³",m3>0?`${m3.toFixed(3)}`:"—",false]].map(([l,v,hot])=><span key={l} style={{display:"flex",flexDirection:"column",alignItems:"center",justifyContent:"center",height:40,padding:"0 6px",borderRadius:8,border:`1px solid ${hot?"rgba(232,208,152,0.6)":"rgba(255,255,255,0.18)"}`,background:hot?"rgba(184,149,106,0.16)":"rgba(255,255,255,0.07)",minWidth:0}}><span style={{fontSize:8.5,fontWeight:700,letterSpacing:"0.06em",textTransform:"uppercase",color:hot?GOLD_LIGHT:SKY,whiteSpace:"nowrap"}}>{l}</span><span style={{fontSize:12,fontWeight:700,color:hot?GOLD_LIGHT:"#fff",fontVariantNumeric:"tabular-nums",whiteSpace:"nowrap"}}>{v}</span></span>)}</div>
        </div>;})}
        <div style={{display:"flex",gap:10,marginTop:14,flexWrap:"wrap",alignItems:"stretch"}}>
          {chip("Peso bruto total",tot.totWeight>0?`${fmt2(tot.totWeight)} kg`:"—",tot.totWeight>0&&!volWins)}
          {chip(t("calc.volWeightTotal"),!noDims&&tot.totVol>0?`${fmt2(tot.totVol)} kg`:"—",volWins)}
          {chip("Volumen total",!noDims&&tot.totCBM>0?`${tot.totCBM.toFixed(3)} m³`:"—",false)}
          <div onClick={()=>setNoDims(!noDims)} style={{flex:"1 1 200px",display:"flex",alignItems:"center",gap:10,padding:"10px 14px",borderRadius:10,border:`1px solid ${noDims?"rgba(251,146,60,0.5)":"rgba(255,255,255,0.16)"}`,cursor:"pointer",background:noDims?"rgba(251,146,60,0.12)":"rgba(255,255,255,0.05)",userSelect:"none"}}>
            <span style={{width:30,height:17,borderRadius:999,background:noDims?"#fb923c":"rgba(255,255,255,0.22)",position:"relative",flexShrink:0,transition:"background 180ms"}}><span style={{position:"absolute",top:2,left:noDims?15:2,width:13,height:13,borderRadius:"50%",background:"#fff",transition:"left 180ms"}}/></span>
            <span style={{fontSize:12.5,color:noDims?"#fdba74":"#fff",lineHeight:1.35}}>Desconozco las medidas{noDims&&<span style={{display:"block",fontSize:11,opacity:0.85}}>{t("calc.noDimsNoSea")}</span>}</span>
          </div>
        </div>
        {owPk&&isChina&&<div style={{margin:"14px 0 0",padding:"12px 16px",borderRadius:10,border:"1px solid rgba(251,146,60,0.55)",background:"rgba(251,146,60,0.12)"}}><p style={{fontSize:13.5,fontWeight:700,color:"#fdba74",margin:0,lineHeight:1.55}}>⚠ Uno de los bultos de tu envío ({fmt2(toN(owPk.weight))} kg) supera los 50 kg por pieza. {t("calc.courierMax50Long")}</p></div>}
        <div style={{display:"flex",justifyContent:"flex-end",alignItems:"center",gap:12,marginTop:22,paddingTop:18,borderTop:HAIR,flexWrap:"wrap"}}>
          {!canCalc&&hasPriced&&<span style={{fontSize:12,fontWeight:800,letterSpacing:"0.06em",textTransform:"uppercase",color:"#f87171",textAlign:"right"}}>{pendingClass?t("calc.classifyToCalc"):!pkgOk?t("calc.needWeightOrDims"):unassignedProds.length?`Falta asignar a un bulto: ${unassignedProds.map(idx=>products[idx].description||`Producto ${idx+1}`).join(", ")}`:pkgsSinElegir?"Elegí la mercadería de cada bulto":""}</span>}
          {btnGold("Calcular costos →",doCalc,!canCalc)}
        </div>
      </div>;})()}
  </div>;
}
function QuotesPage({token,client,onEdit,onOpenOp}){
  const {t}=useT();
  const [quotes,setQuotes]=useState([]);const [lo,setLo]=useState(true);const [openId,setOpenId]=useState(null);const [openAlt,setOpenAlt]=useState(null);
  // Ops de las cotizaciones armadas desde el depósito (operation_id): se muestran con el código de la op y la abren.
  const [opsById,setOpsById]=useState({});
  const numOf=q=>q.quote_number?`AGC-${String(q.quote_number).padStart(5,"0")}`:null;
  useEffect(()=>{if(!client?.id){setLo(false);return;}(async()=>{const q=await dq("quotes",{token,filters:`?client_id=eq.${client.id}&select=*&order=created_at.desc`});const list=Array.isArray(q)?q:[];setQuotes(list);
    const ids=[...new Set(list.map(x=>x.operation_id).filter(Boolean))];
    if(ids.length){const o=await dq("operations",{token,filters:`?id=in.(${ids.join(",")})&select=*`});const m={};(Array.isArray(o)?o:[]).forEach(x=>{m[x.id]=x;});setOpsById(m);}
    setLo(false);})();},[token,client?.id]);
  const HAIR="1px solid rgba(255,255,255,0.13)";
  const PANEL={background:"linear-gradient(180deg, rgba(13,24,45,0.96), rgba(8,16,32,0.96))",border:HAIR,borderRadius:16,padding:"20px 24px",marginBottom:14,boxShadow:"0 14px 34px rgba(0,0,0,0.28)"};
  const LBL={fontSize:10.5,fontWeight:700,letterSpacing:"0.1em",textTransform:"uppercase",color:"#8CC8F5",margin:0};
  const SKY="#8CC8F5";
  const usd=v=>`USD ${Number(v||0).toLocaleString("es-AR",{minimumFractionDigits:2,maximumFractionDigits:2})}`;
  const fmt2=v=>Number(v||0).toLocaleString("es-AR",{minimumFractionDigits:2,maximumFractionDigits:2});
  const fmtDate=d=>d?new Date(d).toLocaleDateString("es-AR",{day:"2-digit",month:"2-digit",year:"numeric"}):"—";
  const expiryOf=q=>q.expires_at?new Date(q.expires_at):new Date(new Date(q.created_at).getTime()+7*864e5);
  const isExpired=q=>expiryOf(q).getTime()<Date.now();
  const chTitle=a=>({aereo_a_china:[t("calc.air"),"Courier comercial"],maritimo_a_china:[t("calc.sea"),"Carga FCL/LCL"],maritimo_b:[t("calc.sea"),"Integral AC"],aereo_b_spain:[t("calc.air"),"Integral AC"],aereo_b_usa:[t("calc.air"),"Integral AC"]})[a.key]||[a.key?.includes("aereo")?t("calc.air"):t("calc.sea"),a.name];
  const flagOf=o=>o==="USA"?"🇺🇸":o==="España"?"🇪🇸":"🇨🇳";
  const altsOf=q=>{const a=Array.isArray(q.channel_alternatives)?q.channel_alternatives:[];if(a.length)return a;return q.channel_key?[{key:q.channel_key,name:q.channel_name,info:"",totalAbonar:q.total_cost}]:[];};
  const prodsOf=q=>{const p=typeof q.products==="string"?JSON.parse(q.products):q.products;return Array.isArray(p)?p:[];};
  const pkgsOf=q=>{const p=typeof q.packages==="string"?JSON.parse(q.packages):q.packages;return Array.isArray(p)?p:[];};
  const chosenOf=q=>q.client_selected_channel?altsOf(q).find(a=>a.key===q.client_selected_channel)||null:null;
  const cheapestOf=q=>{const a=altsOf(q);return a.length?a.reduce((x,y)=>Number(x.totalAbonar||0)<=Number(y.totalAbonar||0)?x:y):null;};
  const pill=(l,c)=><span style={{fontSize:10,fontWeight:800,letterSpacing:"0.08em",textTransform:"uppercase",padding:"4px 10px",borderRadius:999,color:c,background:`${c}22`,border:`1px solid ${c}66`,whiteSpace:"nowrap"}}>{l}</span>;
  const btn=(label,onClick,kind="ghost",disabled)=><button onClick={onClick} disabled={disabled} style={{height:40,padding:"0 18px",fontSize:13,fontWeight:800,borderRadius:10,cursor:disabled?"not-allowed":"pointer",opacity:disabled?0.45:1,whiteSpace:"nowrap",
    ...(kind==="gold"?{border:`1px solid ${GOLD_DEEP}`,background:GOLD_GRADIENT,color:"#0A1628",boxShadow:GOLD_GLOW}:kind==="green"?{border:"none",background:"#22c55e",color:"#062012",boxShadow:"0 6px 22px rgba(34,197,94,0.35)"}:kind==="red"?{border:"1px solid rgba(248,113,113,0.45)",background:"rgba(248,113,113,0.1)",color:"#f87171"}:kind==="sky"?{border:"1px solid rgba(140,200,245,0.7)",background:"rgba(140,200,245,0.16)",color:SKY}:{border:"1px solid rgba(255,255,255,0.22)",background:"rgba(255,255,255,0.09)",color:"#fff"})}}>{label}</button>;
  const choose=async(q,a)=>{try{await dq("quotes",{method:"PATCH",token,filters:`?id=eq.${q.id}`,body:{client_selected_channel:a.key,channel_key:a.key,channel_name:a.name,total_cost:a.totalAbonar}});setQuotes(p=>p.map(x=>x.id===q.id?{...x,client_selected_channel:a.key,channel_key:a.key,channel_name:a.name,total_cost:a.totalAbonar}:x));toast(`Elegiste ${a.name}`,"success");}catch(e){toast(t("quotes.saveChoiceError"),"error");}};
  const delQuote=async(q)=>{if(!await confirmDialog(t("quotes.confirmDelete"),{confirmText:"Eliminar",danger:true}))return;await dq("quotes",{method:"DELETE",token,filters:`?id=eq.${q.id}`});setQuotes(p=>p.filter(x=>x.id!==q.id));toast(t("quotes.deleted"),"success");};
  const sendWA=(q)=>{const a=chosenOf(q)||cheapestOf(q);if(a&&(chosenOf(q)||altsOf(q).length===1))avanzarCotizacion(token,q.id,a.key);const prods=prodsOf(q);const summary=prods.map(p=>`${p.description||p.type} x${p.quantity}`).join(", ");const isAereo=(a?.key||"").includes("aereo");
    const msg=encodeURIComponent(`Hola! Quiero avanzar con una cotización que tengo guardada en el portal 🚀\n\n📋 Cotización *${numOf(q)||fmtDate(q.created_at)}* · Cliente *${q.client_code}*\n\n🌏 Origen: *${q.origin}*\n📦 Mercadería: *${summary}*\n💰 Valor de la mercadería: *${usd(q.total_fob)}*\n${isAereo?"✈️":"🚢"} Vía: *${a?.name||"—"}* · ${isAereo?`${fmt2(q.total_weight)} kg`:`${Number(q.total_cbm||0).toFixed(3)} m³`}\n\n💵 *Costo de importación: ${usd(a?.totalAbonar??q.total_cost)}*\nCotizada el ${fmtDate(q.created_at)} · válida hasta ${fmtDate(expiryOf(q))}\n\n¿Cómo seguimos?`);
    window.open(`https://wa.me/5491125088580?text=${msg}`,"_blank");};
  if(lo)return <p style={{color:"rgba(255,255,255,0.6)",textAlign:"center",padding:"3rem 0"}}>Cargando…</p>;
  return <div>
    <h2 style={{fontSize:22,fontWeight:800,color:"#fff",margin:"0 0 22px",letterSpacing:"0.14em",textTransform:"uppercase",textAlign:"center"}}>Mis cotizaciones</h2>
    {quotes.length===0?<div style={{...PANEL,textAlign:"center",padding:"40px 24px"}}>
      <p style={{fontSize:15,fontWeight:700,color:"#fff",margin:"0 0 6px"}}>{t("quotes.emptyTitle")}</p>
      <p style={{fontSize:13,color:"rgba(255,255,255,0.7)",margin:0}}>{t("quotes.emptyDesc2")}</p>
    </div>:quotes.map(q=>{const open=openId===q.id;const prods=prodsOf(q);const pkgs=pkgsOf(q);const alts=altsOf(q);const chosen=chosenOf(q);const cheapest=cheapestOf(q);const esImpo=!!q.operation_id;const opQ=esImpo?opsById[q.operation_id]:null;const expired=!esImpo&&isExpired(q);
      const summary=prods.length>3?"Consolidado":(prods.map(p=>p.description||p.type).filter(Boolean).join(" · ")||t("quotes.noProducts"));
      const nPk=pkgs.reduce((s,p)=>s+(Number(String(p.qty??"1").replace(",","."))||1),0);
      return <div key={q.id} style={{...PANEL,border:open?"1px solid rgba(232,208,152,0.5)":HAIR}}>
        <div className="rs-head" style={{display:"flex",alignItems:"center",gap:16,flexWrap:"wrap"}}>
          <span style={{width:44,height:44,borderRadius:12,border:HAIR,background:"rgba(255,255,255,0.08)",display:"flex",alignItems:"center",justifyContent:"center",fontSize:22,flexShrink:0}}>{flagOf(q.origin)}</span>
          <div style={{flex:1,minWidth:220}}>
            <div style={{display:"flex",alignItems:"center",gap:10,flexWrap:"wrap"}}><span style={{fontSize:19,fontWeight:900,color:"#fff",letterSpacing:"0.07em",fontVariantNumeric:"tabular-nums"}}>{numOf(q)||"AGC-—"}</span>{esImpo?pill(t("quotes.importPill"),SKY):pill(expired?"Vencida":t("quotes.readyToImport"),expired?"#f87171":"#4ade80")}</div>
            <p style={{margin:"8px 0 0",fontSize:14.5,color:"#fff",fontWeight:700,lineHeight:1.4}}>{summary}</p>
            {esImpo?<p style={{margin:"7px 0 0",fontSize:12,fontWeight:800,letterSpacing:"0.07em",textTransform:"uppercase",color:SKY}}>{t("quotes.importOf")} {opQ?.operation_code||""}</p>
              :<p style={{margin:"7px 0 0",fontSize:12,fontWeight:800,letterSpacing:"0.07em",textTransform:"uppercase",color:"#f87171"}}>{expired?t("quotes.expiredOn"):t("quotes.validUntil")} {fmtDate(expiryOf(q))}</p>}
            <p style={{margin:"5px 0 0",fontSize:12,color:SKY,fontWeight:600}}>Cotizada el {fmtDate(q.created_at)} · FOB {usd(q.total_fob)} · {nPk} {nPk===1?"bulto":"bultos"}</p>
          </div>
          {btn(open?"Ocultar ▲":t("quotes.viewDetail")+" ▼",()=>setOpenId(open?null:q.id),"sky")}
        </div>
        {open&&<div style={{marginTop:18,paddingTop:18,borderTop:HAIR}}>
          {expired&&<p style={{margin:"0 0 14px",padding:"10px 14px",borderRadius:10,border:"1px solid rgba(248,113,113,0.5)",background:"rgba(248,113,113,0.08)",fontSize:13,fontWeight:600,color:"#fca5a5",lineHeight:1.5}}>{t("quotes.expiredNote")}</p>}
          <p style={{...LBL,marginBottom:8}}>Productos</p>
          <div style={{overflowX:"auto",borderRadius:12,border:HAIR,background:"rgba(255,255,255,0.04)"}}><table style={{width:"100%",borderCollapse:"collapse",fontSize:12.5,minWidth:560}}>
            <thead><tr>{["Producto","Cant.","USD c/u","FOB","NCM","Derechos","Tasa est.","IVA"].map((h,i)=><th key={i} style={{textAlign:i?"right":"left",padding:"8px 10px",fontSize:10,fontWeight:700,letterSpacing:"0.08em",textTransform:"uppercase",color:SKY,borderBottom:"1px solid rgba(255,255,255,0.18)",whiteSpace:"nowrap"}}>{h}</th>)}</tr></thead>
            <tbody>{prods.map((p,i)=>{const nc=p.ncm||{};const qty=Number(p.quantity||1);const fob=Number(p.unit_price||0)*qty;const last=i===prods.length-1;const td=(c,ci,hot)=><td key={ci} style={{textAlign:ci?"right":"left",padding:"9px 10px",color:hot?GOLD_LIGHT:"#fff",fontWeight:hot?800:ci?500:600,borderBottom:last?"none":"1px solid rgba(255,255,255,0.1)",fontVariantNumeric:"tabular-nums",whiteSpace:ci?"nowrap":"normal"}}>{c}</td>;
              return <tr key={i}>{[p.description||p.type||"—",String(qty),usd(p.unit_price),usd(fob),nc.ncm_code?(nc.ncm_code==="MANUAL"?"Estimado":nc.ncm_code):"—",nc.ncm_code?`${nc.import_duty_rate??0}%`:"—",nc.ncm_code?`${nc.statistics_rate??0}%`:"—",nc.ncm_code?`${nc.iva_rate??21}%`:"—"].map((c,ci)=>td(c,ci,ci===4&&nc.ncm_code))}</tr>;})}</tbody>
          </table></div>
          <div style={{display:"flex",gap:10,flexWrap:"wrap",marginTop:12}}>{[[t("merc.fobGoods"),usd(q.total_fob)],["Bultos",String(nPk)],["Peso bruto",Number(q.total_weight)>0?`${fmt2(q.total_weight)} kg`:"—"],["Volumen",Number(q.total_cbm)>0?`${Number(q.total_cbm).toFixed(3)} m³`:"—"]].map(([l,v])=><div key={l} style={{flex:"1 1 140px",padding:"10px 14px",borderRadius:10,border:HAIR,background:"rgba(255,255,255,0.05)"}}><p style={{...LBL,fontSize:10}}>{l}</p><p style={{margin:"4px 0 0",fontSize:15,fontWeight:800,color:"#fff",fontVariantNumeric:"tabular-nums"}}>{v}</p></div>)}</div>

          <p style={{...LBL,margin:"18px 0 8px"}}>{t("quotes.ways")}</p>
          {alts.length===0&&<p style={{fontSize:13,color:"rgba(255,255,255,0.7)",margin:0}}>{t("quotes.noWays")}</p>}
          {alts.map((a,i)=>{const on=chosen?.key===a.key;const [big,small]=chTitle(a);const isAereo=(a.key||"").includes("aereo");const isCheap=alts.length>1&&cheapest&&a.key===cheapest.key;const dk=`${q.id}:${a.key}`;const dOpen=openAlt===dk;
            const detail=Array.isArray(a.detail)&&a.detail.length?a.detail:[Number(a.flete)>0&&["Flete + servicio",a.flete],Number(a.seguro)>0&&["Seguro",a.seguro],Number(a.overweight)>0&&["Recargo por sobrepeso",a.overweight],Number(a.totalTax)>0&&[t("quotes.taxesCustoms"),a.totalTax],Number(a.shipCost)>0&&[t("op.homeDelivery"),a.shipCost]].filter(Boolean);
            return <div key={a.key||i} style={{borderRadius:12,marginTop:i?8:0,border:`1px solid ${on?"rgba(232,208,152,0.65)":"rgba(140,200,245,0.25)"}`,background:on?"rgba(184,149,106,0.12)":"rgba(140,200,245,0.06)"}}>
              <div style={{display:"flex",alignItems:"center",gap:16,flexWrap:"wrap",padding:"14px 16px"}}>
                <span style={{fontSize:20,width:36,textAlign:"center"}}>{isAereo?"✈️":"🚢"}</span>
                <div style={{flex:1,minWidth:200}}><p style={{margin:0,fontSize:15,color:"#fff"}}><b style={{fontWeight:800,letterSpacing:"0.02em"}}>{big}</b><span style={{color:"rgba(255,255,255,0.45)",margin:"0 8px"}}>—</span>{small}{isCheap&&<span style={{marginLeft:10,fontSize:10,fontWeight:800,letterSpacing:"0.08em",textTransform:"uppercase",padding:"3px 8px",borderRadius:999,background:"rgba(34,197,94,0.2)",color:"#4ade80",border:"1px solid rgba(34,197,94,0.5)"}}>{t("calc.cheapestTag")}</span>}</p>{a.info&&<p style={{margin:"3px 0 0",fontSize:12,color:SKY}}>Llega en {a.info}</p>}</div>
                <span style={{fontSize:22,fontWeight:900,color:on?GOLD_LIGHT:"#fff",fontVariantNumeric:"tabular-nums",whiteSpace:"nowrap"}}><span style={{fontSize:11,fontWeight:700,color:"rgba(255,255,255,0.7)",marginRight:6}}>USD</span>{fmt2(a.totalAbonar)}</span>
                {detail.length>0&&btn(dOpen?"Ocultar ▲":"Desglose ▼",()=>setOpenAlt(dOpen?null:dk),"sky")}
                {on?pill("Elegida",GOLD_LIGHT):btn(t("quotes.pickThisWay"),()=>choose(q,a),"ghost",expired)}
              </div>
              {dOpen&&<div style={{margin:"0 16px 14px",padding:"6px 16px 10px",borderRadius:10,background:"rgba(11,22,40,0.85)",border:HAIR}}>
                {detail.map(([l,v],k)=><div key={k} style={{display:"flex",justifyContent:"space-between",gap:12,padding:"7px 0",borderBottom:"1px solid rgba(255,255,255,0.08)"}}><span style={{fontSize:13,color:"#fff",opacity:0.92}}>{/^impuestos internos/i.test(String(l))?<>{t("internos.title")}<QueEs titulo={t("internos.title")}>{t("internos.que")}</QueEs></>:l}</span><span style={{fontSize:13.5,fontWeight:600,color:"#fff",fontVariantNumeric:"tabular-nums"}}>{usd(v)}</span></div>)}
                <div style={{display:"flex",justifyContent:"space-between",gap:12,padding:"12px 0 2px"}}><span style={{fontSize:14,fontWeight:700,color:"#fff"}}>Total</span><span style={{fontSize:18,fontWeight:800,color:GOLD_LIGHT,fontVariantNumeric:"tabular-nums"}}>{usd(a.totalAbonar)}</span></div>
                {a.isBlanco===false&&<p style={{fontSize:12,color:SKY,margin:"8px 0 0"}}>{t("quotes.allInShort")}</p>}
              </div>}
            </div>;})}

          <div style={{display:"flex",gap:10,flexWrap:"wrap",marginTop:18,paddingTop:16,borderTop:HAIR,alignItems:"center"}}>
            {esImpo?<>{btn(`${t("quotes.viewImport")} →`,()=>opQ&&onOpenOp?.(opQ),"gold",!opQ)}<span style={{fontSize:12,color:"rgba(255,255,255,0.6)"}}>{t("quotes.importUpdates")}</span></>
              :expired?btn(t("quotes.requote"),()=>onEdit?.(q),"gold"):<>{btn(chosen?`Avanzar por WhatsApp con ${chosen.name} →`:t("quotes.goWA"),()=>sendWA(q),"green")}{btn(t("quotes.editInCalc"),()=>onEdit?.(q),"ghost")}</>}
            <span style={{flex:1}}/>
            {!esImpo&&btn("Eliminar",()=>delQuote(q),"red")}
          </div>
        </div>}
      </div>;})}
  </div>;
}
function PointsPage({token,client}){
  const {t}=useT();
  const [catalog,setCatalog]=useState([]);
  const [txs,setTxs]=useState([]);
  const [pending,setPending]=useState([]);
  const [tierVouchers,setTierVouchers]=useState([]);
  const [loading,setLoading]=useState(true);
  const [balance,setBalance]=useState(Number(client?.points_balance||0));
  const [tier,setTier]=useState(client?.tier||"standard");
  const [lifetime,setLifetime]=useState(Number(client?.lifetime_points_earned||0));
  const [msg,setMsg]=useState("");
  const [busy,setBusy]=useState(null);
  const load=async()=>{
    setLoading(true);
    const [cat,tx,pd,cl,tr]=await Promise.all([
      dq("rewards_catalog",{token,filters:"?active=eq.true&select=*&order=sort_order.asc"}),
      dq("points_transactions",{token,filters:`?client_id=eq.${client.id}&select=*&order=created_at.desc&limit=30`}),
      dq("client_reward_redemptions",{token,filters:`?client_id=eq.${client.id}&status=eq.pending&select=*&order=redeemed_at.desc`}),
      dq("clients",{token,filters:`?id=eq.${client.id}&select=points_balance,tier,lifetime_points_earned`}),
      dq("tier_rewards",{token,filters:`?client_id=eq.${client.id}&select=*&order=reached_at.desc`})
    ]);
    setCatalog(Array.isArray(cat)?cat:[]);
    setTxs(Array.isArray(tx)?tx:[]);
    setPending(Array.isArray(pd)?pd:[]);
    setTierVouchers(Array.isArray(tr)?tr:[]);
    if(Array.isArray(cl)&&cl[0]){setBalance(Number(cl[0].points_balance||0));setTier(cl[0].tier||"standard");setLifetime(Number(cl[0].lifetime_points_earned||0));}
    setLoading(false);
  };
  useEffect(()=>{load();},[client?.id]);
  const flash=m=>{setMsg(m);setTimeout(()=>setMsg(""),3500);const v=/^[❌✕]|error|no te alcanzan/i.test(m)?"error":"success";toast(m.replace(/^[✓❌✕]\s*/u,""),v);};
  const redeem=async(r)=>{
    if(!confirm(`¿Canjear "${r.name}" por ${r.points_cost} puntos?\n\nBalance actual: ${balance} pts\nNuevo balance: ${balance-r.points_cost} pts\n\nEl canje queda pendiente hasta que Argencargo lo aplique a una de tus próximas operaciones.`))return;
    setBusy(r.id);
    const res=await dq("rpc/redeem_reward",{method:"POST",token,body:{p_reward_id:r.id,p_client_id:client.id}});
    if(res?.ok){flash(`✓ Canjeaste "${r.name}". Te lo aplicamos en tu próxima operación.`);await load();}
    else if(res?.error==="insufficient_points")flash(t("points.notEnoughToast"));
    else flash(t("points.redeemError"));
    setBusy(null);
  };
  const fmtDate=d=>{if(!d)return"—";try{return new Date(d).toLocaleDateString("es-AR",{day:"2-digit",month:"short",year:"numeric"});}catch{return d;}};
  const fmtDateTime=d=>{if(!d)return"—";try{return new Date(d).toLocaleString("es-AR",{day:"2-digit",month:"short",hour:"2-digit",minute:"2-digit"});}catch{return d;}};
  const expiringSoon=txs.filter(t=>t.type==="earn"&&t.expires_at&&new Date(t.expires_at)<new Date(Date.now()+30*86400000)&&new Date(t.expires_at)>new Date());
  const txLabel={earn:t("points.txEarn"),redeem:t("points.txRedeem"),expire:t("points.txExpire"),refund:t("points.txRefund"),adjust:t("points.txAdjust")};
  const txColor={earn:"#22c55e",redeem:"#60a5fa",expire:"#ef4444",refund:"#a78bfa",adjust:"#fbbf24"};
  const ti=getTierInfo(tier);
  const nextTier=ti.next?Object.values(TIERS).find(t=>t.min===ti.next):null;
  const ptsToNext=nextTier?Math.max(0,nextTier.min-lifetime):0;
  const progressPct=nextTier?Math.min(100,Math.max(0,((lifetime-ti.min)/(nextTier.min-ti.min))*100)):100;
  const pendingVouchers=tierVouchers.filter(v=>v.status==="pending");
  return <div>
    <div style={{marginBottom:24}}>
      <h2 style={{fontSize:26,fontWeight:700,color:"#fff",margin:0,letterSpacing:"-0.02em"}}>{t("points.title")}</h2>
      <p style={{fontSize:13,color:"rgba(255,255,255,0.5)",margin:"4px 0 0",lineHeight:1.5}}>{t("points.subtitle")}</p>
    </div>
    {msg&&<p style={{fontSize:13,color:"#22c55e",fontWeight:600,marginBottom:16,padding:"10px 14px",background:"rgba(34,197,94,0.08)",border:"1px solid rgba(34,197,94,0.2)",borderRadius:8,animation:"ac_fade_in 200ms"}}>{msg}</p>}

    {/* Tier hero + progress */}
    <div style={{background:`linear-gradient(135deg, ${ti.color}22 0%, rgba(255,255,255,0.02) 100%)`,border:`1px solid ${tier==="standard"?"rgba(255,255,255,0.08)":ti.color+"55"}`,borderRadius:18,padding:"24px 28px",marginBottom:18,position:"relative",overflow:"hidden",boxShadow:tier==="standard"?"none":ti.glow}}>
      <div style={{position:"absolute",top:-50,right:-50,width:220,height:220,background:`radial-gradient(circle, ${ti.color}22 0%, transparent 70%)`,pointerEvents:"none"}}/>
      <div style={{display:"flex",justifyContent:"space-between",alignItems:"flex-start",gap:16,flexWrap:"wrap",position:"relative"}}>
        <div>
          <p style={{fontSize:10,fontWeight:700,color:"rgba(255,255,255,0.5)",margin:0,textTransform:"uppercase",letterSpacing:"0.14em"}}>{t("points.yourTier")}</p>
          <div style={{display:"flex",alignItems:"center",gap:12,marginTop:6}}>
            <span style={{fontSize:34}}>{ti.icon}</span>
            <div>
              <p style={{fontSize:32,fontWeight:800,color:"#fff",margin:0,lineHeight:1,letterSpacing:"-0.02em",textShadow:tier!=="standard"?`0 0 20px ${ti.color}55`:"none"}}>{ti.label}</p>
              {tier!=="standard"&&<p style={{fontSize:11,color:ti.light,margin:"4px 0 0",fontWeight:600,letterSpacing:"0.04em"}}>{t("points.bonus",{n:ti.bonus})}</p>}
            </div>
          </div>
        </div>
        <div style={{textAlign:"right"}}>
          <p style={{fontSize:10,fontWeight:700,color:"rgba(255,255,255,0.5)",margin:0,textTransform:"uppercase",letterSpacing:"0.1em"}}>{t("points.lifetimeEarned")}</p>
          <p style={{fontSize:24,fontWeight:700,color:"#fff",margin:"4px 0 0",fontVariantNumeric:"tabular-nums",letterSpacing:"-0.01em"}}>{lifetime.toLocaleString("es-AR")} <span style={{fontSize:12,color:ti.light,fontWeight:600}}>pts</span></p>
        </div>
      </div>
      {nextTier&&<div style={{marginTop:18,position:"relative"}}>
        <div style={{display:"flex",justifyContent:"space-between",marginBottom:6}}>
          <span style={{fontSize:11,color:"rgba(255,255,255,0.55)",fontWeight:500}}>{t("points.toReachTier",{pts:ptsToNext,tier:nextTier.label})} {Object.values(TIERS).find(t=>t.min===ti.next)?.icon}</span>
          <span style={{fontSize:11,color:"rgba(255,255,255,0.4)",fontVariantNumeric:"tabular-nums"}}>{Math.round(progressPct)}%</span>
        </div>
        <div style={{height:8,background:"rgba(255,255,255,0.06)",borderRadius:999,overflow:"hidden",border:"1px solid rgba(255,255,255,0.04)"}}>
          <div style={{width:`${progressPct}%`,height:"100%",background:ti.gradient,borderRadius:999,boxShadow:ti.glow,transition:"width 400ms ease-out"}}/>
        </div>
      </div>}
      {!nextTier&&<p style={{marginTop:16,fontSize:12,color:ti.light,fontWeight:600,letterSpacing:"0.04em"}}>{t("points.maxTier")}</p>}
    </div>

    {/* Vouchers de tier pendientes */}
    {pendingVouchers.length>0&&<div style={{marginBottom:24,padding:"16px 20px",background:"rgba(184,149,106,0.05)",border:"1px solid rgba(184,149,106,0.22)",borderRadius:14}}>
      <p style={{fontSize:11,fontWeight:700,color:GOLD_LIGHT,margin:"0 0 10px",textTransform:"uppercase",letterSpacing:"0.1em"}}>★ {t("points.tierVouchers")}</p>
      <div style={{display:"flex",flexDirection:"column",gap:8}}>{pendingVouchers.map(v=>{const vti=getTierInfo(v.tier);return <div key={v.id} style={{display:"flex",justifyContent:"space-between",alignItems:"center",gap:12,padding:"10px 12px",background:"rgba(255,255,255,0.02)",borderRadius:10,border:`1px solid ${vti.color}40`}}><div style={{display:"flex",alignItems:"center",gap:10}}><span style={{fontSize:20}}>{vti.icon}</span><div><p style={{fontSize:13,fontWeight:700,color:"#fff",margin:0}}>{t("points.tierDiscount",{tier:vti.label})}</p><p style={{fontSize:11,color:"rgba(255,255,255,0.5)",margin:"2px 0 0"}}>{t("points.autoApplied")}</p></div></div><span style={{fontSize:16,fontWeight:800,color:vti.light,fontVariantNumeric:"tabular-nums"}}>USD {Number(v.discount_usd).toFixed(0)}</span></div>;})}</div>
    </div>}

    {/* Balance hero + secundarios */}
    <div style={{display:"grid",gridTemplateColumns:expiringSoon.length>0?"2fr 1fr 1fr":"2fr 1fr",gap:14,marginBottom:28}}>
      <div style={{background:"linear-gradient(135deg, rgba(184,149,106,0.14) 0%, rgba(232,208,152,0.05) 100%)",border:`1px solid ${GOLD_DEEP}`,borderRadius:16,padding:"24px 28px",position:"relative",overflow:"hidden",boxShadow:GOLD_GLOW}}>
        <div style={{position:"absolute",top:-40,right:-40,width:200,height:200,background:"radial-gradient(circle, rgba(232,208,152,0.22) 0%, transparent 70%)",pointerEvents:"none"}}/>
        <p style={{fontSize:10,fontWeight:700,color:GOLD_LIGHT,margin:0,textTransform:"uppercase",letterSpacing:"0.14em",position:"relative"}}>★ {t("points.balanceCurrent")}</p>
        <p style={{fontSize:48,fontWeight:800,color:"#fff",margin:"8px 0 0",lineHeight:1,letterSpacing:"-0.03em",fontVariantNumeric:"tabular-nums",position:"relative"}}>{balance.toLocaleString("es-AR")} <span style={{fontSize:16,fontWeight:600,color:GOLD_LIGHT,letterSpacing:"0.04em"}}>pts</span></p>
      </div>
      <div style={{background:"rgba(255,255,255,0.025)",border:"1px solid rgba(255,255,255,0.06)",borderRadius:16,padding:"24px 22px"}}>
        <p style={{fontSize:10,fontWeight:600,color:"rgba(255,255,255,0.5)",margin:0,textTransform:"uppercase",letterSpacing:"0.1em"}}>{t("points.pendingRedeems")}</p>
        <p style={{fontSize:32,fontWeight:700,color:"#fff",margin:"8px 0 0",lineHeight:1,letterSpacing:"-0.02em",fontVariantNumeric:"tabular-nums"}}>{pending.length}</p>
        <p style={{fontSize:11,color:"rgba(255,255,255,0.45)",margin:"6px 0 0"}}>{pending.length===0?"—":t("points.appliesNextOp")}</p>
      </div>
      {expiringSoon.length>0&&<div style={{background:"rgba(239,68,68,0.06)",border:"1px solid rgba(239,68,68,0.22)",borderRadius:16,padding:"24px 22px"}}>
        <p style={{fontSize:10,fontWeight:600,color:"rgba(239,68,68,0.85)",margin:0,textTransform:"uppercase",letterSpacing:"0.1em"}}>{t("points.expireIn30")}</p>
        <p style={{fontSize:32,fontWeight:700,color:"#ef4444",margin:"8px 0 0",lineHeight:1,fontVariantNumeric:"tabular-nums"}}>{expiringSoon.reduce((s,e)=>s+e.amount,0)}</p>
        <p style={{fontSize:11,color:"rgba(255,255,255,0.45)",margin:"6px 0 0"}}>{t("points.redeemBefore")}</p>
      </div>}
    </div>

    {/* Canjes pendientes */}
    {pending.length>0&&<div style={{marginBottom:28}}>
      <h3 style={{fontSize:12,fontWeight:700,color:"rgba(255,255,255,0.55)",margin:"0 0 12px",textTransform:"uppercase",letterSpacing:"0.1em"}}>{t("points.yourPending")}</h3>
      <div style={{display:"flex",flexDirection:"column",gap:8}}>{pending.map(p=><div key={p.id} style={{background:"rgba(184,149,106,0.05)",border:"1px solid rgba(184,149,106,0.18)",borderRadius:12,padding:"14px 18px",display:"flex",justifyContent:"space-between",alignItems:"center",gap:12,flexWrap:"wrap"}}>
        <div><p style={{fontSize:13.5,fontWeight:700,color:"#fff",margin:0}}>{p.reward_name}</p><p style={{fontSize:11,color:"rgba(255,255,255,0.5)",margin:"3px 0 0"}}>Canjeado {fmtDate(p.redeemed_at)} · {p.points_spent} pts · Expira {fmtDate(p.expires_at)}</p></div>
        <span style={{fontSize:9.5,fontWeight:700,padding:"4px 10px",borderRadius:999,background:GOLD_GRADIENT,color:"#0A1628",letterSpacing:"0.1em",border:`1px solid ${GOLD_DEEP}`,textTransform:"uppercase"}}>Pendiente</span>
      </div>)}</div>
    </div>}

    {/* Catálogo */}
    <h3 style={{fontSize:12,fontWeight:700,color:"rgba(255,255,255,0.55)",margin:"0 0 14px",textTransform:"uppercase",letterSpacing:"0.1em"}}>{t("points.catalog")}</h3>
    {loading?<p style={{color:"rgba(255,255,255,0.4)",padding:"2rem 0",textAlign:"center"}}>{t("common.loading")}</p>:
    <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(260px,1fr))",gap:14,marginBottom:28}}>{catalog.map(r=>{
      const canRedeem=balance>=r.points_cost;
      return <div key={r.id} style={{background:"rgba(255,255,255,0.025)",border:`1px solid ${canRedeem?"rgba(184,149,106,0.28)":"rgba(255,255,255,0.06)"}`,borderRadius:16,padding:"20px 22px",display:"flex",flexDirection:"column",gap:12,opacity:canRedeem?1:0.55,transition:"all 180ms",position:"relative",overflow:"hidden"}} onMouseEnter={e=>{if(canRedeem){e.currentTarget.style.borderColor="rgba(184,149,106,0.5)";e.currentTarget.style.transform="translateY(-2px)";e.currentTarget.style.boxShadow=GOLD_GLOW;}}} onMouseLeave={e=>{if(canRedeem){e.currentTarget.style.borderColor="rgba(184,149,106,0.28)";e.currentTarget.style.transform="none";e.currentTarget.style.boxShadow="none";}}}>
        <div style={{display:"flex",alignItems:"center",justifyContent:"space-between",gap:10}}><span style={{fontSize:32,lineHeight:1}}>{r.icon||"🎁"}</span><span style={{fontSize:11,fontWeight:800,color:GOLD_LIGHT,padding:"4px 10px",background:"rgba(184,149,106,0.1)",border:"1px solid rgba(184,149,106,0.25)",borderRadius:999,letterSpacing:"0.04em",fontVariantNumeric:"tabular-nums"}}>{r.points_cost} pts</span></div>
        <div><p style={{fontSize:15,fontWeight:700,color:"#fff",margin:"0 0 4px",letterSpacing:"-0.01em"}}>{r.name}</p><p style={{fontSize:12,color:"rgba(255,255,255,0.55)",margin:0,lineHeight:1.5}}>{r.description}</p></div>
        <button disabled={!canRedeem||busy===r.id} onClick={()=>redeem(r)} style={{marginTop:"auto",padding:"10px 16px",fontSize:12,fontWeight:700,borderRadius:10,cursor:canRedeem?"pointer":"not-allowed",background:canRedeem?GOLD_GRADIENT:"rgba(255,255,255,0.04)",color:canRedeem?"#0A1628":"rgba(255,255,255,0.4)",border:canRedeem?`1px solid ${GOLD_DEEP}`:"1px solid rgba(255,255,255,0.06)",boxShadow:canRedeem?GOLD_GLOW:"none",letterSpacing:"0.02em",transition:"all 150ms"}}>{busy===r.id?t("points.redeeming"):canRedeem?`${t("points.redeemBtn")} →`:t("points.notEnough",{n:r.points_cost-balance})}</button>
      </div>;})}</div>}

    {/* Historial */}
    <h3 style={{fontSize:14,fontWeight:700,color:"#fff",margin:"24px 0 10px",textTransform:"uppercase",letterSpacing:"0.06em"}}>{t("points.history")}</h3>
    {txs.length===0?<p style={{color:"rgba(255,255,255,0.4)",textAlign:"center",padding:"2rem 0"}}>{t("points.noTx")}</p>:
    <div style={{background:"rgba(255,255,255,0.04)",border:"1px solid rgba(255,255,255,0.08)",borderRadius:12,overflow:"hidden"}}>{txs.map((tr,i)=><div key={tr.id} style={{display:"flex",justifyContent:"space-between",alignItems:"center",padding:"12px 16px",borderBottom:i<txs.length-1?"1px solid rgba(255,255,255,0.04)":"none",gap:12,flexWrap:"wrap"}}>
      <div><p style={{fontSize:12,fontWeight:700,color:txColor[tr.type]||"#fff",margin:0}}>{txLabel[tr.type]||tr.type}</p><p style={{fontSize:11,color:"rgba(255,255,255,0.45)",margin:"2px 0 0"}}>{tr.description||"—"}{tr.expires_at&&tr.type==="earn"?` · ${t("points.expiresOn",{date:fmtDate(tr.expires_at)})}`:""}</p></div>
      <div style={{textAlign:"right"}}><p style={{fontSize:14,fontWeight:800,color:tr.amount>0?"#22c55e":"#ef4444",margin:0}}>{tr.amount>0?"+":""}{tr.amount} pts</p><p style={{fontSize:10,color:"rgba(255,255,255,0.35)",margin:"2px 0 0"}}>{fmtDateTime(tr.created_at)}</p></div>
    </div>)}</div>}

    <p style={{fontSize:11,color:"rgba(255,255,255,0.35)",margin:"16px 0 0",textAlign:"center",fontStyle:"italic"}}>{t("points.howEarn")}</p>
  </div>;
}

function ServicesPage({client}){
  const {t}=useT();
  const code=client?.client_code||"";const name=client?`${client.first_name}`:"";
  const services=[
    {icon:["M12 1v22","M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6"],title:t("svc.payments.t"),desc:t("svc.payments.d"),cta:t("svc.payments.cta"),color:"#22c55e",tag:t("svc.popular")},
    {icon:["M21 21l-6-6m2-5a7 7 0 1 1-14 0 7 7 0 0 1 14 0z"],title:t("svc.suppliers.t"),desc:t("svc.suppliers.d"),cta:t("svc.suppliers.cta"),color:"#60a5fa",tag:null},
    {icon:["M9 11l3 3L22 4","M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11"],title:t("svc.inspect.t"),desc:t("svc.inspect.d"),cta:t("svc.inspect.cta"),color:"#a78bfa",tag:null},
    {icon:["M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z"],title:t("svc.consol.t"),desc:t("svc.consol.d"),cta:t("svc.consol.cta"),color:"#fb923c",tag:null},
    {icon:["M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z","M14 2v6h6","M16 13H8","M16 17H8","M10 9H8"],title:t("svc.advice.t"),desc:t("svc.advice.d"),cta:t("svc.advice.cta"),color:"#f97316",tag:null},
    {icon:["M20.59 13.41l-7.17 7.17a2 2 0 0 1-2.83 0L2 12V2h10l8.59 8.59a2 2 0 0 1 0 2.82z","M7 7h.01"],title:t("svc.insurance.t"),desc:t("svc.insurance.d"),cta:t("svc.insurance.cta"),color:"#ef4444",tag:null}
  ];
  const makeWA=(svc)=>encodeURIComponent(`Hola Bautista! Soy ${name} (${code}).\n\n${svc.cta}.\n\n${svc.title}\n\nGracias!`);
  return <div>
    <div style={{marginBottom:24}}>
      <h2 style={{fontSize:26,fontWeight:700,color:"#fff",margin:"0 0 6px",letterSpacing:"-0.02em"}}>{t("svc.title")}</h2>
      <p style={{fontSize:14,color:"rgba(255,255,255,0.4)",margin:0}}>{t("svc.subtitle")}</p>
    </div>
    <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:16}} className="grid-2">
      {services.map((svc,i)=><div key={i} style={{background:"rgba(255,255,255,0.028)",borderRadius:16,border:"1px solid rgba(255,255,255,0.06)",padding:"1.5rem",display:"flex",flexDirection:"column",justifyContent:"space-between",position:"relative",overflow:"hidden"}}>
        <div style={{position:"absolute",top:0,left:0,right:0,height:3,background:svc.color}}/>
        {svc.tag&&<span style={{position:"absolute",top:14,right:14,fontSize:10,fontWeight:700,padding:"3px 10px",borderRadius:6,background:`${svc.color}20`,color:svc.color,border:`1px solid ${svc.color}33`}}>{svc.tag}</span>}
        <div>
          <div style={{width:44,height:44,borderRadius:12,background:`${svc.color}15`,border:`1px solid ${svc.color}25`,display:"flex",alignItems:"center",justifyContent:"center",marginBottom:14}}>
            <svg width={22} height={22} viewBox="0 0 24 24" fill="none" stroke={svc.color} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">{svc.icon.map((d,j)=><path key={j} d={d}/>)}</svg>
          </div>
          <h3 style={{fontSize:16,fontWeight:700,color:"#fff",margin:"0 0 8px"}}>{svc.title}</h3>
          <p style={{fontSize:13,color:"rgba(255,255,255,0.45)",margin:"0 0 20px",lineHeight:1.5}}>{svc.desc}</p>
        </div>
        <a href={`https://wa.me/5491125088580?text=${makeWA(svc)}`} target="_blank" rel="noopener noreferrer" style={{display:"block",width:"100%",padding:"12px",fontSize:13,fontWeight:700,borderRadius:10,border:"none",cursor:"pointer",background:`linear-gradient(135deg,#25D366,#128C7E)`,color:"#fff",textAlign:"center",textDecoration:"none",boxSizing:"border-box"}}>{svc.cta} →</a>
      </div>)}
    </div>
  </div>;
}
// Cuenta corriente del cliente (rehecha el 16/10/2026): la idea es que cualquiera la siga sin ayuda.
// 1) Una frase con el estado de la cuenta y la cuentita de cómo se arma ese número.
// 2) Lo que hay que pagar ahora (importaciones listas para retirar y GI), cada una con el
//    desglose completo: de qué está hecho el costo, qué se sumó o descontó, qué se pagó y
//    cuánto queda.
// 3) El libro de movimientos por mes con el saldo después de cada uno; cada renglón se abre y
//    explica en una frase qué pasó y de dónde sale la plata (mismo desglose de la importación,
//    pagos con moneda/TC/comprobante, saldos a favor usados, etc.).
// 4) Una ayuda corta de cómo leerla.
function AccountPage({token,client,onOpenOp}){
  const {t,lang}=useT();
  const tx=(k,p)=>t(k,p); // (para el chequeo de i18n: asignaciones no son atributos JSX)
  const SKY="#8CC8F5";
  const [movs,setMovs]=useState([]);
  const [ops,setOps]=useState([]);
  const [pmtByOp,setPmtByOp]=useState({});
  const [giItemsByOp,setGiItemsByOp]=useState({});
  const [balance,setBalance]=useState(Number(client?.account_balance_usd||0));
  const [loading,setLoading]=useState(true);
  const [abierto,setAbierto]=useState({});
  const OPSEL="id,operation_code,description,channel,service_type,status,is_collected,created_at,closed_at,delivery_ready_at,delivery_completed_at,ri_entrega_directa,portal_hide_tracking,budget_total,budget_flete,budget_seguro,budget_taxes,budget_surcharge,shipping_to_door,shipping_cost,total_anticipos,debt_applied_usd,credit_applied_usd,discount_applied_usd";
  useEffect(()=>{if(!client?.id){setLoading(false);return;}(async()=>{
    const arr=(x)=>Array.isArray(x)?x:[];
    // Todas las importaciones del cliente con sus pagos: el libro muestra cada importación y cada pago.
    const [m,cl,os,giItems,pmt]=await Promise.all([
      dq("client_account_movements",{token,filters:`?client_id=eq.${client.id}&select=id,operation_id,type,amount_usd,description,created_at,movement_date,payment_method,receipt_url&order=created_at.asc`}),
      dq("clients",{token,filters:`?id=eq.${client.id}&select=account_balance_usd`}),
      dq("operations",{token,filters:`?client_id=eq.${client.id}&select=${OPSEL},pagos:operation_client_payments(id,amount_usd,payment_date,payment_method,receipt_url,notes,created_at)&order=created_at.desc`}),
      dq("operation_items",{token,filters:`?select=operation_id,description,quantity,unit_price_usd,operations!inner(client_id,service_type,status)&operations.client_id=eq.${client.id}&operations.service_type=eq.gestion_integral&operations.status=not.in.(operacion_cerrada,cancelada)`}),
      dq("payment_management",{token,filters:`?client_id=eq.${client.id}&operation_id=not.is.null&select=operation_id,client_amount_usd`}).catch(()=>[])
    ]);
    const gi={};arr(giItems).forEach(i=>{(gi[i.operation_id]=gi[i.operation_id]||[]).push(i);});
    const pm={};arr(pmt).forEach(p=>{pm[p.operation_id]=(pm[p.operation_id]||0)+Number(p.client_amount_usd||0);});
    setGiItemsByOp(gi);setPmtByOp(pm);
    setOps(arr(os).map(o=>({...o,pagos:arr(o.pagos).slice().sort((a,b)=>String(a.payment_date||"").localeCompare(String(b.payment_date||""))||String(a.created_at||"").localeCompare(String(b.created_at||"")))})));
    setMovs(arr(m));
    if(Array.isArray(cl)&&cl[0])setBalance(Number(cl[0].account_balance_usd||0));
    setLoading(false);
  })();},[client?.id,token]);

  const r2=v=>Math.round(Number(v||0)*100)/100;
  const num=v=>Number(v||0).toLocaleString("es-AR",{minimumFractionDigits:2,maximumFractionDigits:2});
  const usd2=v=>`USD ${num(v)}`;
  const signo=v=>`${v<-0.005?"−":v>0.005?"+":""}${usd2(Math.abs(v))}`;
  const LOCALE={es:"es-AR",en:"en-US",zh:"zh-CN",ru:"ru-RU"}[lang]||"es-AR";
  const aFecha=d=>new Date(String(d).length<=10?d+"T12:00:00":d);
  const fecha=d=>{try{return aFecha(d).toLocaleDateString(LOCALE,{day:"2-digit",month:"short",year:"numeric"});}catch{return d;}};
  const fechaCorta=d=>{try{return aFecha(d).toLocaleDateString(LOCALE,{day:"numeric",month:"short"}).replace("-"," ");}catch{return d;}};
  const mesDe=d=>{try{const s=aFecha(d).toLocaleDateString(LOCALE,{month:"long",year:"numeric"});return s.charAt(0).toUpperCase()+s.slice(1);}catch{return "";}};
  const metodoTxt=(m)=>m==="transferencia"||m==="transfer"?tx("acc.mTransfer"):m==="efectivo"||m==="cash"?tx("acc.mCash"):m==="cripto"||m==="crypto"?tx("acc.mCrypto"):(m||"");

  // ── Modelo de una importación: de qué está hecho el costo, qué se sumó/descontó, qué se pagó ──
  const modelo=(o)=>{
    if(!o)return null;
    const isGI=o.service_type==="gestion_integral";
    const isB=!!(o.channel||"").includes("negro");
    const bt=Number(o.budget_total||0);
    const ship=o.shipping_to_door?Number(o.shipping_cost||0):0;
    const pmtPend=Math.max(0,Number(pmtByOp[o.id]||0)-Number(o.total_anticipos||0));
    const lineas=[];let costo=0;
    if(isGI){
      (giItemsByOp[o.id]||[]).forEach(i=>{const q=Number(i.quantity||1),u=Number(i.unit_price_usd||0);if(q*u>0)lineas.push([`${i.description||tx("acc.cGoods")} × ${q}`,q*u]);});
      costo=lineas.reduce((s,[,v])=>s+v,0);
    }else{
      if(isB){if(bt-ship>0.005)lineas.push([tx("op.integralService"),bt-ship]);}
      else{
        if(Number(o.budget_flete)>0.005)lineas.push([tx("imports.freight"),Number(o.budget_flete)]);
        if(Number(o.budget_seguro)>0.005)lineas.push([tx("op.cargoInsurance"),Number(o.budget_seguro)]);
        // Los impuestos van solo si son parte de lo que se cobra. En la entrega directa a responsables inscriptos
        // los paga el cliente por su cuenta y el total no los trae: antes salían sumados y restados como "Bonificación".
        const imp=Number(o.budget_taxes||0);const sinImp=Number(o.budget_flete||0)+Number(o.budget_seguro||0)+Number(o.budget_surcharge||0)+ship;
        if(imp>0.005&&Math.abs(bt-sinImp-imp)<=Math.abs(bt-sinImp))lineas.push([tx("imports.taxes"),imp]);
        if(Number(o.budget_surcharge)>0.005)lineas.push([tx("op.overweight"),Number(o.budget_surcharge)]);
      }
      if(ship>0.005)lineas.push([tx("op.homeDelivery"),ship]);
      // Si el presupuesto se fijó a mano y las líneas no cierran, la diferencia se muestra como tal.
      const suma=lineas.reduce((s,[,v])=>s+v,0);const dif=r2(bt-suma);
      if(bt>0.005&&Math.abs(dif)>0.5)lineas.push([dif>0?tx("acc.cOther"):tx("acc.cBonus"),dif]);
      if(pmtPend>0.005)lineas.push([tx("acc.cPmtMgmt"),pmtPend]);
      costo=bt+pmtPend;
    }
    const deudaAnt=Number(o.debt_applied_usd||0),cred=Number(o.credit_applied_usd||0),desc=Number(o.discount_applied_usd||0);
    const aPagar=r2(costo+deudaAnt-cred-desc);
    const pagos=o.pagos||[];
    const pagado=r2(pagos.reduce((s,p)=>s+Number(p.amount_usd||0),0));
    return {o,isGI,isB,lineas,costo:r2(costo),deudaAnt,cred,desc,aPagar,pagos,pagado,saldo:Math.max(0,r2(aPagar-pagado))};
  };

  // Importaciones con saldo por pagar: Gestión Integral en curso y las listas para retirar sin cobrar.
  const pendientes=[...ops.filter(o=>o.service_type==="gestion_integral"&&o.status!=="operacion_cerrada"&&o.status!=="cancelada"),...ops.filter(o=>o.status==="entregada"&&o.service_type!=="gestion_integral"&&o.is_collected===false)];
  const pend=pendientes.map(modelo).filter(m=>m&&m.saldo>0.01);
  const pendTot=r2(pend.reduce((a,m)=>a+m.saldo,0));
  const neto=r2(balance-pendTot);
  const isCredit=neto>0.005,isDebt=neto<-0.005;
  const colorNeto=isCredit?"#22c55e":isDebt?"#f87171":"#fff";

  // ── Libro: importaciones (lo que costaron) y pagos, con el saldo que va quedando (lib/cuenta-libro) ──
  const opPorId={};ops.forEach(o=>{opPorId[o.id]=o;});
  // Libro (14/12/2026). Bautista: "que sea fácil de leer, fácil de explicar". Lo más nuevo arriba, un solo importe
  // (resta la importación, suma el pago) y el saldo que queda; sin debe/haber. Los meses son solo un título.
  const filasLibro=armarLibro({movs,ops,pendientes:Object.fromEntries(pend.map(m=>[m.o.id,r2(m.costo-m.desc)])),neto}).filas.slice().reverse();
  const mesesLibro=[];
  filasLibro.forEach((f)=>{const k=String(f.dia).slice(0,7);let b=mesesLibro[mesesLibro.length-1];if(!b||b.k!==k){b={k,mes:mesDe(f.dia),filas:[]};mesesLibro.push(b);}b.filas.push(f);});
  // Saldo a favor que se usó en cada importación (movimientos que el libro absorbe dentro de su renglón).
  const credPorOp={};movs.forEach(m=>{if(m.operation_id&&m.type==="applied"&&Number(m.amount_usd)<0)credPorOp[m.operation_id]=r2((credPorOp[m.operation_id]||0)-Number(m.amount_usd));});
  const conCodigo=(k,code)=>{const [a,b]=tx(k,{op:"§"}).split("§");return <>{a}<span style={{fontFamily:"'JetBrains Mono','SF Mono',monospace",fontSize:"0.92em",fontWeight:700,color:GOLD_LIGHT,whiteSpace:"nowrap"}}>{code}</span>{b}</>;};
  const concepto=(f)=>{
    if(f.tipo==="cargo")return conCodigo("acc.lnImport",f.code);
    if(f.tipo==="pagoOp")return conCodigo("acc.lnPayOp",f.code);
    if(f.tipo==="pagoCC")return tx("acc.lnPayCc");
    if(f.tipo==="ajuste")return f.amt>=0?tx("acc.lnAdjust"):tx("acc.lnAdjustMinus");
    if(f.tipo==="reintegro")return tx("acc.lnRefund");
    if(f.tipo==="inicio")return tx("acc.lnOpening");
    // Líneas sueltas: movimientos viejos que no guardaron la importación, o saldo aplicado a una que sigue en viaje.
    if(f.clase==="overpayment")return f.code?conCodigo("acc.lnOverpay",f.code):tx("acc.creditBal");
    if(f.clase==="debt")return f.code?conCodigo("acc.lnDebtOp",f.code):tx("acc.lnDebtGen");
    if(f.clase==="applied")return f.amt<0?(f.code?conCodigo("acc.lnCreditUsedOp",f.code):tx("acc.lnCreditUsedGen")):(f.code?conCodigo("acc.lnDebtAdded",f.code):tx("acc.lnDebtPaidGen"));
    return f.mov?.description||"";
  };
  const notaDe=(f)=>f.tipo==="cargo"?(()=>{const c=credPorOp[f.opId]||0;return c<=0.005?"":c>=-f.amt-0.01?tx("acc.paidWithCredit"):tx("acc.partWithCredit",{monto:usd2(c)});})():f.tipo==="pagoOp"?notaCliente(f.nota):f.tipo==="pagoCC"?String(f.mov?.description||"").split(" · ").slice(3).join(" · ").trim():(f.tipo==="ajuste"||f.tipo==="reintegro")?String(f.mov?.description||"").trim():"";

  // ── Estilos ──
  const lblS={fontSize:11,fontWeight:800,color:"rgba(255,255,255,0.5)",margin:"0 0 10px",textTransform:"uppercase",letterSpacing:"0.1em"};
  const MONO="'JetBrains Mono','SF Mono',monospace";
  const chipOp=(code)=>code?<span role="link" tabIndex={0} onClick={(e)=>{e.stopPropagation();onOpenOp?.(code);}} onKeyDown={(e)=>{if(e.key==="Enter"){e.stopPropagation();onOpenOp?.(code);}}} style={{padding:"1px 8px",borderRadius:6,border:"1px solid rgba(232,208,152,0.35)",background:"rgba(184,149,106,0.1)",color:GOLD_LIGHT,fontFamily:MONO,fontSize:11.5,fontWeight:700,cursor:onOpenOp?"pointer":"default"}}>{code}</span>:null;
  const toggle=(id)=>setAbierto(p=>({...p,[id]:!p[id]}));
  const linea=(l,v,o={})=><div style={{display:"flex",justifyContent:"space-between",alignItems:"baseline",gap:12,padding:o.total?"9px 0 0":"6px 0",borderTop:o.total?"1px solid rgba(255,255,255,0.18)":"none",marginTop:o.total?4:0}}>
    <span style={{fontSize:o.total?13:12.5,color:o.total?"#fff":"rgba(255,255,255,0.78)",fontWeight:o.total?800:500,lineHeight:1.45,minWidth:0}}>{l}</span>
    <span style={{fontSize:o.total?14.5:12.5,fontWeight:o.total?800:600,color:o.color||"#fff",fontVariantNumeric:"tabular-nums",whiteSpace:"nowrap"}}>{o.signed?signo(v):usd2(v)}</span>
  </div>;
  const cajaDet={padding:"12px 14px",borderRadius:12,background:"rgba(0,0,0,0.22)",border:"1px solid rgba(255,255,255,0.09)"};
  // Desglose completo de una importación con saldo: costo → sumas/descuentos → pagos → lo que queda.
  const Desglose=(m)=><div style={cajaDet}>
    <p style={{...lblS,color:SKY,marginBottom:4}}>{t("acc.whereFrom")}</p>
    {m.lineas.map(([l,v],i)=><div key={i}>{linea(l,v)}</div>)}
    {linea(t(m.isGI?"acc.cGoodsLanded":"acc.importCost"),m.costo,{total:true})}
    {(m.deudaAnt>0.005||m.cred>0.005||m.desc>0.005)&&<div style={{marginTop:8}}>
      {m.deudaAnt>0.005&&linea(t("acc.prevDebtAdded"),m.deudaAnt,{signed:true,color:"#fca5a5"})}
      {m.cred>0.005&&linea(t("acc.creditApplied"),-m.cred,{signed:true,color:"#4ade80"})}
      {m.desc>0.005&&linea(t("acc.discountApplied"),-m.desc,{signed:true,color:"#4ade80"})}
      {linea(t("acc.totalToPay"),m.aPagar,{total:true})}
    </div>}
    {m.pagos.length>0&&<div style={{marginTop:10}}>
      <p style={{...lblS,color:SKY,marginBottom:4}}>{t("acc.paymentsMade")}</p>
      {m.pagos.map(p=>{return <div key={p.id}>{linea(<>{fecha(p.payment_date)} · {metodoTxt(p.payment_method)}{notaCliente(p.notes)&&<span style={{display:"block",fontSize:11,color:"rgba(255,255,255,0.45)"}}>{notaCliente(p.notes)}</span>}</>,-Number(p.amount_usd||0),{signed:true,color:"#4ade80"})}</div>;})}
      {linea(t("acc.totalPaid"),-m.pagado,{total:true,signed:true,color:"#4ade80"})}
    </div>}
    {m.pagado>m.aPagar+0.005?linea(t("acc.overpaidBy"),m.pagado-m.aPagar,{total:true,signed:true,color:"#4ade80"}):linea(t("acc.leftToPay"),m.saldo,{total:true,color:"#fb923c"})}
  </div>;
  // De qué está hecho el costo de una importación del libro. Si se cobró distinto al presupuesto guardado, la
  // diferencia va como un renglón más; solo se omite cuando difiere más de un 10 % (el desglose no la explicaría).
  const Costo=(f)=>{const m=modelo(opPorId[f.opId]);const cargo=-f.amt;
    if(!m||!m.lineas.length)return null;
    const dif=r2(cargo-(m.costo-m.desc));
    if(Math.abs(dif)>Math.max(1,cargo*0.1))return null;
    return <div style={cajaDet}>
      {m.lineas.map(([l,v],i)=><div key={i}>{linea(l,v)}</div>)}
      {m.desc>0.005&&linea(t("acc.discountApplied"),-m.desc,{signed:true,color:"#4ade80"})}
      {Math.abs(dif)>0.02&&linea(t(dif>0?"acc.cOther":"acc.cBonus"),dif)}
      {linea(t(m.isGI?"acc.cGoodsLanded":"acc.importCost"),cargo,{total:true})}
    </div>;};
  const sal=(v)=><>{v<-0.005?"−":""}{num(Math.abs(v))}</>;

  return <div>
    {/* 1 · Estado de la cuenta en un renglón: la frase a la izquierda y el número a la derecha (14/12/2026, Bautista:
        "el inicio de la cuenta queda como muy abajo"). Sin aclaración debajo ni línea divisoria. */}
    <div style={{display:"flex",justifyContent:"space-between",alignItems:"baseline",flexWrap:"wrap",columnGap:16,rowGap:2,margin:"0 0 22px"}}>
      {loading?<p style={{margin:0,fontSize:"clamp(26px,7.5vw,36px)",fontWeight:800,color:"rgba(255,255,255,0.25)",lineHeight:1.15}}>…</p>
      :!isDebt&&!isCredit?<p style={{margin:0,fontSize:"clamp(24px,7vw,32px)",fontWeight:800,color:"#fff",letterSpacing:"-0.03em",lineHeight:1.15}}>{t("acc.hEven")}</p>
      :<>
        <p style={{margin:0,fontSize:17,fontWeight:700,color:"rgba(255,255,255,0.85)",lineHeight:1.3}}>{isDebt?t("acc.sDebt"):t("acc.sCredit")}</p>
        <p style={{margin:"0 0 0 auto",fontSize:"clamp(26px,7.5vw,36px)",fontWeight:800,color:colorNeto,letterSpacing:"-0.03em",fontVariantNumeric:"tabular-nums",lineHeight:1.15,whiteSpace:"nowrap"}}><span style={{fontSize:"0.45em",fontWeight:700,letterSpacing:"0.02em",marginRight:7,opacity:0.8}}>USD</span>{num(Math.abs(neto))}</p>
      </>}
    </div>

    {/* 2 · Por pagar ahora */}
    {pend.length>0&&<div style={{marginBottom:26}}>
      <p style={lblS}>{t("acc.payNow")}</p>
      <div style={{borderTop:"1px solid rgba(255,255,255,0.16)",borderBottom:"1px solid rgba(255,255,255,0.06)"}}>{pend.map((m,i)=>{const o=m.o;const op=!!abierto["p"+o.id];return <div key={o.id} style={{borderTop:i?"1px solid rgba(255,255,255,0.06)":"none"}}>
        <button onClick={()=>toggle("p"+o.id)} style={{display:"flex",alignItems:"center",gap:12,width:"100%",padding:"14px 0",background:"none",border:"none",cursor:"pointer",textAlign:"left",font:"inherit",color:"inherit"}}>
          <div style={{flex:1,minWidth:0}}>
            <div style={{display:"flex",alignItems:"center",gap:8,flexWrap:"wrap"}}>{chipOp(o.operation_code)}{m.isGI&&<span style={{fontSize:9.5,fontWeight:800,padding:"2px 8px",borderRadius:6,background:GOLD_GRADIENT,color:"#0A1628",letterSpacing:"0.06em",textTransform:"uppercase"}}>{t("acc.gi")}</span>}{o.status==="entregada"&&<span style={{fontSize:11,color:"#4ade80",fontWeight:700}}>{entregadaDirecta(o,client)?t("ol.delivered"):t("acc.readyForPickup")}</span>}</div>
            <p style={{margin:"4px 0 0",fontSize:12.5,color:"rgba(255,255,255,0.7)",overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap"}}>{o.description||t("acc.noDesc")}</p>
            <p style={{margin:"3px 0 0",fontSize:11.5,color:"rgba(255,255,255,0.45)"}}>{m.pagado>0.005?t("acc.youPaid",{paid:usd2(m.pagado),total:usd2(m.aPagar)}):t("acc.costIs",{v:usd2(m.aPagar)})}</p>
          </div>
          <div style={{textAlign:"right",whiteSpace:"nowrap"}}>
            <span style={{display:"block",fontSize:17,fontWeight:800,color:"#fb923c",fontVariantNumeric:"tabular-nums"}}>{usd2(m.saldo)}</span>
            <span style={{display:"block",fontSize:10.5,color:SKY,fontWeight:700,marginTop:2}}>{op?t("acc.hideDetail"):t("acc.seeDetail")} {op?"▲":"▼"}</span>
          </div>
        </button>
        {op&&<div style={{padding:"0 0 14px"}}>
          {Desglose(m)}
          {onOpenOp&&<button onClick={()=>onOpenOp(o.operation_code)} style={{marginTop:10,padding:"8px 14px",fontSize:12,fontWeight:700,borderRadius:9,border:"1px solid rgba(140,200,245,0.35)",background:"rgba(140,200,245,0.08)",color:SKY,cursor:"pointer"}}>{t("acc.viewImport")} →</button>}
        </div>}
      </div>;})}</div>
    </div>}

    {/* 3 · Libro: fecha · concepto · importe · saldo, lo más nuevo arriba */}
    <div style={{display:"flex",justifyContent:"space-between",alignItems:"baseline",gap:12,marginBottom:8}}>
      <p style={{...lblS,margin:0}}>{t("acc.ledgerTitle")}</p>
      <span style={{fontSize:11,color:"rgba(255,255,255,0.4)",whiteSpace:"nowrap"}}>{t("acc.inUsd")}</span>
    </div>
    {loading?<SkeletonTable rows={4} cols={3} hideHeader/>:filasLibro.length===0?<p style={{fontSize:13,color:"rgba(255,255,255,0.45)",margin:0}}>{t("acc.ledgerEmpty")}</p>
    :<div className="acl">
      <div className="acl-r acl-head"><span className="acl-f">{t("acc.colDate")}</span><span className="acl-c">{t("acc.colConcept")}</span><span className="acl-i">{t("acc.colAmount")}</span><span className="acl-s">{t("acc.colBalance")}</span></div>
      {mesesLibro.map((b)=><div key={b.k} className="acl-mes">
        <p className="acl-mt">{b.mes}</p>
        {b.filas.map((f)=>{const resta=f.amt<0;const esCargo=f.tipo==="cargo";const det=esCargo?Costo(f):null;const op=esCargo&&!!abierto[f.id];const nota=notaDe(f);
          const metodo=f.tipo==="pagoOp"||f.tipo==="pagoCC"?metodoTxt(f.metodo):"";
          const cuerpo=<>
            <span className="acl-f">{fechaCorta(f.dia)}</span>
            <span className="acl-c">
              <span className="acl-t">{concepto(f)}{metodo&&<span className="acl-m"> · {metodo}</span>}{f.pendiente&&<span className="acl-p"> · {t("acc.toPay")}</span>}{esCargo&&<svg className="acl-ch" aria-hidden="true" width="11" height="11" viewBox="0 0 12 12" style={{transform:op?"rotate(180deg)":"none"}}><path d="M2.5 4.5 6 8l3.5-3.5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"/></svg>}</span>
              {(nota||f.recibo)&&<span className="acl-sub">{nota&&<span style={{overflowWrap:"anywhere"}}>{nota}</span>}{f.recibo&&<a className="acl-a" href={f.recibo} target="_blank" rel="noreferrer">{t("acc.receipt")} ↗</a>}</span>}
            </span>
            <span className={resta?"acl-i acl-menos":"acl-i acl-mas"}>{resta?"−":"+"}{num(Math.abs(f.amt))}</span>
            <span className="acl-s"><span className="acl-sl">{t("acc.colBalance")} </span>{sal(f.saldo)}</span>
          </>;
          return <div key={f.id}>
            {esCargo?<button className="acl-r acl-btn" onClick={()=>toggle(f.id)} aria-expanded={op}>{cuerpo}</button>:<div className="acl-r">{cuerpo}</div>}
            {op&&<div className="acl-det">
              {det}
              {f.code&&onOpenOp&&<button onClick={()=>onOpenOp(f.code)} style={{marginTop:det?10:0,padding:"8px 14px",fontSize:12,fontWeight:700,borderRadius:9,border:"1px solid rgba(140,200,245,0.35)",background:"rgba(140,200,245,0.08)",color:SKY,cursor:"pointer"}}>{t("acc.viewImport")} {f.code} →</button>}
            </div>}
          </div>;})}
      </div>)}
    </div>}
    {/* Todo por clases (nada de grid en el style): en el celular cada renglón pasa a dos líneas, con el importe
        arriba y el saldo abajo. */}
    <style>{`.acl{border-top:1px solid rgba(255,255,255,.16)}
.acl-r{display:grid;grid-template-columns:64px minmax(0,1fr) 124px 124px;column-gap:14px;align-items:baseline;width:100%;margin:0;padding:10px 0;border:0;border-bottom:1px solid rgba(255,255,255,.06);border-radius:0;background:none;text-align:left;font:inherit;color:inherit}
.acl-head{padding:9px 0;border-bottom:0}
.acl-head span{font-size:10px!important;font-weight:800!important;letter-spacing:.09em;text-transform:uppercase;color:rgba(255,255,255,.45)!important}
.acl-mt{margin:0;padding:22px 0 9px;font-size:14.5px;font-weight:800;color:#fff;letter-spacing:-.01em;border-bottom:1px solid rgba(255,255,255,.16)}
.acl-mes:first-of-type .acl-mt{padding-top:10px}
.acl-f{font-size:12.5px;color:rgba(255,255,255,.55);font-variant-numeric:tabular-nums;white-space:nowrap;line-height:20px}
.acl-c{min-width:0}
.acl-t{display:block;font-size:13.5px;font-weight:600;color:#fff;line-height:20px}
.acl-m{font-weight:500;color:rgba(255,255,255,.55)}
.acl-p{font-weight:700;color:#fb923c}
.acl-ch{margin-left:7px;color:#8CC8F5;vertical-align:-1px;transition:transform .15s}
.acl-sub{display:flex;flex-wrap:wrap;align-items:center;column-gap:12px;row-gap:2px;margin-top:2px;font-size:11.5px;color:rgba(255,255,255,.5);line-height:18px}
.acl-a{color:#8CC8F5;font-weight:700;text-decoration:underline;text-underline-offset:3px;padding:3px 0;white-space:nowrap}
.acl-i,.acl-s{text-align:right;font-variant-numeric:tabular-nums;white-space:nowrap;font-size:13.5px;line-height:20px}
.acl-i{color:#fff;font-weight:700}
.acl-mas{color:#4ade80}
.acl-menos{color:#f87171}
.acl-s{color:rgba(255,255,255,.72);font-weight:600}
.acl-sl{display:none}
.acl-btn{cursor:pointer}
.acl-btn:hover{background:rgba(255,255,255,.03)}
.acl-det{padding:6px 0 14px 78px;border-bottom:1px solid rgba(255,255,255,.06)}
@media (max-width:640px){
.acl-head{display:none}
.acl-r{grid-template-columns:48px minmax(0,1fr) auto;grid-template-rows:auto 1fr;column-gap:10px;row-gap:1px;padding:11px 0;align-items:start}
.acl-f{grid-column:1;grid-row:1 / span 2}
.acl-c{grid-column:2;grid-row:1 / span 2}
.acl-i{grid-column:3;grid-row:1}
.acl-s{grid-column:3;grid-row:2;font-size:11.5px;font-weight:600;line-height:17px;color:rgba(255,255,255,.6)}
.acl-sl{display:inline;color:rgba(255,255,255,.4);font-weight:500}
.acl-mt{padding-top:20px}
.acl-det{padding-left:0}
}`}</style>
  </div>;
}
function InternationalPaymentsPage({client,token}){
  // Gestiones de pago del cliente (AGP). La calculadora sigue siendo lo primero, pero abajo ve el
  // historial de los giros que le gestionamos, con lo que pago y el estado de cada uno.
  const [misAgp,setMisAgp]=useState([]);
  useEffect(()=>{(async()=>{
    if(!token||!client?.id)return;
    const r=await dq("payment_management",{token,filters:`?client_id=eq.${client.id}&select=id,agp_code,date,description,client_amount_usd,client_currency,client_amount_ars,client_paid,client_paid_amount_usd,client_paid_date,giro_status,giro_payment_method,giro_receipt_url,operations(operation_code)&order=date.desc,created_at.desc`}).catch(()=>[]);
    const lista=Array.isArray(r)?r:[];
    // Comprobantes de lo que pagó (30/10/2026): los pagos de cada gestión con su comprobante.
    const ids=lista.map(g=>g.id).filter(Boolean);
    const cs=ids.length?await dq("payment_management_cobros",{token,filters:`?payment_management_id=in.(${ids.join(",")})&receipt_url=not.is.null&select=payment_management_id,date,receipt_url&order=date.asc`}).catch(()=>[]):[];
    setMisAgp(lista.map(g=>({...g,comprobantes:(Array.isArray(cs)?cs:[]).filter(c=>c.payment_management_id===g.id)})));
  })();},[token,client?.id]);
  const {t}=useT();
  // WhatsApp de Argencargo para derivar pagos internacionales
  const WA_PHONE="5491125088580";
  const [origin,setOrigin]=useState("");      // "china" | "usa"
  const [amountStr,setAmountStr]=useState("");
  const [method,setMethod]=useState("");      // "cash" | "transfer"
  const bankInfo="";   // el paso de datos bancarios se sacó: el cliente los manda por WhatsApp
  const onAmount=v=>{if(v===""||/^\d*\.?\d*$/.test(v))setAmountStr(v);};
  const amount=Number(amountStr)||0;
  // Tarifas
  const pctArgencargo=0.0225;                  // 2,25% (bajó de 3,25% el 12/09/2026)
  const FIXED_USD=100;                         // cargo fijo por operación, igual para China y USA
  const fixedUsd=origin?FIXED_USD:0;
  const commission=amount*pctArgencargo;
  const pctTransfer=method==="transfer"?0.025:0; // recargo 2.5% si paga por transferencia
  const transferSurcharge=(amount+commission+fixedUsd)*pctTransfer;
  const total=amount+commission+fixedUsd+transferSurcharge;
  const canAdvance=origin&&amount>0&&method;
  const resetAll=()=>{setOrigin("");setAmountStr("");setMethod("");};

  const canSend=canAdvance; // Datos bancarios son opcionales — el cliente puede mandar la foto por WA

  const originLabel=origin==="usa"?"Estados Unidos 🇺🇸":origin==="china"?"China 🇨🇳":"";
  const methodLabel=method==="cash"?t("pay.cashNoFee"):method==="transfer"?"Transferencia (+2,5%)":"";
  const wireLabel=origin==="usa"?"Transferencia WIRE":origin==="china"?"Transferencia SWIFT":"";

  const buildWAMessage=()=>{
    const fmt=n=>n.toLocaleString("es-AR",{minimumFractionDigits:2,maximumFractionDigits:2});
    const hasBankInfo=bankInfo.trim().length>0;
    const lines=[
      "Hola Argencargo 👋, quiero gestionar un *pago internacional*.",
      "",
      `*Cliente:* ${client?.first_name||""} ${client?.last_name||""} (${client?.client_code||"—"})`,
      `*Destino:* ${originLabel}`,
      `*Importe al proveedor:* USD ${fmt(amount)}`,
      `*Método de pago a Argencargo:* ${methodLabel}`,
      "",
      "*Detalle del cálculo:*",
      `• Importe al proveedor: USD ${fmt(amount)}`,
      `• ${wireLabel} (${(pctArgencargo*100).toLocaleString("es-AR",{minimumFractionDigits:2,maximumFractionDigits:2})}%): USD ${fmt(commission)}`,
      `• Cargo fijo: USD ${fmt(fixedUsd)}`,
      ...(pctTransfer>0?[`• Recargo transferencia (2,5%): USD ${fmt(transferSurcharge)}`]:[]),
      `*TOTAL A ABONAR A ARGENCARGO: USD ${fmt(total)}*`,
      "",
      "*Datos del beneficiario:*",
      ...(hasBankInfo?[bankInfo.trim(),"","Te paso también la foto / captura original por acá 👇 para doble chequeo."]:["Te mando la foto / captura con los datos del proveedor por acá 👇"]),
      "",
      "Quedo a la espera de la confirmación para coordinar el pago. ¡Gracias!",
    ];
    return encodeURIComponent(lines.join("\n"));
  };

  // Paleta local del rediseño (12/09/2026): celeste para etiquetas, dorado solo para importes.
  const SKYP="#8CC8F5";
  const HAIRP="1px solid rgba(255,255,255,0.13)";
  const PANELP={background:"linear-gradient(180deg, rgba(13,24,45,0.96), rgba(8,16,32,0.96))",border:HAIRP,borderRadius:18,padding:"24px 26px",boxShadow:"0 16px 40px rgba(0,0,0,0.3)"};
  const LBLP={fontSize:13,fontWeight:800,letterSpacing:"0.1em",textTransform:"uppercase",color:SKYP,margin:0,textAlign:"center",lineHeight:1.35};
  const usdP=n=>n.toLocaleString("es-AR",{minimumFractionDigits:2,maximumFractionDigits:2});
  const CARD_H=74;
  const waHref=`https://wa.me/${WA_PHONE}?text=${buildWAMessage()}`;

  return <div>
    <h2 style={{fontSize:22,fontWeight:800,color:"#fff",margin:"0 0 22px",letterSpacing:"0.14em",textTransform:"uppercase",textAlign:"center"}}>{t("pay.title")}</h2>

    <div style={PANELP}>
      {/* Pasos 1 y 2, uno al lado del otro */}
      <div className="pay-top" style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:20,alignItems:"start"}}>
        <div>
          <p style={LBLP}>{t("pay.step1")}</p>
          <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:10,marginTop:11}}>
            {[{k:"china",flag:"🇨🇳",label:t("origin.china"),via:"SWIFT"},{k:"usa",flag:"🇺🇸",label:t("origin.usa"),via:"WIRE"}].map(o=>{const active=origin===o.k;
              return <div key={o.k} onClick={()=>setOrigin(o.k)} style={{height:CARD_H,boxSizing:"border-box",padding:"0 12px",display:"flex",flexDirection:"column",alignItems:"center",justifyContent:"center",gap:4,borderRadius:13,cursor:"pointer",border:`1px solid ${active?"rgba(232,208,152,0.7)":"rgba(255,255,255,0.16)"}`,background:active?"rgba(184,149,106,0.14)":"rgba(255,255,255,0.05)",boxShadow:active?GOLD_GLOW:"none",transition:"border-color 160ms"}}>
                <span style={{display:"flex",alignItems:"center",gap:7,minWidth:0}}>
                  <span style={{fontSize:19,lineHeight:1,flexShrink:0}}>{o.flag}</span>
                  <span style={{fontSize:13,fontWeight:900,color:"#fff",letterSpacing:"0.06em",textTransform:"uppercase",whiteSpace:"nowrap",overflow:"hidden",textOverflow:"ellipsis"}}>{o.label}</span>
                </span>
                <span style={{fontSize:10.5,fontWeight:700,color:active?GOLD_LIGHT:SKYP,whiteSpace:"nowrap"}}>{o.via} · {(pctArgencargo*100).toLocaleString("es-AR",{minimumFractionDigits:2,maximumFractionDigits:2})}% + USD {FIXED_USD}</span>
              </div>;})}
          </div>
        </div>
        <div>
          <p style={LBLP}>{t("pay.step2")}</p>
          <div style={{height:CARD_H,boxSizing:"border-box",marginTop:11,display:"flex",alignItems:"center",justifyContent:"center",gap:10,padding:"0 18px",background:"rgba(255,255,255,0.05)",border:HAIRP,borderRadius:13}}>
            <span style={{fontSize:12.5,fontWeight:800,color:GOLD_LIGHT,letterSpacing:"0.1em",flexShrink:0}}>USD</span>
            <input type="text" inputMode="decimal" value={amountStr} onChange={e=>onAmount(e.target.value)} placeholder="0,00" style={{width:"100%",minWidth:0,background:"transparent",border:"none",outline:"none",color:"#fff",fontSize:26,fontWeight:900,fontVariantNumeric:"tabular-nums",padding:0,letterSpacing:"-0.02em",textAlign:"center"}}/>
          </div>
        </div>
      </div>

      {/* Paso 3 · a lo largo, no alto */}
      <p style={{...LBLP,marginTop:22}}>{t("pay.step3")}</p>
      <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:10,marginTop:11}}>
        {[{k:"cash",label:t("pay.cash"),sub:t("pay.cashSub"),icon:"💵"},{k:"transfer",label:t("pay.transfer"),sub:t("pay.transferSub"),icon:"🏦"}].map(o=>{const active=method===o.k;
          return <div key={o.k} onClick={()=>setMethod(o.k)} style={{display:"flex",alignItems:"center",justifyContent:"center",gap:10,padding:"14px 16px",borderRadius:13,cursor:"pointer",border:`1px solid ${active?"rgba(232,208,152,0.7)":"rgba(255,255,255,0.16)"}`,background:active?"rgba(184,149,106,0.14)":"rgba(255,255,255,0.05)",boxShadow:active?GOLD_GLOW:"none"}}>
            <span style={{fontSize:18,lineHeight:1}}>{o.icon}</span>
            <span style={{fontSize:13.5,fontWeight:900,color:"#fff",letterSpacing:"0.06em",textTransform:"uppercase",whiteSpace:"nowrap"}}>{o.label}</span>
            <span style={{fontSize:11.5,fontWeight:700,color:active?GOLD_LIGHT:SKYP,whiteSpace:"nowrap"}}>· {o.sub}</span>
          </div>;})}
      </div>

      {/* Total + salida directa a WhatsApp */}
      {canAdvance
        ?<>
          <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",gap:12,flexWrap:"wrap",marginTop:22,padding:"16px 22px",borderRadius:13,background:GOLD_GRADIENT,boxShadow:GOLD_GLOW}}>
            <span style={{fontSize:12,fontWeight:900,color:"#0A1628",textTransform:"uppercase",letterSpacing:"0.11em"}}>{t("pay.totalToArgencargo")}</span>
            <span style={{fontSize:29,fontWeight:900,color:"#0A1628",fontVariantNumeric:"tabular-nums",letterSpacing:"-0.02em",whiteSpace:"nowrap"}}>USD {usdP(total)}</span>
          </div>
          <div style={{display:"flex",justifyContent:"center",gap:10,marginTop:16,flexWrap:"wrap"}}>
            <a href={waHref} target="_blank" rel="noopener noreferrer" style={{display:"inline-flex",alignItems:"center",gap:9,padding:"14px 30px",fontSize:13.5,fontWeight:900,letterSpacing:"0.06em",textTransform:"uppercase",borderRadius:12,background:"linear-gradient(135deg,#25D366,#128C7E)",color:"#fff",textDecoration:"none",boxShadow:"0 8px 26px rgba(37,211,102,0.3)"}}>
              <svg width="17" height="17" viewBox="0 0 24 24" fill="currentColor"><path d="M17.5 14.4c-.3-.1-1.8-.9-2-1-.3-.1-.5-.1-.7.1-.2.3-.8 1-.9 1.2-.2.2-.3.2-.6.1-.3-.1-1.3-.5-2.4-1.5-.9-.8-1.5-1.8-1.7-2.1-.2-.3 0-.5.1-.6l.4-.5c.1-.2.2-.3.3-.5.1-.2 0-.4 0-.5l-.9-2.2c-.2-.6-.5-.5-.7-.5h-.6c-.2 0-.5.1-.8.4-.3.3-1 1-1 2.5s1.1 2.9 1.2 3.1c.1.2 2.1 3.2 5.1 4.5 2.5 1 3 .8 3.6.8.6-.1 1.8-.7 2-1.4.3-.7.3-1.3.2-1.4-.1-.2-.3-.2-.6-.4zM12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2zm0 18.2c-1.5 0-3-.4-4.3-1.2l-.3-.2-3 .8.8-2.9-.2-.3A8.2 8.2 0 1 1 12 20.2z"/></svg>
              {t("pay.advance")} →
            </a>
            <button onClick={resetAll} style={{padding:"14px 20px",fontSize:12.5,fontWeight:700,borderRadius:12,border:HAIRP,background:"rgba(255,255,255,0.05)",color:"rgba(255,255,255,0.6)",cursor:"pointer"}}>{t("pay.startOver")}</button>
          </div>
          <p style={{fontSize:12,color:"rgba(255,255,255,0.5)",margin:"12px 0 0",textAlign:"center",lineHeight:1.5}}>{t("pay.waNote")}</p>
        </>
        :<p style={{fontSize:12.5,color:"rgba(255,255,255,0.45)",margin:"22px 0 0",textAlign:"center"}}>{!origin?t("pay.step1Sub"):amount<=0?t("pay.step2Sub"):t("pay.step3Sub")}</p>}
    </div>

    {/* Historial de gestiones de pago del cliente. La calculadora de arriba es para estimar; esto es
        lo que ya se le gestionó, con su código AGP. */}
    {misAgp.length>0&&<div style={{marginTop:36}}>
      <h3 style={{fontSize:17,fontWeight:800,color:"#fff",margin:"0 0 16px",letterSpacing:"0.12em",textTransform:"uppercase",textAlign:"center"}}>{t("pay.yourRequests")}</h3>
      <div style={{display:"flex",flexDirection:"column",gap:8}}>
        {misAgp.map((g,i)=>{
          // Lo que paga el cliente: en pesos (con centavos) si se le cobró por transferencia, si no en USD.
          const enArs=g.client_currency==="ARS"&&Number(g.client_amount_ars)>0;
          const monto=enArs?Number(g.client_amount_ars):Number(g.client_amount_usd??0);
          const pagado=!!g.client_paid;
          // Girado = la transferencia al proveedor ya tiene su comprobante (las gestiones viejas, con el giro confirmado).
          const enviado=g.giro_status==="confirmado"&&(g.giro_payment_method!=="cable"||!!g.giro_receipt_url);
          const docs=[...(g.comprobantes||[]).map((c,k,arr)=>({url:c.receipt_url,l:arr.length>1?`${t("pay.yourPayment")} ${k+1}`:t("pay.yourPayment")})),...(g.giro_receipt_url?[{url:g.giro_receipt_url,l:t("pay.supplierPayment")}]:[])];
          const chipG=(txt,c,on)=><span style={{fontSize:10,fontWeight:800,letterSpacing:"0.05em",textTransform:"uppercase",padding:"4px 10px",borderRadius:999,whiteSpace:"nowrap",color:on?c:"rgba(255,255,255,0.45)",background:on?`${c}1f`:"rgba(255,255,255,0.06)",border:`1px solid ${on?`${c}59`:"rgba(255,255,255,0.12)"}`}}>{txt}</span>;
          return <div key={g.agp_code||i} style={{padding:"15px 18px",background:"linear-gradient(180deg, rgba(13,24,45,0.9), rgba(8,16,32,0.9))",border:HAIRP,borderRadius:14,display:"flex",alignItems:"center",gap:14,flexWrap:"wrap",boxShadow:"0 8px 22px rgba(0,0,0,0.2)"}}>
            <div style={{flex:1,minWidth:200}}>
              <p style={{fontSize:14,fontWeight:800,color:"#fff",margin:0,letterSpacing:"0.03em"}}>
                <span style={{fontFamily:"'JetBrains Mono','SF Mono',monospace",color:GOLD_LIGHT}}>{g.agp_code||"—"}</span>
                {g.description?<span style={{fontWeight:600,color:"rgba(255,255,255,0.8)"}}> · {g.description}</span>:null}
              </p>
              <p style={{fontSize:12,color:SKYP,margin:"5px 0 0",fontWeight:600}}>
                {g.date?formatDate(g.date):""}{g.operations?.operation_code?` · ${t("pay.forOp")} ${g.operations.operation_code}`:""}
              </p>
            </div>
            <span style={{display:"flex",gap:6,flexWrap:"wrap"}}>
              {chipG(pagado?"Pagado":t("op.paymentPending"),pagado?"#4ade80":"#fbbf24",true)}
              {chipG(enviado?"Girado":t("pay.inProgress"),"#4ade80",enviado)}
            </span>
            <span style={{fontSize:19,fontWeight:900,color:"#fff",whiteSpace:"nowrap",fontVariantNumeric:"tabular-nums",letterSpacing:"-0.01em"}}><span style={{fontSize:11,fontWeight:700,color:"rgba(255,255,255,0.6)",marginRight:5}}>{enArs?"$":"USD"}</span>{monto.toLocaleString("es-AR",{minimumFractionDigits:2,maximumFractionDigits:2})}</span>
            {docs.length>0&&<div style={{flexBasis:"100%",display:"flex",alignItems:"center",gap:8,flexWrap:"wrap",paddingTop:12,marginTop:2,borderTop:"1px solid rgba(255,255,255,0.06)"}}>
              <span style={{fontSize:10.5,fontWeight:800,letterSpacing:"0.1em",textTransform:"uppercase",color:"rgba(255,255,255,0.45)",marginRight:4}}>{t("pay.receipts")}</span>
              {docs.map((d,k)=><a key={k} href={d.url} target="_blank" rel="noopener noreferrer" style={{display:"inline-flex",alignItems:"center",gap:7,height:34,padding:"0 13px",borderRadius:10,border:"1px solid rgba(140,200,245,0.3)",background:"rgba(140,200,245,0.08)",color:"#8CC8F5",fontSize:12.5,fontWeight:700,textDecoration:"none",whiteSpace:"nowrap"}}>
                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6"/></svg>{d.l}
              </a>)}
            </div>}
          </div>;
        })}
      </div>
    </div>}
  </div>;
}

function DashShell({children,page,setPage,role,client,user,onLogout,token}){
  const name=client?`${client.first_name} ${client.last_name}`:user?.email||"";const code=client?.client_code||"";const nav=CN;const [mobOpen,setMobOpen]=useState(false);
  const {t,lang,setLang}=useT();
  const sidebarContent=<>
    <div style={{padding:"24px 20px 20px",borderBottom:"1px solid rgba(255,255,255,0.06)",display:"flex",justifyContent:"center",alignItems:"center",position:"relative"}}>
      <img src={LOGO} alt="AC" style={{width:"100%",height:"auto",maxHeight:50,objectFit:"contain"}}/>
      <button className="mob-close" onClick={()=>setMobOpen(false)} style={{display:"none",position:"absolute",right:16,top:16,background:"none",border:"none",color:"rgba(255,255,255,0.6)",fontSize:20,cursor:"pointer"}}>✕</button>
    </div>
    {code&&<div style={{padding:"16px 20px 4px"}}><span style={{fontSize:9,fontWeight:700,color:"rgba(255,255,255,0.25)",textTransform:"uppercase",letterSpacing:"0.12em"}}>{t("common.client")}</span><p style={{fontSize:13,fontWeight:700,color:GOLD_LIGHT,margin:"3px 0 0",fontFamily:"'JetBrains Mono','SF Mono',monospace",letterSpacing:"0.06em"}}>{code}</p></div>}
    <nav style={{flex:1,padding:"6px 10px 14px",overflowY:"auto"}}>{CN_SECTIONS.map(sec=><div key={sec.section} style={{marginTop:14}}>
      <p style={{fontSize:10,fontWeight:700,color:"rgba(255,255,255,0.32)",margin:"0 0 6px",padding:"0 14px",textTransform:"uppercase",letterSpacing:"0.14em"}}>{t(sec.skey)}</p>
      {sec.items.map(item=>{const active=page===item.key;return <button key={item.key} onClick={()=>{setPage(item.key);setMobOpen(false);}} style={{width:"100%",display:"flex",alignItems:"center",gap:11,padding:"8px 14px",marginBottom:1,borderRadius:8,border:"none",cursor:"pointer",fontSize:13,fontWeight:active?700:500,letterSpacing:"-0.005em",background:active?"linear-gradient(90deg, rgba(184,149,106,0.10), rgba(184,149,106,0.02))":"transparent",color:active?"#fff":"rgba(255,255,255,0.55)",transition:"all 150ms",position:"relative"}} onMouseEnter={e=>{if(!active){e.currentTarget.style.background="rgba(255,255,255,0.04)";e.currentTarget.style.color="rgba(255,255,255,0.9)";}}} onMouseLeave={e=>{if(!active){e.currentTarget.style.background="transparent";e.currentTarget.style.color="rgba(255,255,255,0.55)";}}}>{active&&<span style={{position:"absolute",left:-10,top:6,bottom:6,width:3,background:GOLD_GRADIENT,borderRadius:"0 3px 3px 0"}}/>}<svg width={16} height={16} viewBox="0 0 24 24" fill="none" stroke={active?GOLD_LIGHT:"rgba(255,255,255,0.5)"} strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" style={{flexShrink:0,opacity:active?1:0.9}}>{item.p.map((d,i)=><path key={i} d={d}/>)}</svg><span style={{flex:1,textAlign:"left",lineHeight:1.25}}>{item.tkey?t(item.tkey):item.label}</span></button>;})}
    </div>)}</nav>
    <div style={{padding:"14px 16px",borderTop:"1px solid rgba(255,255,255,0.06)"}}><div style={{display:"flex",alignItems:"center",gap:10,marginBottom:12}}><div style={{width:34,height:34,borderRadius:"50%",background:"linear-gradient(135deg, rgba(184,149,106,0.2), rgba(184,149,106,0.08))",border:"1px solid rgba(184,149,106,0.2)",display:"flex",alignItems:"center",justifyContent:"center",fontWeight:700,fontSize:12,color:GOLD_LIGHT,letterSpacing:"0.03em"}}>{(client?.first_name?.[0]||"U").toUpperCase()}{(client?.last_name?.[0]||"").toUpperCase()}</div><div style={{flex:1,minWidth:0}}><p style={{fontSize:12.5,fontWeight:600,color:"#fff",margin:0,overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap"}}>{name}</p><p style={{fontSize:10.5,color:"rgba(255,255,255,0.4)",margin:"1px 0 0",letterSpacing:"0.04em"}}>{t("common.client")}</p></div></div>
    <div style={{display:"flex",gap:4,marginBottom:10}}>{LANGS.map(L=><button key={L.code} onClick={()=>setLang(L.code)} title={L.label} style={{flex:1,padding:"5px 0",fontSize:14,background:lang===L.code?"rgba(184,149,106,0.18)":"rgba(255,255,255,0.03)",border:`1px solid ${lang===L.code?"rgba(184,149,106,0.35)":"rgba(255,255,255,0.06)"}`,borderRadius:6,cursor:"pointer",color:"#fff"}}>{L.flag}</button>)}</div>
    <button onClick={onLogout} style={{width:"100%",padding:"8px 10px",fontSize:11.5,background:"transparent",border:"1px solid rgba(255,255,255,0.08)",borderRadius:8,color:"rgba(255,255,255,0.5)",cursor:"pointer",fontWeight:600,letterSpacing:"0.04em",transition:"all 150ms"}} onMouseEnter={e=>{e.currentTarget.style.borderColor="rgba(184,149,106,0.35)";e.currentTarget.style.color=GOLD_LIGHT;}} onMouseLeave={e=>{e.currentTarget.style.borderColor="rgba(255,255,255,0.08)";e.currentTarget.style.color="rgba(255,255,255,0.5)";}}>{t("common.logout")}</button>
    <a href="/terminos" target="_blank" rel="noopener" style={{display:"block",marginTop:8,fontSize:10,color:"rgba(255,255,255,0.3)",textDecoration:"none",textAlign:"center"}}>{t("common.terms")}</a></div>
  </>;
  return <div style={{minHeight:"100vh",fontFamily:"'Inter','Segoe UI','Helvetica Neue',Arial,sans-serif",background:DARK_BG,position:"relative"}}><div style={{position:"fixed",inset:0,pointerEvents:"none",zIndex:0}}><WorldMap/></div>
    <style>{`
      html,body{background:#0A1628;color-scheme:dark}
      html{scrollbar-color:rgba(184,149,106,0.3) #0A1628}
      @keyframes pulse{0%,100%{opacity:1;transform:scale(1);}50%{opacity:0.85;transform:scale(1.05);}}
      .pc-hint::placeholder{color:rgba(232,208,152,0.85);font-weight:700;letter-spacing:0.08em;font-family:Inter,sans-serif;font-size:11px}
      .ol-guia:hover{border-color:rgba(140,200,245,0.65)!important;background:rgba(140,200,245,0.16)!important}
      @media(max-width:768px){
        .sidebar-desktop{display:none!important}
        .mob-header{display:flex!important}
        .mob-close{display:block!important}
        .desktop-notif-bar{display:none!important}
        .main-content{margin-left:0!important;padding-top:calc(60px + env(safe-area-inset-top))!important;padding-bottom:calc(74px + env(safe-area-inset-bottom))!important;overflow-x:hidden!important}
        .main-inner{padding:16px!important;max-width:100vw!important;box-sizing:border-box!important}
        .ac-mob-bottom-nav{display:flex!important}
        .mob-overlay{display:block!important}
        .mob-sidebar{display:flex!important}
        .grid-2{grid-template-columns:1fr!important}
        .grid-4{grid-template-columns:1fr 1fr!important}
        .grid-5{grid-template-columns:1fr 1fr!important}
        .stats-grid{grid-template-columns:1fr 1fr!important}
        .ac-hero-grid{grid-template-columns:1fr!important;gap:10px!important}
        .ac-hero-grid>div{padding:14px 16px!important}
        .ac-hero-grid>div:first-child{padding:16px 18px!important}
        h3{font-size:12px!important}
        .op-progress{overflow-x:auto;-webkit-overflow-scrolling:touch}
        .op-info{flex-wrap:wrap!important;gap:12px!important}
        h2{font-size:18px!important}
        .origin-picker{grid-template-columns:1fr 1fr!important;gap:10px!important}
        .origin-picker>button{height:76px!important}
        .origin-name{font-size:15px!important;letter-spacing:0.12em!important}
        .pay-top{grid-template-columns:1fr!important;gap:18px!important}
        .dep-head{display:none!important}
        .dep-row{grid-template-columns:30px 1fr 1fr!important}
        .dep-track{grid-column:2/-1}
        .op-pk-head{display:none!important}
        .ol-head{display:none!important}
        .ol-row{grid-template-columns:1fr 1fr!important}
        .ol-cod{grid-column:1/-1}
        .ol-desc{grid-column:1/-1}
        .ol-stage{grid-column:1/-1;text-align:left!important}
        .ol-stage>div{justify-content:flex-start!important}
        .ol-arrow{display:none}
        .op-pk-row{grid-template-columns:1fr 1fr!important}
        .op-pk-track{grid-column:1/-1}
        .pc-head,.pk-head{display:none!important}
        .pc-row{grid-template-columns:1fr 1fr!important}
        .pc-desc,.pc-tail-full{grid-column:1/-1!important}
        .pk-row{grid-template-columns:1fr 1fr 1fr!important}
        .pk-info,.pk-prod{grid-column:1/-1!important}
        .rs-head{flex-wrap:wrap!important}
        .batt-picker{grid-template-columns:1fr!important}
        .rs-head{flex-wrap:wrap!important;gap:10px!important}
        .rs-price{flex-basis:100%!important;order:3;padding-left:60px!important;font-size:20px!important}
        .rs-stats>div{flex-basis:100%!important;border-left:none!important;padding:6px 0!important}
        .calc-steps{overflow-x:auto!important;-webkit-overflow-scrolling:touch;gap:4px!important;padding-bottom:6px!important;flex-wrap:nowrap!important;scrollbar-width:none}
        .calc-steps::-webkit-scrollbar{display:none}
        .calc-steps .step-label{font-size:10px!important}
        .calc-steps .step-circle{width:22px!important;height:22px!important;font-size:10px!important;min-width:22px!important}
        .calc-origin-flag{margin-right:4px!important;padding:4px 8px!important}
        .calc-origin-flag span:last-child{font-size:10px!important}
        .delivery-opts{flex-wrap:wrap!important}
        .delivery-opts>div{flex:none!important;width:100%!important}
        .result-card-title{font-size:16px!important}
        .grid-tax{grid-template-columns:1fr 1fr!important}
        .origin-picker{gap:12px!important}
        .origin-picker>div{width:auto!important;flex:1!important;min-width:0!important;padding:1.5rem 1rem!important}
        .origin-picker p:first-child{font-size:40px!important}
      }
      @media(min-width:769px){
        .mob-header{display:none!important}
        .mob-sidebar{display:none!important}
        .mob-overlay{display:none!important}
        .desktop-notif-bar{display:flex!important}
      }
    `}</style>
    {/* Mobile header */}
    {/* Encabezado del celu (04/10/2026): respeta el notch (safe-area) y el menú pasó a la barra de abajo,
        donde se alcanza con el pulgar; arriba quedaba tapado. */}
    <div className="mob-header" style={{display:"none",position:"fixed",top:0,left:0,right:0,height:"calc(56px + env(safe-area-inset-top))",paddingTop:"env(safe-area-inset-top)",boxSizing:"border-box",background:"rgba(10,22,40,0.92)",backdropFilter:"blur(12px)",borderBottom:"1px solid rgba(255,255,255,0.08)",alignItems:"center",justifyContent:"space-between",paddingLeft:16,paddingRight:16,zIndex:20}}>
      <img src={LOGO} alt="AC" style={{height:28}}/>
      <div style={{display:"flex",alignItems:"center",gap:8}}>{code&&<span style={{fontSize:12,fontWeight:700,color:IC,fontFamily:"monospace"}}>{code}</span>}</div>
    </div>
    {/* Mobile overlay */}
    {mobOpen&&<div className="mob-overlay" style={{display:"none",position:"fixed",inset:0,background:"rgba(0,0,0,0.6)",zIndex:25}} onClick={()=>setMobOpen(false)}/>}
    {/* Mobile sidebar */}
    {mobOpen&&<div className="mob-sidebar" style={{display:"none",position:"fixed",top:0,left:0,bottom:0,width:280,paddingTop:"env(safe-area-inset-top)",paddingBottom:"env(safe-area-inset-bottom)",boxSizing:"border-box",background:"rgba(10,22,40,0.98)",borderRight:"1px solid rgba(255,255,255,0.08)",flexDirection:"column",zIndex:30,overflow:"auto"}}>{sidebarContent}</div>}
    {/* Desktop sidebar */}
    <div className="sidebar-desktop" style={{width:240,position:"fixed",top:0,left:0,bottom:0,background:"rgba(0,0,0,0.35)",backdropFilter:"blur(12px)",borderRight:"1px solid rgba(255,255,255,0.07)",display:"flex",flexDirection:"column",zIndex:10,overflow:"auto"}}>{sidebarContent}</div>
    <div className="main-content" style={{marginLeft:240,minHeight:"100vh",position:"relative",zIndex:1}}>
      {/* Bell flotante en lugar de sticky bar — alineado con el saludo del cabezal de cada página. */}
      <div className="main-inner" style={{maxWidth:1200,margin:"0 auto",padding:"30px 32px"}}>{children}</div></div>
    <WhatsAppFab message={`Hola Argencargo! 👋 Soy ${client?.first_name||""} ${client?.last_name||""}${client?.client_code?` (${client.client_code})`:""}, tengo una consulta.`}/>
    {/* Bottom nav mobile (≤768px) — 5 acciones más usadas. El resto via "más" → sidebar */}
    <nav className="ac-mob-bottom-nav" style={{display:"none",position:"fixed",bottom:0,left:0,right:0,zIndex:25,background:"rgba(10,22,40,0.95)",backdropFilter:"blur(18px)",borderTop:"1px solid rgba(255,255,255,0.08)",padding:"6px 8px calc(10px + env(safe-area-inset-bottom))",justifyContent:"space-around",alignItems:"flex-start",overflow:"visible"}}>
      {/* Tres accesos (18/09/2026): importaciones · calculadora (centro, elevada) · depósito.
          Cotizaciones salió de acá — se llega desde el menú. "Más" también: abría el mismo
          menú que el ☰ del encabezado, así que era un botón de cuatro para lo mismo.
          El ícono de la calculadora era un cuadrado con dos líneas (parecía una tabla): ahora
          es una calculadora, con pantalla y teclas. */}
      {[
        {key:"imports",ic:["M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z","M3.27 6.96 12 12.01l8.73-5.05","M12 22.08V12"],l:t("nav.imports")},
        {key:"calculator",ic:["M7 2h10a2 2 0 0 1 2 2v16a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2z","M8.5 6.5h7v3.2h-7z","M9 14h.01","M12 14h.01","M15 14h.01","M9 18h.01","M12 18h.01","M15 18h.01"],l:t("nav.calculator"),centro:true},
        {key:"deposito",ic:["M3 9l9-6 9 6v11a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1z","M9 21V12h6v9","M3 9h18"],l:t("nav.deposito")},
        {key:"__menu",ic:["M4 6h16","M4 12h16","M4 18h16"],l:"Menú"},
      ].map(it=>{const active=page===it.key;
        if(it.key==="__menu")return <button key={it.key} onClick={()=>setMobOpen(true)} style={{position:"relative",flex:1,maxWidth:90,display:"flex",flexDirection:"column",alignItems:"center",gap:3,padding:"6px 4px",background:"transparent",border:"none",color:mobOpen?GOLD_LIGHT:"rgba(255,255,255,0.55)",cursor:"pointer",borderRadius:8}}>
          <svg width={22} height={22} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">{it.ic.map((d,i)=><path key={i} d={d}/>)}</svg>
          <span style={{fontSize:10,fontWeight:500,letterSpacing:"0.02em"}}>{it.l}</span>
        </button>;
        if(it.centro)return <button key={it.key} onClick={()=>setPage(it.key)} aria-label={it.l} style={{flex:1,maxWidth:90,display:"flex",flexDirection:"column",alignItems:"center",gap:4,padding:0,background:"transparent",border:"none",cursor:"pointer"}}>
          <span style={{width:46,height:46,marginTop:-16,borderRadius:"50%",display:"flex",alignItems:"center",justifyContent:"center",background:GOLD_GRADIENT,border:`1px solid ${GOLD_DEEP}`,boxShadow:active?"0 6px 20px rgba(232,208,152,0.45)":"0 5px 16px rgba(0,0,0,0.4)",color:"#0A1628",flexShrink:0}}>
            <svg width={24} height={24} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">{it.ic.map((d,i)=><path key={i} d={d}/>)}</svg>
          </span>
          <span style={{fontSize:10,fontWeight:active?800:600,color:active?GOLD_LIGHT:"rgba(255,255,255,0.6)",letterSpacing:"0.02em",whiteSpace:"nowrap"}}>{it.l}</span>
        </button>;
        return <button key={it.key} onClick={()=>setPage(it.key)} style={{position:"relative",flex:1,maxWidth:90,display:"flex",flexDirection:"column",alignItems:"center",gap:3,padding:"6px 4px",background:"transparent",border:"none",color:active?GOLD_LIGHT:"rgba(255,255,255,0.55)",cursor:"pointer",borderRadius:8,transition:"color 150ms"}}>
        <svg width={22} height={22} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">{it.ic.map((d,i)=><path key={i} d={d}/>)}</svg>
        <span style={{fontSize:10,fontWeight:active?700:500,letterSpacing:"0.02em",overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap",maxWidth:"100%"}}>{it.l}</span>
        {active&&<span style={{position:"absolute",top:0,width:24,height:2,background:GOLD_GRADIENT,borderRadius:"0 0 2px 2px"}}/>}
      </button>;})}
    </nav>
  </div>;
}
function ReferralsPage({token,client}){
  const {t}=useT();
  const [referrals,setReferrals]=useState([]);
  const [lo,setLo]=useState(true);
  const [copied,setCopied]=useState(false);
  const [movements,setMovements]=useState([]);
  useEffect(()=>{(async()=>{
    if(!client?.id){setLo(false);return;}
    const [refs,movs]=await Promise.all([
      dq("clients",{token,filters:`?referred_by_client_id=eq.${client.id}&select=client_code,first_name,last_name,referral_credited_at,created_at&order=created_at.desc`}),
      dq("client_account_movements",{token,filters:`?client_id=eq.${client.id}&description=ilike.*referido*&select=*&order=created_at.desc`}),
    ]);
    setReferrals(Array.isArray(refs)?refs:[]);
    setMovements(Array.isArray(movs)?movs:[]);
    setLo(false);
  })();},[client?.id,token]);
  const refLink=typeof window!=="undefined"?`${window.location.origin}/portal?ref=${client?.client_code||""}`:"";
  const totalGanado=movements.filter(m=>Number(m.amount_usd)>0).reduce((s,m)=>s+Number(m.amount_usd),0);
  const acreditados=referrals.filter(r=>r.referral_credited_at).length;
  const pendientes=referrals.length-acreditados;
  const copy=async()=>{try{await navigator.clipboard.writeText(refLink);setCopied(true);setTimeout(()=>setCopied(false),2500);}catch{prompt(t("ref.copyLink"),refLink);}};
  const shareWA=()=>{const msg=encodeURIComponent(`Hola! Te recomiendo Argencargo para importar desde China/USA/España. Si te registrás con mi link recibís USD 50 de descuento en tu primera importación 🚀\n\n${refLink}`);window.open(`https://wa.me/?text=${msg}`,"_blank");};
  return <div>
    <h2 style={{fontSize:26,fontWeight:700,color:"#fff",margin:"0 0 8px",letterSpacing:"-0.02em"}}>{t("ref.title")}</h2>
    <p style={{fontSize:13,color:"rgba(255,255,255,0.55)",margin:"0 0 24px"}}>{t("ref.headerSub")}</p>

    {/* Cards de stats */}
    <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(160px,1fr))",gap:14,marginBottom:24}}>
      <div style={{background:"rgba(34,197,94,0.08)",border:"1px solid rgba(34,197,94,0.25)",borderRadius:14,padding:"16px 20px"}}>
        <p style={{fontSize:10,fontWeight:700,color:"rgba(255,255,255,0.5)",margin:"0 0 4px",textTransform:"uppercase",letterSpacing:"0.06em"}}>{t("ref.earned")}</p>
        <p style={{fontSize:24,fontWeight:800,color:"#22c55e",margin:0,fontVariantNumeric:"tabular-nums"}}>USD {totalGanado.toFixed(0)}</p>
      </div>
      <div style={{background:"rgba(184,149,106,0.06)",border:"1px solid rgba(184,149,106,0.25)",borderRadius:14,padding:"16px 20px"}}>
        <p style={{fontSize:10,fontWeight:700,color:"rgba(255,255,255,0.5)",margin:"0 0 4px",textTransform:"uppercase",letterSpacing:"0.06em"}}>{t("ref.credited")}</p>
        <p style={{fontSize:24,fontWeight:800,color:GOLD_LIGHT,margin:0,fontVariantNumeric:"tabular-nums"}}>{acreditados}</p>
      </div>
      <div style={{background:"rgba(255,255,255,0.025)",border:"1px solid rgba(255,255,255,0.08)",borderRadius:14,padding:"16px 20px"}}>
        <p style={{fontSize:10,fontWeight:700,color:"rgba(255,255,255,0.5)",margin:"0 0 4px",textTransform:"uppercase",letterSpacing:"0.06em"}}>{t("ref.pending")}</p>
        <p style={{fontSize:24,fontWeight:800,color:"rgba(255,255,255,0.7)",margin:0,fontVariantNumeric:"tabular-nums"}}>{pendientes}</p>
      </div>
    </div>

    {/* Link a compartir */}
    <div style={{background:"linear-gradient(135deg, rgba(184,149,106,0.12), rgba(212,177,122,0.06))",border:`1.5px solid rgba(184,149,106,0.4)`,borderRadius:16,padding:"22px 26px",marginBottom:24}}>
      <p style={{fontSize:11,fontWeight:700,color:GOLD_LIGHT,margin:"0 0 6px",textTransform:"uppercase",letterSpacing:"0.08em"}}>🔗 {t("ref.yourLink")}</p>
      <h3 style={{fontSize:16,fontWeight:700,color:"#fff",margin:"0 0 12px"}}>{t("ref.shareIt")}</h3>
      <div style={{display:"flex",gap:8,alignItems:"center",padding:"10px 14px",background:"rgba(0,0,0,0.3)",border:"1px solid rgba(255,255,255,0.1)",borderRadius:10,marginBottom:14,flexWrap:"wrap"}}>
        <code style={{flex:1,minWidth:200,fontSize:12.5,color:"#fff",fontFamily:"'JetBrains Mono','SF Mono',monospace",overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap"}}>{refLink}</code>
        <button onClick={copy} style={{padding:"7px 14px",fontSize:11,fontWeight:700,borderRadius:7,border:"none",cursor:"pointer",background:copied?"#22c55e":"linear-gradient(135deg,#B8956A,#D4B17A)",color:copied?"#fff":"#0A1628",whiteSpace:"nowrap",transition:"all 200ms"}}>{copied?`✓ ${t("ref.copied")}`:`📋 ${t("ref.copy")}`}</button>
      </div>
      <button onClick={shareWA} style={{display:"inline-flex",alignItems:"center",gap:8,padding:"10px 18px",fontSize:13,fontWeight:700,borderRadius:10,border:"none",cursor:"pointer",background:"#25D366",color:"#fff"}}>
        <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor"><path d="M.057 24l1.687-6.163a11.867 11.867 0 0 1-1.587-5.946C.16 5.335 5.495 0 12.05 0a11.817 11.817 0 0 1 8.413 3.488 11.824 11.824 0 0 1 3.48 8.414c-.003 6.557-5.338 11.892-11.893 11.892a11.9 11.9 0 0 1-5.688-1.448L.057 24z"/></svg>
        {t("ref.shareWA")}
      </button>
    </div>

    {/* Cómo funciona */}
    <div style={{background:"rgba(255,255,255,0.025)",border:"1px solid rgba(255,255,255,0.06)",borderRadius:14,padding:"20px 24px",marginBottom:24}}>
      <h3 style={{fontSize:13,fontWeight:700,color:"#fff",margin:"0 0 14px",textTransform:"uppercase",letterSpacing:"0.06em"}}>{t("ref.howSteps")}</h3>
      <div style={{display:"flex",flexDirection:"column",gap:12}}>
        {[
          {n:1,t:t("ref.step1.t"),d:t("ref.step1.d")},
          {n:2,t:t("ref.step2.t"),d:t("ref.step2.d")},
          {n:3,t:t("ref.step3.t"),d:t("ref.step3.d")},
          {n:4,t:t("ref.step4.t"),d:t("ref.step4.d")},
        ].map(s=><div key={s.n} style={{display:"flex",gap:14,alignItems:"flex-start"}}>
          <div style={{flexShrink:0,width:28,height:28,borderRadius:"50%",background:`linear-gradient(135deg,${GOLD},${GOLD_LIGHT})`,display:"flex",alignItems:"center",justifyContent:"center",fontWeight:800,color:"#0A1628",fontSize:13}}>{s.n}</div>
          <div><p style={{fontSize:13,fontWeight:700,color:"#fff",margin:"0 0 2px"}}>{s.t}</p><p style={{fontSize:12,color:"rgba(255,255,255,0.55)",margin:0,lineHeight:1.5}}>{s.d}</p></div>
        </div>)}
      </div>
    </div>

    {/* Lista de referidos */}
    <h3 style={{fontSize:13,fontWeight:700,color:"#fff",margin:"0 0 12px",textTransform:"uppercase",letterSpacing:"0.06em"}}>{t("ref.myReferrals")} ({referrals.length})</h3>
    {lo?<p style={{color:"rgba(255,255,255,0.4)"}}>{t("common.loading")}</p>:referrals.length===0?<div style={{padding:"2rem",background:"rgba(255,255,255,0.02)",border:"1px dashed rgba(255,255,255,0.08)",borderRadius:12,textAlign:"center"}}><p style={{fontSize:13,color:"rgba(255,255,255,0.5)",margin:0}}>{t("ref.emptyShareNow")}</p></div>:<div style={{display:"flex",flexDirection:"column",gap:8}}>
      {referrals.map(r=>{const credited=!!r.referral_credited_at;return <div key={r.client_code} style={{padding:"12px 16px",background:credited?"rgba(34,197,94,0.06)":"rgba(255,255,255,0.025)",border:`1px solid ${credited?"rgba(34,197,94,0.25)":"rgba(255,255,255,0.06)"}`,borderRadius:10,display:"flex",justifyContent:"space-between",alignItems:"center",gap:10,flexWrap:"wrap"}}>
        <div style={{flex:1,minWidth:180}}>
          <p style={{fontSize:13,fontWeight:600,color:"#fff",margin:"0 0 2px"}}>{r.first_name} {r.last_name||""} <span style={{color:GOLD_LIGHT,fontFamily:"monospace",fontSize:11,marginLeft:6}}>{r.client_code}</span></p>
          <p style={{fontSize:11,color:"rgba(255,255,255,0.45)",margin:0}}>{t("ref.signedUp",{date:formatDate(r.created_at)})}{credited?` · ${t("ref.creditedOn",{date:formatDate(r.referral_credited_at)})}`:""}</p>
        </div>
        <span style={{fontSize:10,fontWeight:800,padding:"4px 10px",borderRadius:5,background:credited?"rgba(34,197,94,0.18)":"rgba(255,255,255,0.06)",color:credited?"#22c55e":"rgba(255,255,255,0.55)",letterSpacing:"0.05em"}}>{credited?"✓ +USD 50":`⏳ ${t("ref.firstOpPending")}`}</span>
      </div>;})}
    </div>}
  </div>;
}

// Sección t("mar.title"): cargas que ya están en un contenedor pero
// todavía no son operación. Solo lectura, sin precio. No muestra naviera ni N° de contenedor.
function Dashboard({profile,client,user,token,onLogout}){
  const {t}=useT();
  const [batFotosByOp,setBatFotosByOp]=useState({});const [tabOp,setTabOp]=useState(null);const [page,setPage]=useState("imports");const [calcPreset,setCalcPreset]=useState(null);const [ops,setOps]=useState([]);const [itemsByOp,setItemsByOp]=useState({});const [pmtsByOp,setPmtsByOp]=useState({});const [cliPmtsByOp,setCliPmtsByOp]=useState({});const [ccOps,setCcOps]=useState(()=>new Set());const [selOp,setSelOp]=useState(null);const [lo,setLo]=useState(false);const [vuelosByOp,setVuelosByOp]=useState({});const [depPkgs,setDepPkgs]=useState([]);const [pendingVouchersCount,setPendingVouchersCount]=useState(0);const [mCargo,setMCargo]=useState([]);const [mCargoLoading,setMCargoLoading]=useState(false);
  const loadOps=async()=>{setLo(true);
    // Filtro explícito por client_id: normalmente RLS lo hace solo para clientes logueados,
    // pero en admin preview mode el token es de admin (ve TODO) y necesitamos filtrar acá.
    const cId=client?.id;
    if(!cId){setLo(false);return;}
    // Cargas marítimas en camino (en contenedor, todavía sin operación) — vía endpoint con whitelist.
    // Ese endpoint puede tardar varios segundos cuando la función está dormida (13/10/2026: 1 a 11 s),
    // así que la última respuesta queda guardada en el navegador y se muestra al instante; cuando
    // llega la nueva, se reemplaza. Si nunca se cargó, se espera hasta 1,5 s para que no "salte".
    const mKey=`ac_mcargo_${cId}`;let mCache=null;try{mCache=JSON.parse(localStorage.getItem(mKey)||"null");}catch{}
    if(Array.isArray(mCache))setMCargo(mCache);else setMCargoLoading(true);
    const mCargoP=ensureFreshToken(token).then(tk=>fetch(`/api/portal/maritime-cargo?client_id=${cId}`,{headers:{Authorization:`Bearer ${tk}`}})).then(r=>r.ok?r.json():null).then(d=>Array.isArray(d?.cargo)?d.cargo:null).catch(()=>null);
    mCargoP.then(c=>{setMCargoLoading(false);if(!c)return;setMCargo(c);try{localStorage.setItem(mKey,JSON.stringify(c));}catch{}});
    dq("operation_packages",{token,filters:`?client_id=eq.${cId}&operation_id=is.null&reenviado_at=is.null&select=*&order=created_at.asc`}).then(d=>setDepPkgs(Array.isArray(d)?d:[])).catch(()=>setDepPkgs([]));
    // Vuelo de cada op aérea (05/11/2026): define si el cliente la ve en tránsito o en documentación.
    ensureFreshToken(token).then(tk=>fetch(`/api/portal/vuelos?client_id=${cId}`,{headers:{Authorization:`Bearer ${tk}`}})).then(r=>r.ok?r.json():null).then(d=>{if(d&&d.vuelos)setVuelosByOp(d.vuelos);if(d&&d.baterias)setBatFotosByOp(d.baterias);}).catch(()=>{});
    const [r,it,pm,cp,tv,ccm]=await Promise.all([
      dq("operations",{token,filters:`?client_id=eq.${cId}&select=*&order=created_at.desc`}),
      dq("operation_items",{token,filters:`?select=operation_id,operations!inner(client_id)&operations.client_id=eq.${cId}`}),
      dq("payment_management",{token,filters:`?select=operation_id,client_amount_usd,client_paid,operations!inner(client_id)&operations.client_id=eq.${cId}`}),
      dq("operation_client_payments",{token,filters:`?select=operation_id,amount_usd,operations!inner(client_id)&operations.client_id=eq.${cId}`}),
      dq("tier_rewards",{token,filters:`?client_id=eq.${cId}&status=eq.pending&select=id`}),
      dq("client_account_movements",{token,filters:`?client_id=eq.${cId}&type=eq.debt&operation_id=not.is.null&select=operation_id,description`})
    ]);
    // Importaciones cerradas a cuenta corriente (11/10/2026): en la lista dicen "A cuenta corriente".
    setCcOps(new Set((Array.isArray(ccm)?ccm:[]).filter(x=>/cuenta corriente/i.test(x.description||"")).map(x=>x.operation_id)));
    // 21/10/2026: la lista ya no espera a las cargas marítimas; mientras llegan se muestra un esqueleto en su lugar.
    const list=Array.isArray(r)?r:[];setOps(list);const m={};(Array.isArray(it)?it:[]).forEach(x=>{m[x.operation_id]=(m[x.operation_id]||0)+1;});setItemsByOp(m);const pmap={};(Array.isArray(pm)?pm:[]).forEach(p=>{if(p.client_paid)return;pmap[p.operation_id]=(pmap[p.operation_id]||0)+Number(p.client_amount_usd||0);});setPmtsByOp(pmap);const cmap={};(Array.isArray(cp)?cp:[]).forEach(p=>{cmap[p.operation_id]=(cmap[p.operation_id]||0)+Number(p.amount_usd||0);});setCliPmtsByOp(cmap);setPendingVouchersCount(Array.isArray(tv)?tv.length:0);setLo(false);
    // Deep-link: ?op=AC-XXXX → auto-open that operation
    if(typeof window!=="undefined"){const params=new URLSearchParams(window.location.search);const opCode=params.get("op");if(opCode){const found=list.find(o=>o.operation_code===opCode);if(found){setSelOp(found);setPage("imports");window.history.replaceState({},"",window.location.pathname);}}}
  };
  useEffect(()=>{if(page==="imports"||page==="deposito")loadOps();},[page]);
  useEffect(()=>{let last=Date.now();const onFocus=()=>{if(document.visibilityState==="visible"&&page==="imports"&&!selOp&&Date.now()-last>5000){last=Date.now();loadOps();}};document.addEventListener("visibilitychange",onFocus);window.addEventListener("focus",onFocus);return()=>{document.removeEventListener("visibilitychange",onFocus);window.removeEventListener("focus",onFocus);};},[page,selOp]);
  // Navegación inter-widget (ej. hero widget -> points)
  useEffect(()=>{const h=(e)=>{if(e?.detail){setPage(e.detail);setSelOp(null);}};if(typeof window!=="undefined")window.addEventListener("ac_nav",h);return()=>{if(typeof window!=="undefined")window.removeEventListener("ac_nav",h);};},[]);
  const clientWithCount={...client,_pending_vouchers_count:pendingVouchersCount};
  return <DashShell page={page} setPage={p=>{setPage(p);setSelOp(null);}} role="cliente" client={client} user={user} onLogout={onLogout} token={token}>
    <NuevasTarifas t={t} client={client} onVerTarifas={()=>{setPage("rates");setSelOp(null);}}/>
    {page==="imports"&&!selOp&&<><NuevasTarifas soloBanner t={t} client={client} onVerTarifas={()=>{setPage("rates");setSelOp(null);}}/><HolidayBanner/>{lo?<div style={{padding:"1rem 0"}}><div style={{display:"grid",gridTemplateColumns:"repeat(4,1fr)",gap:14,marginBottom:28}}>{[0,1,2,3].map(i=><div key={i} style={{background:"rgba(255,255,255,0.025)",border:"1px solid rgba(255,255,255,0.06)",borderRadius:14,padding:"20px 22px"}}><Skeleton w={80} h={10} style={{marginBottom:12}}/><Skeleton w={60} h={28}/></div>)}</div>{[0,1,2].map(i=><div key={i} style={{background:"rgba(255,255,255,0.025)",border:"1px solid rgba(255,255,255,0.06)",borderRadius:16,padding:"1.5rem 1.75rem",marginBottom:14}}><div style={{display:"flex",gap:10,marginBottom:14}}><Skeleton w={100} h={14}/><Skeleton w={130} h={20} br={999}/></div><Skeleton w="50%" h={20} style={{marginBottom:16}}/><div style={{display:"flex",gap:12,marginBottom:14}}>{[0,1,2,3,4,5,6,7].map(j=><Skeleton key={j} w={38} h={38} br={999}/>)}</div><div style={{display:"flex",gap:28}}><Skeleton w={70} h={30}/><Skeleton w={80} h={30}/><Skeleton w={120} h={30}/></div></div>)}</div>:<OperationsList ops={ops} onSelect={(o,tab)=>{setTabOp(tab?{id:o.id,tab}:null);setSelOp(o);}} client={clientWithCount} token={token} onReload={loadOps} itemsByOp={itemsByOp} pmtsByOp={pmtsByOp} cliPmtsByOp={cliPmtsByOp} ccOps={ccOps} mCargo={mCargo} mCargoLoading={mCargoLoading} vuelos={vuelosByOp}/>}</>}
    {page==="imports"&&selOp&&<OperationDetail op={selOp} token={token} client={client} vuelo={vuelosByOp[selOp.id]||null} fotosBateria={batFotosByOp[selOp.id]||null} tabInicial={tabOp?.id===selOp.id?tabOp.tab:null} onBack={()=>{setSelOp(null);setTabOp(null);loadOps();}}/>}
    {page==="deposito"&&<>
      <h2 style={{fontSize:22,fontWeight:800,color:"#fff",margin:"0 0 22px",letterSpacing:"0.14em",textTransform:"uppercase",textAlign:"center"}}>{t("nav.deposito")}</h2>
      <DepositoView pkgs={depPkgs} token={token} client={client} onCreated={op=>{setOps(p=>[op,...p]);setDepPkgs([]);setPage("imports");setSelOp(op);loadOps();}}/>
      <ReclamoBulto token={token} client={client}/>
    </>}
    {page==="profile"&&<ProfilePage client={client} token={token}/>}
    {page==="rates"&&<RatesPage token={token} client={client}/>}
    {page==="calculator"&&<CalculatorPage token={token} client={client} preset={calcPreset}/>}
    {page==="services"&&<ServicesPage client={client}/>}
    {page==="quotes"&&<QuotesPage token={token} client={client} onEdit={q=>{setCalcPreset({...q,_t:Date.now()});setPage("calculator");setSelOp(null);}} onOpenOp={op=>{setSelOp(op);setPage("imports");}}/>}
    {/* Puntos y Referidos desactivados (11/06/2026) — rutas removidas, componentes quedan como código muerto para reactivar. */}
    {page==="payments"&&<InternationalPaymentsPage client={client} token={token}/>}
    {page==="account"&&<AccountPage token={token} client={client} onOpenOp={(code)=>{const o=ops.find(x=>x.operation_code===code);if(o){setSelOp(o);setPage("imports");}}}/>}
    {page==="support"&&<SupportPage token={token} client={client}/>}
    {!["imports","deposito","profile","rates","calculator","services","quotes","points","payments","account","support","referrals"].includes(page)&&<div style={{textAlign:"center",padding:"4rem 0"}}><h2 style={{fontSize:20,fontWeight:700,color:"#fff",margin:"0 0 8px",textTransform:"uppercase"}}>{page.replace("_"," ")}</h2><p style={{fontSize:14,color:"rgba(255,255,255,0.4)"}}>{t("common.inDevelopment")}</p></div>}
  </DashShell>;
}
// ═══════════════════════════════════════════════════════════════
// TUTORIAL ONBOARDING — se muestra la primera vez que entra un cliente
// nuevo (clients.tutorial_completed=false). Al terminar/skip, marca
// el flag en la DB para no volver a aparecer. Puede re-lanzarse desde
// la página "Mi Cuenta" con el botón "Ver tutorial de nuevo".
// ═══════════════════════════════════════════════════════════════
function AnnouncementModal({client,token,onClose}){
  const {t}=useT();
  const A=anuncio(t);
  const [closing,setClosing]=useState(false);
  const dismiss=async()=>{
    if(closing)return;
    setClosing(true);
    try{await dq("clients",{method:"PATCH",token,filters:`?id=eq.${client.id}`,body:{announcement_seen:A.key}});}catch(e){console.error("announcement dismiss",e);}
    onClose();
  };
  return <div onClick={dismiss} style={{position:"fixed",inset:0,zIndex:1000,background:"rgba(5,12,24,0.78)",backdropFilter:"blur(6px)",display:"flex",alignItems:"center",justifyContent:"center",padding:20}}>
    <div onClick={e=>e.stopPropagation()} style={{maxWidth:460,width:"100%",background:"linear-gradient(180deg, rgba(20,30,48,0.98), rgba(12,20,36,0.98))",border:"1px solid rgba(184,149,106,0.35)",borderRadius:18,padding:"30px 28px",boxShadow:"0 24px 70px rgba(0,0,0,0.5)",textAlign:"center"}}>
      <div style={{fontSize:40,marginBottom:8}}>{A.emoji}</div>
      <h2 style={{fontSize:20,fontWeight:800,margin:"0 0 10px",background:GOLD_GRADIENT,WebkitBackgroundClip:"text",WebkitTextFillColor:"transparent",backgroundClip:"text"}}>{A.title}</h2>
      <p style={{fontSize:13.5,color:"rgba(255,255,255,0.7)",margin:"0 0 18px",lineHeight:1.5}}>{A.intro}</p>
      <div style={{display:"flex",flexDirection:"column",gap:8,marginBottom:18}}>
        {A.rows.map(([k,v],i)=><div key={i} style={{display:"flex",justifyContent:"space-between",alignItems:"center",padding:"10px 16px",background:"rgba(184,149,106,0.08)",border:"1px solid rgba(184,149,106,0.18)",borderRadius:10}}>
          <span style={{fontSize:13,color:"rgba(255,255,255,0.75)"}}>{k}</span>
          <span style={{fontSize:15,fontWeight:800,color:GOLD_LIGHT,fontFeatureSettings:'"tnum"'}}>{v}</span>
        </div>)}
      </div>
      <p style={{fontSize:11.5,color:"rgba(255,255,255,0.45)",margin:"0 0 18px",fontStyle:"italic"}}>{A.foot}</p>
      <button onClick={dismiss} disabled={closing} style={{width:"100%",padding:"12px",borderRadius:10,border:"none",background:GOLD_GRADIENT,color:"#1a1206",fontSize:14,fontWeight:800,cursor:"pointer",fontFamily:"inherit"}}>{closing?"...":t("tut.gotIt")}</button>
    </div>
  </div>;
}
function TutorialOverlay({client,token,onClose,onComplete}){
  const {t}=useT();
  const [i,setI]=useState(0);
  const [closing,setClosing]=useState(false);
  const fn=client?.first_name||"";
  const code=client?.client_code||"";
  const steps=[
    {
      icon:"🪪",
      title:t("tut.codeTitle"),
      subtitle:"Importante — anotalo",
      body:t("tut.codeBody1")+"ARGENCARGO "+(code||"XXXXXX")+t("tut.codeBody2"),
      cta:"Continuar",
      nav:null,
      highlightCode:true
    },
    {
      icon:"👋",
      title:`¡Hola ${fn}!`,
      subtitle:"Bienvenido a Argencargo",
      body:t("tut.intro"),
      cta:"Empezar",
      nav:null
    },
    {
      icon:"🧮",
      title:t("tut.calcTitle"),
      subtitle:t("tut.calcSub"),
      body:t("tut.calcBody"),
      cta:"Siguiente",
      nav:"calculator"
    },
    {
      icon:"📦",
      title:"Mis Importaciones",
      subtitle:t("tut.trackTitle"),
      body:t("tut.trackBody"),
      cta:"Siguiente",
      nav:"imports"
    },
    {
      icon:"💸",
      title:"Pagos Internacionales",
      subtitle:"SWIFT / WIRE a proveedores",
      body:t("tut.payBody"),
      cta:"Siguiente",
      nav:"payments"
    },
    {
      icon:"⭐",
      title:"Mi Cuenta",
      subtitle:"Nivel, puntos y saldo",
      body:t("tut.accountBody"),
      cta:"Siguiente",
      nav:"account"
    },
    {
      icon:"✅",
      title:t("tut.done"),
      subtitle:"Cualquier duda, escribinos",
      body:t("tut.doneDesc"),
      cta:"Finalizar",
      nav:"imports"
    }
  ];
  const cur=steps[i];
  const last=i===steps.length-1;
  const next=()=>{
    if(last){finish();return;}
    const nx=steps[i+1];
    if(nx.nav&&typeof window!=="undefined")window.dispatchEvent(new CustomEvent("ac_nav",{detail:nx.nav}));
    setI(i+1);
  };
  const finish=async()=>{
    setClosing(true);
    try{
      if(client?.id&&token){
        await fetch(`${SB_URL}/rest/v1/clients?id=eq.${client.id}`,{method:"PATCH",headers:{"Content-Type":"application/json",apikey:SB_KEY,Authorization:`Bearer ${await ensureFreshToken(token)}`,Prefer:"return=minimal"},body:JSON.stringify({tutorial_completed:true})});
      }
    }catch(e){console.error("tutorial save",e);}
    onComplete?.();
    onClose?.();
  };
  const skip=()=>finish();

  return <div style={{position:"fixed",inset:0,zIndex:10000,display:"flex",alignItems:"center",justifyContent:"center",padding:"20px",background:"rgba(10,22,40,0.78)",backdropFilter:"blur(8px)",animation:"acFadeIn 220ms ease-out"}}>
    <style dangerouslySetInnerHTML={{__html:`
      @keyframes acFadeIn{from{opacity:0}to{opacity:1}}
      @keyframes acSlideIn{from{opacity:0;transform:translateY(10px)}to{opacity:1;transform:translateY(0)}}
      .ac-tut-card{animation:acSlideIn 260ms cubic-bezier(0.34,1.56,0.64,1)}
    `}}/>
    <div className="ac-tut-card" key={i} style={{maxWidth:520,width:"100%",background:"linear-gradient(160deg, #152849 0%, #0F1E3D 100%)",border:"1px solid rgba(184,149,106,0.22)",borderRadius:20,padding:"36px 32px 28px",boxShadow:"0 30px 60px rgba(0,0,0,0.45), 0 0 80px rgba(184,149,106,0.08)",position:"relative"}}>
      {/* Skip button top-right */}
      <button onClick={skip} disabled={closing} style={{position:"absolute",top:14,right:14,background:"transparent",border:"none",color:"rgba(255,255,255,0.4)",fontSize:12,fontWeight:600,cursor:"pointer",padding:"6px 10px",borderRadius:6}} onMouseEnter={e=>{e.currentTarget.style.color="rgba(255,255,255,0.75)";}} onMouseLeave={e=>{e.currentTarget.style.color="rgba(255,255,255,0.4)";}}>Saltar tutorial ✕</button>
      {/* Progress pills */}
      <div style={{display:"flex",gap:6,marginBottom:22,marginTop:4}}>{steps.map((_,idx)=><div key={idx} style={{flex:1,height:4,borderRadius:2,background:idx<=i?GOLD_GRADIENT:"rgba(255,255,255,0.08)",transition:"background 220ms"}}/>)}</div>
      {/* Icon */}
      <div style={{width:72,height:72,borderRadius:20,background:"linear-gradient(135deg, rgba(184,149,106,0.18), rgba(232,208,152,0.06))",border:"1px solid rgba(184,149,106,0.28)",display:"flex",alignItems:"center",justifyContent:"center",fontSize:36,marginBottom:18,boxShadow:"0 0 30px rgba(184,149,106,0.2)"}}>{cur.icon}</div>
      {/* Subtitle */}
      <p style={{fontSize:11,fontWeight:700,color:GOLD_LIGHT,textTransform:"uppercase",letterSpacing:"0.12em",margin:"0 0 6px"}}>{cur.subtitle}</p>
      {/* Title */}
      <h2 style={{fontSize:26,fontWeight:700,color:"#fff",margin:"0 0 12px",letterSpacing:"-0.02em",lineHeight:1.15}}>{cur.title}</h2>
      {/* Código de cliente destacado (primer step si highlightCode) */}
      {cur.highlightCode&&code&&<div style={{margin:"4px 0 22px",padding:"22px 24px",background:"linear-gradient(135deg, rgba(184,149,106,0.22), rgba(232,208,152,0.06))",border:"1.5px solid rgba(184,149,106,0.45)",borderRadius:14,textAlign:"center",boxShadow:"0 0 40px rgba(184,149,106,0.18)"}}>
        <p style={{fontSize:10,fontWeight:700,color:"rgba(232,208,152,0.85)",margin:"0 0 8px",textTransform:"uppercase",letterSpacing:"0.18em"}}>{t("tut.yourCodeIs")}</p>
        <p style={{fontSize:38,fontWeight:800,color:GOLD_LIGHT,fontFamily:"monospace",margin:0,letterSpacing:"0.1em",textShadow:"0 0 20px rgba(184,149,106,0.4)"}}>{code}</p>
      </div>}
      {/* Body */}
      <p style={{fontSize:14,color:"rgba(255,255,255,0.7)",lineHeight:1.55,margin:"0 0 28px"}}>{cur.body}</p>
      {/* Footer */}
      <div style={{display:"flex",alignItems:"center",justifyContent:"space-between",gap:12,flexWrap:"wrap"}}>
        <span style={{fontSize:11,color:"rgba(255,255,255,0.4)",fontWeight:600,letterSpacing:"0.05em"}}>{i+1} / {steps.length}</span>
        <div style={{display:"flex",gap:8}}>
          {i>0&&<button onClick={()=>setI(i-1)} disabled={closing} style={{padding:"11px 20px",fontSize:13,fontWeight:600,borderRadius:10,border:"1px solid rgba(255,255,255,0.1)",background:"transparent",color:"rgba(255,255,255,0.65)",cursor:"pointer"}}>{t("common.previous")}</button>}
          <button onClick={next} disabled={closing} style={{padding:"11px 24px",fontSize:13,fontWeight:700,borderRadius:10,border:"none",background:GOLD_GRADIENT,color:"#0A1628",cursor:"pointer",letterSpacing:"0.04em",boxShadow:GOLD_GLOW}}>{closing?"Guardando...":cur.cta} {!last&&"→"}</button>
        </div>
      </div>
    </div>
  </div>;
}

export default function Page(){
  const {t}=useT();
  const [view,setView]=useState("login");const [step,setStep]=useState(0);const [form,setForm]=useState(INIT);const [errors,setErrors]=useState({});const [loading,setLoading]=useState(false);const [gErr,setGErr]=useState("");const [okMsg,setOkMsg]=useState("");
  const [session,setSession]=useState(null);const [client,setClient]=useState(null);const [profile,setProfile]=useState(null);const [restoring,setRestoring]=useState(true);
  const [adminPreview,setAdminPreview]=useState(false); // flag para mostrar banner "modo preview"
  const [showTutorial,setShowTutorial]=useState(false);
  useEffect(()=>{const r=async()=>{
    // Capturar referral code (?ref=ABCDEF) y guardarlo para el momento del registro
    if(typeof window!=="undefined"){
      const params0=new URLSearchParams(window.location.search);
      const refCode=params0.get("ref");
      if(refCode&&/^[A-Z0-9]{3,12}$/i.test(refCode.trim())){
        try{localStorage.setItem("ac_ref_code",refCode.trim().toUpperCase());}catch{}
        // Si vino con ?ref → forzar vista de registro
        setView("register");
      }
    }
    // Admin preview mode: /portal?admin_preview=<client_id>
    // Usa la session del admin (ac_admin localStorage) para cargar el portal
    // como si fuera ese cliente — solo lectura, no se puede operar.
    if(typeof window!=="undefined"){
      const params=new URLSearchParams(window.location.search);
      const previewId=params.get("admin_preview");
      if(previewId){
        try{
          const raw=localStorage.getItem("ac_admin");
          const adminSess=raw?JSON.parse(raw):null;
          if(adminSess?.token&&adminSess?.profile?.role==="admin"){
            const c=await dq("clients",{token:adminSess.token,filters:`?id=eq.${previewId}&select=*`});
            const cl=Array.isArray(c)&&c[0]?c[0]:null;
            if(cl){
              setSession({token:adminSess.token,refresh_token:adminSess.refresh_token,user:adminSess.user});
              setProfile({role:"cliente"}); // simular perfil cliente para que renderice Dashboard
              setClient(cl);
              setAdminPreview(true);
              setRestoring(false);
              return;
            }
          }
        }catch{}
        // Fallback: si no se pudo preview, limpiar el param y seguir flujo normal
        window.history.replaceState({},"",window.location.pathname);
      }
    }
    const s=loadSession();if(!s?.token||!s?.user){setRestoring(false);return;}try{const uid=s.user.id;const p=await dq("profiles",{token:s.token,filters:`?id=eq.${uid}&select=*`});const prof=Array.isArray(p)?p[0]:null;if(!prof||prof.role==="kairo"){clearSession();setRestoring(false);return;}if(prof.role==="cliente"){const c=await dq("clients",{token:s.token,filters:`?auth_user_id=eq.${uid}&select=*`});setClient(Array.isArray(c)?c[0]:null);}setSession(loadSession()||s);setProfile(prof);}catch{clearSession();}setRestoring(false);
  };r();},[]);
  const ch=f=>v=>{setForm(p=>({...p,[f]:v}));setErrors(p=>({...p,[f]:undefined}));setGErr("");};
  const val=s=>{const e={};if(s===0){if(!form.first_name.trim())e.first_name="Requerido";if(!form.last_name.trim())e.last_name="Requerido";if(!form.whatsapp.trim())e.whatsapp="Requerido";else if(form.whatsapp.replace(/\D/g,"").length<10)e.whatsapp="Número inválido (mínimo 10 dígitos)";if(!form.email.trim())e.email="Requerido";else if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email))e.email=t("auth.emailInvalid");if(!form.password)e.password="Requerido";else if(form.password.length<6)e.password=t("profile.min6");if(form.password!==form.confirm_password)e.confirm_password="No coinciden";}if(s===1){if(!form.street.trim())e.street="Requerido";if(!form.postal_code.trim())e.postal_code="Requerido";if(!form.city.trim())e.city="Requerido";if(!form.province)e.province="Requerido";}if(s===2&&form.tax_condition==="responsable_inscripto"){if(!form.company_name.trim())e.company_name="Requerido";}if(s===2&&(form.tax_condition==="responsable_inscripto"||form.tax_condition==="monotributista")){if(!form.cuit.trim())e.cuit="Requerido";else if(form.cuit.replace(/\D/g,"").length!==11)e.cuit="CUIT inválido (debe tener 11 dígitos)";}if(s===2&&form.tax_condition!=="responsable_inscripto"&&form.tax_condition!=="monotributista"){if(!form.dni.trim())e.dni="Requerido";else if(form.dni.replace(/\D/g,"").length<7)e.dni="DNI inválido";}setErrors(e);return !Object.keys(e).length;};
  const gc=(fn,ln)=>(fn.substring(0,3)+ln.substring(0,3)).toUpperCase();
  // Inserta el cliente reintentando con sufijo numérico si el client_code ya existe.
  // Dos personas con iniciales iguales generan el mismo código (ej. "Martin Briones" y
  // "Martin Briet" → MARBRI). Por RLS el cliente no puede leer códigos ajenos para chequear
  // antes, así que se reintenta ante el conflicto de unicidad (MARBRI → MARBR2 → MARBR3 …).
  const insertClientUnique=async(token,body)=>{
    const base=(body.client_code||"").toUpperCase();
    for(let i=0;i<12;i++){
      const code=i===0?base:`${base.slice(0,5)}${i+1}`;
      const r=await dq("clients",{method:"POST",token,body:{...body,client_code:code}});
      if(Array.isArray(r)&&r[0]?.id)return r;
      const isDup=r&&(r.code==="23505"||/client_code|duplicate|unique/i.test(`${r.message||""} ${r.details||""}`));
      if(!isDup)return r; // otro error (no de unicidad) → no tiene sentido reintentar
    }
    return null;
  };
  const createClient=async(token,uid)=>{
    const code=gc(form.first_name.trim(),form.last_name.trim());
    // Si vino con ?ref=CODE en la URL, buscar el referidor por client_code
    let referredById=null;
    try{
      const refCode=(typeof window!=="undefined")?(localStorage.getItem("ac_ref_code")||""):"";
      if(refCode){
        const r=await dq("clients",{token,filters:`?client_code=eq.${encodeURIComponent(refCode.toUpperCase())}&select=id&limit=1`});
        if(Array.isArray(r)&&r[0])referredById=r[0].id;
      }
    }catch{}
    // terms_accepted_at: el alta implica aceptar los T&C (/terminos) — queda fecha y hora como constancia.
    const body={auth_user_id:uid,first_name:form.first_name.trim(),last_name:form.last_name.trim(),whatsapp:form.whatsapp.trim(),dni:form.dni.trim()||null,email:form.email.trim(),tax_condition:form.tax_condition,company_name:form.tax_condition==="responsable_inscripto"?form.company_name.trim():null,cuit:(form.tax_condition==="responsable_inscripto"||form.tax_condition==="monotributista")?form.cuit.trim():null,street:form.street.trim(),floor_apt:form.floor_apt.trim()||null,postal_code:form.postal_code.trim(),city:form.city.trim(),province:form.province,client_code:code,terms_accepted_at:new Date().toISOString()};
    if(referredById)body.referred_by_client_id=referredById;
    const result=await insertClientUnique(token,body);
    // Limpiar el ref code del localStorage post-registro
    if(referredById){try{localStorage.removeItem("ac_ref_code");}catch{}}
    return result;
  };
  const doReg=async()=>{if(!val(2))return;setLoading(true);setGErr("");try{const a=await ac("signup",{email:form.email,password:form.password,data:{role:"cliente",first_name:form.first_name.trim(),last_name:form.last_name.trim(),whatsapp:form.whatsapp.trim(),dni:form.dni.trim()||null,tax_condition:form.tax_condition,company_name:form.company_name.trim(),cuit:form.cuit.trim(),street:form.street.trim(),floor_apt:form.floor_apt.trim(),postal_code:form.postal_code.trim(),city:form.city.trim(),province:form.province}});if(a.error){setGErr(a.error.message||"Error");setLoading(false);return;}if(!a.access_token){setOkMsg("Te enviamos un email de confirmación. Una vez confirmado, ingresá con tu email y contraseña.");setLoading(false);return;}const c=await createClient(a.access_token,a.user.id);if(c?.error||!c){setGErr("Error guardando datos.");setLoading(false);return;}const ss={token:a.access_token,refresh_token:a.refresh_token,user:a.user};saveSession(ss);setSession(ss);const cliente=Array.isArray(c)?c[0]:c;setClient(cliente);setProfile({role:"cliente"});
    // Welcome email (fire-and-forget, no bloqueamos si falla)
    try{if(cliente?.id){fetch("/api/notify/welcome",{method:"POST",headers:{"Content-Type":"application/json",Authorization:`Bearer ${a.access_token}`},body:JSON.stringify({client_id:cliente.id})}).catch(()=>{});}}catch{}
  }catch{setGErr(t("common.connError"));}setLoading(false);};
  const doLogin=async()=>{setLoading(true);setGErr("");if(!form.email||!form.password){setGErr("Completá email y contraseña");setLoading(false);return;}try{const r=await ac("token?grant_type=password",{email:form.email,password:form.password});if(r.error||r.error_description||r.msg){setGErr("Email o contraseña incorrectos");setLoading(false);return;}const token=r.access_token,uid=r.user.id;const p=await dq("profiles",{token,filters:`?id=eq.${uid}&select=*`});const prof=Array.isArray(p)?p[0]:null;if(prof?.role==="kairo"){setGErr("Esta cuenta es solo para Kairo.");setLoading(false);return;}if(prof?.role==="cliente"){let c=await dq("clients",{token,filters:`?auth_user_id=eq.${uid}&select=*`});let cl=Array.isArray(c)?c[0]:null;
      if(!cl&&r.user?.user_metadata){const m=r.user.user_metadata;if(m.first_name){const code=(m.first_name.substring(0,3)+m.last_name.substring(0,3)).toUpperCase();const nc=await insertClientUnique(token,{auth_user_id:uid,first_name:m.first_name,last_name:m.last_name,whatsapp:m.whatsapp||"",dni:m.dni||null,email:r.user.email,tax_condition:m.tax_condition||"ninguna",company_name:m.company_name||null,cuit:m.cuit||null,street:m.street||"",floor_apt:m.floor_apt||null,postal_code:m.postal_code||"",city:m.city||"",province:m.province||"",client_code:code});cl=Array.isArray(nc)?nc[0]:nc;}}
      setClient(cl);}const ss={token,refresh_token:r.refresh_token,user:r.user};saveSession(ss);setSession(ss);setProfile(prof);}catch{setGErr(t("auth.badCredentials"));}setLoading(false);};
  const logout=()=>{clearSession();setSession(null);setClient(null);setProfile(null);setForm(INIT);setStep(0);setView("login");setGErr("");setOkMsg("");};

  // Forgot password — envía email con link de recuperación a través de Supabase
  const [forgotEmail,setForgotEmail]=useState("");
  const [forgotSent,setForgotSent]=useState(false);
  const doForgot=async()=>{
    const email=(forgotEmail||form.email||"").trim();
    if(!email||!email.includes("@")){setGErr(t("auth.email"));return;}
    setLoading(true);setGErr("");
    try{
      // Supabase requiere redirect_to como QUERY PARAM, no en body.data (estaba mal antes).
      const redirectTo=(typeof window!=="undefined"?window.location.origin:"https://www.argencargo.com.ar")+"/portal";
      const r=await fetch(`${SB_URL}/auth/v1/recover?redirect_to=${encodeURIComponent(redirectTo)}`,{
        method:"POST",
        headers:{apikey:SB_KEY,"Content-Type":"application/json"},
        body:JSON.stringify({email,gotrue_meta_security:{}}),
      }).then(x=>x.json());
      // Supabase devuelve {} en éxito; si hay error trae error_code o msg
      if(r?.error||r?.msg||r?.error_description){setGErr(r.msg||r.error_description||"Error");setLoading(false);return;}
      setForgotSent(true);
    }catch(e){setGErr(t("common.connError"));}
    setLoading(false);
  };

  // Reset password — al volver del email, supabase pone access_token en hash (#access_token=...&type=recovery)
  const [resetPwd,setResetPwd]=useState("");
  const [resetPwd2,setResetPwd2]=useState("");
  const [resetToken,setResetToken]=useState(null);
  const [resetDone,setResetDone]=useState(false);
  useEffect(()=>{
    if(typeof window==="undefined")return;
    const h=window.location.hash||"";
    const qs=window.location.search||"";
    // Caso A: error de Supabase en query params (ej. ?error=access_denied&error_description=...).
    // Pasa cuando el link de recovery expiró o el redirect_to no está whitelisted.
    if(qs.includes("error=")){
      const sp=new URLSearchParams(qs);
      const err=sp.get("error_description")||sp.get("error_code")||sp.get("error")||t("auth.linkInvalid");
      setOkMsg("");setGErr(`Recuperación falló: ${decodeURIComponent(err).replace(/\+/g," ")}. Pedí un link nuevo.`);
      setView("forgot");
      try{history.replaceState(null,"",window.location.pathname);}catch(e){}
      return;
    }
    // Caso B: hash con tipo recovery → setView reset
    if(h.includes("type=recovery")||h.includes("error=")){
      const params=new URLSearchParams(h.slice(1));
      // Hash también puede traer error
      if(params.get("error")){
        const errH=params.get("error_description")||params.get("error_code")||params.get("error");
        setGErr(`Recuperación falló: ${decodeURIComponent(errH).replace(/\+/g," ")}. Pedí un link nuevo.`);
        setView("forgot");
        try{history.replaceState(null,"",window.location.pathname);}catch(e){}
        return;
      }
      const tok=params.get("access_token");
      if(tok){setResetToken(tok);setView("reset");
        // limpiar hash para que no quede expuesto
        try{history.replaceState(null,"",window.location.pathname+window.location.search);}catch(e){}
      } else {
        setGErr(t("auth.linkNoToken"));
        setView("forgot");
      }
    }
  },[]);
  const doReset=async()=>{
    if(!resetPwd||resetPwd.length<6){setGErr(t("profile.min6"));return;}
    if(resetPwd!==resetPwd2){setGErr(t("auth.reset.passwordsDontMatch"));return;}
    setLoading(true);setGErr("");
    try{
      // Usamos el token de recovery para hacer PATCH /auth/v1/user con la nueva contraseña
      const r=await fetch(`${SB_URL}/auth/v1/user`,{
        method:"PUT",
        headers:{apikey:SB_KEY,Authorization:`Bearer ${resetToken}`,"Content-Type":"application/json"},
        body:JSON.stringify({password:resetPwd}),
      }).then(x=>x.json());
      if(r?.error||r?.msg||r?.error_description){setGErr(r.msg||r.error_description||t("auth.reset.invalid"));setLoading(false);return;}
      setResetDone(true);
      // Auto-login con el token recibido (ya es access_token válido)
      // Pero mejor: hacemos login limpio con email+pwd para tener refresh_token fresco.
      // Más simple: avisamos y mandamos a login manualmente
      setTimeout(()=>{setView("login");setResetToken(null);setResetDone(false);setResetPwd("");setResetPwd2("");setOkMsg("Contraseña actualizada. Ingresá con tu nueva contraseña.");},1500);
    }catch(e){setGErr(t("common.connError"));}
    setLoading(false);
  };
  if(restoring)return <><ToastStack/><div style={{minHeight:"100vh",display:"flex",alignItems:"center",justifyContent:"center",background:DARK_BG}}><p style={{color:"rgba(255,255,255,0.4)"}}>Cargando...</p></div></>;
  if(session&&profile)return <><ToastStack/><DialogHost/>
    {/* Vista previa desde el admin: sin barra arriba, para ver el portal tal cual lo ve el cliente (04/10/2026). */}
    <div><Dashboard profile={profile} client={client} user={session.user} token={session.token} onLogout={logout}/></div>
    {(showTutorial||(client&&!adminPreview&&!client.tutorial_completed))&&<TutorialOverlay client={client} token={session.token} onClose={()=>setShowTutorial(false)} onComplete={()=>setClient(c=>c?{...c,tutorial_completed:true}:c)}/>}
    {ANUNCIO_ACTIVO&&client&&!adminPreview&&client.tutorial_completed&&client.announcement_seen!==ANUNCIO_KEY&&<AnnouncementModal client={client} token={session.token} onClose={()=>setClient(c=>c?{...c,announcement_seen:ANUNCIO_KEY}:c)}/>}
  </>;
  if(okMsg)return <><ToastStack/><AuthPage><div style={{textAlign:"center"}}><p style={{fontSize:15,color:"rgba(255,255,255,0.65)",margin:"0 0 24px"}}>{okMsg}</p><PBtn onClick={()=>{setOkMsg("");setView("login");setForm(INIT);setStep(0);}}>{t("auth.login.cta")} →</PBtn></div></AuthPage></>;
  const ST=[t("profile.personalData"),t("profile.shippingData"),t("auth.taxCondition")];
  return <><ToastStack/><AuthPage>
    {view==="forgot"?<>
      <div style={{textAlign:"center",marginBottom:20}}>
        <h2 style={{fontSize:22,fontWeight:600,color:"#fff",margin:"0 0 6px"}}>{t("auth.forgot.title")}</h2>
        <p style={{fontSize:13,color:"rgba(255,255,255,0.5)",margin:0,lineHeight:1.5}}>{t("auth.forgot.subtitle")}</p>
      </div>
      <ErrBox msg={gErr}/>
      {forgotSent?<div style={{padding:18,background:"rgba(34,197,94,0.08)",border:"1px solid rgba(34,197,94,0.3)",borderRadius:12,textAlign:"center"}}>
        <p style={{fontSize:32,margin:"0 0 8px"}}>📧</p>
        <p style={{fontSize:13,color:"#22c55e",margin:0,lineHeight:1.5,fontWeight:600}}>{t("auth.forgot.sent")}</p>
      </div>:<>
        <Inp label={t("auth.email")} type="email" value={forgotEmail} onChange={setForgotEmail} placeholder="tuemail@dominio.com" req/>
        <div style={{marginTop:16}}><PBtn onClick={doForgot} disabled={loading}>{loading?t("auth.forgot.sending"):`${t("auth.forgot.send")} →`}</PBtn></div>
      </>}
      <p style={{textAlign:"center",fontSize:13,color:"rgba(255,255,255,0.4)",marginTop:18,marginBottom:0}}>
        <span onClick={()=>{setView("login");setGErr("");setForgotSent(false);setForgotEmail("");}} style={{color:B.accent,cursor:"pointer",fontWeight:600}}>← {t("auth.forgot.back")}</span>
      </p>
    </>:view==="reset"?<>
      <div style={{textAlign:"center",marginBottom:20}}>
        <h2 style={{fontSize:22,fontWeight:600,color:"#fff",margin:"0 0 6px"}}>{t("auth.reset.title")}</h2>
        <p style={{fontSize:13,color:"rgba(255,255,255,0.5)",margin:0,lineHeight:1.5}}>{t("auth.reset.subtitle")}</p>
      </div>
      <ErrBox msg={gErr}/>
      {resetDone?<div style={{padding:18,background:"rgba(34,197,94,0.08)",border:"1px solid rgba(34,197,94,0.3)",borderRadius:12,textAlign:"center"}}>
        <p style={{fontSize:32,margin:"0 0 8px"}}>✓</p>
        <p style={{fontSize:13,color:"#22c55e",margin:0,fontWeight:600}}>{t("auth.reset.success")}</p>
      </div>:<>
        <Inp label={t("auth.password")} type="password" value={resetPwd} onChange={setResetPwd} placeholder={t("profile.min6")} req/>
        <Inp label={t("auth.passwordConfirm")} type="password" value={resetPwd2} onChange={setResetPwd2} placeholder="••••••••" req/>
        <div style={{marginTop:16}}><PBtn onClick={doReset} disabled={loading}>{loading?t("common.saving"):`${t("auth.reset.save")} →`}</PBtn></div>
      </>}
    </>:view==="login"?<>
      <div style={{textAlign:"center",marginBottom:24}}><h2 style={{fontSize:22,fontWeight:600,color:"#fff",margin:"0 0 6px"}}>{t("auth.login.subtitle")}</h2><p style={{fontSize:13,color:"rgba(255,255,255,0.4)",margin:0}}>{t("auth.login.title")}</p></div><ErrBox msg={gErr}/>
      <Inp label={t("auth.email")} type="email" value={form.email} onChange={ch("email")} placeholder="tuemail@dominio.com" req/>
      <Inp label={t("auth.password")} type="password" value={form.password} onChange={ch("password")} placeholder="••••••••" req/>
      <div style={{display:"flex",justifyContent:"flex-end",marginTop:6,marginBottom:14}}>
        <span onClick={()=>{setView("forgot");setGErr("");setForgotEmail(form.email||"");}} style={{fontSize:12,color:B.accent,cursor:"pointer",fontWeight:500}}>{t("auth.forgotPassword")}</span>
      </div>
      <PBtn onClick={doLogin} disabled={loading}>{loading?t("auth.login.loading"):`${t("auth.login.button")} →`}</PBtn>
      <p style={{textAlign:"center",fontSize:13,color:"rgba(255,255,255,0.4)",marginTop:20,marginBottom:0}}>{t("auth.noAccount")} <span onClick={()=>{setView("register");setGErr("");}} style={{color:B.accent,cursor:"pointer",fontWeight:600}}>{t("auth.register.cta")}</span></p>
    </>:<>
      <div style={{display:"flex",justifyContent:"space-between",marginBottom:4}}><h2 style={{fontSize:20,fontWeight:600,color:"#fff",margin:0}}>{t("auth.register.title")}</h2><span style={{fontSize:12,color:"rgba(255,255,255,0.4)"}}>{step+1}/3</span></div>
      <p style={{fontSize:13,color:"rgba(255,255,255,0.4)",margin:"0 0 16px"}}>{ST[step]}</p><ErrBox msg={gErr}/>
      {step===0&&<><div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:"0 12px"}}><Inp label={t("auth.firstName")} value={form.first_name} onChange={ch("first_name")} placeholder="Juan" req error={errors.first_name}/><Inp label={t("auth.lastName")} value={form.last_name} onChange={ch("last_name")} placeholder="Pérez" req error={errors.last_name}/></div><Inp label={t("auth.whatsapp")} type="tel" value={form.whatsapp} onChange={ch("whatsapp")} placeholder="+54 9 11 1234-5678" req error={errors.whatsapp}/><Inp label={t("auth.email")} type="email" value={form.email} onChange={ch("email")} placeholder="tu@email.com" req error={errors.email}/><Inp label={t("auth.password")} type="password" value={form.password} onChange={ch("password")} placeholder={t("profile.min6")} req error={errors.password}/><Inp label={t("auth.passwordConfirm")} type="password" value={form.confirm_password} onChange={ch("confirm_password")} placeholder="••••••••" req error={errors.confirm_password}/></>}
      {step===1&&<><Inp label={t("auth.address")} value={form.street} onChange={ch("street")} placeholder="Av. Corrientes 1234" req error={errors.street}/><div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:"0 12px"}}><Inp label="Piso/Depto" value={form.floor_apt} onChange={ch("floor_apt")} placeholder="3° B"/><Inp label="CP" value={form.postal_code} onChange={ch("postal_code")} placeholder="1414" req error={errors.postal_code}/></div><Inp label={t("auth.city")} value={form.city} onChange={ch("city")} placeholder="Palermo" req error={errors.city}/><Sel label={t("auth.province")} value={form.province} onChange={ch("province")} options={PROVINCIAS.map(p=>({value:p.v,label:p.l}))} req ph="—"/></>}
      {step===2&&<><p style={{fontSize:13,color:"rgba(255,255,255,0.4)",margin:"0 0 14px"}}>{t("auth.taxCondition")}</p><div style={{display:"flex",flexDirection:"column",gap:8,marginBottom:18}}>{TX.map(o=><div key={o.value} onClick={()=>ch("tax_condition")(o.value)} style={{display:"flex",alignItems:"center",gap:10,padding:"11px 14px",border:`1.5px solid ${form.tax_condition===o.value?B.accent:"rgba(255,255,255,0.08)"}`,borderRadius:10,cursor:"pointer",background:form.tax_condition===o.value?"rgba(184,149,106,0.1)":"transparent"}}><div style={{width:18,height:18,borderRadius:"50%",border:`2px solid ${form.tax_condition===o.value?B.accent:"rgba(255,255,255,0.15)"}`,display:"flex",alignItems:"center",justifyContent:"center"}}>{form.tax_condition===o.value&&<div style={{width:10,height:10,borderRadius:"50%",background:B.accent}}/>}</div><span style={{fontSize:14,color:"rgba(255,255,255,0.7)"}}>{t(`tax.${o.value}`)}</span></div>)}</div>{form.tax_condition==="responsable_inscripto"&&<div style={{padding:14,background:"rgba(255,255,255,0.028)",borderRadius:10,border:"1px solid rgba(255,255,255,0.08)"}}><Inp label={t("auth.company")} value={form.company_name} onChange={ch("company_name")} placeholder="Mi Empresa S.R.L." req error={errors.company_name}/><Inp label={t("auth.cuit")} value={form.cuit} onChange={ch("cuit")} placeholder="20-12345678-9" req error={errors.cuit}/></div>}{form.tax_condition==="monotributista"&&<div style={{padding:14,background:"rgba(255,255,255,0.028)",borderRadius:10,border:"1px solid rgba(255,255,255,0.08)"}}><Inp label={t("auth.cuit")} value={form.cuit} onChange={ch("cuit")} placeholder="20-12345678-9" req error={errors.cuit}/></div>}{form.tax_condition!=="responsable_inscripto"&&form.tax_condition!=="monotributista"&&<div style={{padding:14,background:"rgba(255,255,255,0.028)",borderRadius:10,border:"1px solid rgba(255,255,255,0.08)"}}><Inp label={t("auth.dni")} value={form.dni} onChange={ch("dni")} placeholder="30123456" req error={errors.dni}/></div>}</>}
      <div style={{display:"flex",gap:12,marginTop:18}}>{step>0&&<SBtn onClick={()=>setStep(s=>s-1)}>{t("common.back")}</SBtn>}<PBtn onClick={step<2?()=>{if(val(step))setStep(s=>s+1);}:doReg} disabled={loading}>{loading?t("common.saving"):step<2?`${t("common.next")} →`:t("auth.register.title")}</PBtn></div>
      {step===2&&<p style={{fontSize:11,color:"rgba(255,255,255,0.42)",margin:"12px 0 0",textAlign:"center",lineHeight:1.5}}>{t("auth.acceptTerms")} <a href="/terminos" target="_blank" rel="noopener" style={{color:"#E8C99B",fontWeight:600}}>{t("auth.termsName")}</a> {t("auth.ofService")}</p>}
      <p style={{textAlign:"center",fontSize:13,color:"rgba(255,255,255,0.4)",marginTop:18,marginBottom:0}}>{t("auth.haveAccount")} <span onClick={()=>{setView("login");setStep(0);setGErr("");}} style={{color:B.accent,cursor:"pointer",fontWeight:600}}>{t("auth.login.cta")}</span></p>
    </>}
  </AuthPage></>;
}
