// Version sans widget (plan B de GitHub, si l'APK ne compile pas avec react-native-android-widget) : la même
// interface que la bibliothèque, sans rien de natif. Les dessins des widgets (src/widget/QuaiWidget.tsx) restent
// utilisables pour les aperçus de l'appli (src/widget/Preview.tsx lit __name__ comme la bibliothèque) ; rien n'est
// posé sur l'écran d'accueil.
const el = (name: string) => Object.assign((_props: Record<string, unknown>) => null, { __name__: name });
export const FlexWidget = el("LinearLayoutWidget");
export const TextWidget = el("TextWidget");
export const SvgWidget = el("SvgWidget");
export type WidgetRepresentation = unknown;
export type WidgetTaskHandlerProps = any;
export async function requestWidgetUpdate(_o: unknown) {}
export function registerWidgetTaskHandler(_h: unknown) {}
export async function requestPinWidget(_o: unknown) {
  return false;
}
export async function getWidgetInfo(_name: string): Promise<{ widgetId: number; width: number; height: number }[]> {
  return [];
}
