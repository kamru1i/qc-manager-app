import { useMemo, useCallback } from 'react';
import { User as SupabaseUser } from '@supabase/supabase-js';
import { Profile, ChutiRecordWithProfile, BulkRepresentative, LeaveSettlement } from '@/types';
import { ChutiRecord } from '@/utils/offlineSync';
import { formatDate, calculateStats, parseHolidayItem, GlobalSettings, applyLeaveFilters } from '@/utils/dashboardHelpers';
import { isAdminRole } from '@/utils/permissionService';

// Notification item type (shared across the app)
export interface NotificationItem {
  id: string;
  chutiId?: string;
  record?: ChutiRecord;
  profileRecord?: Profile;
  type: string;
  timestamp: string;
  title: string;
  body: string;
  text?: string;
  holidayDate?: string;
  holidayName?: string;
  data?: any;
}

interface UseDerivedStateParams {
  sessionUser: SupabaseUser | null;
  profile: Profile | null;
  userRecords: ChutiRecord[];
  adminRecords: ChutiRecordWithProfile[];
  profilesList: Profile[];
  selectedYear: string;
  filterType: string;
  filterStartDate: string;
  filterEndDate: string;
  viewingStaffId: string | null;
  lastViewedTime: string | null;
  holidayResponses: any[];
  globalSettings: GlobalSettings;
  loading: boolean;
  initialFetchDone: boolean;
  adminActiveTab: 'user' | 'admin';
  dismissedNotificationIds?: Set<string>;
  leaveSettlements: LeaveSettlement[];
}

