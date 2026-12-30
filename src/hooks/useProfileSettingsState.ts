import { useReducer, useEffect, useMemo, useRef } from 'react';
import { Profile } from '@/types';
import { SanitizerRule, resolveSanitizerRules } from '@/utils/fileNameSanitizer';
import { TempAccessEntry } from '@/utils/dashboardHelpers';

const VALID_SUBTABS = new Set(['profile', 'user_management', 'sanitizer', 'access_controls', 'feature_flags']);

function getInitialSubTab(): 'profile' | 'user_management' | 'sanitizer' | 'access_controls' | 'feature_flags' {
  if (typeof window === 'undefined') return 'profile';
  try {
    const saved = localStorage.getItem('settings_active_subtab');
    if (saved && VALID_SUBTABS.has(saved)) {
      return saved as 'profile' | 'user_management' | 'sanitizer' | 'access_controls' | 'feature_flags';
    }
  } catch {
    // ignore storage errors
  }
  return 'profile';
}

function buildProfileFormFields(profile: Profile | null) {
  return {
    editUsername: profile?.username || '',
    editFullName: profile?.full_name || '',
    editJobRole: profile?.job_role || '',
    editWorkingHours: Number(profile?.working_hours ?? 9.5).toFixed(1),
    editBreakTime: (profile?.break_time ?? 0).toString(),
    profileSignInTime: profile?.default_sign_in || '',
    profileSignOutTime: profile?.default_sign_out || '',
    editHasChutiAccess: profile?.has_chuti_access !== false,
    editNeedsApproval: profile?.needs_supervisor_approval !== false,
    editSupervisorIds: profile?.supervisor_ids || [],
    editEligibleOfficeLeave: profile?.eligible_office_leave !== false,
    editEligibleGovtHoliday: profile?.eligible_govt_holiday !== false,
    editAllowOvertime: !!profile?.allow_overtime,
    editAllowReserve: !!profile?.allow_reserve,
    editHasQuotesAccess: profile?.has_quotes_access !== false,
    editAllowedTypes: profile?.allowed_types || [],
    editCanManageRules: !!profile?.can_manage_rules,
    editKpiSkills: profile?.global_settings?.kpi_skills || [],
    editKpiDeptIndicators: profile?.global_settings?.kpi_dept_indicators || [],
    editKpiOtherDeptIndicators: profile?.global_settings?.kpi_other_dept_indicators || [],
    editPerformsDataEntry: profile?.global_settings?.performs_data_entry !== false,
    editDepartment: profile?.global_settings?.department || 'Data Entry',
    editPerformsOtherDeptTasks: !!profile?.global_settings?.performs_other_dept_tasks,
    editOtherDepartment: profile?.global_settings?.other_department || 'IT',
    editDelegatedLeaveSupervisorId: profile?.delegated_leave_supervisor_id || null,
    editDelegatedKpiSupervisorId: profile?.delegated_kpi_supervisor_id || null,
    userFeatureFlags: profile?.global_settings?.user_feature_flags || {},
    syncedProfileId: profile?.id || null,
  };
}

function buildAdminSettingsFields(profile: Profile | null) {
  return {
    sanitizerRules: profile
      ? resolveSanitizerRules(profile.global_settings?.sanitizer_rules, profile.global_settings?.sanitizer_words)
      : [],
    roleVisibility: (profile?.global_settings?.role_visibility && typeof profile.global_settings.role_visibility === 'object')
      ? profile.global_settings.role_visibility
      : {},
    featureFlags: (profile?.global_settings?.feature_flags && typeof profile.global_settings.feature_flags === 'object')
      ? profile.global_settings.feature_flags
      : {},
    adminDelegatedFlags: (profile?.global_settings?.admin_delegated_flags && typeof profile.global_settings.admin_delegated_flags === 'object')
      ? profile.global_settings.admin_delegated_flags
      : {},
    supervisorAccessOverrides: (profile?.global_settings?.supervisor_access_overrides && typeof profile.global_settings.supervisor_access_overrides === 'object')
      ? profile.global_settings.supervisor_access_overrides
      : {},
    tempAccess: Array.isArray(profile?.global_settings?.temp_access) ? profile.global_settings.temp_access : [],
  };
}

