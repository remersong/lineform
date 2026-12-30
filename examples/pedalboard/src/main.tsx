// Connects this app to the Lineform shell (sign-in, data, error reporting). Keep it, even if you don't use the SDK:
// without it the shell can't tell the app started.
import "@lineform/sdk";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import "./index.css";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
