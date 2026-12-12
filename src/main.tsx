import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
import "./styles.css";
import { IS_WEB } from "./data/web";
import lotus from "./assets/lotus.png";

if (IS_WEB) {
  const icon = document.createElement("link");
  icon.rel = "icon"; icon.type = "image/png"; icon.href = lotus;
  document.head.appendChild(icon);
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