export function useProfileSettingsState(profile: Profile | null, _sessionUser: any) {
  const [state, dispatch] = useReducer(
    (prev: any, action: any) => ({
      ...prev,
      ...(typeof action === 'function' ? action(prev) : action),
    }),
    profile,
    (initialProfile: Profile | null) => ({
      ...buildProfileFormFields(initialProfile),
      ...buildAdminSettingsFields(initialProfile),
      newPassword: '',
      confirmNewPassword: '',
      passwordSubmitting: false,
      showPasswordFields: false,
      sanitizerInput: '',
      sanitizerSubmitting: false,
      activeRoleVisKey: null,
      selectedSupervisorId: '',
      activeFlagKey: null,
      tempSubmitting: false,
      tempForm: { target_type: 'role', user_id: '', user_codename: '', role: 'user', tabKey: '', action: 'revoke', expires_at: '', comment: '' },
      submitting: false,
      isCodenameEditable: false,
      activeSubTab: getInitialSubTab(),
      currentTimestamp: 0,
    })
  );

  const lastSyncedProfileIdRef = useRef<string | null>(profile?.id || null);

  useEffect(() => {
    const updateTimestamp = () => dispatch({ currentTimestamp: Date.now() });
    updateTimestamp();
    const interval = window.setInterval(updateTimestamp, 60_000);
    return () => window.clearInterval(interval);
  }, []);

  // Sync personal form fields only when the profile ID changes (prevents realtime
  // updates from clobbering unsaved edits), while keeping global admin config synced.
  useEffect(() => {
    if (!profile) return;
    const isNewProfile = lastSyncedProfileIdRef.current !== profile.id;
    if (isNewProfile) {
      lastSyncedProfileIdRef.current = profile.id;
      dispatch({
        ...buildProfileFormFields(profile),
        ...buildAdminSettingsFields(profile),
      });
    } else {
      dispatch(buildAdminSettingsFields(profile));
    }
  }, [profile]);

  const setters = useMemo(() => {
    const makeSetter = (key: string) => (val: any) => {
      dispatch((prev: any) => ({
        [key]: typeof val === 'function' ? val(prev[key]) : val,
      }));
    };

    return {
      setEditUsername: makeSetter('editUsername'),
      setEditFullName: makeSetter('editFullName'),
      setEditJobRole: makeSetter('editJobRole'),
      setEditWorkingHours: makeSetter('editWorkingHours'),
      setEditBreakTime: makeSetter('editBreakTime'),
      setProfileSignInTime: makeSetter('profileSignInTime'),
      setProfileSignOutTime: makeSetter('profileSignOutTime'),
      setEditHasChutiAccess: makeSetter('editHasChutiAccess'),
      setEditNeedsApproval: makeSetter('editNeedsApproval'),
      setEditSupervisorIds: makeSetter('editSupervisorIds'),
      setEditEligibleOfficeLeave: makeSetter('editEligibleOfficeLeave'),
      setEditEligibleGovtHoliday: makeSetter('editEligibleGovtHoliday'),
      setEditAllowOvertime: makeSetter('editAllowOvertime'),
      setEditAllowReserve: makeSetter('editAllowReserve'),
      setEditHasQuotesAccess: makeSetter('editHasQuotesAccess'),
      setEditAllowedTypes: makeSetter('editAllowedTypes'),
      setEditCanManageRules: makeSetter('editCanManageRules'),
      setEditKpiSkills: makeSetter('editKpiSkills'),
      setEditKpiDeptIndicators: makeSetter('editKpiDeptIndicators'),
      setEditKpiOtherDeptIndicators: makeSetter('editKpiOtherDeptIndicators'),
      setEditPerformsDataEntry: makeSetter('editPerformsDataEntry'),
      setEditDepartment: makeSetter('editDepartment'),
      setEditPerformsOtherDeptTasks: makeSetter('editPerformsOtherDeptTasks'),
      setEditOtherDepartment: makeSetter('editOtherDepartment'),
      setEditDelegatedLeaveSupervisorId: makeSetter('editDelegatedLeaveSupervisorId'),
      setEditDelegatedKpiSupervisorId: makeSetter('editDelegatedKpiSupervisorId'),
      setNewPassword: makeSetter('newPassword'),
      setConfirmNewPassword: makeSetter('confirmNewPassword'),
      setPasswordSubmitting: makeSetter('passwordSubmitting'),
      setShowPasswordFields: makeSetter('showPasswordFields'),
      setSyncedProfileId: makeSetter('syncedProfileId'),
      setSanitizerRules: makeSetter('sanitizerRules'),
      setSanitizerInput: makeSetter('sanitizerInput'),
      setSanitizerSubmitting: makeSetter('sanitizerSubmitting'),
      setRoleVisibility: makeSetter('roleVisibility'),
      setActiveRoleVisKey: makeSetter('activeRoleVisKey'),
      setSupervisorAccessOverrides: makeSetter('supervisorAccessOverrides'),
      setSelectedSupervisorId: makeSetter('selectedSupervisorId'),
      setFeatureFlags: makeSetter('featureFlags'),
      setUserFeatureFlags: makeSetter('userFeatureFlags'),
      setAdminDelegatedFlags: makeSetter('adminDelegatedFlags'),
      setActiveFlagKey: makeSetter('activeFlagKey'),
      setTempAccess: makeSetter('tempAccess'),
      setTempSubmitting: makeSetter('tempSubmitting'),
      setTempForm: makeSetter('tempForm'),
      setSubmitting: makeSetter('submitting'),
      setIsCodenameEditable: makeSetter('isCodenameEditable'),
      setActiveSubTab: (val: any) => {
        dispatch((prev: any) => {
          const nextTab = typeof val === 'function' ? val(prev.activeSubTab) : val;
          if (typeof window !== 'undefined' && nextTab) {
            try {
              localStorage.setItem('settings_active_subtab', nextTab);
            } catch {
              // ignore storage errors
            }
          }
          return { activeSubTab: nextTab };
        });
      },
      setCurrentTimestamp: makeSetter('currentTimestamp'),
    };
  }, []);

  return {
    state,
    dispatch,
    editUsername: state.editUsername,
    editFullName: state.editFullName,
    editJobRole: state.editJobRole,
    editWorkingHours: state.editWorkingHours,
    editBreakTime: state.editBreakTime,
    profileSignInTime: state.profileSignInTime,
    profileSignOutTime: state.profileSignOutTime,
    editHasChutiAccess: state.editHasChutiAccess,
    editNeedsApproval: state.editNeedsApproval,
    editSupervisorIds: state.editSupervisorIds as string[],
    editEligibleOfficeLeave: state.editEligibleOfficeLeave,
    editEligibleGovtHoliday: state.editEligibleGovtHoliday,
    editAllowOvertime: state.editAllowOvertime,
    editAllowReserve: state.editAllowReserve,
    editHasQuotesAccess: state.editHasQuotesAccess,
    editAllowedTypes: state.editAllowedTypes as string[],
    editCanManageRules: state.editCanManageRules,
    editKpiSkills: state.editKpiSkills as string[],
    editKpiDeptIndicators: state.editKpiDeptIndicators as string[],
    editKpiOtherDeptIndicators: state.editKpiOtherDeptIndicators as string[],
    editPerformsDataEntry: state.editPerformsDataEntry,
    editDepartment: state.editDepartment,
    editPerformsOtherDeptTasks: state.editPerformsOtherDeptTasks,
    editOtherDepartment: state.editOtherDepartment,
    editDelegatedLeaveSupervisorId: state.editDelegatedLeaveSupervisorId,
    editDelegatedKpiSupervisorId: state.editDelegatedKpiSupervisorId,
    newPassword: state.newPassword,
    confirmNewPassword: state.confirmNewPassword,
    passwordSubmitting: state.passwordSubmitting,
    showPasswordFields: state.showPasswordFields,
    syncedProfileId: state.syncedProfileId,
    sanitizerRules: state.sanitizerRules as SanitizerRule[],
    sanitizerInput: state.sanitizerInput,
    sanitizerSubmitting: state.sanitizerSubmitting,
    roleVisibility: state.roleVisibility,
    activeRoleVisKey: state.activeRoleVisKey,
    supervisorAccessOverrides: state.supervisorAccessOverrides,
    selectedSupervisorId: state.selectedSupervisorId,
    featureFlags: state.featureFlags,
    userFeatureFlags: state.userFeatureFlags,
    adminDelegatedFlags: state.adminDelegatedFlags,
    activeFlagKey: state.activeFlagKey,
    tempAccess: state.tempAccess as TempAccessEntry[],
    tempSubmitting: state.tempSubmitting,
    tempForm: state.tempForm,
    submitting: state.submitting,
    isCodenameEditable: state.isCodenameEditable,
    activeSubTab: state.activeSubTab,
    currentTimestamp: state.currentTimestamp,
    ...setters,
  };
}
