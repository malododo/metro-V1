// La page de la carte (9.0, refaite en 10.0) : MapLibre GL JS (libre, sans clé) dans une WebView (Android, iPhone) ou
// une iframe (appli web). 10.0 : le style maison vient de l'appli (src/map/style.ts : « Plans », « Transports »,
// « Satellite », « Sombre ») ; il est écrit dans la page à sa création, puis chaque changement (thème, calques, détail,
// interrupteurs) est COMPARÉ couche par couche et seul ce qui diffère change : la page ne se recharge jamais et les
// tuiles déjà là restent. Ce qui la rend fluide :
//   - tuiles vectorielles d'OpenFreeMap (OpenStreetMap), nettes à tout zoom, gardées par le cache HTTP de la WebView ;
//   - les tracés des lignes et les stations, demandés par la page elle-même au serveur (/api/map/lines) par carreaux
//     fixes (mêmes adresses → cache du serveur, cache HTTP, mémoire de la page) : rien ne transite par le pont ;
//   - arrêts de bus en couche GeoJSON regroupée quand on dézoome (pas de marqueurs DOM), Vélib' de près seulement ;
//   - densité de pixels de l'écran (plafonnée à 3), pas de validation du style au démarrage (il est fait ici).
// Messages (le pont : src/map/bridge.ts) :
//   appli → carte : window.qh({type: "style" | "stops" | "sel" | "me" | "pin" | "fly" | "padding" | "shape" | "mov", …})
//   carte → appli : {type: "ready" | "region" | "near" | "stop" | "press" | "long" | "gesture" | "error" | "log", …}
// Si les tuiles vectorielles ne viennent pas, le fond passe en images (Esri) ; sans WebGL ou sans la bibliothèque,
// la page prévient l'appli (« error »), qui montre l'ancienne carte en images.
import { NET_RULES_JS } from "@/src/map/netRules";
import { ICON_JS, POLES_JS } from "@/src/map/iconArt";
import { STOPS_RULES_JS } from "@/src/map/stopsRules";
import type { MapStyle } from "@/src/map/style";

export type MapHtmlOpts = {
  lat: number;
  lon: number;
  zoom: number;
  style: MapStyle;
  bg: string;
  /** l'adresse de l'API (« https://…/api ») : la page y demande les tracés et le Vélib' */
  api: string;
  attr: { vector: string; satellite: string; raster: string };
  sat: boolean;
  dark: boolean;
  /** les tracés et Vélib' à demander */
  net: { modes: string[]; velib: boolean };
  web?: boolean;
};

export const MAPLIBRE_VERSION = "5.6.0"; // V11 (Q06) : la version 5, plus rapide sur téléphone

// les carreaux de tracés : finesse du serveur (selon le zoom de l'appli, tuiles de 256 px) → taille du carreau
// (niveau de tuile : 12 ≈ 6,4 km, 11 ≈ 13 km, 9 ≈ 51 km à l'équateur) et zoom envoyé au serveur
export const NET_LEVELS = { fine: { from: 14.5, cell: 12, z: 15 }, mid: { from: 12.5, cell: 11, z: 13 }, coarse: { from: 9.5, cell: 9, z: 11 } } as const;

