// V11 : lire une tuile vectorielle (format Mapbox Vector Tile, protobuf) sans bibliothèque. Sert à la petite carte du
// raccourci « Carte » de l'accueil : elle dessine les mêmes lignes et stations que la grande carte, à partir des mêmes
// tuiles du serveur (/api/map/tiles/{z}/{x}/{y}.pbf), sans ouvrir le moteur de carte.
export type MvtFeature = { type: number; props: Record<string, string | number | boolean>; rings: [number, number][][] };
export type MvtLayer = { name: string; extent: number; features: MvtFeature[] };

class Reader {
  pos = 0;
  buf: Uint8Array;
  end: number;
  constructor(buf: Uint8Array, end?: number) {
    this.buf = buf;
    this.end = end ?? buf.length;
  }
  varint(): number {
    let r = 0, s = 1, b: number;
    do {
      b = this.buf[this.pos++];
      r += (b & 0x7f) * s;
      s *= 128;
    } while (b >= 0x80 && this.pos < this.end);
    return r;
  }
  skip(wire: number) {
    if (wire === 0) this.varint();
    else if (wire === 1) this.pos += 8;
    else if (wire === 2) this.pos += this.varint();
    else if (wire === 5) this.pos += 4;
    else this.pos = this.end;
  }
  sub(): Reader {
    const n = this.varint();
    const r = new Reader(this.buf, this.pos + n);
    r.pos = this.pos;
    this.pos += n;
    return r;
  }
  str(): string {
    const r = this.sub();
    let s = "";
    const b = r.buf;
    for (let i = r.pos; i < r.end; ) {
      let c = b[i++];
      if (c >= 0xf0) c = ((c & 7) << 18) | ((b[i++] & 63) << 12) | ((b[i++] & 63) << 6) | (b[i++] & 63);
      else if (c >= 0xe0) c = ((c & 15) << 12) | ((b[i++] & 63) << 6) | (b[i++] & 63);
      else if (c >= 0xc0) c = ((c & 31) << 6) | (b[i++] & 63);
      s += String.fromCodePoint(c);
    }
    return s;
  }
  packed(): number[] {
    const r = this.sub();
    const out: number[] = [];
    while (r.pos < r.end) out.push(r.varint());
    return out;
  }
}

const zig = (n: number) => (n % 2 ? -(n + 1) / 2 : n / 2);

function value(r: Reader): string | number | boolean {
  let v: string | number | boolean = "";
  while (r.pos < r.end) {
    const tag = r.varint(), f = tag >> 3, w = tag & 7;
    if (f === 1) v = r.str();
    else if (f === 2) { v = new DataView(r.buf.buffer, r.buf.byteOffset + r.pos, 4).getFloat32(0, true); r.pos += 4; }
    else if (f === 3) { v = new DataView(r.buf.buffer, r.buf.byteOffset + r.pos, 8).getFloat64(0, true); r.pos += 8; }
    else if (f === 4 || f === 5) v = r.varint();
    else if (f === 6) v = zig(r.varint());
    else if (f === 7) v = !!r.varint();
    else r.skip(w);
  }
  return v;
}

function geometry(cmds: number[]): [number, number][][] {
  const rings: [number, number][][] = [];
  let x = 0, y = 0, cur: [number, number][] | null = null;
  for (let i = 0; i < cmds.length; ) {
    const c = cmds[i++], id = c & 7, n = c >> 3;
    if (id === 1 || id === 2) {
      for (let k = 0; k < n && i + 1 < cmds.length + 1; k++) {
        x += zig(cmds[i++]);
        y += zig(cmds[i++]);
        if (id === 1) rings.push((cur = []));
        cur?.push([x, y]);
      }
    } else if (id === 7 && cur?.length) cur.push(cur[0]);
  }
  return rings;
}

export function decodeTile(buf: Uint8Array): MvtLayer[] {
  const r = new Reader(buf);
  const layers: MvtLayer[] = [];
  while (r.pos < r.end) {
    const tag = r.varint();
    if (tag >> 3 !== 3 || (tag & 7) !== 2) { r.skip(tag & 7); continue; }
    const l = r.sub();
    let name = "", extent = 4096;
    const keys: string[] = [], vals: (string | number | boolean)[] = [], raw: { type: number; tags: number[]; geom: number[] }[] = [];
    while (l.pos < l.end) {
      const t = l.varint(), f = t >> 3;
      if (f === 1) name = l.str();
      else if (f === 3) keys.push(l.str());
      else if (f === 4) vals.push(value(l.sub()));
      else if (f === 5) extent = l.varint();
      else if (f === 2) {
        const fr = l.sub();
        const ft = { type: 0, tags: [] as number[], geom: [] as number[] };
        while (fr.pos < fr.end) {
          const tt = fr.varint(), ff = tt >> 3;
          if (ff === 2) ft.tags = fr.packed();
          else if (ff === 3) ft.type = fr.varint();
          else if (ff === 4) ft.geom = fr.packed();
          else fr.skip(tt & 7);
        }
        raw.push(ft);
      } else l.skip(t & 7);
    }
    layers.push({
      name, extent,
      features: raw.map((ft) => {
        const props: Record<string, string | number | boolean> = {};
        for (let i = 0; i + 1 < ft.tags.length; i += 2) props[keys[ft.tags[i]]] = vals[ft.tags[i + 1]];
        return { type: ft.type, props, rings: geometry(ft.geom) };
      }),
    });
  }
  return layers;
}
