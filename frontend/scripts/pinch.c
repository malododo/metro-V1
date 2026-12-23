// V14 (lot 12) : deux vrais doigts sur l'écran de l'émulateur (« adb input » n'en a qu'un). Lit une suite de lignes
// « <ms> <doigt 0-9> <d|m|u> <x> <y> » (x, y : 0 à 1 de l'écran) et les joue à l'heure, dans le pilote tactile.
//   pinch <fichier de l'écran tactile> <x max> <y max> < gestes
#include <errno.h>
#include <fcntl.h>
#include <linux/input.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <time.h>
#include <unistd.h>
static int fd;
static void ev(int t, int c, int v) {
  struct input_event e;
  memset(&e, 0, sizeof e);
  e.type = t; e.code = c; e.value = v;
  if (write(fd, &e, sizeof e) != sizeof e) { perror("write"); exit(2); }
}
int main(int n, char **a) {
  if (n < 4) return 1;
  fd = open(a[1], O_RDWR);
  if (fd < 0) { perror(a[1]); return 2; }
  int mx = atoi(a[2]), my = atoi(a[3]), down = 0, id = 100, open_ = 0;
  double at, last = -1;
  int s; char c; float x, y;
  struct timespec t0;
  clock_gettime(CLOCK_MONOTONIC, &t0);
  while (scanf("%lf %d %c %f %f", &at, &s, &c, &x, &y) == 5) {
    if (at != last) {
      if (open_) ev(EV_SYN, SYN_REPORT, 0);
      long long w = t0.tv_sec * 1000000000LL + t0.tv_nsec + (long long)(at * 1e6);
      struct timespec t = {w / 1000000000LL, w % 1000000000LL};
      while (clock_nanosleep(CLOCK_MONOTONIC, TIMER_ABSTIME, &t, 0) == EINTR) {}
      last = at;
    }
    open_ = 1;
    ev(EV_ABS, ABS_MT_SLOT, s);
    if (c == 'u') { ev(EV_ABS, ABS_MT_TRACKING_ID, -1); if (--down == 0) ev(EV_KEY, BTN_TOUCH, 0); continue; }
    if (c == 'd') { ev(EV_ABS, ABS_MT_TRACKING_ID, id++); if (down++ == 0) ev(EV_KEY, BTN_TOUCH, 1); ev(EV_ABS, ABS_MT_PRESSURE, 50); ev(EV_ABS, ABS_MT_TOUCH_MAJOR, 5); }
    ev(EV_ABS, ABS_MT_POSITION_X, (int)(x * mx));
    ev(EV_ABS, ABS_MT_POSITION_Y, (int)(y * my));
  }
  if (open_) ev(EV_SYN, SYN_REPORT, 0);
  return 0;
}
