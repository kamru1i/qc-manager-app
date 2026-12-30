"use client";

import React, { createContext, useContext, useEffect, useState, useCallback, useMemo, useRef } from "react";
import { NoInternetOverlay } from "@/components/common/NoInternetOverlay";
import { supabase } from "@/utils/supabase";
import { isNativeApp } from "@/utils/envHelper";

interface NetworkContextType {
  isOnline: boolean;
  isChecking: boolean;
  checkConnectivity: () => Promise<boolean>;
}

const NetworkContext = createContext<NetworkContextType>({
  isOnline: true,
  isChecking: false,
  checkConnectivity: async () => true,
});

export const useNetwork = () => useContext(NetworkContext);

export const NetworkProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [isOnline, setIsOnline] = useState<boolean>(true);
  const [isChecking, setIsChecking] = useState<boolean>(false);
  const [mounted, setMounted] = useState<boolean>(false);
  const isMountedRef = useRef<boolean>(true);

  const checkConnectivity = useCallback(async (): Promise<boolean> => {
    if (typeof window === "undefined") return true;

    // 1. Primary browser connectivity check
    if (typeof navigator !== "undefined" && !navigator.onLine) {
      if (isMountedRef.current) {
        setIsOnline(false);
        setIsChecking(false);
      }
      return false;
    }

    if (isMountedRef.current) {
      setIsChecking(true);
    }

    const pingUrl = isNativeApp()
      ? "https://chuti.bnfcorporate.com/favicon.ico"
      : "/favicon.ico";

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 4000);

    try {
      // Perform a lightweight GET ping
      const res = await fetch(`${pingUrl}?t=${Date.now()}`, {
        method: "GET",
        cache: "no-store",
        signal: controller.signal,
      });

      if (res.ok || res.type === "opaque" || res.status === 200 || res.status === 304) {
        if (isMountedRef.current) {
          setIsOnline(true);
          setIsChecking(false);
        }
        return true;
      }

      // If server returned another status, check navigator.onLine as source of truth
      const online = typeof navigator !== "undefined" ? navigator.onLine : true;
      if (isMountedRef.current) {
        setIsOnline(online);
        setIsChecking(false);
      }
      return online;
    } catch {
      // If ping failed (e.g. adblocker, local webview asset route, or temporary timeout),
      // defer to navigator.onLine so users are not falsely locked out with "No Internet Connection"
      const online = typeof navigator !== "undefined" ? navigator.onLine : true;
      if (isMountedRef.current) {
        setIsOnline(online);
        setIsChecking(false);
      }
      return online;
    } finally {
      clearTimeout(timeoutId);
    }
  }, []);

  // Sync state on mount and register listeners
  useEffect(() => {
    isMountedRef.current = true;
    setMounted(true);

    // Defer the initial connectivity ping by 3s so it doesn't compete with
    // the critical auth → profile → session startup waterfall.
    // navigator.onLine provides the initial state until the ping confirms.
    const initialCheckTimeout = setTimeout(() => {
      void checkConnectivity();
    }, 3000);

    const handleOnline = () => {
      // Re-verify connection to make sure it's not a false online event
      void checkConnectivity();
    };

    const handleOffline = () => {
      if (isMountedRef.current) {
        setIsOnline(false);
      }
    };

    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);

    // Periodic check every 45 seconds — the online/offline listeners above catch
    // most transitions instantly; this interval is just a safety net, and on Tauri
    // each tick is a network ping (egress), so keep it infrequent.
    const intervalId = setInterval(() => {
      void checkConnectivity();
    }, 45000);

    return () => {
      isMountedRef.current = false;
      clearTimeout(initialCheckTimeout);
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
      clearInterval(intervalId);
    };
  }, [checkConnectivity]);

  // Handle Supabase Realtime reconnection on network recovery
  useEffect(() => {
    if (isOnline && mounted) {
      // Explicitly tell Supabase to reconnect its realtime channels
      const channels = supabase.getChannels();
      if (channels.length > 0) {
        supabase.realtime.connect();
      }
    }
  }, [isOnline, mounted]);

  const contextValue = useMemo(
    () => ({ isOnline, isChecking, checkConnectivity }),
    [isOnline, isChecking, checkConnectivity]
  );

  return (
    <NetworkContext.Provider value={contextValue}>
      {children}
      {mounted && !isOnline && (
        <NoInternetOverlay
          isChecking={isChecking}
          onRetry={checkConnectivity}
        />
      )}
    </NetworkContext.Provider>
  );
};
