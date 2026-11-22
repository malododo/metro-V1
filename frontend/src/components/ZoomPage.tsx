// 10.0 (animations, planche 14 « La carte devient une page ») : la carte touchée s'agrandit jusqu'à remplir l'écran, et
// devient la page de son détail ; en la fermant, la page se replie dans sa carte. Le cadre part de la place de la carte
// (mesurée au toucher : measureInWindow), ses coins s'arrondissent de moins en moins, le contenu arrive en fondu à la fin.
// « Réduire les animations » : un simple fondu. Retour Android et geste de retour : la page se replie.
import React, { useEffect, useRef, useState } from "react";
import { Animated, Easing, Modal, useWindowDimensions, View } from "react-native";

import { useReduceMotion } from "@/src/a11y";
import { stillFrame } from "@/src/motion";
import { radii, useTheme } from "@/src/theme";

export type Rect = { x: number; y: number; w: number; h: number };

/** Mesurer une carte au moment du toucher (sa place dans la fenêtre), pour la page qui en sortira. */
export function measureRect(ref: React.RefObject<React.ComponentRef<typeof View> | null>, then: (r: Rect | null) => void) {
  const v = ref.current as any;
  if (!v?.measureInWindow) return then(null);
  v.measureInWindow((x: number, y: number, w: number, h: number) => then(w > 0 && h > 0 ? { x, y, w, h } : null));
}

// captures d'écran (banc d'essai) : la page arrêtée à un moment donné de son ouverture, 1 par défaut
const still = (): number | null => ((globalThis as any).__STATIC ? (stillFrame("zoom") ?? 1) : null);

/** `children(close)` : la page ; `close` la replie dans sa carte avant d'appeler onClose. */
export function ZoomPage({ visible, from, color, onClose, children, testID }: {
  visible: boolean;
  from: Rect | null;
  color?: string;
  onClose: () => void;
  children: (close: () => void) => React.ReactNode;
  testID?: string;
}) {
  const { width: W, height: H } = useWindowDimensions();
  const { colors } = useTheme();
  const reduce = useReduceMotion();
  const k = useRef(new Animated.Value(still() ?? 0)).current; // 0 : la carte, 1 : la page
  const [shown, setShown] = useState(visible);
  const closing = useRef(false);

  useEffect(() => {
    if (visible) {
      closing.current = false;
      setShown(true);
      k.setValue(still() ?? 0);
      Animated.timing(k, { toValue: 1, duration: reduce ? 180 : 340, easing: Easing.out(Easing.cubic), useNativeDriver: false }).start();
    } else if (shown && !closing.current) {
      setShown(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible]);

  const close = () => {
    if (closing.current) return;
    closing.current = true;
    Animated.timing(k, { toValue: 0, duration: reduce ? 160 : 280, easing: Easing.inOut(Easing.cubic), useNativeDriver: false }).start(() => {
      setShown(false);
      onClose();
    });
  };

  if (!shown) return null;
  const r = from && !reduce ? from : { x: 0, y: 0, w: W, h: H };
  const lerp = (a: number, b: number) => k.interpolate({ inputRange: [0, 1], outputRange: [a, b] });
  const frame = {
    position: "absolute" as const,
    left: lerp(r.x, 0),
    top: lerp(r.y, 0),
    width: lerp(r.w, W),
    height: lerp(r.h, H),
    borderRadius: lerp(from && !reduce ? radii.card : 0, 0),
    // le liseré bleu de la carte choisie, qui s'efface en devenant la page (planche 14)
    borderWidth: lerp(from && !reduce ? 2 : 0, 0),
    borderColor: colors.brandPrimary,
    overflow: "hidden" as const,
    backgroundColor: color ?? colors.surface,
    opacity: reduce ? k : 1,
  };
  // le contenu de la page n'apparaît que sur la fin du trajet (avant, c'est la carte qui grandit)
  const content = reduce ? k : k.interpolate({ inputRange: [0, 0.55, 1], outputRange: [0, 0, 1] });
  return (
    <Modal visible transparent animationType="none" onRequestClose={close} statusBarTranslucent>
      <Animated.View style={frame} testID={testID}>
        <Animated.View style={{ width: W, height: H, opacity: content }}>{children(close)}</Animated.View>
      </Animated.View>
    </Modal>
  );
}
