// Scanner le QR code affiché par l'objet (trois appuis sur son bouton, ou Réglages › Objet) pour le rejoindre.
import Lucide from "@react-native-vector-icons/lucide";
import { CameraView, useCameraPermissions } from "expo-camera";
import { useEffect, useRef } from "react";
import { Linking, Modal, Pressable, View } from "react-native";
import { Text } from "@/src/components/TText";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { PrimaryButton } from "@/src/components/ui";
import { fonts, makeStyles, fs, radii, ink } from "@/src/theme";

export function parsePairing(data: string): string | null {
  const m = /^QUAIDHEURE:([A-Z0-9]{6})$/i.exec(data.trim());
  return m ? m[1].toUpperCase() : null;
}

export function QrScanner({ visible, onClose, onCode }: { visible: boolean; onClose: () => void; onCode: (code: string) => void }) {
  const s = useStyles();
  const insets = useSafeAreaInsets();
  const [perm, request] = useCameraPermissions();
  const done = useRef(false);
  useEffect(() => {
    if (visible) done.current = false;
    if (visible && perm && !perm.granted && perm.canAskAgain) request();
  }, [visible, perm, request]);

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      <View style={s.screen} testID="qr-scanner">
        {perm?.granted ? (
          <CameraView
            style={{ flex: 1 }}
            facing="back"
            barcodeScannerSettings={{ barcodeTypes: ["qr"] }}
            onBarcodeScanned={({ data }: { data: string }) => {
              const code = parsePairing(data);
              if (!code || done.current) return;
              done.current = true;
              onCode(code);
            }}
          />
        ) : (
          <View style={s.center}>
            <Text style={s.title}>Caméra</Text>
            <Text style={s.text}>Autorisez la caméra pour scanner le QR code de l’écran.</Text>
            <PrimaryButton testID="qr-allow" label="Autoriser" onPress={() => (perm?.canAskAgain === false ? Linking.openSettings() : request())} />
          </View>
        )}
        {perm?.granted ? (
          <View style={s.overlay} pointerEvents="none">
            <View style={s.frame} />
            <Text style={s.hint}>Visez le QR code affiché sur l’écran OptiGo</Text>
          </View>
        ) : null}
        <Pressable testID="qr-close" onPress={onClose} style={[s.close, { top: insets.top + 12 }]} hitSlop={10}>
          <Lucide name="x" size={22} color={ink.white} />
        </Pressable>
      </View>
    </Modal>
  );
}

const useStyles = makeStyles((c) => ({
  screen: { flex: 1, backgroundColor: ink.black },
  center: { flex: 1, justifyContent: "center", padding: 32, gap: 14, backgroundColor: c.surface },
  title: { fontFamily: fonts.bold, fontSize: fs.large, color: c.onSurface, textAlign: "center" },
  text: { fontFamily: fonts.regular, fontSize: fs.body, lineHeight: 22, color: c.muted, textAlign: "center" },
  overlay: { position: "absolute", left: 0, right: 0, top: 0, bottom: 0, alignItems: "center", justifyContent: "center", gap: 24 },
  frame: { width: 240, height: 240, borderRadius: radii.card, borderWidth: 3, borderColor: ink.white },
  hint: { fontFamily: fonts.medium, fontSize: fs.text, color: ink.white, textAlign: "center", paddingHorizontal: 40 },
  close: { position: "absolute", left: 16, width: 40, height: 40, borderRadius: radii.round, backgroundColor: "rgba(0,0,0,0.5)", alignItems: "center", justifyContent: "center" },
}));