export function mapHtml(o: MapHtmlOpts) {
  // « </script> » ne doit jamais apparaître dans le JSON posé dans la page
  const init = JSON.stringify({
    lat: o.lat, lon: o.lon, zoom: o.zoom, dark: o.dark, style: o.style, api: o.api, attr: o.attr, sat: o.sat, net: o.net, web: !!o.web, levels: NET_LEVELS,
  }).replace(/</g, "\\u003c");
  const L = MAPLIBRE_VERSION;
  return `<!doctype html>
<html><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no">
<style>
html,body,#map{margin:0;padding:0;width:100%;height:100%;overflow:hidden;background:${o.bg};touch-action:none;-webkit-user-select:none;user-select:none;-webkit-tap-highlight-color:transparent}
.maplibregl-map{position:relative;overflow:hidden;font:12px/20px -apple-system,Roboto,sans-serif}
.maplibregl-canvas{position:absolute;left:0;top:0}
.maplibregl-canvas-container,.maplibregl-canvas-container.maplibregl-interactive{cursor:grab}
.maplibregl-marker{position:absolute;top:0;left:0;will-change:transform}
#attr{position:absolute;left:8px;bottom:4px;font:10px/14px -apple-system,Roboto,sans-serif;color:rgba(0,0,0,.5);pointer-events:none;z-index:2}
body.dk #attr{color:rgba(255,255,255,.55)}
.me{width:22px;height:22px;border-radius:50%;background:var(--acc,#0A84FF);border:3px solid #fff;box-sizing:border-box;box-shadow:0 1px 4px rgba(0,0,0,.35)}
.me:before{content:"";position:absolute;left:-14px;top:-14px;width:44px;height:44px;border-radius:50%;background:rgba(10,132,255,.22);background:color-mix(in srgb,var(--acc,#0A84FF) 22%,transparent);animation:pulse 2.4s ease-out infinite}
@keyframes pulse{0%{transform:scale(.4);opacity:1}100%{transform:scale(1.4);opacity:0}}
.pin{width:34px;height:46px;transform-origin:50% 100%;animation:drop .38s cubic-bezier(.2,1.4,.4,1)}
@keyframes drop{0%{transform:translateY(-26px) scale(.7);opacity:0}100%{transform:none;opacity:1}}
</style></head>
<body class="${o.dark ? "dk" : ""}"><div id="map"></div><div id="attr"></div>
<script>
var O=${init};
var map=null,ready=false,queue=[],cur=O.style,applied=O.style,raster=false,sat=O.sat,NET=O.net,API=O.api,meMk=null,pinMk=null,selP=null,selColor=null;
var appStops=[],appVer=0,whole={},wholeAt=null,wholeBusy=false,wholeSig="",cells={},cellUse=0,netVer=0,netSig="",netTimer=null,inflight=0,waiting=[],velib={key:"",at:0,data:null},shape=null,movs={},lineGeo={};
var EMPTY={type:"FeatureCollection",features:[]};
var ACC="#0A84FF"; // V11 (Q04) : la couleur de l'appli (Apparence), envoyée par l'appli : position, station choisie, épingle
${NET_RULES_JS}
${STOPS_RULES_JS}
${ICON_JS}
${POLES_JS}
function post(m){var s=JSON.stringify(m);try{if(window.ReactNativeWebView)window.ReactNativeWebView.postMessage(s);else if(window.parent&&window.parent!==window)window.parent.postMessage({__qh:s},"*")}catch(e){}}
window.qh=function(m){if(!ready){queue.push(m);return}try{handle(m)}catch(e){post({type:"log",msg:"qh "+m.type+" "+e})}};
window.addEventListener("message",function(e){var d=e.data;if(d&&d.__qhIn)window.qh(JSON.parse(d.__qhIn))});
document.addEventListener("message",function(e){try{window.qh(JSON.parse(e.data))}catch(x){}});
window.onerror=function(msg){post({type:"log",msg:String(msg)})};
function loadLib(urls,i){var s=document.createElement("script");s.src=urls[i];s.onload=start;s.onerror=function(){if(i+1<urls.length)loadLib(urls,i+1);else post({type:"error",why:"lib"})};document.head.appendChild(s)}
var LIBS=["https://unpkg.com/maplibre-gl@${L}/dist/maplibre-gl.js","https://cdn.jsdelivr.net/npm/maplibre-gl@${L}/dist/maplibre-gl.js","https://cdnjs.cloudflare.com/ajax/libs/maplibre-gl/${L}/maplibre-gl.min.js"];
// V10 (vitesse, hors ligne) : la bibliothèque de la carte (MapLibre, ~800 Ko) gardée dans la réserve de la page, par version ;
// sinon téléchargée une fois puis rangée ; en dernier recours, chargée comme avant (balise script).
var LIBKEY="https://quaidheure.local/lib/maplibre-gl-${L}.js";
function runLib(code){try{var s=document.createElement("script");s.text=code;document.head.appendChild(s)}catch(e){}return !!window.maplibregl}
function fetchLib(i){if(i>=LIBS.length){loadLib(LIBS,0);return}
  fetch(LIBS[i]).then(function(r){if(!r.ok)throw new Error("http "+r.status);return r.text()}).then(function(code){
    if(code.length<100000||!runLib(code))throw new Error("bibliothèque illisible");
    resPut(LIBKEY,code);return true}).then(function(){start()},function(){fetchLib(i+1)})}
function bootLib(){resGet(LIBKEY).then(function(b){
  if(b&&runLib(new TextDecoder().decode(b)))return true;
  if(b&&resv)resv.delete(LIBKEY).catch(function(){});return false}).then(function(ok){if(ok)start();else fetchLib(0)},function(){loadLib(LIBS,0)})}
function same(a,b){return JSON.stringify(a)===JSON.stringify(b)}
function setAttr(){document.getElementById("attr").textContent=raster?O.attr.raster:sat?O.attr.satellite:O.attr.vector}

// le style tel qu'appliqué : en secours (pas de tuiles vectorielles), le fond Esri remplace les couches d'OpenStreetMap
function effective(st){if(!raster)return st;var c=JSON.parse(JSON.stringify(st));
  c.layers.forEach(function(l){if(l.source==="omt"){l.layout=l.layout||{};l.layout.visibility="none"}if(l.id==="esri"||l.id==="esri-ref"){l.layout=l.layout||{};l.layout.visibility="visible"}});return c}

// ------------------------------------------------------------------ la réserve du téléphone (10.0)
// Les fonds de carte (tuiles d'OpenFreeMap, versionnées donc immuables) et les polices passent par le protocole « qhc » :
// lus d'abord dans la réserve de la page (Cache Storage, gardée par la WebView), sinon demandés au réseau puis rangés.
// « Précharger ma région » (Réglages du téléphone › Carte) remplit la même réserve d'avance : zoom et dézoom sans attendre.
var RES="qh-carte-1",resv=null,resP=Promise.resolve(null);
try{if(window.caches&&window.isSecureContext!==false)resP=caches.open(RES).then(function(c){resv=c;return c}).catch(function(){return null})}catch(e){}
function resGet(u){return resv?resv.match(u).then(function(r){return r?r.arrayBuffer():null}).catch(function(){return null}):Promise.resolve(null)}
function resPut(u,buf){if(resv)try{resv.put(u,new Response(buf)).catch(function(){})}catch(e){}}
// V10 : les arrêts de la région gardés sur le téléphone (src/map/stopsRules.ts). À chaque vue, la page trouve ceux autour
// et les envoie à l'appli ({type:"near"}) : tout de suite, même sans réseau. « covered » : le fichier couvre tous les
// réseaux du lieu, l'appli n'a pas besoin de demander au serveur. Le fichier est retéléchargé après 7 jours.
var STOPS_IX="https://quaidheure.local/qh-stops-index",stopsIx=null,stopsDump=null,stopsBusy=false,stopsMiss={};
function stopsDec(b){return JSON.parse(new TextDecoder().decode(b))}
function stopsIndex(){if(stopsIx)return Promise.resolve(stopsIx);if(!resv)return Promise.resolve([]); // réserve pas encore ouverte : relue plus tard
  return resGet(STOPS_IX).then(function(b){try{stopsIx=b?stopsDec(b):[]}catch(e){stopsIx=[]}if(!Array.isArray(stopsIx))stopsIx=[];return stopsIx})}
function stopsView(){if(!map)return;var c=map.getCenter(),lat=c.lat,lon=c.lng;if(map.getZoom()+1<STOPS_ZOOM)return;
  var d=stopsDump&&stopsDump.d;
  if(d&&stopsCovers(d.nets&&d.nets[0]&&d.nets[0].bbox,lat,lon)){
    post({type:"near",lat:lat,lon:lon,covered:!!d.complete,list:stopsNear(d,lat,lon,Math.min(3000,radius()*1.15))});
    if(stopsStale(stopsDump.e,Date.now())&&!stopsBusy){stopsBusy=true;stopsFetch(lat,lon,true)}
    return}
  var cell=lat.toFixed(1)+","+lon.toFixed(1);if(stopsMiss[cell]&&Date.now()<stopsMiss[cell])return;
  if(stopsBusy)return;stopsBusy=true;
  stopsIndex().then(function(ix){var e=stopsFind(ix,lat,lon);if(!e)return null;
    return resGet(e.u).then(function(b){return b?{e:e,d:stopsDec(b)}:null})})
  .then(function(hit){if(hit&&hit.d&&hit.d.st){stopsDump=hit;stopsBusy=false;stopsView();return}
    return stopsFetch(lat,lon,false)})
  .catch(function(){stopsBusy=false;stopsMiss[cell]=Date.now()+60000})}
function stopsFetch(lat,lon,bg){var u=stopsUrl(API,lat,lon),cell=lat.toFixed(1)+","+lon.toFixed(1);
  return fetch(u).then(function(r){if(!r.ok)throw new Error("http "+r.status);return r.arrayBuffer()}).then(function(b){var d=stopsDec(b);
    if(!d||!d.st||!d.nets)throw new Error("fichier vide");
    var e={u:u,k:d.nets.map(function(n){return n.id}).join(","),b:d.nets[0]&&d.nets[0].bbox||null,t:Date.now()};
    if(!stopsCovers(e.b,lat,lon))stopsMiss[cell]=Date.now()+600000; // ce lieu n'a pas de fichier : le serveur, comme avant
    stopsDump={e:e,d:d};stopsBusy=false;if(ready)stopsView(); // arrivé après l'ouverture : les arrêts tout de suite
    // rangé, et l'index relu d'abord : les fichiers des autres régions restent
    return stopsIndex().then(function(ix){if(!resv)return;resPut(u,b);var res=stopsIndexAdd(ix,e);stopsIx=res.ix;
      res.drop.forEach(function(x){resv.delete(x).catch(function(){})});resPut(STOPS_IX,JSON.stringify(stopsIx))})})
  .catch(function(){stopsBusy=false;if(!bg)stopsMiss[cell]=Date.now()+60000})}
// V10 (vitesse) : un arrêt de la région chargé en mémoire avant que la carte existe (voir le démarrage ci-dessous)
function stopsWarm(lat,lon){if(stopsDump||stopsBusy)return;stopsBusy=true;
  stopsIndex().then(function(ix){var e=stopsFind(ix,lat,lon);if(!e)return null;
    return resGet(e.u).then(function(b){return b?{e:e,d:stopsDec(b)}:null})})
  .then(function(hit){if(hit&&hit.d&&hit.d.st){stopsDump=hit;stopsBusy=false;if(ready)stopsView();return}
    return stopsFetch(lat,lon,!ready)})
  .catch(function(){stopsBusy=false})}
// Le démarrage : dès que la réserve est ouverte, la bibliothèque de la carte se charge, et pendant ce temps le fichier
// des arrêts et le réseau entier du lieu de départ sont lus : ils sont prêts quand la carte s'affiche.
resP.then(function(){bootLib();stopsWarm(O.lat,O.lon);wholeNet({lat:O.lat,lon:O.lon})});
function viaRes(st){return JSON.parse(JSON.stringify(st).split("https://tiles.openfreemap.org").join("qhc://tiles.openfreemap.org"))}
function protocol(){if(!maplibregl.addProtocol)return false;
  maplibregl.addProtocol("qhc",function(p,ab){var u="https://"+p.url.slice(6),json=p.type==="json";
    function net(){return fetch(u,{signal:ab&&ab.signal}).then(function(r){if(!r.ok)throw new Error("http "+r.status);return r.arrayBuffer()}).then(function(b){resPut(u,b);return b})}
    // le TileJSON change chaque semaine (nouvelle carte) : réseau d'abord, réserve en secours ; les tuiles : réserve d'abord
    var get=json?net().catch(function(){return resGet(u).then(function(b){if(!b)throw new Error("hors ligne");return b})}):resGet(u).then(function(b){return b||net()});
    return get.then(function(b){if(!json)return{data:b};var tj=JSON.parse(new TextDecoder().decode(b));
      if(tj.tiles)tj.tiles=tj.tiles.map(function(t){return t.replace("https://","qhc://")});return{data:tj}})});
  return true}

// 10.0 Cartoon : les arbres ronds des parcs, dessinés ici ; le style ne donne que leur nom, qui porte leurs couleurs
// (qh-tree-feuillage-contour). Un motif de 128 points répété, neuf arbres de tailles variées semés sans quadrillage, chacun
// avec une ombre douce et un reflet ; ceux qui passent le bord sont redessinés de l'autre côté (le motif se raccorde).
var TREES=[[14,18,7],[52,10,6],[94,24,8],[30,52,6.5],[72,48,7.5],[112,66,6],[16,92,8],[58,88,6],[96,108,7]];
function treeImg(id){var m=/^qh-tree-([0-9a-fA-F]{6})-([0-9a-fA-F]{6})$/.exec(id);if(!m||map.hasImage(id))return;
  var r=2,S=128*r,cv=document.createElement("canvas");cv.width=S;cv.height=S;var c=cv.getContext("2d");
  var n=parseInt(m[1],16),lum=(0.3*(n>>16)+0.59*(n>>8&255)+0.11*(n&255))/255;
  function one(x,y,R){
    c.beginPath();c.ellipse(x+R*0.22,y+R*0.5,R*0.95,R*0.55,0,0,7);c.fillStyle="rgba(0,0,0,"+(lum<0.3?0.22:0.1)+")";c.fill();
    c.beginPath();c.arc(x,y,R,0,7);c.fillStyle="#"+m[1];c.fill();c.lineWidth=1.3*r;c.strokeStyle="#"+m[2];c.stroke();
    c.beginPath();c.arc(x-R*0.3,y-R*0.3,R*0.32,0,7);c.fillStyle="rgba(255,255,255,"+(lum<0.3?0.12:0.3)+")";c.fill()}
  TREES.forEach(function(t){for(var dx=-1;dx<=1;dx++)for(var dy=-1;dy<=1;dy++)one(t[0]*r+dx*S,t[1]*r+dy*S,t[2]*r)});
  map.addImage(id,c.getImageData(0,0,S,S),{pixelRatio:r})}

// V14 (UX-31) : les icônes des stations, des bus et des pôles (src/map/iconArt.ts)
function stationImg(id){if(map.hasImage(id))return;var x=qhIcon(id,2);if(x)map.addImage(id,x.img,{pixelRatio:2,sdf:x.sdf})}

var started=false;
function start(){if(started)return;started=true;
  if(!window.maplibregl){post({type:"error",why:"lib"});return}
  if(protocol()){cur=viaRes(cur);applied=cur}
  var gl=null;try{var cv=document.createElement("canvas");gl=cv.getContext("webgl2")||cv.getContext("webgl")||cv.getContext("experimental-webgl")}catch(e){}
  if(!gl){post({type:"error",why:"webgl"});return}
  try{
    map=new maplibregl.Map({container:"map",style:cur,center:[O.lon,O.lat],zoom:O.zoom-1,minZoom:2,maxZoom:19,maxPitch:60,attributionControl:false,
      pixelRatio:Math.min(window.devicePixelRatio||1,2),validateStyle:false,dragRotate:false,pitchWithRotate:false,touchPitch:true,
      fadeDuration:150,maxTileCacheSize:256,refreshExpiredTiles:false,renderWorldCopies:false,localIdeographFontFamily:"sans-serif"});
  }catch(e){post({type:"error",why:"map"});return}
  map.touchZoomRotate.disableRotation();
  map.on("styleimagemissing",function(e){try{treeImg(e.id);stationImg(e.id)}catch(x){}});
  // les tuiles vectorielles ne viennent pas (réseau, serveur) : fond en images
  var got=false,fell=false;
  function fallback(why){if(got||fell)return;fell=true;raster=true;apply(cur);setAttr();post({type:"log",msg:"raster "+(why||"")})}
  var timer=setTimeout(function(){fallback("9 s sans tuile")},9000);
  map.on("sourcedata",function(e){if(e.sourceId==="omt"&&e.tile){got=true;clearTimeout(timer)}});
  map.on("error",function(e){var src=e&&e.sourceId;var msg=String(e&&e.error&&e.error.message||"");if(!got&&(src==="omt"||/openfreemap|tiles\\.json|planet/i.test(msg)))fallback((src||"")+" "+msg)});
  // V10 (vitesse) : la carte se montre et reçoit ses données dès que son style est lu, sans attendre toutes les tuiles
  // de la première vue (« load ») : les stations et les lignes apparaissent pendant que le fond se dessine
  function first(){if(ready)return;ready=true;setAttr();post({type:"ready",raster:raster});
    var q=queue;queue=[];q.forEach(function(m){try{handle(m)}catch(e){}});refill();region();net()}
  map.on("style.load",first);map.on("load",first);
  // par précaution : une fois la carte entièrement chargée, stations et lignes sont reposées une fois (si un envoi fait
  // plus tôt, pendant la lecture du style, avait été perdu)
  map.once("load",function(){if(ready)refill()});
  map.on("moveend",function(){gest=false;region();net();if(pendingTick){pendingTick=false;tick()}});
  // V11 (D12) : rien n'est chargé pendant le geste ; tout attend que le doigt s'arrête (moveend, plus haut)
  map.on("movestart",function(e){if(e&&e.originalEvent){gest=true;selBack=null;post({type:"gesture"})}});
  map.on("click",click);
  longPress();
  setAttr();
}

// ------------------------------------------------------------------ appliquer un style : seulement ce qui change
function apply(next){
  if(maplibregl.addProtocol)next=viaRes(next);
  var b=effective(next),old=applied;applied=b;cur=next;
  var ids=old.layers.map(function(l){return l.id}).join(),nids=b.layers.map(function(l){return l.id}).join();
  if(ids!==nids){map.setStyle(b,{diff:false});map.once("style.load",refill);return}
  if(!same(old.light,b.light)&&b.light)map.setLight(b.light);
  // une source d'images qui change (Esri clair ↔ sombre) : on la remplace avec ses couches
  Object.keys(b.sources).forEach(function(k){var s1=old.sources[k],s2=b.sources[k];if(s2.type==="geojson"||same(s1,s2))return;
    var users=b.layers.map(function(l,i){return{l:l,i:i}}).filter(function(x){return x.l.source===k});
    users.forEach(function(x){if(map.getLayer(x.l.id))map.removeLayer(x.l.id)});if(map.getSource(k))map.removeSource(k);map.addSource(k,s2);
    users.forEach(function(x){var before=null;for(var j=x.i+1;j<b.layers.length;j++){if(map.getLayer(b.layers[j].id)){before=b.layers[j].id;break}}map.addLayer(x.l,before||undefined)})});
  b.layers.forEach(function(l,i){var o=old.layers[i];if(!map.getLayer(l.id))return;
    ["paint","layout"].forEach(function(part){var x=o[part]||{},y=l[part]||{};var keys={};Object.keys(x).concat(Object.keys(y)).forEach(function(k){keys[k]=1});
      Object.keys(keys).forEach(function(k){if(same(x[k],y[k]))return;var v=y[k]===undefined?null:y[k];
        try{if(part==="paint")map.setPaintProperty(l.id,k,v);else map.setLayoutProperty(l.id,k,v)}catch(e){post({type:"log",msg:"set "+l.id+"."+k+" "+e})}})});
    if(!same(o.filter,l.filter))map.setFilter(l.id,l.filter||null);
    if(o.minzoom!==l.minzoom||o.maxzoom!==l.maxzoom)map.setLayerZoomRange(l.id,l.minzoom==null?0:l.minzoom,l.maxzoom==null?24:l.maxzoom)});
}

// ------------------------------------------------------------------ les données posées sur la carte
function src(id,data){var s=map&&map.getSource(id);if(s)s.setData(data||EMPTY)}
function refill(){wholeSig="";netSig="";pushNet();pushBus();pushVelib();pushSel();pushShape();pushMov()}
function pushBus(){src("qh-bus",{type:"FeatureCollection",features:appStops.filter(function(s){return!s.big}).map(function(s){return{type:"Feature",geometry:{type:"Point",coordinates:[s.lon,s.lat]},properties:{id:s.id,name:s.name,color:s.color}}})})}
// V11 (M01) : la station touchée fait ressortir ses lignes, les autres s'effacent
var selHl=null,selBack=null,selIcon=null,selRing=[];
function pushHl(){["qh-line","qh-line-case"].forEach(function(id){if(!map.getLayer(id))return;
  map.setPaintProperty(id,"line-opacity",selHl&&selHl.length?["interpolate",["linear"],["zoom"],6.5,0,7.5,["case",["in",["concat",["get","mode"],":",["upcase",["get","code"]]],["literal",selHl]],1,0.22]]:["interpolate",["linear"],["zoom"],6.5,0,7.5,1])})}
function pushSel(){pushHl();src("qh-sel",selP?{type:"FeatureCollection",features:[{type:"Feature",geometry:{type:"Point",coordinates:[selP.lon,selP.lat]},properties:Object.assign({color:selColor||ACC},selIcon?Object.assign({icon:selIcon},qhRingProps(selRing)):{})}]}:EMPTY)}
function pushShape(){src("qh-shape",shape||EMPTY)}

// ------------------------------------------------------------------ tracés et stations, par carreaux fixes
function levelOf(az){var L=O.levels;return az>=L.fine.from?"fine":az>=L.mid.from?"mid":az>=L.coarse.from?"coarse":null}
function tileX(lon,n){return Math.floor((lon+180)/360*n)}
function tileY(lat,n){var r=Math.max(-85,Math.min(85,lat))*Math.PI/180;return Math.floor((1-Math.log(Math.tan(r)+1/Math.cos(r))/Math.PI)/2*n)}
function tileLat(y,n){return Math.atan(Math.sinh(Math.PI*(1-2*y/n)))*180/Math.PI}
function viewCells(level){var tz=O.levels[level].cell,n=Math.pow(2,tz),b=map.getBounds();
  var x0=tileX(b.getWest(),n),x1=tileX(b.getEast(),n),y0=tileY(b.getNorth(),n),y1=tileY(b.getSouth(),n),out=[];
  for(var x=x0;x<=x1;x++)for(var y=y0;y<=y1;y++){if(out.length<24)out.push({key:level+"/"+x+"/"+y,level:level,x:x,y:y,n:n})}return out}
// toujours les quatre modes lourds (mêmes adresses, donc mêmes caches ; la carte les montre ou non), le bus en plus
function busOn(){return NET.modes.indexOf("bus")>=0}
function netModes(){return "bus"}
function cellUrl(c){var lat=(tileLat(c.y,c.n)+tileLat(c.y+1,c.n))/2,lon=(c.x+.5)/c.n*360-180;
  var half=40075016*Math.cos(lat*Math.PI/180)/c.n/2;
  return API+"/map/lines?lat="+lat.toFixed(5)+"&lon="+lon.toFixed(5)+"&r="+Math.round(half*1.08)+"&z="+O.levels[c.level].z+"&modes="+netModes()+"&stations=0"}
function fetchCell(c){var url=cellUrl(c),k=c.key+"|"+netModes(),hit=cells[k];
  if(hit&&(hit.busy||(hit.data&&!(hit.retry&&Date.now()>hit.retry))||(!hit.data&&Date.now()<hit.retry)))return;
  cells[k]={busy:true,use:++cellUse,c:c};
  if(inflight>=4){waiting.push(c);return}
  inflight++;
  fetch(url).then(function(r){if(!r.ok)throw new Error("http "+r.status);return r.json()}).then(function(d){
    if(d.loading&&!(d.features||[]).length){cells[k]={retry:Date.now()+4000,use:cellUse,c:c};setTimeout(net,4200);return}
    cells[k]={data:d.features||[],use:++cellUse,c:c};netVer++;if(d.loading)cells[k].retry=Date.now()+5000;schedulePush()})
  .catch(function(){cells[k]={retry:Date.now()+15000,use:cellUse,c:c}})
  .then(function(){inflight--;var nx=waiting.shift();if(nx){delete cells[nx.key+"|"+netModes()];fetchCell(nx)}});
  // la mémoire reste petite : on oublie les carreaux les plus anciennement vus
  var keys=Object.keys(cells);if(keys.length>140){keys.sort(function(a,b){return cells[a].use-cells[b].use}).slice(0,keys.length-120).forEach(function(x){if(!cells[x].busy)delete cells[x]})}}
function net(){if(!map||!ready)return;wholeNet();var az=map.getZoom()+1,lv=levelOf(az);
  if(lv&&busOn())viewCells(lv).forEach(fetchCell);schedulePush();velibNet()}
// 10.0 : tout le réseau lourd (métro, RER, train, tram) d'un coup, lignes entières, gardé ; on ne redemande que si l'on
// part à plus de 30 km de là (une autre ville). Plus de lignes coupées ni de clignotement en zoomant.
function wholeNet(at){if(wholeBusy)return;var p=at;if(!p){if(!map)return;var c=map.getCenter();p={lat:c.lat,lon:c.lng}}
  if(wholeAt&&dist([wholeAt.lon,wholeAt.lat],[p.lon,p.lat])<30000)return;
  wholeBusy=true;var nu=API+"/map/network?lat="+p.lat.toFixed(2)+"&lon="+p.lon.toFixed(2);
  // la dernière version gardée sur le téléphone s'affiche tout de suite (serveur endormi, pas de réseau)
  // V10 : une version partielle (« loading ») ne remplace jamais une version complète (src/map/netRules.ts)
  resGet(nu).then(function(b){if(!b)return;try{var d=JSON.parse(new TextDecoder().decode(b)),k=(d.networks||[]).join(",")||"?";
    if(netUseStored(whole[k],d)){whole[k]={data:d.features,use:Date.now(),old:true,full:true};wholeVer++;pushNet()}}catch(e){}});
  fetch(nu).then(function(r){return r.arrayBuffer()}).then(function(b){var d=JSON.parse(new TextDecoder().decode(b));if(!d.loading)resPut(nu,b);return d}).then(function(d){var k=(d.networks||[]).join(",")||"?";
    if(!netReplace(whole[k],d)){if(whole[k])whole[k].use=Date.now();setTimeout(function(){wholeBusy=false;wholeAt=null;net()},(d.features||[]).length?6000:5000);return}
    whole[k]={data:d.features||[],use:Date.now(),full:!d.loading};wholeVer++;wholeAt=d.loading?null:p;
    var ks=Object.keys(whole);if(ks.length>3){ks.sort(function(a,b){return whole[a].use-whole[b].use});delete whole[ks[0]]}
    wholeBusy=false;pushNet();if(d.loading)setTimeout(function(){wholeAt=null;net()},6000)})
  .catch(function(){setTimeout(function(){wholeBusy=false},15000)})}
function schedulePush(){clearTimeout(netTimer);netTimer=setTimeout(pushNet,60)}
// ce qu'on montre : le réseau lourd entier (posé une seule fois tant qu'il ne change pas) ; les bus, par carreaux de la
// finesse voulue (tant qu'il en manque, ceux d'une autre finesse déjà là), dans leur propre couche
// V10 (fluidité) : le réseau entier n'est renvoyé à la carte (qui le redécoupe, coûteux) que s'il change, ou si les
// stations en plus venues de l'appli changent ; plus à chaque envoi d'arrêts de l'appli (src/map/netRules.ts)
var wholeVer=0,wholeIdsSig="",wholeIds={};
function pushNet(){if(!map||!map.getSource("qh-net"))return;
  var wk=Object.keys(whole).sort(),ws=wk.join(";")+"#"+wholeVer;
  if(ws!==wholeIdsSig){wholeIdsSig=ws;wholeIds={};wk.forEach(function(k){whole[k].data.forEach(function(f){if(f.properties.kind==="st")wholeIds[f.properties.id]=1})})}
  // les stations que l'appli connaît déjà et que le réseau n'a pas (réseaux sans tracés, ou en attendant le serveur)
  var extra=netExtras(appStops,wholeIds),sig=ws+"|"+netExtrasSig(extra);
  if(sig!==wholeSig){wholeSig=sig;var feats=[],seen={};
    // V11 (D29) : les tracés d'une version partielle (le serveur prépare encore un réseau) ne sont pas dessinés : un
    // réseau n'apparaît qu'entier, jamais des lignes à moitié tracées ; ses stations, elles, se montrent déjà
    wk.forEach(function(k){var part=!whole[k].full;whole[k].data.forEach(function(f){if(f.properties.kind==="st"){if(seen[f.properties.id])return;seen[f.properties.id]=1}else if(part)return;feats.push(f)})});
    extra.forEach(function(s){var heavy=(s.modes||"").split(",").filter(function(m){return m&&m!=="bus"});
      feats.push({type:"Feature",geometry:{type:"Point",coordinates:[s.lon,s.lat]},properties:{kind:"st",id:s.id,name:s.name,color:s.color,hub:s.hub?1:0,heavy:heavy.join(","),modes:s.modes,lines:"",idf:s.idf?1:0}})});
    src("qh-net",{type:"FeatureCollection",features:feats});src("qh-pole",{type:"FeatureCollection",features:qhPoles(feats,extra)})}
  pushBusLines()}
function pushBusLines(){if(!map.getSource("qh-netbus"))return;if(!busOn()){if(netSig!=="off"){netSig="off";src("qh-netbus",EMPTY)}return}
  var az=map.getZoom()+1,lv=levelOf(az),mk="|"+netModes(),use=[],missing=false;
  if(lv)viewCells(lv).forEach(function(c){var h=cells[c.key+mk];if(h&&h.data){h.use=++cellUse;use.push(c.key+mk)}else if(!h||h.busy)missing=true});
  // V11 (D29) : tant qu'une case de la vue arrive encore, on garde le dessin d'avant (pas de lignes de bus coupées net)
  if(lv&&missing&&netSig&&netSig!=="off")return;
  if(lv&&missing){var b=map.getBounds();Object.keys(cells).forEach(function(k){var h=cells[k];if(!h.data||k.indexOf(mk)<0||h.c.level===lv)return;
    var c=h.c,w=c.x/c.n*360-180,e=(c.x+1)/c.n*360-180,nn=tileLat(c.y,c.n),s=tileLat(c.y+1,c.n);
    if(e>=b.getWest()&&w<=b.getEast()&&nn>=b.getSouth()&&s<=b.getNorth())use.push(k)})}
  var sig=use.sort().join(";")+"#"+netVer;if(sig===netSig)return;netSig=sig;
  var feats=[];use.forEach(function(k){cells[k].data.forEach(function(f){if(f.properties.kind==="line")feats.push(f)})});
  src("qh-netbus",{type:"FeatureCollection",features:feats})}

// Vélib' : de près, autour de la vue, au plus une fois par minute au même endroit
function velibNet(){if(!NET.velib||!map)return;var az=map.getZoom()+1;if(az<14.2)return;var c=map.getCenter(),r=Math.min(4000,Math.max(600,radius()*1.3));
  var key=c.lat.toFixed(3)+","+c.lng.toFixed(3)+","+Math.round(r/500);if(key===velib.key&&Date.now()-velib.at<60000)return;velib.key=key;velib.at=Date.now();
  fetch(API+"/map/velib?lat="+c.lat.toFixed(5)+"&lon="+c.lng.toFixed(5)+"&r="+Math.round(r)).then(function(x){return x.json()}).then(function(d){velib.data=d;pushVelib()}).catch(function(){velib.at=0})}
function pushVelib(){src("qh-velib",NET.velib&&velib.data?velib.data:EMPTY)}

// ------------------------------------------------------------------ rames en mouvement (Labo, « Rame en mouvement ») :
// un point posé sur le tracé d'une ligne (/api/map/line/{id}), à une fraction du trajet, au plus près d'une position, ou
// (st, back, dest) à « back » mètres en amont d'une station, du côté d'où vient la rame (à l'opposé de son terminus
// « dest », retrouvé parmi les stations de la carte) ; il glisse le long du tracé jusqu'à sa nouvelle place
function lineParts(fc){var parts=[];(fc.features||[]).forEach(function(f){var g=f.geometry,cs=g.type==="LineString"?[g.coordinates]:g.type==="MultiLineString"?g.coordinates:[];
  cs.forEach(function(pts){var d=[0];for(var i=1;i<pts.length;i++)d.push(d[i-1]+dist(pts[i-1],pts[i]));if(pts.length>1)parts.push({pts:pts,cum:d,len:d[d.length-1]})})});return parts}
function dist(a,b){var k=Math.cos((a[1]+b[1])/2*Math.PI/180);var dx=(b[0]-a[0])*111320*k,dy=(b[1]-a[1])*110540;return Math.sqrt(dx*dx+dy*dy)}
function at(part,d){d=Math.max(0,Math.min(part.len,d));var c=part.cum,i=1;while(i<c.length-1&&c[i]<d)i++;var a=part.pts[i-1],b=part.pts[i],t=(d-c[i-1])/Math.max(1e-6,c[i]-c[i-1]);return[a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t]}
function snap(parts,p){var best=null;parts.forEach(function(part,pi){for(var i=1;i<part.pts.length;i++){var a=part.pts[i-1],b=part.pts[i],k=Math.cos(p.lat*Math.PI/180);
  var ax=(a[0]-p.lon)*k,ay=a[1]-p.lat,bx=(b[0]-p.lon)*k,by=b[1]-p.lat,vx=bx-ax,vy=by-ay,L=vx*vx+vy*vy,t=L?Math.max(0,Math.min(1,-(ax*vx+ay*vy)/L)):0;
  var x=ax+vx*t,y=ay+vy*t,dd=x*x+y*y;if(!best||dd<best.dd)best={dd:dd,part:pi,d:part.cum[i-1]+(part.cum[i]-part.cum[i-1])*t}}});return best}
function handleMov(list){var keep={};(list||[]).forEach(function(m){keep[m.id]=1;var g=lineGeo[m.line];
  if(!g){if(g!==null){lineGeo[m.line]=null;fetch(API+"/map/line/"+encodeURIComponent(m.line)+"?z=13").then(function(r){return r.json()}).then(function(fc){lineGeo[m.line]=lineParts(fc);handleMov(list)}).catch(function(){delete lineGeo[m.line]})}return}
  if(!g.length)return;var tgt=m.st?upstream(g,m):m.p?snap(g,m.p):{part:0,d:(m.frac||0)*g[0].len};if(!tgt)return;
  var mv=movs[m.id];if(!mv||mv.part!==tgt.part){movs[m.id]={part:tgt.part,from:tgt.d,to:tgt.d,t0:0,ms:0,color:m.color||ACC,label:m.label||"",g:g}}
  else{var now=Date.now(),d=mv.ms?mv.from+(mv.to-mv.from)*Math.min(1,(now-mv.t0)/mv.ms):mv.to;mv.from=d;mv.to=tgt.d;mv.t0=now;mv.ms=Math.max(0,m.ms==null?1200:m.ms);mv.color=m.color||mv.color;mv.label=m.label||mv.label}});
  Object.keys(movs).forEach(function(k){if(!keep[k])delete movs[k]});tick()}
function norm(x){return String(x||"").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g,"").replace(/[^a-z0-9]+/g," ").trim()}
function stopNamed(name){var n=norm(name);if(!n)return null;var best=null;Object.keys(whole).forEach(function(k){whole[k].data.forEach(function(f){
  if(best||f.properties.kind!=="st")return;var x=norm(f.properties.name);if(x===n||x.indexOf(n)===0||n.indexOf(x)===0)best=f.geometry.coordinates})});return best}
function upstream(g,m){var s=snap(g,m.st);if(!s)return null;var T=stopNamed(m.dest);if(!T)return null;var t=snap(g,{lon:T[0],lat:T[1]});
  if(!t||t.part!==s.part||Math.abs(t.d-s.d)<50)return null;var sign=t.d>s.d?-1:1;var part=g[s.part];
  return{part:s.part,d:Math.max(0,Math.min(part.len,s.d+sign*Math.max(0,m.back||0)))}}
// V11 (Q06) : pendant que le doigt bouge la carte, les rames ne sont pas redessinées (tout le temps de dessin va au geste)
var ticking=false,gest=false,pendingTick=false;
function tick(){if(ticking)return;ticking=true;requestAnimationFrame(function(){ticking=false;if(gest){pendingTick=true;return}var now=Date.now(),more=false;pushMov(now);
  Object.keys(movs).forEach(function(k){var m=movs[k];if(m.ms&&now-m.t0<m.ms)more=true});if(more)tick()})}
function pushMov(now){now=now||Date.now();src("qh-mov",{type:"FeatureCollection",features:Object.keys(movs).map(function(k){var m=movs[k],t=m.ms?Math.min(1,(now-m.t0)/m.ms):1,e=t<.5?2*t*t:1-Math.pow(-2*t+2,2)/2;
  return{type:"Feature",geometry:{type:"Point",coordinates:at(m.g[m.part],m.from+(m.to-m.from)*e)},properties:{id:k,color:m.color,label:m.label}}})})}

// ------------------------------------------------------------------ messages de l'appli
function handle(m){
  if(m.type==="style"){O.attr=m.attr||O.attr;sat=!!m.sat;var nn=m.net||NET,changed=!same(nn,NET);NET=nn;
    document.body.style.background=m.bg||document.body.style.background;document.body.className=m.dark?"dk":"";
    apply(m.style);setAttr();if(changed){netSig="";net();pushVelib()}}
  else if(m.type==="acc"){ACC=m.c||ACC;document.documentElement.style.setProperty("--acc",ACC);if(ready)pushSel()}
  else if(m.type==="stops"){appStops=m.list||[];appVer++;pushBus();pushNet()}
  else if(m.type==="sel"){var wasSel=!!selP;selP=m.p||null;selColor=m.color||null;selHl=m.hl||null;selIcon=m.icon||null;selRing=m.ring||[];pushSel();
    if(!selP&&wasSel&&selBack){var b=selBack;selBack=null;map.easeTo({center:b.c,zoom:b.z,duration:350})}
    // V11 (C08) : la station touchée reste visible au-dessus de la fiche ; la carte ne bouge que si elle serait cachée
    if(selP&&m.hide){var pt=map.project([selP.lon,selP.lat]),H=map.getCanvas().clientHeight,W=map.getCanvas().clientWidth;
      if(pt.y>H-m.hide-30||pt.y<90||pt.x<20||pt.x>W-20){if(!wasSel||!selBack)selBack={c:map.getCenter(),z:map.getZoom()};
        map.easeTo({center:[selP.lon,selP.lat],offset:[0,-m.hide/2],duration:350})}}}
  else if(m.type==="me"){if(!m.p){if(meMk){meMk.remove();meMk=null}return}
    if(!meMk){var e=document.createElement("div");e.className="me";meMk=new maplibregl.Marker({element:e}).setLngLat([m.p.lon,m.p.lat]).addTo(map)}else meMk.setLngLat([m.p.lon,m.p.lat])}
  else if(m.type==="pin"){if(pinMk){pinMk.remove();pinMk=null}if(!m.p)return;
    var e2=document.createElement("div");e2.className="pin";
    e2.innerHTML='<svg width="34" height="46" viewBox="0 0 34 46"><path d="M17 45c0 0 15-15.5 15-27A15 15 0 0 0 2 18c0 11.5 15 27 15 27z" fill="'+(m.color||ACC)+'" stroke="#fff" stroke-width="3"/><circle cx="17" cy="18" r="5.2" fill="#fff"/></svg>';
    pinMk=new maplibregl.Marker({element:e2,anchor:"bottom"}).setLngLat([m.p.lon,m.p.lat]).addTo(map)}
  else if(m.type==="fly"){map.flyTo({center:[m.p.lon,m.p.lat],zoom:m.zoom!=null?m.zoom-1:map.getZoom(),speed:1.6,curve:1.3,essential:true})}
  else if(m.type==="padding"){map.easeTo({padding:{top:m.top||0,bottom:m.bottom||0,left:0,right:0},duration:250})}
  else if(m.type==="shape"){shape=m.data||null;pushShape()}
  else if(m.type==="mov"){handleMov(m.list)}
}

// la vue : centre, zoom (à la manière des tuiles de 256 px, comme le reste de l'appli) et rayon visible
function radius(){var c=map.getCenter(),ne=map.getBounds().getNorthEast();var dy=(ne.lat-c.lat)*111000,dx=(ne.lng-c.lng)*111000*Math.cos(c.lat*Math.PI/180);return Math.sqrt(dx*dx+dy*dy)}
function region(){if(!map)return;var c=map.getCenter();post({type:"region",lat:c.lat,lon:c.lng,zoom:map.getZoom()+1,radius:radius(),pitch:map.getPitch()});stopsView()}

// un toucher : une station (ou un groupe d'arrêts, qu'on ouvre en zoomant), sinon un point
var TAP=["qh-hub","qh-st","qh-hub-i","qh-st-i","qh-bus","qh-bus-i","qh-bus-cluster"];
// V11 (C07) : de loin, une grande station se touche facilement (zone de toucher plus grande)
function stopAt(pt){var r=map.getZoom()<11?22:14;var f=map.queryRenderedFeatures([[pt.x-r,pt.y-r],[pt.x+r,pt.y+r]],{layers:TAP.filter(function(l){return map.getLayer(l)})});
  if(!f.length)return null;var best=null,bd=1e9;f.forEach(function(x){var p=map.project(x.geometry.coordinates);var big=x.properties.kind==="st"?(x.properties.hub?90:60):0;var d=(p.x-pt.x)*(p.x-pt.x)+(p.y-pt.y)*(p.y-pt.y)-big;if(d<bd){bd=d;best=x}});return best}
function click(e){if(longFired){longFired=false;return}var f=stopAt(e.point);
  if(f&&f.properties.cluster){var s=map.getSource("qh-bus"),c=f.geometry.coordinates;try{var r=s.getClusterExpansionZoom(f.properties.cluster_id);if(r&&r.then)r.then(function(z){map.easeTo({center:c,zoom:z+0.3})})}catch(x){}return}
  if(f&&f.properties.id){var p=f.properties,c2=f.geometry.coordinates,lines=[];try{lines=p.lines?JSON.parse(p.lines):[]}catch(x){}
    // V11 (D25) : la station est dessinée sur ses tracés ; on garde sa vraie position (lat0/lon0) pour la suite
    post({type:"stop",id:p.id,st:{id:p.id,name:p.name,lat:p.lat0!=null?p.lat0:c2[1],lon:p.lon0!=null?p.lon0:c2[0],lines:lines}});return}
  post({type:"press",lat:e.lngLat.lat,lon:e.lngLat.lng})}

// appui long : épingle (au doigt) ; clic droit à la souris
var longT=null,longFired=false,startPt=null;
function longPress(){var c=map.getCanvasContainer();
  c.addEventListener("touchstart",function(e){if(e.touches.length!==1){clearTimeout(longT);return}var t=e.touches[0],r=c.getBoundingClientRect();startPt={x:t.clientX-r.left,y:t.clientY-r.top};clearTimeout(longT);
    longT=setTimeout(function(){longFired=true;var ll=map.unproject([startPt.x,startPt.y]);post({type:"long",lat:ll.lat,lon:ll.lng})},520)},{passive:true});
  c.addEventListener("touchmove",function(e){if(!startPt)return;var t=e.touches[0],r=c.getBoundingClientRect();if(e.touches.length>1||Math.abs(t.clientX-r.left-startPt.x)+Math.abs(t.clientY-r.top-startPt.y)>10)clearTimeout(longT)},{passive:true});
  c.addEventListener("touchend",function(){clearTimeout(longT);setTimeout(function(){longFired=false},400)},{passive:true});
  map.on("contextmenu",function(e){if(e.originalEvent&&e.originalEvent.preventDefault)e.originalEvent.preventDefault();if(longFired||startPt)return;post({type:"long",lat:e.lngLat.lat,lon:e.lngLat.lng})});
}
</script></body></html>`;
}
