// V13 : les décors « 1900 » décompressés par l'objet (logic.h : rleSpans) donnent bien l'image dessinée
// (frontend/assets/images/clock1900-*.png, relue ici en .pbm par le test Python qui l'appelle).
#include <stdio.h>
#include <string.h>
#include "logic.h"
#include "art_1900b.h"

static void dump(const uint8_t* data, const char* path) {
  static uint8_t img[480][800];
  memset(img, 0, sizeof img);
  rleSpans(data, 800, 480, [](int x, int y, int len) { for (int i = 0; i < len; i++) img[y][x + i] = 1; });
  FILE* f = fopen(path, "w");
  fprintf(f, "P1\n800 480\n");
  for (int y = 0; y < 480; y++) { for (int x = 0; x < 800; x++) fputc('0' + img[y][x], f); fputc('\n', f); }
  fclose(f);
}

int main(int argc, char** argv) {
  const char* dir = argc > 1 ? argv[1] : ".";
  char p[512];
  snprintf(p, sizeof p, "%s/nouveau.pbm", dir); dump(ART1900_NOUVEAU, p);
  snprintf(p, sizeof p, "%s/cartouche.pbm", dir); dump(ART1900_CARTOUCHE, p);
  snprintf(p, sizeof p, "%s/muguet.pbm", dir); dump(ART1900_MUGUET, p);
  snprintf(p, sizeof p, "%s/plaque.pbm", dir); dump(ART1900_PLAQUE, p);
  snprintf(p, sizeof p, "%s/plaque_uni.pbm", dir); dump(ART1900_PLAQUE_UNI, p);
  snprintf(p, sizeof p, "%s/indicateur.pbm", dir); dump(ART1900_INDICATEUR, p);
  // 12/12 : les chiffres compressés se décompressent à leur taille exacte (chaque plage reste dans sa case)
  for (int big = 0; big < 2; big++) {
    const uint8_t* d = big ? DIGNVL : DIGNV;
    const uint16_t* off = big ? DIGNVL_OFF : DIGNV_OFF;
    const uint8_t* w = big ? DIGNVL_W : DIGNV_W;
    int h = big ? DIGNVL_H : DIGNV_H;
    for (int g = 0; g < 11; g++) {
      int ink = 0, bad = 0;
      rleSpans(d + off[g], w[g], h, [&](int x, int y, int len) { ink += len; if (x < 0 || x + len > w[g] || y < 0 || y >= h) bad++; });
      if (bad || ink < 50) { printf("chiffre %d (%s) : %d plages hors case, %d points\n", g, big ? "grand" : "moyen", bad, ink); return 1; }
    }
  }
  printf("décors et chiffres « 1900 » : ok\n");
  return 0;
}
