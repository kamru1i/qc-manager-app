import { Capacitor } from "@capacitor/core";

export function isMobileApp(): boolean {
  if (typeof window === "undefined") return false;
  return Capacitor.isNativePlatform() || window.location.protocol === "capacitor:";
}

export function isNativeApp(): boolean {
  if (typeof window === "undefined") return false;
  
  // Detect Tauri environment
  const isTauri = 
    "__TAURI_INTERNALS__" in window || 
    (window as any).__TAURI__ !== undefined ||
    window.location.protocol === "tauri:";
    
  // Detect Capacitor native platform (iOS / Android)
  const isCapacitor = isMobileApp();
  
  return isTauri || isCapacitor;
}
