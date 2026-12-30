"use client";

import { useEffect, useState, useRef, useCallback, Suspense } from "react";
import { useAppEventBus, useAppEvent } from '@/contexts/AppEventBusContext';
import { supabase } from "@/utils/supabase";
import { Profile } from "@/types";
import { mapProfilePasswordResetStatus } from "@/utils/profileHelpers";
import { canAccessModule, isAdminRole } from "@/utils/permissionService";
import { useActivityTracker } from "@/hooks/useActivityTracker";
import {
  Loader2,
  Clock,
  Coffee,
  Sun,
  Moon,
  Bell,
  LogOut,
  RefreshCw,
} from "lucide-react";
import SmartDownloadButton from "@/components/common/SmartDownloadButton";
import { isMobileApp, isNativeApp } from "@/utils/envHelper";
import { formatWorkingHours } from "@/utils/leaveCalculations";
import { clearEntityDrawerCache } from "@/services/entityDrawerService";
import LoginPage from "@/app/login/page";
import { UnifiedSidebar } from "@/components/common/UnifiedSidebar";
import { WorkspaceSubNav } from "@/components/common/WorkspaceSubNav";
import { Navbar } from "@/components/common/Navbar";
import { AppLayout } from "@/components/common/AppLayout";
import { SafeAreaTop } from "@/components/common/SafeAreaTop";
import { StatusBar, Style } from "@capacitor/status-bar";
import { useGlobalNotifications } from "@/hooks/leave-tracker/useGlobalNotifications";
import dynamic from "next/dynamic";

// AUDIT FIX M5: Lazy-load heavy modals to reduce initial bundle size
const UserNotificationsModal = dynamic(
  () => import("@/components/common/modals/UserNotificationsModal").then((m) => m.UserNotificationsModal),
  { ssr: false }
);

import { SkeletonLoader } from "@/components/common/SkeletonLoader";
import { SkeletonLoader as QuotesSkeletonLoader } from "@/components/quotes-tracker/QuotesSkeletonLoader";
import {
  checkInactivity,
  registerAndCheckSession,
} from "@/utils/sessionHelper";
import {
  RealtimeProvider,
  useRealtimeHandler,
} from "@/contexts/RealtimeContext";
import { updateGlobalRankCacheDirect } from "@/components/common/UserDisplayName";
import { isQuotesOffAdmin as checkIsQuotesOffAdmin } from "@/utils/quotationConsistency";
import {
  getBusinessTodayDateKey,
  getBusinessYear,
  getBusinessMonth,
  BUSINESS_TIMEZONE,
} from "@/utils/businessDateTime";
import { UserKpiPerformancePanel } from "@/components/common/user-management/UserKpiPerformancePanel";
import ChutiDashboard from "@/components/leave-tracker/ChutiDashboard";
import QuotesDashboard from "@/components/quotes-tracker/QuotesDashboard";
import { UserManagement } from "@/components/common/UserManagement";
import { TodoPanel } from "@/components/common/TodoPanel";
import { ProfilesProvider, useProfiles } from "@/contexts/ProfilesContext";
import { fetchOwnProfileRow } from "@/utils/profileFetcher";
import { ProfileSettings } from "@/components/common/ProfileSettings";
import { clearOwnedOfflineCaches, prepareOfflineCachesForUser } from '@/utils/cacheOwnership';
import { GlobalSearchProvider } from "@/contexts/GlobalSearchContext";
import { GlobalSearchModal } from "@/components/common/search/GlobalSearchModal";
import { KeyboardShortcutsModal } from "@/components/common/shortcuts/KeyboardShortcutsModal";
import { EntityDrawerProvider } from "@/contexts/EntityDrawerContext";
import { EntityDrawer } from "@/components/common/drawer/EntityDrawer";
import {
  getNavigationContext,
  saveNavigationContext,
  NavigationContextState,
} from "@/services";

function getInitialState(): {
  sessionUser: any;
  profile: any;
  initialTab: any;
  initialNavContext?: NavigationContextState | null;
} {
  if (typeof window === "undefined") {
    return { sessionUser: null, profile: null, initialTab: null, initialNavContext: null };
  }
  try {
    // AUDIT FIX M3: Use Object.keys instead of index-based localStorage iteration
    let authUser: any = null;
    const authKey = Object.keys(localStorage).find(
      (key) => key.startsWith("sb-") && key.endsWith("-auth-token")
    );
    if (authKey) {
      const val = localStorage.getItem(authKey);
      if (val) {
        const parsed = JSON.parse(val);
        authUser = parsed?.user || parsed?.currentSession?.user;
      }
    }
    if (!authUser)
      return { sessionUser: null, profile: null, initialTab: null, initialNavContext: null };

    const cacheKey = `cached_profile_${authUser.id}`;
    const cachedStr = localStorage.getItem(cacheKey);
    if (cachedStr) {
      const cachedProfile = JSON.parse(cachedStr);

      const navContext = getNavigationContext(authUser.id, cachedProfile);

      let lastActive = (navContext?.mainTab as any) || (localStorage.getItem("last_active_dashboard") as any);
      if (lastActive && !canAccessModule(cachedProfile, null, lastActive)) {
        lastActive = null;
      }
      if (!lastActive) {
        if (canAccessModule(cachedProfile, null, "leave")) {
          lastActive = "chuti";
        } else if (canAccessModule(cachedProfile, null, "quotes")) {
          lastActive = "quotes";
        } else if (canAccessModule(cachedProfile, null, "todo")) {
          lastActive = "todo";
        } else if (canAccessModule(cachedProfile, null, "user_management")) {
          lastActive = "user_management";
        } else if (canAccessModule(cachedProfile, null, "kpi")) {
          lastActive = "kpi";
        } else {
          lastActive = "profile_settings";
        }
      }
      return {
        sessionUser: authUser,
        profile: cachedProfile,
        initialTab: lastActive,
        initialNavContext: navContext,
      };
    }
    return { sessionUser: authUser, profile: null, initialTab: null, initialNavContext: null };
  } catch (e) {
    console.error("Error loading initial synchronous state:", e);
    return { sessionUser: null, profile: null, initialTab: null, initialNavContext: null };
  }
}

// Cache the initial state so we don't parse localStorage JSON 5 times during mount
// Mutable: cleared on logout so stale user data doesn't interfere with re-login
let _cachedInitialState =
  typeof window !== "undefined" ? getInitialState() : null;

