import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./app/App";
import "./shared/ui/fonts.css";
import "./shared/ui/styles.css";
import "./shared/ui/v2.css";

// Клавиатура телефона уменьшает окно: поле в фокусе возвращается в видимую область.
const keepFocusedVisible = () => {
  const el = document.activeElement;
  if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement) el.scrollIntoView({ block: "center" });
};
window.visualViewport?.addEventListener("resize", keepFocusedVisible);
window.addEventListener("resize", keepFocusedVisible);

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
