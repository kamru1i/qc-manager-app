"use client";

import React, { createContext, useContext, useState, useEffect } from "react";
import { isNativeApp } from "@/utils/envHelper";
import { isMobileApp } from "@/utils/apiUrlHelper";

interface SafeAreaInsets {
  top: number;
  bottom: number;
  isNative: boolean;
}

const SafeAreaContext = createContext<SafeAreaInsets>({
  top: 0,
  bottom: 0,
  isNative: false,
});

export const useSafeArea = () => useContext(SafeAreaContext);

export const SafeAreaProvider: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => {
  const [insets, setInsets] = useState<SafeAreaInsets>({
    top: 0,
    bottom: 0,
    isNative: false,
  });

  useEffect(() => {
    const checkNative = isNativeApp();
    const checkMobile = isMobileApp();
    let active = true;
    let resizeTimer: ReturnType<typeof setTimeout> | null = null;

    const measureInsets = async () => {
      if (typeof window === "undefined" || !document.body) return;

      let overlaps = true;
      let measuredTop = 0;
      let measuredBottom = 0;

      // 1. Create a temporary hidden DOM element to measure env() values
      const div = document.createElement("div");
      div.style.position = "fixed";
      div.style.top = "0";
      div.style.left = "0";
      div.style.width = "0";
      div.style.height = "env(safe-area-inset-top, 0px)";
      div.style.visibility = "hidden";
      div.style.pointerEvents = "none";

      try {
        document.body.appendChild(div);
        const computedStyle = window.getComputedStyle(div);
        measuredTop = parseInt(computedStyle.height, 10) || 0;

        div.style.height = "env(safe-area-inset-bottom, 0px)";
        measuredBottom = parseInt(computedStyle.height, 10) || 0;
      } finally {
        div.remove();
      }

      // 2. Only inspect Capacitor StatusBar on native mobile platforms (not Tauri Desktop)
      if (checkMobile) {
        try {
          const { StatusBar } = await import("@capacitor/status-bar");
          const info = await StatusBar.getInfo();
          overlaps = info.overlays;
        } catch (e) {
          console.warn("[SafeAreaProvider] Failed to read StatusBar overlay status:", e);
        }
      }

      if (!active) return;

      setInsets({
        top: overlaps ? measuredTop : 0,
        bottom: measuredBottom,
        isNative: checkNative,
      });
    };

    const scheduleMeasure = () => {
      if (resizeTimer) clearTimeout(resizeTimer);
      resizeTimer = setTimeout(() => {
        void measureInsets();
      }, 100);
    };

    // Run initial measurement
    void measureInsets();

    // Re-measure on resize or orientation change
    window.addEventListener("resize", scheduleMeasure);
    window.addEventListener("orientationchange", scheduleMeasure);

    return () => {
      active = false;
      if (resizeTimer) clearTimeout(resizeTimer);
      window.removeEventListener("resize", scheduleMeasure);
      window.removeEventListener("orientationchange", scheduleMeasure);
    };
  }, []);

  return (
    <SafeAreaContext.Provider value={insets}>
      {children}
    </SafeAreaContext.Provider>
  );
};
