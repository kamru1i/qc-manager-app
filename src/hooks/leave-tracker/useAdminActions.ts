'use client';

import { useCallback } from 'react';
import { supabase } from '@/utils/supabase';
import { adminService, profilesService } from '@/services';
import { Profile, UserLeaveOverrides } from '@/types';
import { useProfiles } from '@/contexts/ProfilesContext';

interface UseAdminActionsOptions {
  profilesList: Profile[];
  setProfilesList: React.Dispatch<React.SetStateAction<Profile[]>>;
  showToast: (type: 'success' | 'error', text: string) => void;
  logActivity: (actionType: string, targetId: string | null, details: string) => Promise<void>;
  setSubmitting: React.Dispatch<React.SetStateAction<boolean>>;
  updateLastActivity: () => void;
}

export const useAdminActions = ({
  profilesList,
  setProfilesList,
  showToast,
  logActivity,
  setSubmitting,
  updateLastActivity,
}: UseAdminActionsOptions) => {
  // Post-mutation refreshes go through the shared ProfilesProvider fetch
  // (single owner of the full-table query + IndexedDB mirror) instead of
  // issuing duplicate full-table selects here.
  const { refreshProfiles } = useProfiles();

  // Admin: Create a new user account
  const createUser = useCallback(async (
    username: string, 
    role: 'admin' | 'supervisor' | 'user' | 'superadmin',
    fullName: string,
    allowedTypes: string[],
    canManageRules: boolean,
    hasChutiAccess: boolean,
    hasQuotesAccess: boolean,
    password?: string,
    needsSupervisorApproval?: boolean,
    supervisorIds?: string[] | null,
    eligibleGovtHoliday?: boolean,
    eligibleOfficeLeave?: boolean,
    allowOvertime?: boolean,
    allowReserve?: boolean,
    jobRole?: string,
    workingHours?: number,
    breakTime?: number,
    defaultSignIn?: string,
    defaultSignOut?: string,
    kpiSkills?: string[],
    kpiDeptIndicators?: string[],
    performsDataEntry?: boolean,
    department?: string,
    performsOtherDeptTasks?: boolean,
    otherDepartment?: string,
    kpiOtherDeptIndicators?: string[]
  ) => {
    if (!navigator.onLine) {
      showToast('error', 'This action requires an active internet connection.');
      return null;
    }
    const activePassword = password || '1234';
    setSubmitting(true);

    try {
      const derivedEmail = `${username.toLowerCase().trim()}@office.local`;
      const { data: createdUserId, error } = await adminService.createConfiguredUser({
        p_email: derivedEmail,
        p_password: activePassword,
        p_username: username.toUpperCase().trim(),
        p_role: role,
        p_full_name: fullName,
        p_profile_options: {
          allowed_types: allowedTypes,
          can_manage_rules: canManageRules,
          has_chuti_access: hasChutiAccess,
          has_quotes_access: hasQuotesAccess,
          needs_supervisor_approval: needsSupervisorApproval ?? false,
          supervisor_ids: supervisorIds ?? [],
          eligible_govt_holiday: eligibleGovtHoliday ?? true,
          eligible_office_leave: eligibleOfficeLeave ?? true,
          allow_overtime: allowOvertime ?? false,
          allow_reserve: allowReserve ?? false,
          job_role: jobRole,
          working_hours: workingHours ?? 9.5,
          break_time: breakTime ?? 0,
          default_sign_in: defaultSignIn,
          default_sign_out: defaultSignOut,
          kpi_skills: kpiSkills ?? [],
          kpi_dept_indicators: kpiDeptIndicators ?? [],
          kpi_other_dept_indicators: kpiOtherDeptIndicators ?? [],
          performs_data_entry: performsDataEntry ?? true,
          department: department || 'Data Entry',
          performs_other_dept_tasks: performsOtherDeptTasks ?? false,
          other_department: otherDepartment || 'IT',
        },
      });

      if (error) throw error;

      if (!createdUserId || typeof createdUserId !== 'string') {
        throw new Error('User was created but the database did not return its profile ID.');
      }

      // Audit Log
      await logActivity(
        'CREATE_USER',
        null,
        `Created new user account '${username.toUpperCase().trim()}' (${fullName}) with role '${role}'${canManageRules ? ' [Quote Rules Permission Granted]' : ''}`
      );

      // Refresh the profiles list via the shared provider fetch
      await refreshProfiles({ force: true });

      showToast('success', `User created successfully! Password: ${activePassword}`);

      setSubmitting(false);
      return activePassword; // return the password so admin can copy it
    } catch (err: any) {
      const errMsg = err?.message || err?.details || err?.hint || (err instanceof Error ? err.message : JSON.stringify(err));
      console.error('Error creating user:', errMsg, err);
      showToast('error', 'Error creating user: ' + errMsg);
      setSubmitting(false);
      return null;
    }
  }, [showToast, logActivity, refreshProfiles, setSubmitting]);

const getErrorMessage = (err: any): string => {
  if (err instanceof Error) return err.message;
  if (typeof err === "object" && err !== null) {
    return err.message || err.details || err.hint || JSON.stringify(err);
  }
  return String(err);
};

  // Admin: Reset password of another user
  const resetUserPassword = useCallback(async (userId: string, newPassword: string) => {
    if (!navigator.onLine) {
      showToast('error', 'This action requires an active internet connection.');
      return false;
    }
    try {
      const { data, error } = await adminService.updateUserCredentials({
        p_user_id: userId,
        p_new_password: newPassword,
      });

      if (error) throw error;
      const result = Array.isArray(data) ? data[0] : data;

      if (result && result.success === false) {
        showToast('error', result.message || 'Failed to reset password.');
        return false;
      }
      return true;
    } catch (err) {
      console.error('Error resetting password:', err);
      showToast('error', 'Error changing password: ' + getErrorMessage(err));
      return false;
    }
  }, [showToast, logActivity, profilesList]);

  // Admin: Delete user
  const deleteUser = useCallback(async (userId: string) => {
    if (!navigator.onLine) {
      showToast('error', 'This action requires an active internet connection.');
      return false;
    }
    updateLastActivity();
    try {
      const { data, error } = await adminService.deleteUserById(userId);

      if (error) throw error;
      const result = Array.isArray(data) ? data[0] : data;

      if (result && result.success === false) {
        showToast('error', result.message || 'Failed to delete user.');
        return false;
      }

      // Audit Log
      const targetProfile = profilesList.find(p => p.id === userId);
      const targetName = targetProfile ? `${targetProfile.username} (${targetProfile.full_name || 'N/A'})` : `ID ${userId}`;
      await logActivity(
        'DELETE_USER',
        userId,
        `Deleted user account: ${targetName}`
      );

      setProfilesList(prev => prev.filter(p => p.id !== userId));
      showToast('success', 'User deleted successfully!');
      return true;
    } catch (err) {
      console.error('Error deleting user:', err);
      showToast('error', 'Error deleting user: ' + getErrorMessage(err));
      return false;
    }
  }, [showToast, logActivity, profilesList, setProfilesList, updateLastActivity]);

  // Admin/Supervisor: Update user profile details

  const adminUpdateUserProfile = useCallback(async (
    userId: string, 
    fullName: string, 
    role: 'admin' | 'user' | 'supervisor' | 'superadmin', 
    allowedTypes: string[], 
    canManageRules: boolean,
    hasChutiAccess: boolean,
    hasQuotesAccess: boolean,
    editorRole: 'admin' | 'supervisor',
    needsSupervisorApproval?: boolean,
    supervisorIds?: string[] | null,
    eligibleGovtHoliday?: boolean,
    eligibleOfficeLeave?: boolean,
    allowOvertime?: boolean,
    allowReserve?: boolean,
    newUsername?: string,
    jobRole?: string,
    workingHours?: number,
    breakTime?: number,
    defaultSignIn?: string,
    defaultSignOut?: string,
    kpiSkills?: string[],
    kpiDeptIndicators?: string[],
    performsDataEntry?: boolean,
    department?: string,
    performsOtherDeptTasks?: boolean,
    otherDepartment?: string,
    kpiOtherDeptIndicators?: string[],
    delegatedLeaveSupervisorId?: string | null,
    delegatedKpiSupervisorId?: string | null,
    userFeatureFlags?: Record<string, boolean>,
    leaveOverrides?: UserLeaveOverrides
  ) => {
    if (!navigator.onLine) {
      showToast('error', 'This action requires an active internet connection.');
      return false;
    }
    updateLastActivity();
    setSubmitting(true);
    try {
      const targetProfile = profilesList.find(p => p.id === userId);
      const oldUsername = targetProfile?.username || '';
      const cleanUsername = newUsername?.trim().toUpperCase();

      if (editorRole === 'admin' && cleanUsername && targetProfile && cleanUsername !== oldUsername) {
        const { error: credentialError } = await adminService.updateUserCredentials({
          p_user_id: userId,
          p_new_username: cleanUsername,
        });
        if (credentialError) throw credentialError;
      }

      const existingSettings = targetProfile?.global_settings || {};
      
      // Preserve existing KPI lists only when the caller omits them (undefined),
      // while allowing admins to explicitly clear all items by passing [].
      const resolvedKpiSkills = kpiSkills !== undefined
        ? kpiSkills
        : (existingSettings.kpi_skills || []);

      const resolvedKpiDeptIndicators = kpiDeptIndicators !== undefined
        ? kpiDeptIndicators
        : (existingSettings.kpi_dept_indicators || []);

      const resolvedKpiOtherDeptIndicators = kpiOtherDeptIndicators !== undefined
        ? kpiOtherDeptIndicators
        : (existingSettings.kpi_other_dept_indicators || []);

      const resolvedDept = department || existingSettings.department || 'Data Entry';
      const resolvedOtherDept = otherDepartment || existingSettings.other_department || 'IT';

      const updatedSettings = {
        ...existingSettings,
        kpi_skills: resolvedKpiSkills,
        kpi_dept_indicators: resolvedKpiDeptIndicators,
        kpi_other_dept_indicators: resolvedKpiOtherDeptIndicators,
        performs_data_entry: performsDataEntry !== undefined ? performsDataEntry : (existingSettings.performs_data_entry !== false),
        department: resolvedDept,
        performs_other_dept_tasks: performsOtherDeptTasks !== undefined ? performsOtherDeptTasks : (!!existingSettings.performs_other_dept_tasks),
        other_department: resolvedOtherDept,
        user_feature_flags: userFeatureFlags !== undefined ? userFeatureFlags : existingSettings.user_feature_flags || {},
        leave_overrides: leaveOverrides !== undefined ? leaveOverrides : existingSettings.leave_overrides
      };

      const updatePayload: any = {
        global_settings: updatedSettings
      };

      if (editorRole === 'admin') {
        updatePayload.full_name = fullName.trim() || null;
        updatePayload.role = role;
        updatePayload.allowed_types = allowedTypes;
        updatePayload.can_manage_rules = canManageRules;
        updatePayload.has_chuti_access = hasChutiAccess;
        updatePayload.has_quotes_access = hasQuotesAccess;
        updatePayload.needs_supervisor_approval = needsSupervisorApproval;
        updatePayload.supervisor_ids = supervisorIds;
        updatePayload.eligible_govt_holiday = eligibleGovtHoliday;
        updatePayload.eligible_office_leave = eligibleOfficeLeave;
        updatePayload.allow_overtime = allowOvertime;
        updatePayload.allow_reserve = allowReserve;
        updatePayload.delegated_leave_supervisor_id = delegatedLeaveSupervisorId;
        updatePayload.delegated_kpi_supervisor_id = delegatedKpiSupervisorId;
        
        if (jobRole !== undefined) updatePayload.job_role = jobRole;
        if (workingHours !== undefined) updatePayload.working_hours = workingHours;
        if (breakTime !== undefined) updatePayload.break_time = breakTime;
        if (defaultSignIn !== undefined) updatePayload.default_sign_in = defaultSignIn;
        if (defaultSignOut !== undefined) updatePayload.default_sign_out = defaultSignOut;
      } else {
        // Supervisor can update allowed_types, break_time, default_sign_in, default_sign_out
        updatePayload.allowed_types = allowedTypes;
        if (breakTime !== undefined) updatePayload.break_time = breakTime;
        if (defaultSignIn !== undefined) updatePayload.default_sign_in = defaultSignIn;
        if (defaultSignOut !== undefined) updatePayload.default_sign_out = defaultSignOut;
        if (delegatedLeaveSupervisorId !== undefined) updatePayload.delegated_leave_supervisor_id = delegatedLeaveSupervisorId;
        if (delegatedKpiSupervisorId !== undefined) updatePayload.delegated_kpi_supervisor_id = delegatedKpiSupervisorId;
      }

      const { error } = await supabase
        .from('profiles')
        .update(updatePayload)
        .eq('id', userId);

      if (error) throw error;

      // Refresh profiles list via the shared provider fetch
      await refreshProfiles({ force: true });

      showToast('success', 'User profile updated successfully!');
      return true;
    } catch (err) {
      console.error('Error updating user profile:', err);
      showToast('error', 'Error updating profile: ' + (err instanceof Error ? err.message : String(err)));
      return false;
    } finally {
      setSubmitting(false);
    }
  }, [showToast, profilesList, refreshProfiles, setSubmitting, updateLastActivity]);

  const resetAllUserFeatureFlags = useCallback(async (): Promise<boolean> => {
    setSubmitting(true);
    try {
      // The role-checked RPC performs the cross-profile reset atomically.
      const { error: rpcErr } = await supabase.rpc('reset_all_user_feature_flags' as any);
      if (rpcErr) throw rpcErr;

      await refreshProfiles({ force: true });
      showToast('success', 'All individual user feature flag overrides reset to Inherit!');
      setSubmitting(false);
      return true;
    } catch (err: any) {
      console.error('Error resetting feature flag overrides:', err);
      showToast('error', 'Failed to reset overrides: ' + (err?.message || String(err)));
      setSubmitting(false);
      return false;
    }
  }, [refreshProfiles, setSubmitting, showToast]);

  return {
    createUser,
    resetUserPassword,
    deleteUser,
    adminUpdateUserProfile,
    resetAllUserFeatureFlags,
  };
};
