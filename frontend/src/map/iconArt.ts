// V14 (UX-31, maquettes M1, I2 et P3 validées le 21/12) : les dessins des stations, des arrêts de bus et des pôles.
//   qh-i-metro (un M), qh-i-rer (un R), qh-i-tram (un T), qh-i-train (un train) : rond bleu nuit liseré de blanc, 24 points ;
//   qh-i-bus : rond bleu clair, un bus blanc, 22 points (montré aux trois quarts) ;
//   qh-i-pole : grand rond blanc de 38 points, le train au milieu ; son anneau est fait de morceaux teintés par la carte :
//   qh-i-ring-N : un morceau d'un anneau de N couleurs (silhouette « SDF »), tourné à sa place.
// Écrit en JavaScript simple : la page de la carte (web) les dessine telle quelle ; les images de l'appli
// (assets/map/qh-i-*.png) sont faites avec le même code par scripts/make-map-icons.py. Un seul dessin, partout pareil.
export const ICON_JS = `
function qhIcon(id,r){
  var m=/^qh-i-(metro|rer|tram|train|bus|pole|ring-([1-6]))$/.exec(id);if(!m)return null;
  function canvas(S){var cv=document.createElement("canvas");cv.width=cv.height=Math.round(S*r);var c=cv.getContext("2d");c.scale(r,r);return c}
  function out(c,sdf){return{img:c.getImageData(0,0,c.canvas.width,c.canvas.height),sdf:!!sdf}}
  if(m[2]){
    // l'anneau : rayon 14 à 19, un petit blanc de 4 degrés entre deux couleurs ; la distance au bord, comme l'attend la carte
    var n=+m[2],S=46,c=canvas(S),W=c.canvas.width,im=c.createImageData(W,W),half=Math.PI/n-(n>1?Math.PI/90:0);
    for(var y=0;y<W;y++)for(var x=0;x<W;x++){
      var dx=(x+.5)/r-S/2,dy=(y+.5)/r-S/2,R=Math.sqrt(dx*dx+dy*dy),d=Math.max(14-R,R-19);
      if(n>1){var a=Math.abs(Math.atan2(dx,-dy)),e=R*Math.sin(Math.min(Math.PI/2,Math.abs(a-half)))*(a>half?1:-1);d=Math.max(d,e)}
      var k=(y*W+x)*4;im.data[k]=im.data[k+1]=im.data[k+2]=255;im.data[k+3]=Math.max(0,Math.min(255,Math.round(255-255*(d*r/8+.25))))}
    return{img:im,sdf:true}}
  var T=m[1],pole=T==="pole",size=pole?38:T==="bus"?22:24,pad=3,S2=size+pad*2,c2=canvas(S2),o=S2/2;
  function disc(R,col,sh){c2.save();if(sh){c2.shadowColor="rgba(0,0,0,.35)";c2.shadowBlur=3*r;c2.shadowOffsetY=1*r}c2.beginPath();c2.arc(o,o,R,0,7);c2.fillStyle=col;c2.fill();c2.restore()}
  disc(size/2,"#FFFFFF",true);disc(pole?12:size/2-2,T==="bus"?"#0A84FF":"#1B2A5C");
  if(T==="metro"||T==="rer"||T==="tram"){
    c2.fillStyle="#FFFFFF";c2.font="800 13px Inter,system-ui,sans-serif";c2.textAlign="center";c2.textBaseline="alphabetic";
    c2.fillText(T==="metro"?"M":T==="rer"?"R":"T",o,o+4.7)}
  else{
    var g=pole?15:T==="bus"?12:13;c2.save();c2.translate(o-g/2,o-g/2);c2.scale(g/24,g/24);c2.strokeStyle="#FFFFFF";c2.lineWidth=2.4;c2.lineCap=c2.lineJoin="round";
    (T==="bus"?["M6 3h12a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z","M4 11h16","M8 15h.01","M16 15h.01","M6 19v2","M18 21v-2"]
      :["M6 3h12a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z","M4 11h16","M12 3v8","m8 19-2 3","m18 22-2-3","M8 15h.01","M16 15h.01"])
      .forEach(function(p){c2.stroke(new Path2D(p))});c2.restore()}
  return out(c2)}
`;

// La page web : les anneaux des pôles, la même règle que src/map/stationKind.ts (poleFeatures), comparée par
// scripts/test-stations.mjs.
export const POLES_JS = `
var QH_RANK={metro:0,rer:1,transilien:2,tram:3,train:4};
function qhFam(l){var m=l.mode||"metro";if(m==="metro"||m==="tram"||m==="rer")return m;if(m!=="train")return null;return(l.id||"").indexOf("IDFM")>=0?"rer":"train"}
function qhPole(ls){var f={};ls.forEach(function(l){var x=qhFam(l);if(x)f[x]=1});return Object.keys(f).length>1&&!!(f.rer||f.train)}
function qhRing(ls){var out=[];ls.filter(qhFam).map(function(l,i){return{l:l,i:i,r:l.mode==="train"&&qhFam(l)==="rer"?2:QH_RANK[l.mode||"metro"]}})
  .sort(function(a,b){return a.r-b.r||a.i-b.i}).forEach(function(x){var c=(x.l.color||"").toUpperCase();if(/^#[0-9A-F]{6}$/.test(c)&&out.indexOf(c)<0)out.push(c)});return out.slice(0,6)}
function qhRingProps(ring){var p={n:ring.length};ring.forEach(function(c,i){p["c"+i]=c});return p}
function qhPoles(feats,extras){var out=[];feats.forEach(function(f){var pr=f.properties||{};if(pr.kind!=="st"||!pr.hub||!pr.lines)return;var ls;try{ls=JSON.parse(pr.lines)}catch(e){return}
    if(!qhPole(ls))return;var r=qhRing(ls);if(r.length){var p=qhRingProps(r);p.lines=pr.lines;out.push({type:"Feature",geometry:f.geometry,properties:p})}});
  (extras||[]).forEach(function(s){if(s.ring&&s.ring.length){var p=qhRingProps(s.ring);p.lines="";out.push({type:"Feature",geometry:{type:"Point",coordinates:[s.lon,s.lat]},properties:p})}});return out}
`;
