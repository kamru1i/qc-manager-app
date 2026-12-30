import React, { useState, useEffect, useMemo, useRef, useCallback } from "react";
import { createPortal } from "react-dom";
import {
  Edit,
  Trash2,
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  Save,
  Loader2,
  Layers,
  Building2,
} from "lucide-react";
import { RecordItem } from "@/types";
import { formatDate, formatDateToYYYYMMDD, formatTimeToAMPM, formatTimeToHHMM } from "@/utils/quotesDashboardHelpers";
import { formatBdAndUkTime } from "@/utils/timeFormatHelpers";
import { useAppEventBus } from "@/contexts/AppEventBusContext";
import { EntityLink } from "@/components/common/EntityLink";

interface RecordsTableProps {
  records: RecordItem[];
  emptyMessage?: string;
  showDate?: boolean;
  onEdit: (record: RecordItem) => void;
  onDelete: (id: string) => void;
  isLoading?: boolean;
  currentUserId?: string | null;
  isAdmin?: boolean;
  onBulkDelete?: (ids: string[]) => void;
  onSaveInline?: (id: string, updates: Partial<RecordItem>) => Promise<boolean>;
  onBulkSaveInline?: (
    updates: Record<string, Partial<RecordItem>>,
  ) => Promise<boolean>;
  allowedCategories?: string[];
  submitting?: boolean;
  isSaleSummaryView?: boolean;
}

