import math, os, httpx
H={"User-Agent":"QuaiDheure/8.0 (+https://github.com/malododo/metro-V1)", "Referer":"https://metro-api-tsrm.onrender.com/"}
P={
 "esri_light":"https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Light_Gray_Base/MapServer/tile/{z}/{y}/{x}",
 "esri_light_ref":"https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Light_Gray_Reference/MapServer/tile/{z}/{y}/{x}",
 "esri_dark":"https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}",
 "esri_dark_ref":"https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Reference/MapServer/tile/{z}/{y}/{x}",
 "esri_street":"https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}",
 "osm":"https://tile.openstreetmap.org/{z}/{x}/{y}.png",
 "osmfr":"https://a.tile.openstreetmap.fr/osmfr/{z}/{x}/{y}.png",
 "voyager":"https://a.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}@2x.png",
 "ign":"https://data.geopf.fr/wmts?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0&LAYER=GEOGRAPHICALGRIDSYSTEMS.PLANIGNV2&STYLE=normal&TILEMATRIXSET=PM&FORMAT=image/png&TILEMATRIX={z}&TILEROW={y}&TILECOL={x}",
}
def tile(lat, lon, z):
    n=2**z; x=(lon+180)/360*n; s=math.sin(math.radians(lat)); y=(0.5-math.log((1+s)/(1-s))/(4*math.pi))*n
    return int(x), int(y)
c=httpx.Client(timeout=30, headers=H, follow_redirects=True)
for name,u in P.items():
    for z in (15,16,17):
        cx,cy=tile(48.8845,2.338,z)
        for x in range(cx-1,cx+2):
            for y in range(cy-1,cy+2):
                d=f"tiles/{name}/{z}/{x}"; os.makedirs(d,exist_ok=True)
                try:
                    r=c.get(u.format(z=z,x=x,y=y))
                    open(f"{d}/{y}.png","wb").write(r.content)
                    if x==cx and y==cy: print(name,z,r.status_code,r.headers.get("content-type"),len(r.content),r.headers.get("cache-control"))
                except Exception as e: print(name,"ERR",e)
