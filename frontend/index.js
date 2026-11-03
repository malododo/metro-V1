// Point d'entrée : d'abord ce qui doit exister même appli fermée (tâche en arrière-plan, widget Android),
// puis l'appli elle-même (expo-router).
import "./src/background";
import "./src/widget/register";
import "expo-router/entry";