export default function AppPortal() {
  const { emit } = useAppEventBus();
  const [mounted, setMounted] = useState(false);
  const [sessionUser, setSessionUser] = useState<any>(
    () => _cachedInitialState?.sessionUser ?? null,
  );
  const [profile, setProfile] = useState<Profile | null>(
    () => _cachedInitialState?.profile ?? null,
  );
  const [loading, setLoading] = useState(
    () => !_cachedInitialState?.sessionUser || !_cachedInitialState?.profile,
  );
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [isProfileFresh, setIsProfileFresh] = useState(false);
  const fetchingRef = useRef<string | null>(null);
  const sessionUserRef = useRef<any>(null);

  useEffect(() => {
    sessionUserRef.current = sessionUser;
  }, [sessionUser]);

  useEffect(() => {
    setMounted(true);
  }, []);

  const addLog = (_msg: string) => {
    // Silent in production
  };

  const loadUserProfile = useCallback(async (userId: string) => {
    if (fetchingRef.current === userId) {
      addLog(`loadUserProfile duplicate call skipped for ${userId}`);
      return;
    }

    fetchingRef.current = userId;
    addLog(`loadUserProfile started for ${userId}`);

    let cachedProfile: Profile | null = null;
    try {
      await prepareOfflineCachesForUser(userId);

      // Try loading from localStorage cache first (Stale-While-Revalidate pattern)
      const cacheKey = `cached_profile_${userId}`;
      try {
        const cachedStr = localStorage.getItem(cacheKey);
        if (cachedStr) {
          cachedProfile = JSON.parse(cachedStr);
          addLog(`Restoring profile from localStorage cache...`);
        }
      } catch (e) {
        addLog(`Failed to parse cached profile: ${e}`);
      }

      // Apply cache immediately if found to hide loading spinner instantly
      if (cachedProfile) {
        setProfile(cachedProfile);
        addLog(`[SWR] Restored cache. Hiding spinner.`);
        setErrorMsg(null);
        setLoading(false);
      }

      // Fetch fresh profile in the background
      let result: Awaited<ReturnType<typeof fetchOwnProfileRow>> | null = null;
      let finalFetchError: unknown = null;
      for (let attempt = 0; attempt < 2; attempt += 1) {
        let timeoutId: ReturnType<typeof setTimeout> | null = null;
        try {
          const fetchPromise = fetchOwnProfileRow(userId);
          const timeoutPromise = new Promise<never>((_, reject) => {
            timeoutId = setTimeout(() => reject(new Error("Database query timed out")), 5000);
          });
          addLog("Background query to profiles table started...");
          result = await Promise.race([fetchPromise, timeoutPromise]);
          break;
        } catch (error) {
          finalFetchError = error;
          if (attempt === 0) {
            addLog("Retrying profile load (attempt 1)...");
            await new Promise((resolve) => setTimeout(resolve, 500));
          }
        } finally {
          if (timeoutId !== null) clearTimeout(timeoutId);
        }
      }
      if (!result) throw finalFetchError || new Error("Profile query failed");

      const { data: profileData, error: profileError } = result as {
        data: any;
        error: any;
      };
      addLog(`Background query completed (hasProfileData: ${!!profileData})`);

      if (profileError) {
        addLog(`Query error: ${profileError.message}`);
        const errMsg = profileError.message || "";
        if (
          errMsg.toLowerCase().includes("token") ||
          errMsg.toLowerCase().includes("jwt") ||
          profileError.status === 401
        ) {
          addLog("Auth token invalid or expired. Performing force logout...");
          localStorage.removeItem(cacheKey);
          // Local scope: only this device's stale token is cleared — other devices stay logged in.
          await supabase.auth.signOut({ scope: "local" });
          return;
        }
        if (!cachedProfile) {
          setErrorMsg(
            "Profile settings not found. Please contact administrator.",
          );
          setLoading(false);
        }
        return;
      }

      if (!profileData) {
        addLog("No profile record returned");
        if (!cachedProfile) {
          setErrorMsg(
            "Profile settings not found. Please contact administrator.",
          );
          setLoading(false);
        }
        return;
      }

      const userProfile = mapProfilePasswordResetStatus(profileData) as Profile;

      const isLoggedOut = await checkInactivity(userId);
      if (isLoggedOut) return;

      const isValidSession = await registerAndCheckSession(
        userId,
        userProfile,
        setProfile,
      );
      if (!isValidSession) return;

      // Update cache
      localStorage.setItem(cacheKey, JSON.stringify(userProfile));

      // Update state
      setProfile(userProfile);

      const hasChuti = !!userProfile.has_chuti_access;
      const hasQuotes = !!userProfile.has_quotes_access;

      if (userProfile.role !== 'admin' && userProfile.role !== 'superadmin' && !hasChuti && !hasQuotes) {
        setErrorMsg(
          "You do not have access to any workspace. Please contact your manager.",
        );
        setLoading(false);
        return;
      }

      setErrorMsg(null);
      setLoading(false);
    } catch (err: any) {
      addLog(`Background fetch error: ${err?.message || err}`);
      if (!cachedProfile) {
        setErrorMsg("Error loading profile settings.");
        setLoading(false);
      }
    } finally {
      setIsProfileFresh(true);
      if (fetchingRef.current === userId) {
        fetchingRef.current = null;
      }
    }
  }, []);

  useEffect(() => {
    addLog("AppPortal: Mounted");
    let active = true;

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange(async (event, session) => {
      addLog(`onAuthStateChange event: ${event} (hasSession: ${!!session})`);
      if (!active) return;

      if (event === "USER_UPDATED") {
        addLog(
          "onAuthStateChange: USER_UPDATED skipped (password change, no reload needed)",
        );
        if (session) {
          setSessionUser(session.user);
          sessionUserRef.current = session.user;
        }
        return;
      }

      if (event === "TOKEN_REFRESHED") {
        addLog(
          "onAuthStateChange: TOKEN_REFRESHED event received. Updating token only.",
        );
        if (session) {
          setSessionUser(session.user);
          sessionUserRef.current = session.user;
        }
        return;
      }

      if (session) {
        setSessionUser(session.user);
        sessionUserRef.current = session.user;
        // Cached data is paint-only. Always revalidate the authoritative row
        // on INITIAL_SESSION/SIGNED_IN so role or workspace revocation applies
        // after an offline period or app restart.
        await loadUserProfile(session.user.id);
      } else if (event === "SIGNED_OUT") {
        addLog(
          "onAuthStateChange SIGNED_OUT, clearing profile and setting loading to false",
        );
        setSessionUser(null);
        sessionUserRef.current = null;
        setProfile(null);
        setIsProfileFresh(false);
        setErrorMsg(null);
        fetchingRef.current = null;
        // Invalidate module-level cache so next login doesn't use stale data
        _cachedInitialState = null;
        setLoading(false);
      } else {
        addLog(
          `onAuthStateChange transient event ${event} without session, skipping unmount`,
        );
        setLoading(false);
      }
    });

    return () => {
      active = false;
      subscription.unsubscribe();
    };
  }, [loadUserProfile]);

  const handleLogout = async () => {
    setLoading(true);
    try {
      // Clean up user-specific cached data to prevent stale state on next login
      const currentUserId = sessionUserRef.current?.id;
      if (currentUserId) {
        localStorage.removeItem(`cached_profile_${currentUserId}`);
        localStorage.removeItem(`session_start_time_${currentUserId}`);
        localStorage.removeItem(`last_active_time_${currentUserId}`);
        localStorage.removeItem(`last_access_time_${currentUserId}`);
      }
      localStorage.removeItem('qc_session_id');
      clearEntityDrawerCache();
      await clearOwnedOfflineCaches();
      // Local scope: log out this device only. The previous global default
      // revoked ALL of the user's refresh tokens, logging out every other
      // device (Web/Desktop/Android) at once.
      await supabase.auth.signOut({ scope: "local" });
    } finally {
      setLoading(false);
    }
  };

  if (!mounted) {
    return <div className="min-h-screen bg-theme-page-bg" />;
  }

  if (loading && !sessionUser) {
    return (
      <main className="min-h-screen flex items-center justify-center bg-radial from-theme-card-bg via-theme-card-container to-black text-theme-text-primary p-4">
        <div className="absolute top-1/4 left-1/4 w-96 h-96 bg-purple-600/10 rounded-full blur-3xl pointer-events-none animate-pulse" />
        <div className="absolute bottom-1/4 right-1/4 w-96 h-96 bg-blue-600/10 rounded-full blur-3xl pointer-events-none animate-pulse delay-700" />
        <div className="relative z-10 flex flex-col items-center gap-4">
          <div className="relative flex items-center justify-center">
            <div className="h-20 w-20 border-2 border-purple-500/20 rounded-full absolute" />
            <Loader2 className="h-12 w-12 text-purple-400 animate-spin" />
          </div>
          <h1 className="text-2xl font-bold bg-linear-to-r from-purple-400 via-blue-400 to-purple-300 bg-clip-text text-transparent">
            QC Manager
          </h1>
          <p className="text-sm text-theme-text-muted tracking-wide animate-pulse">
            Configuring your workspaces...
          </p>
        </div>
      </main>
    );
  }

  if (errorMsg) {
    return (
      <main className="min-h-screen flex items-center justify-center bg-radial from-theme-card-bg via-theme-card-container to-black text-theme-text-primary p-4">
        <div className="w-full max-w-md relative z-10">
          <div className="bg-theme-card-bg/60 backdrop-blur-xl border border-theme-border-input/80 rounded-3xl p-8 shadow-2xl text-center flex flex-col items-center">
            <div className="space-y-4">
              <div className="h-16 w-16 bg-red-950/40 border border-red-500/20 text-red-400 rounded-2xl flex items-center justify-center text-2xl mx-auto shadow-inner animate-bounce">
                ⚠️
              </div>
              <h2 className="text-xl font-semibold text-theme-text-primary">
                Access Restricted
              </h2>
              <p className="text-sm text-theme-text-muted leading-relaxed px-2">
                {errorMsg}
              </p>
              <button
                onClick={handleLogout}
                className="mt-6 px-6 py-2.5 bg-red-600 hover:bg-red-700 active:scale-95 text-white font-medium rounded-xl transition-all shadow-lg shadow-red-600/20 cursor-pointer"
              >
                Sign Out
              </button>
            </div>
          </div>
        </div>
      </main>
    );
  }

  if (!sessionUser) {
    return <LoginPage />;
  }

  if (!profile) {
    return (
      <main className="min-h-screen flex items-center justify-center bg-radial from-theme-card-bg via-theme-card-container to-black text-theme-text-primary p-4">
        <div className="absolute top-1/4 left-1/4 w-96 h-96 bg-purple-600/10 rounded-full blur-3xl pointer-events-none animate-pulse" />
        <div className="absolute bottom-1/4 right-1/4 w-96 h-96 bg-blue-600/10 rounded-full blur-3xl pointer-events-none animate-pulse delay-700" />
        <div className="relative z-10 flex flex-col items-center gap-4">
          <div className="relative flex items-center justify-center">
            <div className="h-20 w-20 border-2 border-purple-500/20 rounded-full absolute" />
            <Loader2 className="h-12 w-12 text-purple-400 animate-spin" />
          </div>
          <h1 className="text-2xl font-bold bg-linear-to-r from-purple-400 via-blue-400 to-purple-300 bg-clip-text text-transparent">
            QC Manager
          </h1>
          <p className="text-sm text-theme-text-muted tracking-wide animate-pulse">
            Configuring your workspaces...
          </p>
        </div>
      </main>
    );
  }

  return (
    <RealtimeProvider sessionUser={sessionUser} profile={profile}>
      <ProfilesProvider sessionUser={sessionUser} profile={profile}>
        <GlobalSearchProvider>
          <EntityDrawerProvider sessionUser={sessionUser}>
            <AppPortalInner
              sessionUser={sessionUser}
              profile={profile}
              setProfile={setProfile}
              handleLogout={handleLogout}
              isProfileFresh={isProfileFresh}
            />
          </EntityDrawerProvider>
        </GlobalSearchProvider>
      </ProfilesProvider>
    </RealtimeProvider>
  );
}

