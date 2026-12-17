"use client";
import { useState, useEffect, useRef, useCallback } from "react";
import { ToastStack, toast, SkeletonTable, EmptyState, confirmDialog, DialogHost } from "../../lib/ui";
import OfflineStatusBar from "../components/OfflineStatusBar";
import { enqueuePackage, getPendingCount } from "../../lib/offline-queue";
import TrackingDuplicateWarning from "../components/TrackingDuplicateWarning";
import { comprimirImagen } from "../../lib/img";
import { TarifasAgenteEditor, TarifasAgenteAdmin } from "../components/TarifasAgente";
import TicketsAgente from "../components/TicketsAgente";
import { parsePedido, tarifaPedido, sobrepesoPieza } from "../../lib/tarifas-agente";
import { piezasConSobrepeso, repartirSobrepeso } from "../../lib/calc";
import { hoyAR } from "../../lib/fecha-ar";
import { instalarAuthFetch } from "../../lib/auth-fetch";
import { filtrosSeguros } from "../../lib/columnas-seguras";
import CarrierLogo from "../components/CarrierLogo";
import { CARRIER_LOGOS } from "../../lib/carrier-logos";
instalarAuthFetch(["ac_agent_s"],{refrescar:(t)=>ensureFreshToken(t)});

const SB_URL="https://nhfslvixhlbiyfmedmbr.supabase.co";
const SB_KEY="eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Im5oZnNsdml4aGxiaXlmbWVkbWJyIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzU4MzM5NjEsImV4cCI6MjA5MTQwOTk2MX0.5TDSTpaPBHDGc2ML5u-UT3ct8_a4rwy6SSEQkbJy3cY";
const LOGO=`${SB_URL}/storage/v1/object/public/assets/logo_argencargo.png`;
// Navy Argencargo SÓLIDO + radiales sutiles (idéntico al mockup)
const BG="radial-gradient(1200px 600px at 80% -10%, rgba(184,149,106,0.10), transparent 60%), radial-gradient(900px 700px at -10% 100%, rgba(96,165,250,0.06), transparent 50%), #0A1628";
const GOLD="#B8956A", GOLD_LIGHT="#E8D098", GOLD_DEEP="#A68456";
const IC=GOLD_LIGHT; // Accent alias oro claro
const GOLD_GRADIENT="linear-gradient(135deg, #B8956A 0%, #E8D098 50%, #B8956A 100%)";
const GOLD_GLOW="0 0 20px rgba(184,149,106,0.25)";
const GOLD_GLOW_STRONG="0 0 28px rgba(184,149,106,0.4)";
const AC_KEYFRAMES=`@keyframes ac_fade_in{from{opacity:0;transform:translateY(4px)}to{opacity:1;transform:none}}`;
const sf=async(p,o={})=>{const r=await fetch(`${SB_URL}${p}`,{...o,headers:{apikey:SB_KEY,"Content-Type":"application/json",...(o.headers||{})}});return {status:r.status,body:await r.json().catch(()=>null)};};
const sfJson=async(p,o={})=>{const r=await sf(p,o);return r.body;};
const ac=async(e,b)=>sfJson(`/auth/v1/${e}`,{method:"POST",body:JSON.stringify(b)});
// JWT exp (ms). 0 si falla.
const jwtExp=(t)=>{try{return JSON.parse(atob(t.split(".")[1].replace(/-/g,"+").replace(/_/g,"/"))).exp*1000;}catch{return 0;}};
// Token refresh: intenta renovar con refresh_token si la request falla 401 (o proactivamente si vence pronto).
let _refreshingPromise=null;
const refreshToken=async()=>{
  if(_refreshingPromise)return _refreshingPromise;
  _refreshingPromise=(async()=>{
    const s=loadSession();if(!s?.refresh_token)return null;
    const r=await ac("token?grant_type=refresh_token",{refresh_token:s.refresh_token});
    if(r?.access_token){const ns={access_token:r.access_token,refresh_token:r.refresh_token||s.refresh_token,user:r.user||s.user};saveSession(ns);return ns.access_token;}
    clearSession();if(typeof window!=="undefined")window.location.reload();return null;
  })();
  try{return await _refreshingPromise;}finally{_refreshingPromise=null;}
};
const ensureFreshToken=async(token)=>{
  const exp=jwtExp(token);
  if(exp&&Date.now()>exp-60000){
    const s=loadSession();
    if(s?.access_token&&jwtExp(s.access_token)>Date.now()+60000)return s.access_token;
    const nt=await refreshToken();if(nt)return nt;
  }
  return token;
};
const dq=async(t,{method="GET",body,token,filters="",prefer})=>{
  const fresh=await ensureFreshToken(token);
  // Agentes leen sin costos: select=* pasa a la lista de columnas seguras (lib/columnas-seguras).
  const doReq=(tk)=>sf(`/rest/v1/${t}${filtrosSeguros(t,filters,method)}`,{method,body:body?JSON.stringify(body):undefined,headers:{Authorization:`Bearer ${tk}`,...(prefer?{Prefer:prefer}:method==="POST"?{Prefer:"return=representation"}:{})}});
  let r=await doReq(fresh);
  // Si JWT expirado (401) → refresh y retry
  if(r.status===401){const newToken=await refreshToken();if(newToken){r=await doReq(newToken);}}
  return r.body;
};
const saveSession=(d)=>{try{localStorage.setItem("ac_agent_s",JSON.stringify(d));}catch(e){}};
const loadSession=()=>{try{const d=localStorage.getItem("ac_agent_s");return d?JSON.parse(d):null;}catch(e){return null;}};

// Upload a photo (File) to the package-photos storage bucket. Returns public URL or null on failure.
// Fotos de prueba del vuelo (15/11/2026): si la carga lleva baterías o marca, el agente adjunta una o
// más fotos que lo prueban. No es obligatorio y se pueden agregar después de despachar. Cada cambio se
// guarda en el momento con set_flight_proof_photos (tipo: "bateria" | "marca").
function FotosPrueba({flightId,tipo,urls,onChange,token,t,falta,enTarjeta,pegar,onArmar}){
  const [subiendo,setSubiendo]=useState(false);
  const [encima,setEncima]=useState(false);
  const lista=Array.isArray(urls)?urls:[];
  const guardar=async(nuevas)=>{
    const r=await dq("rpc/set_flight_proof_photos",{method:"POST",token,body:{p_flight_id:flightId,p_tipo:tipo,p_urls:nuevas}});
    if(r!==true){toast(r?.message||t.upload_failed,"error");return;}
    onChange(nuevas);
  };
  const agregar=async(files)=>{
    const fs=[...(files||[])].filter(f=>f&&f.type?.startsWith("image/"));if(!fs.length||subiendo)return;
    setSubiendo(true);
    const nuevas=[...lista];
    for(const f of fs){const u=await uploadPackagePhoto(f,token);if(u)nuevas.push(u);else toast(t.upload_failed,"error");}
    if(nuevas.length!==lista.length)await guardar(nuevas);
    setSubiendo(false);
  };
  // Tres maneras de sumar una foto: elegir el archivo, arrastrarla encima o pegarla con ⌘V / Ctrl+V
  // (pegar va a la zona que está "armada": la que se tocó o se acaba de marcar en Sí).
  usePegarFoto(!!pegar&&!subiendo,(f)=>agregar([f]));
  const soltar={onDragOver:e=>{e.preventDefault();e.stopPropagation();setEncima(true);},onDragLeave:()=>setEncima(false),onDrop:e=>{e.preventDefault();e.stopPropagation();setEncima(false);agregar(e.dataTransfer?.files);}};
  const vacio=lista.length===0;
  const miniaturas=lista.map(u=><span key={u} style={{position:"relative",display:"inline-flex"}}>
    <a href={u} target="_blank" rel="noreferrer" onClick={e=>e.stopPropagation()}><img src={u} alt="" style={{width:44,height:44,objectFit:"cover",borderRadius:8,border:"1px solid rgba(var(--ink),0.18)",display:"block"}}/></a>
    <button type="button" aria-label={t.proof_remove} title={t.proof_remove} disabled={subiendo} onClick={e=>{e.stopPropagation();guardar(lista.filter(x=>x!==u));}} style={{position:"absolute",top:-6,right:-6,width:18,height:18,borderRadius:9,border:"none",background:"#ef4444",color:"#fff",fontSize:11,fontWeight:800,lineHeight:"18px",padding:0,cursor:"pointer"}}>×</button>
  </span>);
  const entrada=<input type="file" accept="image/*" multiple disabled={subiendo} style={{display:"none"}} onChange={e=>{agregar(e.target.files);e.target.value="";}}/>;
  if(enTarjeta){
    const activo=pegar||encima;
    return <div {...soltar} onClick={onArmar} style={{marginTop:10,padding:"10px",borderRadius:10,cursor:"pointer",border:`${activo?2:1.5}px ${activo?"solid":"dashed"} ${activo?"var(--gold)":vacio?"rgba(var(--ink),0.22)":"rgba(34,197,94,0.5)"}`,background:encima?"rgba(184,149,106,0.14)":vacio?"rgba(var(--ink),0.03)":"rgba(34,197,94,0.06)"}}>
      {!vacio&&<div style={{display:"flex",gap:8,flexWrap:"wrap",marginBottom:8}}>{miniaturas}</div>}
      <label style={{display:"flex",alignItems:"center",justifyContent:"center",gap:6,height:34,borderRadius:8,background:"rgba(var(--ink),0.1)",color:"rgba(var(--ink),0.9)",fontSize:12,fontWeight:800,cursor:subiendo?"wait":"pointer"}}>{subiendo?"⏳":"📎"} {vacio?(tipo==="bateria"?t.proof_battery:t.proof_brand):t.proof_add}{entrada}</label>
      <p style={{margin:"6px 0 0",fontSize:10.5,textAlign:"center",color:pegar?"var(--gold)":"rgba(var(--ink),0.45)",fontWeight:pegar?700:500}}>{pegar?t.proof_paste_ready:t.proof_paste}</p>
    </div>;
  }
  return <div {...soltar} onClick={e=>e.stopPropagation()} style={{display:"flex",alignItems:"center",gap:10,flexWrap:"wrap",padding:"8px 12px",borderRadius:10,background:encima?"rgba(184,149,106,0.14)":vacio&&falta?"rgba(251,191,36,0.1)":"rgba(var(--ink),0.03)",border:`1px solid ${encima?"var(--gold)":vacio&&falta?"rgba(251,191,36,0.45)":"rgba(var(--ink),0.1)"}`}}>
    <span style={{fontSize:12,fontWeight:700,color:vacio&&falta?"#fbbf24":"rgba(var(--ink),0.7)",flex:"1 1 150px",minWidth:0}}>{tipo==="bateria"?"🔋":"🏷️"} {vacio&&falta?(tipo==="bateria"?t.proof_battery_missing:t.proof_brand_missing):(tipo==="bateria"?t.proof_battery:t.proof_brand)}</span>
    {miniaturas}
    <label style={{padding:"6px 12px",fontSize:12,fontWeight:800,borderRadius:8,background:vacio&&falta?"#fbbf24":"rgba(var(--ink),0.1)",color:vacio&&falta?"#0A1628":"rgba(var(--ink),0.85)",cursor:subiendo?"wait":"pointer",whiteSpace:"nowrap"}}>{subiendo?"⏳":"📎"} {vacio?t.attach:t.proof_add}{entrada}</label>
  </div>;
}
// Pegar una foto con ⌘V / Ctrl+V (21/10/2026): mientras `activo`, la imagen copiada que se pegue en
// la página va a onFile, igual que en el admin. No se mete si el foco está escribiendo texto.
function usePegarFoto(activo,onFile){
  const ref=useRef(onFile);ref.current=onFile;
  useEffect(()=>{
    if(!activo)return;
    const h=(e)=>{if(e.defaultPrevented)return;const cd=e.clipboardData;const imgs=[...(cd?.files||[])].filter(x=>x.type?.startsWith("image/"));for(const it of [...(cd?.items||[])])if(it.kind==="file"&&it.type?.startsWith("image/")){const g=it.getAsFile();if(g)imgs.push(g);}let f=imgs.find(x=>x.size>0)||imgs[0];if(!f)return;if(!f.name||f.name==="image.png"){try{f=new File([f],`foto_${Date.now()}.${(f.type.split("/")[1]||"png").replace("jpeg","jpg")}`,{type:f.type});}catch(_){}}e.preventDefault();ref.current&&ref.current(f);};
    window.addEventListener("paste",h);return()=>window.removeEventListener("paste",h);
  },[activo]);
}
// Varias fotos por bulto (03/11/2026): photo_urls es la lista completa y photo_url sigue siendo la
// primera, así todo lo que muestra una sola foto no cambia.
const fotosDe=(p)=>Array.isArray(p?.photo_urls)&&p.photo_urls.length?p.photo_urls.filter(Boolean):(p?.photo_url?[p.photo_url]:[]);
const cuerpoFotos=(urls)=>({photo_urls:urls.length?urls:null,photo_url:urls[0]||null});
const uploadPackagePhoto=async(file,token)=>{
  if(!file)return null;
  // Se comprime antes de subir: las fotos salen del celular en 4032px y 2 MB, y para verificar
  // un bulto alcanza con 1600px. Si la compresion falla se sube el original.
  // Una imagen copiada desde algunas apps llega vacía (0 bytes): no se sube, así el aviso de error
  // aparece en el momento y no queda un bulto con una foto que no abre (17/12/2026).
  if(!file.size)return null;
  file=await comprimirImagen(file);
  if(!file||!file.size)return null;
  const ext=(file.name?.split(".").pop()||"jpg").toLowerCase();
  const path=`${Date.now()}_${Math.random().toString(36).slice(2,9)}.${ext}`;
  const fresh=await ensureFreshToken(token);
  const r=await fetch(`${SB_URL}/storage/v1/object/package-photos/${path}`,{
    method:"POST",
    headers:{Authorization:`Bearer ${fresh}`,apikey:SB_KEY,"Content-Type":file.type||"image/jpeg"},
    body:file
  });
  if(!r.ok){console.error("upload failed",await r.text());return null;}
  return `${SB_URL}/storage/v1/object/public/package-photos/${path}`;
};
const clearSession=()=>{try{localStorage.removeItem("ac_agent_s");}catch(e){}};

// i18n
const I18N={
  es:{
    tl_presented:"Presentado",
    pickup_delay:"Pick-up del courier",
    pickup_waiting:"sin pick-up",
    eta:"ETA",
    days_short:"d",
    flights_no_photo:"vuelo(s) sin la foto del detalle de exportación o sin la factura comercial — subilas antes de que llegue",
    show_them:"Ver",
    search_flights:"Buscar vuelo, tracking u operación…",
    photo_missing_alert:"Falta la foto del detalle de exportación de los bultos",
    attach:"Adjuntar",
    col_flight:"Vuelo",col_tracking:"Tracking",col_pkgs:"Bultos",col_weight:"Peso",col_cost:"Costo",
    col_presented:"Presentado",col_dispatched:"Despachado",col_pickup:"Pick-up",
    col_d_dispatch:"Dem. despacho",col_d_pickup:"Dem. pick-up",col_d_total:"Dem. total",
    col_presented_hint:"Fecha en la que Argencargo presentó la factura del vuelo.",
    col_dispatched_hint:"Fecha en la que el agente cargó la información del vuelo (tracking y costo).",
    col_pickup_hint:"Fecha en la que el courier retiró el vuelo.",
    col_d_dispatch_hint:"Días que tardó el agente en cargar la información del vuelo desde que Argencargo presentó la factura.",
    col_d_pickup_hint:"Días que tardó el courier en retirar el vuelo desde que el agente cargó la información. Si todavía no lo retiró, sigue contando.",
    col_d_total_hint:"Días desde que Argencargo presentó la factura hasta que el courier retiró el vuelo.",
    col_eta_hint:"Fecha estimada de llegada a Argentina.",col_received_hint:"Fecha en la que Argencargo recibió el vuelo.",
    missing_title:"Falta subir",
    col_eta:"ETA",col_received:"Recibido",pickup_pending:"pendiente",courier_other:"Otros",docs_missing:"Faltan documentos o fotos",
    proof_battery:"Foto de las baterías",
    proof_brand:"Foto de la marca",
    proof_battery_missing:"Falta la foto de las baterías",
    proof_brand_missing:"Falta la foto de la marca",
    proof_add:"Agregar foto",
    proof_remove:"Quitar foto",
    proof_paste:"o arrastrala acá · tocá y pegala con ⌘V",
    proof_paste_ready:"Pegala ahora con ⌘V o arrastrala acá",
    tl_created:"Creado",
    tl_invoice:"Factura OK",
    tl_tracking:"Tracking",
    tl_pickup:"Pick-up",
    tl_pickup_pending:"Esperando pick-up del courier",
    tl_received:"Recibido",
    col_dims:"Dimensiones",
    col_fact5:"Fact. ÷5000",
    col_fact6:"Fact. ÷6000",
    col_received:"Recepción",
    filter_no_photo:"Sin foto o factura",
    clear_filter:"Ver todos",
    stats_billed:"Facturado a Argencargo",
    stats_billed_hint:"vuelos despachados en el período",
    stats_collected:"Cobrado",
    stats_collected_hint:"anticipos recibidos en el período",
    stats_period_pkgs:"Bultos registrados",
    stats_kg_registered:"Kg recibidos",
    stats_flights_dispatched:"Vuelos despachados",
    stats_kg_shipped:"Kg enviados",
    stats_avg_days:"Días promedio en depósito",
    stats_avg_days_hint:"desde que registrás el bulto hasta que sale el vuelo",
    stats_quality:"Calidad de la carga",
    stats_photo_pct:"Bultos con foto",
    stats_air_pct:"Cajas con aire",
    stats_air_pct_hint:"volumétrico mayor que el bruto",
    stats_air_kg:"Kg cobrados por volumen",
    stats_air_hint:"Lo que se factura de más por cajas grandes o rotas. Reempacar baja este número.",
    stats_avg_kg:"Kg promedio por bulto",
    stats_weekly:"Bultos por semana",
    stats_weekly_hint:"últimas 12 semanas",
    stats_top_clients:"Clientes con más bultos",
    stats_no_data:"Sin datos en este período",
    phase_all:"Todos",
    register_here:"Registrá acá los bultos que llegan al depósito",
    sec_preparing:"En preparación",
    sec_ready:"Listo para enviar",
    sec_transit:"En tránsito",
    sec_customs:"En aduana · Argentina",
    flight_status_transito:"En tránsito",
    flight_status_aduana:"En aduana",
    theme_light:"Modo claro",
    theme_dark:"Modo oscuro",
    supervision_msg:"Vista de supervisión: estás viendo el depósito de todos los agentes, no solo lo que registraste vos.",
    tutorial:"Tutorial",
    rejected_title:"Solicitud rechazada",
    received_on:"Recibido el",
    dispatched_on:"Despachado el",
    no_history:"Todavía no hay vuelos recibidos",
    col_operation:"Operación",
    col_weights:"Bruto · Vol. · Fact.",
    deposit_hint:"Bultos en tu depósito que todavía no salieron en un vuelo",
    history_hint:"Vuelos liberados en aduana y recibidos en Argentina",
    flights_hint:"Todo lo que está en preparación, listo para enviar, en tránsito o en aduana",
    sure_delete:"Eliminar",
    login_title:"Portal Agente",
    login_subtitle:"Iniciá sesión para registrar paquetes",
    email:"Email",
    password:"Contraseña",
    first_name:"Nombre",
    last_name:"Apellido",
    country:"País",
    login:"Iniciar sesión",
    signup:"Registrarse",
    to_signup:"¿No tenés cuenta? Registrate",
    to_login:"¿Ya tenés cuenta? Iniciá sesión",
    pending_title:"Cuenta pendiente de aprobación",
    pending_msg:"Tu registro fue enviado al administrador. Te avisaremos cuando esté aprobado.",
    rejected_msg:"Tu solicitud fue rechazada. Contactá al administrador.",
    logout:"Cerrar sesión",
    register_pkg:"Registrar paquete",
    new_package:"Nuevo paquete",
    client_code:"Código de cliente",
    client_code_ph:"Ej: FAIVOR",
    client_found:"Cliente encontrado",
    client_not_found:"Código no encontrado",
    consolidation_info:"Tiene op abierta. El bulto se agregará a ella:",
    new_op_info:"Se creará una operación nueva para este cliente",
    deposit_info:"El bulto queda en el depósito del cliente. Él elige desde su portal qué bultos viajan juntos y arma la importación.",
    in_deposit:"Depósito",
    tracking:"Tracking",
    tracking_ph:"Ej: ECZEN31902219401",
    weight:"Peso (kg)",
    length:"Largo (cm)",
    width:"Ancho (cm)",
    height:"Alto (cm)",
    save:"Guardar bulto",
    saving:"Guardando...",
    cancel:"Cancelar",
    recent_pkgs:"Paquetes registrados",
    no_pkgs:"Aún no registraste paquetes",
    op:"Operación",
    client:"Cliente",
    date:"Fecha",
    err_generic:"Error, intentá de nuevo",
    err_client:"Seleccioná un cliente",
    err_tracking:"Ingresá un tracking",
    success:"Paquete registrado correctamente",
    hello:"Hola",
    active_in:"Activo en",
    greet_morning:"Buen día",
    greet_afternoon:"Buenas tardes",
    greet_night:"Buenas noches",
    stat_today_pkgs:"Paquetes hoy",
    stat_in_deposit:"En depósito",
    stat_active_flights:"Vuelos activos",
    stat_balance:"Saldo CC",
    pkg_no_photo_singular:"paquete sin foto — falta cargarla",
    pkg_no_photo_plural:"paquetes sin foto — faltan cargarlas",
    review:"Revisar",
    select_client:"Seleccioná un cliente",
    search_client:"Buscar por código o nombre...",
    unregistered_client:"Cliente no registrado",
    unregistered_info:"El paquete quedará sin asignar. Argencargo lo asignará después.",
    bultos:"Bultos",
    add_bulto:"+ Agregar otro bulto",
    bulto_n:"Bulto",
    remove:"Quitar",
    tab_deposit:"Depósito",
    tab_tickets:"Tickets",
    tickets_aviso_1:"Tenés 1 ticket de Argencargo esperando tu respuesta",
    tickets_aviso_n:"Tenés {n} tickets de Argencargo esperando tu respuesta",
    tickets_ver:"Ver",
    tab_active_flights:"Vuelos",
    tab_history:"Recibidos",
    tab_stats:"Estadísticas",
    tab_tarifas:"Tarifas",
    tab_account:"Cuenta corriente",
    flight:"Vuelo",
    flight_status_preparando:"Preparando",
    flight_status_listo:"Listo para enviar",
    flight_status_despachado:"En tránsito",
    flight_status_recibido:"Recibido",
    flight_status_extraviado:"Extraviado",
    no_flights:"Aún no tenés vuelos asignados",
    invoice:"Factura de exportación",
    no_invoice_yet:"El admin todavía no subió la factura",
    ready_to_ship:"🚀 LISTO PARA ENVIAR — completá los datos",
    waiting_invoice:"⏳ Esperando factura de Argencargo",
    weight_from_packages:"Peso total (calculado desde los bultos)",
    download_invoice:"Descargar factura",
    destination:"Dirección de destino",
    no_destination_yet:"El admin todavía no cargó la dirección",
    dest_name:"Nombre",
    dest_taxid:"CUIT/DNI",
    dest_address:"Dirección",
    dest_postal:"Código Postal",
    dest_phone:"Teléfono",
    dest_email:"Email",
    push_title:"Notificaciones en este dispositivo",
    push_subtitle_on:"Recibís avisos directo al celular cuando admin crea/despacha vuelos.",
    push_subtitle_off:"Activá las notificaciones para recibir avisos al instante. Sin apps externas.",
    push_enable:"Activar",
    push_test:"Probar",
    push_test_title:"Test Argencargo",
    push_test_body:"Notificaciones funcionando ✅",
    push_test_ok:"Enviada — revisá tu celular",
    push_no_subs:"No hay dispositivos suscritos",
    push_enabled:"Notificaciones activadas",
    push_denied:"Permiso denegado. Habilitalo en ajustes del navegador.",
    push_unsupported:"Tu navegador no soporta notificaciones. Usá Chrome o Edge en Android, o Safari en iOS 16.4+.",
    push_nag_title:"Activá las notificaciones",
    push_nag_msg:"Necesarias para recibir avisos cuando admin crea o despacha vuelos.",
    push_nag_denied_title:"Notificaciones bloqueadas",
    push_nag_denied_msg:"Activalas desde los ajustes del navegador para recibir avisos de nuevos vuelos.",
    push_activate_now:"Activar ahora",
    push_ios_install_title:"Instalá la app en tu pantalla de inicio",
    push_ios_install_msg:"En iPhone, las notificaciones solo funcionan después de instalar la app desde el menú compartir de Safari.",
    push_ios_step1:"Tocá el botón de compartir en la barra inferior de Safari",
    push_ios_step2:"Buscá y tocá «Agregar a inicio» (Add to Home Screen)",
    push_ios_step3:"Abrí Argencargo desde el ícono que apareció en tu home — NO desde Safari",
    push_ios_step4:"Volvé acá y aparecerá el botón para activar notificaciones",
    push_android_install_title:"Instalá la app en tu pantalla de inicio",
    push_android_install_msg:"Para recibir notificaciones, primero instalá la app desde Chrome.",
    push_android_install_btn:"📥 Instalar app",
    push_android_step1:"Tocá los 3 puntos arriba a la derecha en Chrome",
    push_android_step2:"Tocá «Instalar app» o «Agregar a pantalla principal»",
    push_android_step3:"Abrí Argencargo desde el ícono que apareció — NO desde Chrome",
    push_android_step4:"Volvé acá y se activarán las notificaciones automáticamente",
    fwd_title:"Bultos a enviar a otro depósito en China",
    fwd_title_miami:"Paquetes a enviar a Miami (DDP)",
    fwd_sub_miami:"Mandá estos paquetes a la dirección de Miami, respetando el shipping mark.",
    fwd_check:"Por favor chequeá que el shipping mark esté escrito exactamente igual en cada caja.",
    fwd_sub:"Mandá estos bultos al depósito indicado, respetando el shipping mark.",
    fwd_mark:"Shipping mark",
    fwd_dest:"Enviar a",
    fwd_note:"Nota",
    fwd_pkgs:"Bultos",
    fwd_copy:"Copiar",
    fwd_copied:"Copiado",
    fwd_sent:"Enviado",
    fwd_cant:"No se puede",
    fwd_tracking_ph:"Tracking del envío",
    fwd_cost_ph:"Costo del envío (USD)",
    fwd_need_tracking:"Cargá el tracking del envío",
    fwd_need_cost:"Cargá el costo del envío en USD",
    fwd_label:"Foto de la etiqueta",
    fwd_label_hint:"adjuntá o pegá con Ctrl+V",
    fwd_need_label:"Adjuntá la foto de la etiqueta del envío",
    fwd_reason_ph:"¿Por qué no se puede? (opcional)",
    fwd_confirm:"Confirmar",
    fwd_done_ok:"Avisamos que lo enviaste",
    fwd_done_no:"Avisamos que no se puede",
    claim_title:"Paquetes reclamados por Argencargo",
    claim_sub:"El cliente dice que ya llegaron. Buscalos y registralos.",
    claim_arrived:"Llegó",
    claim_not_found:"No lo encuentro",
    claim_days:"días",
    claim_today:"hoy",
    claim_linked:"Reclamado por Argencargo",
    claim_registered:"Paquete reclamado registrado",
    claim_marked_nf:"Avisamos que no lo encontrás",
    repack_pending:"Reempaque pedido",
    repack_current:"Peso actual",
    repack_open:"Reempaquetar",
    repack_imposible:"No se puede",
    repack_imposible_q:"¿Por qué no se puede reempaquetar? (opcional)",
    repack_imposible_ph:"Ej: ya está en la caja más chica posible",
    repack_imposible_send:"Avisar que no se puede",
    repack_imposible_done:"Avisamos que no se puede reempaquetar",
    repack_done:"Reempaque guardado",
    repack_title:"Reempaquetar",
    repack_reason:"Motivo del pedido",
    repack_before:"Antes",
    repack_after:"Después",
    repack_add_pkg:"Agregar bulto",
    repack_notes:"Notas (opcional)",
    repack_notes_ph:"Ej: combiné 6 cajas en 4, sin daño a la mercadería",
    repack_save:"Marcar completado",
    cancel:"Cancelar",
    save:"Guardar",
    scan:"Escanear",
    scan_tracking:"Sacar foto al sticker para detectar tracking",
    scan_detected:"Detectado",
    scan_not_found:"No se detectó tracking. Cargalo a mano.",
    operations_in_flight:"Operaciones del vuelo",
    dispatch_form:"Despachar vuelo",
    total_weight:"Peso total (kg)",
    total_cost:"Costo total (USD)",
    fact_weight:"Peso facturable",
    dispatch_photo:"Foto del desglose de bultos",
    dispatch_photo_hint:"Subí la captura del sistema del courier con el peso y las medidas de cada bulto",
    photo_ok:"Foto cargada ✓",
    photo_change:"Cambiar foto",
    flight_invoice:"Factura comercial del vuelo (PDF)",
    flight_invoice_hint:"Subí la factura comercial que generó el courier para este envío (exportador → consignatario, con la guía y los valores)",
    flight_invoice_ok:"Factura cargada ✓",
    flight_invoice_change:"Cambiar archivo",
    flight_invoice_required:"Para despachar hay que subir la factura comercial del vuelo",
    flight_invoice_missing_alert:"Falta la factura comercial del vuelo",
    paste_file:"o tocá el cuadro y pegala con ⌘V",
    paste_file_ready:"Listo: pegá el archivo con ⌘V",
    fact_note:"Peso facturable (vol > bruto) · usado para $/kg y reparto",
    rate_note:"Tarifa resultante (todo incluido)",
    ow_short:"Sobrepeso",
    brand_short:"Marca",
    battery_short:"Baterías",
    cost_per_kg:"Tarifa por KG (USD/kg)",
    cost_battery:"Mercaderías contienen baterías",
    cost_brand:"Mercaderías contienen marcas",
    cost_overweight:"Cargo por sobrepeso",
    ow_sub:"Sobrepeso o sobretamaño, por bulto",ow_pieces:"Bultos",ow_usd:"USD por bulto",ow_falta:"Cargá cuántos bultos pagan sobrepeso y cuánto por bulto",
    cost_computed:"Costo total",
    cost_other:"Otros cargos",
    opt_yes:"Sí",
    opt_no:"No",
    intl_tracking:"Tracking internacional",
    courier:"Courier",
    requested_carrier:"Enviar por",
    origin_CN:"China Mainland",
    origin_HK:"Hong Kong",
    requested_carrier_warn:"Argencargo pidió",
    my_rate:"Tu tarifa cargada",
    my_rate_none:"No tenés tarifa cargada para este servicio",
    use_my_rate:"Usar mi tarifa",
    payment_method_label:"Método de pago",
    method_cc:"Cuenta corriente",
    method_alibaba:"Alibaba",
    method_cash:"Contado",
    method_transfer:"Transferencia",
    confirm_dispatch:"Confirmar despacho",
    dispatch_warning:"Una vez confirmado, no podrás editar el vuelo. Las ops cambiarán a 'En tránsito'.",
    balance:"Saldo",
    no_movements:"Sin movimientos",
    movement_anticipo:"Anticipo",
    movement_deduccion:"Deducción",
    stats_current_deposit:"En depósito ahora",
    stats_total_pkgs:"Paquetes totales recibidos",
    stats_flights_completed:"Vuelos completados",
    stats_total_kg:"Kg despachados",
    stats_total_usd:"Total facturado",
    cc_type:"Tipo",
    cc_amount:"Monto",
    cc_description:"Descripción",
    search_deposit:"Buscar en depósito...",
    confirm:"Confirmar",
    photo:"Foto",
    photo_required:"Foto de la mercadería",
    upload_photo:"Subir foto",
    take_photo:"Tomar foto",
    skip_photo:"Sin foto (cargar después)",
    photo_pending:"Foto pendiente",
    photo_pending_msg:"Recordá subir la foto cuando puedas. Se mostrará al admin y al cliente.",
    photos_pending_count:"paquete(s) pendiente(s) de foto",
    add_photo:"Agregar foto",
    add_more_photos:"Agregar otra foto",
    photo_help:"Sacá una foto clara o subí una desde la galería (JPG/PNG, máx 5MB).",
    paste_photo:"o pegala con ⌘V",
    paste_now:"Pegá la foto con ⌘V o elegí un archivo",
    choose_file:"Elegir archivo",
    claim_from_portal:"Reclamado por el cliente desde el portal",
    weight_gross_short:"Bruto",
    weight_vol_short:"Volumétrico",
    weight_billable_short:"Facturable",
    period:"Período",
    period_week:"Semana",
    period_month:"Mes",
    period_year:"Año",
    period_all:"Total",
    delete:"Eliminar",
    edit:"Editar",
    edit_package:"Editar paquete",
    save_changes:"Guardar cambios",
    delete_success:"Paquete eliminado",
    edit_success:"Cambios guardados",
    confirm_delete_pkg:"¿Eliminar el paquete de la operación",
    flight_waiting_msg:"Cuando el admin presente la factura de exportación, vas a poder despachar este vuelo.",
    dispatch_data:"Datos del despacho",
    mark_all_read:"Marcar todas leídas",
    no_notifs:"Sin notificaciones",
    upload_failed:"Error al subir foto. Intentá de nuevo.",
    photo_empty:"La foto llegó vacía. Adjuntala de nuevo desde el archivo.",
    photo_uploaded:"Foto subida ✓",
    // Stats / saludo
    greet_morning:"Buenos días",
    greet_afternoon:"Buenas tardes",
    greet_night:"Buenas noches",
    stats_subtitle:"Tu actividad en el depósito",
    stats_today:"Hoy",
    stats_pkg:"paquete",
    stats_pkgs:"paquetes",
    stats_kg_today:"kg procesados",
    mood_chill:"¡Día tranquilo!",
    mood_good:"Buen ritmo",
    mood_fire:"En llamas",
    mood_unstoppable:"Imparable",
    last_7_days:"Últimos 7 días",
    vs_previous:"vs anterior",
    achievements:"Logros desbloqueados",
    no_achievements:"Cuando llegues a 10 paquetes desbloqueás tu primer logro 💪",
    next_achievement:"Próximo logro",
    achievement_10:"10 paquetes recibidos",
    achievement_50:"50 paquetes recibidos",
    achievement_100:"100 paquetes",
    achievement_500:"500 paquetes",
    achievement_1000:"1000 paquetes",
    // Edit modal
    edit_pkg_tracking:"Tracking",
    replace:"Reemplazar",
    remove_photo:"Quitar foto",
    new_photo_ready:"Foto nueva lista",
    current_photo:"Foto actual",
    photo_will_remove:"La foto va a quedar removida al guardar.",
    // Offline
    offline_no_conn:"Sin conexión",
    offline_pending:"pendientes de sincronizar",
    offline_keep_loading:"podés seguir cargando paquetes",
    offline_pending_short:"paquete{n} pendiente{n} de sincronizar",
    offline_synced:"Sincronizado",
    offline_uploaded:"subido",
    offline_uploaded_pl:"subidos",
    offline_sync_now:"Sincronizar ahora",
    offline_syncing:"Sincronizando…",
    offline_view_detail:"Ver detalle",
    offline_hide_detail:"Ocultar",
    offline_in_queue:"Pendientes en cola",
    offline_clear:"Limpiar todo",
    offline_clear_confirm:"¿Borrar TODA la cola pendiente sin enviar? Esto NO se puede deshacer.",
    offline_no_queue:"Sin pendientes",
    offline_attempts:"intento",
    offline_attempts_pl:"intentos",
    // Tracking duplicate warning
    dup_title:"Tracking duplicado",
    dup_match:"coincidencia",
    dup_matches:"coincidencias",
    dup_already_in:"Este código ya existe en el sistema:",
    // Cargando + común
    loading_dots:"Cargando...",
    loading_short:"…",
    processing:"Procesando…",
  },
  zh:{
    tl_presented:"已提交",
    pickup_delay:"快递取件",
    pickup_waiting:"尚未取件",
    eta:"预计到达",
    days_short:"天",
    flights_no_photo:"个航班缺少出口明细截图或商业发票 — 请在到达前上传",
    show_them:"查看",
    search_flights:"搜索航班、单号或操作…",
    photo_missing_alert:"缺少包裹出口明细的截图",
    attach:"上传",
    col_flight:"航班",col_tracking:"运单号",col_pkgs:"件数",col_weight:"重量",col_cost:"费用",
    col_presented:"已提交",col_dispatched:"已发货",col_pickup:"取件",
    col_d_dispatch:"发货用时",col_d_pickup:"取件用时",col_d_total:"总用时",
    col_presented_hint:"Argencargo 提交航班发票的日期。",
    col_dispatched_hint:"代理录入航班信息（运单号和费用）的日期。",
    col_pickup_hint:"快递公司取件的日期。",
    col_d_dispatch_hint:"从 Argencargo 提交发票到代理录入航班信息所用的天数。",
    col_d_pickup_hint:"从代理录入信息到快递取件所用的天数。尚未取件时继续计时。",
    col_d_total_hint:"从 Argencargo 提交发票到快递取件的总天数。",
    col_eta_hint:"预计到达阿根廷的日期。",col_received_hint:"Argencargo 收到航班的日期。",
    missing_title:"还需上传",
    col_eta:"预计到达",col_received:"已接收",pickup_pending:"待取件",courier_other:"其他",docs_missing:"缺少文件或照片",
    proof_battery:"电池照片",
    proof_brand:"品牌照片",
    proof_battery_missing:"缺少电池照片",
    proof_brand_missing:"缺少品牌照片",
    proof_add:"添加照片",
    proof_remove:"删除照片",
    proof_paste:"或拖到这里 · 点击后按 ⌘V 粘贴",
    proof_paste_ready:"现在按 ⌘V 粘贴，或拖到这里",
    tl_created:"创建",
    tl_invoice:"发票确认",
    tl_tracking:"单号",
    tl_pickup:"取件",
    tl_pickup_pending:"等待快递取件",
    tl_received:"已接收",
    col_dims:"尺寸",
    col_fact5:"计费 ÷5000",
    col_fact6:"计费 ÷6000",
    col_received:"接收日期",
    filter_no_photo:"缺照片或发票",
    clear_filter:"查看全部",
    stats_billed:"向 Argencargo 开票",
    stats_billed_hint:"该时期发出的航班",
    stats_collected:"已收款",
    stats_collected_hint:"该时期收到的预付款",
    stats_period_pkgs:"登记的包裹",
    stats_kg_registered:"收到的公斤数",
    stats_flights_dispatched:"已发出的航班",
    stats_kg_shipped:"已发出的公斤数",
    stats_avg_days:"在仓库的平均天数",
    stats_avg_days_hint:"从登记包裹到航班发出",
    stats_quality:"货物质量",
    stats_photo_pct:"有照片的包裹",
    stats_air_pct:"有空隙的箱子",
    stats_air_pct_hint:"体积重大于毛重",
    stats_air_kg:"按体积计费的公斤数",
    stats_air_hint:"因箱子过大或破损而多计费的部分。重新包装可以降低这个数字。",
    stats_avg_kg:"每件平均公斤数",
    stats_weekly:"每周包裹数",
    stats_weekly_hint:"最近12周",
    stats_top_clients:"包裹最多的客户",
    stats_no_data:"该时期没有数据",
    phase_all:"全部",
    register_here:"在这里登记到达仓库的包裹",
    sec_preparing:"准备中",
    sec_ready:"可以发送",
    sec_transit:"运输中",
    sec_customs:"阿根廷清关中",
    flight_status_transito:"运输中",
    flight_status_aduana:"清关中",
    theme_light:"浅色模式",
    theme_dark:"深色模式",
    supervision_msg:"监督视图：您正在查看所有代理的仓库，而不仅仅是您登记的包裹。",
    tutorial:"教程",
    rejected_title:"申请被拒绝",
    received_on:"接收于",
    dispatched_on:"发出于",
    no_history:"还没有已接收的航班",
    col_operation:"操作",
    col_weights:"毛重 · 体积重 · 计费重",
    deposit_hint:"仓库中尚未装入航班的包裹",
    history_hint:"已在海关放行并在阿根廷接收的航班",
    flights_hint:"所有准备中、可发送、运输中或清关中的航班",
    sure_delete:"删除",
    login_title:"代理门户",
    login_subtitle:"登录以注册包裹",
    email:"电子邮件",
    password:"密码",
    first_name:"名字",
    last_name:"姓氏",
    country:"国家",
    login:"登录",
    signup:"注册",
    to_signup:"没有账户？注册",
    to_login:"已有账户？登录",
    pending_title:"账户待批准",
    pending_msg:"您的注册已发送给管理员。批准后我们会通知您。",
    rejected_msg:"您的申请已被拒绝。请联系管理员。",
    logout:"退出登录",
    register_pkg:"注册包裹",
    new_package:"新包裹",
    client_code:"客户代码",
    client_code_ph:"例如：FAIVOR",
    client_found:"客户已找到",
    client_not_found:"未找到代码",
    consolidation_info:"该客户有开放的操作。此包裹将添加到:",
    new_op_info:"将为该客户创建新操作",
    deposit_info:"包裹进入客户的仓库。客户在其门户中选择哪些包裹一起运输并创建进口。",
    in_deposit:"仓库",
    tracking:"物流单号",
    tracking_ph:"例如：ECZEN31902219401",
    weight:"重量 (公斤)",
    length:"长 (厘米)",
    width:"宽 (厘米)",
    height:"高 (厘米)",
    save:"保存包裹",
    saving:"保存中...",
    cancel:"取消",
    recent_pkgs:"已注册的包裹",
    no_pkgs:"还没有注册包裹",
    op:"操作",
    client:"客户",
    date:"日期",
    err_generic:"错误，请重试",
    err_client:"选择客户",
    err_tracking:"输入物流单号",
    success:"包裹注册成功",
    hello:"你好",
    active_in:"活跃于",
    greet_morning:"早上好",
    greet_afternoon:"下午好",
    greet_night:"晚上好",
    stat_today_pkgs:"今日包裹",
    stat_in_deposit:"仓库中",
    stat_active_flights:"在执行航班",
    stat_balance:"账户余额",
    pkg_no_photo_singular:"个包裹缺少照片",
    pkg_no_photo_plural:"个包裹缺少照片",
    review:"查看",
    select_client:"选择客户",
    search_client:"按代码或姓名搜索...",
    unregistered_client:"未注册的客户",
    unregistered_info:"包裹将保持未分配状态。Argencargo稍后将分配它。",
    bultos:"包裹",
    add_bulto:"+ 添加另一个包裹",
    bulto_n:"包裹",
    remove:"删除",
    tab_deposit:"仓库",
    tab_tickets:"工单",
    tickets_aviso_1:"Argencargo 有 1 个工单等待你回复",
    tickets_aviso_n:"Argencargo 有 {n} 个工单等待你回复",
    tickets_ver:"查看",
    tab_active_flights:"航班",
    tab_history:"已接收",
    tab_stats:"统计",
    tab_tarifas:"运价",
    tab_account:"往来账户",
    flight:"航班",
    flight_status_preparando:"准备中",
    flight_status_listo:"可以发送",
    flight_status_despachado:"运输中",
    flight_status_recibido:"已接收",
    flight_status_extraviado:"快递丢件",
    no_flights:"您还没有指定的航班",
    invoice:"出口发票",
    no_invoice_yet:"管理员尚未上传发票",
    ready_to_ship:"🚀 可以发送 — 请填写信息",
    waiting_invoice:"⏳ 等待Argencargo的发票",
    weight_from_packages:"总重量（根据包裹计算）",
    download_invoice:"下载发票",
    destination:"目的地地址",
    no_destination_yet:"管理员尚未填写地址",
    dest_name:"姓名",
    dest_taxid:"CUIT/DNI",
    dest_address:"地址",
    dest_postal:"邮编",
    dest_phone:"电话",
    dest_email:"电子邮件",
    push_title:"本设备通知",
    push_subtitle_on:"管理员创建/发出航班时，您会直接在手机上收到通知。",
    push_subtitle_off:"开启通知，即时接收提醒。无需第三方应用。",
    push_enable:"开启",
    push_test:"测试",
    push_test_title:"Argencargo 测试",
    push_test_body:"通知功能正常 ✅",
    push_test_ok:"已发送 — 请查看手机",
    push_no_subs:"没有已订阅的设备",
    push_enabled:"通知已开启",
    push_denied:"权限被拒绝。请在浏览器设置中开启。",
    push_unsupported:"您的浏览器不支持通知。请使用安卓 Chrome/Edge 或 iOS 16.4+ 的 Safari。",
    push_nag_title:"请开启通知",
    push_nag_msg:"管理员创建或发出航班时，需要通知您。",
    push_nag_denied_title:"通知已被拒绝",
    push_nag_denied_msg:"请在浏览器设置中开启通知，以便接收新航班提醒。",
    push_activate_now:"立即开启",
    push_ios_install_title:"请把应用添加到主屏幕",
    push_ios_install_msg:"iPhone 用户必须先通过 Safari 分享菜单安装应用，才能开启通知功能。",
    push_ios_step1:"在 Safari 底部点击「分享」按钮",
    push_ios_step2:"找到并点击「添加到主屏幕」",
    push_ios_step3:"从主屏幕图标打开 Argencargo（不要从 Safari 打开）",
    push_ios_step4:"回到这里，会出现开启通知的按钮",
    push_android_install_title:"请把应用添加到主屏幕",
    push_android_install_msg:"开启通知前，请先从 Chrome 安装应用。",
    push_android_install_btn:"📥 安装应用",
    push_android_step1:"点击 Chrome 右上角的三个点",
    push_android_step2:"点击「安装应用」或「添加到主屏幕」",
    push_android_step3:"从主屏幕图标打开 Argencargo（不要从 Chrome 打开）",
    push_android_step4:"回到这里，通知会自动开启",
    fwd_title:"需要寄往中国其他仓库的包裹",
    fwd_title_miami:"需要寄往迈阿密（DDP）的包裹",
    fwd_sub_miami:"请把这些包裹寄到迈阿密地址，并严格按照唛头标注。",
    fwd_check:"请确认每个箱子上的唛头与上面完全一致。",
    fwd_sub:"请把这些包裹寄到指定仓库，并严格按照唛头标注。",
    fwd_mark:"唛头",
    fwd_dest:"寄往",
    fwd_note:"备注",
    fwd_pkgs:"包裹",
    fwd_copy:"复制",
    fwd_copied:"已复制",
    fwd_sent:"已寄出",
    fwd_cant:"无法寄出",
    fwd_tracking_ph:"转寄单号",
    fwd_cost_ph:"运费（美元）",
    fwd_need_tracking:"请填写转寄单号",
    fwd_need_cost:"请填写运费（美元）",
    fwd_label:"面单照片",
    fwd_label_hint:"上传或 Ctrl+V 粘贴",
    fwd_need_label:"请上传转寄面单照片",
    fwd_reason_ph:"为什么无法寄出？（可选）",
    fwd_confirm:"确认",
    fwd_done_ok:"已通知我们您已寄出",
    fwd_done_no:"已通知我们无法寄出",
    claim_title:"Argencargo 追查的包裹",
    claim_sub:"客户说这些包裹已到仓库。请找到并登记。",
    claim_arrived:"已到",
    claim_not_found:"找不到",
    claim_days:"天",
    claim_today:"今天",
    claim_linked:"Argencargo 追查中",
    claim_registered:"追查包裹已登记",
    claim_marked_nf:"已通知找不到",
    repack_pending:"重新打包请求",
    repack_current:"当前重量",
    repack_open:"重新打包",
    repack_imposible:"无法重新打包",
    repack_imposible_q:"为什么无法重新打包？（可选）",
    repack_imposible_ph:"例如：已经是最小的箱子",
    repack_imposible_send:"通知无法重新打包",
    repack_imposible_done:"已通知无法重新打包",
    repack_done:"重新打包已保存",
    repack_title:"重新打包",
    repack_reason:"请求原因",
    repack_before:"之前",
    repack_after:"之后",
    repack_add_pkg:"添加包裹",
    repack_notes:"备注（可选）",
    repack_notes_ph:"例如：将6个箱子合并为4个，货物无损",
    repack_save:"标记为已完成",
    cancel:"取消",
    save:"保存",
    scan:"扫描",
    scan_tracking:"拍照自动识别快递单号",
    scan_detected:"已识别",
    scan_not_found:"未识别到单号，请手动输入",
    operations_in_flight:"航班操作",
    dispatch_form:"发送航班",
    total_weight:"总重量 (公斤)",
    total_cost:"总费用 (美元)",
    fact_weight:"计费重量",
    dispatch_photo:"包裹明细截图",
    dispatch_photo_hint:"上传快递系统中每件包裹重量和尺寸的截图",
    photo_ok:"已上传 ✓",
    photo_change:"更换图片",
    flight_invoice:"航班商业发票 (PDF)",
    flight_invoice_hint:"上传快递公司为本次发货生成的商业发票（出口商 → 收货人，含运单号和货值）",
    flight_invoice_ok:"发票已上传 ✓",
    flight_invoice_change:"更换文件",
    flight_invoice_required:"发送航班前必须上传商业发票",
    flight_invoice_missing_alert:"缺少航班商业发票",
    paste_file:"或点此框后按 ⌘V 粘贴",
    paste_file_ready:"可以了：按 ⌘V 粘贴文件",
    fact_note:"计费重量（体积重 > 实重）· 用于 $/kg 与分摊",
    rate_note:"最终费率（全包）",
    ow_short:"超重",
    brand_short:"品牌",
    battery_short:"电池",
    cost_per_kg:"每公斤费率 (美元/KG)",
    cost_battery:"货物含电池",
    cost_brand:"货物含品牌",
    cost_overweight:"超重费",
    ow_sub:"超重或超尺寸，按件计费",ow_pieces:"件数",ow_usd:"每件美元",ow_falta:"请填写超重件数和每件费用",
    cost_computed:"总费用",
    cost_other:"其他费用",
    opt_yes:"是",
    opt_no:"否",
    intl_tracking:"国际物流单号",
    courier:"快递",
    requested_carrier:"请使用",
    origin_CN:"中国大陆",
    origin_HK:"香港",
    requested_carrier_warn:"Argencargo 要求使用",
    my_rate:"您录入的价格",
    my_rate_none:"您尚未为该服务录入价格",
    use_my_rate:"使用我的价格",
    payment_method_label:"付款方式",
    method_cc:"往来账户",
    method_alibaba:"阿里巴巴",
    method_cash:"现金",
    method_transfer:"转账",
    confirm_dispatch:"确认发送",
    dispatch_warning:"确认后，您将无法编辑航班。操作将更改为'运输中'。",
    balance:"余额",
    no_movements:"无动向",
    movement_anticipo:"预付款",
    movement_deduccion:"扣除",
    stats_current_deposit:"当前在仓库",
    stats_total_pkgs:"总收到包裹",
    stats_flights_completed:"完成的航班",
    stats_total_kg:"已发货公斤数",
    stats_total_usd:"总计费",
    cc_type:"类型",
    cc_amount:"金额",
    cc_description:"描述",
    search_deposit:"搜索仓库...",
    confirm:"确认",
    photo:"照片",
    photo_required:"货物照片",
    upload_photo:"上传照片",
    take_photo:"拍照",
    skip_photo:"无照片（稍后上传）",
    photo_pending:"照片待上传",
    photo_pending_msg:"请尽快上传照片。管理员和客户都会看到。",
    photos_pending_count:"个包裹待上传照片",
    add_photo:"添加照片",
    add_more_photos:"再加一张照片",
    photo_help:"拍照或从相册选择清晰的货物照片（JPG/PNG，最大 5MB）。",
    paste_photo:"或按 ⌘V 粘贴",
    paste_now:"按 ⌘V 粘贴照片，或选择文件",
    choose_file:"选择文件",
    claim_from_portal:"客户在网站上申报",
    weight_gross_short:"毛重",
    weight_vol_short:"体积重",
    weight_billable_short:"计费重",
    period:"时期",
    period_week:"周",
    period_month:"月",
    period_year:"年",
    period_all:"全部",
    delete:"删除",
    edit:"编辑",
    edit_package:"编辑包裹",
    save_changes:"保存更改",
    delete_success:"包裹已删除",
    edit_success:"更改已保存",
    confirm_delete_pkg:"确定删除该操作的包裹",
    flight_waiting_msg:"管理员上传出口发票后，您可以发送此航班。",
    dispatch_data:"发送数据",
    mark_all_read:"全部标记为已读",
    no_notifs:"无通知",
    upload_failed:"上传失败，请重试。",
    photo_empty:"照片是空的，请重新从文件上传。",
    photo_uploaded:"照片已上传 ✓",
    // Stats / saludo
    greet_morning:"早上好",
    greet_afternoon:"下午好",
    greet_night:"晚上好",
    stats_subtitle:"您在仓库的活动",
    stats_today:"今天",
    stats_pkg:"包裹",
    stats_pkgs:"包裹",
    stats_kg_today:"已处理公斤",
    mood_chill:"轻松的一天！",
    mood_good:"节奏不错",
    mood_fire:"火力全开",
    mood_unstoppable:"势不可挡",
    last_7_days:"最近7天",
    vs_previous:"对比上期",
    achievements:"已解锁成就",
    no_achievements:"达到10个包裹时，您将解锁第一个成就 💪",
    next_achievement:"下一个成就",
    achievement_10:"已收10个包裹",
    achievement_50:"已收50个包裹",
    achievement_100:"100个包裹",
    achievement_500:"500个包裹",
    achievement_1000:"1000个包裹",
    // Edit modal
    edit_pkg_tracking:"快递单号",
    replace:"替换",
    remove_photo:"删除照片",
    new_photo_ready:"新照片已准备",
    current_photo:"当前照片",
    photo_will_remove:"保存时照片将被删除。",
    // Offline
    offline_no_conn:"离线",
    offline_pending:"待同步",
    offline_keep_loading:"您可以继续登记包裹",
    offline_pending_short:"包裹待同步",
    offline_synced:"已同步",
    offline_uploaded:"已上传",
    offline_uploaded_pl:"已上传",
    offline_sync_now:"立即同步",
    offline_syncing:"同步中…",
    offline_view_detail:"查看详情",
    offline_hide_detail:"隐藏",
    offline_in_queue:"队列中待处理",
    offline_clear:"全部清除",
    offline_clear_confirm:"确定要清除所有未发送的队列吗？此操作无法撤销。",
    offline_no_queue:"无待处理",
    offline_attempts:"次尝试",
    offline_attempts_pl:"次尝试",
    // Tracking duplicate warning
    dup_title:"重复的快递单号",
    dup_match:"个匹配",
    dup_matches:"个匹配",
    dup_already_in:"该单号已存在于系统中：",
    // Cargando + común
    loading_dots:"加载中...",
    loading_short:"…",
    processing:"处理中…",
  }
};

function Inp({label,type="text",value,onChange,placeholder,req}){return <div style={{marginBottom:14}}><label style={{display:"block",fontSize:12,fontWeight:600,color:"rgba(var(--ink),0.6)",marginBottom:5}}>{label}{req&&<span style={{color:"var(--red)"}}> *</span>}</label><input type={type} value={value||""} onChange={e=>onChange(e.target.value)} placeholder={placeholder} style={{width:"100%",padding:"11px 14px",fontSize:14,boxSizing:"border-box",border:"1px solid rgba(var(--ink),0.12)",borderRadius:10,background:"rgba(var(--ink),0.04)",color:"var(--tx)",outline:"none",transition:"all 180ms"}} onFocus={e=>{e.target.style.borderColor=GOLD;e.target.style.boxShadow="0 0 0 3px rgba(184,149,106,0.18)";e.target.style.background="rgba(var(--ink),0.07)";}} onBlur={e=>{e.target.style.borderColor="rgba(var(--ink),0.12)";e.target.style.boxShadow="none";e.target.style.background="rgba(var(--ink),0.04)";}}/></div>;}

function Btn({children,onClick,disabled,variant="primary",type="button"}){
  const [h,setH]=useState(false);
  const isGold=variant==="primary"&&!disabled;
  const isSec=variant==="secondary";
  const bg=disabled?"rgba(var(--ink),0.06)":(isSec?(h?"rgba(var(--ink),0.08)":"rgba(var(--ink),0.04)"):(isGold?GOLD_GRADIENT:`linear-gradient(135deg,${B_ACCENT},${B_PRIMARY})`));
  return <button type={type} onClick={onClick} disabled={disabled} onMouseEnter={()=>setH(true)} onMouseLeave={()=>setH(false)} style={{width:"100%",padding:"13px",fontSize:14,fontWeight:700,border:isSec?`1px solid ${h?"rgba(184,149,106,0.4)":"rgba(var(--ink),0.14)"}`:(isGold?`1px solid ${GOLD_DEEP}`:"none"),borderRadius:10,cursor:disabled?"not-allowed":"pointer",background:bg,color:disabled?"rgba(var(--ink),0.4)":(isSec?"rgba(var(--ink),0.85)":(isGold?"#0A1628":"#fff")),opacity:disabled?0.6:1,letterSpacing:"0.02em",transition:"all 180ms cubic-bezier(0.4,0,0.2,1)",boxShadow:disabled?"none":(isGold?(h?GOLD_GLOW_STRONG:GOLD_GLOW):"none"),transform:h&&!disabled?"translateY(-1px)":"none",backgroundSize:isGold?"200% 100%":undefined,backgroundPosition:isGold?(h?"100% 0":"0 0"):undefined}}>{children}</button>;
}
function Card({title,children,accent}){return <div style={{background:"rgba(var(--ink),0.04)",backdropFilter:"blur(8px)",borderRadius:14,border:`1px solid ${accent?"rgba(184,149,106,0.35)":"rgba(var(--ink),0.08)"}`,padding:"1.25rem 1.5rem",marginBottom:14,boxShadow:accent?GOLD_GLOW:"0 2px 8px rgba(0,0,0,0.12)",position:"relative",overflow:"hidden"}}>{accent&&<div style={{position:"absolute",top:0,left:0,right:0,height:2,background:GOLD_GRADIENT}}/>}<h3 style={{fontSize:12,fontWeight:700,color:"rgba(var(--ink),0.95)",margin:"0 0 14px",textTransform:"uppercase",letterSpacing:"0.08em"}}>{title}</h3>{children}</div>;}

const B_PRIMARY="#1B4F8A",B_ACCENT="#4A90D9";

function LangToggle({lang,setLang}){return <div style={{display:"inline-flex",gap:4,background:"rgba(var(--ink),0.04)",borderRadius:8,padding:3,border:"1px solid rgba(var(--ink),0.08)"}}>{["es","zh"].map(l=><button key={l} onClick={()=>setLang(l)} style={{padding:"5px 12px",fontSize:12,fontWeight:700,border:"none",borderRadius:6,cursor:"pointer",background:lang===l?GOLD_GRADIENT:"transparent",color:lang===l?"#0A1628":"rgba(var(--ink),0.55)",transition:"all 180ms",boxShadow:lang===l?GOLD_GLOW:"none"}}>{l==="es"?"🇦🇷 ES":"🇨🇳 中文"}</button>)}</div>;}


// Tema claro / oscuro del panel del agente. Todo el panel pinta con "tinta con alfa"
// (rgba(var(--ink),x)): en oscuro la tinta es blanca sobre navy, en claro es navy sobre blanco.
const THEME_CSS=`
.ac-ag{--ink:255,255,255;--tx:#fff;--gold:#E8D098;--panel:#142038;--isla:rgba(10,22,40,0.72);--amber:#fbbf24;--green:#22c55e;--blue:#60a5fa;--red:#ff6b6b;
  --bg:radial-gradient(1200px 600px at 80% -10%, rgba(184,149,106,0.10), transparent 60%), radial-gradient(900px 700px at -10% 100%, rgba(96,165,250,0.06), transparent 50%), #0A1628;
  color:var(--tx);min-height:100vh;background:var(--bg);display:flow-root}
html,body{background:#0A1628}
.ac-ag[data-theme="light"]{--ink:10,22,40;--tx:#0A1628;--gold:#8C6B3E;--panel:#ffffff;--isla:rgba(255,255,255,0.86);--amber:#b45309;--green:#15803d;--blue:#1d4ed8;--red:#dc2626;
  --bg:radial-gradient(1200px 600px at 80% -10%, rgba(184,149,106,0.14), transparent 60%), radial-gradient(900px 700px at -10% 100%, rgba(29,78,216,0.05), transparent 50%), #F3F5F9}
.ac-ag[data-theme="light"] .ac-hover-card:hover{box-shadow:0 12px 32px rgba(10,22,40,0.10),0 0 0 1px rgba(184,149,106,0.3)}
.ac-ag[data-theme="light"] .ac-card{background:#fff!important;box-shadow:0 1px 2px rgba(10,22,40,0.04),0 8px 24px -12px rgba(10,22,40,0.12)}
.ac-ag[data-theme="light"] .ac-logo{filter:brightness(0.1)!important}
.ac-ag[data-theme="light"] .ac-login-card{background:rgba(255,255,255,0.86)!important;box-shadow:0 20px 50px rgba(10,22,40,0.12)!important}
.ac-ag[data-theme="light"] input,.ac-ag[data-theme="light"] textarea,.ac-ag[data-theme="light"] select{color-scheme:light}
.ac-ag ::selection{background:rgba(184,149,106,0.35)}
.ac-isla{position:sticky;top:10px;z-index:30;margin:12px auto 0;max-width:1200px;display:flex;align-items:center;gap:10px;padding:8px 10px 8px 18px;border-radius:22px;background:var(--isla);backdrop-filter:blur(18px) saturate(1.4);-webkit-backdrop-filter:blur(18px) saturate(1.4);border:1px solid rgba(var(--ink),0.1);box-shadow:0 12px 40px -10px rgba(0,0,0,0.35)}
.ac-isla-side{flex:1 1 0;display:flex;align-items:center;min-width:0}
.ac-isla-side.r{justify-content:flex-end}
.ac-isla-tabs{display:flex;gap:2px;flex:0 1 auto;justify-content:center;min-width:0;overflow-x:auto;scrollbar-width:none}
.ac-isla-tabs::-webkit-scrollbar{display:none}
.ac-isla-tab{display:inline-flex;align-items:center;gap:7px;padding:9px 14px;border-radius:14px;border:none;background:transparent;color:rgba(var(--ink),0.62);font-size:12.5px;font-weight:600;font-family:inherit;cursor:pointer;white-space:nowrap;letter-spacing:0.01em;transition:background 150ms,color 150ms}
.ac-isla-tab:hover{background:rgba(var(--ink),0.06);color:var(--tx)}
.ac-isla-tab.on{background:linear-gradient(135deg,#B8956A 0%,#E8D098 50%,#B8956A 100%);color:#0A1628;box-shadow:0 0 20px rgba(184,149,106,0.25)}
.ac-isla-tab .n{font-size:10.5px;font-weight:800;padding:2px 7px;border-radius:999px;background:rgba(var(--ink),0.1);font-variant-numeric:tabular-nums}
.ac-isla-tab.on .n{background:rgba(10,22,40,0.14)}
.ac-isla-ctl{display:flex;align-items:center;gap:6px;flex-shrink:0}
.ac-fila-vuelo:hover td{box-shadow:inset 0 0 0 999px rgba(127,127,127,0.12)}
.ac-info{position:relative;display:inline-flex;align-items:center;justify-content:center;width:14px;height:14px;margin-left:5px;border:1.2px solid;border-radius:50%;font-size:9px;font-weight:800;font-style:normal;text-transform:none;letter-spacing:0;cursor:help;vertical-align:middle}
.ac-chip{padding:7px 13px;font-size:12px;font-weight:700;border-radius:999px;border:1px solid rgba(var(--ink),0.12);background:rgba(var(--ink),0.04);color:rgba(var(--ink),0.65);cursor:pointer;font-family:inherit;display:inline-flex;align-items:center;gap:7px;transition:all 150ms;white-space:nowrap}
.ac-chip:hover{color:var(--tx);border-color:rgba(var(--ink),0.25)}
.ac-chip.on{background:var(--tx);color:var(--panel);border-color:transparent}
.ac-ag[data-theme="light"] .ac-chip.on{background:#0A1628;color:#fff}
.ac-chip .n{font-size:10.5px;padding:1px 6px;border-radius:999px;background:rgba(var(--ink),0.12)}
.ac-chip.on .n{background:rgba(255,255,255,0.18)}
.ac-tbl tr.ac-grp td{background:rgba(var(--ink),0.045);padding:9px 14px;font-size:12px;border-bottom:1px solid rgba(var(--ink),0.07)}
.ac-tbl tr.ac-grp:hover td{background:rgba(var(--ink),0.045)}
.ac-tbl tr.ac-grp td .code{font-family:"JetBrains Mono","SF Mono",monospace;font-weight:800;font-size:12.5px;letter-spacing:0.03em}
.ac-tbl tr.ac-grp td .sep{color:rgba(var(--ink),0.3);margin:0 8px}
.ac-tbl tr.ac-grp td{cursor:pointer;user-select:none}
.ac-tbl tr.ac-grp td .chev{display:inline-block;width:18px;color:rgba(var(--ink),0.45);font-size:10px;transition:transform 150ms}
.ac-tbl tr.ac-grp.cerrado td .chev{transform:rotate(-90deg)}
.ac-alerta{padding:12px 16px;border-radius:12px;display:flex;align-items:center;gap:12px;flex-wrap:wrap;background:linear-gradient(135deg,rgba(239,68,68,0.14),rgba(239,68,68,0.04));border:1.5px solid rgba(239,68,68,0.5);color:var(--red)}
.ac-tl{display:flex;flex-wrap:wrap;gap:4px 14px;font-size:11.5px;color:rgba(var(--ink),0.6);margin:0}
.ac-tl b{color:var(--tx);font-weight:600}
.ac-tl .d{color:rgba(var(--ink),0.42);font-size:10.5px;margin-left:3px}
.ac-ico{width:36px;height:36px;border-radius:12px;border:1px solid rgba(var(--ink),0.1);background:rgba(var(--ink),0.04);color:var(--tx);display:inline-flex;align-items:center;justify-content:center;cursor:pointer;font-size:15px;padding:0;transition:all 150ms;font-family:inherit}
.ac-ico:hover{border-color:rgba(184,149,106,0.45);background:rgba(184,149,106,0.1)}
.ac-mini{padding:5px 10px;font-size:11.5px;font-weight:700;border-radius:8px;border:1px solid rgba(var(--ink),0.12);background:rgba(var(--ink),0.04);color:rgba(var(--ink),0.75);cursor:pointer;font-family:inherit;transition:all 150ms}
.ac-mini:hover{border-color:rgba(184,149,106,0.45);color:var(--tx)}
.ac-mini.danger:hover{border-color:rgba(220,38,38,0.45);color:var(--red)}
.ac-agente-main{max-width:1200px;margin:0 auto;padding:28px 28px 70px}
.ac-tbl{width:100%;border-collapse:collapse;font-size:13px;white-space:nowrap}
.ac-tbl th{padding:11px 14px;text-align:left;font-size:10px;font-weight:700;color:rgba(var(--ink),0.42);text-transform:uppercase;letter-spacing:0.07em;border-bottom:1px solid rgba(var(--ink),0.07)}
.ac-tbl td{padding:12px 14px;border-bottom:1px solid rgba(var(--ink),0.05);vertical-align:middle}
.ac-tbl tbody tr:last-child td{border-bottom:none}
.ac-tbl tbody tr:hover td{background:rgba(var(--ink),0.025)}
@media(max-width:860px){
  .ac-isla{flex-wrap:wrap;margin:8px 8px 0;padding:8px 10px;border-radius:18px;top:6px;gap:6px}
  .ac-isla-side{flex:0 0 auto}.ac-isla-side.r{flex:1 1 auto}
  .ac-isla-tabs{order:3;flex-basis:100%;justify-content:flex-start;padding-top:6px;border-top:1px solid rgba(var(--ink),0.08);margin-top:2px}
  .ac-isla-tab{padding:8px 12px;font-size:12px}
  .ac-agente-main{padding:18px 12px 60px}
  .ac-stats-2{grid-template-columns:1fr!important}
  h2{font-size:20px!important}
  h3{font-size:13px!important}
  table{font-size:11.5px!important}
  table td,table th{padding:9px 8px!important;white-space:nowrap!important}
}
`;

// Courier pedido por Argencargo (03/10/2026): DHL, FEDEX_5000, FEDEX_6000, UPS_5000, UPS_6000.
// "FEDEX" y "UPS" sin divisor son vuelos viejos y equivalen a ÷6000.
// Desde el 11/11/2026 el pedido trae origen y servicio ("HK:UPS_SAV_5000"): lib/tarifas-agente parsePedido.
const carrierBase=(v)=>parsePedido(v)?.carrierNombre||null;
const carrierDiv=(v)=>parsePedido(v)?.div||null;
const carrierPedido=(v,t)=>{const p=parsePedido(v);if(!p)return v||"";const org=p.viejo?"":` · ${p.origen==="HK"?(t?.origin_HK||"Hong Kong"):(t?.origin_CN||"China Mainland")}`;return `${p.viejo?p.carrierNombre:p.servicio.nombre}${p.div?` (÷${p.div})`:""}${org}`;};

export default function AgentePortal(){
  const [session,setSession]=useState(null);
  const [loading,setLoading]=useState(true);
  const [lang,setLang]=useState("es");
  const [theme,setTheme]=useState("dark");
  const t=I18N[lang];
  useEffect(()=>{try{const th=localStorage.getItem("ac_agent_theme");if(th==="light"||th==="dark")setTheme(th);}catch(e){}},[]);
  useEffect(()=>{try{localStorage.setItem("ac_agent_theme",theme);}catch(e){}},[theme]);
  useEffect(()=>{const s=loadSession();if(s?.access_token){setSession(s);}setLoading(false);const savedLang=typeof window!=="undefined"?localStorage.getItem("ac_agent_lang"):null;if(savedLang==="zh"||savedLang==="es")setLang(savedLang);
    // Registrar service worker (PWA)
    if(typeof window!=="undefined"&&"serviceWorker"in navigator){navigator.serviceWorker.register("/sw-agente.js",{scope:"/agente"}).catch(()=>{});}
  },[]);
  useEffect(()=>{try{localStorage.setItem("ac_agent_lang",lang);}catch(e){}},[lang]);
  const wrap=(ch)=><div className="ac-ag" data-theme={theme}><style dangerouslySetInnerHTML={{__html:THEME_CSS}}/><ToastStack/><DialogHost/>{ch}</div>;
  if(loading)return wrap(<div style={{minHeight:"100vh",display:"flex",alignItems:"center",justifyContent:"center",color:"rgba(var(--ink),0.4)"}}>{t.loading_dots}</div>);
  if(!session)return wrap(<AuthScreen onLogin={setSession} lang={lang} setLang={setLang} t={t}/>);
  return wrap(<Dashboard session={session} onLogout={()=>{clearSession();setSession(null);}} lang={lang} setLang={setLang} t={t} theme={theme} setTheme={setTheme}/>);
}

function AuthScreen({onLogin,lang,setLang,t}){
  const [mode,setMode]=useState("login");
  const [email,setEmail]=useState("");const [pass,setPass]=useState("");const [fName,setFName]=useState("");const [lName,setLName]=useState("");
  const [err,setErr]=useState("");const [lo,setLo]=useState(false);
  const ensureSignup=async(token,userId)=>{
    // Si ya existe agent_signup, no crear duplicado
    const existing=await dq("agent_signups",{token,filters:`?auth_user_id=eq.${userId}&select=id&limit=1`});
    if(Array.isArray(existing)&&existing.length>0)return;
    await dq("agent_signups",{method:"POST",token,body:{auth_user_id:userId,email,first_name:fName||"",last_name:lName||"",language:lang,status:"pending"}});
    // Notification #7: notify admin about new agent signup
    try{const adm=await dq("profiles",{token,filters:"?role=eq.admin&select=id&limit=1"});const adminId=Array.isArray(adm)&&adm[0]?adm[0].id:null;if(adminId){await dq("notifications",{method:"POST",token,body:{user_id:adminId,portal:"admin",title:"Nueva solicitud de agente",body:`${fName||""} ${lName||""}`.trim(),link:null}});}}catch(e){console.error("notif error",e);}
  };
  const login=async()=>{if(!email||!pass){setErr(t.err_generic);return;}setLo(true);setErr("");
    const r=await ac("token?grant_type=password",{email,password:pass});
    if(r.access_token){const sess={access_token:r.access_token,refresh_token:r.refresh_token,user:r.user};saveSession(sess);onLogin(sess);}
    else setErr(r.error_description||r.msg||r.message||t.err_generic);
    setLo(false);};
  const signup=async()=>{if(!email||!pass||!fName){setErr(t.err_generic);return;}setLo(true);setErr("");
    // Importante: no mandar role inválido, el trigger castea a user_role enum (admin/agente/cliente). Default: cliente. Después al aprobar se cambia a agente.
    const r=await ac("signup",{email,password:pass,data:{first_name:fName,last_name:lName}});
    // Si error pero el mail ya existe → intentar login con esas credenciales
    const errMsg=(r.error_description||r.msg||r.message||r.error||"").toString().toLowerCase();
    if(errMsg.includes("already")||errMsg.includes("registered")||errMsg.includes("user already")){
      // Intentar login: si la pass es correcta, lo dejamos pasar y creamos el agent_signup
      const l=await ac("token?grant_type=password",{email,password:pass});
      if(l.access_token){
        await ensureSignup(l.access_token,l.user.id);
        const sess={access_token:l.access_token,refresh_token:l.refresh_token,user:l.user};saveSession(sess);onLogin(sess);
      } else {
        setErr("Ya existe una cuenta con ese email. Probá iniciar sesión o usar otro email.");
      }
      setLo(false);return;
    }
    if(r.access_token||r.user){
      const userId=r.user?.id;
      const token=r.access_token;
      if(token&&userId){await ensureSignup(token,userId);}
      // Intentar login inmediato (por si signup no devolvió token)
      const l=await ac("token?grant_type=password",{email,password:pass});
      if(l.access_token){
        if(!token)await ensureSignup(l.access_token,l.user.id);
        const sess={access_token:l.access_token,refresh_token:l.refresh_token,user:l.user};saveSession(sess);onLogin(sess);
      } else {
        // Email confirmation activado en Supabase
        setErr("Cuenta creada. Confirmá el email para poder ingresar (revisá tu casilla).");
      }
    } else {
      setErr(r.error_description||r.msg||r.message||t.err_generic);
    }
    setLo(false);};
  return <div style={{minHeight:"100vh",background:"var(--bg)",display:"flex",alignItems:"center",justifyContent:"center",padding:"2rem 1rem",fontFamily:"'Inter','Segoe UI','Helvetica Neue',Arial,sans-serif",position:"relative",overflow:"hidden"}}>
    <style dangerouslySetInnerHTML={{__html:AC_KEYFRAMES}}/>
    <div style={{position:"absolute",top:"-15%",right:"-8%",width:500,height:500,background:"radial-gradient(circle, rgba(184,149,106,0.14) 0%, transparent 70%)",pointerEvents:"none"}}/>
    <div style={{position:"absolute",bottom:"-15%",left:"-8%",width:540,height:540,background:"radial-gradient(circle, rgba(184,149,106,0.10) 0%, transparent 70%)",pointerEvents:"none"}}/>
    <div style={{maxWidth:420,width:"100%",position:"relative",zIndex:1,animation:"ac_fade_in 400ms ease-out"}}>
      <div style={{textAlign:"center",marginBottom:24}}>
        <img src={LOGO} alt="AC" className="ac-logo" style={{width:210,height:"auto",filter:"drop-shadow(0 4px 24px rgba(184,149,106,0.28))"}}/>
      </div>
      <div style={{textAlign:"center",marginBottom:18}}><LangToggle lang={lang} setLang={setLang}/></div>
      <div className="ac-login-card" style={{background:"rgba(10,22,40,0.72)",backdropFilter:"blur(28px)",borderRadius:16,padding:"2rem 1.75rem",border:"1px solid rgba(var(--ink),0.06)",boxShadow:"0 20px 50px rgba(0,0,0,0.4), inset 0 1px 0 rgba(var(--ink),0.028)",position:"relative",overflow:"hidden"}}>
        <div style={{position:"absolute",top:0,left:0,right:0,height:2,background:GOLD_GRADIENT,opacity:0.85}}/>
        <h2 style={{fontSize:22,fontWeight:700,color:"var(--tx)",margin:"0 0 6px",textAlign:"center"}}>{t.login_title}</h2>
        <p style={{fontSize:13,color:"rgba(var(--ink),0.4)",margin:"0 0 22px",textAlign:"center"}}>{t.login_subtitle}</p>
        {err&&<div style={{padding:"10px 14px",background:"rgba(255,80,80,0.12)",border:"1px solid rgba(255,80,80,0.25)",borderRadius:10,fontSize:13,color:"var(--red)",marginBottom:14}}>{err}</div>}
        {mode==="signup"&&<>
          <Inp label={t.first_name} value={fName} onChange={setFName} req/>
          <Inp label={t.last_name} value={lName} onChange={setLName}/>
        </>}
        <Inp label={t.email} type="email" value={email} onChange={setEmail} req/>
        <Inp label={t.password} type="password" value={pass} onChange={setPass} req/>
        <div style={{marginTop:8}}><Btn onClick={mode==="login"?login:signup} disabled={lo}>{lo?"...":(mode==="login"?t.login:t.signup)}</Btn></div>
        <p onClick={()=>{setMode(mode==="login"?"signup":"login");setErr("");}} style={{fontSize:12,color:"var(--gold)",textAlign:"center",margin:"14px 0 0",cursor:"pointer",fontWeight:600}}>{mode==="login"?t.to_signup:t.to_login}</p>
      </div>
    </div>
  </div>;
}

function Dashboard({session,onLogout,lang,setLang,t,theme,setTheme}){
  const token=session.access_token;
  const userId=session.user?.id;
  const [signup,setSignup]=useState(null);
  const [loading,setLoading]=useState(true);
  // El admin entra a este mismo panel para supervisar: tiene que ver TODO el deposito, no solo
  // lo que registro el (que es nada). Se usa un ref ademas del estado porque reloadAll() se
  // llama en el mismo tick en que se detecta el rol, antes de que el estado se aplique.
  const [esAdmin,setEsAdmin]=useState(false);
  const adminRef=useRef(false);
  const [packages,setPackages]=useState([]);
  const [flights,setFlights]=useState([]);
  const [flightOps,setFlightOps]=useState([]);
  const [account,setAccount]=useState([]);
  const [repackRequests,setRepackRequests]=useState([]);
  const [repackOpen,setRepackOpen]=useState(null); // operation_id activo en modal
  const [repackNo,setRepackNo]=useState(null); // id del pedido que el agente marca "no se puede"
  const [repackNoMotivo,setRepackNoMotivo]=useState("");
  const [claims,setClaims]=useState([]); // reclamos de depósito pendientes (deposit_claims)
  const [reenvios,setReenvios]=useState([]); // reenvíos a otro depósito pedidos por Argencargo (forward_requests)
  const [fwdAccion,setFwdAccion]=useState(null); // {id, tipo:"ok"|"no"}
  const [fwdTexto,setFwdTexto]=useState("");
  const [fwdCosto,setFwdCosto]=useState(""); // costo del envío local (USD): se descuenta de la CC del agente
  const [fwdFoto,setFwdFoto]=useState(null); // foto de la etiqueta del envío {file,url}: obligatoria al marcar Enviado (07/11/2026)
  const tomarFotoEtiqueta=(f)=>{if(!f||!f.type?.startsWith("image/"))return;setFwdFoto(prev=>{if(prev?.url)try{URL.revokeObjectURL(prev.url);}catch(_){}return {file:f,url:URL.createObjectURL(f)};});};
  usePegarFoto(fwdAccion?.tipo==="ok",tomarFotoEtiqueta);
  const limpiarFwd=()=>{setFwdAccion(null);setFwdTexto("");setFwdCosto("");setFwdFoto(prev=>{if(prev?.url)try{URL.revokeObjectURL(prev.url);}catch(_){}return null;});};
  const [claimReg,setClaimReg]=useState(null); // reclamo que se está registrando con "Llegó"
  const [showForm,setShowForm]=useState(false);
  const [editPkg,setEditPkg]=useState(null);
  const [flashMsg,setFlashMsg]=useState("");
  const [tab,setTab]=useState("deposit");
  // Tickets con Argencargo que esperan respuesta del agente (17/11/2026): número en la solapa. Y si se
  // entra desde el aviso (?tab=tickets), abre directo ahí.
  const [ticketsPend,setTicketsPend]=useState(0);const [ticketsAb,setTicketsAb]=useState(0);
  const ponerTickets=useCallback((pend,ab)=>{setTicketsPend(pend||0);setTicketsAb(ab||0);},[]);
  useEffect(()=>{if(!token)return;let vivo=true;
    try{if(new URLSearchParams(window.location.search).get("tab")==="tickets")setTab("tickets");}catch(e){}
    const contar=async()=>{try{const r=await fetch("/api/agente/tickets",{cache:"no-store"}).then(x=>x.json());if(vivo&&!r.error){setTicketsPend(r.pendientes||0);setTicketsAb(r.abiertos||0);}}catch(e){}};
    contar();const iv=setInterval(()=>{if(!document.hidden)contar();},120000);
    return()=>{vivo=false;clearInterval(iv);};
  },[token]);
  const [selFlight,setSelFlight]=useState(null);
  const [depositSearch,setDepositSearch]=useState("");
  const [showTutorial,setShowTutorial]=useState(false);
  const [tutorialDone,setTutorialDone]=useState(false);
  const [statsPeriod,setStatsPeriod]=useState("month");
  const [fase,setFase]=useState("listo"); // solapa de Vuelos
  const [flightSearch,setFlightSearch]=useState("");
  const [ayudaCol,setAyudaCol]=useState(null); // cartel de ayuda de una columna: {texto,x,y}
  const [anchoV,setAnchoV]=useState(1280);
  useEffect(()=>{const f=()=>setAnchoV(window.innerWidth);f();window.addEventListener("resize",f);return()=>window.removeEventListener("resize",f);},[]);
  const [soloSinFoto,setSoloSinFoto]=useState(false);
  const [soloSinFotoVuelo,setSoloSinFotoVuelo]=useState(false);
  const [grpCerrados,setGrpCerrados]=useState(()=>{try{return new Set(JSON.parse(localStorage.getItem("ac_agent_grp")||"[]"));}catch(e){return new Set();}});
  const toggleGrp=(k)=>setGrpCerrados(prev=>{const n=new Set(prev);if(n.has(k))n.delete(k);else n.add(k);try{localStorage.setItem("ac_agent_grp",JSON.stringify([...n]));}catch(e){}return n;});

  const reloadAll=async()=>{
    const [pk,fl,fo,acc,rp,cl,fw]=await Promise.all([
      dq("operation_packages",{token,filters:`?select=*,operations(operation_code,client_id,channel,status,created_by_agent_id,clients(client_code,first_name)),clients(client_code,first_name)${adminRef.current?"":`&registered_by_agent_id=eq.${userId}`}&order=created_at.desc&limit=${adminRef.current?1000:150}`}),
      dq("flights",{token,filters:"?select=*&order=created_at.desc"}),
      dq("flight_operations",{token,filters:"?select=*,operations(status,operation_code,eta)"}),
      dq("agent_account_movements",{token,filters:"?select=*&order=date.desc,created_at.desc"}),
      dq("repack_requests",{token,filters:"?status=eq.pending&select=*,operations(operation_code,clients(client_code,first_name))&order=requested_at.desc"}),
      dq("deposit_claims",{token,filters:"?status=eq.pendiente&select=id,tracking,tracking_norm,client_id,agent_id,origin,note,created_at,clients(client_code,first_name,last_name)&order=created_at.asc"}).catch(()=>[]),
      dq("forward_requests",{token,filters:"?status=eq.pendiente&select=*,clients(client_code,first_name)&order=created_at.asc"}).catch(()=>[])
    ]);
    setClaims(Array.isArray(cl)?cl:[]);
    setReenvios(Array.isArray(fw)?fw:[]);
    // El agente no ve los vuelos que Argencargo todavía está armando (12/11/2026): aparecen recién con la
    // factura presentada, listos para despachar. Mientras tanto sus bultos siguen figurando en el depósito.
    const flVis=(Array.isArray(fl)?fl:[]).filter(f=>!(f.status==="preparando"&&!f.invoice_presented_at));
    const idsVis=new Set(flVis.map(f=>f.id));
    setPackages(Array.isArray(pk)?pk:[]);setFlights(flVis);setFlightOps((Array.isArray(fo)?fo:[]).filter(x=>idsVis.has(x.flight_id)));setAccount(Array.isArray(acc)?acc:[]);setRepackRequests(Array.isArray(rp)?rp:[]);
  };

  useEffect(()=>{(async()=>{
    // Chequeo role + signup en paralelo para evitar flash de "pending"
    const [prof,sgn]=await Promise.all([
      dq("profiles",{token,filters:`?id=eq.${userId}&select=role&limit=1`}),
      dq("agent_signups",{token,filters:`?auth_user_id=eq.${userId}&select=*&limit=1`})
    ]);
    const role=Array.isArray(prof)&&prof[0]?prof[0].role:null;
    // Las cuentas de Kairo (app personal) no entran a ningún panel de Argencargo.
    if(role==="kairo"){clearSession();window.location.reload();return;}
    if(role==="admin"){
      // tutorial_completed:true — el signup sintético del admin no tiene ficha donde persistir
      // el tutorial, así que sin esto el overlay aparecía en CADA ingreso del admin.
      adminRef.current=true;setEsAdmin(true);
      setSignup({status:"approved",first_name:"Admin",email:session.user?.email,country:"Argentina",tutorial_completed:true});
      await reloadAll();
      setLoading(false);
      return;
    }
    const s=Array.isArray(sgn)&&sgn[0]?sgn[0]:null;
    setSignup(s);
    if(s?.status==="approved")await reloadAll();
    setLoading(false);
  })();},[token,userId]);

  const reloadPackages=reloadAll;
  // El agente avisa que el reempaque no es posible (11/10/2026): el pedido se cierra como cancelado
  // con su motivo, queda nota en la op y le llega aviso al admin.
  const repackImposible=async(r)=>{
    const motivo=repackNoMotivo.trim();
    const nota=`No es posible reempaquetar${motivo?`: ${motivo}`:""}`;
    await dq("repack_requests",{method:"PATCH",token,filters:`?id=eq.${r.id}`,body:{status:"cancelled",agent_notes:nota,completed_at:new Date().toISOString(),completed_by:userId}});
    try{
      await dq("op_communications",{method:"POST",token,body:{operation_id:r.operation_id,type:"note",direction:"in",content:`🔄 El agente avisó: ${nota}.`}});
      const adm=await dq("profiles",{token,filters:"?role=eq.admin&select=id&limit=1"});
      const adminId=Array.isArray(adm)&&adm[0]?adm[0].id:null;
      if(adminId)await dq("notifications",{method:"POST",token,body:{user_id:adminId,portal:"admin",title:`🔄 Reempaque no posible · ${r.operations?.operation_code||""}`,body:nota,link:null}});
    }catch(e){console.error("repack imposible",e);}
    setRepackNo(null);setRepackNoMotivo("");
    await reloadAll();flash(t.repack_imposible_done||"Avisamos que no se puede reempaquetar");
  };
  const origenAgente=/estados unidos|usa|united states/i.test(String(signup?.country||""))?"USA":"China";
  // Cada reclamo va a un agente (agent_id); los viejos sin agente los ve cualquiera de China.
  const misReclamos=claims.filter(c=>esAdmin||(c.agent_id?c.agent_id===userId:origenAgente==="China"));
  // Reenvío a otro depósito (15/10/2026): el agente avisa si lo mandó (con tracking) o si no se puede.
  // Al enviarse, los bultos salen de su depósito (reenviado_at) y le llega aviso al admin.
  // Desde el 03/11/2026 el "Enviado" exige tracking y costo del envío local (USD); el costo se descuenta
  // de la cuenta corriente del agente por trigger (cc_agente_reenvio). Si el grupo junta varios pedidos
  // en un mismo envío, el costo se reparte entre ellos según los bultos de cada uno.
  const responderGrupo=async(grupo,tipo)=>{
    let costos=grupo.map(()=>null);let etiqueta=null;
    if(tipo==="ok"){
      const trk=fwdTexto.trim();const total=Number(String(fwdCosto).replace(",","."));
      if(!trk){flash(t.fwd_need_tracking||"Cargá el tracking del envío");return;}
      if(!(total>0)){flash(t.fwd_need_cost||"Cargá el costo del envío");return;}
      if(!fwdFoto?.file){flash(t.fwd_need_label||"Adjuntá la foto de la etiqueta del envío");return;}
      const nb=grupo.map(x=>(x.package_ids||[]).length||1);const tot=nb.reduce((a,b)=>a+b,0);
      costos=nb.map(n=>Math.round(total*n/tot*100)/100);
      costos[0]=Math.round((costos[0]+(total-costos.reduce((a,b)=>a+b,0)))*100)/100;
      // La misma foto de etiqueta vale para todos los pedidos que van en el mismo envío.
      etiqueta=await uploadPackagePhoto(fwdFoto.file,token);
      if(!etiqueta){flash(t.upload_failed||"No se pudo subir la foto");return;}
    }
    for(let i=0;i<grupo.length;i++)await responderReenvio(grupo[i],tipo,true,costos[i],etiqueta);
    limpiarFwd();await reloadAll();flash(tipo==="ok"?t.fwd_done_ok:t.fwd_done_no);
  };
  const responderReenvio=async(r,tipo,enGrupo=false,costo=null,etiqueta=null)=>{
    const txt=fwdTexto.trim();const ahora=new Date().toISOString();
    const body=tipo==="ok"?{status:"enviado",tracking_envio:txt||null,costo_usd:costo>0?costo:null,etiqueta_url:etiqueta||null,resolved_at:ahora,resolved_by:userId}:{status:"no_se_puede",agent_notes:txt||null,resolved_at:ahora,resolved_by:userId};
    await dq("forward_requests",{method:"PATCH",token,filters:`?id=eq.${r.id}`,body});
    const ids=(r.package_ids||[]).filter(Boolean);
    if(tipo==="ok"&&ids.length)await dq("operation_packages",{method:"PATCH",token,filters:`?id=in.(${ids.join(",")})`,body:{reenviado_at:ahora,reenvio_id:r.id}});
    try{
      const cod=r.clients?.client_code||"";
      const texto=tipo==="ok"?`↪ El agente reenvió ${ids.length} bulto${ids.length!==1?"s":""}${cod?` de ${cod}`:""} a ${r.destino_nombre} (mark ${r.shipping_mark})${txt?` · tracking ${txt}`:""}${costo>0?` · costo USD ${Number(costo).toLocaleString("es-AR",{minimumFractionDigits:2,maximumFractionDigits:2})}`:""}.`:`↪ El agente avisó que no puede reenviar a ${r.destino_nombre}${txt?`: ${txt}`:""}.`;
      if(r.operation_id)await dq("op_communications",{method:"POST",token,body:{operation_id:r.operation_id,type:"note",direction:"in",content:texto}});
      const adm=await dq("profiles",{token,filters:"?role=eq.admin&select=id&limit=1"});
      const adminId=Array.isArray(adm)&&adm[0]?adm[0].id:null;
      if(adminId)await dq("notifications",{method:"POST",token,body:{user_id:adminId,portal:"admin",title:tipo==="ok"?`↪ Reenvío hecho · ${cod}`:`↪ Reenvío no posible · ${cod}`,body:texto,link:null}});
    }catch(e){console.error("reenvio aviso",e);}
    if(enGrupo)return;
    limpiarFwd();
    await reloadAll();flash(tipo==="ok"?t.fwd_done_ok:t.fwd_done_no);
  };
  const copiar=async(v)=>{try{await navigator.clipboard.writeText(v);flash(t.fwd_copied||"Copiado");}catch(e){}};
  const reclamoNoEncontrado=async(c)=>{
    setClaims(p=>p.filter(x=>x.id!==c.id));
    try{
      await dq("deposit_claims",{method:"PATCH",token,filters:`?id=eq.${c.id}`,body:{status:"no_encontrado",resolved_at:new Date().toISOString(),resolved_by:userId}});
      const adm=await dq("profiles",{token,filters:"?role=eq.admin&select=id&limit=1"});
      const adminId=Array.isArray(adm)&&adm[0]?adm[0].id:null;
      if(adminId)await dq("notifications",{method:"POST",token,body:{user_id:adminId,portal:"admin",title:"❓ El agente no encuentra un paquete reclamado",body:`${c.clients?.client_code||""} · Tracking: ${c.tracking}`,link:null}});
    }catch(e){console.error("reclamo",e);}
    flash(t.claim_marked_nf||"Avisamos que no lo encontrás");
  };
  const flash=(m)=>{setFlashMsg(m);setTimeout(()=>setFlashMsg(""),3000);const v=/error|fail/i.test(m)?"error":"success";toast(m,v);};
  // Balance: para anticipos/refunds usar amount_received_usd (lo que efectivamente recibió el agente).
  // amount_usd es el costo total para Argencargo (incluye comisión del giro), no debe afectar la CC del agente.
  const balance=account.reduce((s,m)=>{
    const isCredit=m.type==="anticipo"||m.type==="refund";
    const amt=isCredit&&m.amount_received_usd!=null?Number(m.amount_received_usd):Number(m.amount_usd||0);
    return s+(isCredit?amt:-amt);
  },0);
  const usdF=(v)=>`USD ${Number(v||0).toLocaleString("es-AR",{minimumFractionDigits:2,maximumFractionDigits:2})}`;

  if(loading)return <div style={{minHeight:"100vh",display:"flex",alignItems:"center",justifyContent:"center",background:"var(--bg)",color:"rgba(var(--ink),0.4)"}}>...</div>;

  if(!signup||signup.status==="pending"){
    return <SimpleShell lang={lang} setLang={setLang} t={t} onLogout={onLogout} token={token} theme={theme} setTheme={setTheme}>
      <div style={{maxWidth:600,margin:"3rem auto",background:"rgba(251,191,36,0.08)",border:"1.5px solid rgba(251,191,36,0.3)",borderRadius:16,padding:"2rem",textAlign:"center"}}>
        <p style={{fontSize:48,margin:"0 0 12px"}}>⏳</p>
        <h2 style={{fontSize:20,fontWeight:700,color:"var(--amber)",margin:"0 0 10px"}}>{t.pending_title}</h2>
        <p style={{fontSize:14,color:"rgba(var(--ink),0.5)",margin:0}}>{t.pending_msg}</p>
      </div>
    </SimpleShell>;
  }

  if(signup.status==="rejected"){
    return <SimpleShell lang={lang} setLang={setLang} t={t} onLogout={onLogout} token={token} theme={theme} setTheme={setTheme}>
      <div style={{maxWidth:600,margin:"3rem auto",background:"rgba(255,80,80,0.08)",border:"1.5px solid rgba(255,80,80,0.3)",borderRadius:16,padding:"2rem",textAlign:"center"}}>
        <p style={{fontSize:48,margin:"0 0 12px"}}>✕</p>
        <h2 style={{fontSize:20,fontWeight:700,color:"var(--red)",margin:"0 0 10px"}}>{t.rejected_title}</h2>
        <p style={{fontSize:14,color:"rgba(var(--ink),0.5)",margin:0}}>{t.rejected_msg}</p>
      </div>
    </SimpleShell>;
  }

  const stColors={preparando:"#fbbf24",listo:"#22c55e",despachado:"#60a5fa",transito:"#60a5fa",aduana:"#a78bfa",recibido:"#22c55e",extraviado:"#f87171"};
  // Fase del vuelo para el agente: preparando → listo (factura presentada) → en tránsito → en aduana (alguna
  // op arribó a Argentina) → recibido. Las 4 primeras son "vuelos activos"; recibido es histórico.
  const faseVuelo=(f)=>{
    if(f.extraviado_at)return "extraviado"; // lo extravió el courier: va al historial, no está en tránsito
    if(f.status==="recibido")return "recibido";
    if(f.status==="preparando")return f.invoice_presented_at?"listo":"preparando";
    const enAduana=flightOps.some(fo=>fo.flight_id===f.id&&["arribo_argentina","en_aduana"].includes(String(fo.operations?.status||"")));
    return enAduana?"aduana":"transito";
  };
  const faseLabel=(fase)=>fase==="listo"?t.flight_status_listo:fase==="transito"?t.flight_status_transito:fase==="aduana"?t.flight_status_aduana:t["flight_status_"+fase];

  // Computed: paquetes que estan FISICAMENTE en el deposito.
  // Se define por el ESTADO de la operacion, no por "no tener vuelo asignado": hay 101 bultos de
  // operaciones cerradas (entregadas hace meses, marítimas o viejas) que nunca tuvieron fila en
  // flight_operations, y con el criterio anterior aparecian como si estuvieran en el deposito.
  // OJO con el filter(Boolean): si una fila de flight_operations queda sin operation_id (paso con
  // FL-0052), ese null entra al Set y `has(null)` da true, con lo cual TODOS los bultos sin
  // operacion desaparecen del deposito.
  const EN_DEPOSITO=new Set(["pendiente","en_deposito_origen","en_preparacion"]);
  const flightOpIds=new Set(flightOps.map(fo=>fo.operation_id).filter(Boolean));
  const depositPkgsAll=packages.filter(p=>{
    if(p.reenviado_at)return false;                        // ya se reenvió a otro depósito
    if(!p.operation_id)return true;                       // suelto: el cliente todavia no armo la importacion
    // Los bultos de operaciones marítimas no son del agente aéreo (AC-0014 marítimo A aparecía acá).
    if(String(p.operations?.channel||"").includes("maritimo"))return false;
    if(flightOpIds.has(p.operation_id))return false;       // ya esta cargado en un vuelo
    return EN_DEPOSITO.has(String(p.operations?.status||""));
  });
  const depositPkgs=depositPkgsAll.filter(p=>{
    if(soloSinFoto&&p.photo_url)return false;
    if(!depositSearch)return true;
    const q=depositSearch.toLowerCase();
    const fields=[p.operations?.operation_code,p.operations?.clients?.client_code,p.clients?.client_code,p.national_tracking];
    if(fields.some(v=>(v||"").toLowerCase().includes(q)))return true;
    // También permitir buscar por trackings originales si fue un repack.
    if(Array.isArray(p.consolidated_from_trackings)&&p.consolidated_from_trackings.some(tr=>(tr||"").toLowerCase().includes(q)))return true;
    return false;
  });
  const depositTotalKg=depositPkgsAll.reduce((s,p)=>s+Number(p.gross_weight_kg||0),0).toLocaleString("es-AR",{minimumFractionDigits:2,maximumFractionDigits:2});
  const activeFlights=flights.filter(f=>(f.status==="preparando"||f.status==="despachado")&&!f.extraviado_at);
  const finVuelo=(f)=>f.received_at||f.extraviado_at||f.created_at;
  const historyFlights=flights.filter(f=>f.status==="recibido"||f.extraviado_at).sort((a,b)=>String(finVuelo(b)).localeCompare(String(finVuelo(a))));

  // Stats con filtro de período (week / month / year / all)
  const periodCutoff=()=>{const now=Date.now();const day=86400000;if(statsPeriod==="week")return new Date(now-7*day).toISOString();if(statsPeriod==="month")return new Date(now-30*day).toISOString();if(statsPeriod==="year")return new Date(now-365*day).toISOString();return null;};
  const cutoff=periodCutoff();
  const inPeriod=(dateStr)=>!cutoff||(dateStr&&new Date(dateStr).toISOString()>=cutoff);
  const periodPackages=packages.filter(p=>inPeriod(p.created_at));
  const periodFlights=flights.filter(f=>inPeriod(f.dispatched_at||f.updated_at||f.created_at));
  const periodHistory=periodFlights.filter(f=>f.status==="despachado"||f.status==="recibido");
  const statFlightsCompleted=periodHistory.length;
  const statTotalKg=periodFlights.filter(f=>f.total_weight_kg).reduce((s,f)=>s+Number(f.total_weight_kg||0),0);
  const statTotalUsd=periodFlights.filter(f=>f.total_cost_usd).reduce((s,f)=>s+Number(f.total_cost_usd||0),0);
  const statTotalPkgs=periodPackages.length;

  const fechaCorta=(d)=>d?new Date(d).toLocaleDateString("es-AR",{day:"2-digit",month:"2-digit",year:"2-digit"}):null;
  const diasEntre=(a,b)=>a&&b?Math.max(0,Math.round((new Date(b)-new Date(a))/86400000)):null;
  const subirFotoVuelo=async(f,file)=>{if(!file)return;const url=await uploadPackagePhoto(file,token);if(!url){toast(t.upload_failed,"error");return;}
    const r=await dq("rpc/set_flight_dispatch_photo",{method:"POST",token,body:{p_flight_id:f.id,p_url:url}});
    if(r===false||(r&&r.message)){toast(r?.message||t.upload_failed,"error");return;}
    setFlights(prev=>prev.map(x=>x.id===f.id?{...x,dispatch_photo_url:url}:x));toast(t.photo_ok||"Foto guardada","success");};
  // ETA del vuelo = la ETA más próxima de sus operaciones (igual que el admin)
  const etaVuelo=(f)=>flightOps.filter(fo=>fo.flight_id===f.id).map(fo=>fo.operations?.eta).filter(Boolean).sort()[0]||null;
  // Demora de pick-up: días entre el despacho (tracking) y el primer evento del courier; si todavía no pasó, los días que lleva esperando
  const demoraPickup=(f)=>{if(!f.dispatched_at)return null;const fin=f.carrier_pickup_at?new Date(f.carrier_pickup_at):new Date();const d=(fin-new Date(f.dispatched_at))/86400000;return {dias:Math.max(0,d),hecho:!!f.carrier_pickup_at};};
  const colorDemora=(d)=>d<2?"var(--green)":d<=3?"var(--amber)":"var(--red)";
  // Orden dentro de cada fase: primero los que todavía no tienen pick-up (más nuevos arriba), después por ETA más próxima
  const ordenarVuelos=(fs)=>[...fs].sort((a,b)=>{
    const pa=!!a.dispatched_at&&!a.carrier_pickup_at,pb=!!b.dispatched_at&&!b.carrier_pickup_at;
    if(pa!==pb)return pa?-1:1;
    const ea=etaVuelo(a),eb=etaVuelo(b);
    if(ea!==eb){if(!ea)return 1;if(!eb)return -1;return ea<eb?-1:1;}
    return String(b.flight_code||"").localeCompare(String(a.flight_code||""));
  });
  // Vuelos en tabla (15/11/2026, pedido de Bautista: "como los tengo yo en mi sección"). Para los vuelos ya
  // despachados (en tránsito, en aduana, recibidos), agrupados por courier. Muestra las tres fechas
  // (presentación de la factura → despacho del agente → pick-up del courier) y las tres demoras entre ellas.
  // "Listo para enviar" sigue en tarjetas, igual que todo en el teléfono.
  const diasEntreF=(a,b)=>a&&b?Math.max(0,(new Date(b)-new Date(a))/86400000):null;
  // Con un decimal, igual que el admin (15/11/2026): redondeado, 8,8 días se leía como 8.
  const demTxt=(d)=>d==null?"—":`${d.toFixed(1)} ${t.days_short}`;
  const fechaDM=(d)=>d?new Date(d).toLocaleDateString("es-AR",{day:"2-digit",month:"2-digit"}):"—";
  // Cada courier con su marca (15/11/2026): fondo de vidrio del color de la marca, casi opaco para que se
  // lea bien, y el logo grande de fondo. tinta = texto, suave = títulos, linea = divisores.
  const MARCAS=[
    // Vidrio oscuro (15/11/2026, tercera vuelta): el color de la marca queda de tinte y encima va una capa
    // negra translúcida, para que descanse la vista y el texto (siempre claro, en negrita) se lea bien.
    ["DHL",{logo:"dhl",fondo:"rgba(255,204,0,0.26)",agua:"#FFCC00",op:0.1}],
    ["FedEx",{logo:"fedex",fondo:"rgba(190,170,255,0.16)",agua:"#ffffff",op:0.04}],
    ["UPS",{logo:"ups",fondo:"rgba(150,96,52,0.32)",agua:"#FFB500",op:0.1}],
    ["otros",{logo:null,fondo:"rgba(255,255,255,0.05)",agua:null,op:0}],
  ].map(([n,m])=>[n,{...m,tinta:"#ffffff",suave:"rgba(255,255,255,0.86)",linea:"rgba(255,255,255,0.12)"}]);
  const courierDe=(f)=>{const c=String(f.international_carrier||"").toLowerCase();return c.includes("dhl")?"DHL":c.includes("fedex")?"FedEx":c.includes("ups")?"UPS":"otros";};
  // Lo que le falta subir a un vuelo despachado (lista de textos).
  const faltantesVuelo=(f)=>f.status!=="despachado"||f.extraviado_at?[]:[!f.dispatch_photo_url&&t.dispatch_photo,!f.commercial_invoice_path&&t.flight_invoice,f.cost_battery&&!(f.battery_photo_urls||[]).length&&t.proof_battery,f.cost_brand&&!(f.brand_photo_urls||[]).length&&t.proof_brand].filter(Boolean);
  const mostrarAyuda=(e,texto)=>{const r=e.currentTarget.getBoundingClientRect();setAyudaCol({texto,x:Math.min(Math.max(r.left+r.width/2-120,12),window.innerWidth-252),y:r.bottom+8});};
  const tablaVuelos=(fs,k)=>{
    const recib=k==="recibido";
    // Demoras y pendientes en pastilla oscura: se leen igual sobre amarillo, blanco o marrón.
    const pastilla=(txt,color)=><span style={{display:"inline-block",minWidth:44,padding:"3px 9px",borderRadius:999,background:"rgba(10,22,40,0.92)",border:`1px solid ${color}66`,color,fontSize:12,fontWeight:800,whiteSpace:"nowrap"}}>{txt}</span>;
    const colDem=(d)=>d<2?"#4ade80":d<=3?"#fbbf24":"#f87171";
    return MARCAS.map(([nombre,m])=>{
      const grupo=fs.filter(f=>courierDe(f)===nombre);
      if(!grupo.length)return null;
      const kg=grupo.reduce((a,f)=>a+Number(f.total_weight_kg||0),0),usd=grupo.reduce((a,f)=>a+Number(f.total_cost_usd||0),0);
      const L=m.logo?CARRIER_LOGOS[m.logo]:null;
      const th=(l,ayuda,lado)=><th style={{padding:"11px 6px",fontSize:11,fontWeight:800,letterSpacing:"0.04em",textTransform:"uppercase",color:m.tinta,textAlign:"center",whiteSpace:"normal",lineHeight:1.3,verticalAlign:"middle",borderBottom:`1px solid ${m.linea}`}}>{l}{ayuda&&<span className="ac-info" tabIndex={0} role="note" aria-label={ayuda} onMouseEnter={e=>mostrarAyuda(e,ayuda)} onFocus={e=>mostrarAyuda(e,ayuda)} onMouseLeave={()=>setAyudaCol(null)} onBlur={()=>setAyudaCol(null)} onClick={e=>{e.stopPropagation();mostrarAyuda(e,ayuda);}} style={{borderColor:m.suave,color:m.suave}}>i</span>}</th>;
      const td={padding:"11px 8px",fontSize:13,fontWeight:800,color:m.tinta,textAlign:"center",whiteSpace:"nowrap",borderBottom:`1px solid ${m.linea}`,fontFeatureSettings:'"tnum"'};
      return <div key={nombre} className="ac-noinv" style={{position:"relative",marginBottom:18,borderRadius:16,overflow:"hidden",background:`linear-gradient(rgba(5,10,20,0.74),rgba(5,10,20,0.74)),linear-gradient(135deg,rgba(255,255,255,0.07),rgba(255,255,255,0) 45%),${m.fondo}`,backdropFilter:"blur(18px) saturate(1.2)",WebkitBackdropFilter:"blur(18px) saturate(1.2)",border:"1px solid rgba(255,255,255,0.14)",boxShadow:"inset 0 1px 0 rgba(255,255,255,0.14),0 14px 34px rgba(0,0,0,0.3)"}}>
        {L&&<div aria-hidden="true" style={{position:"absolute",inset:0,display:"flex",alignItems:"center",justifyContent:"center",pointerEvents:"none",overflow:"hidden"}}>
          <svg viewBox={L.vb} preserveAspectRatio="xMidYMid meet" style={{width:m.logo==="ups"?"24%":"64%",maxHeight:"150%",opacity:m.op,color:"var(--tx)"}}><path d={L.d} fill={m.agua}/></svg>
        </div>}
        <div style={{position:"relative",display:"flex",alignItems:"center",gap:12,padding:"12px 16px",borderBottom:`1px solid ${m.linea}`}}>
          {m.logo?<span style={{display:"inline-flex",borderRadius:9,boxShadow:"0 2px 10px rgba(0,0,0,0.22)"}}><CarrierLogo k={m.logo} alto={34}/></span>:<span style={{fontSize:13,fontWeight:800,color:m.tinta}}>{t.courier_other}</span>}
          <span style={{fontSize:13,fontWeight:800,color:m.suave}}>{grupo.length}</span>
          <span style={{marginLeft:"auto",fontSize:12.5,fontWeight:800,color:m.tinta,fontFeatureSettings:'"tnum"'}}>{kg.toLocaleString("es-AR",{maximumFractionDigits:1})} kg · {usdF(usd)}</span>
        </div>
        <div style={{position:"relative",overflowX:"auto"}}>
          <table style={{width:"100%",minWidth:980,borderCollapse:"collapse",tableLayout:"fixed"}}>
            {/* Anchos fijos: las columnas quedan alineadas entre las tablas de los distintos couriers. */}
            <colgroup>{[10,11,6,8,10,9,9,8,8,8,7,6].map((w,i)=><col key={i} style={{width:`${w}%`}}/>)}</colgroup>
            <thead>
              <tr>{th(t.col_flight)}{th(t.col_tracking)}{th(t.col_pkgs)}{th(t.col_weight)}{th(t.col_cost)}{th(t.col_presented,t.col_presented_hint)}{th(t.col_dispatched,t.col_dispatched_hint)}{th(t.col_pickup,t.col_pickup_hint)}{th(t.col_d_dispatch,t.col_d_dispatch_hint)}{th(t.col_d_pickup,t.col_d_pickup_hint)}{th(t.col_d_total,t.col_d_total_hint)}{th(recib?t.col_received:t.col_eta,recib?t.col_received_hint:t.col_eta_hint)}</tr>
            </thead>
            <tbody>{grupo.map(f=>{
              const bultos=packages.filter(p2=>p2.flight_id===f.id).reduce((a,p2)=>a+Number(p2.quantity||1),0);
              const dDesp=diasEntreF(f.invoice_presented_at,f.dispatched_at);
              const pick=demoraPickup(f); // {dias, hecho}: si todavía no lo retiraron, corre hasta hoy
              const dTot=f.carrier_pickup_at?diasEntreF(f.invoice_presented_at,f.carrier_pickup_at):null;
              const falta=faltantesVuelo(f);
              const eta=etaVuelo(f);
              // Vuelo con algo sin subir: toda la fila con borde rojo y el aviso debajo del código.
              const c=falta.length?{...td,background:"rgba(239,68,68,0.22)"}:td;
              return <tr key={f.id} onClick={()=>setSelFlight(f.id)} className="ac-fila-vuelo" title={falta.length?`${t.missing_title}: ${falta.join(" · ")}`:undefined} style={{cursor:"pointer",...(falta.length?{outline:"2px solid #ef4444",outlineOffset:-2}:{})}}>
                <td style={{...c,fontSize:13.5,fontWeight:800,letterSpacing:"0.04em"}}>{f.flight_code}{falta.length>0&&<span style={{display:"block",marginTop:4,fontFamily:"inherit",letterSpacing:0}}><span style={{display:"inline-block",padding:"2px 8px",borderRadius:999,background:"#ef4444",color:"#fff",fontSize:10.5,fontWeight:800,fontFamily:"system-ui,sans-serif"}}>⚠ {t.missing_title} {falta.length}</span></span>}</td>
                <td style={{...c,fontWeight:800,letterSpacing:"0.02em",overflow:"hidden",textOverflow:"ellipsis"}} title={f.international_tracking||""}>{f.international_tracking||"—"}</td>
                <td style={c}>{bultos||"—"}</td>
                <td style={c}>{f.total_weight_kg?`${Number(f.total_weight_kg).toLocaleString("es-AR",{maximumFractionDigits:2})} kg`:"—"}</td>
                <td style={{...c,fontWeight:800}}>{f.total_cost_usd?usdF(f.total_cost_usd):"—"}</td>
                <td style={c}>{fechaDM(f.invoice_presented_at)}</td>
                <td style={c}>{fechaDM(f.dispatched_at)}</td>
                <td style={c}>{f.carrier_pickup_at?fechaDM(f.carrier_pickup_at):pastilla(t.pickup_pending,"#fbbf24")}</td>
                <td style={c}>{dDesp==null?"—":pastilla(demTxt(dDesp),colDem(dDesp))}</td>
                <td style={c}>{pick?pastilla(`${demTxt(pick.dias)}${pick.hecho?"":" ⏳"}`,colDem(pick.dias)):"—"}</td>
                <td style={c}>{dTot==null?"—":pastilla(demTxt(dTot),dTot<4?"#4ade80":dTot<=6?"#fbbf24":"#f87171")}</td>
                <td style={c}>{f.extraviado_at?pastilla(t.flight_status_extraviado,"#f87171"):recib?fechaDM(f.received_at):fechaDM(eta)}</td>
              </tr>;})}</tbody>
          </table>
        </div>
      </div>;
    });
  };
  const FlightCard=({f})=>{
    const fase=faseVuelo(f);const c=stColors[fase]||stColors[f.status];
    const isReady=fase==="listo",isWaiting=fase==="preparando",live=fase!=="recibido"&&fase!=="extraviado";
    const despachado=f.status!=="preparando";
    const faltaFoto=despachado&&f.status!=="recibido"&&!f.extraviado_at&&!f.dispatch_photo_url;
    const faltaFactura=despachado&&f.status!=="recibido"&&!f.extraviado_at&&!f.commercial_invoice_path;
    const dem=despachado?demoraPickup(f):null;
    const eta=despachado?etaVuelo(f):null;
    const Pill=({children,color,title,solid})=><span title={title} style={{fontSize:11,fontWeight:700,padding:"4px 10px",borderRadius:999,color:solid?"#0A1628":color,background:solid?color:`color-mix(in srgb, ${color} 14%, transparent)`,border:`1px solid ${solid?"transparent":`color-mix(in srgb, ${color} 45%, transparent)`}`,whiteSpace:"nowrap",display:"inline-flex",alignItems:"center",gap:6}}>{children}</span>;
    return <div onClick={()=>setSelFlight(f.id)} className="ac-hover-card ac-card" style={{cursor:"pointer",background:"rgba(var(--ink),0.028)",border:`1px solid ${faltaFoto||faltaFactura?"rgba(239,68,68,0.45)":isReady?"rgba(34,197,94,0.4)":"rgba(var(--ink),0.07)"}`,borderLeft:`3px solid ${c}`,borderRadius:14,padding:"14px 18px",display:"flex",alignItems:"center",gap:14,flexWrap:"wrap"}}>
      {f.dispatch_photo_url&&<a href={f.dispatch_photo_url} target="_blank" rel="noreferrer" onClick={e=>e.stopPropagation()} title={t.dispatch_photo} style={{flexShrink:0}}><img src={f.dispatch_photo_url} alt="" style={{width:56,height:56,objectFit:"cover",borderRadius:10,border:"1px solid rgba(var(--ink),0.15)",display:"block"}}/></a>}
      <div style={{flex:1,minWidth:240}}>
        <div style={{display:"flex",alignItems:"center",gap:10,flexWrap:"wrap",marginBottom:8}}>
          <span style={{fontSize:15,fontWeight:800,fontFamily:"'JetBrains Mono','SF Mono',monospace",letterSpacing:"0.04em"}}>{f.flight_code}</span>
          <span style={{fontSize:10,fontWeight:800,padding:"4px 10px",borderRadius:999,color:c,background:`${c}18`,border:`1px solid ${c}55`,textTransform:"uppercase",letterSpacing:"0.06em",display:"inline-flex",alignItems:"center",gap:6}}><span className={live?"ac-live-dot":""} style={{display:"inline-block",width:5,height:5,borderRadius:"50%",background:c}}/>{faseLabel(fase)}</span>
          {isWaiting&&<span style={{fontSize:11,fontWeight:700,color:"var(--amber)"}}>{t.waiting_invoice}</span>}
          {f.status==="preparando"&&f.requested_carrier&&<span style={{fontSize:11,fontWeight:700,color:"var(--blue)",padding:"2px 9px",borderRadius:999,background:"rgba(96,165,250,0.12)",border:"1px solid rgba(96,165,250,0.35)"}}>✈️ {t.requested_carrier||"Enviar por"}: {carrierPedido(f.requested_carrier,t)}</span>}
        </div>
        <div style={{display:"flex",alignItems:"center",gap:8,flexWrap:"wrap"}}>
          {f.invoice_presented_at?<Pill color="var(--gold)">📄 {t.tl_presented} · {fechaCorta(f.invoice_presented_at)}</Pill>:<span style={{fontSize:11.5,color:"rgba(var(--ink),0.5)"}}>{t.tl_created} {fechaCorta(f.created_at)}</span>}
          {dem&&<Pill color={colorDemora(dem.dias)} title={dem.hecho?`${t.tl_pickup} ${fechaCorta(f.carrier_pickup_at)}`:t.tl_pickup_pending}>🚚 {t.pickup_delay} · {dem.dias<1&&dem.hecho?"<1":Math.round(dem.dias)} {t.days_short}{!dem.hecho&&<span style={{fontWeight:600,opacity:0.85}}>· {t.pickup_waiting}</span>}</Pill>}
          {eta&&<Pill color="var(--blue)">🛬 {t.eta} · {fechaCorta(eta)}</Pill>}
          {fase==="recibido"&&f.received_at&&<Pill color="var(--green)">✓ {t.tl_received} · {fechaCorta(f.received_at)}</Pill>}
          {(f.international_carrier||f.international_tracking)&&<span style={{fontSize:11.5,color:"rgba(var(--ink),0.55)",fontFamily:"'JetBrains Mono',monospace"}}>{[f.international_carrier,f.international_tracking].filter(Boolean).join(" · ")}</span>}
        </div>
        {despachado&&(f.cost_battery||f.cost_brand)&&<div style={{display:"grid",gap:6,marginTop:10}}>
          {f.cost_battery&&<FotosPrueba flightId={f.id} tipo="bateria" urls={f.battery_photo_urls} falta onChange={u=>setFlights(prev=>prev.map(x=>x.id===f.id?{...x,battery_photo_urls:u}:x))} token={token} t={t}/>}
          {f.cost_brand&&<FotosPrueba flightId={f.id} tipo="marca" urls={f.brand_photo_urls} falta onChange={u=>setFlights(prev=>prev.map(x=>x.id===f.id?{...x,brand_photo_urls:u}:x))} token={token} t={t}/>}
        </div>}
        {faltaFoto&&<div onClick={e=>e.stopPropagation()} style={{marginTop:10,padding:"8px 12px",borderRadius:10,background:"rgba(239,68,68,0.1)",border:"1px solid rgba(239,68,68,0.4)",display:"flex",alignItems:"center",gap:10,flexWrap:"wrap"}}>
          <span style={{fontSize:12,fontWeight:700,color:"var(--red)",flex:1,minWidth:200}}>⚠ {t.photo_missing_alert}</span>
          <label style={{padding:"6px 12px",fontSize:12,fontWeight:800,borderRadius:8,background:"var(--red)",color:"#fff",cursor:"pointer"}}>📎 {t.attach}<input type="file" accept="image/*" style={{display:"none"}} onChange={e=>{subirFotoVuelo(f,e.target.files?.[0]);e.target.value="";}}/></label>
        </div>}
        {faltaFactura&&<div style={{marginTop:faltaFoto?6:10,padding:"8px 12px",borderRadius:10,background:"rgba(239,68,68,0.1)",border:"1px solid rgba(239,68,68,0.4)",display:"flex",alignItems:"center",gap:10,flexWrap:"wrap"}}>
          <span style={{fontSize:12,fontWeight:700,color:"var(--red)",flex:1,minWidth:200}}>⚠ {t.flight_invoice_missing_alert}</span>
        </div>}
      </div>
      <span style={{color:"var(--gold)",fontSize:12,fontWeight:700,whiteSpace:"nowrap"}}>{t.flight} →</span>
    </div>;};

  // Stats hero — paquetes hoy / total depósito / vuelos preparando / saldo CC
  const todayISO=hoyAR();
  const pkgsToday=packages.filter(p=>String(p.created_at||"").slice(0,10)===todayISO).length;
  const noPhotoCount=depositPkgsAll.filter(p=>!p.photo_url).length;
  const greeting=(()=>{const h=new Date().getHours();return h<12?(t.greet_morning||"Buen día"):h<19?(t.greet_afternoon||"Buenas tardes"):(t.greet_night||"Buenas noches");})();

  const tabsIsla=[
    {k:"deposit",l:t.tab_deposit,n:depositPkgsAll.length},
    {k:"active_flights",l:t.tab_active_flights,n:activeFlights.length},
    {k:"tickets",l:t.tab_tickets||"Tickets",n:ticketsAb},
    {k:"tarifas",l:t.tab_tarifas},
    {k:"stats",l:t.tab_stats},
    {k:"account",l:t.tab_account},
  ];
  const irA=(k)=>{setTab(k);setSelFlight(null);if(k!=="deposit")setShowForm(false);window.scrollTo({top:0,behavior:"smooth"});};
  return <SimpleShell lang={lang} setLang={setLang} t={t} onLogout={onLogout} token={token} theme={theme} setTheme={setTheme} tabs={tabsIsla} tab={tab} setTab={irA} onTutorial={()=>setShowTutorial(true)}>
    {/* Tutorial overlay — primera vez para agentes aprobados o cuando piden volver a verlo */}
    {(showTutorial||(signup&&signup.status==="approved"&&!signup.tutorial_completed&&!tutorialDone))&&<AgentTutorialOverlay signup={signup} token={token} lang={lang} onClose={()=>setShowTutorial(false)} onComplete={()=>{setTutorialDone(true);signup.tutorial_completed=true;}}/>}
    <PushNagBanner token={token} t={t}/>
    {/* Tickets de Argencargo sin responder: cartel fijo arriba en todas las solapas menos en la de Tickets. */}
    {ticketsPend>0&&tab!=="tickets"&&!esAdmin&&<button type="button" onClick={()=>irA("tickets")} style={{width:"100%",display:"flex",alignItems:"center",gap:12,padding:"12px 16px",marginBottom:16,borderRadius:12,border:"1px solid rgba(239,68,68,0.5)",background:"rgba(239,68,68,0.12)",color:"var(--tx)",fontSize:14,fontWeight:800,cursor:"pointer",fontFamily:"inherit",textAlign:"left"}}>
      <span style={{fontSize:18}}>🎫</span>
      <span style={{flex:1}}>{ticketsPend===1?t.tickets_aviso_1:(t.tickets_aviso_n||"").replace("{n}",ticketsPend)}</span>
      <span style={{color:"var(--red)",whiteSpace:"nowrap"}}>{t.tickets_ver} →</span>
    </button>}
    {repackOpen&&<RepackModal opId={repackOpen} request={repackRequests.find(r=>r.operation_id===repackOpen)} packages={packages.filter(p=>p.operation_id===repackOpen)} divisor={Number(signup?.volumetric_divisor)||5000} token={token} userId={userId} t={t} onClose={()=>setRepackOpen(null)} onDone={async()=>{setRepackOpen(null);await reloadAll();flash(t.repack_done||"Reempaque guardado");}}/>}
    {flashMsg&&<div style={{padding:"10px 14px",background:"rgba(34,197,94,0.08)",border:"1px solid rgba(34,197,94,0.22)",borderRadius:10,fontSize:13,color:"var(--green)",marginBottom:16,animation:"ac_fade_in 200ms",fontWeight:600}}>✓ {flashMsg}</div>}
    {/* TAB 1: Depósito — paquetes sin vuelo */}
    {tab==="deposit"&&<>
    {repackRequests.length>0&&<div style={{marginTop:16,display:"grid",gap:8}}>
      {repackRequests.map(r=><div key={r.id} className="ac-alerta">
        <div style={{flex:1,minWidth:220,display:"flex",alignItems:"center",gap:12}}>
          <span style={{fontSize:22}}>🔄</span>
          <div>
            <p style={{fontSize:14,fontWeight:800,color:"var(--tx)",margin:0}}>{t.repack_pending||"Reempaque pedido"} · <span style={{fontFamily:"monospace",color:"var(--red)"}}>{r.operations?.operation_code}</span></p>
            <p style={{fontSize:11.5,color:"rgba(var(--ink),0.7)",margin:"3px 0 0",lineHeight:1.5,whiteSpace:"pre-wrap"}}>{t.repack_current||"Peso actual"}: <strong>{Number(r.original_billable_kg||0).toLocaleString("es-AR",{minimumFractionDigits:2,maximumFractionDigits:2})} kg</strong> ({r.original_pkg_count} {t.bultos||"bultos"}){r.reason?`\n${r.reason}`:""}</p>
          </div>
        </div>
        <div style={{display:"flex",gap:8,flexWrap:"wrap"}}>
          <button onClick={()=>{setRepackNo(repackNo===r.id?null:r.id);setRepackNoMotivo("");}} style={{padding:"10px 16px",fontSize:13,fontWeight:700,borderRadius:10,border:"1px solid rgba(var(--ink),0.2)",background:"transparent",color:"rgba(var(--ink),0.75)",cursor:"pointer",fontFamily:"inherit"}}>✕ {t.repack_imposible||"No se puede"}</button>
          <button onClick={()=>setRepackOpen(r.operation_id)} style={{padding:"10px 18px",fontSize:13,fontWeight:800,borderRadius:10,border:"none",background:"var(--red)",color:"#fff",cursor:"pointer",fontFamily:"inherit"}}>🔄 {t.repack_open||"Reempaquetar"}</button>
        </div>
        {repackNo===r.id&&<div style={{flexBasis:"100%",display:"flex",gap:8,flexWrap:"wrap",alignItems:"center",paddingTop:10,marginTop:4,borderTop:"1px solid rgba(var(--ink),0.08)"}}>
          <input value={repackNoMotivo} onChange={e=>setRepackNoMotivo(e.target.value)} placeholder={t.repack_imposible_ph} aria-label={t.repack_imposible_q} autoFocus style={{flex:"1 1 260px",padding:"10px 12px",fontSize:13,borderRadius:10,border:"1px solid rgba(var(--ink),0.15)",background:"rgba(var(--ink),0.05)",color:"var(--tx)",outline:"none",fontFamily:"inherit"}}/>
          <button onClick={()=>repackImposible(r)} style={{padding:"10px 16px",fontSize:13,fontWeight:800,borderRadius:10,border:"1px solid rgba(var(--ink),0.25)",background:"rgba(var(--ink),0.08)",color:"var(--tx)",cursor:"pointer",fontFamily:"inherit"}}>{t.repack_imposible_send||"Avisar que no se puede"}</button>
        </div>}
      </div>)}
    </div>}
    {/* Bultos a enviar a otro depósito (15/10/2026). Los pedidos con la misma dirección y el mismo
        shipping mark van juntos: se mandan en el mismo envío. */}
    {/* Dos bloques (03/11/2026): a otro depósito en China y DDP Miami; mismo flujo (tracking + costo + Enviado). */}
    {[["china",reenvios.filter(r=>r.destino_tipo!=="miami")],["miami",reenvios.filter(r=>r.destino_tipo==="miami")]].map(([tipoDest,reenviosT])=>reenviosT.length>0&&(()=>{
      const esMiami=tipoDest==="miami";
      const grupos={};reenviosT.forEach(r=>{const k=`${String(r.destino_datos||r.destino_nombre||"").trim()}|${String(r.shipping_mark||"").trim()}`;(grupos[k]=grupos[k]||[]).push(r);});
      const lista=Object.values(grupos);
      const lbl={fontSize:9.5,fontWeight:800,color:"rgba(var(--ink),0.5)",textTransform:"uppercase",letterSpacing:"0.08em",margin:"0 0 3px"};
      const btnS={padding:"3px 9px",fontSize:11,fontWeight:700,borderRadius:7,border:"1px solid rgba(var(--ink),0.18)",background:"transparent",color:"rgba(var(--ink),0.75)",cursor:"pointer",fontFamily:"inherit"};
      return <div key={tipoDest} style={{marginTop:12,borderRadius:14,border:`1.5px solid ${esMiami?"rgba(251,191,36,0.5)":"rgba(96,165,250,0.5)"}`,background:esMiami?"rgba(251,191,36,0.06)":"rgba(96,165,250,0.07)",overflow:"hidden"}}>
        <div style={{padding:"10px 14px",borderBottom:`1px solid ${esMiami?"rgba(251,191,36,0.3)":"rgba(96,165,250,0.25)"}`}}>
          <p style={{fontSize:14,fontWeight:800,color:"var(--tx)",margin:0}}>{esMiami?"✈":"↪"} {esMiami?(t.fwd_title_miami||"Paquetes a enviar a Miami (DDP)"):t.fwd_title} <span style={{color:esMiami?"#fbbf24":"#60a5fa"}}>· {reenviosT.reduce((a2,r)=>a2+(r.package_ids||[]).length,0)}</span></p>
          <p style={{fontSize:11.5,color:"rgba(var(--ink),0.65)",margin:"2px 0 6px"}}>{esMiami?(t.fwd_sub_miami||t.fwd_sub):t.fwd_sub}</p>
          <p style={{fontSize:11.5,fontWeight:700,color:"var(--amber)",margin:0,padding:"5px 9px",borderRadius:8,background:"rgba(251,191,36,0.1)",border:"1px solid rgba(251,191,36,0.35)",display:"inline-block"}}>⚠ {t.fwd_check}</p>
        </div>
        {lista.map((grupo,i)=>{const r=grupo[0];const ids=grupo.flatMap(x=>x.package_ids||[]);const pk=packages.filter(p=>ids.includes(p.id));const acc=fwdAccion?.id===r.id?fwdAccion.tipo:null;const notas=[...new Set(grupo.map(x=>x.note).filter(Boolean))];return <div key={r.id} style={{padding:"10px 14px",borderTop:i?"1px solid rgba(var(--ink),0.08)":"none",display:"flex",gap:14,flexWrap:"wrap",alignItems:"flex-start"}}>
          <div style={{flex:"1 1 220px",minWidth:0}}>
            <p style={lbl}>{t.fwd_mark}</p>
            <div style={{display:"flex",alignItems:"center",gap:8,flexWrap:"wrap"}}>
              <span style={{fontSize:16,fontWeight:900,fontFamily:"'JetBrains Mono',monospace",color:"var(--tx)",wordBreak:"break-all"}}>{r.shipping_mark}</span>
              <button onClick={()=>copiar(r.shipping_mark)} style={btnS}>{t.fwd_copy}</button>
            </div>
            <p style={{...lbl,margin:"8px 0 3px"}}>{t.fwd_pkgs} · {ids.length}</p>
            {pk.map(p=><p key={p.id} style={{margin:0,fontSize:12,fontFamily:"'JetBrains Mono',monospace",color:"rgba(var(--ink),0.8)"}}>{String(p.national_tracking||"—").split(/[\s,;|]+/)[0]} · {p.length_cm&&p.width_cm&&p.height_cm?`${p.length_cm}×${p.width_cm}×${p.height_cm}`:"—"}{Number(p.gross_weight_kg)>0?` · ${p.gross_weight_kg} kg`:""}</p>)}
          </div>
          <div style={{flex:"1.4 1 260px",minWidth:0}}>
            <p style={lbl}>{t.fwd_dest}</p>
            <p style={{margin:0,fontSize:12.5,color:"var(--tx)",whiteSpace:"pre-wrap",lineHeight:1.45}}>{r.destino_datos||r.destino_nombre}</p>
            <button onClick={()=>copiar(String(r.destino_datos||r.destino_nombre||"").trim())} style={{...btnS,marginTop:5}}>{t.fwd_copy}</button>
            {notas.map((n,k)=><p key={k} style={{margin:"6px 0 0",fontSize:12,color:"var(--amber)"}}><b>{t.fwd_note}:</b> {n}</p>)}
          </div>
          <div style={{flex:"0 0 auto",display:"flex",gap:6,alignItems:"center",alignSelf:"center"}}>
            {acc?<>
              <input autoFocus value={fwdTexto} onChange={e=>setFwdTexto(e.target.value)} placeholder={t.fwd_tracking_ph} style={{width:190,padding:"8px 10px",fontSize:13,borderRadius:9,border:"1px solid rgba(var(--ink),0.18)",background:"rgba(var(--ink),0.04)",color:"var(--tx)",outline:"none",fontFamily:"inherit"}}/>
              <input value={fwdCosto} onChange={e=>setFwdCosto(e.target.value)} inputMode="decimal" placeholder={t.fwd_cost_ph} style={{width:125,padding:"8px 10px",fontSize:13,borderRadius:9,border:"1px solid rgba(var(--ink),0.18)",background:"rgba(var(--ink),0.04)",color:"var(--tx)",outline:"none",fontFamily:"inherit"}}/>
              {fwdFoto?<span style={{position:"relative",display:"inline-flex",flexShrink:0}} title={t.fwd_label}><img src={fwdFoto.url} alt="" style={{width:38,height:38,objectFit:"cover",borderRadius:9,border:`1.5px solid ${GOLD_DEEP}`,display:"block"}}/><button type="button" onClick={()=>setFwdFoto(prev=>{if(prev?.url)try{URL.revokeObjectURL(prev.url);}catch(_){}return null;})} style={{position:"absolute",top:-6,right:-6,width:18,height:18,borderRadius:99,border:"none",background:"var(--red)",color:"#fff",fontSize:10,fontWeight:900,cursor:"pointer",lineHeight:"18px",padding:0}}>✕</button></span>
              :<label title={t.fwd_label_hint} style={{display:"inline-flex",flexDirection:"column",alignItems:"center",justifyContent:"center",gap:1,padding:"5px 10px",minHeight:36,borderRadius:9,border:"1.5px dashed rgba(var(--ink),0.3)",background:"rgba(var(--ink),0.03)",color:"var(--tx)",cursor:"pointer",fontFamily:"inherit",flexShrink:0}}><span style={{fontSize:12,fontWeight:800,whiteSpace:"nowrap"}}>📎 {t.fwd_label}</span><span style={{fontSize:10,color:"rgba(var(--ink),0.5)",whiteSpace:"nowrap"}}>{t.fwd_label_hint}</span><input type="file" accept="image/*" style={{display:"none"}} onChange={e=>{tomarFotoEtiqueta(e.target.files?.[0]);e.target.value="";}}/></label>}
              <button onClick={limpiarFwd} style={{...btnS,padding:"8px 10px"}}>✕</button>
              <button onClick={()=>responderGrupo(grupo,"ok")} style={{padding:"8px 14px",fontSize:12.5,fontWeight:800,borderRadius:9,border:`1px solid ${GOLD_DEEP}`,background:GOLD_GRADIENT,color:"#0A1628",cursor:"pointer",fontFamily:"inherit"}}>{t.fwd_confirm}</button>
            </>:<button onClick={()=>{setFwdAccion({id:r.id,tipo:"ok"});setFwdTexto("");}} style={{padding:"8px 16px",fontSize:12.5,fontWeight:800,borderRadius:9,border:`1px solid ${GOLD_DEEP}`,background:GOLD_GRADIENT,color:"#0A1628",cursor:"pointer",fontFamily:"inherit"}}>✓ {t.fwd_sent}</button>}
          </div>
        </div>;})}
      </div>;
    })())}
    {/* Reclamos de depósito (09/10/2026): paquetes que el cliente dice que llegaron y no están registrados. */}
    {misReclamos.length>0&&<div style={{marginTop:12,borderRadius:14,border:"1.5px solid rgba(251,191,36,0.45)",background:"rgba(251,191,36,0.07)",overflow:"hidden"}}>
      <div style={{display:"flex",alignItems:"center",gap:12,padding:"12px 16px",borderBottom:"1px solid rgba(251,191,36,0.25)"}}>
        <span style={{fontSize:22}}>📦</span>
        <div style={{flex:1,minWidth:0}}>
          <p style={{fontSize:14,fontWeight:800,color:"var(--tx)",margin:0}}>{t.claim_title||"Paquetes reclamados por Argencargo"} <span style={{color:"var(--amber)"}}>· {misReclamos.length}</span></p>
          <p style={{fontSize:11.5,color:"rgba(var(--ink),0.65)",margin:"2px 0 0"}}>{t.claim_sub}</p>
        </div>
      </div>
      {misReclamos.map((c,i)=>{const dias=Math.floor((Date.now()-new Date(c.created_at).getTime())/864e5);return <div key={c.id} style={{display:"flex",alignItems:"center",gap:12,flexWrap:"wrap",padding:"11px 16px",borderTop:i?"1px solid rgba(var(--ink),0.07)":"none"}}>
        <div style={{flex:"1 1 260px",minWidth:0}}>
          <p style={{margin:0,fontSize:15,fontWeight:800,fontFamily:"monospace",color:"var(--tx)",wordBreak:"break-all"}}>{c.tracking}</p>
          <p style={{margin:"3px 0 0",fontSize:12,color:"rgba(var(--ink),0.6)"}}><span style={{fontFamily:"monospace",fontWeight:800,color:"var(--gold)"}}>{c.clients?.client_code||"—"}</span>{c.clients?.first_name?` · ${c.clients.first_name}`:""} · <span style={{color:dias>=3?"var(--red)":"inherit",fontWeight:dias>=3?800:400}}>{dias<1?(t.claim_today||"hoy"):`${dias} ${t.claim_days||"días"}`}</span>{c.note?<span style={{display:"block",marginTop:2,color:"rgba(var(--ink),0.75)"}}>{String(c.note).startsWith("Reclamado por el cliente desde el portal")?(t.claim_from_portal||"Reclamado por el cliente desde el portal")+String(c.note).slice("Reclamado por el cliente desde el portal".length):c.note}</span>:null}</p>
        </div>
        <button onClick={()=>{setClaimReg(c);setShowForm(true);window.scrollTo({top:0,behavior:"smooth"});}} style={{padding:"9px 18px",fontSize:13,fontWeight:800,borderRadius:10,border:`1px solid ${GOLD_DEEP}`,background:GOLD_GRADIENT,color:"#0A1628",cursor:"pointer",fontFamily:"inherit",boxShadow:GOLD_GLOW}}>✓ {t.claim_arrived||"Llegó"}</button>
      </div>;})}
    </div>}
    {noPhotoCount>0&&!soloSinFoto&&<div className="ac-alerta" style={{marginTop:12}}>
      <span style={{fontSize:16}}>📷</span>
      <span style={{flex:1,fontSize:13,fontWeight:700}}>{noPhotoCount} {noPhotoCount===1?(t.pkg_no_photo_singular||"paquete sin foto"):(t.pkg_no_photo_plural||"paquetes sin foto")}</span>
      <button onClick={()=>{setSoloSinFoto(true);setDepositSearch("");}} style={{padding:"6px 12px",fontSize:12,fontWeight:800,borderRadius:8,border:"none",background:"var(--red)",color:"#fff",cursor:"pointer",fontFamily:"inherit"}}>{t.review||"Revisar"} →</button>
    </div>}
      {esAdmin&&<div style={{padding:"9px 14px",background:"rgba(184,149,106,0.1)",border:"1px solid rgba(184,149,106,0.35)",borderRadius:9,margin:"12px 0 0",fontSize:12,color:"var(--gold)",fontWeight:600}}>
        {t.supervision_msg}
      </div>}
      {showForm&&<NewPackageForm key={claimReg?.id||"nuevo"} token={token} lang={lang} t={t} agentId={userId} origin={origenAgente} claim={claimReg} claims={misReclamos} onCancel={()=>{setShowForm(false);setClaimReg(null);}} onSaved={()=>{const eraReclamo=!!claimReg;setShowForm(false);setClaimReg(null);reloadPackages();flash(eraReclamo?(t.claim_registered||"Paquete reclamado registrado"):t.success);}}/>}
      <div className="ac-card" style={{background:"rgba(var(--ink),0.028)",borderRadius:16,border:"1px solid rgba(var(--ink),0.07)",overflow:"hidden",marginTop:12}}>
        <div style={{padding:"12px 16px",borderBottom:"1px solid rgba(var(--ink),0.07)",display:"flex",alignItems:"center",gap:12,flexWrap:"wrap"}}>
          <h3 style={{fontSize:15,fontWeight:800,margin:0,letterSpacing:"-0.01em",whiteSpace:"nowrap"}}>{t.tab_deposit} <span style={{color:"rgba(var(--ink),0.45)",fontWeight:600}}>· {depositPkgs.length}{(depositSearch||soloSinFoto)?` / ${depositPkgsAll.length}`:""} · {depositTotalKg} kg</span></h3>
          {soloSinFoto&&<button className="ac-chip on" onClick={()=>setSoloSinFoto(false)} title={t.clear_filter}>📷 {t.filter_no_photo}<span className="n">{noPhotoCount}</span> ✕</button>}
          <div style={{position:"relative",flex:"1 1 200px",maxWidth:340,marginLeft:"auto"}}>
            <span style={{position:"absolute",left:12,top:"50%",transform:"translateY(-50%)",fontSize:13,opacity:0.5,pointerEvents:"none"}}>⌕</span>
            <input value={depositSearch} onChange={e=>setDepositSearch(e.target.value)} placeholder={t.search_deposit} style={{width:"100%",padding:"9px 12px 9px 30px",fontSize:13,boxSizing:"border-box",border:"1px solid rgba(var(--ink),0.12)",borderRadius:10,background:"rgba(var(--ink),0.04)",color:"var(--tx)",outline:"none",fontFamily:"inherit"}} onFocus={e=>{e.target.style.borderColor=GOLD;}} onBlur={e=>{e.target.style.borderColor="rgba(var(--ink),0.12)";}}/>
          </div>
          {!showForm&&<button onClick={()=>setShowForm(true)} style={{padding:"9px 16px",fontSize:13,fontWeight:800,borderRadius:10,border:`1px solid ${GOLD_DEEP}`,background:GOLD_GRADIENT,color:"#0A1628",cursor:"pointer",fontFamily:"inherit",boxShadow:GOLD_GLOW,whiteSpace:"nowrap"}}>+ {t.register_pkg}</button>}
        </div>
        {depositPkgs.length===0?<p style={{padding:"2.5rem",textAlign:"center",color:"rgba(var(--ink),0.4)",margin:0}}>{t.no_pkgs}</p>:
        <div style={{overflowX:"auto",WebkitOverflowScrolling:"touch"}}>
        <table className="ac-tbl" style={{minWidth:960}}>
          <thead><tr>
            {[t.tracking,t.col_dims,t.weight_gross_short||"Bruto",t.col_fact5,t.col_fact6,t.photo,t.col_received,""].map((h,k)=><th key={k} style={k>=2&&k<=4?{textAlign:"right"}:undefined}>{h}</th>)}
          </tr></thead>
          <tbody>{(()=>{
            const kg=(v)=>v?`${v.toLocaleString("es-AR",{minimumFractionDigits:2,maximumFractionDigits:2})}`:"—";
            const pesosDe=(p)=>{const q=Number(p.quantity||1),gw=Number(p.gross_weight_kg||0)*q,l=Number(p.length_cm||0),w=Number(p.width_cm||0),h=Number(p.height_cm||0);const cbm=l&&w&&h?l*w*h*q:0;return {q,l,w,h,bruto:gw,f5:Math.max(gw,cbm/5000),f6:Math.max(gw,cbm/6000)};};
            const filaDeposito=(p)=>{
              const x=pesosDe(p);const cli=p.clients?.client_code||p.operations?.clients?.client_code||"";
              return <tr key={p.id}>
              <td style={{fontFamily:"'JetBrains Mono',monospace",fontSize:12,color:"rgba(var(--ink),0.7)",maxWidth:300}}>
                {(()=>{
                  // Bulto reembalado: el tracking junta los de todos los originales ("A + B + C…") y
                  // hacía la fila larguísima (11/10/2026). Se muestran 2 y "+N", la lista entera al pasar el mouse.
                  const lista=String(p.national_tracking||"").split(" + ").map(t=>t.trim()).filter(Boolean);
                  if(lista.length<=1)return <>{p.national_tracking||"—"}{x.q>1&&<span style={{color:"rgba(var(--ink),0.45)",marginLeft:6}}>×{x.q}</span>}</>;
                  return <span title={lista.join("\n")} style={{display:"inline-flex",alignItems:"center",gap:4,flexWrap:"wrap"}}>
                    <span style={{fontSize:10,fontWeight:800,padding:"1px 6px",borderRadius:4,background:"rgba(184,149,106,0.15)",color:"var(--gold)",fontFamily:"inherit"}}>🔄 {lista.length}</span>
                    {lista.slice(0,2).map((tr,k)=><span key={k}>{tr}</span>)}
                    <span style={{color:"rgba(var(--ink),0.45)"}}>+{lista.length-2}</span>
                    {x.q>1&&<span style={{color:"rgba(var(--ink),0.45)"}}>×{x.q}</span>}
                  </span>;
                })()}
                {Array.isArray(p.consolidated_from_trackings)&&p.consolidated_from_trackings.length>0&&!String(p.national_tracking||"").includes(" + ")&&<div style={{marginTop:4,display:"flex",flexWrap:"wrap",gap:3}} title={p.consolidated_from_trackings.join(", ")}>
                  {p.consolidated_from_trackings.slice(0,3).map((tr,k)=><span key={k} style={{fontSize:9.5,padding:"1px 5px",borderRadius:3,background:"rgba(96,165,250,0.12)",color:"var(--blue)"}}>{tr}</span>)}
                  {p.consolidated_from_trackings.length>3&&<span style={{fontSize:9.5,padding:"1px 5px",borderRadius:3,background:"rgba(var(--ink),0.06)",color:"rgba(var(--ink),0.5)"}}>+{p.consolidated_from_trackings.length-3}</span>}
                </div>}
              </td>
              <td style={{color:"rgba(var(--ink),0.6)",fontVariantNumeric:"tabular-nums"}}>{x.l&&x.w&&x.h?`${x.l} × ${x.w} × ${x.h} cm`:"—"}</td>
              <td style={{textAlign:"right",fontVariantNumeric:"tabular-nums",color:"rgba(var(--ink),0.75)"}}>{kg(x.bruto)}</td>
              <td style={{textAlign:"right",fontVariantNumeric:"tabular-nums",fontWeight:800,color:x.f5>x.bruto?"#fb923c":"var(--gold)"}}>{kg(x.f5)}</td>
              <td style={{textAlign:"right",fontVariantNumeric:"tabular-nums",fontWeight:700,color:x.f6>x.bruto?"#fb923c":"rgba(var(--ink),0.7)"}}>{kg(x.f6)}</td>
              <td><PackagePhotoCell pkg={p} token={token} t={t} onUpdated={reloadAll}/></td>
              <td style={{color:"rgba(var(--ink),0.45)",fontSize:11.5}}>{new Date(p.created_at).toLocaleString("es-AR",{day:"2-digit",month:"short",hour:"2-digit",minute:"2-digit"})}</td>
              <td style={{textAlign:"right"}}>
                <button onClick={()=>setEditPkg(p)} className="ac-mini" style={{marginRight:6}}>✎ {t.edit}</button>
                <button onClick={async()=>{if(!await confirmDialog(`${t.confirm_delete_pkg} ${p.operations?.operation_code||cli||""}?`,{confirmText:t.sure_delete}))return;await dq("operation_packages",{method:"DELETE",token,filters:`?id=eq.${p.id}`});reloadAll();flash(t.delete_success);}} className="ac-mini danger">✕</button>
              </td>
            </tr>;};
            const keyDe=(p)=>p.operations?.operation_code||`dep:${p.clients?.client_code||"—"}`;
            const grupos=[];const idx={};
            for(const p of depositPkgs){const k=keyDe(p);if(idx[k]===undefined){idx[k]=grupos.length;grupos.push({k,op:p.operations?.operation_code||null,cli:p.clients?.client_code||p.operations?.clients?.client_code||"",nombre:p.clients?.first_name||p.operations?.clients?.first_name||"",rows:[]});}grupos[idx[k]].rows.push(p);}
            const out=[];
            for(const g of grupos){
              const f5=g.rows.reduce((a,p)=>a+pesosDe(p).f5,0);const cerrado=grpCerrados.has(g.k);
              const repack=g.op&&repackRequests.some(r=>r.operations?.operation_code===g.op);
              out.push(<tr key={"g"+g.k} className={`ac-grp${cerrado?" cerrado":""}`} onClick={()=>toggleGrp(g.k)}><td colSpan={8}>
                <span className="chev">▼</span>
                <span style={{fontWeight:800,fontSize:13}}>{g.cli||"—"}</span>{g.nombre&&<span style={{color:"rgba(var(--ink),0.5)"}}> {g.nombre}</span>}
                <span className="sep">·</span><span className="code" style={{color:g.op?"var(--tx)":"var(--amber)"}}>{g.op||(t.in_deposit||"Depósito")}</span>
                <span className="sep">·</span><span style={{color:"rgba(var(--ink),0.6)"}}>{g.rows.length} {t.bultos||"bultos"}</span>
                <span className="sep">·</span><span style={{color:"var(--gold)",fontWeight:800,fontVariantNumeric:"tabular-nums"}}>{f5.toLocaleString("es-AR",{minimumFractionDigits:2,maximumFractionDigits:2})} kg</span>
                {repack&&<span style={{marginLeft:10,fontSize:10.5,fontWeight:800,padding:"2px 8px",borderRadius:999,background:"rgba(239,68,68,0.14)",color:"var(--red)",border:"1px solid rgba(239,68,68,0.4)"}}>🔄 {t.repack_pending||"Reempaque pedido"}</span>}
              </td></tr>);
              if(!cerrado)for(const p of g.rows)out.push(filaDeposito(p));
            }
            return out;})()}</tbody>
        </table></div>}
      </div>
    </>}

    {/* Modal de edición de paquete (compartido por todos los tabs que muestren paquetes en depósito) */}
    {editPkg&&<EditPackageModal pkg={editPkg} token={token} t={t} onClose={()=>setEditPkg(null)} onSaved={()=>{setEditPkg(null);reloadAll();flash(t.edit_success);}}/>}

    {/* TAB 2: Vuelos — en preparación · listo · en tránsito · en aduana · recibidos · todos */}
    {tab==="active_flights"&&!selFlight&&(()=>{
      const FASES=[["listo",t.sec_ready],["transito",t.sec_transit],["aduana",t.sec_customs],["recibido",t.tab_history]];
      const todos=[...activeFlights,...historyFlights];
      const q=flightSearch.trim().toLowerCase();
      const sinDocs=(f)=>f.status==="despachado"&&!f.extraviado_at&&(!f.dispatch_photo_url||!f.commercial_invoice_path);
      const coincide=(f)=>{if(soloSinFotoVuelo&&!sinDocs(f))return false;if(!q)return true;if(String(f.flight_code||"").toLowerCase().includes(q))return true;if(String(f.international_tracking||"").toLowerCase().includes(q))return true;return flightOps.some(fo=>fo.flight_id===f.id&&String(fo.operations?.operation_code||"").toLowerCase().includes(q));};
      // Recibidos: los más recientes arriba (por fecha de recibido). El resto, como siempre.
      const porRecibido=(fs)=>[...fs].sort((x,y)=>String(y.received_at||"").localeCompare(String(x.received_at||""))||String(y.flight_code||"").localeCompare(String(x.flight_code||"")));
      const de=(k)=>{const fs=todos.filter(f=>(faseVuelo(f)===k||(k==="recibido"&&faseVuelo(f)==="extraviado"))&&coincide(f));return k==="recibido"?porRecibido(fs):ordenarVuelos(fs);};
      const visibles=FASES.filter(([k])=>fase==="todos"||fase===k);
      const nada=visibles.every(([k])=>de(k).length===0);
      const sinFoto=activeFlights.filter(sinDocs);
      return <>
        <div style={{display:"flex",gap:8,flexWrap:"wrap",justifyContent:"center",marginBottom:12}}>
          {FASES.map(([k,l])=><button key={k} className={`ac-chip${fase===k?" on":""}`} onClick={()=>{setFase(k);setSoloSinFotoVuelo(false);}}><span style={{width:7,height:7,borderRadius:"50%",background:stColors[k],display:"inline-block"}}/>{l}<span className="n">{de(k).length}</span></button>)}
          <button className={`ac-chip${fase==="todos"?" on":""}`} onClick={()=>{setFase("todos");setSoloSinFotoVuelo(false);}}>{t.phase_all}<span className="n">{todos.filter(coincide).length}</span></button>
          {soloSinFotoVuelo&&<button className="ac-chip on" onClick={()=>setSoloSinFotoVuelo(false)} title={t.clear_filter}>📷 {t.filter_no_photo} ✕</button>}
        </div>
        <div style={{display:"flex",justifyContent:"center",marginBottom:20}}>
          <div style={{position:"relative",width:"min(460px,100%)"}}>
            <span style={{position:"absolute",left:14,top:"50%",transform:"translateY(-50%)",fontSize:14,opacity:0.5,pointerEvents:"none"}}>⌕</span>
            <input value={flightSearch} onChange={e=>setFlightSearch(e.target.value)} placeholder={t.search_flights} style={{width:"100%",padding:"10px 14px 10px 34px",fontSize:13,boxSizing:"border-box",border:"1px solid rgba(var(--ink),0.12)",borderRadius:12,background:"rgba(var(--ink),0.04)",color:"var(--tx)",outline:"none",fontFamily:"inherit"}} onFocus={e=>{e.target.style.borderColor=GOLD;}} onBlur={e=>{e.target.style.borderColor="rgba(var(--ink),0.12)";}}/>
          </div>
        </div>
        {nada?<p style={{textAlign:"center",color:"rgba(var(--ink),0.4)",padding:"3rem 0"}}>{fase==="recibido"?t.no_history:t.no_flights}</p>:
        visibles.map(([k,l])=>{
          const fs=de(k);if(fs.length===0)return null;const c=stColors[k];
          return <div key={k} style={{marginBottom:24}}>
            {fase==="todos"&&<p style={{fontSize:11,fontWeight:800,letterSpacing:"0.1em",textTransform:"uppercase",color:c,margin:"0 0 10px",display:"flex",alignItems:"center",gap:8}}><span style={{width:7,height:7,borderRadius:"50%",background:c,boxShadow:`0 0 8px ${c}`}}/>{l}<span style={{color:"rgba(var(--ink),0.4)",fontWeight:600}}>· {fs.length}</span></p>}
            {k!=="listo"&&anchoV>=900?tablaVuelos(fs,k):<div style={{display:"grid",gap:10}}>{fs.map(f=><FlightCard key={f.id} f={f}/>)}</div>}
          </div>;})}
        {ayudaCol&&<div role="tooltip" style={{position:"fixed",left:ayudaCol.x,top:ayudaCol.y,zIndex:400,width:240,boxSizing:"border-box",padding:"10px 12px",borderRadius:10,background:"#0A1628",border:"1px solid rgba(255,255,255,0.14)",color:"#fff",fontSize:12.5,fontWeight:600,lineHeight:1.4,boxShadow:"0 12px 30px rgba(0,0,0,0.45)",pointerEvents:"none"}}>{ayudaCol.texto}</div>}
      </>;})()}

    {/* Flight detail (shared by active_flights + history) */}
    {(tab==="active_flights"||tab==="history")&&selFlight&&(()=>{const f=flights.find(x=>x.id===selFlight);if(!f)return null;const ops=flightOps.filter(fo=>fo.flight_id===f.id);return <FlightDetail token={token} flight={f} flightOps={ops} packages={packages} signup={signup} t={t} onBack={()=>setSelFlight(null)} onDispatched={()=>{reloadAll();setSelFlight(null);flash(t.success);}} onPrueba={(col,u)=>setFlights(prev=>prev.map(x=>x.id===f.id?{...x,[col]:u}:x))} onFacturaSubida={(path,name)=>setFlights(prev=>prev.map(x=>x.id===f.id?{...x,commercial_invoice_path:path,commercial_invoice_name:name}:x))}/>;})()}

    {/* TAB 4: Estadísticas — lo que le sirve al agente: ritmo, tiempos y calidad de la carga */}
    {/* Tarifas (03/10/2026): el agente carga sus rangos por servicio y los adicionales. */}
    {tab==="tickets"&&<TicketsAgente rol={esAdmin?"admin":"agente"} lang={lang} onPendientes={ponerTickets}/>}
    {tab==="tarifas"&&(esAdmin
      ?<TarifasAgenteAdmin token={token} lang={lang}/>
      :<TarifasAgenteEditor token={token} lang={lang}/>)}
    {tab==="stats"&&(()=>{
      const volDivS=Number(signup?.volumetric_divisor)||5000;
      const pesos=(p)=>{const q=Number(p.quantity||1);const gw=Number(p.gross_weight_kg||0)*q;const l=Number(p.length_cm||0),w=Number(p.width_cm||0),h=Number(p.height_cm||0);const v=l&&w&&h?((l*w*h)/volDivS)*q:0;return {bruto:gw,vol:v,fact:Math.max(gw,v)};};
      const flightById=Object.fromEntries(flights.map(f=>[f.id,f]));
      const flightDeOp={};flightOps.forEach(fo=>{if(fo.operation_id&&!flightDeOp[fo.operation_id])flightDeOp[fo.operation_id]=flightById[fo.flight_id];});
      const pkgsP=periodPackages;
      const kgP=pkgsP.reduce((a,p)=>a+pesos(p).bruto,0);
      const despachados=flights.filter(f=>f.dispatched_at&&inPeriod(f.dispatched_at));
      const kgEnv=despachados.reduce((a,f)=>a+Number(f.total_weight_kg||0),0);
      // Días en depósito: del registro del bulto a la salida del vuelo (vuelos despachados en el período)
      const dias=[];despachados.forEach(f=>{flightOps.filter(fo=>fo.flight_id===f.id).forEach(fo=>{packages.filter(p=>p.operation_id===fo.operation_id).forEach(p=>{const d=(new Date(f.dispatched_at)-new Date(p.created_at))/86400000;if(d>=0&&d<120)dias.push(d);});});});
      const diasProm=dias.length?dias.reduce((a,b)=>a+b,0)/dias.length:null;
      const conFoto=pkgsP.filter(p=>p.photo_url).length;
      const conAire=pkgsP.filter(p=>{const w=pesos(p);return w.vol>w.bruto;});
      const kgAire=conAire.reduce((a,p)=>{const w=pesos(p);return a+(w.vol-w.bruto);},0);
      const kgProm=pkgsP.length?kgP/pkgsP.length:0;
      // Semanas: últimas 12
      const hoy=new Date();hoy.setHours(0,0,0,0);const lunes=new Date(hoy);lunes.setDate(hoy.getDate()-((hoy.getDay()+6)%7));
      const semanas=Array.from({length:12},(_,i)=>{const ini=new Date(lunes);ini.setDate(lunes.getDate()-(11-i)*7);const fin=new Date(ini);fin.setDate(ini.getDate()+7);const rows=packages.filter(p=>{const d=new Date(p.created_at);return d>=ini&&d<fin;});return {ini,n:rows.length,kg:rows.reduce((a,p)=>a+pesos(p).bruto,0)};});
      const maxS=Math.max(...semanas.map(x=>x.n),1);
      // Top clientes del período
      const porCli={};pkgsP.forEach(p=>{const k=p.clients?.client_code||p.operations?.clients?.client_code||"—";if(!porCli[k])porCli[k]={k,nombre:p.clients?.first_name||p.operations?.clients?.first_name||"",n:0,kg:0};porCli[k].n++;porCli[k].kg+=pesos(p).bruto;});
      const top=Object.values(porCli).sort((a,b)=>b.n-a.n).slice(0,6);
      const f1=(v)=>Number(v||0).toLocaleString("es-AR",{minimumFractionDigits:0,maximumFractionDigits:1});
      const facturado=despachados.reduce((a,f)=>a+Number(f.total_cost_usd||0),0);
      const cobrado=account.filter(m=>(m.type==="anticipo"||m.type==="refund")&&inPeriod(m.date)).reduce((a,m)=>a+Number(m.amount_received_usd!=null?m.amount_received_usd:m.amount_usd||0),0);
      const KPI=({label,value,sub,color})=><div className="ac-card" style={{background:"rgba(var(--ink),0.028)",border:"1px solid rgba(var(--ink),0.06)",borderRadius:14,padding:"16px 18px"}}>
        <p style={{fontSize:10,fontWeight:700,color:"rgba(var(--ink),0.45)",margin:"0 0 8px",textTransform:"uppercase",letterSpacing:"0.08em"}}>{label}</p>
        <p style={{fontSize:26,fontWeight:800,color:color||"var(--tx)",margin:0,letterSpacing:"-0.02em",fontVariantNumeric:"tabular-nums",lineHeight:1}}>{value}</p>
        {sub&&<p style={{fontSize:11,color:"rgba(var(--ink),0.45)",margin:"7px 0 0"}}>{sub}</p>}
      </div>;
      const Titulo=({children,hint})=><p style={{fontSize:11,fontWeight:800,color:"rgba(var(--ink),0.5)",margin:"0 0 14px",textTransform:"uppercase",letterSpacing:"0.08em"}}>{children}{hint&&<span style={{fontWeight:500,textTransform:"none",letterSpacing:0,marginLeft:8}}>· {hint}</span>}</p>;
      return <>
        <div style={{display:"flex",gap:8,marginBottom:16,alignItems:"center",flexWrap:"wrap"}}>
          {[{k:"week",l:t.period_week||"Semana"},{k:"month",l:t.period_month||"Mes"},{k:"year",l:t.period_year||"Año"},{k:"all",l:t.period_all||"Total"}].map(p=><button key={p.k} className={`ac-chip${statsPeriod===p.k?" on":""}`} onClick={()=>setStatsPeriod(p.k)}>{p.l}</button>)}
        </div>
        <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(170px,1fr))",gap:12,marginBottom:18}}>
          <KPI label={t.stats_period_pkgs} value={pkgsP.length} sub={`${f1(kgP)} kg · ${t.stats_avg_kg.toLowerCase()} ${f1(kgProm)}`}/>
          <KPI label={t.stats_avg_days} value={diasProm==null?"—":f1(diasProm)} sub={t.stats_avg_days_hint} color="var(--gold)"/>
          <KPI label={t.stats_kg_shipped} value={`${f1(kgEnv)} kg`} sub={`${despachados.length} ${t.stats_flights_dispatched.toLowerCase()}`} color="var(--blue)"/>
          <KPI label={t.stats_billed} value={usdF(facturado)} sub={t.stats_billed_hint} color="var(--green)"/>
          <KPI label={t.stats_collected} value={usdF(cobrado)} sub={t.stats_collected_hint} color="var(--green)"/>
          <KPI label={t.stat_balance||"Saldo CC"} value={usdF(balance)} color={balance>=0?"var(--green)":"var(--red)"}/>
          <KPI label={t.stats_photo_pct} value={pkgsP.length?`${Math.round(conFoto/pkgsP.length*100)}%`:"—"} sub={pkgsP.length?`${pkgsP.length-conFoto} ${t.pkg_no_photo_plural||"sin foto"}`:t.stats_no_data} color={pkgsP.length&&conFoto/pkgsP.length<0.8?"var(--amber)":"var(--green)"}/>
        </div>
        <div style={{display:"grid",gridTemplateColumns:"minmax(0,1.4fr) minmax(0,1fr)",gap:14,marginBottom:14}} className="ac-stats-2">
          <div className="ac-card" style={{background:"rgba(var(--ink),0.028)",border:"1px solid rgba(var(--ink),0.06)",borderRadius:14,padding:"18px 22px"}}>
            <Titulo hint={t.stats_weekly_hint}>{t.stats_weekly}</Titulo>
            <div style={{display:"flex",alignItems:"flex-end",gap:6,height:110}}>
              {semanas.map((w,i)=>{const h=(w.n/maxS)*100;const cur=i===11;return <div key={i} title={`${w.ini.toLocaleDateString("es-AR",{day:"2-digit",month:"short"})} · ${w.n} · ${f1(w.kg)} kg`} style={{flex:1,display:"flex",flexDirection:"column",alignItems:"center",justifyContent:"flex-end",height:"100%"}}>
                {w.n>0&&<span style={{fontSize:10,fontWeight:700,color:cur?"var(--gold)":"rgba(var(--ink),0.6)",marginBottom:3}}>{w.n}</span>}
                <div style={{width:"100%",height:`${Math.max(h,3)}%`,borderRadius:"5px 5px 2px 2px",background:cur?GOLD_GRADIENT:"rgba(var(--ink),0.16)"}}/>
              </div>;})}
            </div>
            <div style={{display:"flex",gap:6,marginTop:6}}>{semanas.map((w,i)=><span key={i} style={{flex:1,fontSize:9.5,color:"rgba(var(--ink),0.4)",textAlign:"center"}}>{w.ini.toLocaleDateString("es-AR",{day:"2-digit",month:"2-digit"})}</span>)}</div>
          </div>
          <div className="ac-card" style={{background:"rgba(var(--ink),0.028)",border:"1px solid rgba(var(--ink),0.06)",borderRadius:14,padding:"18px 22px"}}>
            <Titulo>{t.stats_quality}</Titulo>
            <div style={{display:"flex",justifyContent:"space-between",alignItems:"baseline",marginBottom:6}}><span style={{fontSize:13}}>{t.stats_air_pct} <span style={{color:"rgba(var(--ink),0.45)",fontSize:11}}>· {t.stats_air_pct_hint}</span></span><strong style={{fontSize:18,color:conAire.length/(pkgsP.length||1)>0.4?"#fb923c":"var(--tx)"}}>{pkgsP.length?`${Math.round(conAire.length/pkgsP.length*100)}%`:"—"}</strong></div>
            <div style={{height:6,background:"rgba(var(--ink),0.08)",borderRadius:3,overflow:"hidden",marginBottom:16}}><div style={{height:"100%",width:`${pkgsP.length?conAire.length/pkgsP.length*100:0}%`,background:"#fb923c"}}/></div>
            <div style={{display:"flex",justifyContent:"space-between",alignItems:"baseline",marginBottom:4}}><span style={{fontSize:13}}>{t.stats_air_kg}</span><strong style={{fontSize:18,color:"#fb923c"}}>{f1(kgAire)} kg</strong></div>
            <p style={{fontSize:11.5,color:"rgba(var(--ink),0.5)",margin:"0 0 16px",lineHeight:1.5}}>{t.stats_air_hint}</p>
            <div style={{display:"flex",justifyContent:"space-between",alignItems:"baseline"}}><span style={{fontSize:13}}>{t.stats_avg_kg}</span><strong style={{fontSize:18}}>{f1(kgProm)} kg</strong></div>
          </div>
        </div>
        <div className="ac-card" style={{background:"rgba(var(--ink),0.028)",border:"1px solid rgba(var(--ink),0.06)",borderRadius:14,padding:"18px 22px"}}>
          <Titulo>{t.stats_top_clients}</Titulo>
          {top.length===0?<p style={{fontSize:12,color:"rgba(var(--ink),0.4)",margin:0}}>{t.stats_no_data}</p>:
          <div style={{display:"grid",gap:8}}>{top.map(c=><div key={c.k} style={{display:"grid",gridTemplateColumns:"110px 1fr auto",alignItems:"center",gap:12,fontSize:13}}>
            <span><strong>{c.k}</strong>{c.nombre&&<span style={{color:"rgba(var(--ink),0.45)",fontSize:11.5}}> {c.nombre}</span>}</span>
            <div style={{height:8,background:"rgba(var(--ink),0.08)",borderRadius:4,overflow:"hidden"}}><div style={{height:"100%",width:`${c.n/top[0].n*100}%`,background:GOLD_GRADIENT}}/></div>
            <span style={{fontVariantNumeric:"tabular-nums",whiteSpace:"nowrap",color:"rgba(var(--ink),0.7)"}}><strong style={{color:"var(--tx)"}}>{c.n}</strong> · {f1(c.kg)} kg</span>
          </div>)}</div>}
        </div>
      </>;
    })()}

    {/* TAB 5: Cuenta corriente */}
    {tab==="account"&&<div>
      <PushSetup token={token} userId={userId} signup={signup} t={t}/>
      <div style={{display:"flex",gap:16,marginBottom:20,flexWrap:"wrap"}}>
        <div style={{flex:1,minWidth:200,background:bal=>(bal>=0?"rgba(34,197,94,0.06)":"rgba(255,80,80,0.06)"),borderRadius:14,padding:"20px 24px",border:`1px solid ${balance>=0?"rgba(34,197,94,0.15)":"rgba(255,80,80,0.15)"}`,backgroundColor:balance>=0?"rgba(34,197,94,0.06)":"rgba(255,80,80,0.06)"}}>
          <p style={{fontSize:11,fontWeight:700,color:"rgba(var(--ink),0.4)",margin:"0 0 6px",textTransform:"uppercase"}}>{t.balance}</p>
          <p style={{fontSize:32,fontWeight:700,color:balance>=0?"#22c55e":"#ff6b6b",margin:0}}>{usdF(balance)}</p>
        </div>
      </div>
      <div className="ac-card" style={{background:"rgba(var(--ink),0.028)",borderRadius:14,border:"1px solid rgba(var(--ink),0.06)",overflow:"hidden"}}>
        {account.length===0?<p style={{padding:"2rem",textAlign:"center",color:"rgba(var(--ink),0.4)",margin:0}}>{t.no_movements}</p>:
        <table style={{width:"100%",borderCollapse:"collapse",fontSize:13}}>
          <thead><tr style={{borderBottom:"1px solid rgba(var(--ink),0.08)"}}>{[t.date,t.cc_type,t.cc_amount,t.cc_description,t.flight].map(h=><th key={h} style={{padding:"10px 14px",textAlign:"left",fontSize:10,fontWeight:700,color:"rgba(var(--ink),0.4)",textTransform:"uppercase"}}>{h}</th>)}</tr></thead>
          <tbody>{account.map(m=>{const fl=flights.find(f=>f.id===m.flight_id);return <tr key={m.id} style={{borderBottom:"1px solid rgba(var(--ink),0.04)"}}>
            <td style={{padding:"10px 14px",color:"rgba(var(--ink),0.5)",fontSize:12}}>{new Date(m.date).toLocaleDateString("es-AR")}</td>
            <td style={{padding:"10px 14px"}}><span style={{fontSize:10,padding:"2px 8px",borderRadius:4,fontWeight:700,background:m.type==="anticipo"?"rgba(34,197,94,0.15)":"rgba(255,80,80,0.15)",color:m.type==="anticipo"?"#22c55e":"#ff6b6b",textTransform:"uppercase"}}>{m.type==="anticipo"?t.movement_anticipo:t.movement_deduccion}</span></td>
            <td style={{padding:"10px 14px",fontWeight:700,color:m.type==="anticipo"?"#22c55e":"#ff6b6b"}}>{(()=>{const isCredit=m.type==="anticipo";const monto=isCredit&&m.amount_received_usd!=null?Number(m.amount_received_usd):Number(m.amount_usd||0);return `${isCredit?"+":"-"}${usdF(monto)}`;})()}</td>
            <td style={{padding:"10px 14px",color:"rgba(var(--ink),0.5)",fontSize:12}}>{m.description||"—"}</td>
            <td style={{padding:"10px 14px",fontFamily:"monospace",color:"var(--gold)",fontSize:11}}>{fl?fl.flight_code:"—"}</td>
          </tr>;})}</tbody>
        </table>}
      </div>
    </div>}
  </SimpleShell>;
}

// Input numerico con unidad (prefijo/sufijo). Vive a nivel modulo: definido inline dentro
// del render se re-creaba en cada tecla y el campo perdia el foco (solo dejaba tipear 1 caracter).
// Acepta "." o "," como separador decimal pero siempre muestra "," (1150,5).
function AgAdornInp({label,req,value,onChange,placeholder,prefix,suffix}){
  const clean=(v)=>{
    let x=String(v).replace(/\./g,",").replace(/[^0-9,]/g,"");
    const i1=x.indexOf(",");
    if(i1>=0)x=x.slice(0,i1+1)+x.slice(i1+1).replace(/,/g,"");
    return x;
  };
  return <div style={{marginBottom:14}}>
    <label style={{display:"block",fontSize:12,fontWeight:600,color:"rgba(var(--ink),0.6)",marginBottom:5}}>{label}{req&&<span style={{color:"var(--red)"}}> *</span>}</label>
    <div style={{position:"relative"}}>
      {prefix&&<span style={{position:"absolute",left:14,top:"50%",transform:"translateY(-50%)",fontSize:13,fontWeight:700,color:"rgba(var(--ink),0.45)",pointerEvents:"none"}}>{prefix}</span>}
      <input type="text" inputMode="decimal" value={value} onChange={e=>onChange(clean(e.target.value))} placeholder={placeholder} style={{width:"100%",padding:`11px ${suffix?"52px":"14px"} 11px ${prefix?"52px":"14px"}`,fontSize:15,fontWeight:600,boxSizing:"border-box",border:"1.5px solid rgba(var(--ink),0.12)",borderRadius:10,background:"rgba(var(--ink),0.06)",color:"var(--tx)",outline:"none",fontFeatureSettings:'"tnum"'}}/>
      {suffix&&<span style={{position:"absolute",right:14,top:"50%",transform:"translateY(-50%)",fontSize:13,fontWeight:700,color:"rgba(var(--ink),0.45)",pointerEvents:"none"}}>{suffix}</span>}
    </div>
  </div>;
}

function FlightDetail({token,flight,flightOps,packages:packagesProp,signup,t,onBack,onDispatched,onFacturaSubida,onPrueba}){
  const [invoiceItems,setInvoiceItems]=useState([]);
  const [lightboxPhoto,setLightboxPhoto]=useState(null);
  // La lista global de bultos del deposito viene con limit=100 (los mas nuevos): las ops viejas
  // (ej. AC-0081 en FL-0080) quedaban fuera y el vuelo mostraba "OP —" con 0 kg. Aca se traen
  // SIEMPRE los bultos de las ops de ESTE vuelo, sin limite, y se usan esos.
  const [flightPkgs,setFlightPkgs]=useState(null);
  useEffect(()=>{let vivo=true;(async()=>{
    const ids=[...new Set(flightOps.map(fo=>fo.operation_id).filter(Boolean))];
    if(ids.length===0){if(vivo)setFlightPkgs([]);return;}
    const r=await dq("operation_packages",{token,filters:`?operation_id=in.(${ids.join(",")})&select=*,operations(operation_code,client_id,clients(client_code,first_name))&order=package_number.asc`});
    if(vivo)setFlightPkgs(Array.isArray(r)?r:[]);
  })();return()=>{vivo=false;};},[flight.id,token]);
  const packages=flightPkgs!==null?flightPkgs:packagesProp;
  // Peso facturable por paquete (max bruto vs volumétrico) — usado para $/kg y reparto.
  // Courier que pidió Argencargo. El valor tiene que coincidir con una opción del select de
  // abajo (DHL / FedEx / UPS): si no matchea, el aviso no aparece y el chequeo queda muerto.
  const pedidoObj=parsePedido(flight.requested_carrier);
  const pedido=pedidoObj?.carrierNombre||null;
  // El volumétrico se calcula con el divisor del servicio pedido (÷5000 / ÷6000); sin pedido, el del agente.
  const VOL_DIV=pedidoObj?.div||Number(signup?.volumetric_divisor)||5000;
  const pkgFact=(p)=>{const q=Number(p.quantity||1);const gw=Number(p.gross_weight_kg||0)*q;const l=Number(p.length_cm||0),w=Number(p.width_cm||0),h=Number(p.height_cm||0);const vol=l&&w&&h?((l*w*h)/VOL_DIV)*q:0;return Math.max(gw,vol);};
  // Peso total calculado automáticamente desde los bultos (bruto) — sigue siendo lo que el agente entra al carrier.
  const autoWeight=flightOps.reduce((s,fo)=>{const opPkgs=packages.filter(p=>p.operation_id===fo.operation_id);return s+opPkgs.reduce((a,p)=>a+Number(p.gross_weight_kg||0)*Number(p.quantity||1),0);},0);
  // Peso facturable total para el reparto de cost_share.
  const autoFact=flightOps.reduce((s,fo)=>{const opPkgs=packages.filter(p=>p.operation_id===fo.operation_id);return s+opPkgs.reduce((a,p)=>a+pkgFact(p),0);},0);
  const [totalCost,setTotalCost]=useState(flight.total_cost_usd||"");
  // Costo desglosado (pedido 26/08: control de tarifas del agente): USD/kg + recargos del carrier.
  const [costPerKg,setCostPerKg]=useState(flight.cost_per_kg_usd||"");
  const [costBattery,setCostBattery]=useState(!!flight.cost_battery);
  const [fotosBat,setFotosBat]=useState(()=>flight.battery_photo_urls||[]);
  const [fotosMarca,setFotosMarca]=useState(()=>flight.brand_photo_urls||[]);
  const [costBrand,setCostBrand]=useState(!!flight.cost_brand);
  const owAuto=flightOps.reduce((s,fo)=>{const opPkgs=packages.filter(p=>p.operation_id===fo.operation_id);return s+opPkgs.reduce((a,p)=>a+(Number(p.gross_weight_kg||0)>24?Number(p.quantity||1):0),0);},0);
  const [costOverweight,setCostOverweight]=useState(Number(flight.cost_overweight_pieces||0)>0);
  // Sobrepeso / sobretamaño (17/12/2026): cuántos bultos lo pagan y cuánto cobra el courier por bulto.
  // El importe se completa con el que el agente cargó en sus tarifas para ese courier; lo puede cambiar.
  const [owPiezas,setOwPiezas]=useState(Number(flight.cost_overweight_pieces||0)>0?String(flight.cost_overweight_pieces):"");
  const [owUsd,setOwUsd]=useState(Number(flight.cost_overweight_pieces||0)>0?String(Number(flight.cost_overweight_usd_pieza||0)||35).replace(".",","):"");
  const [owUsdTocado,setOwUsdTocado]=useState(Number(flight.cost_overweight_pieces||0)>0);
  // Peso facturable: el agente lo puede ajustar a mano (prefill con el calculado de los bultos).
  const [factKgInput,setFactKgInput]=useState("");
  const [tracking,setTracking]=useState(flight.international_tracking||"");
  const [carrier,setCarrier]=useState(flight.international_carrier||pedido||"DHL");
  const [pmtMethod,setPmtMethod]=useState(flight.payment_method||"cuenta_corriente");
  const [saving,setSaving]=useState(false);
  const [err,setErr]=useState("");
  const [confirmDispatch,setConfirmDispatch]=useState(false);
  // Captura del sistema del courier con el desglose por bulto (peso/medidas reales):
  // constancia cuando el agente reembala sin avisar.
  const [dispatchPhotoUrl,setDispatchPhotoUrl]=useState(flight.dispatch_photo_url||"");
  const [subiendoFoto,setSubiendoFoto]=useState(false);
  // ⌘V con el vuelo abierto pega la captura del desglose (21/10/2026), además de subirla desde archivos.
  // ⌘V va al cuadro que se tocó último: la foto del desglose (imagen) o la factura comercial
  // (PDF o imagen). Sin tocar nada, una imagen pegada es la foto, como siempre.
  const [pegarEn,setPegarEn]=useState("foto");
  usePegarFoto(!subiendoFoto&&pegarEn==="foto",(f)=>subirFotoDespacho(f));
  const subirFotoDespacho=async(file)=>{
    if(!file)return;
    setSubiendoFoto(true);
    const url=await uploadPackagePhoto(file,token);
    if(url){
      setDispatchPhotoUrl(url);
      // Vuelo ya despachado/recibido (histórico): no hay botón de despacho que persista
      // después, así que se guarda al instante.
      if(flight.status!=="preparando"){
        // La policy de UPDATE del agente solo cubre vuelos en "preparando": para un vuelo ya
        // despachado se guarda vía RPC (toca solo esta columna, dueño verificado).
        await dq("rpc/set_flight_dispatch_photo",{method:"POST",token,body:{p_flight_id:flight.id,p_url:url}});
      }
    }
    setSubiendoFoto(false);
  };
  // Factura comercial del vuelo (26/10/2026): la del courier, obligatoria para despachar. Va por
  // /api/agente/factura-vuelo (bucket privado + legajo de cada op); acá solo se guarda que ya está.
  const [facturaNombre,setFacturaNombre]=useState(flight.commercial_invoice_name||(flight.commercial_invoice_path?"factura.pdf":""));
  const [subiendoFactura,setSubiendoFactura]=useState(false);
  const subirFacturaVuelo=async(file)=>{
    if(!file)return;
    setSubiendoFactura(true);
    try{
      const fd=new FormData();fd.append("flight_id",flight.id);fd.append("file",file);
      const fresh=await ensureFreshToken(token);
      const r=await fetch("/api/agente/factura-vuelo",{method:"POST",headers:{Authorization:`Bearer ${fresh}`},body:fd});
      const d=await r.json().catch(()=>({}));
      if(!r.ok||!d.ok){setErr(d.error||t.upload_failed||"Error");}
      else{setFacturaNombre(d.name||file.name);onFacturaSubida?.(d.path,d.name||file.name);}
    }catch(e){setErr(e.message);}
    setSubiendoFactura(false);
  };
  useEffect(()=>{
    if(pegarEn!=="factura"||subiendoFactura)return;
    const h=(e)=>{if(e.defaultPrevented)return;const cd=e.clipboardData;let f=[...(cd?.files||[])][0];if(!f){const it=[...(cd?.items||[])].find(x=>x.kind==="file");f=it?it.getAsFile():null;}if(!f)return;
      if(!f.name||f.name==="image.png"){try{f=new File([f],`factura_${Date.now()}.${(f.type.split("/")[1]||"png").replace("jpeg","jpg")}`,{type:f.type});}catch(_){}}
      e.preventDefault();subirFacturaVuelo(f);};
    window.addEventListener("paste",h);return()=>window.removeEventListener("paste",h);
  });
  const zonaFactura=(compacta)=><div style={{marginTop:compacta?12:0}} onClick={()=>setPegarEn("factura")}>
    <label style={{display:"block",fontSize:compacta?11:12,fontWeight:compacta?700:600,color:compacta?"var(--gold)":"rgba(var(--ink),0.6)",marginBottom:5,textTransform:compacta?"uppercase":"none"}}>🧾 {t.flight_invoice}</label>
    <label style={{display:"flex",alignItems:"center",gap:12,padding:"12px 14px",border:`${pegarEn==="factura"?2:1.5}px ${pegarEn==="factura"?"solid":"dashed"} ${pegarEn==="factura"?"var(--gold)":facturaNombre?"rgba(34,197,94,0.5)":"rgba(239,68,68,0.45)"}`,borderRadius:10,cursor:"pointer",background:facturaNombre?"rgba(34,197,94,0.06)":"rgba(239,68,68,0.05)"}}>
      <input type="file" accept="application/pdf,.pdf,image/*" style={{display:"none"}} disabled={subiendoFactura} onChange={e=>{subirFacturaVuelo(e.target.files?.[0]);e.target.value="";}}/>
      <span style={{fontSize:20}}>{subiendoFactura?"⏳":facturaNombre?"📄":"📎"}</span>
      {facturaNombre?<div style={{flex:1,minWidth:0}}><p style={{fontSize:12.5,fontWeight:700,color:"#4ade80",margin:0}}>{t.flight_invoice_ok}</p><p style={{fontSize:11,color:"rgba(var(--ink),0.45)",margin:"2px 0 0",overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap"}}>{facturaNombre} · {t.flight_invoice_change} · {pegarEn==="factura"?t.paste_file_ready:t.paste_file}</p></div>
      :<p style={{fontSize:11.5,color:"rgba(var(--ink),0.55)",margin:0,lineHeight:1.45}}>{subiendoFactura?"...":<>{t.flight_invoice_hint} <b style={{color:"var(--gold)"}}>{pegarEn==="factura"?t.paste_file_ready:t.paste_file}</b></>}</p>}
    </label>
  </div>;
  const stColors={preparando:"#fbbf24",despachado:"#60a5fa",recibido:"#22c55e"};
  const usdF=(v)=>`USD ${Number(v||0).toLocaleString("es-AR",{minimumFractionDigits:2,maximumFractionDigits:2})}`;
  useEffect(()=>{(async()=>{const r=await dq("flight_invoice_items",{token,filters:`?flight_id=eq.${flight.id}&select=*&order=sort_order.asc`});setInvoiceItems(Array.isArray(r)?r:[]);})();},[flight.id,token]);
  // Generar factura PDF con info comercial de la mercadería: descripción, cantidad, valor, NCM, dirección destino
  const downloadInvoicePdf=async()=>{
    // Cargar items factura editables (con HS code) y datos de op/cliente
    const opIds=flightOps.map(fo=>fo.operation_id);
    if(opIds.length===0)return;
    const fiData=await dq("flight_invoice_items",{token,filters:`?flight_id=eq.${flight.id}&select=*,operations(operation_code,ncm_code,clients(client_code,first_name,last_name))&order=sort_order.asc`});
    let items=Array.isArray(fiData)?fiData:[];
    // Fallback: si no hay flight_invoice_items, usar operation_items
    if(items.length===0){
      const opData=await dq("operation_items",{token,filters:`?operation_id=in.(${opIds.join(",")})&select=*,operations(operation_code,ncm_code,clients(client_code,first_name,last_name))&order=created_at.asc`});
      items=(Array.isArray(opData)?opData:[]).map(it=>({...it,unit_price_declared_usd:it.unit_price_usd,hs_code:it.ncm_code}));
    }
    const fmt=v=>`USD ${Number(v||0).toLocaleString("es-AR",{minimumFractionDigits:2,maximumFractionDigits:2})}`;
    const today=new Date().toLocaleDateString("es-AR",{day:"2-digit",month:"long",year:"numeric"});
    const priceOf=it=>Number(it.unit_price_declared_usd??it.unit_price_usd??0);
    const hsOf=it=>it.hs_code||it.ncm_code||it.operations?.ncm_code||"—";
    const totalQty=items.reduce((s,it)=>s+Number(it.quantity||0),0);
    const totalValue=items.reduce((s,it)=>s+priceOf(it)*Number(it.quantity||1),0);
    const rows=items.length>0?items.map(it=>{const op=it.operations;const cli=op?.clients;const up=priceOf(it);const total=up*Number(it.quantity||1);return `<tr><td>${op?.operation_code||"—"}</td><td>${cli?cli.client_code:"—"}</td><td>${it.description||"—"}</td><td class="c mono">${hsOf(it)}</td><td class="c">${it.quantity||1}</td><td class="r">${fmt(up)}</td><td class="r"><b>${fmt(total)}</b></td></tr>`;}).join(""):'<tr><td colspan="7" style="text-align:center;color:#666;padding:20px">Sin items declarados.</td></tr>';
    const destRow=(lbl,val)=>val?`<div class="dest-row"><span>${lbl}</span><b>${val}</b></div>`:"";
    const LOGO="https://nhfslvixhlbiyfmedmbr.supabase.co/storage/v1/object/public/assets/logo_argencargo_color.png";
    const htmlContent=`<!doctype html><html><head><meta charset="utf-8"><title>Invoice ${flight.flight_code}</title><style>
      *{box-sizing:border-box}body{font-family:'Helvetica Neue',Arial,sans-serif;padding:32px;color:#111;max-width:920px;margin:0 auto}
      .header{display:flex;justify-content:space-between;align-items:flex-start;border-bottom:3px solid #1B4F8A;padding-bottom:16px;margin-bottom:20px}
      .header img{max-width:170px;height:auto}
      .header .meta{text-align:right;font-size:10px;color:#666;line-height:1.5}
      .header .meta b{color:#1B4F8A;font-size:13px;display:block;margin-bottom:2px;font-family:monospace}
      h1{font-size:22px;margin:0 0 4px;color:#1B4F8A}.sub{color:#666;font-size:12px;margin-bottom:24px}
      .grid{display:grid;grid-template-columns:repeat(2,1fr);gap:18px;margin-bottom:18px}
      .box{padding:14px 16px;background:#f5f7fa;border-radius:8px}
      .box h3{font-size:11px;color:#1B4F8A;margin:0 0 10px;text-transform:uppercase;letter-spacing:0.05em}
      .dest-row{display:flex;justify-content:space-between;padding:4px 0;font-size:11px;color:#444}.dest-row span{color:#888;font-weight:600}
      table{width:100%;border-collapse:collapse;margin-top:10px;font-size:11px}
      th,td{padding:8px 10px;border-bottom:1px solid #e5e7eb;text-align:left;vertical-align:top}
      th{background:#1B4F8A;color:#fff;font-size:10px;text-transform:uppercase;letter-spacing:0.05em}
      td.c{text-align:center}td.r{text-align:right}td.mono{font-family:monospace;font-size:10px}
      tr:nth-child(even) td{background:#fafbfc}
      .totals{margin-top:18px;padding:16px;background:linear-gradient(135deg,#152D54,#3B7DD8);color:#fff;border-radius:8px;display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:16px}
      .totals .lbl{font-size:11px;text-transform:uppercase;letter-spacing:0.05em;opacity:0.85}
      .totals .big{font-size:20px;font-weight:700}
      .foot{margin-top:24px;padding:18px 20px;background:#152D54;color:#fff;border-radius:8px;display:flex;align-items:center;gap:16px}
      .foot img{max-width:80px;height:auto}
      .foot .info{font-size:11px;line-height:1.7;flex:1}.foot .info b{display:block;font-size:13px;letter-spacing:0.03em;margin-bottom:3px}
      .foot .lbl{color:#8ea3c4;margin-right:4px}
      .disclaimer{margin-top:14px;font-size:9px;color:#999;line-height:1.5;text-align:center;font-style:italic}
    </style></head><body>
      <div class="header"><img src="${LOGO}" alt="Argencargo"/><div class="meta"><b>FLIGHT ${flight.flight_code}</b><div>Issued ${today}</div><div>Commercial Invoice / Packing List</div></div></div>
      <div class="grid">
        <div class="box"><h3>Shipper / Exporter</h3>
          <div class="dest-row"><span>Company</span><b>ARGENCARGO</b></div>
          <div class="dest-row"><span>Address</span><b>Virrey Loreto 2428, Belgrano, CABA, Argentina</b></div>
          <div class="dest-row"><span>Origin</span><b>China</b></div>
          <div class="dest-row"><span>Carrier</span><b>${flight.international_carrier||carrier||"—"}</b></div>
        </div>
        <div class="box"><h3>Consignee / Destination</h3>
          ${destRow("Name",flight.dest_name)}
          ${destRow("CUIT/DNI",flight.dest_tax_id)}
          ${destRow("Address",flight.dest_address||flight.destination_address)}
          ${destRow("Postal Code",flight.dest_postal_code)}
          ${destRow("Phone",flight.dest_phone)}
          ${destRow("Email",flight.dest_email)}
          ${destRow("Country","Argentina")}
        </div>
      </div>
      <h3 style="margin:18px 0 0;font-size:13px;color:#1B4F8A;text-transform:uppercase;letter-spacing:0.05em">Items / Goods Description</h3>
      <table><thead><tr><th>Op</th><th>Client</th><th>Description</th><th>HS Code</th><th>Qty</th><th class="r">Unit Value</th><th class="r">Total Value</th></tr></thead><tbody>${rows}</tbody></table>
      <div class="totals"><div><div class="lbl">Total Quantity</div><div class="big">${totalQty}</div></div><div><div class="lbl">Total Weight</div><div class="big">${(autoWeight||0).toLocaleString("es-AR",{minimumFractionDigits:2,maximumFractionDigits:2})} kg</div></div><div><div class="lbl">Total Commercial Value</div><div class="big">${fmt(totalValue)}</div></div></div>
      <div class="foot"><img src="${LOGO}" alt="Argencargo"/><div class="info"><b>ARGENCARGO</b><div><span class="lbl">Tel:</span>+54 9 11 2508-8580</div><div><span class="lbl">Email:</span>info@argencargo.com.ar</div><div>Virrey Loreto 2428 — Belgrano, CABA, Argentina</div></div></div>
      <div class="disclaimer">This document is generated for customs and freight forwarding purposes only. Final commercial invoice may differ subject to actual shipment data.</div>
      <script>setTimeout(()=>{try{window.print();}catch(e){}},400)</script>
    </body></html>`;
    // Estrategia universal: intenta abrir nueva tab; si falla (PWA standalone iOS), descarga HTML
    const w=window.open("","_blank");
    if(w&&w.document){
      w.document.write(htmlContent);
      w.document.close();
    } else {
      // Fallback: descargar como archivo .html (se abre en cualquier navegador, se puede imprimir desde ahí)
      const blob=new Blob([htmlContent],{type:"text/html;charset=utf-8"});
      const url=URL.createObjectURL(blob);
      const a=document.createElement("a");
      a.href=url;a.download=`invoice-${flight.flight_code}.html`;
      document.body.appendChild(a);a.click();
      setTimeout(()=>{document.body.removeChild(a);URL.revokeObjectURL(url);},100);
    }
  };
  // Total = kg facturable (editable) x USD/kg + baterias (10 total) + marca (0,7/kg) + sobrepeso (bultos x USD por bulto)
  const kgAuto=autoFact>0?autoFact:autoWeight;
  const kgParaCosto=(()=>{const v=Number(String(factKgInput).replace(",","."));return v>0?v:kgAuto;})();
  // Cada componente se redondea a 2 decimales ANTES de sumar, para que las lineas del
  // desglose sumen exacto el total mostrado.
  const costBase=(()=>{const r=Number(String(costPerKg).replace(",","."));return r>0&&kgParaCosto>0?Math.round(kgParaCosto*r*100)/100:0;})();
  const costBrandAmt=costBrand?Math.round(0.7*kgParaCosto*100)/100:0;
  const owN=costOverweight?Math.max(0,Math.round(Number(String(owPiezas).replace(",","."))||0)):0;
  const owUsdNum=costOverweight?Math.max(0,Number(String(owUsd).replace(",","."))||0):0;
  const owAmt=Math.round(owN*owUsdNum*100)/100;
  const computedCost=costBase>0?Math.round((costBase+(costBattery?10:0)+costBrandAmt+owAmt)*100)/100:0;
  // Tarifa que el agente tiene cargada para el servicio pedido y los kilos del vuelo (12/11/2026):
  // se completa sola y, si la cambia, se le avisa (Argencargo ve la diferencia en su panel).
  const [misTar,setMisTar]=useState(undefined);
  const porDespachar=flight.status==="preparando"&&!!flight.invoice_presented_at;
  useEffect(()=>{if(!porDespachar)return;let vivo=true;fetch("/api/agente/tarifas",{cache:"no-store"}).then(r=>r.ok?r.json():null).then(j=>{if(vivo)setMisTar(j?.tarifas||(j?.agentes||[]).find(a=>a.auth_user_id===flight.agent_id)?.tarifas||null);}).catch(()=>{if(vivo)setMisTar(null);});return()=>{vivo=false;};},[flight.id,porDespachar]);
  const miTarifa=pedidoObj&&carrier===pedido&&misTar&&kgParaCosto>0?tarifaPedido(misTar,pedidoObj,kgParaCosto):null;
  const [tarifaTocada,setTarifaTocada]=useState(!!flight.cost_per_kg_usd);
  const fmtTar=(v)=>String(Math.round(Number(v)*100)/100).replace(".",",");
  useEffect(()=>{if(porDespachar&&miTarifa&&!tarifaTocada)setCostPerKg(fmtTar(miTarifa.usd));},[miTarifa?.usd,tarifaTocada,porDespachar]);
  // Sobrepeso: el importe por bulto sigue al courier elegido mientras el agente no lo escriba a mano.
  const miSobrepeso=misTar?sobrepesoPieza(misTar,carrier):null;
  useEffect(()=>{if(porDespachar&&costOverweight&&!owUsdTocado)setOwUsd(miSobrepeso?fmtTar(miSobrepeso):"");},[miSobrepeso,costOverweight,owUsdTocado,porDespachar]);
  const tarifaNum=Number(String(costPerKg).replace(",","."))||0;
  const tarifaDistinta=!!miTarifa&&tarifaNum>0&&Math.abs(tarifaNum-miTarifa.usd)>0.005;
  const rangoTar=miTarifa?`${String(miTarifa.min).replace(".",",")}${miTarifa.max!=null?`–${String(miTarifa.max).replace(".",",")}`:"+"} kg`:"";
  const dispatch=async()=>{
    if(!(computedCost>0)||!tracking){setErr(t.err_generic);return;}
    if(autoWeight<=0){setErr("El peso total es 0 - cargá peso en los bultos primero");return;}
    if(costOverweight&&!(owAmt>0)){setErr(t.ow_falta);return;}
    setSaving(true);setErr("");
    // Total del vuelo = peso FACTURABLE (max bruto vs volumétrico), porque es lo que cobra el carrier.
    // Si el facturable es 0 (sin dims cargadas) fallback al bruto.
    const w=kgParaCosto,c=computedCost;
    const isAlibaba=pmtMethod==="alibaba";
    // Para Alibaba: el costo es PROVISIONAL (sin comisiones todavía). Admin completa después método tarjeta y se recalcula.
    const flightPatch={total_weight_kg:w,total_cost_usd:c,cost_per_kg_usd:Number(String(costPerKg).replace(",","."))||null,cost_battery:costBattery,cost_brand:costBrand,cost_overweight_pieces:owN,cost_overweight_usd_pieza:owN>0?owUsdNum:null,international_tracking:String(tracking||"").trim(),international_carrier:carrier,payment_method:pmtMethod,dispatch_photo_url:dispatchPhotoUrl||null,status:"despachado",dispatched_at:new Date().toISOString()};
    if(isAlibaba){flightPatch.awaiting_alibaba_payment=true;flightPatch.alibaba_base_cost_usd=c;}
    await dq("flights",{method:"PATCH",token,filters:`?id=eq.${flight.id}`,body:flightPatch});
    // Sobrepeso que cobró el courier, repartido entre las ops del vuelo: el presupuesto de cada una se
    // lo traslada al cliente.
    const pkgsDe=(opId)=>packages.filter(p=>p.operation_id===opId&&(!p.flight_id||p.flight_id===flight.id));
    const owPorOp=repartirSobrepeso(owAmt,flightOps.map(fo=>({id:fo.operation_id,piezas:piezasConSobrepeso(pkgsDe(fo.operation_id)),kg:pkgsDe(fo.operation_id).reduce((s,p)=>s+pkgFact(p),0)})));
    // 2. Distribuir costo según peso FACTURABLE (max bruto vs volumétrico) de cada op.
    for(const fo of flightOps){
      // Solo los bultos de este vuelo (o sin vuelo): una op puede tener bultos que ya viajaron en otro vuelo.
      const opPkgs=packages.filter(p=>p.operation_id===fo.operation_id&&(!p.flight_id||p.flight_id===flight.id));
      const opFactW=opPkgs.reduce((s,p)=>s+pkgFact(p),0);
      // Al despachar, los bultos quedan marcados con el vuelo en que viajaron.
      await dq("operation_packages",{method:"PATCH",token,filters:`?operation_id=eq.${fo.operation_id}&flight_id=is.null`,body:{flight_id:flight.id}}).catch(()=>{});
      const share=autoFact>0?(opFactW/autoFact)*c:0;
      await dq("flight_operations",{method:"PATCH",token,filters:`?id=eq.${fo.id}`,body:{weight_kg:opFactW,cost_share_usd:share}});
      await dq("operations",{method:"PATCH",token,filters:`?id=eq.${fo.operation_id}`,body:{status:"en_transito",international_tracking:String(tracking||"").trim(),international_carrier:carrier,cost_flete:share,cost_flete_method:pmtMethod,sobrepeso_real_usd:owPorOp[fo.operation_id]>0?owPorOp[fo.operation_id]:null}});
    }
    // 3. Registrar pago según método
    if(pmtMethod==="cuenta_corriente"){
      // CC: descontar del saldo del agente (anticipo ya dado)
      await dq("agent_account_movements",{method:"POST",token,body:{agent_id:flight.agent_id,type:"deduccion",amount_usd:c,description:`Costo vuelo ${flight.flight_code}`,flight_id:flight.id,date:hoyAR()}});
    }
    // Para Alibaba: NO se registra finance_entry todavía. El admin completa el método de tarjeta y ahí se crea el gasto real.
    // Notification #4: notify admin about flight dispatched
    try{const adm=await dq("profiles",{token,filters:"?role=eq.admin&select=id&limit=1"});const adminId=Array.isArray(adm)&&adm[0]?adm[0].id:null;if(adminId){
      const baseTitle=`Vuelo ${flight.flight_code} despachado`;
      const title=isAlibaba?`💳 ${baseTitle} — Alibaba pendiente de completar`:baseTitle;
      const body=isAlibaba?`Cargá cómo pagaste (TC/débito) para calcular el costo real con comisiones`:`${carrier} - ${tracking}`;
      await dq("notifications",{method:"POST",token,body:{user_id:adminId,portal:"admin",title,body,link:null}});
    }}catch(e){console.error("notif error",e);}
    // El servidor compara lo cobrado con la tarifa cargada y lo deja anotado en el vuelo.
    try{await fetch("/api/aereo/control-tarifa",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({flight_id:flight.id})});}catch(e){console.error("control tarifa",e);}
    setSaving(false);
    onDispatched();
  };
  return <div>
    <button onClick={onBack} style={{fontSize:13,color:"var(--gold)",background:"none",border:"none",cursor:"pointer",fontWeight:600,marginBottom:14,padding:0}}>← {t.tab_active_flights}</button>
    {(()=>{if(flight.status!=="despachado")return null;
      const falta=[!dispatchPhotoUrl&&t.dispatch_photo,!facturaNombre&&t.flight_invoice,flight.cost_battery&&!fotosBat.length&&t.proof_battery,flight.cost_brand&&!fotosMarca.length&&t.proof_brand].filter(Boolean);
      if(!falta.length)return null;
      return <div className="ac-alerta" role="alert" style={{marginBottom:14}}><span style={{fontSize:16}}>⚠</span><span style={{flex:1,fontSize:13,fontWeight:700}}>{t.missing_title}: {falta.join(" · ")}</span></div>;})()}
    <div style={{background:"rgba(var(--ink),0.028)",borderRadius:14,border:"1px solid rgba(var(--ink),0.06)",padding:"1.5rem",marginBottom:16}}>
      <div style={{display:"flex",alignItems:"center",gap:12,marginBottom:14,flexWrap:"wrap"}}>
        <h3 style={{fontSize:18,fontWeight:700,color:"var(--tx)",margin:0,fontFamily:"monospace"}}>{flight.flight_code}</h3>
        {(()=>{const ready=flight.status==="preparando"&&flight.invoice_presented_at;const c=ready?"#22c55e":stColors[flight.status];return <span style={{fontSize:11,fontWeight:700,padding:"3px 10px",borderRadius:4,color:c,background:`${c}20`,border:`1px solid ${c}40`,textTransform:"uppercase"}}>{ready?t.flight_status_listo:t["flight_status_"+flight.status]}</span>;})()}
      </div>
      <div style={{marginBottom:14,display:"flex",justifyContent:"space-between",alignItems:"flex-end",gap:12,flexWrap:"wrap"}}>
        <div>
          <p style={{fontSize:10,fontWeight:700,color:"rgba(var(--ink),0.4)",margin:"0 0 6px",textTransform:"uppercase"}}>{t.invoice}</p>
          {flight.invoice_presented_at?<p style={{fontSize:13,color:"var(--green)",fontWeight:600,margin:0}}>✅ Factura presentada</p>:<p style={{fontSize:13,color:"var(--amber)",margin:0}}>⏳ {t.no_invoice_yet}</p>}
        </div>
        <button onClick={downloadInvoicePdf} style={{padding:"8px 14px",fontSize:12,fontWeight:700,borderRadius:8,border:`1px solid ${GOLD_DEEP}`,background:GOLD_GRADIENT,color:"#0A1628",cursor:"pointer",letterSpacing:"0.04em",boxShadow:GOLD_GLOW,whiteSpace:"nowrap"}}>📄 {t.download_invoice}</button>
      </div>
      {/* Datos de destino completos — lo que el agente necesita para despachar */}
      <div style={{background:"rgba(184,149,106,0.06)",border:"1px solid rgba(184,149,106,0.18)",borderRadius:10,padding:"14px 16px",marginBottom:14}}>
        <p style={{fontSize:10,fontWeight:700,color:"var(--gold)",margin:"0 0 10px",textTransform:"uppercase",letterSpacing:"0.05em"}}>📦 {t.destination}</p>
        {(()=>{const any=flight.dest_name||flight.dest_address||flight.destination_address||flight.dest_phone||flight.dest_email||flight.dest_tax_id||flight.dest_postal_code;if(!any)return <p style={{fontSize:13,color:"var(--amber)",margin:0}}>⏳ {t.no_destination_yet}</p>;
        const row=(lbl,val,copyable)=>val?<div style={{display:"flex",gap:10,padding:"4px 0",fontSize:12,alignItems:"baseline"}}>
          <span style={{minWidth:80,color:"rgba(var(--ink),0.4)",fontWeight:700,fontSize:10,textTransform:"uppercase"}}>{lbl}</span>
          <span style={{color:"var(--tx)",flex:1,wordBreak:"break-word",fontFamily:copyable?"monospace":"inherit"}}>{val}</span>
        </div>:null;
        return <>
          {row(t.dest_name,flight.dest_name)}
          {row(t.dest_taxid,flight.dest_tax_id,true)}
          {row(t.dest_address,flight.dest_address||flight.destination_address)}
          {row(t.dest_postal,flight.dest_postal_code,true)}
          {row(t.dest_phone,flight.dest_phone,true)}
          {row(t.dest_email,flight.dest_email,true)}
        </>;})()}
      </div>
      <p style={{fontSize:11,fontWeight:700,color:"rgba(var(--ink),0.4)",margin:"12px 0 8px",textTransform:"uppercase"}}>{t.operations_in_flight} ({flightOps.length})</p>
      <div style={{background:"rgba(var(--ink),0.04)",borderRadius:8,padding:"10px 14px"}}>
        {flightOps.map(fo=>{const opPkgs=packages.filter(p=>p.operation_id===fo.operation_id);const w=opPkgs.reduce((s,p)=>s+(Number(p.gross_weight_kg||0)*Number(p.quantity||1)),0);const opCode=opPkgs[0]?.operations?.operation_code||"OP";const clientCode=opPkgs[0]?.operations?.clients?.client_code||"";return <div key={fo.id} style={{padding:"10px 0",borderBottom:"1px solid rgba(var(--ink),0.04)"}}>
          <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:opPkgs.length>0?8:0}}>
            <span style={{fontSize:13,fontWeight:600,color:"var(--tx)"}}>{opCode} — {clientCode}</span>
            <span style={{fontSize:12,color:"rgba(var(--ink),0.5)"}}>{w.toLocaleString("es-AR",{minimumFractionDigits:2,maximumFractionDigits:2})} kg{fo.cost_share_usd?` · ${usdF(fo.cost_share_usd)}`:""}</span>
          </div>
          {opPkgs.length>0&&<div style={{paddingLeft:12,borderLeft:"2px solid rgba(184,149,106,0.2)",marginLeft:4}}>
            {opPkgs.map((p,i)=>{const q=Number(p.quantity||1);const gw=Number(p.gross_weight_kg||0);const l=Number(p.length_cm||0),wd=Number(p.width_cm||0),h=Number(p.height_cm||0);const hasDims=l&&wd&&h;const nt=p.national_tracking||"";return <div key={p.id||i} style={{display:"flex",justifyContent:"space-between",alignItems:"center",padding:"6px 0",fontSize:11,color:"rgba(var(--ink),0.7)",gap:10,flexWrap:"wrap"}}>
              <div style={{display:"flex",alignItems:"center",gap:8,flexWrap:"wrap"}}>
                {p.photo_url?<img src={p.photo_url} alt="" onClick={()=>setLightboxPhoto(p.photo_url)} style={{width:38,height:38,objectFit:"cover",borderRadius:6,border:"1px solid rgba(34,197,94,0.4)",cursor:"zoom-in"}}/>:<div style={{width:38,height:38,borderRadius:6,border:"1px dashed rgba(var(--ink),0.12)",display:"flex",alignItems:"center",justifyContent:"center",fontSize:14,color:"rgba(var(--ink),0.25)"}}>📦</div>}
                <span style={{minWidth:22,color:"var(--gold)",fontWeight:700}}>#{p.package_number||i+1}</span>
                {nt&&<span style={{fontFamily:"monospace",background:"rgba(184,149,106,0.1)",padding:"2px 7px",borderRadius:4,color:"var(--gold)",fontSize:10,border:"1px solid rgba(184,149,106,0.2)"}}>{nt}</span>}
                {Array.isArray(p.consolidated_from_trackings)&&p.consolidated_from_trackings.length>0&&<>
                  <span style={{fontSize:10,color:"rgba(var(--ink),0.4)"}}>←</span>
                  {p.consolidated_from_trackings.slice(0,4).map((tr,k)=><span key={k} style={{fontFamily:"monospace",fontSize:10,padding:"2px 6px",borderRadius:4,background:"rgba(96,165,250,0.12)",color:"var(--blue)",border:"1px solid rgba(96,165,250,0.25)"}}>{tr}</span>)}
                  {p.consolidated_from_trackings.length>4&&<span title={p.consolidated_from_trackings.join(", ")} style={{fontSize:10,padding:"2px 6px",borderRadius:4,background:"rgba(var(--ink),0.06)",color:"rgba(var(--ink),0.5)",cursor:"help"}}>+{p.consolidated_from_trackings.length-4}</span>}
                </>}
              </div>
              <span style={{color:"rgba(var(--ink),0.55)",textAlign:"right"}}>{q>1?`${q}× `:""}{hasDims?`${l}×${wd}×${h} cm`:"— cm"}{gw>0?` · ${gw.toLocaleString("es-AR",{minimumFractionDigits:2,maximumFractionDigits:2})} kg`:""}</span>
            </div>;})}
          </div>}
        </div>;})}
      </div>
    </div>
    {invoiceItems.length>0&&<Card title={t.invoice}>
      <div style={{background:"rgba(var(--ink),0.04)",borderRadius:8,padding:"10px 14px"}}>
        <div style={{display:"grid",gridTemplateColumns:"3fr 1fr 1fr 1fr 1fr",gap:8,padding:"6px 0",borderBottom:"1px solid rgba(var(--ink),0.08)",fontSize:10,fontWeight:700,color:"rgba(var(--ink),0.4)",textTransform:"uppercase"}}>
          <span>Descripción</span><span>HS Code</span><span style={{textAlign:"right"}}>Cant.</span><span style={{textAlign:"right"}}>Unit. USD</span><span style={{textAlign:"right"}}>Total</span>
        </div>
        {invoiceItems.map(it=><div key={it.id} style={{display:"grid",gridTemplateColumns:"3fr 1fr 1fr 1fr 1fr",gap:8,padding:"8px 0",borderBottom:"1px solid rgba(var(--ink),0.04)",fontSize:12,color:"rgba(var(--ink),0.85)"}}>
          <span>{it.description}</span>
          <span style={{fontFamily:"monospace"}}>{it.hs_code||"—"}</span>
          <span style={{textAlign:"right"}}>{Number(it.quantity||0)}</span>
          <span style={{textAlign:"right"}}>USD {Number(it.unit_price_declared_usd||0).toLocaleString("es-AR",{minimumFractionDigits:2,maximumFractionDigits:2})}</span>
          <span style={{textAlign:"right",fontWeight:700}}>USD {(Number(it.quantity||0)*Number(it.unit_price_declared_usd||0)).toLocaleString("es-AR",{minimumFractionDigits:2,maximumFractionDigits:2})}</span>
        </div>)}
        <div style={{display:"flex",justifyContent:"space-between",padding:"10px 0 4px",marginTop:4,borderTop:"1px solid rgba(184,149,106,0.3)"}}>
          <span style={{fontSize:12,fontWeight:700,color:"var(--tx)"}}>TOTAL</span>
          <span style={{fontSize:14,fontWeight:700,color:"var(--gold)"}}>USD {invoiceItems.reduce((s,it)=>s+Number(it.quantity||0)*Number(it.unit_price_declared_usd||0),0).toLocaleString("es-AR",{minimumFractionDigits:2,maximumFractionDigits:2})}</span>
        </div>
      </div>
    </Card>}
    {flight.status==="preparando"&&!flight.invoice_presented_at&&<div style={{padding:"14px 18px",background:"rgba(251,191,36,0.08)",border:"1.5px solid rgba(251,191,36,0.25)",borderRadius:10,marginBottom:14}}>
      <p style={{fontSize:13,fontWeight:700,color:"var(--amber)",margin:0}}>⏳ Esperando factura de Argencargo</p>
      <p style={{fontSize:12,color:"rgba(var(--ink),0.5)",margin:"4px 0 0"}}>{t.flight_waiting_msg}</p>
    </div>}
    {flight.status==="preparando"&&flight.invoice_presented_at&&<Card title={t.dispatch_form}>
      {err&&<div style={{padding:"10px 14px",background:"rgba(255,80,80,0.12)",border:"1px solid rgba(255,80,80,0.25)",borderRadius:10,fontSize:13,color:"var(--red)",marginBottom:14}}>{err}</div>}
      <div style={{background:"rgba(184,149,106,0.06)",border:"1px solid rgba(184,149,106,0.15)",borderRadius:8,padding:"10px 14px",marginBottom:14}}>
        <div style={{display:"flex",justifyContent:"space-between",alignItems:"center"}}>
          <span style={{fontSize:12,color:"rgba(var(--ink),0.5)"}}>{t.weight_from_packages}</span>
          <span style={{fontSize:16,fontWeight:700,color:"var(--gold)"}}>{autoWeight.toLocaleString("es-AR",{minimumFractionDigits:2,maximumFractionDigits:2})} kg</span>
        </div>
        {autoFact>autoWeight+0.01&&<div style={{display:"flex",justifyContent:"space-between",alignItems:"center",marginTop:6,paddingTop:6,borderTop:"1px solid rgba(var(--ink),0.06)"}}>
          <span style={{fontSize:11,color:"rgba(var(--ink),0.45)"}}>{t.fact_note}</span>
          <span style={{fontSize:13,fontWeight:700,color:"#fb923c"}}>{autoFact.toLocaleString("es-AR",{minimumFractionDigits:2,maximumFractionDigits:2})} kg</span>
        </div>}
        {computedCost>0&&autoFact>0&&<div style={{display:"flex",justifyContent:"space-between",alignItems:"center",marginTop:6,paddingTop:6,borderTop:"1px solid rgba(var(--ink),0.06)"}}>
          <span style={{fontSize:11,color:"rgba(var(--ink),0.45)"}}>{t.rate_note}</span>
          <span style={{fontSize:13,fontWeight:700,color:"var(--gold)"}}>{usdF(computedCost/autoFact)}/kg fact.</span>
        </div>}
      </div>
      {(()=>{
        const rate=Number(String(costPerKg).replace(",","."))||0;
        const brandAmt=costBrandAmt;
        // Toggle Sí/No con color propio al activar (verde baterías, rojo marcas/sobrepeso)
        const tog=(val,set,onColor)=><div style={{display:"flex",gap:6}}>{[[true,t.opt_yes],[false,t.opt_no]].map(([b,l])=>{
          const active=val===b;
          const col=b?onColor:{fg:"#E8C99B",bg:"rgba(184,149,106,0.16)",bd:"rgba(184,149,106,0.5)"};
          return <button key={String(b)} type="button" onClick={()=>set(b)} style={{flex:1,padding:"10px 12px",fontSize:13.5,fontWeight:800,borderRadius:10,letterSpacing:"0.02em",border:`1.5px solid ${active?col.bd:"rgba(var(--ink),0.1)"}`,background:active?col.bg:"rgba(var(--ink),0.03)",color:active?col.fg:"rgba(var(--ink),0.45)",cursor:"pointer",transition:"all 140ms",boxShadow:active?`0 0 14px ${col.bg}`:"none"}}>{l}</button>;
        })}</div>;
        const VERDE={fg:"#4ade80",bg:"rgba(34,197,94,0.16)",bd:"rgba(34,197,94,0.55)"};
        const ROJO={fg:"#f87171",bg:"rgba(248,113,113,0.14)",bd:"rgba(248,113,113,0.5)"};
        const togCard=(icon,label,extra,val,set,onColor,abajo)=><div style={{flex:1,minWidth:150,padding:"12px 14px",background:"rgba(var(--ink),0.025)",border:"1px solid rgba(var(--ink),0.07)",borderRadius:12,display:"flex",flexDirection:"column"}}>
          <p style={{fontSize:12,fontWeight:700,color:"rgba(var(--ink),0.7)",margin:"0 0 3px",lineHeight:1.35}}>{icon} {label}</p>
          <p style={{fontSize:10.5,color:"rgba(var(--ink),0.4)",margin:"0 0 9px",flex:1}}>{extra}</p>
          {tog(val,set,onColor)}
          {abajo}
        </div>;
        const desgRow=(l,v)=><div style={{display:"flex",justifyContent:"space-between",gap:10,padding:"2px 0"}}><span style={{fontSize:11.5,color:"rgba(var(--ink),0.5)"}}>{l}</span><span style={{fontSize:11.5,fontWeight:700,color:"rgba(var(--ink),0.75)",fontFeatureSettings:'"tnum"',whiteSpace:"nowrap"}}>{v}</span></div>;
        return <>
        <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:"0 14px"}}>
          <AgAdornInp label={t.fact_weight} value={factKgInput} onChange={setFactKgInput} placeholder={kgAuto>0?String(Math.round(kgAuto*100)/100).replace(".",","):"0"} suffix="kg"/>
          <AgAdornInp label={t.cost_per_kg} req value={costPerKg} onChange={(v)=>{setTarifaTocada(true);setCostPerKg(v);}} placeholder="12,59" prefix="USD" suffix="/kg"/>
        </div>
        {pedidoObj&&carrier===pedido&&misTar!==undefined&&(()=>{
          // Cartel de la tarifa cargada: azul si coincide, rojo si la cambió, ámbar si no cargó ese servicio.
          const col=!miTarifa?"251,191,36":tarifaDistinta?"248,113,113":"96,165,250";
          const tx=!miTarifa?"var(--amber)":tarifaDistinta?"#fca5a5":"#bfdbfe";
          return <div style={{display:"flex",alignItems:"center",gap:"10px 16px",flexWrap:"wrap",margin:"-2px 0 16px",padding:"14px 18px",borderRadius:14,border:`1.5px solid rgba(${col},0.6)`,background:`linear-gradient(135deg,rgba(${col},0.2),rgba(${col},0.07))`,boxShadow:`inset 4px 0 0 rgba(${col},0.95), 0 0 22px rgba(${col},0.14)`}}>
            <span style={{flex:"none",width:34,height:34,borderRadius:"50%",display:"flex",alignItems:"center",justifyContent:"center",fontSize:17,fontWeight:900,color:"#0A1628",background:`rgb(${col})`}}>{!miTarifa||tarifaDistinta?"!":"✓"}</span>
            <div style={{flex:"1 1 260px",minWidth:0}}>
              <p style={{margin:0,fontSize:10.5,fontWeight:800,letterSpacing:"0.09em",textTransform:"uppercase",color:`rgba(${col},0.95)`}}>{t.my_rate||"Tu tarifa cargada"}</p>
              <p style={{margin:"3px 0 0",fontSize:14.5,fontWeight:700,lineHeight:1.4,color:tx}}>{!miTarifa?(t.my_rate_none||"No tenés tarifa cargada para este servicio"):<>{carrierPedido(flight.requested_carrier,t)} · {rangoTar}</>}</p>
            </div>
            {miTarifa&&<p style={{margin:0,fontSize:24,fontWeight:900,color:"#fff",fontFeatureSettings:'"tnum"',whiteSpace:"nowrap",letterSpacing:"-0.01em"}}>USD {fmtTar(miTarifa.usd)}<span style={{fontSize:13,fontWeight:700,color:`rgba(${col},0.95)`}}> /kg</span></p>}
            {tarifaDistinta&&<button type="button" onClick={()=>{setTarifaTocada(false);setCostPerKg(fmtTar(miTarifa.usd));}} style={{height:38,padding:"0 16px",borderRadius:10,border:"none",background:"#f87171",color:"#0A1628",fontSize:13,fontWeight:800,cursor:"pointer",fontFamily:"inherit",whiteSpace:"nowrap"}}>{t.use_my_rate||"Usar mi tarifa"}</button>}
          </div>;})()}
        <div style={{display:"flex",gap:12,flexWrap:"wrap",alignItems:"stretch",marginBottom:14}}>
          <div style={{flex:"1 1 420px",display:"flex",gap:10,flexWrap:"wrap"}}>
            {togCard("🔋",t.cost_battery,"+ USD 10",costBattery,(v)=>{setCostBattery(v);setPegarEn(v?"bateria":"foto");},ROJO,costBattery&&<FotosPrueba enTarjeta flightId={flight.id} tipo="bateria" urls={fotosBat} onChange={setFotosBat} token={token} t={t} pegar={pegarEn==="bateria"} onArmar={()=>setPegarEn("bateria")}/>)}
            {togCard("⚖️",t.cost_overweight,t.ow_sub,costOverweight,(v)=>{setCostOverweight(v);if(v&&!owPiezas)setOwPiezas(owAuto>0?String(owAuto):"1");},ROJO,costOverweight&&<div style={{display:"flex",gap:8,marginTop:9}}>
              {[[t.ow_pieces,owPiezas,(v)=>setOwPiezas(v.replace(/\D/g,"").slice(0,3)),"numeric","1"],[t.ow_usd,owUsd,(v)=>{const x=v.replace(/\./g,",").replace(/[^0-9,]/g,"");if(/^\d*,?\d{0,2}$/.test(x)){setOwUsdTocado(true);setOwUsd(x);}},"decimal","0"]].map(([l,val,set,modo,ph])=><label key={l} style={{flex:1,minWidth:0}}>
                <span style={{display:"block",fontSize:10.5,fontWeight:700,color:"rgba(var(--ink),0.5)",marginBottom:3}}>{l}</span>
                <input inputMode={modo} value={val} onChange={e=>set(e.target.value)} placeholder={ph} style={{width:"100%",boxSizing:"border-box",padding:"8px 10px",fontSize:14,fontWeight:700,borderRadius:9,border:`1.5px solid ${val?"rgba(var(--ink),0.14)":"rgba(248,113,113,0.6)"}`,background:"rgba(var(--ink),0.06)",color:"var(--tx)",outline:"none",fontFamily:"inherit",fontFeatureSettings:'"tnum"'}}/>
              </label>)}
            </div>)}
            {togCard("🏷️",t.cost_brand,"+ USD 0,70/kg",costBrand,(v)=>{setCostBrand(v);setPegarEn(v?"marca":"foto");},ROJO,costBrand&&<FotosPrueba enTarjeta flightId={flight.id} tipo="marca" urls={fotosMarca} onChange={setFotosMarca} token={token} t={t} pegar={pegarEn==="marca"} onArmar={()=>setPegarEn("marca")}/>)}
          </div>
          <div style={{flex:"1 1 260px",padding:"14px 18px",background:"linear-gradient(150deg,rgba(34,197,94,0.10),rgba(34,197,94,0.03))",border:"1.5px solid rgba(34,197,94,0.28)",borderRadius:12,display:"flex",flexDirection:"column",justifyContent:"center"}}>
            <p style={{fontSize:11,fontWeight:800,color:"rgba(var(--ink),0.55)",margin:"0 0 2px",textTransform:"uppercase",letterSpacing:"0.06em"}}>{t.cost_computed}</p>
            <p style={{fontSize:26,fontWeight:800,color:computedCost>0?"#4ade80":"rgba(var(--ink),0.35)",margin:"0 0 8px",fontFeatureSettings:'"tnum"'}}>{usdF(computedCost)}</p>
            {computedCost>0&&<div style={{borderTop:"1px solid rgba(var(--ink),0.08)",paddingTop:7}}>
              {desgRow(`${kgParaCosto.toLocaleString("es-AR",{maximumFractionDigits:2})} kg × ${usdF(rate)}/kg`,usdF(costBase))}
              {costBattery&&desgRow(`🔋 ${t.battery_short}`,`+ ${usdF(10)}`)}
              {costBrand&&desgRow(`🏷️ ${t.brand_short} · USD 0,70/kg × ${kgParaCosto.toLocaleString("es-AR",{maximumFractionDigits:2})} kg`,`+ ${usdF(brandAmt)}`)}
              {owAmt>0&&desgRow(`⚖️ ${t.ow_short} · ${owN} × ${usdF(owUsdNum)}`,`+ ${usdF(owAmt)}`)}
            </div>}
          </div>
        </div>
        <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:"0 14px"}}>
          <div style={{marginBottom:14}}><label style={{display:"block",fontSize:12,fontWeight:600,color:"rgba(var(--ink),0.6)",marginBottom:5}}>{t.courier}</label>
            <select value={carrier} onChange={e=>setCarrier(e.target.value)} style={{width:"100%",padding:"11px 14px",fontSize:14,boxSizing:"border-box",border:`1.5px solid ${pedido&&carrier!==pedido?"rgba(248,113,113,0.6)":"rgba(var(--ink),0.12)"}`,borderRadius:10,background:"rgba(var(--ink),0.06)",color:"var(--tx)",outline:"none"}}>
              {["DHL","FedEx","UPS"].map(c=><option key={c} value={c} style={{background:"var(--panel)"}}>{c}</option>)}
            </select>
            {pedido&&<p style={{fontSize:11,margin:"4px 0 0",color:carrier===pedido?"#93c5fd":"#f87171",fontWeight:600}}>{carrier===pedido?`✓ ${t.requested_carrier||"Enviar por"}: ${carrierPedido(flight.requested_carrier,t)}`:`⚠ ${t.requested_carrier_warn||"Argencargo pidió"} ${carrierPedido(flight.requested_carrier,t)}`}</p>}
          </div>
          <div style={{marginBottom:14}}><label style={{display:"block",fontSize:12,fontWeight:600,color:"rgba(var(--ink),0.6)",marginBottom:5}}>{t.payment_method_label}</label>
            <select value={pmtMethod} onChange={e=>setPmtMethod(e.target.value)} style={{width:"100%",padding:"11px 14px",fontSize:14,boxSizing:"border-box",border:"1.5px solid rgba(var(--ink),0.12)",borderRadius:10,background:"rgba(var(--ink),0.06)",color:"var(--tx)",outline:"none"}}>
              <option value="cuenta_corriente" style={{background:"var(--panel)"}}>{t.method_cc}</option>
              <option value="alibaba" style={{background:"var(--panel)"}}>{t.method_alibaba}</option>
            </select>
          </div>
          <div style={{gridColumn:"1 / -1"}}><Inp label={t.intl_tracking} value={tracking} onChange={setTracking} req placeholder="1Z999AA10123456784"/></div>
          <div style={{gridColumn:"1 / -1",marginBottom:14}}>
            <label style={{display:"block",fontSize:12,fontWeight:600,color:"rgba(var(--ink),0.6)",marginBottom:5}}>📷 {t.dispatch_photo}</label>
            <label style={{display:"flex",alignItems:"center",gap:12,padding:"12px 14px",border:`1.5px dashed ${dispatchPhotoUrl?"rgba(34,197,94,0.5)":"rgba(var(--ink),0.18)"}`,borderRadius:10,cursor:"pointer",background:dispatchPhotoUrl?"rgba(34,197,94,0.06)":"rgba(var(--ink),0.03)"}}>
              <input type="file" accept="image/*" style={{display:"none"}} onClick={()=>setPegarEn("foto")} onChange={e=>{subirFotoDespacho(e.target.files?.[0]);e.target.value="";}}/>
              {dispatchPhotoUrl?<>
                <img src={dispatchPhotoUrl} alt="" style={{width:52,height:52,objectFit:"cover",borderRadius:8,border:"1px solid rgba(var(--ink),0.15)"}}/>
                <div style={{flex:1}}><p style={{fontSize:12.5,fontWeight:700,color:"#4ade80",margin:0}}>{t.photo_ok}</p><p style={{fontSize:11,color:"rgba(var(--ink),0.45)",margin:"2px 0 0"}}>{t.photo_change} · {t.paste_photo||"o pegala con ⌘V"}</p></div>
              </>:<>
                <span style={{fontSize:20}}>{subiendoFoto?"⏳":"📎"}</span>
                <p style={{fontSize:11.5,color:"rgba(var(--ink),0.55)",margin:0,lineHeight:1.45}}>{subiendoFoto?"...":<>{t.dispatch_photo_hint} <b style={{color:"var(--gold)"}}>{t.paste_photo||"o pegala con ⌘V"}</b></>}</p>
              </>}
            </label>
          </div>
          <div style={{gridColumn:"1 / -1",marginBottom:14}}>{zonaFactura(false)}{!facturaNombre&&<p style={{fontSize:11.5,fontWeight:700,color:"var(--red)",margin:"6px 0 0"}}>{t.flight_invoice_required}</p>}</div>
        </div>
        </>;})()}
      {!confirmDispatch?<Btn onClick={()=>setConfirmDispatch(true)} disabled={saving||!(computedCost>0)||!tracking||autoWeight<=0||!facturaNombre}>{t.confirm_dispatch}</Btn>:
      <div style={{padding:"14px 18px",background:"rgba(251,191,36,0.1)",border:"1.5px solid rgba(251,191,36,0.35)",borderRadius:10}}>
        <p style={{fontSize:13,color:"var(--amber)",margin:"0 0 12px",fontWeight:600}}>{t.dispatch_warning}</p>
        <div style={{display:"flex",gap:10}}>
          <button onClick={dispatch} disabled={saving} style={{flex:1,padding:"10px",fontSize:13,fontWeight:700,border:"none",borderRadius:8,cursor:saving?"not-allowed":"pointer",background:"rgba(251,191,36,0.25)",color:"var(--amber)"}}>{saving?t.saving:t.confirm}</button>
          <button onClick={()=>setConfirmDispatch(false)} disabled={saving} style={{flex:1,padding:"10px",fontSize:13,fontWeight:700,border:"1.5px solid rgba(var(--ink),0.12)",borderRadius:8,cursor:"pointer",background:"transparent",color:"rgba(var(--ink),0.5)"}}>{t.cancel}</button>
        </div>
      </div>}
    </Card>}
    {flight.status!=="preparando"&&<div style={{padding:"14px 18px",background:"rgba(184,149,106,0.06)",border:"1px solid rgba(184,149,106,0.2)",borderRadius:10}}>
      <p style={{fontSize:11,fontWeight:700,color:"var(--gold)",margin:"0 0 8px",textTransform:"uppercase"}}>{t.dispatch_data}</p>
      <div style={{display:"flex",gap:24,flexWrap:"wrap",fontSize:12,color:"rgba(var(--ink),0.6)"}}>
        <span><strong style={{color:"var(--tx)"}}>{t.total_weight}:</strong> {flight.total_weight_kg} kg</span>
        <span><strong style={{color:"var(--tx)"}}>{t.total_cost}:</strong> {usdF(flight.total_cost_usd)}</span>
        <span><strong style={{color:"var(--tx)"}}>{t.courier}:</strong> {flight.international_carrier}</span>
        <span><strong style={{color:"var(--tx)"}}>{t.intl_tracking}:</strong> {flight.international_tracking}</span>
      </div>
      {(()=>{
        // Desglose de lo que cargó el agente al despachar (23/11/2026, pedido de Ethen): tarifa por kilo y
        // cada recargo, aplique o no, como se ve mientras lo carga. Vuelos viejos sin tarifa: solo el total.
        const kg=Number(flight.total_weight_kg||0),rate=Number(flight.cost_per_kg_usd||0),total=Number(flight.total_cost_usd||0);
        if(!(kg>0&&rate>0))return null;
        const base=Math.round(kg*rate*100)/100,bat=flight.cost_battery?10:0,marca=flight.cost_brand?Math.round(kg*0.70*100)/100:0,owPz=Number(flight.cost_overweight_pieces||0),owU=Number(flight.cost_overweight_usd_pieza||0),ow=owPz>0?(owU>0?Math.round(owPz*owU*100)/100:35):0;
        const otros=Math.round((total-base-bat-marca-ow)*100)/100;
        const kgTxt=kg.toLocaleString("es-AR",{maximumFractionDigits:2});
        const fila=(l,v,on=true,fuerte=false)=><div style={{display:"flex",justifyContent:"space-between",gap:14,padding:fuerte?"7px 0 0":"3px 0",marginTop:fuerte?5:0,borderTop:fuerte?"1px solid rgba(var(--ink),0.1)":"none"}}><span style={{fontSize:fuerte?12.5:12,fontWeight:fuerte?800:500,color:fuerte?"var(--tx)":"rgba(var(--ink),0.6)"}}>{l}</span><span style={{fontSize:fuerte?13.5:12,fontWeight:fuerte?800:700,color:fuerte?"#4ade80":on?"var(--tx)":"rgba(var(--ink),0.35)",fontFeatureSettings:'"tnum"',whiteSpace:"nowrap"}}>{v}</span></div>;
        return <div style={{marginTop:12,maxWidth:460,padding:"10px 14px",borderRadius:10,background:"rgba(var(--ink),0.03)",border:"1px solid rgba(var(--ink),0.08)"}}>
          {fila(`${kgTxt} kg × ${usdF(rate)}/kg`,usdF(base))}
          {fila(`🔋 ${t.cost_battery}`,bat?`+ ${usdF(bat)}`:t.opt_no,!!bat)}
          {fila(`⚖️ ${t.cost_overweight}${owU>0?` · ${owPz} × ${usdF(owU)}`:""}`,ow?`+ ${usdF(ow)}`:t.opt_no,!!ow)}
          {fila(`🏷️ ${t.cost_brand}${marca?` · USD 0,70/kg × ${kgTxt} kg`:""}`,marca?`+ ${usdF(marca)}`:t.opt_no,!!marca)}
          {Math.abs(otros)>=0.01&&fila(t.cost_other,`${otros>0?"+":"−"} ${usdF(Math.abs(otros))}`)}
          {fila(t.cost_computed,usdF(total),true,true)}
        </div>;})()}
      {(flight.cost_battery||flight.cost_brand)&&<div style={{display:"grid",gap:8,marginTop:12}}>
        {flight.cost_battery&&<FotosPrueba flightId={flight.id} tipo="bateria" urls={fotosBat} falta onChange={u=>{setFotosBat(u);onPrueba?.("battery_photo_urls",u);}} token={token} t={t}/>}
        {flight.cost_brand&&<FotosPrueba flightId={flight.id} tipo="marca" urls={fotosMarca} falta onChange={u=>{setFotosMarca(u);onPrueba?.("brand_photo_urls",u);}} token={token} t={t}/>}
      </div>}
      <div style={{marginTop:12}}>
        <label style={{display:"block",fontSize:11,fontWeight:700,color:"var(--gold)",marginBottom:5,textTransform:"uppercase"}}>📷 {t.dispatch_photo}</label>
        <label style={{display:"flex",alignItems:"center",gap:12,padding:"11px 13px",border:`1.5px dashed ${dispatchPhotoUrl?"rgba(34,197,94,0.5)":"rgba(var(--ink),0.18)"}`,borderRadius:10,cursor:"pointer",background:dispatchPhotoUrl?"rgba(34,197,94,0.06)":"rgba(var(--ink),0.03)"}}>
          <input type="file" accept="image/*" style={{display:"none"}} onClick={()=>setPegarEn("foto")} onChange={e=>{subirFotoDespacho(e.target.files?.[0]);e.target.value="";}}/>
          {dispatchPhotoUrl?<>
            <img src={dispatchPhotoUrl} alt="" onClick={e=>{e.preventDefault();setLightboxPhoto(dispatchPhotoUrl);}} style={{width:52,height:52,objectFit:"cover",borderRadius:8,border:"1px solid rgba(var(--ink),0.15)",cursor:"zoom-in"}}/>
            <div style={{flex:1}}><p style={{fontSize:12.5,fontWeight:700,color:"#4ade80",margin:0}}>{t.photo_ok}</p><p style={{fontSize:11,color:"rgba(var(--ink),0.45)",margin:"2px 0 0"}}>{t.photo_change} · {t.paste_photo||"o pegala con ⌘V"}</p></div>
          </>:<>
            <span style={{fontSize:20}}>{subiendoFoto?"⏳":"📎"}</span>
            <p style={{fontSize:11.5,color:"rgba(var(--ink),0.55)",margin:0,lineHeight:1.45}}>{subiendoFoto?"...":<>{t.dispatch_photo_hint} <b style={{color:"var(--gold)"}}>{t.paste_photo||"o pegala con ⌘V"}</b></>}</p>
          </>}
        </label>
      </div>
      {zonaFactura(true)}
    </div>}
    {lightboxPhoto&&<div onClick={()=>setLightboxPhoto(null)} style={{position:"fixed",inset:0,background:"rgba(0,0,0,0.92)",zIndex:9999,display:"flex",alignItems:"center",justifyContent:"center",padding:20,cursor:"zoom-out"}}>
      <button onClick={(e)=>{e.stopPropagation();setLightboxPhoto(null);}} style={{position:"absolute",top:20,right:20,padding:"8px 16px",fontSize:13,fontWeight:700,borderRadius:8,border:"1px solid rgba(var(--ink),0.2)",background:"rgba(0,0,0,0.5)",color:"var(--tx)",cursor:"pointer"}}>✕</button>
      <img src={lightboxPhoto} alt="" onClick={(e)=>e.stopPropagation()} style={{maxWidth:"95vw",maxHeight:"95vh",objectFit:"contain",borderRadius:8,boxShadow:"0 20px 60px rgba(0,0,0,0.7)"}}/>
    </div>}
  </div>;
}

function NotifBell({token,t}){
  const [open,setOpen]=useState(false);
  const [notifs,setNotifs]=useState([]);
  const [unread,setUnread]=useState(0);
  const load=async()=>{
    const r=await dq("notifications",{token,filters:"?portal=eq.agente&select=*&order=created_at.desc&limit=20"});
    const arr=Array.isArray(r)?r:[];setNotifs(arr);setUnread(arr.filter(n=>!n.read).length);
  };
  useEffect(()=>{load();const iv=setInterval(()=>{if(!document.hidden)load();},120000);return()=>clearInterval(iv);},[token]);
  const markRead=async(id)=>{await dq("notifications",{method:"PATCH",token,filters:`?id=eq.${id}`,body:{read:true}});load();};
  const markAllRead=async()=>{const ids=notifs.filter(n=>!n.read).map(n=>n.id);if(ids.length===0)return;await dq("notifications",{method:"PATCH",token,filters:`?id=in.(${ids.join(",")})`,body:{read:true}});setNotifs(p=>p.map(n=>({...n,read:true})));setUnread(0);};
  return <div style={{position:"relative"}}>
    <button onClick={()=>setOpen(!open)} className="ac-ico" style={{position:"relative",color:"rgba(var(--ink),0.75)"}}>
      <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.73 21a2 2 0 0 1-3.46 0"/></svg>
      {unread>0&&<span style={{position:"absolute",top:2,right:2,background:"#ff4444",color:"#fff",fontSize:9,fontWeight:700,borderRadius:10,minWidth:16,height:16,display:"flex",alignItems:"center",justifyContent:"center",padding:"0 4px"}}>{unread}</span>}
    </button>
    {open&&<div style={{position:"fixed",right:16,top:70,width:"min(340px, calc(100vw - 32px))",maxHeight:400,overflow:"auto",background:"var(--panel)",border:"1.5px solid rgba(184,149,106,0.3)",borderRadius:12,boxShadow:"0 10px 40px rgba(0,0,0,0.5)",zIndex:1000}}>
      <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",padding:"10px 14px",borderBottom:"1px solid rgba(var(--ink),0.08)"}}>
        <span style={{fontSize:12,fontWeight:700,color:"var(--tx)"}}>{t?.notifications||"Notificaciones"}</span>
        {unread>0&&<button onClick={markAllRead} style={{fontSize:10,color:"var(--gold)",background:"none",border:"none",cursor:"pointer",fontWeight:600}}>{t?.mark_all_read||"Marcar todas leídas"}</button>}
      </div>
      {notifs.length===0?<p style={{padding:"2rem",textAlign:"center",color:"rgba(var(--ink),0.4)",fontSize:12,margin:0}}>{t?.no_notifs||"Sin notificaciones"}</p>:
      notifs.map(n=><div key={n.id} onClick={()=>{markRead(n.id);setOpen(false);if(n.link)window.location.search=n.link;}} style={{padding:"10px 14px",borderBottom:"1px solid rgba(var(--ink),0.04)",cursor:n.link?"pointer":"default",background:n.read?"transparent":"rgba(184,149,106,0.06)"}}>
        <p style={{fontSize:12,fontWeight:n.read?400:700,color:n.read?"rgba(var(--ink),0.5)":"var(--tx)",margin:"0 0 2px"}}>{n.title}</p>
        {n.body&&<p style={{fontSize:11,color:"rgba(var(--ink),0.4)",margin:"0 0 2px"}}>{n.body}</p>}
        <p style={{fontSize:10,color:"rgba(var(--ink),0.3)",margin:0}}>{new Date(n.created_at).toLocaleString("es-AR",{day:"2-digit",month:"short",hour:"2-digit",minute:"2-digit"})}</p>
      </div>)}
    </div>}
  </div>;
}

function SimpleShell({children,lang,setLang,t,onLogout,token,theme,setTheme,tabs,tab,setTab,onTutorial}){
  const light=theme==="light";
  return <div style={{minHeight:"100vh",fontFamily:"'Inter','Segoe UI','Helvetica Neue',Arial,sans-serif"}}>
    <OfflineStatusBar token={token} lang={lang}/>
    <div className="ac-isla">
      <div className="ac-isla-side"><img src={LOGO} alt="Argencargo" className="ac-logo" style={{height:26,objectFit:"contain",flexShrink:0,filter:"drop-shadow(0 2px 12px rgba(184,149,106,0.22))"}}/></div>
      {tabs&&<div className="ac-isla-tabs">{tabs.map(tb=><button key={tb.k} className={`ac-isla-tab${tab===tb.k?" on":""}`} onClick={()=>setTab(tb.k)}>{tb.l}{tb.n!==undefined&&tb.n>0&&<span className="n">{tb.n}</span>}</button>)}</div>}
      <div className="ac-isla-side r"><div className="ac-isla-ctl">
        {token&&<NotifBell token={token} t={t}/>}
        {onTutorial&&<button className="ac-ico" onClick={onTutorial} title={t.tutorial} aria-label={t.tutorial}>🎓</button>}
        <LangToggle lang={lang} setLang={setLang}/>
        {setTheme&&<button className="ac-ico" onClick={()=>setTheme(light?"dark":"light")} title={light?t.theme_dark:t.theme_light} aria-label={light?t.theme_dark:t.theme_light}>{light?"🌙":"☀️"}</button>}
        <button className="ac-ico" onClick={onLogout} title={t.logout} aria-label={t.logout}>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><path d="M16 17l5-5-5-5"/><path d="M21 12H9"/></svg>
        </button>
      </div></div>
    </div>
    <div className="ac-agente-main">{children}</div>
  </div>;
}

// Modal de reempaque (versión simplificada para agentes que no usan UIs complejas):
// no edita los bultos viejos. Hace WIPE: el agente carga los nuevos bultos desde cero.
// Los nuevos bultos preservan los national_tracking originales unidos con " + "
// (ej: "SF1234 + SF5678") para que el cliente y el sistema sigan reconociendo los códigos.
function RepackModal({opId,request,packages,divisor,token,userId,t,onClose,onDone}){
  const opCode=request?.operations?.operation_code||"OP";
  const [newBultos,setNewBultos]=useState([{weight:"",length:"",width:"",height:""}]);
  const [notes,setNotes]=useState("");
  const [saving,setSaving]=useState(false);
  const [confirmStep,setConfirmStep]=useState(false);
  const calcBillable=(arr)=>arr.reduce((s,b)=>{const gw=Number(b.weight||0),l=Number(b.length||0),w=Number(b.width||0),h=Number(b.height||0);const br=gw;const v=l&&w&&h?((l*w*h)/divisor):0;return s+Math.max(br,v);},0);
  const before=Number(request?.original_billable_kg||0);
  const after=calcBillable(newBultos);
  const delta=before-after;
  const ch=(i,f,v)=>setNewBultos(p=>p.map((b,j)=>j===i?{...b,[f]:v}:b));
  const addBulto=()=>setNewBultos(p=>[...p,{weight:"",length:"",width:"",height:""}]);
  const rmBulto=(i)=>setNewBultos(p=>p.length>1?p.filter((_,j)=>j!==i):p);
  // Listado de trackings originales (sin REPACK-* viejos por si se reempaca dos veces).
  // Sin repetidos: varios bultos originales suelen compartir tracking, y si ya hubo un reempaque
  // vienen unidos con " + ". Se aplana y se deja cada código una sola vez.
  const origTrackingsList=[...new Set((packages||[]).flatMap(p=>String(p.national_tracking||"").split(" + ")).map(t=>t.trim()).filter(t=>t&&!t.startsWith("REPACK-")))];
  // Tracking del nuevo bulto: los originales unidos con " + " (mismo string en todos los nuevos bultos si hay varios).
  // Esto preserva los códigos de seguimiento que el cliente y el sistema ya conocían.
  const mergedTracking=origTrackingsList.length>0?origTrackingsList.join(" + "):"";
  const refFor=(i)=>mergedTracking||`Bulto ${i+1}`;
  const allComplete=newBultos.every(b=>Number(b.weight)>0&&Number(b.length)>0&&Number(b.width)>0&&Number(b.height)>0);
  const save=async()=>{
    if(!await confirmDialog(`Vas a REEMPLAZAR los ${packages.length} bultos viejos por estos ${newBultos.length} nuevos.\n\nEsta acción no se puede deshacer. ¿Confirmás?`))return;
    setSaving(true);
    try{
      // 1. DELETE TODOS los bultos viejos de esta op
      for(const p of packages){
        await dq("operation_packages",{method:"DELETE",token,filters:`?id=eq.${p.id}`});
      }
      // 2. INSERT los nuevos con tracking = originales unidos con " + " + array consolidated_from_trackings
      let nn=0;
      for(const b of newBultos){
        nn++;
        await dq("operation_packages",{method:"POST",token,body:{
          operation_id:opId,package_number:nn,quantity:1,client_id:packages[0]?.client_id||null,registered_by_agent_id:userId,origin:packages[0]?.origin||null,
          gross_weight_kg:Number(b.weight),length_cm:Number(b.length),width_cm:Number(b.width),height_cm:Number(b.height),
          national_tracking:mergedTracking||null,
          consolidated_from_trackings:origTrackingsList.length>0?origTrackingsList:null,
        }});
      }
      // 3. Marcar request como done
      if(request?.id){
        const newSnapshot=newBultos.map((b,i)=>({package_number:i+1,quantity:1,gross_weight_kg:Number(b.weight)||null,length_cm:Number(b.length)||null,width_cm:Number(b.width)||null,height_cm:Number(b.height)||null,national_tracking:mergedTracking||null}));
        await dq("repack_requests",{method:"PATCH",token,filters:`?id=eq.${request.id}`,body:{status:"done",new_billable_kg:Math.round((after)*100)/100,new_pkg_count:newBultos.length,agent_notes:notes||null,completed_at:new Date().toISOString(),completed_by:userId,new_packages_snapshot:newSnapshot}});
      }
      // 4. Log en comunicaciones
      try{await dq("op_communications",{method:"POST",token,body:{operation_id:opId,type:"note",content:`✅ Reempaque completado.\nPeso facturable: ${before.toLocaleString("es-AR",{minimumFractionDigits:2,maximumFractionDigits:2})} kg → ${after.toLocaleString("es-AR",{minimumFractionDigits:2,maximumFractionDigits:2})} kg${delta>0?` (−${delta.toLocaleString("es-AR",{minimumFractionDigits:2,maximumFractionDigits:2})} kg)`:""}\nBultos: ${packages.length} → ${newBultos.length}${notes?`\nNotas: ${notes}`:""}`}});}catch(e){}
      // 5. Push al admin
      try{
        const adm=await dq("profiles",{token,filters:"?role=eq.admin&select=id&limit=1"});
        const adminId=Array.isArray(adm)&&adm[0]?adm[0].id:null;
        if(adminId){fetch("/api/push/send",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({user_id:adminId,portal:"admin",title:`✅ Reempaque ${opCode}`,body:`${before.toFixed(1)} kg → ${after.toFixed(1)} kg${delta>0?` (−${delta.toFixed(1)} kg)`:""} · ${newBultos.length} bultos`,url:"/admin"})}).catch(()=>{});}
      }catch(e){}
      onDone();
    }catch(e){toast("Error: "+e.message,"error");setSaving(false);}
  };
  return <div onClick={onClose} style={{position:"fixed",inset:0,background:"rgba(0,0,0,0.75)",backdropFilter:"blur(8px)",zIndex:9999,display:"flex",alignItems:"flex-start",justifyContent:"center",padding:"4vh 16px",overflowY:"auto"}}>
    <div onClick={e=>e.stopPropagation()} style={{maxWidth:680,width:"100%",background:"var(--panel)",border:"2px solid rgba(184,149,106,0.5)",borderRadius:14,padding:"22px 24px",boxShadow:"0 24px 80px rgba(0,0,0,0.8)"}}>
      <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:14,gap:12}}>
        <h3 style={{fontSize:18,fontWeight:700,color:"var(--tx)",margin:0}}>🔄 Reempaquetar {opCode}</h3>
        <button onClick={onClose} style={{fontSize:20,background:"transparent",border:"none",color:"rgba(var(--ink),0.5)",cursor:"pointer"}}>✕</button>
      </div>

      {/* Instrucciones explícitas en español + chino para que el agente no se trabe */}
      <div style={{padding:"12px 14px",background:"rgba(251,191,36,0.10)",border:"1.5px solid rgba(251,191,36,0.35)",borderRadius:10,marginBottom:14}}>
        <p style={{fontSize:13,color:"var(--amber)",margin:0,fontWeight:700}}>📋 Instrucciones / 操作说明</p>
        <ol style={{fontSize:12,color:"rgba(var(--ink),0.85)",margin:"6px 0 0",paddingLeft:18,lineHeight:1.6}}>
          <li>Reempaquetá las cajas físicamente / 重新打包</li>
          <li>Pegá o escribí los tracking originales en la caja nueva — los códigos que vienen del proveedor se conservan / 在新箱子上保留原始追踪号</li>
          <li>Cargá <strong>peso y medidas</strong> de cada caja nueva acá / 输入每个新箱子的重量和尺寸</li>
          <li>Tocá <strong>"Reemplazar bultos"</strong> — los bultos viejos se borran solos / 点击替换 — 旧箱子会自动删除</li>
        </ol>
      </div>

      {request?.reason&&<div style={{padding:"8px 12px",background:"rgba(var(--ink),0.04)",border:"1px solid rgba(var(--ink),0.08)",borderRadius:8,marginBottom:14}}>
        <p style={{fontSize:10,color:"rgba(var(--ink),0.45)",margin:0,fontWeight:700,textTransform:"uppercase"}}>Motivo del pedido / 原因:</p>
        <p style={{fontSize:12,color:"var(--tx)",margin:"3px 0 0"}}>{request.reason}</p>
      </div>}

      {/* Comparación */}
      <div style={{display:"flex",gap:10,marginBottom:14,flexWrap:"wrap"}}>
        <div style={{flex:1,minWidth:120,padding:"10px 12px",background:"rgba(var(--ink),0.04)",border:"1px solid rgba(var(--ink),0.08)",borderRadius:8}}>
          <p style={{fontSize:9,fontWeight:700,color:"rgba(var(--ink),0.45)",margin:0,textTransform:"uppercase"}}>Antes / 之前</p>
          <p style={{fontSize:16,fontWeight:700,color:"var(--tx)",margin:"3px 0 0"}}>{before.toLocaleString("es-AR",{minimumFractionDigits:2,maximumFractionDigits:2})} kg · {packages.length} bultos</p>
        </div>
        <div style={{flex:1,minWidth:120,padding:"10px 12px",background:delta>0?"rgba(34,197,94,0.08)":"rgba(var(--ink),0.04)",border:`1px solid ${delta>0?"rgba(34,197,94,0.3)":"rgba(var(--ink),0.08)"}`,borderRadius:8}}>
          <p style={{fontSize:9,fontWeight:700,color:"rgba(var(--ink),0.45)",margin:0,textTransform:"uppercase"}}>Ahora / 现在</p>
          <p style={{fontSize:16,fontWeight:700,color:delta>0?"#22c55e":"var(--tx)",margin:"3px 0 0"}}>{after.toLocaleString("es-AR",{minimumFractionDigits:2,maximumFractionDigits:2})} kg · {newBultos.length} bultos {delta>0&&<span style={{fontSize:11,fontWeight:600,color:"var(--green)"}}>(−{delta.toFixed(1)})</span>}</p>
        </div>
      </div>

      {/* Lista de bultos nuevos */}
      <p style={{fontSize:11,fontWeight:700,color:"rgba(var(--ink),0.5)",margin:"0 0 8px",textTransform:"uppercase",letterSpacing:"0.04em"}}>📦 Nuevos bultos / 新箱子 ({newBultos.length})</p>
      {newBultos.map((b,i)=><div key={i} style={{background:"rgba(34,197,94,0.04)",border:"1.5px solid rgba(34,197,94,0.25)",borderRadius:10,padding:"12px 14px",marginBottom:8}}>
        <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:8,gap:8,flexWrap:"wrap"}}>
          <div style={{display:"flex",alignItems:"center",gap:8}}>
            <span style={{fontSize:11,fontWeight:700,color:"var(--green)",background:"rgba(34,197,94,0.15)",padding:"3px 8px",borderRadius:5}}>Caja {i+1} / 箱 {i+1}</span>
            {origTrackingsList.length>0&&<span title={`Trackings originales que se preservan: ${mergedTracking}`} style={{fontSize:10.5,fontWeight:600,fontFamily:"monospace",color:"var(--blue)",background:"rgba(96,165,250,0.10)",padding:"3px 8px",borderRadius:5,border:"1px solid rgba(96,165,250,0.25)",maxWidth:280,overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap"}}>📎 {origTrackingsList.length===1?origTrackingsList[0]:`${origTrackingsList[0]} +${origTrackingsList.length-1}`}</span>}
          </div>
          {newBultos.length>1&&<button onClick={()=>rmBulto(i)} style={{fontSize:10,padding:"3px 8px",borderRadius:4,border:"1px solid rgba(255,80,80,0.25)",background:"rgba(255,80,80,0.08)",color:"var(--red)",cursor:"pointer"}}>✕</button>}
        </div>
        <div style={{display:"grid",gridTemplateColumns:"1fr 1fr 1fr 1fr",gap:8}}>
          <Inp label="Peso kg / 重量" type="number" value={b.weight} onChange={v=>ch(i,"weight",v)}/>
          <Inp label="Largo cm / 长" type="number" value={b.length} onChange={v=>ch(i,"length",v)}/>
          <Inp label="Ancho cm / 宽" type="number" value={b.width} onChange={v=>ch(i,"width",v)}/>
          <Inp label="Alto cm / 高" type="number" value={b.height} onChange={v=>ch(i,"height",v)}/>
        </div>
      </div>)}

      <button onClick={addBulto} style={{padding:"10px 14px",fontSize:13,fontWeight:700,borderRadius:8,border:"1.5px dashed rgba(34,197,94,0.4)",background:"rgba(34,197,94,0.05)",color:"var(--green)",cursor:"pointer",marginBottom:14,width:"100%"}}>+ Agregar otra caja / 增加另一个箱子</button>

      <div style={{marginBottom:14}}>
        <label style={{display:"block",fontSize:11,fontWeight:600,color:"rgba(var(--ink),0.55)",marginBottom:4,textTransform:"uppercase",letterSpacing:"0.04em"}}>Notas / 备注 (opcional)</label>
        <textarea value={notes} onChange={e=>setNotes(e.target.value)} placeholder="Ej: combiné 6 cajas en 4..." rows={2} style={{width:"100%",padding:"8px 12px",fontSize:12,boxSizing:"border-box",border:"1px solid rgba(var(--ink),0.12)",borderRadius:8,background:"rgba(0,0,0,0.2)",color:"var(--tx)",outline:"none",fontFamily:"inherit",resize:"vertical"}}/>
      </div>

      <div style={{display:"flex",justifyContent:"flex-end",gap:8,flexWrap:"wrap"}}>
        <button onClick={onClose} style={{padding:"9px 16px",fontSize:12,fontWeight:600,borderRadius:8,border:"1px solid rgba(var(--ink),0.12)",background:"transparent",color:"rgba(var(--ink),0.6)",cursor:"pointer"}}>Cancelar / 取消</button>
        <button onClick={save} disabled={saving||!allComplete} title={!allComplete?"Cargá peso y medidas en todas las cajas":""} style={{padding:"10px 22px",fontSize:13,fontWeight:700,borderRadius:8,border:`1px solid ${GOLD_DEEP}`,background:saving||!allComplete?"rgba(var(--ink),0.05)":GOLD_GRADIENT,color:saving||!allComplete?"rgba(var(--ink),0.4)":"#0A1628",cursor:saving?"wait":(allComplete?"pointer":"not-allowed")}}>{saving?"Guardando...":"✓ Reemplazar bultos / 替换箱子"}</button>
      </div>
    </div>
  </div>;
}

// Botón "📷 Escanear" — saca foto al sticker, OCR via OpenAI Vision, autocompleta tracking
function TrackingScanButton({onDetected,t}){
  const [scanning,setScanning]=useState(false);
  const ref=useRef(null);
  const handleFile=async(file)=>{
    if(!file)return;setScanning(true);
    try{
      const reader=new FileReader();
      const dataUrl=await new Promise((res,rej)=>{reader.onload=()=>res(reader.result);reader.onerror=rej;reader.readAsDataURL(file);});
      const r=await fetch("/api/ocr-tracking",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({image_base64:dataUrl})});
      const j=await r.json();
      if(j?.tracking){onDetected(j.tracking);toast(`✅ ${t.scan_detected||"Detectado"}: ${j.tracking}`,"success");}
      else{toast(`⚠️ ${t.scan_not_found||"No se detectó tracking. Cargalo a mano."}`,"error");}
    }catch(e){toast("❌ "+e.message,"error");}
    setScanning(false);
    if(ref.current)ref.current.value="";
  };
  return <>
    <input ref={ref} type="file" accept="image/*" capture="environment" onChange={e=>handleFile(e.target.files?.[0])} style={{display:"none"}}/>
    <button type="button" onClick={()=>ref.current?.click()} disabled={scanning} title={t.scan_tracking||"Escanear tracking con foto"} style={{padding:"10px 14px",fontSize:12,fontWeight:600,borderRadius:10,border:`1px solid ${scanning?"rgba(var(--ink),0.1)":"rgba(91,155,213,0.4)"}`,background:scanning?"rgba(var(--ink),0.04)":"rgba(91,155,213,0.1)",color:scanning?"rgba(var(--ink),0.4)":"#5b9bd5",cursor:scanning?"wait":"pointer",whiteSpace:"nowrap",height:42,boxSizing:"border-box"}}>{scanning?"…":"📷 "+(t.scan||"Escanear")}</button>
  </>;
}

// Configuración de Web Push notifications del agente (sin terceros, gratis, funciona en China)
// Hook reutilizable: estado de notificaciones + auto-subscribe si permission ya está granted
function usePushStatus(token){
  const [supported,setSupported]=useState(false);
  const [permission,setPermission]=useState("default");
  const [subscribed,setSubscribed]=useState(false);
  const VAPID_PUB=typeof process!=="undefined"?(process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY||""):"";
  useEffect(()=>{
    if(typeof window==="undefined")return;
    const ok="serviceWorker"in navigator&&"PushManager"in window&&"Notification"in window;
    setSupported(ok);
    if(!ok)return;
    setPermission(Notification.permission);
    navigator.serviceWorker.ready.then(reg=>reg.pushManager.getSubscription()).then(async sub=>{
      setSubscribed(!!sub);
      // Auto-subscribe si permission ya está granted pero no hay subscription (re-instaló app, limpió datos, etc.)
      if(!sub&&Notification.permission==="granted"&&VAPID_PUB&&token){
        try{
          const urlBase64ToUint8Array=(b64)=>{const pad="=".repeat((4-b64.length%4)%4);const s=(b64+pad).replace(/-/g,"+").replace(/_/g,"/");const raw=atob(s);const out=new Uint8Array(raw.length);for(let i=0;i<raw.length;i++)out[i]=raw.charCodeAt(i);return out;};
          const reg2=await navigator.serviceWorker.ready;
          const newSub=await reg2.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:urlBase64ToUint8Array(VAPID_PUB)});
          await fetch("/api/push/subscribe",{method:"POST",headers:{"Content-Type":"application/json",Authorization:`Bearer ${token}`},body:JSON.stringify({subscription:newSub.toJSON(),portal:"agente"})});
          setSubscribed(true);
        }catch(e){}
      }
    }).catch(()=>{});
  },[token]);
  return {supported,permission,subscribed,setSubscribed,setPermission,VAPID_PUB};
}

// Banner persistente arriba del Dashboard cuando notifs no están activas
function PushNagBanner({token,t}){
  const {supported,permission,subscribed,setSubscribed,setPermission,VAPID_PUB}=usePushStatus(token);
  const [busy,setBusy]=useState(false);
  // Detectar plataforma y standalone (PWA instalada vs navegador)
  const ua=typeof navigator!=="undefined"?navigator.userAgent:"";
  const isIOS=typeof window!=="undefined"&&/iPad|iPhone|iPod/.test(ua)&&!window.MSStream;
  const isAndroid=/Android/i.test(ua);
  const isStandalone=typeof window!=="undefined"&&(window.matchMedia?.("(display-mode: standalone)").matches||window.navigator.standalone===true);
  const iosNeedsInstall=isIOS&&!isStandalone;
  // Android: detectar si se puede instalar (beforeinstallprompt event de Chrome)
  const [installPromptEvent,setInstallPromptEvent]=useState(null);
  useEffect(()=>{
    if(typeof window==="undefined")return;
    const handler=(e)=>{e.preventDefault();setInstallPromptEvent(e);};
    window.addEventListener("beforeinstallprompt",handler);
    return()=>window.removeEventListener("beforeinstallprompt",handler);
  },[]);
  const androidNeedsInstall=isAndroid&&!isStandalone;
  const triggerInstall=async()=>{
    if(!installPromptEvent)return;
    installPromptEvent.prompt();
    await installPromptEvent.userChoice;
    setInstallPromptEvent(null);
  };
  // Auto-mostrar prompt 2s después de cargar (solo si permission===default Y no es iOS sin instalar)
  useEffect(()=>{
    if(!supported||subscribed||permission!=="default"||!VAPID_PUB||!token||iosNeedsInstall||androidNeedsInstall)return;
    const tm=setTimeout(()=>activate(),2000);
    return()=>clearTimeout(tm);
  },[supported,subscribed,permission,VAPID_PUB,token,iosNeedsInstall,androidNeedsInstall]);
  const activate=async()=>{
    if(!VAPID_PUB){return;}
    setBusy(true);
    try{
      let perm=Notification.permission;
      if(perm==="default"){perm=await Notification.requestPermission();setPermission(perm);}
      if(perm!=="granted"){setBusy(false);return;}
      const urlBase64ToUint8Array=(b64)=>{const pad="=".repeat((4-b64.length%4)%4);const s=(b64+pad).replace(/-/g,"+").replace(/_/g,"/");const raw=atob(s);const out=new Uint8Array(raw.length);for(let i=0;i<raw.length;i++)out[i]=raw.charCodeAt(i);return out;};
      const reg=await navigator.serviceWorker.ready;
      const sub=await reg.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:urlBase64ToUint8Array(VAPID_PUB)});
      await fetch("/api/push/subscribe",{method:"POST",headers:{"Content-Type":"application/json",Authorization:`Bearer ${token}`},body:JSON.stringify({subscription:sub.toJSON(),portal:"agente"})});
      setSubscribed(true);
    }catch(e){}
    setBusy(false);
  };
  if(subscribed)return null;
  // Caso especial Android: si no está instalada, mostrar instrucciones / botón nativo
  if(androidNeedsInstall){
    return <div style={{background:"linear-gradient(135deg,rgba(91,155,213,0.18),rgba(91,155,213,0.05))",border:"1.5px solid rgba(91,155,213,0.5)",borderRadius:12,padding:"14px 18px",marginBottom:16}}>
      <div style={{display:"flex",alignItems:"center",gap:12,marginBottom:installPromptEvent?12:8}}>
        <span style={{fontSize:24}}>📲</span>
        <div style={{flex:1}}>
          <p style={{fontSize:14,fontWeight:700,color:"var(--tx)",margin:0}}>{t.push_android_install_title||"Instalá la app en tu pantalla de inicio"}</p>
          <p style={{fontSize:12,color:"rgba(var(--ink),0.75)",margin:"3px 0 0",lineHeight:1.5}}>{t.push_android_install_msg||"Para recibir notificaciones, primero instalá la app desde Chrome."}</p>
        </div>
      </div>
      {installPromptEvent?<button onClick={triggerInstall} style={{padding:"10px 18px",fontSize:13,fontWeight:700,borderRadius:8,border:`1px solid ${GOLD_DEEP}`,background:GOLD_GRADIENT,color:"#0A1628",cursor:"pointer"}}>{t.push_android_install_btn||"📥 Instalar app"}</button>:<ol style={{margin:"8px 0 0",paddingLeft:24,fontSize:12,color:"rgba(var(--ink),0.85)",lineHeight:1.7}}>
        <li>{t.push_android_step1||"Tocá los 3 puntos arriba a la derecha en Chrome"} <strong style={{display:"inline-block",padding:"0 6px",border:"1px solid rgba(var(--ink),0.4)",borderRadius:3,fontSize:10,marginLeft:4,verticalAlign:"middle"}}>⋮</strong></li>
        <li>{t.push_android_step2||"Tocá «Instalar app» o «Agregar a pantalla principal»"}</li>
        <li>{t.push_android_step3||"Abrí Argencargo desde el ícono que apareció — NO desde Chrome"}</li>
        <li>{t.push_android_step4||"Volvé acá y se activarán las notificaciones automáticamente"}</li>
      </ol>}
    </div>;
  }
  // Caso especial iOS: necesita instalar PWA primero antes de poder activar push
  if(iosNeedsInstall){
    return <div style={{background:"linear-gradient(135deg,rgba(91,155,213,0.18),rgba(91,155,213,0.05))",border:"1.5px solid rgba(91,155,213,0.5)",borderRadius:12,padding:"14px 18px",marginBottom:16}}>
      <div style={{display:"flex",alignItems:"center",gap:12,marginBottom:8}}>
        <span style={{fontSize:24}}>📲</span>
        <div style={{flex:1}}>
          <p style={{fontSize:14,fontWeight:700,color:"var(--tx)",margin:0}}>{t.push_ios_install_title||"Instalá la app en tu pantalla de inicio"}</p>
          <p style={{fontSize:12,color:"rgba(var(--ink),0.75)",margin:"3px 0 0",lineHeight:1.5}}>{t.push_ios_install_msg||"En iPhone, las notificaciones solo funcionan después de instalar la app desde el menú compartir."}</p>
        </div>
      </div>
      <ol style={{margin:"8px 0 0",paddingLeft:24,fontSize:12,color:"rgba(var(--ink),0.85)",lineHeight:1.7}}>
        <li>{t.push_ios_step1||"Tocá el botón de compartir en la barra inferior de Safari"} <strong style={{display:"inline-flex",alignItems:"center",justifyContent:"center",width:18,height:18,border:"1px solid rgba(var(--ink),0.4)",borderRadius:4,fontSize:10,marginLeft:4,verticalAlign:"middle"}}>⬆️</strong></li>
        <li>{t.push_ios_step2||"Buscá y tocá «Agregar a inicio» (Add to Home Screen)"}</li>
        <li>{t.push_ios_step3||"Abrí Argencargo desde el ícono que apareció en tu home — NO desde Safari"}</li>
        <li>{t.push_ios_step4||"Volvé acá y aparecerá el botón para activar notificaciones"}</li>
      </ol>
    </div>;
  }
  if(!supported)return null;
  const isDenied=permission==="denied";
  return <div style={{background:isDenied?"linear-gradient(135deg,rgba(248,113,113,0.18),rgba(248,113,113,0.05))":"linear-gradient(135deg,rgba(251,191,36,0.18),rgba(251,191,36,0.05))",border:`1.5px solid ${isDenied?"rgba(248,113,113,0.5)":"rgba(251,191,36,0.5)"}`,borderRadius:12,padding:"14px 18px",marginBottom:16,display:"flex",justifyContent:"space-between",alignItems:"center",gap:12,flexWrap:"wrap"}}>
    <div style={{flex:1,minWidth:200,display:"flex",alignItems:"center",gap:12}}>
      <span style={{fontSize:24}}>🔔</span>
      <div>
        <p style={{fontSize:14,fontWeight:700,color:"var(--tx)",margin:0}}>{isDenied?(t.push_nag_denied_title||"Notificaciones bloqueadas"):(t.push_nag_title||"Activá las notificaciones")}</p>
        <p style={{fontSize:12,color:"rgba(var(--ink),0.7)",margin:"3px 0 0",lineHeight:1.4}}>{isDenied?(t.push_nag_denied_msg||"Activalas desde los ajustes del navegador para recibir avisos de nuevos vuelos."):(t.push_nag_msg||"Necesarias para recibir avisos cuando admin crea o despacha vuelos.")}</p>
      </div>
    </div>
    {!isDenied&&<button onClick={activate} disabled={busy} style={{padding:"10px 18px",fontSize:13,fontWeight:700,borderRadius:8,border:`1px solid ${GOLD_DEEP}`,background:GOLD_GRADIENT,color:"#0A1628",cursor:busy?"wait":"pointer",whiteSpace:"nowrap"}}>{busy?"...":(t.push_activate_now||"Activar ahora")}</button>}
  </div>;
}

function PushSetup({token,userId,signup,t}){
  const {supported,permission,subscribed,setSubscribed,setPermission,VAPID_PUB}=usePushStatus(token);
  const targetUserId=userId||signup?.auth_user_id;
  const [busy,setBusy]=useState(false);
  const [msg,setMsg]=useState("");
  const urlBase64ToUint8Array=(b64)=>{const pad="=".repeat((4-b64.length%4)%4);const s=(b64+pad).replace(/-/g,"+").replace(/_/g,"/");const raw=atob(s);const out=new Uint8Array(raw.length);for(let i=0;i<raw.length;i++)out[i]=raw.charCodeAt(i);return out;};
  const subscribe=async()=>{
    if(!VAPID_PUB){setMsg("❌ Falta NEXT_PUBLIC_VAPID_PUBLIC_KEY en variables de entorno");return;}
    setBusy(true);setMsg("");
    try{
      let perm=Notification.permission;
      if(perm==="default"){perm=await Notification.requestPermission();setPermission(perm);}
      if(perm!=="granted"){setMsg("❌ "+(t.push_denied||"Permiso denegado. Habilitalo en ajustes del navegador."));setBusy(false);return;}
      const reg=await navigator.serviceWorker.ready;
      const sub=await reg.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:urlBase64ToUint8Array(VAPID_PUB)});
      const r=await fetch("/api/push/subscribe",{method:"POST",headers:{"Content-Type":"application/json",Authorization:`Bearer ${token}`},body:JSON.stringify({subscription:sub.toJSON(),portal:"agente"})});
      const j=await r.json();
      if(j.ok){setSubscribed(true);setMsg("✅ "+(t.push_enabled||"Notificaciones activadas"));}
      else{setMsg("❌ "+(j.error||"error"));}
    }catch(e){setMsg("❌ "+e.message);}
    setBusy(false);
  };
  const test=async()=>{setBusy(true);setMsg("");
    try{
      if(!targetUserId){setMsg("❌ No se detectó user_id");setBusy(false);return;}
      const r=await fetch("/api/push/send",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({user_id:targetUserId,title:t.push_test_title||"Test Argencargo",body:t.push_test_body||"Notificaciones funcionando ✅",url:"/agente"})});
      const j=await r.json();
      setMsg(j.ok&&j.sent>0?"✅ "+(t.push_test_ok||"Enviada — revisá tu celular"):j.skipped==="no_subscriptions"?"⚠️ "+(t.push_no_subs||"No hay dispositivos suscritos"):"❌ "+(j.error||"error"));
    }catch(e){setMsg("❌ "+e.message);}
    setBusy(false);};
  if(!supported)return <div style={{background:"rgba(251,191,36,0.05)",border:"1px solid rgba(251,191,36,0.2)",borderRadius:12,padding:"12px 14px",marginBottom:16}}>
    <p style={{fontSize:12,color:"var(--amber)",margin:0}}>⚠️ {t.push_unsupported||"Tu navegador no soporta notificaciones. Usá Chrome o Edge en Android, o Safari en iOS 16.4+."}</p>
  </div>;
  return <div style={{background:subscribed?"rgba(34,197,94,0.05)":"rgba(91,155,213,0.06)",border:`1px solid ${subscribed?"rgba(34,197,94,0.2)":"rgba(91,155,213,0.25)"}`,borderRadius:12,padding:"14px 16px",marginBottom:16}}>
    <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",gap:12,flexWrap:"wrap"}}>
      <div style={{flex:1,minWidth:200}}>
        <p style={{fontSize:13,fontWeight:700,color:"var(--tx)",margin:0,display:"flex",alignItems:"center",gap:8}}>🔔 {t.push_title||"Notificaciones en este dispositivo"} {subscribed&&<span style={{fontSize:9,padding:"2px 6px",borderRadius:4,background:"rgba(34,197,94,0.2)",color:"var(--green)",border:"1px solid rgba(34,197,94,0.4)",fontWeight:700}}>ON</span>}</p>
        <p style={{fontSize:11,color:"rgba(var(--ink),0.5)",margin:"3px 0 0",lineHeight:1.5}}>{subscribed?(t.push_subtitle_on||"Recibís avisos cuando admin crea/despacha vuelos. Sin apps externas, sin chats.") :(t.push_subtitle_off||"Activá las notificaciones para recibir avisos directo al celular cuando admin asigne un nuevo vuelo o cambie algo.")}</p>
      </div>
      <div style={{display:"flex",gap:6,flexWrap:"wrap"}}>
        {!subscribed&&<button onClick={subscribe} disabled={busy} style={{padding:"8px 14px",fontSize:12,fontWeight:700,borderRadius:8,border:`1px solid ${GOLD_DEEP}`,background:GOLD_GRADIENT,color:"#0A1628",cursor:busy?"wait":"pointer"}}>{busy?"...":(t.push_enable||"Activar")}</button>}
        {subscribed&&<button onClick={test} disabled={busy} style={{padding:"8px 14px",fontSize:12,fontWeight:600,borderRadius:8,border:"1px solid rgba(91,155,213,0.4)",background:"rgba(91,155,213,0.1)",color:"#5b9bd5",cursor:busy?"wait":"pointer"}}>{busy?"...":(t.push_test||"Probar 🧪")}</button>}
      </div>
    </div>
    {msg&&<p style={{fontSize:11,color:msg.startsWith("✅")?"#22c55e":msg.startsWith("⚠️")?"#fbbf24":"#ff6b6b",margin:"8px 0 0"}}>{msg}</p>}
  </div>;
}

// Celda de foto de paquete: muestra thumbnail si hay, o badge "pendiente" con upload si no.
// Click en thumbnail abre lightbox. Click en upload selecciona file y sube + actualiza package.
function EditPackageModal({pkg,token,t,onClose,onSaved}){
  const [tracking,setTracking]=useState(pkg.national_tracking||"");
  const [weight,setWeight]=useState(pkg.gross_weight_kg!=null?String(pkg.gross_weight_kg):"");
  const [length,setLength]=useState(pkg.length_cm!=null?String(pkg.length_cm):"");
  const [width,setWidth]=useState(pkg.width_cm!=null?String(pkg.width_cm):"");
  const [height,setHeight]=useState(pkg.height_cm!=null?String(pkg.height_cm):"");
  // Varias fotos (03/11/2026): las guardadas ({url}) y las nuevas ({file,preview}); ✕ saca cualquiera.
  const [fotos,setFotos]=useState(()=>fotosDe(pkg).map(u=>({url:u})));
  const [saving,setSaving]=useState(false);
  const [err,setErr]=useState("");
  const table=pkg._tabla||"operation_packages";
  usePegarFoto(true,(f)=>agregar([f]));
  const agregar=(files)=>{[...files].filter(f=>f&&(!f.type||f.type.startsWith("image/"))).forEach(file=>{const reader=new FileReader();reader.onload=ev=>setFotos(p=>[...p,{file,preview:ev.target.result}]);reader.readAsDataURL(file);});};
  const quitar=(k)=>setFotos(p=>p.filter((_,x)=>x!==k));
  const save=async()=>{
    setSaving(true);setErr("");
    try{
      const body={};
      body.national_tracking=tracking.trim()||null;
      body.gross_weight_kg=weight?Number(weight):null;
      body.length_cm=length?Number(length):null;
      body.width_cm=width?Number(width):null;
      body.height_cm=height?Number(height):null;
      const urls=[];let nuevas=0;
      for(const x of fotos){
        if(x.url){urls.push(x.url);continue;}
        const url=await uploadPackagePhoto(x.file,token);
        if(!url){setErr(t.upload_failed||"Error al subir foto");setSaving(false);return;}
        urls.push(url);nuevas++;
      }
      Object.assign(body,cuerpoFotos(urls));
      if(nuevas)body.photo_uploaded_at=new Date().toISOString();else if(!urls.length)body.photo_uploaded_at=null;
      await dq(table,{method:"PATCH",token,filters:`?id=eq.${pkg.id}`,body});
      onSaved&&onSaved();
    }catch(e){setErr(e.message||"Error");}
    setSaving(false);
  };
  return <div onClick={()=>!saving&&onClose()} style={{position:"fixed",inset:0,background:"rgba(0,0,0,0.7)",backdropFilter:"blur(4px)",zIndex:1000,display:"flex",alignItems:"center",justifyContent:"center",padding:20}}>
    <div onClick={e=>e.stopPropagation()} style={{background:"linear-gradient(180deg,#142038,#0F1A2D)",border:"1.5px solid rgba(96,165,250,0.4)",borderRadius:14,padding:"22px 24px",maxWidth:520,width:"100%",maxHeight:"90vh",overflow:"auto",boxShadow:"0 20px 60px rgba(0,0,0,0.6)"}}>
      <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:14}}>
        <h3 style={{fontSize:16,fontWeight:700,color:"var(--tx)",margin:0}}>✏️ {t.edit_package} · {pkg.operations?.operation_code||"—"}</h3>
        <button onClick={()=>!saving&&onClose()} disabled={saving} style={{background:"transparent",border:"none",color:"rgba(var(--ink),0.5)",fontSize:22,cursor:saving?"not-allowed":"pointer",padding:0,lineHeight:1}}>×</button>
      </div>
      {err&&<div style={{padding:"8px 12px",background:"rgba(255,80,80,0.12)",border:"1px solid rgba(255,80,80,0.25)",borderRadius:8,fontSize:12,color:"var(--red)",marginBottom:12}}>{err}</div>}
      <div style={{marginBottom:12}}>
        <label style={{display:"block",fontSize:11,fontWeight:700,color:"rgba(var(--ink),0.55)",marginBottom:4,textTransform:"uppercase",letterSpacing:"0.05em"}}>{t.tracking}</label>
        <input value={tracking} onChange={e=>setTracking(e.target.value)} placeholder={t.tracking_ph} style={{width:"100%",padding:"10px 12px",fontSize:13,boxSizing:"border-box",border:"1px solid rgba(var(--ink),0.12)",borderRadius:8,background:"rgba(0,0,0,0.2)",color:"var(--tx)",outline:"none",fontFamily:"monospace"}}/>
      </div>
      <div style={{display:"grid",gridTemplateColumns:"1fr 1fr 1fr 1fr",gap:8,marginBottom:14}}>
        <div>
          <label style={{display:"block",fontSize:10,fontWeight:700,color:"rgba(var(--ink),0.55)",marginBottom:4,textTransform:"uppercase"}}>{t.weight}</label>
          <input type="number" value={weight} onChange={e=>setWeight(e.target.value)} placeholder="kg" style={{width:"100%",padding:"9px 10px",fontSize:13,boxSizing:"border-box",border:"1px solid rgba(var(--ink),0.12)",borderRadius:7,background:"rgba(0,0,0,0.2)",color:"var(--tx)",outline:"none"}}/>
        </div>
        <div>
          <label style={{display:"block",fontSize:10,fontWeight:700,color:"rgba(var(--ink),0.55)",marginBottom:4,textTransform:"uppercase"}}>{t.length}</label>
          <input type="number" value={length} onChange={e=>setLength(e.target.value)} placeholder="cm" style={{width:"100%",padding:"9px 10px",fontSize:13,boxSizing:"border-box",border:"1px solid rgba(var(--ink),0.12)",borderRadius:7,background:"rgba(0,0,0,0.2)",color:"var(--tx)",outline:"none"}}/>
        </div>
        <div>
          <label style={{display:"block",fontSize:10,fontWeight:700,color:"rgba(var(--ink),0.55)",marginBottom:4,textTransform:"uppercase"}}>{t.width}</label>
          <input type="number" value={width} onChange={e=>setWidth(e.target.value)} placeholder="cm" style={{width:"100%",padding:"9px 10px",fontSize:13,boxSizing:"border-box",border:"1px solid rgba(var(--ink),0.12)",borderRadius:7,background:"rgba(0,0,0,0.2)",color:"var(--tx)",outline:"none"}}/>
        </div>
        <div>
          <label style={{display:"block",fontSize:10,fontWeight:700,color:"rgba(var(--ink),0.55)",marginBottom:4,textTransform:"uppercase"}}>{t.height}</label>
          <input type="number" value={height} onChange={e=>setHeight(e.target.value)} placeholder="cm" style={{width:"100%",padding:"9px 10px",fontSize:13,boxSizing:"border-box",border:"1px solid rgba(var(--ink),0.12)",borderRadius:7,background:"rgba(0,0,0,0.2)",color:"var(--tx)",outline:"none"}}/>
        </div>
      </div>
      <div style={{marginBottom:14,padding:"12px 14px",background:"rgba(var(--ink),0.04)",border:"1px solid rgba(var(--ink),0.08)",borderRadius:10}}>
        <label style={{display:"block",fontSize:11,fontWeight:700,color:"rgba(var(--ink),0.55)",marginBottom:8,textTransform:"uppercase",letterSpacing:"0.05em"}}>📷 {t.photo}{fotos.length>1?` · ${fotos.length}`:""}</label>
        {fotos.length>0&&<div style={{display:"flex",gap:8,flexWrap:"wrap",marginBottom:10}}>
          {fotos.map((x,k)=><div key={k} style={{position:"relative"}}>
            <img src={x.url||x.preview} alt="" style={{width:76,height:76,objectFit:"cover",borderRadius:8,border:`2px solid ${x.url?"rgba(34,197,94,0.4)":"rgba(96,165,250,0.7)"}`,display:"block"}}/>
            <button type="button" onClick={()=>quitar(k)} aria-label={t.remove_photo} style={{position:"absolute",top:-6,right:-6,width:22,height:22,borderRadius:999,border:"none",background:"#ef4444",color:"#fff",fontSize:13,fontWeight:800,cursor:"pointer",lineHeight:1,padding:0}}>×</button>
          </div>)}
        </div>}
        <div style={{display:"flex",alignItems:"center",gap:10,flexWrap:"wrap"}}>
          <input id={`edit-photo-${pkg.id}`} type="file" accept="image/*" multiple onChange={e=>{agregar(e.target.files||[]);e.target.value="";}} style={{display:"none"}}/>
          <label htmlFor={`edit-photo-${pkg.id}`} style={{display:"inline-flex",alignItems:"center",gap:8,padding:"8px 14px",fontSize:12,fontWeight:700,borderRadius:8,border:"1.5px dashed rgba(184,149,106,0.4)",background:"rgba(184,149,106,0.06)",color:"var(--gold)",cursor:"pointer"}}>📷 {fotos.length?(t.add_more_photos||"Agregar otra foto"):t.add_photo}</label>
          <span style={{fontSize:11.5,fontWeight:700,color:"rgba(var(--ink),0.55)"}}>{t.paste_photo||"o pegala con ⌘V"}</span>
        </div>
        {!fotos.length&&fotosDe(pkg).length>0&&<p style={{fontSize:11,color:"rgba(255,80,80,0.7)",margin:"6px 0 0",fontStyle:"italic"}}>{t.photo_will_remove}</p>}
      </div>
      <div style={{display:"flex",gap:8,justifyContent:"flex-end"}}>
        <button onClick={()=>!saving&&onClose()} disabled={saving} style={{padding:"9px 16px",fontSize:12,fontWeight:600,borderRadius:8,border:"1px solid rgba(var(--ink),0.12)",background:"transparent",color:"rgba(var(--ink),0.65)",cursor:saving?"not-allowed":"pointer"}}>{t.cancel}</button>
        <button onClick={save} disabled={saving} style={{padding:"9px 18px",fontSize:13,fontWeight:700,borderRadius:8,border:"1px solid rgba(96,165,250,0.5)",background:saving?"rgba(var(--ink),0.05)":"linear-gradient(135deg,#60a5fa,#3b82f6)",color:saving?"rgba(var(--ink),0.4)":"var(--tx)",cursor:saving?"wait":"pointer"}}>{saving?t.saving:`✓ ${t.save_changes}`}</button>
      </div>
    </div>
  </div>;
}

function PackagePhotoCell({pkg,token,t,onUpdated}){
  const [uploading,setUploading]=useState(false);
  const [lightbox,setLightbox]=useState(false);
  const upload=async(file)=>{
    if(!file)return;
    setUploading(true);
    const url=await uploadPackagePhoto(file,token);
    if(url){
      // Determinar tabla: operation_packages u unassigned_packages
      // Los bultos del depósito (con o sin operación) están en operation_packages. Antes, sin operación
      // se guardaba en unassigned_packages (tabla vieja) y la foto se perdía sin avisar (21/10/2026).
      const table=pkg._tabla||"operation_packages";
      const r=await dq(table,{method:"PATCH",token,filters:`?id=eq.${pkg.id}`,body:{...cuerpoFotos([url]),photo_uploaded_at:new Date().toISOString()},prefer:"return=representation"});
      if(!Array.isArray(r)||r.length===0){toast(t.upload_failed,"error");setUploading(false);return;}
      toast("✓","success");
      onUpdated&&onUpdated();
    }else{
      toast(t.upload_failed,"error");
    }
    setUploading(false);
  };
  const fotos=fotosDe(pkg);
  if(fotos.length){
    // Miniatura de la primera con la cantidad; en grande, tocar la foto pasa a la siguiente.
    const i=Math.min(typeof lightbox==="number"?lightbox:0,fotos.length-1);
    return <>
      <span style={{position:"relative",display:"inline-block"}}>
        <img src={fotos[0]} alt="" onClick={()=>setLightbox(0)} style={{width:42,height:42,objectFit:"cover",borderRadius:6,border:"1px solid rgba(34,197,94,0.4)",cursor:"pointer",display:"block"}}/>
        {fotos.length>1&&<span style={{position:"absolute",right:-6,top:-6,fontSize:9.5,fontWeight:800,padding:"1px 5px",borderRadius:999,background:"var(--gold)",color:"#0A1628",lineHeight:1.4}}>{fotos.length}</span>}
      </span>
      {lightbox!==false&&<div onClick={()=>setLightbox(false)} style={{position:"fixed",inset:0,background:"rgba(0,0,0,0.85)",zIndex:9999,display:"flex",alignItems:"center",justifyContent:"center",padding:20,cursor:"zoom-out"}}>
        <img src={fotos[i]} alt="" onClick={e=>{if(fotos.length>1){e.stopPropagation();setLightbox((i+1)%fotos.length);}}} style={{maxWidth:"95vw",maxHeight:"95vh",objectFit:"contain",borderRadius:8,cursor:fotos.length>1?"pointer":"zoom-out"}}/>
        {fotos.length>1&&<span style={{position:"absolute",bottom:22,left:"50%",transform:"translateX(-50%)",color:"#fff",fontSize:13,fontWeight:700,background:"rgba(0,0,0,0.55)",padding:"4px 12px",borderRadius:999}}>{i+1} / {fotos.length}</span>}
      </div>}
    </>;
  }
  // Tocar "Foto pendiente" la deja lista para pegar con ⌘V; también se puede elegir el archivo.
  return <PhotoCellPegar pkg={pkg} t={t} uploading={uploading} upload={upload}/>;
}

function PhotoCellPegar({pkg,t,uploading,upload}){
  const [armada,setArmada]=useState(false);
  usePegarFoto(armada&&!uploading,(f)=>{setArmada(false);upload(f);});
  useEffect(()=>{if(!armada)return;const k=(e)=>{if(e.key==="Escape")setArmada(false);};window.addEventListener("keydown",k);return()=>window.removeEventListener("keydown",k);},[armada]);
  const inp=<input id={`reup-${pkg.id}`} type="file" accept="image/*" onChange={e=>{const f=e.target.files?.[0];e.target.value="";setArmada(false);if(f)upload(f);}} style={{display:"none"}} disabled={uploading}/>;
  if(!armada)return <>{inp}<button type="button" disabled={uploading} onClick={()=>setArmada(true)} style={{display:"inline-flex",alignItems:"center",gap:5,padding:"4px 9px",fontSize:10,fontWeight:700,borderRadius:6,border:"1px solid rgba(251,191,36,0.4)",background:"rgba(251,191,36,0.1)",color:"var(--amber)",cursor:uploading?"wait":"pointer",letterSpacing:"0.04em",textTransform:"uppercase",whiteSpace:"nowrap",opacity:uploading?0.5:1,fontFamily:"inherit"}}>{uploading?"…":`📷 ${t.photo_pending}`}</button></>;
  return <>{inp}<span style={{display:"inline-flex",alignItems:"center",gap:6,padding:"4px 6px 4px 10px",borderRadius:8,border:"1.5px dashed var(--gold)",background:"rgba(184,149,106,0.12)"}}>
    <span style={{fontSize:10.5,fontWeight:800,color:"var(--gold)",whiteSpace:"nowrap"}}>📋 {t.paste_now||"Pegá la foto con ⌘V o elegí un archivo"}</span>
    <label htmlFor={`reup-${pkg.id}`} style={{padding:"3px 8px",fontSize:10,fontWeight:800,borderRadius:6,background:"var(--gold)",color:"#0A1628",cursor:"pointer",whiteSpace:"nowrap"}}>{t.choose_file||"Elegir archivo"}</label>
    <button type="button" onClick={()=>setArmada(false)} style={{background:"none",border:"none",color:"rgba(var(--ink),0.5)",cursor:"pointer",fontSize:12,padding:"0 2px"}}>✕</button>
  </span></>;
}

// Reclamos de depósito: un tracking coincide si es igual sin espacios/guiones, o si uno termina
// con el otro (a veces se carga cortado) con al menos 8 caracteres.
const normTrk=(x)=>String(x||"").toUpperCase().replace(/[^A-Z0-9]/g,"");
const trkCoincide=(a,b)=>{a=normTrk(a);b=normTrk(b);if(!a||!b)return false;if(a===b)return true;return Math.min(a.length,b.length)>=8&&(a.endsWith(b)||b.endsWith(a));};

function NewPackageForm({token,lang,t,agentId,origin:originAgente="China",claim=null,claims=[],onCancel,onSaved}){
  const [allClients,setAllClients]=useState([]);
  const [clientSearch,setClientSearch]=useState("");
  const [clientId,setClientId]=useState(claim?.client_id||"");// "" = no seleccionado, "unregistered" = no registrado, uuid = cliente
  const [showDrop,setShowDrop]=useState(false);
  const [existingOp,setExistingOp]=useState(null);
  const [tracking,setTracking]=useState(claim?.tracking||"");
  const [bultos,setBultos]=useState([{weight:"",length:"",width:"",height:"",photos:[]}]);
  // Reclamo que corresponde a este paquete: el elegido con "Llegó" o uno cuyo tracking coincide.
  const reclamo=claim||(tracking.trim()?claims.find(c=>trkCoincide(c.tracking,tracking)):null)||null;
  useEffect(()=>{if(reclamo&&(clientId===""||clientId==="unregistered"))setClientId(reclamo.client_id);},[reclamo?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  // Cierra el reclamo y los de los otros agentes por el mismo bulto (20/10/2026: cada reclamo del
  // cliente se manda a todos los agentes de China; el que lo registra lo resuelve para todos).
  const cerrarReclamo=async()=>{if(!reclamo||reclamo.client_id!==clientId)return;try{await dq("deposit_claims",{method:"PATCH",token,filters:`?client_id=eq.${reclamo.client_id}&tracking_norm=eq.${encodeURIComponent(reclamo.tracking_norm||"")}&status=eq.pendiente`,body:{status:"recibido",resolved_at:new Date().toISOString(),resolved_by:agentId}});}catch(e){console.error("reclamo",e);}};
  const [saving,setSaving]=useState(false);
  const [err,setErr]=useState("");

  // Cargar todos los clientes
  useEffect(()=>{if(!token)return;(async()=>{
    // PostgREST corta en 1000 filas por request y ya hay mas de 1000 clientes: ordenado
    // alfabetico, los codigos del final (ULIVRA...) quedaban fuera del selector y el agente
    // veia "Cliente no registrado". Se pagina de a 1000 hasta traer todos.
    const todos=[];let desde=0;const PAGINA=1000;
    while(true){
      const cl=await dq("clients",{token,filters:`?select=id,first_name,last_name,client_code&order=client_code.asc&offset=${desde}&limit=${PAGINA}`});
      if(!Array.isArray(cl)){console.error("[agente] error cargando clientes:",cl);break;}
      todos.push(...cl);
      if(cl.length<PAGINA)break;
      desde+=PAGINA;
    }
    setAllClients(todos);
  })();},[token]);

  const selectedClient=allClients.find(c=>c.id===clientId);

  // Filtro de búsqueda
  const filtered=clientSearch.trim()?allClients.filter(c=>{const s=clientSearch.toLowerCase();return c.client_code?.toLowerCase().includes(s)||c.first_name?.toLowerCase().includes(s)||c.last_name?.toLowerCase().includes(s);}).slice(0,50):allClients.slice(0,50);

  // Buscar op abierta cuando se selecciona cliente.
  // Regla: si hay una op del mismo cliente en estado pre-vuelo (depósito o preparación),
  // se reutiliza — los nuevos bultos se agregan a ella aunque ya esté consolidada
  // (mientras no haya despachado, podemos seguir sumando paquetes).
  // Desde el 13/09/2026 el bulto no se ata a ninguna operación: queda en el depósito del cliente
  // (client_id, sin operation_id) y el cliente arma la importación desde su portal.
  const addBulto=()=>setBultos(p=>[...p,{weight:"",length:"",width:"",height:"",photos:[]}]);
  const rmBulto=(i)=>setBultos(p=>p.filter((_,j)=>j!==i));
  const chBulto=(i,f,v)=>setBultos(p=>p.map((b,j)=>j===i?{...b,[f]:v}:b));
  // ⌘V pega la foto en el bulto que se tocó último; si no se tocó ninguno, en el primero sin foto.
  const [bultoFoco,setBultoFoco]=useState(null);
  usePegarFoto(true,(f)=>{const i=bultoFoco!=null&&bultos[bultoFoco]?bultoFoco:Math.max(0,bultos.findIndex(b=>!b.photos.length));addFotos(i,[f]);});
  // Varias fotos por bulto (03/11/2026): cada una con su vista previa; se suben todas al guardar.
  const addFotos=(i,files)=>{const todas=[...files].filter(f=>f&&(!f.type||f.type.startsWith("image/")));if(todas.some(f=>!f.size))toast(t.photo_empty,"error");todas.filter(f=>f.size>0).forEach(file=>{const reader=new FileReader();reader.onload=ev=>setBultos(p=>p.map((b,j)=>j===i?{...b,photos:[...b.photos,{file,preview:ev.target.result}]}:b));reader.readAsDataURL(file);});};
  const rmFoto=(i,k)=>setBultos(p=>p.map((b,j)=>j===i?{...b,photos:b.photos.filter((_,x)=>x!==k)}:b));
  // Una foto que falla no voltea el alta: el bulto entra con las que subieron y el agente reintenta después.
  const subirFotosBulto=async(b)=>{const urls=[];for(const x of b.photos){try{const u=await uploadPackagePhoto(x.file,token);if(u)urls.push(u);}catch(e){console.error("foto bulto",e);}}return urls;};

  const save=async()=>{
    if(!clientId){setErr(t.err_client);return;}
    if(!tracking?.trim()){setErr(t.err_tracking);return;}
    setErr("");setSaving(true);
    // OFFLINE MODE: si no hay conexión, encolar en IndexedDB.
    // Limitaciones offline: solo se puede encolar si es "unregistered" (no requiere opId)
    // o si hay una op abierta del cliente (existingOp). Crear op nueva requiere conexión.
    const isOffline = typeof navigator!=="undefined" && !navigator.onLine;
    try {
      const validBultos=bultos.filter(b=>b.weight||b.length||b.width||b.height||true);
      if(isOffline){
        // Encolar bultos en IndexedDB
        for(let i=0;i<validBultos.length;i++){const b=validBultos[i];
          let body, table;
          if(clientId==="unregistered"){
            table="unassigned_packages";
            body={national_tracking:tracking.trim(),package_number:i+1,quantity:1,registered_by_agent_id:agentId};
          } else {
            table="operation_packages";
            body={client_id:clientId,registered_by_agent_id:agentId,origin:originAgente,package_number:Date.now()+i,quantity:1,national_tracking:tracking.trim()};
          }
          if(b.weight)body.gross_weight_kg=Number(b.weight);
          if(b.length)body.length_cm=Number(b.length);
          if(b.width)body.width_cm=Number(b.width);
          if(b.height)body.height_cm=Number(b.height);
          await enqueuePackage({table,body,photoBlobs:b.photos.map(x=>x.file),photoFileNames:b.photos.map(x=>x.file?.name||null)});
        }
        toast("Sin conexión — guardado localmente, se sincroniza al volver online","success");
        if(typeof window!=="undefined"){window.dispatchEvent(new Event("ac-queue-changed"));}
        onSaved();return;
      }
      if(clientId==="unregistered"){
        for(let i=0;i<validBultos.length;i++){const b=validBultos[i];const body={national_tracking:tracking.trim(),package_number:i+1,quantity:1,registered_by_agent_id:agentId};
          if(b.weight)body.gross_weight_kg=Number(b.weight);if(b.length)body.length_cm=Number(b.length);if(b.width)body.width_cm=Number(b.width);if(b.height)body.height_cm=Number(b.height);
          {const urls=await subirFotosBulto(b);if(urls.length){Object.assign(body,cuerpoFotos(urls));body.photo_uploaded_at=new Date().toISOString();}}
          await dq("unassigned_packages",{method:"POST",token,body});
        }
        // Notificar al admin: paquete huérfano recibido
        try{
          const adm=await dq("profiles",{token,filters:"?role=eq.admin&select=id&limit=1"});
          const adminId=Array.isArray(adm)&&adm[0]?adm[0].id:null;
          if(adminId){
            await dq("notifications",{method:"POST",token,body:{user_id:adminId,portal:"admin",title:`📦 Paquete huérfano recibido`,body:`Sin cliente asignado · Tracking: ${tracking.trim()} · ${validBultos.length} bulto${validBultos.length>1?"s":""}`,link:null}});
          }
        }catch(e){console.error("notif error",e);}
        onSaved();return;
      }
      // Cliente registrado: los bultos van al depósito del cliente, sin operación.
      const ult=await dq("operation_packages",{token,filters:`?client_id=eq.${clientId}&operation_id=is.null&select=package_number&order=package_number.desc&limit=1`});
      const lastNum=Array.isArray(ult)&&ult[0]?Number(ult[0].package_number)||0:0;
      const opCreadaAhora=false;const opId=null;
      let bultosInsertados=0;
      try{
        for(let i=0;i<validBultos.length;i++){const b=validBultos[i];const body={client_id:clientId,registered_by_agent_id:agentId,origin:originAgente,package_number:lastNum+i+1,quantity:1,national_tracking:tracking.trim()};
          if(b.weight)body.gross_weight_kg=Number(b.weight);if(b.length)body.length_cm=Number(b.length);if(b.width)body.width_cm=Number(b.width);if(b.height)body.height_cm=Number(b.height);
          // La foto NO puede voltear el alta del bulto: si falla la subida (conexion del deposito),
          // el bulto entra sin foto y el agente la puede reintentar despues.
          {const urls=await subirFotosBulto(b);if(urls.length){Object.assign(body,cuerpoFotos(urls));body.photo_uploaded_at=new Date().toISOString();}}
          await dq("operation_packages",{method:"POST",token,body});
          bultosInsertados++;
        }
      }catch(e){
        // Rollback: si la op se creo en este mismo alta y no llego a tener NINGUN bulto,
        // se borra para no dejar ops vacias (el cliente ya recibio el mail de deposito,
        // pero peor es que le quede una op fantasma sin carga).
        if(opCreadaAhora&&bultosInsertados===0){try{await dq("operations",{method:"DELETE",token,filters:`?id=eq.${opId}`});}catch(e2){console.error("rollback op vacia",e2);}}
        throw e;
      }
      // Notificar al admin: paquete recibido en depósito
      try{
        const sel=allClients.find(c=>c.id===clientId);
        const clName=sel?`${sel.client_code} - ${(sel.first_name||"").trim()}`:"cliente";
        const adm=await dq("profiles",{token,filters:"?role=eq.admin&select=id&limit=1"});
        const adminId=Array.isArray(adm)&&adm[0]?adm[0].id:null;
        if(adminId){
          await dq("notifications",{method:"POST",token,body:{user_id:adminId,portal:"admin",title:reclamo&&reclamo.client_id===clientId?`📦 Llegó un paquete reclamado`:`📦 Paquete recibido en depósito`,body:`${clName} · Tracking: ${tracking.trim()} · ${validBultos.length} bulto${validBultos.length>1?"s":""}`,link:null}});
        }
      }catch(e){console.error("notif error",e);}
      await cerrarReclamo();
      onSaved();
    } catch(e){console.error(e);setErr(t.err_generic);}
    setSaving(false);
  };

  return <div style={{background:"rgba(var(--ink),0.028)",borderRadius:14,border:"1.5px solid rgba(184,149,106,0.25)",padding:"1.5rem"}}>
    <h3 style={{fontSize:16,fontWeight:700,color:"var(--tx)",margin:"0 0 18px"}}>{t.new_package}</h3>
    {err&&<div style={{padding:"10px 14px",background:"rgba(255,80,80,0.12)",border:"1px solid rgba(255,80,80,0.25)",borderRadius:10,fontSize:13,color:"var(--red)",marginBottom:14}}>{err}</div>}

    <div style={{marginBottom:14,position:"relative"}}>
      <label style={{display:"block",fontSize:12,fontWeight:600,color:"rgba(var(--ink),0.6)",marginBottom:5}}>{t.select_client}<span style={{color:"var(--red)"}}> *</span></label>
      <button type="button" disabled={!!claim} onClick={()=>setShowDrop(!showDrop)} style={{width:"100%",padding:"11px 14px",fontSize:14,boxSizing:"border-box",border:"1.5px solid rgba(var(--ink),0.12)",borderRadius:10,background:"rgba(var(--ink),0.06)",color:selectedClient||clientId==="unregistered"?"var(--tx)":"rgba(var(--ink),0.4)",outline:"none",textAlign:"left",cursor:"pointer",display:"flex",justifyContent:"space-between",alignItems:"center"}}>
        <span>{clientId==="unregistered"?`📦 ${t.unregistered_client}`:selectedClient?`${selectedClient.client_code} - ${selectedClient.first_name||""} ${selectedClient.last_name||""}`:t.select_client}</span>
        <span>{showDrop?"▲":"▼"}</span>
      </button>
      {showDrop&&<div style={{position:"absolute",top:"100%",left:0,right:0,marginTop:4,background:"var(--panel)",border:"1.5px solid rgba(184,149,106,0.3)",borderRadius:10,maxHeight:300,overflow:"auto",zIndex:10,boxShadow:"0 10px 30px rgba(0,0,0,0.5)"}}>
        <div style={{padding:8,borderBottom:"1px solid rgba(var(--ink),0.06)"}}><input value={clientSearch} onChange={e=>setClientSearch(e.target.value)} placeholder={t.search_client} autoFocus style={{width:"100%",padding:"8px 10px",fontSize:13,boxSizing:"border-box",border:"1px solid rgba(var(--ink),0.06)",borderRadius:6,background:"rgba(var(--ink),0.06)",color:"var(--tx)",outline:"none"}}/></div>
        <button type="button" onClick={()=>{setClientId("unregistered");setShowDrop(false);setClientSearch("");}} style={{display:"block",width:"100%",padding:"10px 14px",fontSize:13,fontWeight:600,border:"none",background:clientId==="unregistered"?"rgba(184,149,106,0.15)":"transparent",color:"var(--amber)",cursor:"pointer",textAlign:"left",borderBottom:"1px solid rgba(var(--ink),0.06)"}}>📦 {t.unregistered_client}</button>
        {filtered.map(c=><button key={c.id} type="button" onClick={()=>{setClientId(c.id);setShowDrop(false);setClientSearch("");}} style={{display:"block",width:"100%",padding:"10px 14px",fontSize:13,border:"none",background:clientId===c.id?"rgba(184,149,106,0.15)":"transparent",color:"var(--tx)",cursor:"pointer",textAlign:"left"}}>
          <span style={{fontFamily:"monospace",fontWeight:700,color:"var(--gold)"}}>{c.client_code}</span>
          <span style={{color:"rgba(var(--ink),0.5)",marginLeft:8}}>{c.first_name||""} {c.last_name||""}</span>
        </button>)}
        {filtered.length===0&&<p style={{padding:"10px 14px",fontSize:12,color:"rgba(var(--ink),0.4)",margin:0}}>{t.client_not_found}</p>}
      </div>}
    </div>

    {clientId==="unregistered"&&<div style={{padding:"10px 14px",background:"rgba(251,191,36,0.08)",border:"1px solid rgba(251,191,36,0.2)",borderRadius:10,marginBottom:14}}>
      <p style={{fontSize:12,color:"var(--amber)",margin:0,fontWeight:600}}>⚠ {t.unregistered_info}</p>
    </div>}
    {selectedClient&&<div style={{padding:"10px 14px",background:"rgba(184,149,106,0.08)",border:"1px solid rgba(184,149,106,0.2)",borderRadius:10,marginBottom:14}}>
      <p style={{fontSize:12,color:"var(--gold)",margin:0,fontWeight:600}}>ℹ {t.deposit_info}</p>
    </div>}

    {claim?<div style={{marginBottom:12}}>
      <label style={{display:"block",fontSize:12,fontWeight:600,color:"rgba(var(--ink),0.6)",marginBottom:5}}>{t.tracking}</label>
      <div style={{padding:"11px 14px",fontSize:15,fontWeight:800,fontFamily:"monospace",borderRadius:10,border:"1.5px solid rgba(251,191,36,0.45)",background:"rgba(251,191,36,0.08)",color:"var(--tx)",wordBreak:"break-all"}}>{claim.tracking}</div>
    </div>:<div style={{display:"flex",gap:8,alignItems:"end",marginBottom:12}}>
      <div style={{flex:1}}><Inp label={t.tracking} value={tracking} onChange={setTracking} placeholder={t.tracking_ph} req/></div>
      <TrackingScanButton onDetected={setTracking} t={t}/>
    </div>}
    {reclamo&&<div style={{display:"flex",alignItems:"center",gap:10,padding:"10px 14px",borderRadius:10,background:"rgba(251,191,36,0.1)",border:"1px solid rgba(251,191,36,0.4)",marginBottom:12}}>
      <span style={{fontSize:18}}>📦</span>
      <span style={{fontSize:13,fontWeight:800,color:"var(--amber)"}}>{t.claim_linked||"Reclamado por Argencargo"} · <span style={{fontFamily:"monospace"}}>{reclamo.clients?.client_code||""}</span></span>
    </div>}
    <TrackingDuplicateWarning trackingCode={tracking} excludeOpId={null} token={token} lang={lang}/>


    <div style={{marginTop:8,marginBottom:14}}>
      <p style={{fontSize:11,fontWeight:700,color:"rgba(var(--ink),0.4)",margin:"0 0 10px",textTransform:"uppercase"}}>{t.bultos} ({bultos.length})</p>
      {bultos.map((b,i)=><div key={i} onClick={()=>setBultoFoco(i)} onFocusCapture={()=>setBultoFoco(i)} style={{background:"rgba(var(--ink),0.04)",borderRadius:10,padding:"12px 14px",marginBottom:10,border:`1px solid ${bultoFoco===i&&!b.photos.length?"rgba(184,149,106,0.55)":"rgba(var(--ink),0.08)"}`}}>
        <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:8}}>
          <span style={{fontSize:11,fontWeight:700,color:"var(--gold)"}}>{t.bulto_n} {i+1}</span>
          {bultos.length>1&&<button type="button" onClick={()=>rmBulto(i)} style={{fontSize:10,padding:"3px 8px",borderRadius:4,border:"1px solid rgba(255,80,80,0.25)",background:"rgba(255,80,80,0.1)",color:"var(--red)",cursor:"pointer",fontWeight:600}}>{t.remove}</button>}
        </div>
        <div style={{display:"grid",gridTemplateColumns:"1fr 1fr 1fr 1fr",gap:"0 10px"}}>
          <Inp label={t.weight} type="number" value={b.weight} onChange={v=>chBulto(i,"weight",v)}/>
          <Inp label={t.length} type="number" value={b.length} onChange={v=>chBulto(i,"length",v)} placeholder="45"/>
          <Inp label={t.width} type="number" value={b.width} onChange={v=>chBulto(i,"width",v)} placeholder="30"/>
          <Inp label={t.height} type="number" value={b.height} onChange={v=>chBulto(i,"height",v)} placeholder="25"/>
        </div>
        {/* Foto del bulto */}
        <div style={{marginTop:10,paddingTop:10,borderTop:"1px solid rgba(var(--ink),0.06)"}}>
          <label style={{display:"block",fontSize:11,fontWeight:700,color:"rgba(var(--ink),0.55)",marginBottom:6,textTransform:"uppercase",letterSpacing:"0.05em"}}>📷 {t.photo_required}</label>
          {b.photos.length>0&&<div style={{display:"flex",gap:8,flexWrap:"wrap",marginBottom:8}}>
            {b.photos.map((x,k)=><div key={k} style={{position:"relative"}}>
              <img src={x.preview} alt="" style={{width:72,height:72,objectFit:"cover",borderRadius:8,border:"2px solid rgba(34,197,94,0.4)",display:"block"}}/>
              <button type="button" onClick={()=>rmFoto(i,k)} aria-label={t.remove} style={{position:"absolute",top:-6,right:-6,width:22,height:22,borderRadius:999,border:"none",background:"#ef4444",color:"#fff",fontSize:13,fontWeight:800,cursor:"pointer",lineHeight:1,padding:0}}>×</button>
            </div>)}
          </div>}
          <div style={{display:"flex",alignItems:"center",gap:10,flexWrap:"wrap"}}>
            <input id={`photo-${i}`} type="file" accept="image/*" multiple onChange={e=>{addFotos(i,e.target.files||[]);e.target.value="";}} style={{display:"none"}}/>
            <label htmlFor={`photo-${i}`} style={{display:"inline-flex",alignItems:"center",gap:8,padding:b.photos.length?"7px 12px":"10px 16px",fontSize:12,fontWeight:700,borderRadius:8,border:"1.5px dashed rgba(184,149,106,0.4)",background:"rgba(184,149,106,0.06)",color:"var(--gold)",cursor:"pointer"}}>📷 {b.photos.length?(t.add_more_photos||"Agregar otra foto"):t.add_photo}</label>
            <span style={{fontSize:11.5,fontWeight:700,color:"var(--gold)"}}>{t.paste_photo||"o pegala con ⌘V"}</span>
          </div>
          {!b.photos.length&&<p style={{fontSize:10,color:"rgba(var(--ink),0.4)",margin:"6px 0 0",fontStyle:"italic"}}>{t.photo_help}</p>}
        </div>
      </div>)}
      <button type="button" onClick={addBulto} style={{width:"100%",padding:"10px",fontSize:12,fontWeight:600,borderRadius:8,border:"1.5px dashed rgba(184,149,106,0.3)",background:"rgba(184,149,106,0.05)",color:"var(--gold)",cursor:"pointer"}}>{t.add_bulto}</button>
    </div>

    <div style={{display:"grid",gridTemplateColumns:"1fr 2fr",gap:12,marginTop:10}}>
      <Btn variant="secondary" onClick={onCancel}>{t.cancel}</Btn>
      <Btn onClick={save} disabled={saving||!clientId||!tracking}>{saving?t.saving:t.save}</Btn>
    </div>
  </div>;
}

// ═══════════════════════════════════════════════════════════════
// TUTORIAL ONBOARDING DEL AGENTE — primera vez que entra un agente
// nuevo aprobado (agent_signups.tutorial_completed=false). 12 pasos
// cubriendo todo el flujo operativo: depósito, vuelos, repack,
// cuenta corriente, etc. i18n ES/ZH.
// ═══════════════════════════════════════════════════════════════
const AGENT_TUT_I18N = {
  es: {
    skip: "Saltar tutorial ✕",
    back: "Atrás",
    finish: "Finalizar",
    next: "Siguiente",
    start: "Empezar",
    saving: "Guardando...",
    steps: [
      { icon: "👋", subtitle: "Bienvenido a Argencargo",
        title: (n) => `¡Hola ${n}!`,
        body: "Antes de empezar te muestro cómo funciona el sistema en 2 minutos. Vas a aprender a registrar paquetes, armar vuelos y comunicarte con nosotros. Podés saltar el tour cuando quieras y volver a verlo después." },
      { icon: "📦", subtitle: "Tab Depósito", title: "Acá llega tu trabajo",
        body: "Cada vez que recibís un paquete, lo registrás acá con el código de cliente (ej: FAIVOR), foto, peso y dimensiones. El cliente y el admin ven inmediatamente que llegó. Es lo más importante: cargá todo apenas lo recibís." },
      { icon: "📷", subtitle: "Foto obligatoria", title: "La foto es clave",
        body: "Cada paquete necesita una foto clara del exterior. Es la prueba de recepción y nos permite verificar daños o errores. Sin foto, el paquete no se considera recibido en el sistema." },
      { icon: "✈️", subtitle: "Tab Vuelos Activos", title: "Vuelos en preparación",
        body: "Cuando varios paquetes están listos, el admin arma un vuelo y consolida. Vas a ver acá los vuelos asignados a vos. Tu trabajo: confirmar dimensiones finales, cargar tracking del courier (DHL/FedEx/UPS) y despachar." },
      { icon: "📋", subtitle: "Factura comercial", title: "Documentación",
        body: "Antes de despachar un vuelo te llega la factura comercial lista para imprimir. Pegala a la caja junto con los datos del destinatario. Si algo falta, escribinos antes de armar el envío." },
      { icon: "🚚", subtitle: "Entrega al courier", title: "Tiempos importantes",
        body: "Para cargas sin baterías: **mismo día** que cargás el vuelo. Para Hong Kong con baterías: **máximo 3 días hábiles**. Cargá el tracking del courier en cuanto te lo dan." },
      { icon: "🔄", subtitle: "Reempaque", title: "Cuando piden re-empacar",
        body: "El admin puede pedir que reempaques bultos para optimizar peso volumétrico. Te aparece una notificación arriba. Abrís el modal, ajustás los bultos finales con sus dimensiones y subís fotos. Te paga compensación por este trabajo." },
      { icon: "📜", subtitle: "Tab Historial", title: "Tus vuelos pasados",
        body: "Acá ves todos los vuelos despachados con peso facturado, costo y comisión que ganaste. Sirve para revisar tu volumen mensual." },
      { icon: "📊", subtitle: "Tab Estadísticas", title: "Cómo venís",
        body: "Paquetes por día, peso total, vuelos consolidados, tiempos promedio. Si vemos demoras frecuentes te avisamos por acá." },
      { icon: "💰", subtitle: "Tab Cuenta", title: "Tu cuenta corriente",
        body: "Saldo a favor o en contra tuya. Te depositamos anticipos cuando hace falta, y se descuentan los costos de los vuelos. Si el saldo queda muy en rojo, lo regularizamos por transferencia o Alibaba." },
      { icon: "💬", subtitle: "Comunicación", title: "Hablamos por WhatsApp",
        body: "El admin te escribe por WhatsApp para cualquier urgencia. Te pedimos respuesta rápida en dos ventanas: **9-11 AM Argentina** (tu noche) y **9 PM - 12 AM Argentina** (tu mañana). Fuera de eso, respuesta en menos de 24 horas." },
      { icon: "✅", subtitle: "¡Listo!", title: "Bienvenido al equipo",
        body: "Cualquier duda escribinos. Vamos a estar pendientes para responderte rápido durante los primeros vuelos. ¡A trabajar!" }
    ]
  },
  zh: {
    skip: "跳过教程 ✕",
    back: "上一步",
    finish: "完成",
    next: "下一步",
    start: "开始",
    saving: "保存中...",
    steps: [
      { icon: "👋", subtitle: "欢迎来到 Argencargo",
        title: (n) => `${n} 您好！`,
        body: "在开始之前，我会用 2 分钟向您介绍系统如何运作。您将学习如何登记包裹、组织航班以及与我们沟通。您可以随时跳过教程，之后再回来查看。" },
      { icon: "📦", subtitle: "仓库标签页", title: "工作从这里开始",
        body: "每次收到包裹，您都要在此登记客户代码（例如 FAIVOR）、照片、重量和尺寸。客户和管理员会立即看到包裹到货。最重要的是：收到后立即上传所有信息。" },
      { icon: "📷", subtitle: "必须拍照", title: "照片至关重要",
        body: "每个包裹都需要清晰的外观照片。这是收件凭证，让我们能够验证损坏或错误。没有照片，系统不会视为已收到包裹。" },
      { icon: "✈️", subtitle: "活跃航班标签页", title: "准备中的航班",
        body: "当多个包裹准备好时，管理员会创建航班并合并发货。您会在这里看到分配给您的航班。您的工作：确认最终尺寸、上传快递公司的追踪号（DHL/FedEx/UPS）并发货。" },
      { icon: "📋", subtitle: "商业发票", title: "文件资料",
        body: "在发货之前，您会收到可打印的商业发票。把它和收件人信息一起贴在箱子上。如果缺少任何东西，发货前请联系我们。" },
      { icon: "🚚", subtitle: "交付给快递公司", title: "重要的时间",
        body: "无电池货物：**当天**完成航班登记后交付。香港含电池货物：**最多 3 个工作日**。一拿到快递追踪号就立即上传。" },
      { icon: "🔄", subtitle: "重新包装", title: "需要重新打包时",
        body: "管理员可能会要求您重新包装以优化体积重量。您会在顶部看到通知。打开弹窗，调整最终包裹的尺寸并上传照片。这项工作会有额外补偿。" },
      { icon: "📜", subtitle: "历史记录标签页", title: "您过往的航班",
        body: "这里显示所有已发出的航班，包括计费重量、成本和您赚到的佣金。可用于查看每月发货量。" },
      { icon: "📊", subtitle: "统计标签页", title: "您的表现",
        body: "每日包裹数、总重量、合并航班、平均时间。如果发现频繁延误，我们会在这里通知您。" },
      { icon: "💰", subtitle: "账户标签页", title: "您的往来账户",
        body: "您的应付或应收余额。我们会在必要时预付款给您，航班成本会自动扣除。如果余额过于负数，我们会通过转账或 Alibaba 结算。" },
      { icon: "💬", subtitle: "沟通方式", title: "通过 WhatsApp 联系",
        body: "管理员通过 WhatsApp 处理紧急事项。我们希望您在两个时段快速回复：**阿根廷时间上午 9-11 点**（您的夜晚）和**阿根廷时间晚上 9 点至凌晨 12 点**（您的早晨）。其他时间，请在 24 小时内回复。" },
      { icon: "✅", subtitle: "完成！", title: "欢迎加入团队",
        body: "有任何问题随时联系我们。前几次航班期间我们会密切关注，确保及时回复您。开始工作吧！" }
    ]
  }
};

function AgentTutorialOverlay({ signup, token, lang, onClose, onComplete }) {
  const [i, setI] = useState(0);
  const [closing, setClosing] = useState(false);
  const L = AGENT_TUT_I18N[lang === "zh" ? "zh" : "es"];
  const fn = signup?.first_name || "";
  const steps = L.steps;
  const cur = steps[i];
  const last = i === steps.length - 1;
  const next = () => { if (last) { finish(); return; } setI(i + 1); };
  const finish = async () => {
    setClosing(true);
    // Cerrar primero el overlay, persistir en DB después (no bloquear al usuario si la red es lenta o RLS rechaza).
    onComplete?.();
    onClose?.();
    try {
      if (signup?.id && token) {
        // Timeout 4s para evitar promesa que cuelga si la red está mal.
        const ctrl = new AbortController();
        const tid = setTimeout(() => ctrl.abort(), 4000);
        await fetch(`${SB_URL}/rest/v1/agent_signups?id=eq.${signup.id}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json", apikey: SB_KEY, Authorization: `Bearer ${token}`, Prefer: "return=minimal" },
          body: JSON.stringify({ tutorial_completed: true }),
          signal: ctrl.signal
        });
        clearTimeout(tid);
      }
    } catch (e) { console.error("tutorial save", e); }
  };
  const skip = () => finish();
  const title = typeof cur.title === "function" ? cur.title(fn) : cur.title;

  return <div style={{ position: "fixed", inset: 0, zIndex: 10000, display: "flex", alignItems: "center", justifyContent: "center", padding: 20, background: "rgba(10,22,40,0.78)", backdropFilter: "blur(8px)" }}>
    <style dangerouslySetInnerHTML={{ __html: `
      @keyframes agTutFadeIn{from{opacity:0}to{opacity:1}}
      @keyframes agTutSlideIn{from{opacity:0;transform:translateY(10px)}to{opacity:1;transform:translateY(0)}}
      .ag-tut-card{animation:agTutSlideIn 260ms cubic-bezier(0.34,1.56,0.64,1)}
    ` }}/>
    <div className="ag-tut-card" key={i} style={{ maxWidth: 560, width: "100%", background: "linear-gradient(160deg,#152849 0%,#0F1E3D 100%)", border: "1px solid rgba(184,149,106,0.22)", borderRadius: 20, padding: "36px 32px 28px", boxShadow: "0 30px 60px rgba(0,0,0,0.45), 0 0 80px rgba(184,149,106,0.08)", position: "relative" }}>
      <button onClick={skip} disabled={closing} style={{ position: "absolute", top: 14, right: 14, background: "transparent", border: "none", color: "rgba(var(--ink),0.4)", fontSize: 12, fontWeight: 600, cursor: "pointer", padding: "6px 10px", borderRadius: 6 }}>{L.skip}</button>
      <div style={{ display: "flex", gap: 6, marginBottom: 22, marginTop: 4 }}>{steps.map((_, idx) => <div key={idx} style={{ flex: 1, height: 4, borderRadius: 2, background: idx <= i ? GOLD_GRADIENT : "rgba(var(--ink),0.08)", transition: "background 220ms" }}/>)}</div>
      <div style={{ width: 72, height: 72, borderRadius: 20, background: "linear-gradient(135deg,rgba(184,149,106,0.18),rgba(232,208,152,0.06))", border: "1px solid rgba(184,149,106,0.28)", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 36, marginBottom: 18, boxShadow: "0 0 30px rgba(184,149,106,0.2)" }}>{cur.icon}</div>
      <p style={{ fontSize: 11, fontWeight: 700, color: GOLD_LIGHT, textTransform: "uppercase", letterSpacing: "0.12em", margin: "0 0 6px" }}>{cur.subtitle}</p>
      <h2 style={{ fontSize: 26, fontWeight: 700, color: "var(--tx)", margin: "0 0 12px", letterSpacing: "-0.02em", lineHeight: 1.15 }}>{title}</h2>
      <p style={{ fontSize: 14, color: "rgba(var(--ink),0.7)", lineHeight: 1.6, margin: "0 0 28px", whiteSpace: "pre-line" }} dangerouslySetInnerHTML={{ __html: cur.body.replace(/\*\*(.+?)\*\*/g, '<strong style="color:#E8D098">$1</strong>') }}/>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, flexWrap: "wrap" }}>
        <span style={{ fontSize: 11, color: "rgba(var(--ink),0.4)", fontWeight: 600, letterSpacing: "0.05em" }}>{i + 1} / {steps.length}</span>
        <div style={{ display: "flex", gap: 8 }}>
          {i > 0 && <button onClick={() => setI(i - 1)} disabled={closing} style={{ padding: "11px 20px", fontSize: 13, fontWeight: 600, borderRadius: 10, border: "1px solid rgba(var(--ink),0.1)", background: "transparent", color: "rgba(var(--ink),0.65)", cursor: "pointer" }}>{L.back}</button>}
          <button onClick={next} disabled={closing} style={{ padding: "11px 24px", fontSize: 13, fontWeight: 700, borderRadius: 10, border: "none", background: GOLD_GRADIENT, color: "#0A1628", cursor: "pointer", letterSpacing: "0.04em", boxShadow: GOLD_GLOW }}>{closing ? L.saving : (i === 0 ? L.start : last ? L.finish : L.next)} {!last && "→"}</button>
        </div>
      </div>
    </div>
  </div>;
}
