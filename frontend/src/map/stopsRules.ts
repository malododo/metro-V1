// V10, point 5 — les arrêts tout de suite, même sans réseau.
// La page de la carte télécharge une fois les arrêts de toute la région (/api/map/stops/region, voir backend/stopsdump.py),
// les garde dans sa réserve (Cache Storage, comme les fonds de carte) et trouve elle-même ceux autour de la vue : plus
// d'attente du serveur à chaque mouvement, plus de « Les arrêts arrivent… ».
//
// Ce code tourne dans la page (WebView) : écrit ici en JavaScript simple, posé tel quel dans la page par mapHtml.ts et
// testé tel quel par scripts/test-bugs.mjs (pas de .toString() d'une fonction : Hermes ne garde pas le source).
// STOPS_ZOOM : le même seuil que STOPS_FROM dans app/carte.tsx (en dessous, on invite à zoomer).
export const STOPS_RULES_JS = `
var STOPS_ZOOM=13.5,STOPS_KEEP=4,STOPS_OLD=7*86400000;
function stopsHav(a,b,c,d){var p1=a*Math.PI/180,p2=c*Math.PI/180,dp=(c-a)*Math.PI/180,dl=(d-b)*Math.PI/180;
  var x=Math.sin(dp/2)*Math.sin(dp/2)+Math.cos(p1)*Math.cos(p2)*Math.sin(dl/2)*Math.sin(dl/2);return 2*6371000*Math.asin(Math.sqrt(x))}
function stopsRank(R,m){var i=R.indexOf(m);return i<0?5:i}
// Le même calcul que /api/map/stops (backend/server.py) : dans le rayon (150 m à 3 km), 150 au plus, les grandes
// stations (métro, RER, train, tram) d'abord, puis les arrêts les plus proches.
function stopsNear(dump,lat,lon,r){r=Math.max(150,Math.min(3000,r));
  var R=dump.rank||["metro","rer","train","tram","bus"],L=dump.lines||[],S=dump.st||[],out=[];
  var dla=r/110000,dlo=r/(110000*Math.max(.2,Math.cos(lat*Math.PI/180)));
  for(var i=0;i<S.length;i++){var s=S[i];if(Math.abs(s[2]-lat)>dla||Math.abs(s[3]-lon)>dlo)continue;
    var d=stopsHav(lat,lon,s[2],s[3]);if(d>r)continue;
    var lines=[],modes=[];
    for(var j=0;j<s[4].length;j++){var l=L[s[4][j]];if(!l)continue;var m=l[4]||"bus";
      lines.push({id:l[0],code:l[1],color:l[2],text_color:l[3],mode:m});if(modes.indexOf(m)<0)modes.push(m)}
    if(!lines.length)continue;
    modes.sort(function(a,b){return stopsRank(R,a)-stopsRank(R,b)});
    out.push({id:s[0],name:s[1],lat:s[2],lon:s[3],distance_m:Math.round(d),modes:modes,lines:lines})}
  function big(x){return x.modes.some(function(m){return m!=="bus"})?0:1}
  out.sort(function(a,b){return big(a)-big(b)||a.distance_m-b.distance_m});
  return out.slice(0,150)}
// Un fichier sert pour un point s'il est dans la zone de son premier réseau (le plus local : celui du point)
function stopsCovers(b,lat,lon){return !!b&&lon>=b[0]-.01&&lon<=b[2]+.01&&lat>=b[1]-.01&&lat<=b[3]+.01}
// L'index des fichiers gardés : [{u: adresse, k: réseaux, b: zone du premier réseau, t: téléchargé le}], le plus récent d'abord
function stopsFind(ix,lat,lon){for(var i=0;i<ix.length;i++)if(stopsCovers(ix[i].b,lat,lon))return ix[i];return null}
function stopsIndexAdd(ix,e){var keep=[e],drop=[];
  for(var i=0;i<ix.length;i++){var x=ix[i];if(x.u===e.u)continue;if(x.k===e.k||keep.length>=STOPS_KEEP)drop.push(x.u);else keep.push(x)}
  return {ix:keep,drop:drop}}
function stopsStale(e,now){return !e||now-e.t>STOPS_OLD}
function stopsUrl(api,lat,lon){return api+"/map/stops/region?lat="+lat.toFixed(2)+"&lon="+lon.toFixed(2)+"&split=1"}
`;