export const RecordsTable: React.FC<RecordsTableProps> = ({
  records,
  emptyMessage = "No file entries found.",
  showDate = false,
  onEdit,
  onDelete,
  isLoading = false,
  currentUserId = null,
  isAdmin = false,
  onBulkDelete,
  onSaveInline,
  onBulkSaveInline,
  allowedCategories,
  submitting = false,
  isSaleSummaryView = false,
}) => {
  const { emit } = useAppEventBus();
  const [currentPage, setCurrentPage] = useState(1);
  const [itemsPerPage, setItemsPerPage] = useState(15);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [isSelectionMode, setIsSelectionMode] = useState(false);
  const [contextMenu, setContextMenu] = useState<{
    x: number;
    y: number;
    record: RecordItem;
  } | null>(null);
  const [isMounted, setIsMounted] = useState(false);

  // Grid/Cell Inline Editing States
  const [editedRecords, setEditedRecords] = useState<
    Record<string, Partial<RecordItem>>
  >({});
  const [editingCell, setEditingCell] = useState<{
    id: string;
    field: "file_name" | "branch_name" | "codename" | "file_type" | "submitted_date" | "submitted_time";
  } | null>(null);
  const [lastClick, setLastClick] = useState<{
    id: string;
    field: string;
    time: number;
    count: number;
  } | null>(null);
  const [tempValue, setTempValue] = useState("");
  const tempValueRef = useRef("");
  const [savingRows, setSavingRows] = useState<Record<string, boolean>>({});
  const [bulkSaving, setBulkSaving] = useState(false);
  const isCancelledRef = useRef(false);

  const getCellValue = useCallback((
    r: RecordItem,
    field: "file_name" | "branch_name" | "codename" | "file_type" | "submitted_at",
  ) => {
    if (editedRecords[r.id] && editedRecords[r.id][field] !== undefined) {
      return editedRecords[r.id][field]!;
    }
    return r[field];
  }, [editedRecords]);

  const handleCellClick = (
    record: RecordItem,
    field: "file_name" | "branch_name" | "submitted_date" | "submitted_time",
    e: React.MouseEvent
  ) => {
    if (field === "submitted_date" && !showDate) return;
    // Only allow editing if the user has permission to edit this record
    if (!isAdmin && record.user_id !== currentUserId) return;
    if (submitting || bulkSaving || savingRows[record.id]) return;

    const clickTime = e.timeStamp;
    const requiredClicks = (field === "submitted_date" || field === "submitted_time") ? 3 : 2;

    const isMatch = lastClick && lastClick.id === record.id && lastClick.field === field && (clickTime - lastClick.time <= 1200);
    const currentCount = isMatch ? lastClick.count + 1 : 1;

    if (e.detail >= requiredClicks || currentCount >= requiredClicks) {
      const val = getCellValue(record, "submitted_at");
      let initialVal = "";
      if (field === "submitted_date") {
        initialVal = formatDate(val);
      } else if (field === "submitted_time") {
        initialVal = formatTimeToHHMM(val);
      } else if (field === "file_name") {
        initialVal = String(getCellValue(record, "file_name") || "");
      } else if (field === "branch_name") {
        initialVal = String(getCellValue(record, "branch_name") || "");
      }
      setTempValue(initialVal);
      tempValueRef.current = initialVal;
      setEditingCell({ id: record.id, field });
      setLastClick(null);
      return;
    }

    setLastClick({ id: record.id, field, time: clickTime, count: currentCount });
  };

  const handleCellDoubleClick = (
    record: RecordItem,
    field: "codename" | "file_type",
  ) => {
    if (submitting || bulkSaving || savingRows[record.id]) return;

    if (field === "codename") {
      // restricted to Admins only
      if (!isAdmin) return;
    } else {
      // file_type is editable by the record owner or admin
      if (!isAdmin && record.user_id !== currentUserId) return;
    }

    if (field === "codename") {
      setTempValue(getCellValue(record, "codename"));
    }

    setEditingCell({ id: record.id, field });
  };

  const handleCommitEdit = (
    id: string,
    field: "file_name" | "branch_name" | "codename" | "file_type" | "submitted_date" | "submitted_time",
    value: string,
  ) => {
    let finalValue = value;
    let targetField: "file_name" | "branch_name" | "codename" | "file_type" | "submitted_at" = field as any;

    if (field === "codename" || field === "branch_name") {
      finalValue = (value as string).toUpperCase().trim();
    } else if (field === "file_name") {
      finalValue = (value as string).trim();
      if (!finalValue) return; // Cannot be empty
    } else if (field === "submitted_date") {
      if (!value || !value.trim()) return; // Date cannot be empty
      const parts = value.trim().split(/[-/]/);
      if (parts.length !== 3) return;
      let day: number, month: number, year: number;
      if (parts[0].length === 4) {
        year = Number(parts[0]);
        month = Number(parts[1]);
        day = Number(parts[2]);
      } else {
        day = Number(parts[0]);
        month = Number(parts[1]);
        year = Number(parts[2]);
      }
      if (
        isNaN(day) || isNaN(month) || isNaN(year) ||
        day < 1 || day > 31 ||
        month < 1 || month > 12 ||
        year < 1900 || year > 2100
      ) {
        return;
      }

      const originalRecord = records.find((r) => r.id === id);
      const currentSubAt = originalRecord ? getCellValue(originalRecord, "submitted_at") : new Date().toISOString();
      const origTimeHHMM = formatTimeToHHMM(currentSubAt) || "00:00";
      const yyyy = String(year).padStart(4, "0");
      const mm = String(month).padStart(2, "0");
      const dd = String(day).padStart(2, "0");
      const candidateIso = `${yyyy}-${mm}-${dd}T${origTimeHHMM}:00+06:00`;
      const newDate = new Date(candidateIso);
      // Reject rollover calendar dates like 31-02-2026
      if (isNaN(newDate.getTime()) || formatDateToYYYYMMDD(newDate.toISOString()) !== `${yyyy}-${mm}-${dd}`) {
        return;
      }
      targetField = "submitted_at";
      finalValue = newDate.toISOString();
    } else if (field === "submitted_time") {
      if (!value) return; // Time cannot be empty
      const originalRecord = records.find((r) => r.id === id);
      const currentSubAt = originalRecord ? getCellValue(originalRecord, "submitted_at") : new Date().toISOString();
      const origDateYMD = formatDateToYYYYMMDD(currentSubAt) || formatDateToYYYYMMDD(new Date().toISOString());
      const [hours, minutes] = value.split(":").map(Number);
      if (
        hours !== undefined && minutes !== undefined &&
        !isNaN(hours) && !isNaN(minutes) &&
        hours >= 0 && hours <= 23 && minutes >= 0 && minutes <= 59
      ) {
        const hh = String(hours).padStart(2, "0");
        const min = String(minutes).padStart(2, "0");
        const newDate = new Date(`${origDateYMD}T${hh}:${min}:00+06:00`);
        if (isNaN(newDate.getTime())) return;
        targetField = "submitted_at";
        finalValue = newDate.toISOString();
      } else {
        return;
      }
    }

    setEditedRecords((prev) => {
      const currentUpdates = prev[id] || {};
      const updated = {
        ...currentUpdates,
        [targetField]: finalValue,
      };

      const originalRecord = records.find((r) => r.id === id);
      if (originalRecord) {
        const origCleanName = originalRecord.file_name
          .replace(/ \[(SOLD|UNSOLD)\]$/, "")
          .trim();

        // If file_name was edited, check its value stripped of any potential sale suffix
        const updatedCleanName =
          updated.file_name !== undefined
            ? updated.file_name.replace(/ \[(SOLD|UNSOLD)\]$/, "").trim()
            : origCleanName;

        const submittedAtMatches = !updated.submitted_at || (
          formatDateToYYYYMMDD(originalRecord.submitted_at) === formatDateToYYYYMMDD(updated.submitted_at) &&
          formatTimeToHHMM(originalRecord.submitted_at) === formatTimeToHHMM(updated.submitted_at)
        );

        const matchesOriginal =
          (updated.file_name === undefined ||
            updatedCleanName === origCleanName) &&
          (updated.branch_name === undefined ||
            updated.branch_name === originalRecord.branch_name) &&
          (updated.codename === undefined ||
            updated.codename === originalRecord.codename) &&
          (updated.file_type === undefined ||
            updated.file_type === originalRecord.file_type) &&
          (updated.submitted_at === undefined ||
            submittedAtMatches);

        if (matchesOriginal) {
          const next = { ...prev };
          delete next[id];
          return next;
        }
      }

      return {
        ...prev,
        [id]: updated,
      };
    });
    setEditingCell(null);
  };

  const handleSaveRow = async (id: string) => {
    if (!onSaveInline) return;
    const updates = editedRecords[id];
    if (!updates) return;

    const originalRecord = records.find((r) => r.id === id);
    if (!originalRecord) return;

    setSavingRows((prev) => ({ ...prev, [id]: true }));
    try {
      const finalUpdates: Partial<RecordItem> = { ...updates };
      const type = finalUpdates.file_type || originalRecord.file_type;

      if (type === "Sale") {
        const currentName = finalUpdates.file_name || originalRecord.file_name;
        const cleanName = currentName.replace(/ \[(SOLD|UNSOLD)\]$/, "");
        const originalStatus = originalRecord.file_name.endsWith("[UNSOLD]")
          ? "UNSOLD"
          : "SOLD";
        finalUpdates.file_name = `${cleanName} [${originalStatus}]`;
      } else {
        if (originalRecord.file_type === "Sale") {
          const currentName = finalUpdates.file_name || originalRecord.file_name;
          finalUpdates.file_name = currentName.replace(/ \[(SOLD|UNSOLD)\]$/, "");
        }
      }

      const success = await onSaveInline(id, finalUpdates);
      if (success) {
        setEditedRecords((prev) => {
          const next = { ...prev };
          delete next[id];
          return next;
        });
      }
    } finally {
      setSavingRows((prev) => ({ ...prev, [id]: false }));
    }
  };

  const handleBulkSave = async () => {
    if (!onBulkSaveInline) return;
    const ids = Object.keys(editedRecords);
    if (ids.length === 0) return;

    setBulkSaving(true);
    try {
      const formattedUpdates: Record<string, Partial<RecordItem>> = {};
      for (const id of ids) {
        const updates = editedRecords[id];
        const originalRecord = records.find((r) => r.id === id);
        if (!originalRecord) continue;

        const finalUpdates: Partial<RecordItem> = { ...updates };
        const type = finalUpdates.file_type || originalRecord.file_type;

        if (type === "Sale") {
          const currentName = finalUpdates.file_name || originalRecord.file_name;
          const cleanName = currentName.replace(/ \[(SOLD|UNSOLD)\]$/, "");
          const originalStatus = originalRecord.file_name.endsWith("[UNSOLD]")
            ? "UNSOLD"
            : "SOLD";
          finalUpdates.file_name = `${cleanName} [${originalStatus}]`;
        } else {
          if (originalRecord.file_type === "Sale") {
            const currentName =
              finalUpdates.file_name || originalRecord.file_name;
            finalUpdates.file_name = currentName.replace(
              / \[(SOLD|UNSOLD)\]$/,
              "",
            );
          }
        }

        formattedUpdates[id] = finalUpdates;
      }

      const success = await onBulkSaveInline(formattedUpdates);
      if (success) {
        setEditedRecords({});
      }
    } finally {
      setBulkSaving(false);
    }
  };

  useEffect(() => {
    if (editingCell) {
      const record = records.find((r) => r.id === editingCell.id);
      if (record) {
        let initialVal = "";
        if (editingCell.field === "submitted_date") {
          const val = getCellValue(record, "submitted_at");
          initialVal = formatDate(val);
        } else if (editingCell.field === "submitted_time") {
          const val = getCellValue(record, "submitted_at");
          initialVal = formatTimeToHHMM(val);
        } else {
          const val = getCellValue(record, editingCell.field);
          if (editingCell.field === "file_name") {
            initialVal = (val as string).replace(/ \[(SOLD|UNSOLD)\]$/, "");
          } else {
            initialVal = val as string;
          }
        }
        setTempValue(initialVal);
        tempValueRef.current = initialVal;
      }
    }
  }, [editingCell, records, getCellValue]);

  useEffect(() => {
    setIsMounted(true);
  }, []);

  // Dismiss context menu on click outside
  useEffect(() => {
    const handleOutsideClick = () => {
      setContextMenu(null);
    };
    window.addEventListener("click", handleOutsideClick);
    return () => {
      window.removeEventListener("click", handleOutsideClick);
    };
  }, []);

  // Keyboard handlers: Escape to exit/clear selection, Delete to bulk delete
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setSelectedIds([]);
        setIsSelectionMode(false);
      } else if (e.key === "Delete") {
        const activeEl = document.activeElement;
        const isTyping = activeEl && (
          activeEl.tagName === 'INPUT' || 
          activeEl.tagName === 'TEXTAREA' || 
          activeEl.getAttribute('contenteditable') === 'true'
        );
        if (!isTyping && selectedIds.length > 0 && onBulkDelete) {
          e.preventDefault();
          onBulkDelete(selectedIds);
        }
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [selectedIds, onBulkDelete]);

  const prevRecordsRef = useRef<RecordItem[]>([]);

  // Reset page, clear selection, and exit selection mode when records list changes (due to filtering or month change)
  useEffect(() => {
    const prevRecords = prevRecordsRef.current;
    prevRecordsRef.current = records;

    // Check if there is any overlap in record IDs using O(1) Set lookup
    const prevIds = new Set(prevRecords.map(pr => pr.id));
    const hasOverlap = records.some(r => prevIds.has(r.id));

    // If there was previous records, and now there is no overlap, it means filters/month changed completely
    if (prevRecords.length > 0 && !hasOverlap) {
      setCurrentPage(1);
      setSelectedIds([]);
      setIsSelectionMode(false);
      setEditedRecords({});
      setEditingCell(null);
    } else {
      // If there is overlap, or if it's the initial load, we don't want to clear selection.
      // But we filter out selectedIds that are no longer present in records.
      const currentIds = new Set(records.map(r => r.id));
      setSelectedIds(prev => prev.filter(id => currentIds.has(id)));
    }
  }, [records]);

  // Clear selection and exit selection mode on page/items change
  useEffect(() => {
    setSelectedIds([]);
    setIsSelectionMode(false);
  }, [currentPage, itemsPerPage]);

  // If selection is cleared externally (e.g. after deletion), exit selection mode
  useEffect(() => {
    if (selectedIds.length === 0) {
      setIsSelectionMode(false);
    }
  }, [selectedIds]);

  const totalPages = Math.ceil(records.length / itemsPerPage);

  const displayedRecords = useMemo(() => {
    const start = (currentPage - 1) * itemsPerPage;
    return records.slice(start, start + itemsPerPage);
  }, [records, currentPage, itemsPerPage]);

  const deletableDisplayedRecords = useMemo(() => {
    return displayedRecords.filter(
      (r) => isAdmin || r.user_id === currentUserId,
    );
  }, [displayedRecords, isAdmin, currentUserId]);

  const handleSelectAllToggle = () => {
    const allSelectedOnPage =
      deletableDisplayedRecords.length > 0 &&
      deletableDisplayedRecords.every((r) => selectedIds.includes(r.id));
    if (allSelectedOnPage) {
      setSelectedIds((prev) =>
        prev.filter(
          (id) => !deletableDisplayedRecords.some((r) => r.id === id),
        ),
      );
    } else {
      setSelectedIds((prev) => {
        const unique = new Set([
          ...prev,
          ...deletableDisplayedRecords.map((r) => r.id),
        ]);
        return Array.from(unique);
      });
    }
  };

  const handleSelectRow = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    );
  };

  const handleRowContextMenu = (e: React.MouseEvent, record: RecordItem) => {
    // If ordinary user and they don't own this record, don't show custom menu
    if (!isAdmin && record.user_id !== currentUserId) {
      return;
    }
    e.preventDefault();

    // Prevent placing menu off-screen
    const menuWidth = 144; // w-36 = 144px
    const menuHeight = 120; // estimated height
    const x =
      e.clientX + menuWidth > window.innerWidth
        ? e.clientX - menuWidth
        : e.clientX;
    const y =
      e.clientY + menuHeight > window.innerHeight
        ? e.clientY - menuHeight
        : e.clientY;

    setContextMenu({
      x,
      y,
      record,
    });
  };

  const handleContextSelect = (record: RecordItem) => {
    setIsSelectionMode(true);
    setSelectedIds((prev) => {
      if (prev.includes(record.id)) return prev;
      return [...prev, record.id];
    });
    setContextMenu(null);
  };

  const handleContextDeselect = (record: RecordItem) => {
    setSelectedIds((prev) => prev.filter((id) => id !== record.id));
    setContextMenu(null);
  };

  const handleContextEdit = (record: RecordItem) => {
    onEdit(record);
    setContextMenu(null);
  };

  const handleContextDelete = (record: RecordItem) => {
    onDelete(record.id);
    setContextMenu(null);
  };

  const handleRowClick = (e: React.MouseEvent, record: RecordItem) => {
    // Toggle row selection on row click if selection mode is active and user has permission
    if (isSelectionMode && (isAdmin || record.user_id === currentUserId)) {
      const target = e.target as HTMLElement;
      // Prevent selection toggle if user clicked on edit/delete action buttons
      if (
        target.closest("button") ||
        target.closest('input[type="checkbox"]')
      ) {
        return;
      }
      handleSelectRow(record.id);
    }
  };

  const getBadgeClass = (type: string) => {
    if (type === "Sale")
      return "bg-emerald-950/50 border-emerald-900 text-emerald-450";
    if (type === "Quote") return "bg-blue-950/50 border-blue-900 text-blue-400";
    if (type.startsWith("Requote"))
      return "bg-purple-950/50 border-purple-900 text-purple-400";
    if (type.startsWith("Review") && type !== "Individual Review")
      return "bg-pink-950/50 border-pink-900 text-pink-400";
    if (type === "Individual Review")
      return "bg-rose-950/50 border-rose-900 text-rose-400";
    if (type === "Other Site")
      return "bg-purple-950/50 border-purple-900 text-purple-400";
    if (type === "Van")
      return "bg-indigo-950/50 border-indigo-900 text-indigo-400";
    return "bg-teal-950/50 border-teal-900 text-teal-400"; // Bike and fallback
  };

  const handlePrevPage = () => {
    if (currentPage > 1) setCurrentPage(currentPage - 1);
  };

  const handleNextPage = () => {
    if (currentPage < totalPages) setCurrentPage(currentPage + 1);
  };

  // Render pagination buttons dynamically (show max 5 buttons around currentPage)
  const renderPageNumbers = () => {
    const pageNumbers = [];
    const maxVisible = 5;

    let start = Math.max(1, currentPage - Math.floor(maxVisible / 2));
    const end = Math.min(totalPages, start + maxVisible - 1);

    if (end - start + 1 < maxVisible) {
      start = Math.max(1, end - maxVisible + 1);
    }

    for (let i = start; i <= end; i++) {
      pageNumbers.push(
        <button
          key={i}
          onClick={() => setCurrentPage(i)}
          className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-all cursor-pointer ${
            currentPage === i
              ? "bg-linear-to-r from-purple-600 to-indigo-600 border-purple-500 text-white shadow-md shadow-purple-900/30"
              : "border-theme-border-input bg-theme-card-bg/40 text-theme-text-muted hover:text-theme-text-primary hover:bg-theme-border-input"
          }`}
        >
          {i}
        </button>,
      );
    }
    return pageNumbers;
  };

  const startIndex =
    records.length === 0 ? 0 : (currentPage - 1) * itemsPerPage + 1;
  const endIndex = Math.min(currentPage * itemsPerPage, records.length);

  const modifiedIds = useMemo(
    () => Object.keys(editedRecords),
    [editedRecords],
  );
  const hasModifiedRecords = modifiedIds.length > 0;
  const showActionColumn = isSelectionMode || hasModifiedRecords;

  const cellStyle = useMemo(
    () => ({
      width: showActionColumn && onBulkDelete ? "72px" : "0px",
      minWidth: showActionColumn && onBulkDelete ? "72px" : "0px",
      maxWidth: showActionColumn && onBulkDelete ? "72px" : "0px",
      opacity: showActionColumn && onBulkDelete ? 1 : 0,
      transition:
        "width 300ms ease-out, min-width 300ms ease-out, max-width 300ms ease-out, opacity 300ms ease-out",
    }),
    [showActionColumn, onBulkDelete],
  );

  const getInnerStyle = (paddingTop: string, paddingBottom: string) => {
    return {
      width: showActionColumn && onBulkDelete ? "72px" : "0px",
      minWidth: showActionColumn && onBulkDelete ? "72px" : "0px",
      maxWidth: showActionColumn && onBulkDelete ? "72px" : "0px",
      paddingLeft: showActionColumn && onBulkDelete ? "12px" : "0px",
      paddingRight: showActionColumn && onBulkDelete ? "16px" : "0px",
      paddingTop: showActionColumn && onBulkDelete ? paddingTop : "0px",
      paddingBottom: showActionColumn && onBulkDelete ? paddingBottom : "0px",
      transition:
        "width 300ms ease-out, min-width 300ms ease-out, max-width 300ms ease-out, opacity 300ms ease-out, padding 300ms ease-out",
    };
  };

  return (
    <div className="space-y-4">
      <div className="overflow-x-auto rounded-xl border border-theme-border-input bg-theme-card-bg/20">
        <table className="min-w-full divide-y divide-theme-border-input text-left text-sm">
          <thead className="bg-theme-card-bg/50 text-[10px] font-bold uppercase tracking-wider text-theme-text-muted">
            <tr>
              <th
                className={`px-4 py-2 ${showDate ? "w-30 min-w-30" : "w-28 min-w-28"}`}
              >
                {showDate ? "Date/Time" : "Submitted Time"}
              </th>
              <th className="px-4 py-2">File Name</th>
              <th className="px-4 py-2 text-center">Branch</th>
              <th className="px-4 py-2 text-center">Codename</th>
              <th className="px-4 py-2 min-w-32 text-center">Type</th>
              <th
                className="p-0 text-right overflow-hidden border-0"
                style={cellStyle}
              >
                <div
                  className="flex items-center justify-end gap-2 overflow-hidden"
                  style={getInnerStyle("14px", "14px")}
                >
                  {hasModifiedRecords ? (
                    bulkSaving ? (
                      <Loader2 className="h-4 w-4 text-blue-500 animate-spin shrink-0" />
                    ) : (
                      <button
                        type="button"
                        onClick={handleBulkSave}
                        className="p-1.5 hover:bg-theme-border-input rounded text-blue-500 hover:text-blue-400 transition-all duration-200 cursor-pointer flex items-center justify-center shrink-0 relative"
                        title={`Save changes for ${modifiedIds.length} records`}
                      >
                        <Save className="h-4 w-4" />
                        <span className="absolute -top-1.5 -right-1.5 bg-blue-600 text-[8px] font-bold text-white h-4 min-w-[16px] px-0.5 rounded-full text-center leading-[14px] border border-theme-card-bg select-none block">
                          {modifiedIds.length}
                        </span>
                      </button>
                    )
                  ) : (
                    <>
                      <button
                        onClick={() => onBulkDelete?.(selectedIds)}
                        className={`p-1 text-red-500 hover:text-red-400 hover:bg-theme-border-input/80 rounded cursor-pointer flex items-center justify-center shrink-0 transition-all duration-300 transform ${
                          selectedIds.length > 0
                            ? "scale-100 opacity-100 w-6"
                            : "scale-0 opacity-0 w-0"
                        }`}
                        title={`Delete ${selectedIds.length} selected records`}
                      >
                        <Trash2 className="h-4 w-4 text-red-500 stroke-[2.5] shrink-0" />
                      </button>
                      <button
                        type="button"
                        onClick={handleSelectAllToggle}
                        className={`rounded-full border border-theme-border-active bg-theme-page-bg cursor-pointer h-4 w-4 flex items-center justify-center transition-all duration-300 transform shrink-0 ${
                          deletableDisplayedRecords.length > 0 && deletableDisplayedRecords.every((r) => selectedIds.includes(r.id))
                            ? 'bg-blue-500 border-blue-500'
                            : ''
                        } ${
                          isSelectionMode
                            ? "scale-100 opacity-100"
                            : "scale-0 opacity-0"
                        }`}
                      >
                        {deletableDisplayedRecords.length > 0 && deletableDisplayedRecords.every((r) => selectedIds.includes(r.id)) && (
                          <span className="w-1.5 h-1.5 rounded-full bg-white shrink-0" />
                        )}
                      </button>
                    </>
                  )}
                </div>
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-theme-border-muted text-theme-text-secondary">
            {isLoading ? (
              Array.from({ length: 5 }).map((_, idx) => (
                <tr
                  key={idx}
                  className="hover:bg-theme-card-bg/10 border-b border-theme-border-muted/40"
                >
                  <td className="px-4 py-2.5 w-28">
                    <div className="flex flex-col gap-1">
                      <div className="h-3 w-16 bg-theme-border-input/40 rounded-lg animate-pulse" />
                      {showDate && (
                        <div className="h-2 w-10 bg-theme-border-muted/30 rounded-lg animate-pulse" />
                      )}
                    </div>
                  </td>
                  <td className="px-4 py-2.5">
                    <div className="h-3 w-40 bg-theme-border-input/40 rounded-lg animate-pulse" />
                  </td>
                  <td className="px-4 py-2.5 text-center">
                    <div className="h-3 w-12 bg-theme-border-input/40 rounded-lg animate-pulse mx-auto" />
                  </td>
                  <td className="px-4 py-2.5 text-center">
                    <div className="h-3 w-16 bg-theme-border-input/40 rounded-lg animate-pulse mx-auto" />
                  </td>
                  <td className="px-4 py-2.5 w-32 text-center">
                    <div className="h-5 w-20 bg-theme-border-input/30 rounded-full animate-pulse mx-auto" />
                  </td>
                  <td
                    className="p-0 text-right overflow-hidden border-0"
                    style={cellStyle}
                  >
                    <div
                      className="flex justify-end items-center overflow-hidden"
                      style={getInnerStyle("16px", "16px")}
                    >
                      <div className="h-3.5 w-3.5 bg-theme-border-input/40 rounded-full animate-pulse shrink-0" />
                    </div>
                  </td>
                </tr>
              ))
            ) : displayedRecords.length === 0 ? (
              <tr>
                <td
                  colSpan={6}
                  className="px-4 py-5 text-center text-xs text-theme-text-muted font-medium"
                >
                  {emptyMessage}
                </td>
              </tr>
            ) : (
              // eslint-disable-next-line react-hooks/refs
              displayedRecords.map((r) => (
                <tr
                  key={r.id}
                  onContextMenu={(e) => handleRowContextMenu(e, r)}
                  onClick={(e) => handleRowClick(e, r)}
                  className={`hover:bg-theme-card-bg/30 transition-all select-none ${
                    isSelectionMode && (isAdmin || r.user_id === currentUserId)
                      ? "cursor-pointer"
                      : ""
                  }`}
                >
                  {/* Date/Time Cell */}
                  <td
                    className={`px-4 py-1.5 ${showDate ? "w-36 min-w-36" : "w-32 min-w-32"}`}
                  >
                    <div
                      className={`px-1.5 py-0.5 rounded border border-transparent transition-all flex flex-col justify-center ${
                        editedRecords[r.id]?.submitted_at !== undefined
                          ? "text-purple-400 border border-purple-500/25 bg-purple-500/5 font-semibold"
                          : ""
                      }`}
                    >
                      {/* Top Line: Date (Only shown in Monthly view) */}
                      {showDate && (
                        editingCell &&
                        editingCell.id === r.id &&
                        editingCell.field === "submitted_date" ? (
                          <div
                            className="relative flex items-center w-full my-0.5"
                            onBlur={(e) => {
                              if (e.relatedTarget && e.currentTarget.contains(e.relatedTarget as Node)) {
                                return;
                              }
                              if (isCancelledRef.current) {
                                isCancelledRef.current = false;
                                return;
                              }
                              handleCommitEdit(r.id, "submitted_date", tempValueRef.current);
                            }}
                          >
                            <input
                              type="text"
                              value={tempValue}
                              onChange={(e) => {
                                let val = e.target.value.replace(/[^0-9]/g, '');
                                if (val.length > 8) val = val.substring(0, 8);
                                let formatted = '';
                                if (val.length > 0) formatted += val.substring(0, 2);
                                if (val.length > 2) formatted += '-' + val.substring(2, 4);
                                if (val.length > 4) formatted += '-' + val.substring(4, 8);
                                const finalStr = formatted || e.target.value;
                                tempValueRef.current = finalStr;
                                setTempValue(finalStr);
                              }}
                              onKeyDown={(e) => {
                                if (e.key === "Enter")
                                  handleCommitEdit(r.id, "submitted_date", tempValueRef.current);
                                if (e.key === "Escape") {
                                  isCancelledRef.current = true;
                                  setEditingCell(null);
                                }
                              }}
                              onClick={(e) => {
                                const parent = e.currentTarget.parentElement;
                                const dateEl = parent?.querySelector('input[type="date"]') as HTMLInputElement;
                                try { dateEl?.showPicker?.(); } catch {}
                              }}
                              autoFocus
                              placeholder="DD-MM-YYYY"
                              className="bg-theme-card-container border border-theme-border-active rounded px-1.5 py-0.5 text-theme-text-primary text-xs w-full text-left focus:outline-none focus:ring-1 focus:ring-blue-500 font-semibold font-mono tracking-wide cursor-pointer"
                            />
                            <input
                              type="date"
                              value={formatDateToYYYYMMDD(tempValue)}
                              onChange={(e) => {
                                const ymd = e.target.value;
                                if (ymd) {
                                  const parts = ymd.split('-');
                                  if (parts.length === 3) {
                                    const ddmmyyyy = `${parts[2]}-${parts[1]}-${parts[0]}`;
                                    tempValueRef.current = ddmmyyyy;
                                    setTempValue(ddmmyyyy);
                                    handleCommitEdit(r.id, "submitted_date", ddmmyyyy);
                                  }
                                }
                              }}
                              className="sr-only"
                            />
                          </div>
                        ) : (
                          <span
                            onClick={(e) =>
                              handleCellClick(r, "submitted_date", e)
                            }
                            className={`font-semibold text-theme-text-primary whitespace-nowrap px-1 py-0.5 rounded transition-colors ${
                              isAdmin || r.user_id === currentUserId
                                ? "cursor-text hover:bg-theme-border/20"
                                : ""
                            }`}
                            title={
                              isAdmin || r.user_id === currentUserId
                                ? "Triple-click to edit date"
                                : ""
                            }
                          >
                            {formatDate(getCellValue(r, "submitted_at"))}
                          </span>
                        )
                      )}

                      {/* Bottom Line: Time */}
                      {editingCell &&
                      editingCell.id === r.id &&
                      editingCell.field === "submitted_time" ? (
                        <input
                          type="time"
                          value={tempValue}
                          onChange={(e) => setTempValue(e.target.value)}
                          onBlur={() => {
                            if (isCancelledRef.current) {
                              isCancelledRef.current = false;
                              return;
                            }
                            handleCommitEdit(r.id, "submitted_time", tempValue);
                          }}
                          onKeyDown={(e) => {
                            if (e.key === "Enter")
                              handleCommitEdit(r.id, "submitted_time", tempValue);
                            if (e.key === "Escape") {
                              isCancelledRef.current = true;
                              setEditingCell(null);
                            }
                          }}
                          onClick={(e) => {
                            try { e.currentTarget.showPicker?.(); } catch {}
                          }}
                          autoFocus
                          className="bg-theme-card-container border border-theme-border-active rounded px-1 py-0.5 text-theme-text-primary text-[11px] w-[82px] max-w-full focus:outline-none focus:ring-1 focus:ring-blue-500 font-semibold mt-0.5 cursor-pointer [&::-webkit-calendar-picker-indicator]:hidden"
                        />
                      ) : (
                        (() => {
                          const timeInfo = formatBdAndUkTime(getCellValue(r, "submitted_at"));
                          return (
                            <div
                              onClick={(e) =>
                                handleCellClick(r, "submitted_time", e)
                              }
                              className={`text-[10px] text-theme-text-muted px-1 py-0.5 rounded transition-colors whitespace-nowrap flex flex-col items-start leading-tight ${
                                isAdmin || r.user_id === currentUserId
                                  ? "cursor-text hover:bg-theme-border/20"
                                  : ""
                              }`}
                              title={
                                `${timeInfo.displayStr}${isAdmin || r.user_id === currentUserId ? "\nTriple-click to edit time" : ""}`
                              }
                            >
                              <span className="font-medium text-theme-text-secondary">BD: {timeInfo.bdTime}</span>
                              <span className="text-[9px] text-theme-text-muted/75 font-mono">UK: {timeInfo.ukTime}</span>
                            </div>
                          );
                        })()
                      )}
                    </div>
                  </td>

                  {/* File Name Cell */}
                  <td className="px-4 py-1.5 font-semibold text-theme-text-primary">
                    {editingCell &&
                    editingCell.id === r.id &&
                    editingCell.field === "file_name" ? (
                      <input
                        type="text"
                        value={tempValue}
                        onChange={(e) => setTempValue(e.target.value)}
                        onBlur={() => {
                          if (isCancelledRef.current) {
                            isCancelledRef.current = false;
                            return;
                          }
                          handleCommitEdit(r.id, "file_name", tempValue);
                        }}
                        onKeyDown={(e) => {
                          if (e.key === "Enter")
                            handleCommitEdit(r.id, "file_name", tempValue);
                          if (e.key === "Escape") {
                            isCancelledRef.current = true;
                            setEditingCell(null);
                          }
                        }}
                        autoFocus
                        className="bg-theme-card-container border border-theme-border-active rounded px-2 py-1 text-theme-text-primary text-xs w-full focus:outline-none focus:ring-1 focus:ring-blue-500 font-semibold"
                      />
                    ) : (
                      <div className="flex items-center justify-between group/fn max-w-xs">
                        <div
                          onClick={(e) => handleCellClick(r, "file_name", e)}
                          className={`px-2 py-1 rounded border border-transparent transition-all truncate flex-1 ${
                            isAdmin || r.user_id === currentUserId
                              ? "cursor-text"
                              : ""
                          } ${
                            editedRecords[r.id]?.file_name !== undefined
                              ? "text-purple-400 border border-purple-500/25 bg-purple-500/5"
                              : ""
                          }`}
                          title={
                            editedRecords[r.id]?.file_name !== undefined
                              ? `Unsaved change: ${editedRecords[r.id].file_name}`
                              : isAdmin || r.user_id === currentUserId
                                ? "Slow click twice to edit name"
                                : ""
                          }
                        >
                          {getCellValue(r, "file_name").replace(
                            / \[(SOLD|UNSOLD)\]$/,
                            "",
                          )}
                        </div>
                        <EntityLink
                          type="quotation"
                          fileName={r.file_name}
                          record={r}
                          variant="inspect-button"
                          className="opacity-0 group-hover/fn:opacity-100 ml-1 shrink-0"
                          title="Quick inspect quotation"
                        />
                      </div>
                    )}
                  </td>

                  {/* Branch Name Cell */}
                  <td className="px-4 py-1.5 text-theme-text-secondary text-center">
                    {editingCell &&
                    editingCell.id === r.id &&
                    editingCell.field === "branch_name" ? (
                      <select
                        value={getCellValue(r, "branch_name")}
                        onChange={(e) =>
                          handleCommitEdit(r.id, "branch_name", e.target.value)
                        }
                        onBlur={(e) => {
                          if (isCancelledRef.current) {
                            isCancelledRef.current = false;
                            return;
                          }
                          handleCommitEdit(r.id, "branch_name", e.target.value);
                        }}
                        onKeyDown={(e) => {
                          if (e.key === "Escape") {
                            isCancelledRef.current = true;
                            setEditingCell(null);
                          }
                        }}
                        autoFocus
                        className="bg-theme-card-container border border-theme-border-active rounded px-1 py-1 text-theme-text-primary text-xs w-full focus:outline-none focus:ring-1 focus:ring-blue-500 cursor-pointer"
                      >
                        {(() => {
                          const defaultBranches = [
                            "ADI",
                            "RIDE",
                            "PRIDE",
                            "PRIDE COMPARE",
                            "AQ",
                            "BC",
                            "GET",
                            "SORT",
                            "BRISTOL",
                            "MK",
                            "BI",
                            "EAZY",
                            "EAZY COMPARE",
                            "NOTTS",
                            "SHEFFIELD",
                            "NN",
                            "MIDDLESURE",
                            "IRESURE",
                            "SWANDRIVE",
                          ];
                          const currentVal = String(getCellValue(r, "branch_name") || "").trim();
                          const options =
                            currentVal && !defaultBranches.includes(currentVal)
                              ? [currentVal, ...defaultBranches]
                              : defaultBranches;
                          return options.map((b) => (
                            <option key={b} value={b}>
                              {b}
                            </option>
                          ));
                        })()}
                      </select>
                    ) : (
                      <div className="flex items-center justify-center group/br mx-auto w-fit">
                        <div
                          onClick={(e) => handleCellClick(r, "branch_name", e)}
                          className={`px-2 py-1 rounded border border-transparent transition-all mx-auto w-fit ${
                            isAdmin || r.user_id === currentUserId
                              ? "cursor-text"
                              : ""
                          } ${
                            editedRecords[r.id]?.branch_name !== undefined
                              ? "text-purple-400 font-semibold border border-purple-500/25 bg-purple-500/5"
                              : ""
                          }`}
                          title={
                            isAdmin || r.user_id === currentUserId
                              ? "Slow click twice to edit branch"
                              : ""
                          }
                        >
                          {getCellValue(r, "branch_name")}
                        </div>
                        {getCellValue(r, "branch_name") && (
                          <EntityLink
                            type="branch"
                            branchName={getCellValue(r, "branch_name")}
                            variant="inspect-button"
                            className="opacity-0 group-hover/br:opacity-100 p-0.5 -ml-1 shrink-0"
                            title={`Filter quotes by ${getCellValue(r, "branch_name")}`}
                          >
                            <Building2 className="w-3 h-3 text-emerald-400" />
                          </EntityLink>
                        )}
                      </div>
                    )}
                  </td>

                  {/* Codename Cell */}
                  <td className="px-4 py-1.5 text-theme-text-primary font-mono text-center">
                    {editingCell &&
                    editingCell.id === r.id &&
                    editingCell.field === "codename" ? (
                      <input
                        type="text"
                        value={tempValue}
                        onChange={(e) => setTempValue(e.target.value)}
                        onBlur={() => {
                          if (isCancelledRef.current) {
                            isCancelledRef.current = false;
                            return;
                          }
                          handleCommitEdit(r.id, "codename", tempValue);
                        }}
                        onKeyDown={(e) => {
                          if (e.key === "Enter")
                            handleCommitEdit(r.id, "codename", tempValue);
                          if (e.key === "Escape") {
                            isCancelledRef.current = true;
                            setEditingCell(null);
                          }
                        }}
                        autoFocus
                        className="bg-theme-page-bg border border-theme-border-active rounded px-2 py-0.5 text-theme-text-primary text-xs w-20 text-center focus:outline-none focus:ring-1 focus:ring-blue-500 font-semibold uppercase"
                      />
                    ) : (
                      <div className="flex items-center justify-center group/cn mx-auto w-fit">
                        {isAdmin ? (
                          <div
                            onDoubleClick={() =>
                              handleCellDoubleClick(r, "codename")
                            }
                            className={`px-2 py-1 rounded border border-transparent transition-all w-fit cursor-text ${
                              editedRecords[r.id]?.codename !== undefined
                                ? "text-purple-400 border border-purple-500/25 bg-purple-500/5"
                                : ""
                            }`}
                            title="Double-click to edit codename"
                          >
                            {getCellValue(r, "codename")}
                          </div>
                        ) : (
                          <EntityLink
                            type="user"
                            userId={r.user_id}
                            username={getCellValue(r, "codename")}
                            variant="custom"
                            className={`px-2 py-1 rounded border border-transparent transition-all w-fit cursor-pointer hover:text-cyan-400 hover:bg-cyan-500/10 ${
                              editedRecords[r.id]?.codename !== undefined
                                ? "text-purple-400 border border-purple-500/25 bg-purple-500/5"
                                : ""
                            }`}
                            title="Click to view user overview"
                          >
                            {getCellValue(r, "codename")}
                          </EntityLink>
                        )}
                        {isAdmin && (
                          <EntityLink
                            type="user"
                            userId={r.user_id}
                            username={getCellValue(r, "codename")}
                            variant="inspect-button"
                            className="opacity-0 group-hover/cn:opacity-100 p-0.5 -ml-1 shrink-0"
                            title="Quick inspect user"
                          />
                        )}
                      </div>
                    )}
                  </td>

                  {/* File Type Cell */}
                  <td className="px-4 py-1.5 min-w-32 text-center">
                    {isSaleSummaryView ? (
                      <div className="flex items-center justify-center">
                        {r.file_name.endsWith(" [SOLD]") ? (
                          <span className="inline-flex items-center whitespace-nowrap text-[11px] font-bold px-3 py-0.5 rounded-full bg-emerald-950/60 text-emerald-400 border border-emerald-500/40 shadow-xs">
                            Sold
                          </span>
                        ) : (
                          <span className="inline-flex items-center whitespace-nowrap text-[11px] font-bold px-3 py-0.5 rounded-full bg-red-950/60 text-red-400 border border-red-500/40 shadow-xs">
                            Unsold
                          </span>
                        )}
                      </div>
                    ) : editingCell &&
                    editingCell.id === r.id &&
                    editingCell.field === "file_type" ? (
                      <select
                        value={getCellValue(r, "file_type")}
                        onChange={(e) =>
                          handleCommitEdit(r.id, "file_type", e.target.value)
                        }
                        onBlur={(e) => {
                          if (isCancelledRef.current) {
                            isCancelledRef.current = false;
                            return;
                          }
                          handleCommitEdit(r.id, "file_type", e.target.value);
                        }}
                        onKeyDown={(e) => {
                          if (e.key === "Escape") {
                            isCancelledRef.current = true;
                            setEditingCell(null);
                          }
                        }}
                        autoFocus
                        className="bg-theme-page-bg border border-theme-border-active rounded px-1 py-1 text-theme-text-primary text-xs w-full focus:outline-none focus:ring-1 focus:ring-blue-500 cursor-pointer"
                      >
                        {(() => {
                          const baseCategories = allowedCategories || [
                            "Quote",
                            "Requote",
                            "Requote Van",
                            "Requote Bike",
                            "Review",
                            "Review Van",
                            "Review Bike",
                            "Individual Review",
                            "Other Site",
                            "Van",
                            "Bike",
                            "Sale",
                          ];
                          // Filter out legacy types ("Review Van", "Review Bike", "Requote Van", "Requote Bike")
                          const filtered = baseCategories.filter(
                            (type) =>
                              type !== "Review Van" &&
                              type !== "Review Bike" &&
                              type !== "Requote Van" &&
                              type !== "Requote Bike"
                          );
                          // Preserve current type if the record already has a legacy type (e.g. Requote Van)
                          if (r.file_type && !filtered.includes(r.file_type)) {
                            filtered.push(r.file_type);
                          }
                          return filtered;
                        })().map((type) => (
                          <option key={type} value={type}>
                            {type}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <div
                        onDoubleClick={() =>
                          handleCellDoubleClick(r, "file_type")
                        }
                        className={`px-2 py-0.5 rounded border border-transparent transition-all mx-auto w-fit ${
                          isAdmin || r.user_id === currentUserId
                            ? "cursor-text"
                            : ""
                        }`}
                        title={
                          isAdmin || r.user_id === currentUserId
                            ? "Double-click to edit file type"
                            : ""
                        }
                      >
                        <span
                          className={`inline-flex items-center whitespace-nowrap text-[11px] font-bold px-2 py-0.5 rounded-full border ${
                            editedRecords[r.id]?.file_type !== undefined
                              ? "bg-purple-950/40 border-purple-500/50 text-purple-400"
                              : getBadgeClass(r.file_type)
                          }`}
                        >
                          {getCellValue(r, "file_type")}
                        </span>
                      </div>
                    )}
                  </td>

                  {/* Save/Action Column */}
                  <td
                    className="p-0 text-right overflow-hidden border-0"
                    style={cellStyle}
                  >
                    <div
                      className="flex justify-end items-center overflow-hidden"
                      style={getInnerStyle("12px", "12px")}
                    >
                      {editedRecords[r.id] ? (
                        savingRows[r.id] ? (
                          <Loader2 className="h-4 w-4 text-blue-500 animate-spin shrink-0" />
                        ) : (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              handleSaveRow(r.id);
                            }}
                            className="p-1 hover:bg-theme-border-input rounded text-blue-500 hover:text-blue-400 transition-all duration-200 cursor-pointer flex items-center justify-center shrink-0"
                            title="Save changes for this row"
                          >
                            <Save className="h-4 w-4" />
                          </button>
                        )
                      ) : (
                        <button
                          type="button"
                          disabled={!isAdmin && r.user_id !== currentUserId}
                          onClick={() => handleSelectRow(r.id)}
                          className={`rounded-full border border-theme-border-active bg-theme-page-bg cursor-pointer h-4 w-4 flex items-center justify-center transition-all duration-300 transform shrink-0 disabled:opacity-20 disabled:cursor-not-allowed ${
                            selectedIds.includes(r.id) ? 'bg-blue-500 border-blue-500' : ''
                          } ${
                            isSelectionMode
                              ? "scale-100 opacity-100"
                              : "scale-0 opacity-0"
                          }`}
                        >
                          {selectedIds.includes(r.id) && (
                            <span className="w-1.5 h-1.5 rounded-full bg-white shrink-0" />
                          )}
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* Premium Glassmorphic Context Menu */}
      {contextMenu &&
        isMounted &&
        createPortal(
          <div
            style={{ top: `${contextMenu.y}px`, left: `${contextMenu.x}px` }}
            className="fixed z-50 backdrop-blur-lg bg-theme-card-bg/95 border border-theme-border-input rounded-xl shadow-2xl p-1 w-36 select-none animate-fadeIn"
          >
            {selectedIds.includes(contextMenu.record.id) ? (
              <button
                onClick={() => handleContextDeselect(contextMenu.record)}
                className="w-full text-left px-3 py-2 text-xs font-semibold text-theme-text-secondary hover:text-theme-text-primary hover:bg-theme-border-input rounded-lg transition-all cursor-pointer flex items-center gap-2"
              >
                <div className="h-2 w-2 rounded-full bg-slate-500 animate-pulse" />
                Deselect
              </button>
            ) : (
              <button
                onClick={() => handleContextSelect(contextMenu.record)}
                className="w-full text-left px-3 py-2 text-xs font-semibold text-theme-text-secondary hover:text-theme-text-primary hover:bg-theme-border-input rounded-lg transition-all cursor-pointer flex items-center gap-2"
              >
                <div className="h-2 w-2 rounded-full bg-blue-500" />
                Select
              </button>
            )}
            <button
              onClick={() => handleContextEdit(contextMenu.record)}
              className="w-full text-left px-3 py-2 text-xs font-semibold text-theme-text-secondary hover:text-theme-text-primary hover:bg-theme-border-input rounded-lg transition-all cursor-pointer flex items-center gap-2"
            >
              <Edit className="h-3.5 w-3.5 text-theme-text-muted" />
              Edit
            </button>
            <button
              onClick={() => handleContextDelete(contextMenu.record)}
              className="w-full text-left px-3 py-2 text-xs font-bold text-red-400 hover:text-red-300 hover:bg-red-950/20 rounded-lg transition-all cursor-pointer flex items-center gap-2"
            >
              <Trash2 className="h-3.5 w-3.5 text-red-500 stroke-2" />
              Delete
            </button>
          </div>,
          document.body,
        )}

      {/* Pagination Controls */}
      {records.length > 0 && (
        <div className="flex flex-col md:flex-row items-center justify-between gap-4 py-2 px-3 bg-theme-card-container/20 border border-theme-border-input/60 rounded-xl">
          <div className="text-xs text-theme-text-muted font-medium">
            Showing{" "}
            <span className="font-semibold text-theme-text-primary">{startIndex}</span>{" "}
            to <span className="font-semibold text-theme-text-primary">{endIndex}</span>{" "}
            of{" "}
            <span className="font-semibold text-theme-text-primary">
              {records.length}
            </span>{" "}
            entries
          </div>

          <div className="flex flex-col sm:flex-row items-center gap-4">
            {/* Show per page selector dropdown */}
            <div className="flex items-center gap-1.5 text-xs text-theme-text-muted">
              <span>Show</span>
              <select
                value={itemsPerPage}
                onChange={(e) => {
                  setItemsPerPage(Number(e.target.value));
                  setCurrentPage(1);
                }}
                className="bg-theme-card-bg border border-theme-border-input text-theme-text-primary rounded-lg py-1 px-2 focus:outline-none focus:ring-1 focus:ring-blue-500 text-xs cursor-pointer hover:bg-theme-border-muted"
              >
                <option value={15}>15</option>
                <option value={30}>30</option>
                <option value={50}>50</option>
                <option value={100}>100</option>
              </select>
              <span>entries</span>
            </div>

            {totalPages > 1 && (
              <div className="flex items-center gap-1.5">
                {/* Jump to First Page */}
                <button
                  onClick={() => setCurrentPage(1)}
                  disabled={currentPage === 1}
                  className="p-2 border border-theme-border-input bg-theme-card-bg/40 hover:bg-theme-border-input hover:text-theme-text-primary text-theme-text-muted rounded-lg transition-all disabled:opacity-30 disabled:cursor-not-allowed disabled:hover:bg-theme-card-bg/40 disabled:hover:text-theme-text-muted cursor-pointer"
                  title="First Page"
                >
                  <ChevronsLeft className="h-4 w-4" />
                </button>

                {/* Previous Page */}
                <button
                  onClick={handlePrevPage}
                  disabled={currentPage === 1}
                  className="p-2 border border-theme-border-input bg-theme-card-bg/40 hover:bg-theme-border-input hover:text-theme-text-primary text-theme-text-muted rounded-lg transition-all disabled:opacity-30 disabled:cursor-not-allowed disabled:hover:bg-theme-card-bg/40 disabled:hover:text-theme-text-muted cursor-pointer"
                  title="Previous Page"
                >
                  <ChevronLeft className="h-4 w-4" />
                </button>

                <div className="flex items-center gap-1">
                  {renderPageNumbers()}
                </div>

                {/* Next Page */}
                <button
                  onClick={handleNextPage}
                  disabled={currentPage === totalPages}
                  className="p-2 border border-theme-border-input bg-theme-card-bg/40 hover:bg-theme-border-input hover:text-theme-text-primary text-theme-text-muted rounded-lg transition-all disabled:opacity-30 disabled:cursor-not-allowed disabled:hover:bg-theme-card-bg/40 disabled:hover:text-theme-text-muted cursor-pointer"
                  title="Next Page"
                >
                  <ChevronRight className="h-4 w-4" />
                </button>

                {/* Jump to Last Page */}
                <button
                  onClick={() => setCurrentPage(totalPages)}
                  disabled={currentPage === totalPages}
                  className="p-2 border border-theme-border-input bg-theme-card-bg/40 hover:bg-theme-border-input hover:text-theme-text-primary text-theme-text-muted rounded-lg transition-all disabled:opacity-30 disabled:cursor-not-allowed disabled:hover:bg-theme-card-bg/40 disabled:hover:text-theme-text-muted cursor-pointer"
                  title="Last Page"
                >
                  <ChevronsRight className="h-4 w-4" />
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
