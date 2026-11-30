import ReactDOM from "react-dom/client";
import App from "./App";
import "./styles.css";
import "./grass-theme.css";
import "./dark-theme.css";
import "./learning-tuner.css";
import "./motion.css";

// Build marker for strategy-aware Settings. Updating the entry module makes
// Vite perform a full client reload, clearing stale in-memory form drafts
// after the Dashboard/API settings contract changes.
document.documentElement.dataset.settingsSchema = "strategy-config-v2.2";

ReactDOM.createRoot(document.getElementById("root")!).render(
  <App />,
);
