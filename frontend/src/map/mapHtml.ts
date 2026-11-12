// La carte (9.0) : une vraie carte vectorielle, nette à tous les zooms, avec les noms des pays, des villes, des rues,
// comme dans Maps. MapLibre (libre, sans clé) dessine les données d'OpenStreetMap servies par OpenFreeMap (gratuit,
// sans compte), en gris clair ou en sombre, et les noms dans la langue de l'appli. Par-dessus : les stations (pastilles
// à la couleur de leurs lignes), votre position, l'épingle.
// Cette page tourne dans une WebView (Android, iPhone) ou une iframe (appli web) ; elle parle à l'appli par messages :
//   appli → carte : window.qh({type: "stops" | "sel" | "me" | "pin" | "fly" | "mode", …})
//   carte → appli : {type: "ready" | "region" | "stop" | "press" | "long" | "gesture" | "error", …}
// Si la carte vectorielle ne peut pas se charger (pas de WebGL, pas de réseau vers les tuiles), elle passe à un fond
// en images (Esri, gris, avec ses noms de lieux), et en dernier recours elle prévient l'appli (« error »).

export type MapHtmlOpts = { lat: number; lon: number; zoom: number; dark: boolean; lang: string; web?: boolean };

const LIB = "4.7.1";

export function mapHtml(o: MapHtmlOpts) {
  const init = JSON.stringify({ lat: o.lat, lon: o.lon, zoom: o.zoom, dark: o.dark, lang: o.lang, web: !!o.web });
  const bg = o.dark ? "#1b1c1e" : "#f2f1ed";
  return `<!doctype html>
<html><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no">
<style>
html,body,#map{margin:0;padding:0;width:100%;height:100%;overflow:hidden;background:${bg};touch-action:none;-webkit-user-select:none;user-select:none;-webkit-tap-highlight-color:transparent}
.maplibregl-map{position:relative;overflow:hidden;font:12px/20px -apple-system,Roboto,sans-serif}
.maplibregl-canvas{position:absolute;left:0;top:0}
.maplibregl-canvas-container.maplibregl-interactive,.maplibregl-canvas-container{cursor:grab}
.maplibregl-marker{position:absolute;top:0;left:0;will-change:transform}
#attr{position:absolute;left:8px;bottom:4px;font:10px/14px -apple-system,Roboto,sans-serif;color:${o.dark ? "rgba(255,255,255,.55)" : "rgba(0,0,0,.5)"};pointer-events:none;z-index:2}
.me{width:22px;height:22px;border-radius:50%;background:#0A84FF;border:3px solid #fff;box-sizing:border-box;box-shadow:0 1px 4px rgba(0,0,0,.35)}
.me:before{content:"";position:absolute;left:-14px;top:-14px;width:44px;height:44px;border-radius:50%;background:rgba(10,132,255,.22);animation:pulse 2.4s ease-out infinite}
@keyframes pulse{0%{transform:scale(.4);opacity:1}100%{transform:scale(1.4);opacity:0}}
.pin{width:34px;height:46px;transform-origin:50% 100%;animation:drop .38s cubic-bezier(.2,1.4,.4,1)}
@keyframes drop{0%{transform:translateY(-26px) scale(.7);opacity:0}100%{transform:none;opacity:1}}
</style></head>
<body><div id="map"></div><div id="attr"></div>
<script>
var O=${init};
var map=null,ready=false,queue=[],stops={type:"FeatureCollection",features:[]},selId=null,meMk=null,pinMk=null,mode="all",fontStack=null,raster=false;
function post(m){var s=JSON.stringify(m);try{if(window.ReactNativeWebView)window.ReactNativeWebView.postMessage(s);else if(window.parent&&window.parent!==window)window.parent.postMessage({__qh:s},"*")}catch(e){}}
window.qh=function(m){if(!ready){queue.push(m);return}try{handle(m)}catch(e){}};
window.addEventListener("message",function(e){var d=e.data;if(d&&d.__qhIn)window.qh(JSON.parse(d.__qhIn))});
document.addEventListener("message",function(e){try{window.qh(JSON.parse(e.data))}catch(x){}});
window.onerror=function(msg){post({type:"log",msg:String(msg)})};
function loadLib(urls,i){var s=document.createElement("script");s.src=urls[i];s.onload=start;s.onerror=function(){if(i+1<urls.length)loadLib(urls,i+1);else post({type:"error",why:"lib"})};document.head.appendChild(s)}
loadLib(["https://unpkg.com/maplibre-gl@${LIB}/dist/maplibre-gl.js","https://cdn.jsdelivr.net/npm/maplibre-gl@${LIB}/dist/maplibre-gl.js","https://cdnjs.cloudflare.com/ajax/libs/maplibre-gl/${LIB}/maplibre-gl.min.js"],0);

// fond en images (secours) : le gris d'Esri et ses noms de lieux
function rasterStyle(){var b="https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_"+(O.dark?"Dark":"Light")+"_Gray_";
return {version:8,glyphs:"https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf",sources:{base:{type:"raster",tiles:[b+"Base/MapServer/tile/{z}/{y}/{x}"],tileSize:256,maxzoom:16},ref:{type:"raster",tiles:[b+"Reference/MapServer/tile/{z}/{y}/{x}"],tileSize:256,maxzoom:16}},
layers:[{id:"bg",type:"background",paint:{"background-color":"${bg}"}},{id:"base",type:"raster",source:"base"},{id:"ref",type:"raster",source:"ref"}]}}

function start(){
  if(!window.maplibregl){post({type:"error",why:"lib"});return}
  var gl=null;try{var cv=document.createElement("canvas");gl=cv.getContext("webgl2")||cv.getContext("webgl")||cv.getContext("experimental-webgl")}catch(e){}
  if(!gl){post({type:"error",why:"webgl"});return}
  var style="https://tiles.openfreemap.org/styles/"+(O.dark?"dark":"positron");
  try{
    map=new maplibregl.Map({container:"map",style:style,center:[O.lon,O.lat],zoom:O.zoom-1,minZoom:2,maxZoom:19,attributionControl:false,
      dragRotate:false,pitchWithRotate:false,touchPitch:false,fadeDuration:120,maxTileCacheSize:200,renderWorldCopies:true});
  }catch(e){post({type:"error",why:"map"});return}
  map.touchZoomRotate.disableRotation();
  var fell=false;
  var fallback=setTimeout(function(){if(!ready&&!fell){fell=true;raster=true;map.setStyle(rasterStyle())}},9000);
  map.on("error",function(e){var st=e&&e.error&&e.error.status;if(!ready&&!fell&&(st||/style|fetch|Failed/i.test(String(e&&e.error&&e.error.message)))){fell=true;raster=true;clearTimeout(fallback);map.setStyle(rasterStyle())}});
  map.on("style.load",function(){clearTimeout(fallback);try{setup()}catch(e){post({type:"log",msg:"setup "+e})}
    if(!ready){ready=true;post({type:"ready",raster:raster});var q=queue;queue=[];q.forEach(function(m){try{handle(m)}catch(e){}});region()}});
  map.on("moveend",region);
  map.on("movestart",function(e){if(e&&e.originalEvent)post({type:"gesture"})});
  map.on("click",click);
  longPress();
  document.getElementById("attr").textContent=raster?"© Esri, HERE, Garmin, OpenStreetMap":"© OpenStreetMap · OpenFreeMap";
}

// les noms dans la langue de l'appli (sinon le nom local), plus lisibles ; on garde la police du style
function localize(){
  var L=O.lang;var name=["coalesce",["get","name:"+L],["get","name:latin"],["get","name"]];
  map.getStyle().layers.forEach(function(l){
    if(l.type!=="symbol"||!l.layout)return;
    if(!fontStack&&l.layout["text-font"])fontStack=l.layout["text-font"];
    var tf=l.layout["text-field"];var s=JSON.stringify(tf||"");
    if(/name/.test(s)&&!/ref|housenumber/.test(s)&&l["source-layer"]!=="transportation_name"){try{map.setLayoutProperty(l.id,"text-field",name)}catch(e){}}
  });
}

// les couleurs de l'appli, comme dans Maps : l'eau bleue, les parcs et les bois verts, des immeubles à peine marqués,
// les quartiers sans voile gris ; le reste (routes, noms) reste celui du style, sobre
var TINT=O.dark?{land:"#1b1c1e",water:"#0f2235",wlabel:"#6f9fce",park:"#172619",bld:"#242528",bldl:"#2c2d31"}
  :{land:"#f2f1ed",water:"#bcdaf3",wlabel:"#3f7ab8",park:"#d4eac6",bld:"#e7e5df",bldl:"#dbd8d1"};
function tint(){
  map.getStyle().layers.forEach(function(l){var sl=l["source-layer"]||"",f=JSON.stringify(l.filter||"")+l.id;
    try{
      if(l.type==="background")map.setPaintProperty(l.id,"background-color",TINT.land);
      else if(sl==="water"&&l.type==="fill"){map.setPaintProperty(l.id,"fill-color",TINT.water);map.setPaintProperty(l.id,"fill-opacity",1)}
      else if(sl==="waterway"&&l.type==="line")map.setPaintProperty(l.id,"line-color",TINT.water);
      else if((sl==="water_name"||sl==="waterway")&&l.type==="symbol")map.setPaintProperty(l.id,"text-color",TINT.wlabel);
      else if(l.type==="fill"&&(sl==="park"||(sl==="landcover"&&/wood|forest|grass|scrub|park/.test(f))||(sl==="landuse"&&/park|cemetery|pitch|garden|playground/.test(f)))){map.setPaintProperty(l.id,"fill-color",TINT.park);map.setPaintProperty(l.id,"fill-opacity",sl==="landcover"?0.75:1)}
      else if(sl==="landuse"&&l.type==="fill"&&/residential|suburb|neighbourhood/.test(f))map.setPaintProperty(l.id,"fill-opacity",0);
      else if(sl==="building"&&l.type==="fill"){map.setPaintProperty(l.id,"fill-color",TINT.bld);map.setPaintProperty(l.id,"fill-outline-color",TINT.bldl)}
    }catch(e){}
  });
}

function setup(){
  if(!raster){localize();tint();document.getElementById("attr").textContent="© OpenStreetMap · OpenFreeMap"}
  else document.getElementById("attr").textContent="© Esri, HERE, Garmin, OpenStreetMap";
  if(map.getSource("qh"))return;
  map.addSource("qh",{type:"geojson",data:stops});
  var white=O.dark?"#1c1c1e":"#ffffff";
  // arrêts de bus : petits, quand on est assez près
  map.addLayer({id:"qh-bus",type:"circle",source:"qh",minzoom:13.6,filter:["==",["get","big"],0],
    paint:{"circle-radius":["interpolate",["linear"],["zoom"],13.6,2.6,16,4.2,18,6],"circle-color":white,"circle-stroke-color":O.dark?"#9a9aa0":"#6e6e73","circle-stroke-width":["interpolate",["linear"],["zoom"],13.6,1.2,17,2]}});
  // métro, RER, train, tram : à la couleur de la ligne
  map.addLayer({id:"qh-big",type:"circle",source:"qh",filter:["==",["get","big"],1],
    paint:{"circle-radius":["interpolate",["linear"],["zoom"],10,2.4,12.5,4,15,6.5,18,9],"circle-color":["get","color"],"circle-stroke-color":"#ffffff","circle-stroke-width":["interpolate",["linear"],["zoom"],10,1,14,2,17,2.6]}});
  map.addLayer({id:"qh-sel",type:"circle",source:"qh",filter:["==",["get","id"],"__none__"],
    paint:{"circle-radius":["interpolate",["linear"],["zoom"],10,8,15,11,18,13],"circle-color":["get","color"],"circle-stroke-color":"#ffffff","circle-stroke-width":4}});
  // les polices d'OpenFreeMap (les deux styles les servent) : gras pour les stations, normal pour les arrêts de bus
  var font=["case",["==",["get","big"],1],["literal",["Noto Sans Bold"]],["literal",["Noto Sans Regular"]]];
  // les noms des stations dès qu'on voit le quartier, ceux des arrêts de bus de plus près
  map.addLayer({id:"qh-names",type:"symbol",source:"qh",minzoom:13.2,filter:["any",["==",["get","big"],1],[">=",["zoom"],15.6]],
    layout:{"text-field":["get","name"],"text-font":font,"text-size":["interpolate",["linear"],["zoom"],13.2,11,18,14],"text-anchor":"left","text-offset":[0.95,0],"text-max-width":9,"text-optional":true,"symbol-sort-key":["-",1,["get","big"]]},
    paint:{"text-color":O.dark?"#f2f2f7":"#1c1c1e","text-halo-color":O.dark?"rgba(0,0,0,.85)":"rgba(255,255,255,.95)","text-halo-width":1.6}});
  applyStops();applySel();
}

function applyStops(){
  if(!map||!map.getSource("qh"))return;
  var f=stops.features.filter(function(x){return mode==="all"||(x.properties.modes||"").indexOf(mode)>=0});
  map.getSource("qh").setData({type:"FeatureCollection",features:f});
}
function applySel(){if(map&&map.getLayer("qh-sel"))map.setFilter("qh-sel",["==",["get","id"],selId||"__none__"])}

function handle(m){
  if(m.type==="stops"){stops={type:"FeatureCollection",features:m.list.map(function(s){return{type:"Feature",geometry:{type:"Point",coordinates:[s.lon,s.lat]},properties:{id:s.id,name:s.name,color:s.color||"#0A84FF",big:s.big?1:0,modes:s.modes||""}}})};applyStops()}
  else if(m.type==="mode"){mode=m.mode;applyStops()}
  else if(m.type==="sel"){selId=m.id;applySel()}
  else if(m.type==="me"){if(!m.p){if(meMk){meMk.remove();meMk=null}return}
    if(!meMk){var e=document.createElement("div");e.className="me";meMk=new maplibregl.Marker({element:e}).setLngLat([m.p.lon,m.p.lat]).addTo(map)}else meMk.setLngLat([m.p.lon,m.p.lat])}
  else if(m.type==="pin"){if(pinMk){pinMk.remove();pinMk=null}if(!m.p)return;
    var e2=document.createElement("div");e2.className="pin";
    e2.innerHTML='<svg width="34" height="46" viewBox="0 0 34 46"><path d="M17 45c0 0 15-15.5 15-27A15 15 0 0 0 2 18c0 11.5 15 27 15 27z" fill="'+(m.color||"#0A84FF")+'" stroke="#fff" stroke-width="3"/><circle cx="17" cy="18" r="5.2" fill="#fff"/></svg>';
    pinMk=new maplibregl.Marker({element:e2,anchor:"bottom"}).setLngLat([m.p.lon,m.p.lat]).addTo(map)}
  else if(m.type==="fly"){map.flyTo({center:[m.p.lon,m.p.lat],zoom:m.zoom!=null?m.zoom-1:map.getZoom(),speed:1.6,curve:1.3,essential:true})}
  else if(m.type==="padding"){map.easeTo({padding:{top:m.top||0,bottom:m.bottom||0,left:0,right:0},duration:250})}
}

// la vue : centre, zoom (à la manière des tuiles de 256 px, comme le reste de l'appli) et rayon visible
function region(){if(!map)return;var c=map.getCenter(),b=map.getBounds();var ne=b.getNorthEast();
  var dy=(ne.lat-c.lat)*111000,dx=(ne.lng-c.lng)*111000*Math.cos(c.lat*Math.PI/180);
  post({type:"region",lat:c.lat,lon:c.lng,zoom:map.getZoom()+1,radius:Math.sqrt(dx*dx+dy*dy)})}

function stopAt(pt){var r=14;var f=map.queryRenderedFeatures([[pt.x-r,pt.y-r],[pt.x+r,pt.y+r]],{layers:["qh-sel","qh-big","qh-bus"].filter(function(l){return map.getLayer(l)})});
  if(!f.length)return null;var best=null,bd=1e9;f.forEach(function(x){var p=map.project(x.geometry.coordinates);var d=(p.x-pt.x)*(p.x-pt.x)+(p.y-pt.y)*(p.y-pt.y)-(x.properties.big?60:0);if(d<bd){bd=d;best=x}});return best}
function click(e){if(longFired){longFired=false;return}var f=stopAt(e.point);if(f){post({type:"stop",id:f.properties.id});return}post({type:"press",lat:e.lngLat.lat,lon:e.lngLat.lng})}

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
