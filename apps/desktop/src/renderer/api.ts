import type { DesktopApi, Events } from "../shared";

declare global {
  interface Window {
    lineform: DesktopApi & Events;
  }
}

export const desktop = window.lineform;
