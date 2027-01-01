import React from "react";
import ReactDOM from "react-dom/client";
// Base styles first, so the v3.3 shell and page styles (imported by App and the pages) win ties.
import "./styles.css";
import "./sky-theme.css";
import "./refinements.css";
import { App } from "./App";
import { initialLang } from "./i18n";
import { loadSkillSummaries } from "./localizedDescriptions";
import { loadTelemetry } from "./telemetry";
import { startAppVisibilityRelay } from "./appVisibility";
import { startLiquidGlass } from "./liquidGlass";

void loadSkillSummaries(initialLang()).then(() =>
  ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
    <React.StrictMode>
      <App />
    </React.StrictMode>
  )
);

// Window minimized/background → page events, so heavy views can release memory.
startAppVisibilityRelay();

// Lens refraction and pointer sheen for the glass chrome (liquid.css).
startLiquidGlass(document.getElementById("root") as HTMLElement);

// Third-party usage statistics load after first paint and only while the switch is on.
window.setTimeout(loadTelemetry, 4_000);
