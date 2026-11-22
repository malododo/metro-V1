// 10.0 · « Précharger ma région » : une petite page sans carte, ouverte en invisible depuis Réglages du téléphone › Carte,
// à la MÊME adresse que la carte (https://quaidheure.local/) : elle remplit la même réserve (Cache Storage « qh-carte-1 »)
// que la carte lit ensuite d'abord (voir protocol() dans mapHtml.ts). Elle range :
//   · le réseau entier (lignes et stations) de la région ;
//   · les fonds de carte d'OpenFreeMap du zoom 6 au zoom 13 sur toute la région, et le zoom 14 (qui sert aussi pour tous les
//     zooms plus proches) dans un rayon de 12 km autour de chez soi ; les polices latines ;
//   · au plus 150 Mo ; les tuiles d'une ancienne version de la carte sont effacées.
// Appli → page : window.qh({type: "start" | "clear" | "stat"}) ; page → appli : {type: "stat" | "progress" | "done" | "wait" | "error"}.
import { STOPS_RULES_JS } from "@/src/map/stopsRules";

export const PRELOAD_BASE = "https://quaidheure.local/";
export type PreloadOpts = { api: string; lat: number; lon: number; wifiOnly: boolean; budgetMb?: number };

export function preloadHtml(o: PreloadOpts) {
  const O = JSON.stringify({ api: o.api, lat: o.lat, lon: o.lon, wifi: o.wifiOnly, budget: (o.budgetMb ?? 150) * 1048576 });
  return `<!doctype html><html><head><meta charset="utf-8"></head><body><script>
var O=${O},RES="qh-carte-1",busy=false,stop=false;
function post(m){try{window.ReactNativeWebView.postMessage(JSON.stringify(m))}catch(e){}}
function store(){return window.caches?caches.open(RES):Promise.reject(new Error("pas de réserve"))}
function stat(){store().then(function(c){return c.keys()}).then(function(k){var n=k.length;
  return (navigator.storage&&navigator.storage.estimate?navigator.storage.estimate():Promise.resolve({usage:0})).then(function(e){post({type:"stat",items:n,bytes:e.usage||0})})})
  .catch(function(e){post({type:"error",why:String(e&&e.message||e)})})}
function tx(lon,n){return Math.floor((lon+180)/360*n)}
function ty(lat,n){var r=lat*Math.PI/180;return Math.floor((1-Math.log(Math.tan(r)+1/Math.cos(r))/Math.PI)/2*n)}
function tiles(tpl,box,z0,z1){var out=[];for(var z=z0;z<=z1;z++){var n=Math.pow(2,z);
  for(var x=tx(box[0],n);x<=tx(box[2],n);x++)for(var y=ty(box[3],n);y<=ty(box[1],n);y++)out.push(tpl.replace("{z}",z).replace("{x}",x).replace("{y}",y))}return out}
function around(lat,lon,km){var dl=km/111,dn=km/(111*Math.cos(lat*Math.PI/180));return[lon-dn,lat-dl,lon+dn,lat+dl]}
${STOPS_RULES_JS}
// V10 : les arrêts de la région, rangés comme le fait la carte (même adresse, même index : voir stopsView dans mapHtml.ts)
var STOPS_IX="https://quaidheure.local/qh-stops-index";
function stopsSave(cache){var u=stopsUrl(O.api,O.lat,O.lon);
  return fetch(u).then(function(r){if(!r.ok)throw new Error("http "+r.status);return r.arrayBuffer()}).then(function(b){
    var d=JSON.parse(new TextDecoder().decode(b));if(!d||!d.st||!d.nets)return;
    var e={u:u,k:d.nets.map(function(n){return n.id}).join(","),b:d.nets[0]&&d.nets[0].bbox||null,t:Date.now()};
    return cache.match(STOPS_IX).then(function(r){return r?r.json():[]}).catch(function(){return []}).then(function(ix){
      var res=stopsIndexAdd(Array.isArray(ix)?ix:[],e);res.drop.forEach(function(x){cache.delete(x).catch(function(){})});
      cache.put(u,new Response(b));return cache.put(STOPS_IX,new Response(JSON.stringify(res.ix))).then(function(){return b.byteLength})})})
  .catch(function(){return 0})}
// V10 : le réseau n'est rangé que complet. Pendant que le serveur relit ses tracés (« loading »), on attend et on redemande
// (5 fois au plus) ; une version partielle n'écrase jamais la version complète déjà rangée (voir src/map/netRules.ts).
function netFull(u,n){return fetch(u).then(function(r){return r.arrayBuffer()}).then(function(b){var d;
  try{d=JSON.parse(new TextDecoder().decode(b))}catch(e){return b}
  if(!d.loading||n>=5||stop)return b;
  return new Promise(function(ok){setTimeout(ok,8000)}).then(function(){return netFull(u,n+1)})})}
function start(){if(busy)return;busy=true;stop=false;
  var ct=navigator.connection&&navigator.connection.type;
  if(O.wifi&&ct&&ct!=="wifi"&&ct!=="ethernet"&&ct!=="unknown"){busy=false;post({type:"wait",why:"wifi"});return}
  var cache,bytes=0,done=0,list=[],nu=O.api+"/map/network?lat="+O.lat.toFixed(2)+"&lon="+O.lon.toFixed(2);
  store().then(function(c){cache=c;return netFull(nu,0)}).then(function(b){
    var d=JSON.parse(new TextDecoder().decode(b));if(!d.loading){cache.put(nu,new Response(b));bytes+=b.byteLength}
    var box=d.bbox||around(O.lat,O.lon,25);
    return stopsSave(cache).then(function(n){bytes+=n||0;return box})}).then(function(box){
    return fetch("https://tiles.openfreemap.org/planet").then(function(r){return r.arrayBuffer()}).then(function(tb){
      cache.put("https://tiles.openfreemap.org/planet",new Response(tb));
      var tj=JSON.parse(new TextDecoder().decode(tb)),tpl=tj.tiles[0],ver=tpl.split("/{z}")[0];
      // les tuiles d'une ancienne version de la carte ne servent plus : on les efface
      return cache.keys().then(function(ks){return Promise.all(ks.filter(function(q){return q.url.indexOf("/planet/")>0&&q.url.indexOf(ver)<0}).map(function(q){return cache.delete(q)}))})
      .then(function(){var pad=0.04;box=[box[0]-pad,box[1]-pad,box[2]+pad,box[3]+pad];
        list=tiles(tpl,box,6,13).concat(tiles(tpl,around(O.lat,O.lon,12),14,14));
        ["Noto Sans Regular","Noto Sans Bold","Noto Sans Italic"].forEach(function(f){["0-255","256-511","8192-8447"].forEach(function(r){list.push("https://tiles.openfreemap.org/fonts/"+encodeURIComponent(f)+"/"+r+".pbf")})})})})})
  .then(function(){var i=0,total=list.length;post({type:"progress",done:0,total:total,bytes:bytes});
    return new Promise(function(res){var live=0;function next(){
      if(stop||bytes>O.budget||i>=total){if(!live)res();return}
      var u=list[i++];live++;cache.match(u).then(function(h){if(h)return null;return fetch(u).then(function(r){if(!r.ok)return null;return r.arrayBuffer().then(function(b){bytes+=b.byteLength;return cache.put(u,new Response(b))})})})
      .catch(function(){}).then(function(){live--;done++;if(done%25===0||done===total)post({type:"progress",done:done,total:total,bytes:bytes});next()})}
      for(var k=0;k<6;k++)next()})})
  .then(function(){busy=false;post({type:"done",at:Date.now(),capped:bytes>O.budget,stopped:stop});stat()})
  .catch(function(e){busy=false;post({type:"error",why:String(e&&e.message||e)})})}
window.qh=function(m){if(m.type==="start")start();else if(m.type==="stop")stop=true;else if(m.type==="clear"){stop=true;(window.caches?caches.delete(RES):Promise.resolve()).then(stat)}else if(m.type==="stat")stat()};
post({type:"ready"});
</script></body></html>`;
}
