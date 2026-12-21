// Choisir, changer ou retirer le code PIN de l'écran : le serveur d'abord, puis ce téléphone (qui revient à l'ancien code si
// le serveur n'a pas répondu). Partagé par L'objet › Code PIN et la mise en route (V14, « Ouvert », choix 1A du 21/12).
import { ensureDeviceId, getPin, setPin, updateDevice } from "@/src/api";

export async function savePin(code: string): Promise<boolean> {
  const id = await ensureDeviceId();
  const before = await getPin(id);
  try {
    await updateDevice({ new_pin: code });
    await setPin(id, code);
    return true;
  } catch {
    await setPin(id, before);
    return false;
  }
}
