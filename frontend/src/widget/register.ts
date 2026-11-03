// Branche le widget Android (importé par index.js, avant l'appli).
import { Platform } from "react-native";
import { registerWidgetTaskHandler } from "react-native-android-widget";

import { widgetTaskHandler } from "./handler";

if (Platform.OS === "android") registerWidgetTaskHandler(widgetTaskHandler);
