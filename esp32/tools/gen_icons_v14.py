# esp32/tools/gen_icons_v14.py : les petits dessins des cases (Lucide, licence ISC), en noir et blanc, 24 et 32 px
import json,sys
from PIL import Image,ImageDraw,ImageFont
TTF,GL,OUT=sys.argv[1:4]
G=json.load(open(GL))
P=dict(trash="trash-2",sprout="sprout",shirt="shirt",cart="shopping-cart",brush="brush",food="utensils",paw="paw-print",bed="bed",check="check",cake="cake",party="party-popper",calendar="calendar",mail="mail",alert="triangle-alert",bike="bike",zap="zap",parking="circle-parking",sunrise="sunrise",sunset="sunset",sun="sun",moon="moon",trend="trending-up",hourglass="hourglass",wind="wind",message="message-circle",radio="radio")
W={"cloud-sun":"cloud-sun","cloud":"cloud","fog":"cloud-fog","rain":"cloud-rain","snow":"cloud-snow","storm":"cloud-lightning"}  # la météo, comme dans l'appli
P.update({k.replace("-","_"):v for k,v in W.items()})
def bits(name,s):
    k=8; f=ImageFont.truetype(TTF,s*k); im=Image.new('L',(s*k,s*k),0); d=ImageDraw.Draw(im); c=chr(G[P[name]]); b=d.textbbox((0,0),c,font=f,anchor='ls')
    d.text(((s*k-(b[2]-b[0]))/2-b[0],(s*k-(b[3]-b[1]))/2-b[1]),c,font=f,fill=255,anchor='ls')
    im=im.resize((s,s),Image.BOX).point(lambda v:255 if v>=112 else 0); o=[]
    for y in range(s):
        for x in range(0,s,8): o.append(sum((1<<(7-i)) for i in range(8) if x+i<s and im.getpixel((x+i,y))))
    return o
h='// Fait par esp32/tools/gen_icons_v14.py : les petits dessins des cases (Lucide, licence ISC), un bit par pixel\n#pragma once\n'
for n in P:
    for s in (24,32): h+=f'static const uint8_t PIC_{n}_{s}[] PROGMEM = {{{",".join(map(str,bits(n,s)))}}};\n'
for n in ('party','sunrise'): h+=f'static const uint8_t PIC_{n}_16[] PROGMEM = {{{",".join(map(str,bits(n,16)))}}};\n'
h+='struct Pic14 { const char* name; const uint8_t *s24, *s32; };\nstatic const Pic14 PICS14[] = {'+', '.join(f'{{"{n}", PIC_{n}_24, PIC_{n}_32}}' for n in P)+'};\n'
open(OUT,'w').write(h)
