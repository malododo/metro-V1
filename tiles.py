import math, os, httpx
H={"User-Agent":"QuaiDheure/8.0 (github.com/malododo/metro-V1)"}
def tile(lat, lon, z):
    n=2**z; x=(lon+180)/360*n; s=math.sin(math.radians(lat)); y=(0.5-math.log((1+s)/(1-s))/(4*math.pi))*n
    return int(x), int(y)
c=httpx.Client(timeout=30, headers=H)
for style in ["light_all","dark_all"]:
    for z in (14,15,16,17):
        cx,cy=tile(48.8845,2.338,z)
        r=3 if z>=16 else 2
        for x in range(cx-r,cx+r+1):
            for y in range(cy-r-1,cy+r+2):
                d=f"tiles/{style}/{z}/{x}"; os.makedirs(d,exist_ok=True)
                b=c.get(f"https://a.basemaps.cartocdn.com/{style}/{z}/{x}/{y}@2x.png").content
                open(f"{d}/{y}.png","wb").write(b)
print("ok")
