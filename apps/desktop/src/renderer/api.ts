import type { DesktopApi, Events } from "../shared";

declare global {
  interface Window {
    euclid: DesktopApi & Events;
  }
}

export const desktop = window.euclid;