export function useDerivedState({
  sessionUser,
  profile,
  userRecords,
  adminRecords,
  profilesList,
  selectedYear,
  filterType,
  filterStartDate,
  filterEndDate,
  viewingStaffId,
  lastViewedTime,
  holidayResponses,
  globalSettings,
  loading: _loading,
  initialFetchDone,
  dismissedNotificationIds,
  leaveSettlements,
}: UseDerivedStateParams) {

  // --- Record Filtering ---
  const applyFilters = useCallback(<T extends ChutiRecord>(records: T[]): T[] => {
    return applyLeaveFilters(records, selectedYear, filterType, filterStartDate, filterEndDate);
  }, [selectedYear, filterType, filterStartDate, filterEndDate]);

  const filteredUserRecords = useMemo(() => applyFilters(userRecords), [applyFilters, userRecords]);

  const getFilteredRecordsForUser = useCallback((userId: string) => {
    const baseRecords = (isAdminRole(profile) || (profile?.role === 'supervisor' && userId !== sessionUser?.id)) 
      ? adminRecords.filter(r => r.user_id === userId) 
      : userRecords;
    return applyFilters(baseRecords);
  }, [profile, sessionUser?.id, adminRecords, userRecords, applyFilters]);

  // --- Stats ---
  const userYearlyRecords = useMemo(() => {
    return userRecords.filter(r => selectedYear === 'all' || (r.date && r.date.substring(0, 4) === selectedYear));
  }, [userRecords, selectedYear]);

  const userStats = useMemo(() => calculateStats(userYearlyRecords), [userYearlyRecords]);

  const getUserSummaryStats = useCallback((userId: string) => {
    const userRecs = adminRecords.filter(r => {
      if (r.user_id !== userId) return false;
      if (r.status !== 'approved') return false;
      if (selectedYear !== 'all' && r.date && r.date.substring(0, 4) !== selectedYear) return false;
      if (filterType !== 'all' && r.leave_type !== filterType) return false;
      if (filterStartDate && r.date < filterStartDate) return false;
      if (filterEndDate && r.date > filterEndDate) return false;
      return true;
    });
    const stats = calculateStats(userRecs);
    return {
      full: stats.fullLeaves,
      short: stats.shortHours,
      overtime: stats.overtimeHours
    };
  }, [adminRecords, selectedYear, filterType, filterStartDate, filterEndDate]);

  // --- Pending Request Grouping ---
  const groupPendingRequests = useCallback((requests: ChutiRecordWithProfile[]): BulkRepresentative[] => {
    const grouped: BulkRepresentative[] = [];
    const bulkMap = new Map<string, ChutiRecordWithProfile[]>();

    for (const req of requests) {
      let groupKey = req.bulk_id;
      if (!groupKey) {
        // Create a pseudo bulk group key for identically-shaped requests from the same user
        groupKey = `pseudo-${req.user_id}-${req.leave_type}-${req.status}-${req.adjustment}-${req.reserve_holiday || ''}`;
      }
      
      if (!bulkMap.has(groupKey)) {
        bulkMap.set(groupKey, []);
      }
      bulkMap.get(groupKey)!.push(req);
    }

    bulkMap.forEach((subRequests, groupKey) => {
      subRequests.sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());
      if (subRequests.length === 1 && groupKey.startsWith('pseudo-')) {
        // Just a single standalone request
        grouped.push(subRequests[0]);
      } else {
        const representative = {
          ...subRequests[0],
          id: groupKey.startsWith('pseudo-') ? `pseudobulk-${groupKey}` : `bulk-${groupKey}`,
          is_bulk: true,
          bulk_id: groupKey.startsWith('pseudo-') ? undefined : groupKey,
          all_bulk_dates: subRequests.map(s => s.date),
          all_bulk_ids: subRequests.map(s => s.id),
          all_bulk_records: subRequests,
          formatted_bulk_dates: subRequests.map(s => formatDate(s.date)).join(', '),
        };
        grouped.push(representative);
      }
    });

    return grouped.sort((a, b) => {
      const aTime = new Date(a.created_at || a.date).getTime();
      const bTime = new Date(b.created_at || b.date).getTime();
      return bTime - aTime;
    });
  }, []);

  // --- Pending Request Lists ---
  const pendingProfileRequests = useMemo(() => 
    profilesList.filter(p => p.profile_change_status === 'pending'), 
    [profilesList]
  );

  const pendingPasswordResetRequests = useMemo(() => 
    profilesList.filter(p => p.password_reset_status === 'pending'), 
    [profilesList]
  );

  const pendingReserveRequests = useMemo(() => 
    adminRecords.filter(r => 
      (r.leave_type === 'Overtime' && r.status === 'approved_by_supervisor') ||
      (r.reserve_adjustment_status === 'pending')
    ), 
    [adminRecords]
  );

  const pendingChutiRequests = useMemo(() => 
    adminRecords.filter(r => r.status === 'approved_by_supervisor' && r.leave_type !== 'Overtime'), 
    [adminRecords]
  );

  const pendingRemovalRequests = useMemo(() => 
    adminRecords.filter(r => (r.admin_edit_request as Record<string, unknown>)?.delete_requested === true), 
    [adminRecords]
  );

  const currentUserId = sessionUser?.id;

  const pendingSupervisorRequests = useMemo(() => {
    const delegatedFromSupervisorIds = profilesList.filter(p => p.delegated_supervisor_id === currentUserId).map(p => p.id);

    return adminRecords.filter(r => {
      if (r.status !== 'pending_supervisor') return false;
      if (r.user_id === currentUserId) return false;

      // Restrict to team members supervised by this supervisor, delegated specifically for leave, or via full supervisor delegation
      const targetProfile = profilesList.find(p => p.id === r.user_id);
      const isDelegatedLeaveSupervisor = Boolean(currentUserId && targetProfile?.delegated_leave_supervisor_id === currentUserId);
      const userSupervisorIds = targetProfile?.supervisor_ids || r.profiles?.supervisor_ids || [];
      const isSupervised = isDelegatedLeaveSupervisor ||
                           userSupervisorIds.includes(currentUserId || '') ||
                           userSupervisorIds.some((id: string) => delegatedFromSupervisorIds.includes(id));
      if (!isSupervised) {
        return false;
      }

      if (isDelegatedLeaveSupervisor) {
        return true;
      }

      const meta = r.admin_edit_request && typeof r.admin_edit_request === 'object'
        ? (r.admin_edit_request as { supervisor_ids?: string[] })
        : null;

      if (meta && Array.isArray(meta.supervisor_ids) && meta.supervisor_ids.length > 0) {
        return meta.supervisor_ids.includes(currentUserId || '') ||
               meta.supervisor_ids.some((id: string) => delegatedFromSupervisorIds.includes(id));
      }

      return true;
    });
  }, [adminRecords, currentUserId, profilesList]);

  const groupedSupervisorRequests = useMemo(() => 
    groupPendingRequests(pendingSupervisorRequests as ChutiRecordWithProfile[]), 
    [groupPendingRequests, pendingSupervisorRequests]
  );

  const groupedChutiRequests = useMemo(() => 
    groupPendingRequests(pendingChutiRequests as ChutiRecordWithProfile[]), 
    [groupPendingRequests, pendingChutiRequests]
  );



  // --- User Notifications ---
  const currentSessionTime = useMemo(() => new Date().toISOString(), []);

  const userNotificationsList = useMemo(() => {
    if (!sessionUser || !profile) return [];

    const list: NotificationItem[] = [];

    // Inject active government holiday notifications once initial load is complete
    if (initialFetchDone && profile.eligible_govt_holiday !== false) {
      const activeHolidays = (globalSettings.govt_holidays || []).map((h: any) => parseHolidayItem(h));

      activeHolidays.forEach((holiday: any) => {
        // Look up this user's response to this holiday
        const response = holidayResponses.find(r => r.user_id === profile.id && r.holiday_date === holiday.date);
        
        if (response) {
          // If reserve option is off, show them they will automatically get paid with salary
          if (profile.allow_reserve === false) {
            list.push({
              id: `govt-holiday-choice-${holiday.date}`,
              type: 'govt_holiday_history',
              timestamp: response.updated_at || response.created_at || currentSessionTime,
              title: 'Govt Holiday Payment Notification 💸',
              body: `${holiday.name} (${formatDate(holiday.date)}) government holiday payment will be added to your salary.`
            });
          } else if (response.response === 'paid') {
            // Reserve-enabled users reach "paid" only through an authorized
            // admin conversion, so this is the payment confirmation.
            list.push({
              id: `govt-holiday-admin-update-${holiday.date}`,
              type: 'govt_holiday_history',
              timestamp: response.updated_at || response.created_at || currentSessionTime,
              title: 'Reserve Holiday Converted to Payment 💸',
              body: `Your reserve for ${holiday.name} (${formatDate(holiday.date)}) has been converted to payment by an administrator.`
            });
          } else if (response.response === 'reserve') {
            list.push({
              id: `govt-holiday-reserve-${holiday.date}`,
              type: 'govt_holiday_history',
              timestamp: response.created_at || currentSessionTime,
              title: 'Govt Holiday Reserved 📅',
              body: `The Government Holiday on ${holiday.date} (${holiday.name}) has been reserved for you.`
            });
          }
        } else if (profile.allow_reserve !== false) {
          list.push({
            id: `govt-holiday-reserve-${holiday.date}`,
            type: 'govt_holiday_history',
            timestamp: holiday.created_at || currentSessionTime,
            title: 'Govt Holiday Reserved 📅',
            body: `The Government Holiday on ${holiday.date} (${holiday.name}) has been reserved for you.`
          });
        }
      });
    }

    // For Supervisor: pending staff requests are shown in supervisor panels/tabs, not here.

    userRecords.forEach(r => {
      const hasRequest = r.admin_edit_request && typeof r.admin_edit_request === 'object';
      const editRequestObj = r.admin_edit_request as { notifications?: NotificationItem[] } | null;
      const savedNotifications = hasRequest && editRequestObj && Array.isArray(editRequestObj.notifications)
        ? editRequestObj.notifications
        : [];

      savedNotifications.forEach(n => {
        list.push({
          ...n,
          chutiId: r.id,
          record: r
        });
      });

      if (r.status === 'needs_review') {
        const hasRevisionSaved = savedNotifications.some(n => n.type === 'revision');
        if (!hasRevisionSaved) {
          list.push({
            id: `synth-rev-${r.id}`,
            chutiId: r.id,
            record: r,
            type: 'revision',
            timestamp: r.created_at || currentSessionTime,
            title: 'Leave Revision Request ⚠️',
            body: `Your ${r.leave_type} application has been sent back for revision.`
          });
        }
      }
    });

    // Inject processed settlements as user notifications
    leaveSettlements.forEach((s) => {
      if (s.status === 'processed' && s.user_id === profile.id) {
        const periodLabel = s.period === 'H1' ? 'January-June (H1)' : s.period === 'H2' ? 'July-December (H2)' : 'Instant';
        let bodyText = '';
        if (s.remaining_days < 0) {
          const absDays = Math.abs(s.remaining_days);
          if (s.action_type === 'payment') {
            bodyText = `Your deficit of ${absDays} day(s) for ${s.leave_category} (${periodLabel}) has been settled via salary deduction.`;
          } else if (s.action_type === 'carry_forward') {
            if (s.period === 'H1') {
              bodyText = `Your deficit of ${absDays} day(s) for ${s.leave_category} (${periodLabel}) has been adjusted with H2 Office Leave quota.`;
            } else {
              bodyText = `Your deficit of ${absDays} day(s) for ${s.leave_category} (${periodLabel}) has been adjusted with next year's H1 Office Leave quota.`;
            }
          } else if (s.action_type === 'adjust_leave') {
            bodyText = `Your deficit of ${absDays} day(s) for ${s.leave_category} (${periodLabel}) has been adjusted against holiday/Eid reserves.`;
          }
        } else {
          if (s.action_type === 'split') {
            const parts: string[] = [];
            if (s.carry_forward_days && s.carry_forward_days > 0) parts.push(`${s.carry_forward_days} days carried forward`);
            if (s.payment_days && s.payment_days > 0) parts.push(`${s.payment_days} days paid out`);
            if (s.adjust_leave_days && s.adjust_leave_days > 0) parts.push(`${s.adjust_leave_days} days adjusted against leaves`);
            bodyText = `Your unused leave for ${s.leave_category} (${periodLabel}) has been settled: ${parts.join(', ')}.`;
          } else if (s.action_type === 'carry_forward') {
            bodyText = `Your ${s.remaining_days} days of unused leave for ${s.leave_category} (${periodLabel}) has been carried forward/reserved.`;
          } else if (s.action_type === 'payment') {
            bodyText = `Your ${s.remaining_days} days of unused leave for ${s.leave_category} (${periodLabel}) will be paid out along with your salary.`;
          } else if (s.action_type === 'adjust_leave') {
            bodyText = `Your ${s.remaining_days} days of unused leave for ${s.leave_category} (${periodLabel}) has been adjusted against leaves.`;
          }
        }

        list.push({
          id: `settlement-processed-${s.id}`,
          type: 'settlement_processed',
          timestamp: s.processed_at || currentSessionTime,
          title: 'Leave Settlement Processed 💸',
          body: bodyText
        });
      }
    });

    const filtered = list.filter(n => !dismissedNotificationIds?.has(n.id));
    return filtered.sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());
  }, [
      currentSessionTime,
      sessionUser,
      profile,
      userRecords,
      holidayResponses,
      globalSettings.govt_holidays,
      initialFetchDone,
      profilesList,
      dismissedNotificationIds,
      leaveSettlements
  ]);

  // --- Admin/Supervisor Holiday & Settlement Notifications ---
  const adminHolidayNotifications = useMemo(() => {
    if (!initialFetchDone || !sessionUser || !profile || !isAdminRole(profile)) {
      return [];
    }

    const list: NotificationItem[] = [];

    // 1. Leave Settlement Responses (Govt Holiday Responses notification removed as admin manages payments directly)

    // 2. Leave Settlement Responses
    leaveSettlements.forEach((s: any) => {
      if (s.status === 'responded') {
        const staff = profilesList.find(p => p.id === s.user_id);
        const staffName = staff?.full_name || 'Staff';
        const staffCode = staff?.username?.toUpperCase() || 'N/A';
        const periodLabel = `${s.year} ${s.period}`;
        
        let choiceText = '';
        if (s.action_type === 'split') {
          const parts: string[] = [];
          if (s.carry_forward_days && s.carry_forward_days > 0) parts.push(`${s.carry_forward_days} days CF`);
          if (s.payment_days && s.payment_days > 0) parts.push(`${s.payment_days} payout`);
          if (s.adjust_leave_days && s.adjust_leave_days > 0) parts.push(`${s.adjust_leave_days} adjust`);
          choiceText = parts.join(', ');
        } else if (s.action_type === 'carry_forward') {
          choiceText = `${s.remaining_days} days CF`;
        } else if (s.action_type === 'payment') {
          choiceText = `${s.remaining_days} days payout`;
        } else if (s.action_type === 'adjust_leave') {
          choiceText = `${s.remaining_days} days adjust`;
        }

        const title = 'Leave Settlement Response 🔔';
        const body = `${staffName} (${staffCode}) submitted preference for ${s.leave_category} (${periodLabel}): ${choiceText}`;
        
        list.push({
          id: `admin-settlement-resp-${s.id}`,
          type: 'admin_settlement_response',
          timestamp: s.updated_at || s.created_at || currentSessionTime,
          title,
          body,
          data: s
        });
      }
    });

    const filtered = list.filter(n => !dismissedNotificationIds?.has(n.id));
    return filtered.sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());
  }, [initialFetchDone, sessionUser, profile, holidayResponses, leaveSettlements, profilesList, dismissedNotificationIds, currentSessionTime]);

  const unreadUserNotificationsCount = useMemo(() => 
    userNotificationsList.filter(
      n => !lastViewedTime || new Date(n.timestamp).getTime() > new Date(lastViewedTime).getTime()
    ).length,
    [userNotificationsList, lastViewedTime]
  );

  // --- Viewed Staff Member (individual view) ---
  const staffProfile = useMemo(() => 
    viewingStaffId ? (profilesList.find(p => p.id === viewingStaffId) || null) : null,
    [viewingStaffId, profilesList]
  );

  const individualRecords = useMemo(() => 
    viewingStaffId ? applyFilters(adminRecords.filter(r => r.user_id === viewingStaffId)) : [],
    [viewingStaffId, adminRecords, applyFilters]
  );

  const staffYearlyRecords = useMemo(() => 
    viewingStaffId ? adminRecords.filter(r => r.user_id === viewingStaffId && (selectedYear === 'all' || (r.date && r.date.substring(0, 4) === selectedYear))) : [],
    [viewingStaffId, adminRecords, selectedYear]
  );

  const staffStats = useMemo(() => calculateStats(staffYearlyRecords), [staffYearlyRecords]);

  // --- Available Years ---
  const availableYears = useMemo(() => 
    Array.from(new Set([
      new Date().getFullYear().toString(),
      ...userRecords.map(r => r.date ? r.date.substring(0, 4) : ''),
      ...adminRecords.map(r => r.date ? r.date.substring(0, 4) : '')
    ].filter(Boolean))).sort((a, b) => b.localeCompare(a)),
    [userRecords, adminRecords]
  );

  return {
    // Filtering
    filteredUserRecords,
    getFilteredRecordsForUser,

    // Stats
    userStats,
    getUserSummaryStats,

    // Pending Requests
    pendingProfileRequests,
    pendingPasswordResetRequests,
    pendingReserveRequests,
    pendingChutiRequests,
    pendingRemovalRequests,
    pendingSupervisorRequests,
    groupedSupervisorRequests,
    groupedChutiRequests,

    // Notifications
    userNotificationsList,
    unreadUserNotificationsCount,
    adminHolidayNotifications,

    // Staff view
    staffProfile,
    individualRecords,
    staffStats,

    // Years
    availableYears,
  };
}