function AppPortalInner({
  sessionUser,
  profile,
  setProfile,
  handleLogout,
  isProfileFresh,
}: {
  sessionUser: any;
  profile: Profile;
  setProfile: React.Dispatch<React.SetStateAction<Profile | null>>;
  handleLogout: () => Promise<void>;
  isProfileFresh: boolean;
}) {
  const sessionUserId = sessionUser?.id;
  const { emit } = useAppEventBus();
  
  // Continuously track user activity to prevent premature 7-day logouts
  // for users who never close the app (Desktop/Android/pinned tabs).
  useActivityTracker(sessionUserId);
  
  const [initialUserMgmtRedirect] = useState(() => {
    if (typeof window !== "undefined") {
      if (_cachedInitialState?.initialTab === "user_management") return true;
      if (_cachedInitialState?.initialTab && canAccessModule(profile, null, _cachedInitialState.initialTab === "analytics" ? "leaderboard" : _cachedInitialState.initialTab)) {
        return false;
      }
    }
    return (
      !canAccessModule(profile, null, "leave") &&
      !canAccessModule(profile, null, "quotes") &&
      !canAccessModule(profile, null, "todo") &&
      canAccessModule(profile, null, "user_management")
    );
  });

  const [activeTab, setActiveTab] = useState<
    | "chuti"
    | "quotes"
    | "user_management"
    | "todo"
    | "leaderboard"
    | "my_report"
    | "all_report"
    | "reports"
    | "kpi"
    | "profile_settings"
    | null
  >(() => {
    if (typeof window !== "undefined") {
      let cached = _cachedInitialState?.initialTab;
      if (cached === "analytics") cached = "leaderboard";
      if (cached === "user_management") {
        cached = "profile_settings";
      }
      if (cached && canAccessModule(profile, null, cached)) return cached as any;
    }
    if (canAccessModule(profile, null, "leave")) return "chuti";
    if (canAccessModule(profile, null, "quotes")) return "quotes";
    if (canAccessModule(profile, null, "todo")) return "todo";
    if (canAccessModule(profile, null, "user_management")) {
      return "profile_settings";
    }
    if (canAccessModule(profile, null, "kpi")) return "kpi";
    return "profile_settings";
  });

  useEffect(() => {
    if (initialUserMgmtRedirect) {
      localStorage.setItem("settings_active_subtab", "user_management");
      localStorage.setItem("last_active_dashboard", "profile_settings");
    }
  }, [initialUserMgmtRedirect]);

  const hasLeaveWorkspace = canAccessModule(profile, null, "leave");
  const hasQuotesWorkspace = canAccessModule(profile, null, "quotes");

  useEffect(() => {
    const resolveFallbackTab = () => {
      if (canAccessModule(profile, null, "leave")) return "chuti";
      if (canAccessModule(profile, null, "quotes")) return "quotes";
      if (canAccessModule(profile, null, "todo")) return "todo";
      if (canAccessModule(profile, null, "user_management")) return "profile_settings";
      if (canAccessModule(profile, null, "kpi")) return "kpi";
      return "profile_settings";
    };

    if (activeTab === "chuti" && !hasLeaveWorkspace) {
      const fallback = resolveFallbackTab();
      setActiveTab(fallback as any);
      localStorage.setItem("last_active_dashboard", fallback);
    } else if (activeTab === "quotes" && !hasQuotesWorkspace) {
      const fallback = resolveFallbackTab();
      setActiveTab(fallback as any);
      localStorage.setItem("last_active_dashboard", fallback);
    } else if (
      activeTab === "my_report" &&
      !hasQuotesWorkspace
    ) {
      const fallback = canAccessModule(profile, null, "kpi") ? "kpi" : resolveFallbackTab();
      setActiveTab(fallback as any);
      localStorage.setItem("last_active_dashboard", fallback);
    } else if (
      (activeTab === "leaderboard" || activeTab === "reports" || activeTab === "all_report") &&
      !canAccessModule(profile, null, activeTab === "reports" ? "leaderboard" : activeTab)
    ) {
      const fallback = canAccessModule(profile, null, "kpi") ? "kpi" : resolveFallbackTab();
      setActiveTab(fallback as any);
      localStorage.setItem("last_active_dashboard", fallback);
    } else if (activeTab === "kpi" && !canAccessModule(profile, null, "kpi")) {
      const fallback = resolveFallbackTab();
      setActiveTab(fallback as any);
      localStorage.setItem("last_active_dashboard", fallback);
    } else if (activeTab === "todo" && !canAccessModule(profile, null, "todo")) {
      const fallback = resolveFallbackTab();
      setActiveTab(fallback as any);
      localStorage.setItem("last_active_dashboard", fallback);
    } else if (activeTab === "user_management") {
      if (canAccessModule(profile, null, "user_management")) {
        setActiveTab("profile_settings");
        localStorage.setItem("settings_active_subtab", "user_management");
        localStorage.setItem("last_active_dashboard", "profile_settings");
        emit("settings-subtab-change", { subtab: "user_management" });
      } else {
        const fallback = resolveFallbackTab();
        setActiveTab(fallback as any);
        localStorage.setItem("last_active_dashboard", fallback);
      }
    }
  }, [activeTab, hasLeaveWorkspace, hasQuotesWorkspace, profile, emit]);

  // Defer the heavy quotes dashboard until it is first visited, then keep it
  // mounted so tab switches remain instant without paying its initial queries
  // for leave-only sessions.
  const [hasMountedQuotes, setHasMountedQuotes] = useState(
    () => (hasQuotesWorkspace || activeTab === "leaderboard" || activeTab === "all_report") && activeTab !== "chuti",
  );
  useEffect(() => {
    if (
      (hasQuotesWorkspace && activeTab === "quotes") ||
      activeTab === "leaderboard" ||
      activeTab === "all_report" ||
      (hasQuotesWorkspace && (activeTab === "my_report" || activeTab === "reports"))
    ) {
      setHasMountedQuotes(true);
    }
  }, [activeTab, hasQuotesWorkspace]);

  const activeTabRef = useRef<string>(activeTab || "chuti");
  const [previousTab, setPreviousTab] = useState<string>("chuti");
  const prevTabRef = useRef<string>("chuti");

  useEffect(() => {
    activeTabRef.current = activeTab || "chuti";
  }, [activeTab]);

  const [activeQuotesTab, setActiveQuotesTab] = useState<
    | "entry"
    | "monthly"
    | "sale_summary"
    | "leaderboard"
    | "reports"
    | "rules"
    | "login_codes"
    | "causality"
    | "copy_helper"
    | "save_file"
    | "quick_import"
    | "mistakes"
  >(() => {
    if (typeof window !== "undefined") {
      const nav = _cachedInitialState?.initialNavContext || (sessionUser?.id ? getNavigationContext(sessionUser.id, profile) : null);
      if (nav?.mainTab === "quotes" && nav?.subtab) {
        const s = nav.subtab;
        if (
          s === "entry" ||
          s === "monthly" ||
          s === "sale_summary" ||
          s === "leaderboard" ||
          s === "reports" ||
          s === "rules" ||
          s === "login_codes" ||
          s === "copy_helper" ||
          s === "save_file" ||
          s === "quick_import" ||
          s === "mistakes" ||
          s === "causality"
        ) {
          return s as any;
        }
      }
      let saved = localStorage.getItem("quotes_sales_active_tab");
      if (saved === "analytics") saved = "leaderboard";
      if (
        saved === "asitis_causality" ||
        saved === "eui_causality" ||
        saved === "causality"
      ) {
        return "causality";
      }
      if (
        saved === "entry" ||
        saved === "monthly" ||
        saved === "sale_summary" ||
        saved === "leaderboard" ||
        saved === "reports" ||
        saved === "rules" ||
        saved === "login_codes" ||
        saved === "copy_helper" ||
        saved === "save_file" ||
        saved === "quick_import" ||
        saved === "mistakes"
      ) {
        return saved as any;
      }
    }
    return "entry";
  });

  const [activeChutiTab, setActiveChutiTab] = useState<
    | "add_leave"
    | "leave_history"
    | "settlement"
    | "leave_settings"
    | "team_leaves"
  >(() => {
    if (typeof window !== "undefined") {
      const nav = _cachedInitialState?.initialNavContext || (sessionUser?.id ? getNavigationContext(sessionUser.id, profile) : null);
      if (nav?.mainTab === "chuti" && nav?.subtab) {
        const s = nav.subtab;
        if (
          s === "add_leave" ||
          s === "leave_history" ||
          s === "settlement" ||
          s === "leave_settings" ||
          s === "team_leaves"
        ) {
          return s as any;
        }
      }
      const saved = sessionStorage.getItem("adminActiveTab");
      if (
        saved === "add_leave" ||
        saved === "leave_history" ||
        saved === "settlement" ||
        saved === "leave_settings" ||
        saved === "team_leaves"
      ) {
        return saved as any;
      }
    }
    return "add_leave";
  });

  const handleQuotesTabChange = useCallback((
    tab:
      | "entry"
      | "monthly"
      | "sale_summary"
      | "leaderboard"
      | "my_report"
      | "all_report"
      | "reports"
      | "rules"
      | "login_codes"
      | "causality"
      | "copy_helper"
      | "save_file"
      | "quick_import"
      | "mistakes"
      | "kpi",
  ) => {
    if (
      tab === "leaderboard" ||
      tab === "my_report" ||
      tab === "all_report" ||
      tab === "reports" ||
      tab === "kpi"
    ) {
      let targetTab: typeof activeTab = tab;
      if (tab === "reports") {
        const saved = localStorage.getItem("last_active_reports_subtab");
        if (saved && canAccessModule(profile, null, saved)) {
          targetTab = saved as typeof activeTab;
        } else if (isAdminRole(profile) && canAccessModule(profile, null, "all_report")) {
          targetTab = "all_report";
        } else if (canAccessModule(profile, null, "leaderboard")) {
          targetTab = "leaderboard";
        } else if (canAccessModule(profile, null, "kpi")) {
          targetTab = "kpi";
        } else if (canAccessModule(profile, null, "all_report")) {
          targetTab = "all_report";
        } else {
          targetTab = "profile_settings";
        }
      }
      if (!targetTab || !canAccessModule(profile, null, targetTab)) {
        if (isAdminRole(profile) && canAccessModule(profile, null, "all_report")) {
          targetTab = "all_report";
        } else if (canAccessModule(profile, null, "leaderboard")) {
          targetTab = "leaderboard";
        } else if (canAccessModule(profile, null, "kpi")) {
          targetTab = "kpi";
        } else if (canAccessModule(profile, null, "all_report")) {
          targetTab = "all_report";
        } else {
          targetTab = "profile_settings";
        }
      }
      setActiveTab(targetTab);
      if (targetTab) {
        localStorage.setItem("last_active_dashboard", targetTab);
      }
      if (targetTab === "leaderboard" || targetTab === "kpi" || targetTab === "my_report" || targetTab === "all_report") {
        localStorage.setItem("last_active_reports_subtab", targetTab);
      }
      saveNavigationContext(sessionUserId, {
        mainTab: targetTab,
      });
    } else {
      const isQuotesOffAdmin = checkIsQuotesOffAdmin(profile);
      let targetQuotesTab = tab;
      if (
        isQuotesOffAdmin &&
        (tab === "copy_helper" ||
          tab === "quick_import" ||
          tab === "rules" ||
          tab === "login_codes" ||
          tab === "save_file")
      ) {
        targetQuotesTab = "entry";
      }
      setActiveTab("quotes");
      localStorage.setItem("last_active_dashboard", "quotes");
      setActiveQuotesTab(targetQuotesTab as any);
      localStorage.setItem("quotes_sales_active_tab", targetQuotesTab);
      saveNavigationContext(sessionUserId, {
        mainTab: "quotes",
        subtab: targetQuotesTab,
      });
    }
  }, [profile, sessionUserId]);

  const handleChutiTabChange = useCallback((
    tab: string,
  ) => {
    const validTabs = ["add_leave", "leave_history", "settlement", "leave_settings", "team_leaves"];
    const isViewerAdmin = isAdminRole(profile);
    const fallbackTab = isViewerAdmin ? "settlement" : "leave_history";
    const resolvedTab = validTabs.includes(tab) ? (tab as any) : fallbackTab;
    setActiveChutiTab(resolvedTab);
    sessionStorage.setItem("adminActiveTab", resolvedTab);
    saveNavigationContext(sessionUserId, {
      mainTab: "chuti",
      subtab: resolvedTab,
    });
  }, [profile, sessionUserId]);

  const handleGlobalNavigate = useCallback((targetTab: string, targetSubtab?: string) => {
    if (targetTab === "quotes") {
      if (canAccessModule(profile, null, "quotes")) {
        setActiveTab("quotes");
        localStorage.setItem("last_active_dashboard", "quotes");
        if (targetSubtab) {
          handleQuotesTabChange(targetSubtab as any);
        } else {
          saveNavigationContext(sessionUserId, { mainTab: "quotes", subtab: activeQuotesTab });
        }
      }
    } else if (targetTab === "chuti") {
      if (canAccessModule(profile, null, "leave")) {
        setActiveTab("chuti");
        localStorage.setItem("last_active_dashboard", "chuti");
        if (targetSubtab) {
          handleChutiTabChange(targetSubtab as any);
        } else {
          saveNavigationContext(sessionUserId, { mainTab: "chuti", subtab: activeChutiTab });
        }
      }
    } else if (targetTab === "user_management") {
      if (canAccessModule(profile, null, "user_management")) {
        setActiveTab("profile_settings");
        localStorage.setItem("settings_active_subtab", "user_management");
        localStorage.setItem("last_active_dashboard", "profile_settings");
        emit("settings-subtab-change", { subtab: "user_management" });
        saveNavigationContext(sessionUserId, { mainTab: "profile_settings", subtab: "user_management" });
      }
    } else if (targetTab === "todo") {
      if (canAccessModule(profile, null, "todo")) {
        setActiveTab("todo");
        localStorage.setItem("last_active_dashboard", "todo");
        saveNavigationContext(sessionUserId, { mainTab: "todo" });
      }
    } else if (targetTab === "kpi") {
      if (canAccessModule(profile, null, "kpi")) {
        setActiveTab("kpi");
        localStorage.setItem("last_active_dashboard", "kpi");
        saveNavigationContext(sessionUserId, { mainTab: "kpi" });
      }
    } else if (targetTab === "profile_settings") {
      setActiveTab("profile_settings");
      localStorage.setItem("last_active_dashboard", "profile_settings");
      if (targetSubtab) {
        localStorage.setItem("settings_active_subtab", targetSubtab);
        emit("settings-subtab-change", { subtab: targetSubtab });
        saveNavigationContext(sessionUserId, { mainTab: "profile_settings", subtab: targetSubtab });
      } else {
        saveNavigationContext(sessionUserId, { mainTab: "profile_settings" });
      }
    } else if (
      targetTab === "leaderboard" ||
      targetTab === "reports" ||
      targetTab === "all_report" ||
      targetTab === "my_report"
    ) {
      if (canAccessModule(profile, null, targetTab === "reports" ? "leaderboard" : targetTab)) {
        setActiveTab(targetTab as any);
        localStorage.setItem("last_active_dashboard", targetTab);
        localStorage.setItem("last_active_reports_subtab", targetTab);
        saveNavigationContext(sessionUserId, { mainTab: targetTab });
      }
    }
  }, [profile, handleQuotesTabChange, handleChutiTabChange, emit, activeQuotesTab, activeChutiTab, sessionUserId]);

  const [isUserManagementFullView, setIsUserManagementFullView] =
    useState(false);
  // R1/R2: single shared profiles list from ProfilesContext (was local state)
  const { profilesList } = useProfiles();
  // Realtime UPDATE payloads only carry the primary key in `old` (tables use
  // default REPLICA IDENTITY), so field-change checks must compare against the
  // locally cached previous row instead of payload.old.
  const profilesListRef = useRef<Profile[]>([]);
  useEffect(() => {
    profilesListRef.current = profilesList;
  }, [profilesList]);
  const [isMobileDrawerOpen, setIsMobileDrawerOpen] = useState(false);
  const [isNative, setIsNative] = useState(false);
  const [pullDistance, setPullDistance] = useState(0);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [isExitModalOpen, setIsExitModalOpen] = useState(false);

  const isMobileDrawerOpenRef = useRef(isMobileDrawerOpen);
  useEffect(() => {
    isMobileDrawerOpenRef.current = isMobileDrawerOpen;
  }, [isMobileDrawerOpen]);

  const pullStartYRef = useRef(0);
  const isPullingRef = useRef(false);
  const pullDistanceRef = useRef(0);
  const isRefreshingRef = useRef(false);
  const refreshTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Swipe to Refresh gesture for native app
  useEffect(() => {
    if (!isNativeApp()) return;

    const handleTouchStart = (e: TouchEvent) => {
      if (window.scrollY === 0 && !isRefreshingRef.current && e.touches.length > 0) {
        pullStartYRef.current = e.touches[0].pageY;
        isPullingRef.current = true;
      }
    };

    const handleTouchMove = (e: TouchEvent) => {
      if (!isPullingRef.current || e.touches.length === 0) return;
      const currentY = e.touches[0].pageY;
      const diff = currentY - pullStartYRef.current;

      if (diff > 0) {
        // Apply resistance
        const dist = Math.min(100, diff * 0.4);
        pullDistanceRef.current = dist;
        setPullDistance(dist);
      } else if (pullDistanceRef.current !== 0) {
        pullDistanceRef.current = 0;
        setPullDistance(0);
      }
    };

    const handleTouchEnd = () => {
      if (!isPullingRef.current) return;
      isPullingRef.current = false;

      if (pullDistanceRef.current >= 60) {
        isRefreshingRef.current = true;
        setIsRefreshing(true);
        pullDistanceRef.current = 50;
        setPullDistance(50);
        refreshTimeoutRef.current = setTimeout(() => {
          window.location.reload();
        }, 300);
      } else {
        pullDistanceRef.current = 0;
        setPullDistance(0);
      }
    };

    window.addEventListener("touchstart", handleTouchStart, { passive: true });
    window.addEventListener("touchmove", handleTouchMove, { passive: true });
    window.addEventListener("touchend", handleTouchEnd);

    return () => {
      window.removeEventListener("touchstart", handleTouchStart);
      window.removeEventListener("touchmove", handleTouchMove);
      window.removeEventListener("touchend", handleTouchEnd);
      if (refreshTimeoutRef.current) {
        clearTimeout(refreshTimeoutRef.current);
        refreshTimeoutRef.current = null;
      }
    };
  }, []);

  // Capacitor Back Button exit app confirmation dialog (Android/iOS only)
  useEffect(() => {
    if (!isMobileApp()) return;

    let active = true;
    let removeBackListener: (() => Promise<void>) | null = null;

    import("@capacitor/app")
      .then(async ({ App }) => {
        const listener = await App.addListener("backButton", () => {
          if (isMobileDrawerOpenRef.current) {
            setIsMobileDrawerOpen(false);
          } else {
            setIsExitModalOpen(true);
          }
        });
        if (!active) {
          await listener.remove();
        } else {
          removeBackListener = () => listener.remove();
        }
      })
      .catch(() => {});

    return () => {
      active = false;
      void removeBackListener?.();
    };
  }, []);

  const handleExitApp = async () => {
    try {
      const { App } = await import("@capacitor/app");
      await App.exitApp();
    } catch (e) {
      console.error("Failed to exit app:", e);
      setIsExitModalOpen(false);
    }
  };

  useEffect(() => {
    setIsNative(isNativeApp());
  }, []);

  useEffect(() => {
    if (typeof window !== "undefined") {
      const handleKeyDown = (e: KeyboardEvent) => {
        if ((e.key === "r" && (e.metaKey || e.ctrlKey)) || e.key === "F5") {
          e.preventDefault();
          window.location.reload();
        } else if (e.key === "Escape") {
          setIsMobileDrawerOpen(false);
        }
      };
      window.addEventListener("keydown", handleKeyDown);

      return () => {
        window.removeEventListener("keydown", handleKeyDown);
      };
    }
  }, []);

  const [topPerformerBadges, setTopPerformerBadges] = useState<
    Record<string, any>
  >({});

  useEffect(() => {
    const loadedBadges: Record<string, any> = {};
    profilesList.forEach((p) => {
      if (p.global_settings?.top_performer_badge) {
        loadedBadges[p.id] = p.global_settings.top_performer_badge;
      }
    });
    setTopPerformerBadges(loadedBadges);
  }, [profilesList]);

  const [chutiOfflineCount, setChutiOfflineCount] = useState(0);

  const [sharedChutiData, setSharedChutiData] = useState<{
    userRecords: any[];
    holidayResponses: any[];
    initialFetchDone: boolean;
  }>({
    userRecords: [],
    holidayResponses: [],
    initialFetchDone: false,
  });

  const handleChutiDataReady = useCallback(
    (data: {
      userRecords: any[];
      holidayResponses: any[];
      initialFetchDone?: boolean;
    }) => {
      setSharedChutiData({
        userRecords: data.userRecords,
        holidayResponses: data.holidayResponses,
        initialFetchDone: !!data.initialFetchDone,
      });
    },
    [],
  );

  const {
    unreadCount: globalUnreadCount,
    notificationsList: globalNotificationsList,
    showNotificationsModal,
    setShowNotificationsModal,
    handleDismissNotification,
    handleDismissAllNotifications,
    approvalsCount: globalApprovalsCount,
    isInitialNotifFetchDone,
  } = useGlobalNotifications(
    sessionUser,
    profile,
    profilesList,
    sharedChutiData.userRecords,
    sharedChutiData.holidayResponses,
    sharedChutiData.initialFetchDone,
    isProfileFresh,
  );

  useAppEvent('chuti-offline-count-change', (payload) => {
    setChutiOfflineCount(typeof payload === 'number' ? payload : (payload?.count ?? 0));
  }, []);

  useAppEvent('chuti-tab-change', (payload: any) => {
    const tab = payload?.tab || payload?.subtab || (typeof payload === 'string' ? payload : undefined);
    if (tab) {
      handleChutiTabChange(tab);
    }
  }, [handleChutiTabChange]);

  useAppEvent('open-user-notifications-modal', () => {
    setShowNotificationsModal(true);
  }, [setShowNotificationsModal]);

  useEffect(() => {
    if (
      activeTab !== "chuti" ||
      (activeChutiTab !== "leave_history" &&
        activeChutiTab !== "settlement" &&
        activeChutiTab !== "team_leaves")
    )
      return;

    const handleKeyDown = (e: KeyboardEvent) => {
      const activeEl = document.activeElement;
      if (activeEl) {
        const tag = activeEl.tagName.toUpperCase();
        if (
          tag === "INPUT" ||
          tag === "TEXTAREA" ||
          activeEl.hasAttribute("contenteditable")
        ) {
          return;
        }
      }

      if (e.key === "Backspace") {
        e.preventDefault();
        handleChutiTabChange("add_leave");
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [activeTab, activeChutiTab, handleChutiTabChange]);

  useEffect(() => {
    if (
      activeTab &&
      activeTab !== "kpi" &&
      activeTab !== "profile_settings" &&
      activeTab !== "leaderboard" &&
      activeTab !== "reports"
    ) {
      setPreviousTab(activeTab);
      prevTabRef.current = activeTab;
    }
  }, [activeTab]);

  useEffect(() => {
    if (activeTab !== "kpi") return;

    const handleKeyDown = (e: KeyboardEvent) => {
      const activeEl = document.activeElement;
      if (activeEl) {
        const tag = activeEl.tagName.toUpperCase();
        if (
          tag === "INPUT" ||
          tag === "TEXTAREA" ||
          activeEl.hasAttribute("contenteditable")
        ) {
          return;
        }
      }

      if (e.key === "Backspace") {
        e.preventDefault();
        setActiveTab(previousTab as any);
        localStorage.setItem("last_active_dashboard", previousTab);
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [activeTab, previousTab]);

  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState(() => {
    if (typeof window !== "undefined") {
      return localStorage.getItem("sidebar_collapsed") === "true";
    }
    return false;
  });
  const [theme, setTheme] = useState<"dark" | "light">(() => {
    if (typeof window !== "undefined") {
      return (localStorage.getItem("theme") as "dark" | "light") || "dark";
    }
    return "dark";
  });

  useEffect(() => {
    if (typeof window !== "undefined") {
      if (theme === "light") {
        document.documentElement.classList.remove("dark");
      } else {
        document.documentElement.classList.add("dark");
      }
      emit('theme-change', { theme: theme as 'dark' | 'light' });

      if (isMobileApp()) {
        Promise.all([
          StatusBar.setOverlaysWebView({ overlay: false }),
          StatusBar.setBackgroundColor({
            color: theme === "dark" ? "#0f172a" : "#ffffff",
          }),
          StatusBar.setStyle({
            style: theme === "dark" ? Style.Dark : Style.Light,
          }),
        ]).catch((e) => {
          console.error("Capacitor StatusBar dynamic theme sync failed:", e);
        });
      }
    }
  }, [theme, emit]);

  const handleSidebarToggle = () => {
    setIsSidebarCollapsed((prev) => {
      const next = !prev;
      localStorage.setItem("sidebar_collapsed", String(next));
      return next;
    });
  };

  const handleThemeToggle = () => {
    setTheme((prev) => {
      const next = prev === "dark" ? "light" : "dark";
      localStorage.setItem("theme", next);
      return next;
    });
  };

  useAppEvent('workspace-change', (payload) => {
    if (typeof window !== "undefined") {
      sessionStorage.removeItem("viewingStaffFromUserManagement");
    }
    let targetWorkspace = typeof payload === 'string' ? payload : payload?.target;
    if (!targetWorkspace) return;

    const resolveFallbackTab = () => {
      if (canAccessModule(profile, null, "leave")) return "chuti";
      if (canAccessModule(profile, null, "quotes")) return "quotes";
      if (canAccessModule(profile, null, "todo")) return "todo";
      if (canAccessModule(profile, null, "user_management")) return "profile_settings";
      if (canAccessModule(profile, null, "kpi")) return "kpi";
      return "profile_settings";
    };

    if (targetWorkspace === "chuti" && !canAccessModule(profile, null, "leave")) {
      targetWorkspace = resolveFallbackTab();
    } else if (targetWorkspace === "quotes" && !canAccessModule(profile, null, "quotes")) {
      targetWorkspace = resolveFallbackTab();
    } else if (targetWorkspace === "user_management") {
      if (canAccessModule(profile, null, "user_management")) {
        targetWorkspace = "profile_settings";
        localStorage.setItem("settings_active_subtab", "user_management");
        localStorage.setItem("last_active_dashboard", "profile_settings");
        emit("settings-subtab-change", { subtab: "user_management" });
      } else {
        targetWorkspace = resolveFallbackTab();
      }
    } else if (targetWorkspace === "todo" && !canAccessModule(profile, null, "todo")) {
      targetWorkspace = resolveFallbackTab();
    } else if (targetWorkspace === "my_report") {
      if (!hasQuotesWorkspace || !canAccessModule(profile, null, "my_report")) {
        targetWorkspace = canAccessModule(profile, null, "kpi") ? "kpi" : resolveFallbackTab();
      }
    } else if (targetWorkspace === "leaderboard" || targetWorkspace === "all_report") {
      if (!canAccessModule(profile, null, targetWorkspace)) {
        targetWorkspace = canAccessModule(profile, null, "kpi") ? "kpi" : resolveFallbackTab();
      }
    } else if (targetWorkspace === "reports") {
      if (!canAccessModule(profile, null, "leaderboard") && !canAccessModule(profile, null, "all_report")) {
        targetWorkspace = canAccessModule(profile, null, "kpi") ? "kpi" : resolveFallbackTab();
      }
    } else if (
      targetWorkspace !== "chuti" &&
      targetWorkspace !== "quotes" &&
      targetWorkspace !== "user_management" &&
      targetWorkspace !== "todo" &&
      targetWorkspace !== "kpi" &&
      targetWorkspace !== "profile_settings"
    ) {
      if (!canAccessModule(profile, null, targetWorkspace)) {
        targetWorkspace = resolveFallbackTab();
      }
    }

    if (targetWorkspace === "leaderboard" || targetWorkspace === "kpi" || targetWorkspace === "my_report" || targetWorkspace === "all_report") {
      localStorage.setItem("last_active_reports_subtab", targetWorkspace);
    }

    setActiveTab(targetWorkspace as typeof activeTab);
    localStorage.setItem("last_active_dashboard", targetWorkspace);
    saveNavigationContext(sessionUserId, {
      mainTab: targetWorkspace,
      subtab:
        targetWorkspace === "quotes"
          ? activeQuotesTab
          : targetWorkspace === "chuti"
            ? activeChutiTab
            : undefined,
    });
  }, [profile, hasQuotesWorkspace, emit, activeQuotesTab, activeChutiTab, sessionUserId]);

  useAppEvent('profile-updated', (payload) => {
    const updated = payload as Partial<Profile> | null | undefined;
    if (updated && updated.id && sessionUser?.id && updated.id === sessionUser.id) {
      const updatedProfile = mapProfilePasswordResetStatus(
        updated as Profile,
      ) as unknown as Profile;
      setProfile(updatedProfile);
      localStorage.setItem(
        `cached_profile_${sessionUser.id}`,
        JSON.stringify(updatedProfile),
      );
    }
  }, [sessionUser?.id, setProfile]);

  const canAccessLeaderboard = !profile || canAccessModule(profile, null, "leaderboard");
  const fetchAndCacheGlobalRankings = useCallback(async () => {
    if (!canAccessLeaderboard) return;
    try {
      const todayStr = getBusinessTodayDateKey();
      const timeZone = BUSINESS_TIMEZONE;
      const currentYear = getBusinessYear();
      const currentMonth = getBusinessMonth();

      const { data, error } = await supabase.rpc('get_leaderboard_data', {
        p_year: currentYear,
        p_month: currentMonth,
        p_period: 'monthly',
        p_today: todayStr,
        p_tz: timeZone,
      });

      if (error) throw error;

      const newRanks: Record<string, number> = {};
      (data || []).forEach((row: any) => {
        newRanks[row.user_id] = row.rank;
      });

      updateGlobalRankCacheDirect(newRanks);
    } catch (err) {
      console.error('Error fetching global rankings for navbar:', err);
    }
  }, [canAccessLeaderboard]);

  // Throttle rank-cache RPC calls — realtime records/profiles events can burst,
  // and each unthrottled event previously fired a full get_leaderboard_data RPC
  // on every connected client. Trailing timeout keeps ranks eventually fresh.
  const RANKINGS_THROTTLE_MS = 30000;
  const lastRankingsFetchRef = useRef<number>(0);
  const pendingRankingsFetchRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const throttledFetchGlobalRankings = useCallback(() => {
    const now = Date.now();
    const elapsed = now - lastRankingsFetchRef.current;
    if (elapsed < RANKINGS_THROTTLE_MS) {
      if (!pendingRankingsFetchRef.current) {
        pendingRankingsFetchRef.current = setTimeout(() => {
          pendingRankingsFetchRef.current = null;
          lastRankingsFetchRef.current = Date.now();
          fetchAndCacheGlobalRankings();
        }, RANKINGS_THROTTLE_MS - elapsed);
      }
      return;
    }
    lastRankingsFetchRef.current = now;
    fetchAndCacheGlobalRankings();
  }, [fetchAndCacheGlobalRankings]);

  // Cleanup pending rankings refetch on unmount
  useEffect(() => {
    return () => {
      if (pendingRankingsFetchRef.current) clearTimeout(pendingRankingsFetchRef.current);
    };
  }, []);

  // Fetch rankings on mount (first call passes through the throttle and stamps it)
  useEffect(() => {
    throttledFetchGlobalRankings();
  }, [throttledFetchGlobalRankings]);

  // Register realtime handler for records to update rankings live
  useRealtimeHandler(
    "records",
    useCallback(() => {
      throttledFetchGlobalRankings();
    }, [throttledFetchGlobalRankings])
  );

  // Register realtime handler inside AppPortalInner under RealtimeProvider.
  // NOTE: the shared profilesList patch is handled by ProfilesProvider — this
  // handler only keeps the logged-in user's own profile and ranks current.
  useRealtimeHandler(
    "profiles",
    useCallback(
      (payload) => {
        if (payload.eventType === "UPDATE") {
          if (payload.new.id === sessionUser.id) {
            const updatedProfile = mapProfilePasswordResetStatus(
              payload.new,
            ) as unknown as Profile;
            setProfile(updatedProfile);
            localStorage.setItem(
              `cached_profile_${sessionUser.id}`,
              JSON.stringify(updatedProfile),
            );
          }
          // Update ranks only when a rank-relevant field actually changed.
          // Skips noise like global_settings session heartbeats, which previously
          // fired a full leaderboard RPC on every profile update.
          // NOTE: payload.old only contains the primary key (default REPLICA
          // IDENTITY), so compare against the cached previous row instead.
          const newRow = payload.new as Partial<Profile>;
          const prevRow = profilesListRef.current.find(
            (p) => p.id === newRow.id,
          );
          const rankFields: (keyof Profile)[] = [
            "username",
            "full_name",
            "role",
            "has_quotes_access",
          ];
          const hasRankChange =
            !prevRow ||
            rankFields.some((field) => prevRow[field] !== newRow[field]);
          if (hasRankChange) {
            throttledFetchGlobalRankings();
          }
        }
      },
      [sessionUser.id, setProfile, throttledFetchGlobalRankings],
    ),
  );

  const sidebarActiveSection =
    typeof window !== "undefined" &&
    sessionStorage.getItem("viewingStaffFromUserManagement") === "true"
      ? "user_management"
      : activeTab === "user_management"
        ? "user_management"
        : activeTab === "todo"
          ? "todo"
          : activeTab === "leaderboard" || activeTab === "reports" || activeTab === "my_report" || activeTab === "all_report"
            ? "leaderboard"
            : activeTab === "quotes"
                ? "quotes"
                : activeTab === "kpi"
                  ? "kpi"
                  : activeTab === "profile_settings"
                    ? "profile_settings"
                    : "chuti";

  return (
    <AppLayout>
      {/* Glow background blobs */}
      <div className="absolute top-[-20%] right-[-20%] w-[50%] h-[50%] rounded-full bg-blue-900/10 blur-[120px] pointer-events-none" />
      <div className="absolute bottom-[-20%] left-[-20%] w-[50%] h-[50%] rounded-full bg-violet-900/10 blur-[120px] pointer-events-none" />

      {/* Shared Unified Navbar */}
      <Navbar
        profile={profile}
        theme={theme}
        onThemeToggle={handleThemeToggle}
        onLogout={handleLogout}
        badges={topPerformerBadges}
        onMenuToggle={() => setIsMobileDrawerOpen(true)}
        onNotificationClick={() => {
          if (isAdminRole(profile)) {
            const mode =
              sessionStorage.getItem("adminNotificationMode") || "user";
            if (mode === "admin") {
              emit('open-admin-approvals-modal');
            } else {
              setShowNotificationsModal(true);
            }
          } else if (profile?.role === "supervisor") {
            const mode =
              sessionStorage.getItem("supervisorNotificationMode") || "user";
            if (mode === "supervisor") {
              emit('open-supervisor-approvals-modal');
            } else {
              setShowNotificationsModal(true);
            }
          } else {
            setShowNotificationsModal(true);
          }
        }}
        onManualSync={() =>
          emit('trigger-manual-sync')
        }
        notificationCount={globalUnreadCount}
        offlineCount={activeTab === "chuti" ? chutiOfflineCount : 0}
      />

      {/* Portal Target for Modals */}
      <div id="root-modals-portal" className="relative z-50" />

      {/* Global Unified Notifications Modal */}
      {sessionUser && profile && (
        <UserNotificationsModal
          showUserNotificationsModal={showNotificationsModal}
          setShowUserNotificationsModal={setShowNotificationsModal}
          userNotificationsList={globalNotificationsList}
          profile={profile}
          onDismiss={handleDismissNotification}
          onDismissAll={handleDismissAllNotifications}
          approvalsCount={globalApprovalsCount}
          onRevisionClick={(record) => {
            emit('open-revision-modal', { recordId: record as any });
          }}
          onApproveChutiRequest={(id, approve) => {
            emit('approve-chuti-request', { id, approve });
          }}
          onApproveReserveAdjustment={(record, approve) => {
            emit('approve-reserve-adjustment', { record, approve });
          }}
          onApproveProfileChangeRequest={(id, approve) => {
            emit('approve-profile-change', { id, approve });
          }}
          onApprovePasswordResetRequest={(id, approve) => {
            emit('approve-password-reset', { id, approve });
          }}
          onSupervisorApproveChuti={(id, approve) => {
            emit('supervisor-approve-chuti', { id, approve });
          }}
          onSwitchToAdminPanel={() => {
            sessionStorage.setItem("adminNotificationMode", "admin");
            setShowNotificationsModal(false);
            emit('open-admin-approvals-modal');
          }}
          onSwitchToSupervisorPanel={() => {
            sessionStorage.setItem("supervisorNotificationMode", "supervisor");
            setShowNotificationsModal(false);
            emit('open-supervisor-approvals-modal');
          }}
        />
      )}

      {/* Mobile Sidebar Navigation Drawer Backdrop */}
      <div
        className={`fixed inset-0 z-40 bg-black/60 backdrop-blur-sm transition-opacity duration-300 md:hidden ${
          isMobileDrawerOpen
            ? "opacity-100 pointer-events-auto"
            : "opacity-0 pointer-events-none"
        }`}
        onClick={() => setIsMobileDrawerOpen(false)}
      />

      {/* Mobile Sidebar Navigation Drawer Container */}
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Navigation Menu"
        className={`fixed inset-y-0 left-0 z-50 w-72 bg-theme-page-bg border-r border-theme-border-input/50 px-4 pb-4 pt-3 shadow-2xl transition-transform duration-300 ease-out flex flex-col md:hidden ${
          isMobileDrawerOpen ? "translate-x-0" : "-translate-x-full"
        }`}
      >
        <SafeAreaTop />
        <div className="flex justify-between items-center mb-4 pb-2 border-b border-theme-border-input/30 shrink-0">
          <div className="flex items-center gap-3">
            <span className="text-sm font-bold tracking-wider text-theme-text-primary">
              QC Manager
            </span>
            {/* Quick Toggle Actions next to Title */}
            <div className="flex items-center gap-1.5">
              {/* Theme Toggle Icon Only */}
              <button
                onClick={handleThemeToggle}
                type="button"
                className="p-1.5 bg-theme-card-bg border border-theme-border-input hover:bg-theme-border-input text-theme-text-secondary hover:text-theme-text-primary rounded-lg transition-all flex items-center justify-center cursor-pointer"
                title={
                  theme === "dark"
                    ? "Switch to Light Mode"
                    : "Switch to Dark Mode"
                }
              >
                {theme === "dark" ? (
                  <Sun className="h-4 w-4 text-purple-500" />
                ) : (
                  <Moon className="h-4 w-4 text-indigo-400" />
                )}
              </button>

              {/* Notification Bell Icon Only */}
              {profile && (
                <button
                  onClick={() => {
                    setIsMobileDrawerOpen(false);
                    if (isAdminRole(profile)) {
                      const mode =
                        sessionStorage.getItem("adminNotificationMode") ||
                        "user";
                      if (mode === "admin") {
                        emit('open-admin-approvals-modal');
                      } else {
                        setShowNotificationsModal(true);
                      }
                    } else if (profile.role === "supervisor") {
                      const mode =
                        sessionStorage.getItem("supervisorNotificationMode") ||
                        "user";
                      if (mode === "supervisor") {
                        emit('open-supervisor-approvals-modal');
                      } else {
                        setShowNotificationsModal(true);
                      }
                    } else {
                      setShowNotificationsModal(true);
                    }
                  }}
                  type="button"
                  className="relative p-1.5 bg-theme-card-bg border border-theme-border-input hover:bg-theme-border-input text-theme-text-secondary hover:text-theme-text-primary rounded-lg transition-all flex items-center justify-center cursor-pointer"
                  title="Notifications"
                >
                  <Bell className="h-4 w-4 text-theme-text-secondary" />
                  {globalUnreadCount > 0 && (
                    <span className="absolute top-[-3px] right-[-3px] flex h-3.5 min-w-[14px] px-0.5 items-center justify-center rounded-full bg-red-500 animate-pulse">
                      <span className="text-[8px] font-sans font-bold text-white leading-none">
                        {globalUnreadCount}
                      </span>
                    </span>
                  )}
                </button>
              )}
            </div>
          </div>
          <button
            type="button"
            onClick={() => setIsMobileDrawerOpen(false)}
            aria-label="Close menu"
            className="p-1.5 rounded-lg border border-theme-border-input/80 bg-theme-card-bg text-theme-text-secondary hover:text-theme-text-primary hover:bg-theme-border-active transition-all cursor-pointer"
          >
            <span className="text-lg font-bold leading-none">&times;</span>
          </button>
        </div>
        <div className="flex-1 overflow-y-auto custom-scrollbar pr-1 flex flex-col justify-between">
          <div className="flex-1">
            <UnifiedSidebar
              activeSection={sidebarActiveSection}
              profile={profile}
              activeQuotesTab={activeQuotesTab}
              onQuotesTabChange={handleQuotesTabChange}
              activeChutiTab={activeChutiTab}
              onChutiTabChange={handleChutiTabChange}
              isSidebarCollapsed={false}
              onSidebarToggle={() => {}}
              hideCollapseButton={true}
              onNavItemClick={() => setIsMobileDrawerOpen(false)}
            />
          </div>

          {/* Quick Actions & Settings Section */}
          <div className="border-t border-theme-border-input/30 pt-4 mt-6 flex flex-col gap-3.5 shrink-0">
            {profile && (
              <div className="grid grid-cols-2 gap-2">
                <div className="bg-theme-card-bg/60 border border-theme-border-input/80 rounded-xl p-2.5 text-left shadow-sm flex flex-col gap-1">
                  <span className="text-[10px] uppercase font-bold tracking-wider text-theme-text-muted flex items-center gap-1">
                    <Clock className="h-3 w-3 text-blue-400" /> Hours
                  </span>
                  <strong className="text-xs text-theme-text-primary">
                    {formatWorkingHours(profile.working_hours || 9.5)}
                  </strong>
                </div>
                <div className="bg-theme-card-bg/60 border border-theme-border-input/80 rounded-xl p-2.5 text-left shadow-sm flex flex-col gap-1">
                  <span className="text-[10px] uppercase font-bold tracking-wider text-theme-text-muted flex items-center gap-1">
                    <Coffee className="h-3 w-3 text-purple-400" /> Break
                  </span>
                  <strong className="text-xs text-theme-text-primary">
                    {profile.break_time || 0} Mins
                  </strong>
                </div>
              </div>
            )}

            {/* Offline Sync Option inside Drawer */}
            {chutiOfflineCount > 0 && (
              <button
                onClick={() => {
                  emit('trigger-manual-sync');
                }}
                className="w-full flex items-center justify-between px-3.5 py-2.5 bg-purple-600 hover:bg-purple-500 text-white rounded-xl cursor-pointer transition-all shadow-lg shadow-purple-900/20 border border-purple-700"
              >
                <span className="text-xs font-semibold">Offline Items</span>
                <div className="flex items-center gap-1.5">
                  <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                  <span className="text-xs font-bold">{chutiOfflineCount}</span>
                </div>
              </button>
            )}

            {/* Download Desktop App (Only for Web Browser) */}
            {!isNative && (
              <div className="w-full flex justify-center py-2">
                <SmartDownloadButton />
              </div>
            )}

            {/* Logout button */}
            <button
              onClick={() => {
                setIsMobileDrawerOpen(false);
                handleLogout();
              }}
              className="w-full flex items-center justify-between px-3.5 py-2.5 bg-red-950/20 border border-red-900/50 hover:bg-red-950/40 text-red-400 hover:text-red-300 rounded-xl cursor-pointer transition-all"
            >
              <span className="text-xs font-semibold">Logout</span>
              <LogOut className="h-4.5 w-4.5" />
            </button>
          </div>
        </div>
      </div>

      {/* Main container with Sidebar and Section */}
      <main className="w-full z-10 flex-1 flex flex-col md:flex-row overflow-hidden min-h-0 print:block print:overflow-visible print:h-auto">
        <div className="shrink-0 hidden md:block h-full overflow-y-auto z-20 w-auto opacity-100 print:hidden">
          <UnifiedSidebar
            activeSection={sidebarActiveSection}
            profile={profile}
            activeQuotesTab={activeQuotesTab}
            onQuotesTabChange={handleQuotesTabChange}
            activeChutiTab={activeChutiTab}
            onChutiTabChange={handleChutiTabChange}
            isSidebarCollapsed={isSidebarCollapsed}
            onSidebarToggle={handleSidebarToggle}
          />
        </div>

        <section className="flex-1 min-w-0 w-full bg-theme-card-bg/20 backdrop-blur-xs p-4 sm:p-6 md:p-8 h-full overflow-y-auto custom-scrollbar rounded-none border-none print:h-auto print:overflow-visible print:p-0 print:bg-transparent">
          <WorkspaceSubNav
            activeTab={activeTab}
            activeChutiTab={activeChutiTab}
            onChutiTabChange={handleChutiTabChange}
            activeQuotesTab={activeQuotesTab}
            onQuotesTabChange={handleQuotesTabChange}
            profile={profile}
            isCreatingNewUser={isUserManagementFullView}
            onCreatingNewUserChange={setIsUserManagementFullView}
          />
          <Suspense
            fallback={
              <div className="w-full">
                {activeTab === "chuti" ? (
                  activeChutiTab === "leave_history" ? null : (
                    <SkeletonLoader
                      variant={
                        activeChutiTab === "add_leave"
                          ? "chuti-form"
                          : activeChutiTab === "settlement"
                            ? "settlements-table"
                            : activeChutiTab === "leave_settings"
                              ? "leave-settings"
                              : activeChutiTab === "team_leaves"
                                ? "leaves-table"
                                : "leaves-table"
                      }
                    />
                  )
                ) : activeTab === "quotes" ? (
                  <QuotesSkeletonLoader
                    type={
                      activeQuotesTab === "entry"
                        ? "form"
                        : activeQuotesTab === "causality"
                          ? "causality"
                          : activeQuotesTab === "monthly" || activeQuotesTab === "sale_summary"
                            ? "table"
                            : activeQuotesTab === "rules"
                              ? "rules"
                            : activeQuotesTab === "leaderboard"
                              ? "leaderboard"
                                : activeQuotesTab === "login_codes"
                                  ? "login_codes"
                                  : activeQuotesTab === "copy_helper"
                                    ? "copy_helper"
                                    : activeQuotesTab === "save_file"
                                      ? "save_file"
                                      : "generic"
                    }
                  />
                ) : activeTab === "user_management" ? (
                  <SkeletonLoader variant="staff-table" rows={8} />
                ) : activeTab === "todo" ? (
                  <SkeletonLoader variant="todo" />
                ) : activeTab === "leaderboard" ? (
                  <SkeletonLoader variant="leaderboard" />
                ) : activeTab === "reports" || activeTab === "my_report" || activeTab === "all_report" ? (
                  <SkeletonLoader variant="reports-dashboard" />
                ) : activeTab === "kpi" ? (
                  <SkeletonLoader variant="kpi" />
                ) : activeTab === "profile_settings" ? (
                  <SkeletonLoader variant="profile-settings" />
                ) : (
                  <SkeletonLoader variant="table" />
                )}
              </div>
            }
          >
            {/* QuotesDashboard: always mounted to prevent duplicate query fetches on tab switches */}
            {(hasQuotesWorkspace || canAccessModule(profile, null, "leaderboard") || canAccessModule(profile, null, "all_report")) && hasMountedQuotes && <div
              className={
                activeTab !== "quotes" &&
                activeTab !== "leaderboard" &&
                activeTab !== "my_report" &&
                activeTab !== "all_report" &&
                activeTab !== "reports"
                  ? "hidden"
                  : undefined
              }
            >
              <QuotesDashboard
                sessionUser={sessionUser}
                profile={profile}
                setProfile={setProfile}
                activeTab={
                  activeTab === "quotes" ? activeQuotesTab : (activeTab as any)
                }
                onTabChange={handleQuotesTabChange}
                onBackToSidebarTab={() => {
                  setActiveTab(previousTab as any);
                  localStorage.setItem("last_active_dashboard", previousTab);
                }}
              />
            </div>}
            {/* ChutiDashboard: always mounted to keep global event listeners (like open-profile-settings) and approval modals active on all tabs */}
            {(hasLeaveWorkspace || isAdminRole(profile) || profile?.role === 'supervisor') && <div className={activeTab !== "chuti" ? "hidden" : undefined}>
              <ChutiDashboard
                sessionUser={sessionUser}
                profile={profile}
                setProfile={setProfile}
                activeChutiTab={activeChutiTab}
                onChutiTabChange={handleChutiTabChange}
                onDataReady={handleChutiDataReady}
              />
            </div>}
            {activeTab === "user_management" && (
              <UserManagement
                sessionUser={sessionUser}
                profile={profile}
                onLogout={handleLogout}
                theme={theme}
                onThemeToggle={handleThemeToggle}
                isSidebarCollapsed={isSidebarCollapsed}
                onSidebarToggle={handleSidebarToggle}
                topPerformerBadges={topPerformerBadges}
                onViewStateChange={setIsUserManagementFullView}
              />
            )}
            {activeTab === "todo" && <TodoPanel profile={profile} />}
            {activeTab === "kpi" && profile && (
              <UserKpiPerformancePanel
                viewingStaff={profile}
                onBack={() => {
                  setActiveTab(previousTab as any);
                  localStorage.setItem("last_active_dashboard", previousTab);
                }}
              />
            )}
            {activeTab === "profile_settings" && profile && (
              <ProfileSettings
                profile={profile}
                setProfile={setProfile}
                sessionUser={sessionUser}
                topPerformerBadges={topPerformerBadges}
                theme={theme}
                onThemeToggle={handleThemeToggle}
                onLogout={handleLogout}
                onBack={() => {
                  setActiveTab(previousTab as any);
                  localStorage.setItem("last_active_dashboard", previousTab);
                }}
              />
            )}
          </Suspense>
        </section>
      </main>


      {/* Pull to Refresh Spinner Overlay */}
      {pullDistance > 0 && (
        <div
          className="fixed top-0 left-0 right-0 z-9999 flex justify-center pointer-events-none transition-all duration-75"
          style={{ transform: `translateY(${pullDistance}px)` }}
        >
          <div className="bg-theme-card-bg border border-theme-border-input p-2.5 rounded-full shadow-2xl flex items-center justify-center">
            <RefreshCw
              className={`w-4 h-4 text-blue-500 ${isRefreshing ? "animate-spin" : ""}`}
            />
          </div>
        </div>
      )}

      {/* Exit App Confirmation Modal */}
      {isExitModalOpen && (
        <div className="fixed inset-0 z-9999 flex items-center justify-center bg-black/60 backdrop-blur-sm animate-in fade-in duration-200">
          <div className="bg-theme-card-bg border border-theme-border-input/70 rounded-2xl max-w-sm w-full mx-4 p-6 shadow-2xl animate-in zoom-in-95 duration-200">
            <h3 className="text-base font-bold text-theme-text-primary">
              Exit Application
            </h3>
            <p className="text-xs text-theme-text-muted mt-2 leading-relaxed">
              Are you sure you want to exit the QC Manager application?
            </p>
            <div className="flex gap-3 mt-6">
              <button
                onClick={() => setIsExitModalOpen(false)}
                className="flex-1 py-2.5 px-4 bg-theme-border-input hover:bg-theme-border-active text-theme-text-primary text-xs font-semibold rounded-xl transition-all cursor-pointer border border-theme-border-input"
              >
                Cancel
              </button>
              <button
                onClick={handleExitApp}
                className="flex-1 py-2.5 px-4 bg-linear-to-r from-blue-600 to-indigo-600 hover:from-blue-500 hover:to-indigo-500 text-white text-xs font-semibold rounded-xl transition-all cursor-pointer shadow-lg shadow-blue-500/20"
              >
                Exit
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Global Universal Search Palette */}
      <GlobalSearchModal
        sessionUser={sessionUser}
        profile={profile}
        onNavigateTab={handleGlobalNavigate}
      />

      {/* Keyboard Shortcuts Reference Dialog */}
      <KeyboardShortcutsModal />

      {/* Universal Entity Context Drawer */}
      <EntityDrawer
        viewerProfile={profile}
        onNavigateTab={handleGlobalNavigate}
      />
    </AppLayout>
  );
}
