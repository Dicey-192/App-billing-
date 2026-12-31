/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useMemo, useEffect, useCallback, useRef } from 'react';
import { Sidebar, ViewType } from './components/Navigation';
import { useStorage } from './lib/storage';
import { formatCurrency, generateId, cn, getTenantBillingDetails, formatMonthStr, verifyPreviousBillingCycle } from './lib/utils';
import { createFlatHistoryEntry, getHistoryEntryRows } from './lib/historyExport';
import { Property, Tenant, AppData, PaymentRecord, BillingVerificationIssue } from './types';
import { Plus, Search, Filter, Download, MoreVertical, Trash2, Edit2, AlertCircle, FileText, CheckCircle2, LayoutGrid, List, Home, History, Upload, Users, Undo2, Redo2, Database, Calendar, CreditCard, MessageCircle, Send, ArrowDownUp, Clipboard, ChevronRight, X, Check, Bell, ShieldAlert, Cloud, CloudUpload, ExternalLink, Loader2 } from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { ReceiptTemplate } from './components/ReceiptTemplate';
import { renderReceiptToCanvas, renderReceiptToBlob, canvasToPngBlob, getCachedIssueDates } from './lib/receiptCanvas';
import html2canvas from 'html2canvas';
import NepaliDate from 'nepali-date-converter';
import { LoginScreen } from './components/LoginScreen';
import { DashboardView } from './components/DashboardView';
import { TenantsView } from './components/TenantsView';
import { PaymentsView } from './components/PaymentsView';
import { SettingsView } from './components/SettingsView';
import { BulkReadingsView } from './components/BulkReadingsView';
import { db, AuditDB } from './lib/db';
import { initAuth, googleSignIn, getAccessToken, logout as googleLogout, getFirebaseErrorMessage, setCachedAccessToken } from './lib/googleAuth';
import { uploadBackupToDrive, listBackupsFromDrive, downloadBackupFromDrive, DriveBackupFile } from './lib/googleDrive';

const oklabToRgbString = (L: number, a: number, b: number, alpha: number): string => {
  const l_ = L + 0.3963377774 * a + 0.2158037573 * b;
  const m_ = L - 0.1055613458 * a - 0.0638541728 * b;
  const s_ = L - 0.0894841775 * a - 1.2914855480 * b;

  const l = l_ * l_ * l_;
  const m = m_ * m_ * m_;
  const s = s_ * s_ * s_;

  let r = +4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s;
  let g = -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s;
  let bl = -0.0041960863 * l - 0.7034186147 * m + 1.7076182910 * s;

  const gamma = (x: number) => {
    return x <= 0.0031308 ? 12.92 * x : 1.055 * Math.pow(x, 1 / 2.4) - 0.055;
  };

  const R = Math.max(0, Math.min(255, Math.round(gamma(r) * 255)));
  const G = Math.max(0, Math.min(255, Math.round(gamma(g) * 255)));
  const B = Math.max(0, Math.min(255, Math.round(gamma(bl) * 255)));

  if (isNaN(R) || isNaN(G) || isNaN(B)) {
    return `rgb(128, 128, 128)`;
  }

  if (alpha === 1) {
    return `rgb(${R}, ${G}, ${B})`;
  } else {
    return `rgba(${R}, ${G}, ${B}, ${alpha})`;
  }
};

const convertOklchToRgb = (oklchStr: string): string => {
  const oklchRegex = /oklch\(\s*([0-9.+-]+%?)\s*,?\s*([0-9.+-]+%?)\s*,?\s*([0-9.+-]+(?:deg|rad|turn)?%?)\s*(?:\/\s*([0-9.+-]+%?)|,\s*([0-9.+-]+%?))?\s*\)/gi;

  return oklchStr.replace(oklchRegex, (match, lStr, cStr, hStr, aStr1, aStr2) => {
    try {
      let L = parseFloat(lStr);
      if (lStr.includes('%')) L /= 100;

      let C = parseFloat(cStr);
      if (cStr.includes('%')) C /= 100;

      let H = parseFloat(hStr);
      if (hStr.includes('rad')) {
        H = (parseFloat(hStr) * 180) / Math.PI;
      } else if (hStr.includes('turn')) {
        H = parseFloat(hStr) * 360;
      }

      const aStr = aStr1 || aStr2;
      let alpha = 1;
      if (aStr) {
        alpha = parseFloat(aStr);
        if (aStr.includes('%')) alpha /= 100;
      }

      const hr = (H * Math.PI) / 180;
      const a = C * Math.cos(hr);
      const b = C * Math.sin(hr);

      return oklabToRgbString(L, a, b, alpha);
    } catch {
      return 'rgb(255, 255, 255)';
    }
  });
};

const convertOklabToRgb = (oklabStr: string): string => {
  const oklabRegex = /oklab\(\s*([0-9.+-]+%?)\s*,?\s*([0-9.+-]+%?)\s*,?\s*([0-9.+-]+%?)\s*(?:\/\s*([0-9.+-]+%?)|,\s*([0-9.+-]+%?))?\s*\)/gi;

  return oklabStr.replace(oklabRegex, (match, lStr, oklabA, oklabB, alphaStr1, alphaStr2) => {
    try {
      let L = parseFloat(lStr);
      if (lStr.includes('%')) L /= 100;

      let a = parseFloat(oklabA);
      if (oklabA.includes('%')) a /= 100;

      let b = parseFloat(oklabB);
      if (oklabB.includes('%')) b /= 100;

      const alphaValStr = alphaStr1 || alphaStr2;
      let alpha = 1;
      if (alphaValStr) {
        alpha = parseFloat(alphaValStr);
        if (alphaValStr.includes('%')) alpha /= 100;
      }

      return oklabToRgbString(L, a, b, alpha);
    } catch {
      return 'rgb(255, 255, 255)';
    }
  });
};

const stripUnsupportedFunctions = (cssText: string, funcNames: string[], fallback: string): string => {
  let result = cssText;
  for (const name of funcNames) {
    const searchStr = name + '(';
    let index = result.indexOf(searchStr);
    while (index !== -1) {
      let depth = 1;
      let i = index + searchStr.length;
      while (i < result.length && depth > 0) {
        if (result[i] === '(') {
          depth++;
        } else if (result[i] === ')') {
          depth--;
        }
        i++;
      }
      if (depth === 0) {
        result = result.substring(0, index) + fallback + result.substring(i);
      } else {
        break;
      }
      index = result.indexOf(searchStr);
    }
  }
  return result;
};

const cleanModernColors = (text: string): string => {
  if (!text) return text;
  let temp = text;
  
  // Replace nested var(...) expressions inside modern color functions with a fallback '1'
  try {
    temp = temp.replace(/(oklch|oklab|lab|lch)\(([^()]*|\([^()]*\))*\)/gi, (match) => {
      return match.replace(/var\([^()]*\)/gi, '1');
    });
  } catch (err) {
    console.error('Error pre-processing nested vars:', err);
  }

  if (/oklch/i.test(temp)) {
    temp = convertOklchToRgb(temp);
  }
  if (/oklab/i.test(temp)) {
    temp = convertOklabToRgb(temp);
  }
  
  // Safely strip any unsupported color functions to standard rgb/rgba/gray fallbacks
  temp = stripUnsupportedFunctions(temp, ['oklch', 'oklab', 'lab', 'lch', 'color-mix'], 'rgb(128, 128, 128)');
  
  return temp;
};

// Reusable environment wrapper that sanitizes stylesheets & patches getComputedStyle ONCE per batch
const withSanitizedHtml2CanvasEnv = async <T,>(fn: () => Promise<T>): Promise<T> => {
  const originalGetComputedStyle = window.getComputedStyle;

  window.getComputedStyle = function (elt, pseudoElt) {
    const style = originalGetComputedStyle(elt, pseudoElt);
    return new Proxy(style, {
      get(target, prop) {
        if (prop === 'getPropertyValue') {
          return function (property: string) {
            const val = target.getPropertyValue(property);
            if (typeof val === 'string' && (val.includes('oklch') || val.includes('oklab') || val.includes('lab(') || val.includes('lch('))) {
              return cleanModernColors(val);
            }
            return val;
          };
        }
        const val = target[prop as any];
        if (typeof val === 'string' && (val.includes('oklch') || val.includes('oklab') || val.includes('lab(') || val.includes('lch('))) {
          return cleanModernColors(val);
        }
        if (typeof val === 'function') {
          return (val as any).bind(target);
        }
        return val;
      }
    });
  };

  let combinedCss = '';
  const processStyleSheet = (sheet: CSSStyleSheet) => {
    try {
      const rules = sheet.cssRules || sheet.rules;
      if (!rules) return;
      for (let i = 0; i < rules.length; i++) {
        const rule = rules[i];
        if (rule instanceof CSSImportRule && rule.styleSheet) {
          processStyleSheet(rule.styleSheet);
        } else if (rule.cssText) {
          combinedCss += rule.cssText + '\n';
        }
      }
    } catch {
      // Cross-origin stylesheet rules: skip safely
    }
  };

  const sheets = Array.from(document.styleSheets) as CSSStyleSheet[];
  for (const sheet of sheets) {
    processStyleSheet(sheet);
  }

  const sanitizedCss = cleanModernColors(combinedCss);
  const tempStyle = document.createElement('style');
  tempStyle.id = 'temp-clean-css-rules';
  tempStyle.textContent = sanitizedCss;
  document.head.appendChild(tempStyle);

  Object.defineProperty(document, 'styleSheets', {
    get() {
      return tempStyle.sheet ? [tempStyle.sheet] : [];
    },
    configurable: true
  });

  try {
    return await fn();
  } finally {
    window.getComputedStyle = originalGetComputedStyle;
    delete (document as any).styleSheets;
    tempStyle.remove();
  }
};

// Captures a single element while temporarily positioning it cleanly in viewport
const captureElementWithHtml2Canvas = async (element: HTMLElement, options: any) => {
  const originalPosition = element.style.position;
  const originalLeft = element.style.left;
  const originalTop = element.style.top;
  const originalZIndex = element.style.zIndex;
  const originalVisibility = element.style.visibility;
  const originalTransform = element.style.transform;
  const originalMargin = element.style.margin;

  element.style.setProperty('position', 'fixed', 'important');
  element.style.setProperty('left', '0px', 'important');
  element.style.setProperty('top', '0px', 'important');
  element.style.setProperty('z-index', '-9999', 'important');
  element.style.setProperty('visibility', 'visible', 'important');
  element.style.setProperty('transform', 'none', 'important');
  element.style.setProperty('margin', '0px', 'important');

  try {
    return await html2canvas(element, {
      ...options,
      useCORS: true,
      logging: false,
      backgroundColor: '#FFFFFF',
      scrollX: 0,
      scrollY: 0,
      windowWidth: document.documentElement.offsetWidth,
      windowHeight: document.documentElement.offsetHeight,
    });
  } finally {
    element.style.position = originalPosition;
    element.style.left = originalLeft;
    element.style.top = originalTop;
    element.style.zIndex = originalZIndex;
    element.style.visibility = originalVisibility;
    element.style.transform = originalTransform;
    element.style.margin = originalMargin;
  }
};

const safeHtml2Canvas = async (element: HTMLElement, options: any) => {
  if (document.fonts && document.fonts.ready) {
    try { await document.fonts.ready; } catch {}
  }
  return withSanitizedHtml2CanvasEnv(() => captureElementWithHtml2Canvas(element, options));
};

// Helper to capture receipt element to canvas base64
const captureReceiptBase64 = async (tenantId: string): Promise<string | null> => {
  const element = document.getElementById(`receipt-${tenantId}`);
  if (!element) return null;
  try {
    const canvas = await safeHtml2Canvas(element, { 
      scale: 2, 
      useCORS: true, 
      logging: false,
      backgroundColor: '#FFFFFF'
    });
    return canvas.toDataURL("image/png");
  } catch (err) {
    console.warn(`Failed to capture receipt element for ${tenantId}`, err);
    return null;
  }
};

// Helper to upload base64 receipt to server cache
const uploadReceiptToCache = async (tenantId: string, month: string, base64Image: string): Promise<boolean> => {
  try {
    const res = await fetch('/api/receipts/cache', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ tenantId, month, base64Image })
    });
    return res.ok;
  } catch (err) {
    console.warn(`Failed to upload cached receipt for ${tenantId}`, err);
    return false;
  }
};

// Background pre-cacher function
const preCacheReceipts = async (tenantsList: any[], monthName: string) => {
  if (!tenantsList || tenantsList.length === 0) return;
  const activeMonth = monthName || 'Current Cycle';
  try {
    const checkRes = await fetch('/api/receipts/check-cache', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ tenantIds: tenantsList.map(t => t.id), month: activeMonth })
    });
    if (!checkRes.ok) return;
    const { missingTenantIds } = await checkRes.json();
    if (!missingTenantIds || missingTenantIds.length === 0) return;

    for (const tid of missingTenantIds) {
      const b64 = await captureReceiptBase64(tid);
      if (b64) {
        await uploadReceiptToCache(tid, activeMonth, b64);
      }
    }
  } catch (err) {
    // Non-blocking background error fallback
  }
};

import JSZip from 'jszip';
import { saveAs } from 'file-saver';

import { PropertyModal, TenantModal, BatchReadingModal, HistoryDetailModal, BulkTableModal, PaymentModal, TenantProfileModal, BillingVerificationModal, RolloverPromptModal } from './components/Modals';

export default function App() {
  // Step-by-step backward redirection & history stack tracking
  const [currentView, setCurrentViewRaw] = useState<ViewType>('dashboard');
  const [viewingTenantId, setViewingTenantIdRaw] = useState<string | null>(null);

  const navStateRef = useRef<{
    step: number;
    view: ViewType;
    viewingTenantId: string | null;
    hasModal: boolean;
  }>({
    step: 0,
    view: 'dashboard',
    viewingTenantId: null,
    hasModal: false,
  });

  const { data, properties, tenants, history, auditLogs, supportMasterOverrideMode, addProperty, updateProperty, deleteProperty, addTenant, updateTenant, updateTenants, deleteTenant, addHistory, addManyHistory, rollover, setActiveMonth, dismissRollover, updateHistoryTenant, cleanOldHistory, restoreData, quotaUsage, dataStats, setData, recalculateBalances, addAuditLog, toggleSupportMasterMode, clearAuditLogs, isLoading, calendarSystem, setCalendarSystem, confirmAndGenerateBill } = useStorage();

  // Authentication role states
  const [currentUser, setCurrentUser] = useState<{ email: string; role: 'owner' | 'manager' | 'accountant' | 'readonly' } | null>(() => {
    try {
      const savedUser = localStorage.getItem('rentflo_current_user') || localStorage.getItem('artha_current_user');
      return savedUser ? JSON.parse(savedUser) : null;
    } catch {
      return null;
    }
  });

  useEffect(() => {
    try {
      if (currentUser) {
        localStorage.setItem('rentflo_current_user', JSON.stringify(currentUser));
      } else {
        localStorage.removeItem('rentflo_current_user');
      }
    } catch (e) {
      console.error('[App] Failed to save user session:', e);
    }
  }, [currentUser]);
  const [isRollingOver, setIsRollingOver] = useState(false);
  const [hasBackup, setHasBackup] = useState(false);
  const [showAlertsDropdown, setShowAlertsDropdown] = useState(false);
  const [showPalette, setShowPalette] = useState(false);
  const [paletteQuery, setPaletteQuery] = useState('');

  // Modals state
  const [profileModal, setProfileModal] = useState<{ open: boolean; tenant?: Tenant; property?: Property }>({ open: false });
  const [propertyModal, setPropertyModal] = useState<{ open: boolean; data?: Property }>({ open: false });
  const [tenantModal, setTenantModal] = useState<{ open: boolean; data?: Tenant; propertyId?: string }>({ open: false });
  const [paymentModal, setPaymentModal] = useState<{ open: boolean; tenant?: Tenant; property?: Property }>({ open: false });
  const [batchModal, setBatchModal] = useState<{ open: boolean; tenants: Tenant[] }>({ open: false, tenants: [] });
  const [bulkTableModal, setBulkTableModal] = useState<{ open: boolean }>({ open: false });
  const [historyModal, setHistoryModal] = useState<{ open: boolean; data?: any }>({ open: false });
  const [rolloverPrompt, setRolloverPrompt] = useState<{ open: boolean; month: string }>({ open: false, month: '' });

  const closeAllModals = useCallback(() => {
    setProfileModal({ open: false });
    setPropertyModal({ open: false });
    setTenantModal({ open: false });
    setPaymentModal({ open: false });
    setBatchModal({ open: false, tenants: [] });
    setBulkTableModal({ open: false });
    setHistoryModal({ open: false });
    setRolloverPrompt({ open: false, month: '' });
    setShowAlertsDropdown(false);
    setShowPalette(false);
  }, []);

  const navigateTo = useCallback((nextView: ViewType, nextTenantId: string | null = null) => {
    if (
      navStateRef.current.view === nextView &&
      navStateRef.current.viewingTenantId === nextTenantId &&
      !navStateRef.current.hasModal
    ) {
      return;
    }

    const nextStep = navStateRef.current.step + 1;
    const historyState = {
      app: 'rentflo',
      step: nextStep,
      view: nextView,
      viewingTenantId: nextTenantId,
      hasModal: false,
    };

    try {
      window.history.pushState(historyState, '');
    } catch (e) {
      console.error('[Navigation] pushState error:', e);
    }

    navStateRef.current = historyState;
    setCurrentViewRaw(nextView);
    setViewingTenantIdRaw(nextTenantId);
    closeAllModals();
  }, [closeAllModals]);

  const handleGoBack = useCallback(() => {
    if (navStateRef.current.step > 0) {
      window.history.back();
    } else {
      closeAllModals();
      setViewingTenantIdRaw(null);
      setCurrentViewRaw('dashboard');
    }
  }, [closeAllModals]);

  // Sync browser back/forward and hardware Back events
  useEffect(() => {
    const initialRootState = {
      app: 'rentflo',
      step: 0,
      view: 'dashboard',
      viewingTenantId: null,
      hasModal: false,
    };

    try {
      if (!window.history.state || window.history.state.app !== 'rentflo') {
        window.history.replaceState(initialRootState, '');
      } else {
        navStateRef.current = window.history.state;
        if (window.history.state.view) setCurrentViewRaw(window.history.state.view);
        if (window.history.state.viewingTenantId) setViewingTenantIdRaw(window.history.state.viewingTenantId);
      }
    } catch (e) {
      console.error('[Navigation] init state error:', e);
    }

    const onPopState = (event: PopStateEvent) => {
      const state = event.state;

      // If state is not our app or is empty, user is at the root and wants to exit/go back externally
      if (!state || state.app !== 'rentflo') {
        return;
      }

      navStateRef.current = state;

      // If we stepped back to a state without modal, close any open modal
      if (!state.hasModal) {
        closeAllModals();
      }

      // Restore viewingTenantId (e.g. Back from tenant statement to tenant list)
      setViewingTenantIdRaw(state.viewingTenantId || null);

      // Restore active view (e.g. Back from Bulk Readings to Tenants)
      if (state.view) {
        setCurrentViewRaw(state.view);
      }
    };

    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, [closeAllModals]);

  const setView = navigateTo;
  const [selectedTenantIds, setSelectedTenantIds] = useState<Set<string>>(new Set());
  const [isBulkSending, setIsBulkSending] = useState(false);
  const [bulkProgress, setBulkProgress] = useState(0);
  const [processingId, setProcessingId] = useState<string | null>(null);

  const [bulkProcessing, setBulkProcessing] = useState(false);
  const bulkProgressTextRef = useRef<HTMLParagraphElement | null>(null);

  // Mandatory Billing Cycle Cross-Check Verification States
  const [verificationErrors, setVerificationErrors] = useState<BillingVerificationIssue[] | null>(null);
  const [pendingRolloverMonth, setPendingRolloverMonth] = useState<string | null>(null);

  const handleAutoFixVerification = () => {
    if (!verificationErrors || verificationErrors.length === 0) return;

    const updates: { id: string; updates: Partial<Tenant> }[] = [];
    
    for (const err of verificationErrors) {
      const t = tenants.find(tenant => tenant.id === err.tenantId);
      if (!t) continue;
      const prop = properties.find(p => p.id === t.propertyId);
      if (!prop) continue;

      const recordedPaymentsSum = (t.payments || []).reduce((acc, p) => acc + (p.amount || 0), 0);
      const billing = getTenantBillingDetails(t, prop);

      let truePaid = recordedPaymentsSum;
      let currentPayments = [...(t.payments || [])];

      if (currentPayments.length === 0 && (t.paidAmount || 0) > 0) {
        truePaid = t.paidAmount || 0;
        const initialRecord: PaymentRecord = {
          id: generateId(),
          amount: truePaid,
          date: Date.now(),
          note: 'Sync Recreated Payment Record',
          remainingBalance: Math.max(0, billing.totalDue - truePaid)
        };
        currentPayments = [initialRecord];
      }

      let truePreviousDues = t.previousDues;
      if (history && history.length > 0) {
        const propertyHistory = history.filter(
          h => h.propertyId === t.propertyId && !String(h.id || '').startsWith('bill_')
        );
        if (propertyHistory.length > 0 && t.manualOverrides?.openingBalance === undefined) {
          const lastEntry = propertyHistory[0];
          const flatRow = getHistoryEntryRows(lastEntry, properties).find(r => r.tenantId === t.id);
          if (flatRow) {
            truePreviousDues = flatRow.outstandingBalance;
          }
        }
      }

      const newTotalDue = Math.max(
        0,
        billing.baseRent +
          billing.electricityCharges +
          billing.waterCharges +
          billing.otherFees +
          truePreviousDues -
          billing.advance
      );
      const isFullyPaid = truePaid >= newTotalDue;

      let runningPaid = 0;
      const fixedPayments = currentPayments.map(p => {
        runningPaid += p.amount;
        return {
          ...p,
          remainingBalance: Math.max(0, newTotalDue - runningPaid)
        };
      });

      updates.push({
        id: t.id,
        updates: {
          previousDues: truePreviousDues,
          paidAmount: truePaid,
          isPaid: isFullyPaid,
          payments: fixedPayments,
          manualOverrides: t.manualOverrides ? {
            ...t.manualOverrides,
            openingBalance: truePreviousDues,
            paidAmount: truePaid,
            isPaid: isFullyPaid
          } : undefined
        }
      });
    }

    if (updates.length > 0) {
      updateTenants(updates);
      showToast(`Successfully auto-fixed and synchronized records for ${updates.length} tenant(s)!`);
      setVerificationErrors(null);

      if (pendingRolloverMonth !== null) {
        const monthToRun = pendingRolloverMonth;
        setPendingRolloverMonth(null);
        setTimeout(() => {
          handleRollover(monthToRun);
        }, 300);
      }
    }
  };

  // Background pre-caching disabled to prevent blocking main-thread html2canvas loops
  // after every tenant edit; receipts are rendered live on-demand using bundled ES modules.

  const downloadReceipt = async (tenant: any) => {
    const liveTenant = tenants.find((t: any) => t.id === tenant.id) || tenant;
    const prop = properties.find((p: any) => p.id === liveTenant.propertyId);
    if (!prop) {
      showToast(`Property not found for ${liveTenant.name}.`);
      return;
    }

    setProcessingId(liveTenant.id);
    const activeMonth = data.activeMonth || 'Current Cycle';
    const cleanName = (liveTenant.name || 'Tenant').replace(/\s+/g, '_');
    const filename = `receipt_${cleanName}_${liveTenant.roomNumber}.png`;

    try {
      if (document.fonts && document.fonts.ready) {
        try { await document.fonts.ready; } catch {}
      }

      // Direct offscreen Canvas render: ~3ms, zero DOM reflow, zero flicker
      const { blob, data: receiptData } = await renderReceiptToBlob(prop, liveTenant, activeMonth, 3);
      if (!blob || blob.size === 0) throw new Error('Canvas PNG render failed');

      // Validate payment received against billing record
      const paymentsArraySum = (Array.isArray(liveTenant.payments) && liveTenant.payments.length > 0)
        ? liveTenant.payments.reduce((sum: number, p: any) => sum + (Number(p?.amount) || 0), 0)
        : 0;
      const directPaid = typeof liveTenant.paidAmount === 'number' ? liveTenant.paidAmount : 0;
      const overridePaid = typeof liveTenant.manualOverrides?.paidAmount === 'number' ? liveTenant.manualOverrides.paidAmount : 0;
      const expectedPaid = Math.max(paymentsArraySum, directPaid, overridePaid);

      if (expectedPaid > 0 && receiptData.paidVal < expectedPaid) {
        console.error(`[Receipt Validation Error] Payment mismatch for ${liveTenant.name}: expected payment ₹${expectedPaid}, but statement showed ₹${receiptData.paidVal}. Blocking download.`);
        showToast(`Statement blocked: Payment mismatch for ${liveTenant.name}.`);
        return;
      }

      saveAs(blob, filename);
    } catch (e) {
      console.error("Download failed for tenant:", liveTenant.name, e);
      showToast(`Failed to generate receipt for ${liveTenant.name}.`);
    } finally {
      setProcessingId(null);
    }
  };

  const getReceiptIdHelper = (tenantId: string, monthName: string) => {
    let hash = 0;
    const str = tenantId + monthName;
    for (let i = 0; i < str.length; i++) {
      hash = (hash << 5) - hash + str.charCodeAt(i);
      hash |= 0;
    }
    return Math.abs(hash % 90000) + 10000;
  };

  function handleBulkPrint() {
    const targets = selectedTenantIds && selectedTenantIds.size > 0 
      ? tenants.filter((t: any) => selectedTenantIds.has(t.id))
      : tenants;
    
    if (targets.length === 0) {
      showToast("No receipts found to print.");
      return;
    }

    const iframe = document.createElement('iframe');
    iframe.style.position = 'fixed';
    iframe.style.right = '0';
    iframe.style.bottom = '0';
    iframe.style.width = '0';
    iframe.style.height = '0';
    iframe.style.border = '0';
    document.body.appendChild(iframe);

    const iframeDoc = iframe.contentWindow || iframe.contentDocument;
    if (!iframeDoc) {
      showToast("Failed to build printing frame.");
      return;
    }

    let stylesAndFontsHead = '';
    stylesAndFontsHead += `<link rel="preconnect" href="https://fonts.googleapis.com">\n`;
    stylesAndFontsHead += `<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>\n`;
    stylesAndFontsHead += `<link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800;900&family=JetBrains+Mono:wght@400;500;600;700&display=swap" rel="stylesheet">\n`;
    
    // Extract actual active CSS rules including programmatically injected CSSOM rules (like Vite/Tailwind inserts)
    let combinedPrintCss = '';
    const processPrintStyleSheet = (sheet: CSSStyleSheet) => {
      try {
        const rules = sheet.cssRules || sheet.rules;
        if (!rules) return;
        for (let i = 0; i < rules.length; i++) {
          const rule = rules[i];
          if (rule instanceof CSSImportRule && rule.styleSheet) {
            processPrintStyleSheet(rule.styleSheet);
          } else if (rule.cssText) {
            combinedPrintCss += rule.cssText + '\n';
          }
        }
      } catch (e) {
        // Ignore cross-origin stylesheet permission issues
      }
    };

    const activeSheets = Array.from(document.styleSheets) as CSSStyleSheet[];
    for (const sheet of activeSheets) {
      processPrintStyleSheet(sheet);
    }

    const sanitizedPrintCss = cleanModernColors(combinedPrintCss);
    stylesAndFontsHead += `<style>${sanitizedPrintCss}</style>\n`;

    const receiptsPagesHTML = targets.map((tenant: any) => {
      const element = document.getElementById(`receipt-${tenant.id}`);
      if (!element) return '';
      const clone = element.cloneNode(true) as HTMLElement;
      clone.style.width = '100%';
      clone.style.maxWidth = '800px';
      clone.style.margin = '0 auto';
      clone.style.boxShadow = 'none';
      clone.style.border = '1px solid #CBD5E1';
      clone.style.padding = '24px';
      return `<div class="print-page receipt-page-wrapper" style="page-break-after: always; break-after: page; margin-bottom: 40px; background: #FFFFFF; padding: 20px;">
        ${clone.outerHTML}
      </div>`;
    }).join('\n');

    const printHTML = `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <title>Print Receipts</title>
  ${stylesAndFontsHead}
  <style>
    body {
      background-color: #FFFFFF !important;
      color: #0F172A !important;
      margin: 0 !important;
      padding: 0 !important;
    }
    .print-page {
      page-break-after: always !important;
      break-after: page !important;
    }
    @media print {
      body {
        background-color: #FFFFFF !important;
        color: #0F172A !important;
      }
      .receipt-page-wrapper {
        border: none !important;
        padding: 0 !important;
        margin: 0 !important;
        background: #FFFFFF !important;
      }
      .receipt-card {
        border: 1px solid #E5E7EB !important;
        box-shadow: none !important;
        background: #FFFFFF !important;
        color: #0A0A0A !important;
        padding: 24px 20px !important;
        width: 380px !important;
        min-width: 380px !important;
        max-width: 380px !important;
        margin: 0 auto !important;
      }
    }
  </style>
</head>
<body>
  ${receiptsPagesHTML}
  <script>
    window.onload = function() {
      setTimeout(function() {
        window.focus();
        window.print();
        setTimeout(function() {
          window.frameElement.remove();
        }, 1000);
      }, 500);
    };
  </script>
</body>
</html>`;

    const doc = (iframe.contentWindow?.document || (iframe.contentDocument as Document));
    doc.open();
    doc.write(printHTML);
    doc.close();
  }

  async function handleBulkDownload() {
    if (bulkProcessing) return;

    // 1. Synchronous snapshot from memory (zero DB/API calls inside the loop)
    const activeMonth = data.activeMonth || 'Current Cycle';
    const propMap = new Map<string, Property>();
    for (let i = 0; i < properties.length; i++) {
      propMap.set(properties[i].id, properties[i]);
    }
    const rawTargets = selectedTenantIds && selectedTenantIds.size > 0
      ? tenants.filter((t: any) => selectedTenantIds.has(t.id))
      : [...tenants];

    const targets = rawTargets
      .map((t: any) => ({ tenant: t, prop: propMap.get(t.propertyId) }))
      .filter((entry): entry is { tenant: Tenant; prop: Property } => Boolean(entry.prop));

    if (targets.length === 0) {
      showToast('No receipts found to download.');
      return;
    }

    // Flip toast visible ONCE (no per-tenant setState calls anywhere in the loop)
    setBulkProcessing(true);

    try {
      // Wait for webfonts and let the static toast paint once
      if (document.fonts && document.fonts.ready) {
        try { await document.fonts.ready; } catch {}
      }
      await new Promise<void>(r => requestAnimationFrame(() => r()));

      const setProgressDirect = (text: string) => {
        if (bulkProgressTextRef.current) {
          bulkProgressTextRef.current.textContent = text;
        }
      };

      setProgressDirect(`Generating 0/${targets.length}...`);

      const cachedDates = getCachedIssueDates();
      const zip = new JSZip();
      let addedCount = 0;
      const CHUNK_SIZE = 8;

      // 2. Render directly to offscreen canvases + parallel binary PNG Blob encoding (zero DOM reflow, zero base64)
      for (let start = 0; start < targets.length; start += CHUNK_SIZE) {
        const chunk = targets.slice(start, start + CHUNK_SIZE);

        const rendered = chunk.map(({ tenant: t, prop }) => {
          try {
            const canvas = renderReceiptToCanvas(prop, t, activeMonth, 3, cachedDates);
            return { tenant: t, canvas };
          } catch (err) {
            console.warn(`Skipping receipt for ${t.name}:`, err);
            return { tenant: t, canvas: null as HTMLCanvasElement | null };
          }
        });

        const blobs = await Promise.all(
          rendered.map(async ({ tenant: t, canvas }) => {
            if (!canvas) return null;
            try {
              const blob = await canvasToPngBlob(canvas);
              return { tenant: t, blob };
            } finally {
              // Free canvas memory immediately
              canvas.width = 0;
              canvas.height = 0;
            }
          })
        );

        for (let i = 0; i < blobs.length; i++) {
          const item = blobs[i];
          if (item && item.blob && item.blob.size > 0) {
            const cleanName = String(item.tenant.name || 'Tenant').replace(/[^a-zA-Z0-9_-]/g, '_');
            const cleanRoom = String(item.tenant.roomNumber || 'NA').replace(/[^a-zA-Z0-9_-]/g, '_');
            const inv = getReceiptIdHelper(item.tenant.id, activeMonth);
            zip.file(`receipt_${cleanName}_${cleanRoom}_${inv}.png`, item.blob);
            addedCount++;
          }
        }

        const done = Math.min(start + chunk.length, targets.length);
        setProgressDirect(`Generating ${done}/${targets.length}...`);

        // Single paint yield between chunks so toast updates smoothly without blocking
        if (done < targets.length) {
          await new Promise<void>(r => requestAnimationFrame(() => r()));
        }
      }

      if (addedCount === 0) {
        throw new Error('Could not render any receipt images.');
      }

      setProgressDirect(`Packaging ZIP (${addedCount} receipts)...`);

      // 3. STORE compression (PNGs are already compressed — avoids huge CPU delay!)
      const zipBlob = await zip.generateAsync({
        type: 'blob',
        compression: 'STORE',
        mimeType: 'application/zip'
      });

      if (!zipBlob || zipBlob.size === 0) {
        throw new Error('Generated ZIP archive is empty.');
      }

      const dateStr = new Date().toISOString().split('T')[0];
      const zipFilename = `Rentflo_Receipts_${dateStr}.zip`;
      let downloaded = false;

      // 4. Single fast anchor download (production-safe on Vercel & mobile)
      try {
        const objectUrl = URL.createObjectURL(zipBlob);
        const link = document.createElement('a');
        link.href = objectUrl;
        link.download = zipFilename;
        link.style.display = 'none';
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        setTimeout(() => URL.revokeObjectURL(objectUrl), 5000);
        downloaded = true;
      } catch (anchorErr) {
        console.warn('Anchor download failed, trying Web Share / fallback:', anchorErr);
      }

      if (!downloaded && typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
        try {
          const zipFile = new File([zipBlob], zipFilename, { type: 'application/zip' });
          if (typeof navigator.canShare === 'function' && navigator.canShare({ files: [zipFile] })) {
            await navigator.share({
              files: [zipFile],
              title: 'Rentflo Receipts Backup'
            });
            downloaded = true;
          }
        } catch (shareErr) {
          console.warn('Web Share fallback cancelled or failed:', shareErr);
        }
      }

      if (!downloaded) {
        saveAs(zipBlob, zipFilename);
      }

      showToast(`Downloaded ${addedCount} receipt${addedCount === 1 ? '' : 's'} as ZIP`);
    } catch (e: any) {
      console.error('Bulk download failed', e);
      showToast(e?.message ? `Backup failed: ${e.message}` : 'Bulk download failed.');
    } finally {
      setBulkProcessing(false);
    }
  }

  // Google Auth & Drive States
  const [isSimulatedCloud, setIsSimulatedCloud] = useState<boolean>(() => {
    try {
      return localStorage.getItem('rentflo_simulated_cloud') === 'true';
    } catch {
      return false;
    }
  });

  const [googleUser, setGoogleUser] = useState<any>(() => {
    try {
      if (localStorage.getItem('rentflo_simulated_cloud') === 'true') {
        return { email: 'simulated-sandbox-user@rentflo.com', name: 'Simulated User' };
      }
    } catch {}
    return null;
  });

  const [googleToken, setGoogleToken] = useState<string | null>(() => {
    try {
      if (localStorage.getItem('rentflo_simulated_cloud') === 'true') {
        return 'simulated-token';
      }
    } catch {}
    return null;
  });

  const [googleBackups, setGoogleBackups] = useState<DriveBackupFile[]>([]);
  const [isDriveBackingUp, setIsDriveBackingUp] = useState(false);
  const [isDriveLoadingBackups, setIsDriveLoadingBackups] = useState(false);
  const [isDriveRestoring, setIsDriveRestoring] = useState(false);
  const [googleAuthError, setGoogleAuthError] = useState<string | null>(null);

  // Initialize Google Auth listener
  useEffect(() => {
    if (isSimulatedCloud) return;
    const unsubscribe = initAuth(
      (user, token) => {
        setGoogleUser(user);
        setGoogleToken(token);
        setCurrentUser({ email: user.email || 'authenticated-user@nexum.com', role: 'owner' });
      },
      () => {
        setGoogleUser(null);
        setGoogleToken(null);
      }
    );
    return () => unsubscribe();
  }, [isSimulatedCloud]);

  const handleToggleSimulatedCloud = (enabled: boolean) => {
    setIsSimulatedCloud(enabled);
    if (enabled) {
      localStorage.setItem('rentflo_simulated_cloud', 'true');
      const mockUser = { email: 'simulated-sandbox-user@rentflo.com', name: 'Simulated User' };
      setGoogleUser(mockUser);
      setGoogleToken('simulated-token');
      setCurrentUser({ email: 'simulated-sandbox-user@rentflo.com', role: 'owner' });
      showToast('Simulated Cloud Sandbox activated!');
      setTimeout(() => {
        setIsDriveLoadingBackups(true);
        try {
          const stored = localStorage.getItem('rentflo_simulated_drive_backups');
          const list = stored ? JSON.parse(stored) : [];
          setGoogleBackups(list);
        } catch (err) {
          console.error(err);
        } finally {
          setIsDriveLoadingBackups(false);
        }
      }, 50);
    } else {
      localStorage.removeItem('rentflo_simulated_cloud');
      setGoogleUser(null);
      setGoogleToken(null);
      setGoogleBackups([]);
      setGoogleAuthError(null);
      showToast('Simulated Cloud Sandbox deactivated.');
    }
  };

  // Fetch Google Drive backups list automatically when token becomes available
  const fetchDriveBackups = async (token = googleToken) => {
    if (isSimulatedCloud) {
      setIsDriveLoadingBackups(true);
      try {
        const stored = localStorage.getItem('rentflo_simulated_drive_backups');
        const list = stored ? JSON.parse(stored) : [];
        setGoogleBackups(list);
      } catch (err) {
        console.error('[App] Simulated list failed:', err);
      } finally {
        setIsDriveLoadingBackups(false);
      }
      return;
    }
    const activeToken = token || googleToken;
    if (!activeToken) return;
    setIsDriveLoadingBackups(true);
    try {
      const files = await listBackupsFromDrive(activeToken);
      setGoogleBackups(files);
    } catch (err: any) {
      console.error('[App] listBackupsFromDrive failed:', err);
      const isAuthError = err.message?.includes('401') || err.toString()?.includes('401') || err.message?.includes('UNAUTHENTICATED') || err.toString()?.includes('UNAUTHENTICATED');
      if (isAuthError) {
        setGoogleToken(null);
        setCachedAccessToken(null);
        showToast('Google Drive session expired. Please connect again to refresh.');
      } else {
        showToast('Failed to fetch backups from Google Drive.');
      }
    } finally {
      setIsDriveLoadingBackups(false);
    }
  };

  useEffect(() => {
    if (googleToken) {
      fetchDriveBackups(googleToken);
    } else {
      setGoogleBackups([]);
    }
  }, [googleToken, isSimulatedCloud]);

  const handleGoogleSignIn = async () => {
    try {
      setGoogleAuthError(null);
      const result = await googleSignIn();
      if (result) {
        setGoogleUser(result.user);
        setGoogleToken(result.accessToken);
        setCurrentUser({ email: result.user.email || 'authenticated-user@nexum.com', role: 'owner' });
        showToast('Successfully signed in with Google!');
        await fetchDriveBackups(result.accessToken);
      }
    } catch (err: any) {
      console.error('[App] Google login failed:', err);
      const errMsg = getFirebaseErrorMessage(err);
      setGoogleAuthError(errMsg);
      showToast('Google Sign-In failed.');
    }
  };

  const handleGoogleLogout = async () => {
    if (isSimulatedCloud) {
      handleToggleSimulatedCloud(false);
      return;
    }
    try {
      await googleLogout();
      setGoogleUser(null);
      setGoogleToken(null);
      setGoogleBackups([]);
      setGoogleAuthError(null);
      setCurrentUser(null);
      showToast('Signed out of Google account.');
    } catch (err) {
      console.error('[App] Logout error:', err);
    }
  };

  const handleBackupToDrive = async () => {
    if (isSimulatedCloud) {
      setIsDriveBackingUp(true);
      await new Promise((resolve) => setTimeout(resolve, 800));
      try {
        const stored = localStorage.getItem('rentflo_simulated_drive_backups');
        const list = stored ? JSON.parse(stored) : [];
        const newBackup = {
          id: 'sim-' + Date.now(),
          name: `rentflo_backup_${new Date().toISOString().replace(/[:.]/g, '-')}.json`,
          createdTime: new Date().toISOString(),
          size: (JSON.stringify(data).length / 1024).toFixed(1) + ' KB',
          data: JSON.stringify(data)
        };
        list.unshift(newBackup);
        localStorage.setItem('rentflo_simulated_drive_backups', JSON.stringify(list));
        showToast('Snapshot backup successful! (Simulated Drive)');
        setGoogleBackups(list);
      } catch (err) {
        console.error('Simulated backup failed:', err);
        showToast('Simulated backup failed.');
      } finally {
        setIsDriveBackingUp(false);
      }
      return;
    }
    if (!googleToken) {
      showToast('Please sign in with Google first.');
      return;
    }
    setIsDriveBackingUp(true);
    try {
      const res = await uploadBackupToDrive(googleToken, data);
      showToast('Snapshot backup successful!');
      await fetchDriveBackups(googleToken);
    } catch (err: any) {
      console.error('[App] handleBackupToDrive error:', err);
      const isAuthError = err.message?.includes('401') || err.toString()?.includes('401') || err.message?.includes('UNAUTHENTICATED') || err.toString()?.includes('UNAUTHENTICATED');
      if (isAuthError) {
        setGoogleToken(null);
        setCachedAccessToken(null);
        showToast('Google Drive session expired. Please connect again.');
      } else {
        showToast('Google Drive cloud backup failed.');
      }
    } finally {
      setIsDriveBackingUp(false);
    }
  };

  const handleRestoreFromDrive = async (fileId: string, filename: string) => {
    if (isSimulatedCloud) {
      if (!confirm(`Are you absolutely sure you want to restore the backup '${filename}' from Simulated Cloud? This will overwrite all current system data.`)) {
        return;
      }
      setIsDriveRestoring(true);
      await new Promise((resolve) => setTimeout(resolve, 600));
      try {
        const stored = localStorage.getItem('rentflo_simulated_drive_backups');
        const list = stored ? JSON.parse(stored) : [];
        const found = list.find((b: any) => b.id === fileId);
        if (!found) {
          throw new Error('Simulated file not found');
        }
        const parsed = JSON.parse(found.data);
        const success = await restoreData(parsed);
        if (success) {
          showToast('System data restored from Simulated Cloud!');
        } else {
          showToast('Failed to apply backup data.');
        }
      } catch (err: any) {
        console.error('Simulated restore failed:', err);
        showToast('Simulated restore failed.');
      } finally {
        setIsDriveRestoring(false);
      }
      return;
    }
    if (!googleToken) {
      showToast('Please sign in with Google first.');
      return;
    }
    if (!confirm(`Are you absolutely sure you want to restore the backup '${filename}' from Google Drive? This will overwrite all current system data.`)) {
      return;
    }
    setIsDriveRestoring(true);
    try {
      const remoteData = await downloadBackupFromDrive(googleToken, fileId);
      if (remoteData && (remoteData.properties || remoteData.tenants || remoteData.activeMonth)) {
        const ok = await restoreData(remoteData);
        if (ok) {
          showToast('System data restored from Google Drive!');
        } else {
          showToast('Failed to apply backup data.');
        }
      } else {
        throw new Error('Retrieved backup JSON is invalid or incomplete.');
      }
    } catch (err: any) {
      console.error('[App] handleRestoreFromDrive error:', err);
      const isAuthError = err.message?.includes('401') || err.toString()?.includes('401') || err.message?.includes('UNAUTHENTICATED') || err.toString()?.includes('UNAUTHENTICATED');
      if (isAuthError) {
        setGoogleToken(null);
        setCachedAccessToken(null);
        showToast('Google Drive session expired. Please connect again.');
      } else {
        showToast(`Restore failed: ${err.message || err}`);
      }
    } finally {
      setIsDriveRestoring(false);
    }
  };

  // Check Backup on mount
  useEffect(() => {
    db.get('ROLLOVER_BACKUP').then(b => setHasBackup(!!b));
  }, []);

  // State Diff Typings & State Mutators
  interface StateDiff {
    path: string;
    oldVal: any;
    newVal: any;
    timestamp: number;
  }

  const [beforeSnapshot, setBeforeSnapshot] = useState<AppData | null>(null);
  const [undoStack, setUndoStack] = useState<StateDiff[][]>([]);
  const [redoStack, setRedoStack] = useState<StateDiff[][]>([]);

  function setDeepValue(obj: any, path: string, val: any) {
    const parts = path.split('.');
    let current = obj;
    for (let i = 0; i < parts.length - 1; i++) {
      let part = parts[i];
      const arrayMatch = part.match(/^(\w+)\[([^\]]+)\]$/);
      if (arrayMatch) {
        const [, field, id] = arrayMatch;
        const arr = current[field];
        if (Array.isArray(arr)) {
          const item = arr.find((x: any) => x.id === id);
          if (item) current = item;
          else return;
        } else return;
      } else {
        if (!current[part]) current[part] = {};
        current = current[part];
      }
    }
    const lastPart = parts[parts.length - 1];
    current[lastPart] = val;
  }

  function computeStateDiff(oldState: AppData, newState: AppData): StateDiff[] {
    const diffs: StateDiff[] = [];
    const timestamp = Date.now();
    if (oldState.activeMonth !== newState.activeMonth) {
      diffs.push({ path: 'activeMonth', oldVal: oldState.activeMonth, newVal: newState.activeMonth, timestamp });
    }
    const oldProps = oldState.properties || [];
    const newProps = newState.properties || [];
    const propFields: (keyof Property)[] = ['name', 'address', 'electricRate', 'waterRate', 'defaultExpenses'];
    newProps.forEach(np => {
      const op = oldProps.find(p => p.id === np.id);
      if (op) {
        propFields.forEach(field => {
          if (JSON.stringify(op[field]) !== JSON.stringify(np[field])) {
            diffs.push({
              path: `properties[${np.id}].${String(field)}`,
              oldVal: structuredClone(op[field]),
              newVal: structuredClone(np[field]),
              timestamp
            });
          }
        });
      }
    });
    const oldTenants = oldState.tenants || [];
    const newTenants = newState.tenants || [];
    const tenantFields: (keyof Tenant)[] = [
      'name', 'roomNumber', 'rent', 'whatsappNumber',
      'currElecReading', 'currWaterReading', 'prevElecReading', 'prevWaterReading',
      'paidAmount', 'isPaid', 'previousDues', 'advancePayment',
      'payments', 'expenses', 'manualOverrides'
    ];
    newTenants.forEach(nt => {
      const ot = oldTenants.find(t => t.id === nt.id);
      if (ot) {
        tenantFields.forEach(field => {
          if (JSON.stringify(ot[field]) !== JSON.stringify(nt[field])) {
            diffs.push({
              path: `tenants[${nt.id}].${String(field)}`,
              oldVal: structuredClone(ot[field]),
              newVal: structuredClone(nt[field]),
              timestamp
            });
          }
        });
      }
    });
    if (oldState.tenants?.length !== newState.tenants?.length) {
      diffs.push({ path: 'tenants', oldVal: structuredClone(oldState.tenants), newVal: structuredClone(newState.tenants), timestamp });
    }
    if (oldState.properties?.length !== newState.properties?.length) {
      diffs.push({ path: 'properties', oldVal: structuredClone(oldState.properties), newVal: structuredClone(newState.properties), timestamp });
    }
    if (oldState.history?.length !== newState.history?.length) {
      diffs.push({ path: 'history', oldVal: structuredClone(oldState.history), newVal: structuredClone(newState.history), timestamp });
    }
    return diffs;
  }

  function applyDiff(state: AppData, diff: StateDiff, reverse: boolean): AppData {
    const next = structuredClone(state);
    const valueToApply = structuredClone(reverse ? diff.oldVal : diff.newVal);
    if (diff.path === 'tenants' || diff.path === 'properties' || diff.path === 'history' || diff.path === 'activeMonth') {
      (next as any)[diff.path] = valueToApply;
    } else {
      setDeepValue(next, diff.path, valueToApply);
    }
    return next;
  }

  const pushToUndo = () => {
    setBeforeSnapshot(structuredClone(data));
  };

  useEffect(() => {
    if (beforeSnapshot) {
      const diffs = computeStateDiff(beforeSnapshot, data);
      if (diffs.length > 0) {
        setUndoStack(prev => [diffs, ...prev].slice(0, 30));
        setRedoStack([]);
      }
      setBeforeSnapshot(null);
    }
  }, [data, beforeSnapshot]);

  const handleUndo = () => {
    if (undoStack.length === 0) return;
    const [lastDiffs, ...rest] = undoStack;
    
    setData(prev => {
      let current = structuredClone(prev);
      for (const diff of lastDiffs) {
        current = applyDiff(current, diff, true);
      }
      return current;
    });

    setRedoStack(prev => [lastDiffs, ...prev].slice(0, 30));
    setUndoStack(rest);
    showToast('Action undone');
  };

  const handleRedo = () => {
    if (redoStack.length === 0) return;
    const [nextDiffs, ...rest] = redoStack;

    setData(prev => {
      let current = structuredClone(prev);
      for (const diff of nextDiffs) {
        current = applyDiff(current, diff, false);
      }
      return current;
    });

    setUndoStack(prev => [nextDiffs, ...prev].slice(0, 30));
    setRedoStack(rest);
    showToast('Action redone');
  };

  // Keyboard Command Palette and Shortcuts
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key === 'z') {
        if (e.shiftKey) handleRedo();
        else handleUndo();
      } else if ((e.ctrlKey || e.metaKey) && e.key === 'k') {
        e.preventDefault();
        setShowPalette(prev => !prev);
        setPaletteQuery('');
      } else if (e.key === 'Escape') {
        setShowPalette(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [undoStack, redoStack, data]);

  const [toast, setToast] = useState<string | null>(null);
  const showToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), 3000);
  };

  // Smart Alerts state
  const smartAlerts = useMemo(() => {
    const alerts: { id: string; text: string; type: 'warning' | 'info' | 'success' }[] = [];
    let allPaid = true;

    tenants.forEach((t: any) => {
      const prop = properties.find((p: any) => p.id === t.propertyId);
      if (!prop) return;
      const detail = getTenantBillingDetails(t, prop);

      if (!detail.isPaid && detail.remaining > 0) {
        allPaid = false;
        alerts.push({
          id: `overdue-${t.id}`,
          text: `Overdue: ${t.name} — ${formatCurrency(detail.remaining)}`,
          type: 'warning'
        });
      }

      if (t.currElecReading === t.prevElecReading) {
        alerts.push({
          id: `elec-${t.id}`,
          text: `Missing electric reading: ${t.name} (Rm ${t.roomNumber})`,
          type: 'info'
        });
      }
      if (t.currWaterReading === t.prevWaterReading) {
        alerts.push({
          id: `water-${t.id}`,
          text: `Missing water reading: ${t.name} (Rm ${t.roomNumber})`,
          type: 'info'
        });
      }
    });

    if (tenants.length > 0 && allPaid) {
      alerts.push({
        id: 'all-clear',
        text: 'All payments cleared this month.',
        type: 'success'
      });
    }

    return alerts;
  }, [tenants, properties]);

  // Month detection effect - strictly sets initial active month if empty; never auto-prompts on month change
  const currentCalendarMonth = useMemo(() => {
    if (calendarSystem === 'BS') {
      try {
        const nd = new NepaliDate();
        return `BS-${nd.getYear()}-${String(nd.getMonth() + 1).padStart(2, '0')}`;
      } catch {
        // fallback below
      }
    }
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
  }, [calendarSystem]);

  const isNewNepaliMonthDetected = useMemo(() => {
    if (!data.activeMonth || properties.length === 0) return false;
    return data.activeMonth !== currentCalendarMonth;
  }, [data.activeMonth, currentCalendarMonth, properties.length]);

  const isRolloverPending = useMemo(() => {
    if (!isNewNepaliMonthDetected) return false;
    return data.dismissedMonth !== currentCalendarMonth;
  }, [isNewNepaliMonthDetected, data.dismissedMonth, currentCalendarMonth]);

  useEffect(() => {
    if (properties.length === 0) return;
    
    if (!data.activeMonth) {
      setActiveMonth(currentCalendarMonth);
    }
  }, [data.activeMonth, properties.length, setActiveMonth, currentCalendarMonth]);

  // ... rest of useMemo ...
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'paid' | 'unpaid'>('all');
  const [selectedPropertyId, setSelectedPropertyId] = useState<string | 'all'>('all');

  const filteredTenants = useMemo(() => {
    return tenants.filter(t => {
      const prop = properties.find(p => p.id === t.propertyId);
      const isPaid = prop ? getTenantBillingDetails(t, prop).isPaid : !!t.isPaid;
      const matchesSearch = t.name.toLowerCase().includes(searchQuery.toLowerCase()) || 
                            t.roomNumber.toLowerCase().includes(searchQuery.toLowerCase());
      const matchesStatus = statusFilter === 'all' || (statusFilter === 'paid' ? isPaid : !isPaid);
      const matchesProperty = selectedPropertyId === 'all' || t.propertyId === selectedPropertyId;
      return matchesSearch && matchesStatus && matchesProperty;
    });
  }, [tenants, properties, searchQuery, statusFilter, selectedPropertyId]);

  const activeProperty = useMemo(() => {
    if (selectedPropertyId === 'all') return properties[0];
    return properties.find(p => p.id === selectedPropertyId);
  }, [properties, selectedPropertyId]);

  const handleRollover = (confirmedMonth?: string, carryForwardUtilities = true) => {
    // Role check: Only Owner has permissions to perform rollover
    if (currentUser && currentUser.role !== 'owner') {
      showToast('Access Denied: Billing Rollover requires Owner permissions.');
      return;
    }

    // MANDATORY PREVIOUS-MONTH CROSS-CHECK
    const check = verifyPreviousBillingCycle(tenants, properties, history);
    if (!check.valid) {
      console.warn('[ROLLOVER_BLOCKED] Previous month cross-check failed:', check.errors);
      setVerificationErrors(check.errors);
      setPendingRolloverMonth(confirmedMonth || null);
      showToast('Billing rollover BLOCKED: Calculation discrepancies detected.');
      return;
    }

    setIsRollingOver(true);
    
    setTimeout(async () => {
      try {
        console.log('[DEBUG-ROLLOVER] Starting thread-yielded handleRollover.');
        
        // 0.5 — Save pre-rollover backup snapshot
        await db.set('ROLLOVER_BACKUP', data);
        setHasBackup(true);

        // Absolute JSON Backup Auto-Download Rule before Rollover
        try {
          const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
          const url = URL.createObjectURL(blob);
          const link = document.createElement('a');
          link.href = url;
          const monthClean = confirmedMonth ? confirmedMonth.replace(/\s+/g, '_') : new Date().toISOString().split('T')[0];
          link.download = `rentflo_pre_rollover_backup_${monthClean}.json`;
          document.body.appendChild(link);
          link.click();
          document.body.removeChild(link);
          URL.revokeObjectURL(url);
          console.log('[ROLLOVER] Absolute pre-rollover backup downloaded successfully.');
          showToast('Pre-rollover absolute JSON backup auto-downloaded successfully!');
        } catch (downloadErr) {
          console.error('[ROLLOVER] Auto backup download error:', downloadErr);
        }

        const targetProperties = properties;
        if (targetProperties.length === 0 || tenants.length === 0) {
          console.warn('[DEBUG-ROLLOVER] Cannot roll over; holdings empty.');
          setIsRollingOver(false);
          return;
        }

        // Determine target new month and archive ending cycle under endingMonth
        const month = confirmedMonth || currentCalendarMonth;
        const endingMonth = data.activeMonth || month;
        
        let historyEntries: any[] = [];
        let tenantUpdates: { id: string; updates: Partial<Tenant> }[] = [];
        let rolledOverTenants: Tenant[] = [];

        let propIdx = 0;
        let propIterations = 0;
        const maxIterations = 500;

        while (propIdx < targetProperties.length) {
          propIterations++;
          if (propIterations > maxIterations) {
            console.error('[ROLLOVER] Safe guard limit triggered on properties loop.');
            break;
          }

          const prop = targetProperties[propIdx];
          propIdx++;

          const propertyTenants = tenants.filter(t => t.propertyId === prop.id);
          if (propertyTenants.length === 0) continue;

          // Archive ending cycle as lightweight flat CSV rows (no heavy JSON snapshot)
          const flatHistoryEntry = createFlatHistoryEntry(
            crypto.randomUUID(),
            prop,
            propertyTenants,
            endingMonth,
            Date.now()
          );
          historyEntries.push(flatHistoryEntry);

          let tenantIdx = 0;
          let tenantIterations = 0;
          while (tenantIdx < propertyTenants.length) {
            tenantIterations++;
            if (tenantIterations > maxIterations) {
              console.error('[ROLLOVER] Safe guard limit triggered on tenants loop.');
              break;
            }

            const t = propertyTenants[tenantIdx];
            tenantIdx++;

            const billing = getTenantBillingDetails(t, prop);
            const balanceForward = billing.remaining;
            const advanceForward = billing.excessAdvance;

            const updates = {
              prevElecReading: t.currElecReading,
              currElecReading: carryForwardUtilities ? t.currElecReading : 0,
              prevWaterReading: t.currWaterReading,
              currWaterReading: carryForwardUtilities ? t.currWaterReading : 0,
              isPaid: false,
              paidAmount: 0,
              payments: [],
              previousDues: balanceForward,
              advancePayment: advanceForward,
              manualOverrides: undefined,   // Clear overrides to prevent downstream corruption
              updatedAt: Date.now(),
            };

            tenantUpdates.push({ id: t.id, updates });
            rolledOverTenants.push({ ...t, ...updates });
          }
        }

        if (historyEntries.length > 0 || tenantUpdates.length > 0) {
          rollover(month, historyEntries, tenantUpdates);
          
          // Secure system audit logging
          await AuditDB.addAuditEntry(
            'ROLLOVER',
            currentUser ? currentUser.email : 'System',
            `Ran billing cycle rollover from ${endingMonth} to ${month}. Snapshots recorded: ${historyEntries.length}. Total tenant updates: ${tenantUpdates.length}`,
            null,
            null
          );
        }

        setBatchModal({ open: true, tenants: rolledOverTenants });
        showToast('Billing rollover completed successfully!');

        // 0.5 — Null temp variables for garbage collection / memory safety
        historyEntries = null;
        tenantUpdates = null;
        rolledOverTenants = null;

      } catch (err) {
        console.error('[ROLLOVER_ERROR]', err);
        showToast('Rollover failed due to data error.');
      } finally {
        setIsRollingOver(false);
      }
    }, 10);
  };

  const handleBatchSave = (updates: { id: string, currElec: number, currWater: number }[]) => {
    if (!updates || updates.length === 0) return;
    if (updates.length > 1 && document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
    updateTenants(updates.map(u => ({
      id: u.id,
      updates: {
        currElecReading: u.currElec,
        currWaterReading: u.currWater
      }
    })));
    if (updates.length > 1) {
      showToast(`Batch readings applied for ${updates.length} tenants!`);
    }
  };

  const getWhatsAppMessage = (tenant: Tenant, prop: Property) => {
    const billing = getTenantBillingDetails(tenant, prop);
    const elecUnits = billing.elecUnits;
    const waterUnits = billing.waterUnits;
    const additionalCharges = billing.openingBalance + billing.otherFees;
    const currentSubtotal = billing.baseRent + billing.electricityCharges + billing.waterCharges + additionalCharges;
    
    return `*Statement of Account - ${data.activeMonth || 'Current Month'}*\n\n` +
           `*Tenant:* ${tenant.name}\n` +
           `*Property:* ${prop.name} (Room ${tenant.roomNumber})\n\n` +
           `*1. Rent:* ₹${billing.baseRent.toLocaleString()}\n` +
           `*2. Electricity Fee:* ₹${billing.electricityCharges.toLocaleString()} (Reading: ${tenant.prevElecReading} to ${tenant.currElecReading}, ${elecUnits} units @ ₹${prop.electricRate}/U)\n` +
           `*3. Water Fee:* ₹${billing.waterCharges.toLocaleString()} (Reading: ${tenant.prevWaterReading} to ${tenant.currWaterReading}, ${waterUnits} units @ ₹${prop.waterRate}/U)\n` +
           `*4. Additional Charges / Arrears:* ₹${additionalCharges.toLocaleString()}\n` +
           `*5. Current Cycle Subtotal:* ₹${currentSubtotal.toLocaleString()}\n` +
           `*6. Payment Received:* ₹${billing.paidAmount.toLocaleString()}\n` +
           `*7. Total Amount Due:* ₹${billing.outstandingBalance.toLocaleString()}\n\n` +
           `*Status:* ${billing.outstandingBalance <= 0 ? 'PAID / SETTLED ✅' : billing.paidAmount > 0 ? 'PARTIALLY PAID ⏳' : 'PENDING ⏳'}\n\n` +
           `_Thank you._`;
  };

  const shareViaWhatsApp = async (tenant: Tenant) => {
    const prop = properties.find(p => p.id === tenant.propertyId);
    if (!prop) return;

    if (!tenant.whatsappNumber) {
      showToast(`No WhatsApp number found for ${tenant.name}.`);
      return;
    }

    setProcessingId(tenant.id);
    try {
      const element = document.getElementById(`receipt-${tenant.id}`);
      if (element) {
        const canvas = await safeHtml2Canvas(element, { scale: 2, backgroundColor: '#FFFFFF' });
        const blob = await new Promise<Blob>((resolve) => canvas.toBlob(b => resolve(b!), 'image/png'));
        
        const message = getWhatsAppMessage(tenant, prop);
        const encodedMsg = encodeURIComponent(message);
        const waUrl = `https://wa.me/${tenant.whatsappNumber.replace(/\D/g, '')}?text=${encodedMsg}`;

        // Attempt Web Share API first (best for mobile)
        let shared = false;
        let attemptShare = false;
        try {
          if (navigator.share && navigator.canShare && navigator.canShare({ files: [new File([blob], 'bill.png', { type: 'image/png' })] })) {
            attemptShare = true;
          }
        } catch (canShareError) {
          console.warn("navigator.canShare check failed:", canShareError);
        }

        if (attemptShare) {
          try {
            await navigator.share({
              files: [new File([blob], 'bill.png', { type: 'image/png' })],
              title: `Bill for ${tenant.name}`,
              text: message,
            });
            showToast('Shared successfully');
            shared = true;
          } catch (shareError: any) {
            console.warn("navigator.share failed or canceled:", shareError);
            const isCancel = shareError.name === 'AbortError' || (shareError.message && (shareError.message.toLowerCase().includes('cancel') || shareError.message.toLowerCase().includes('abort')));
            if (isCancel) {
              showToast('Share canceled');
              shared = true; // User intentionally cancelled; do not trigger fallback
            }
          }
        }

        if (!shared) {
          // Fallback: Download image and open WhatsApp
          const url = canvas.toDataURL("image/png");
          const link = document.createElement("a");
          link.href = url;
          link.download = `bill_${tenant.name.replace(/\s+/g, '_')}.png`;
          link.click();
          
          window.open(waUrl, '_blank');
          showToast('Image downloaded. Sending message...');
        }
      }
    } catch (e) {
      console.error(e);
      showToast('WhatsApp sharing failed');
    } finally {
      setProcessingId(null);
    }
  };

  const handleBulkWhatsApp = async () => {
    const selectedTenants = tenants.filter(t => selectedTenantIds.has(t.id));
    if (selectedTenants.length === 0) {
      showToast('Select tenants first');
      return;
    }

    setIsBulkSending(true);
    let count = 0;
    for (const tenant of selectedTenants) {
      setBulkProgress(Math.round((count / selectedTenants.length) * 100));
      // Process one by one with a slight delay
      await shareViaWhatsApp(tenant);
      count++;
      // Give user time to see each before moving to next if bulk
      await new Promise(r => setTimeout(r, 1500));
    }
    setIsBulkSending(false);
    setBulkProgress(0);
    setSelectedTenantIds(new Set());
    showToast(`Bulk send completed for ${count} tenants`);
  };

  const handleDeleteProperty = (id: string) => {
    if (currentUser?.role !== 'owner') {
      showToast('Access Denied: Owner permissions required to delete properties.');
      return;
    }
    if (confirm('Are you sure you want to delete this property? All associated tenants will also be removed.')) {
      pushToUndo();
      deleteProperty(id);
      showToast('Property deleted');
    }
  };

  const handleDeleteTenant = (id: string) => {
    if (currentUser?.role !== 'owner') {
      showToast('Access Denied: Owner permissions required to delete tenants.');
      return;
    }
    if (confirm('Remove this tenant from the records?')) {
      pushToUndo();
      deleteTenant(id);
      showToast('Tenant deleted');
    }
  };

  const downloadSummaryCSV = () => {
    const propertyTenants = tenants.filter(t => selectedPropertyId === 'all' || !selectedPropertyId || t.propertyId === selectedPropertyId);
    
    if (propertyTenants.length === 0) {
      showToast("No tenants available to export");
      return;
    }

    const headers = [
      "Property",
      "Tenant Name",
      "Phone",
      "Room",
      "Base Rent",
      "Elec Prev Reading",
      "Elec Curr Reading",
      "Elec Units",
      "Elec Charges",
      "Water Prev Reading",
      "Water Curr Reading",
      "Water Units",
      "Water Charges",
      "Other Fees",
      "Opening Balance / Arrears",
      "Total Due",
      "Paid Amount",
      "Outstanding Balance",
      "Status"
    ];

    const escapeCSV = (val: any) => {
      if (val === undefined || val === null) return '""';
      const str = String(val).replace(/"/g, '""');
      return `"${str}"`;
    };

    let csvContent = headers.map(escapeCSV).join(",") + "\n";

    propertyTenants.forEach(t => {
      const prop = properties.find(p => p.id === t.propertyId);
      const b = prop ? getTenantBillingDetails(t, prop) : {
        baseRent: t.rent,
        elecUnits: Math.max(0, t.currElecReading - t.prevElecReading),
        electricityCharges: 0,
        waterUnits: Math.max(0, t.currWaterReading - t.prevWaterReading),
        waterCharges: 0,
        otherFees: 0,
        openingBalance: t.previousDues || 0,
        totalDue: 0,
        paidAmount: t.paidAmount || 0,
        outstandingBalance: 0
      };

      const status = b.outstandingBalance <= 0 ? "Paid" : b.paidAmount > 0 ? "Partial" : "Unpaid";

      const row = [
        prop?.name || "N/A",
        t.name,
        t.whatsappNumber || (t as any).phone || "",
        t.roomNumber,
        b.baseRent,
        t.prevElecReading,
        t.currElecReading,
        b.elecUnits,
        b.electricityCharges,
        t.prevWaterReading,
        t.currWaterReading,
        b.waterUnits,
        b.waterCharges,
        b.otherFees,
        b.openingBalance,
        b.totalDue,
        b.paidAmount,
        b.outstandingBalance,
        status
      ];

      csvContent += row.map(escapeCSV).join(",") + "\n";
    });

    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    const dateStr = new Date().toISOString().split('T')[0];
    link.download = `tenants_summary_${dateStr}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);

    showToast(`Exported CSV for ${propertyTenants.length} tenant(s)`);
  };

  // Keyboard shortcut search filter logic
  const searchPaletteItems = () => {
    if (!paletteQuery) return [];
    
    const results: { text: string; category: string; action: () => void }[] = [];
    
    // Filter properties
    properties.forEach(p => {
      if (p.name.toLowerCase().includes(paletteQuery.toLowerCase())) {
        results.push({
          text: `Property: ${p.name} (${p.address})`,
          category: 'Properties',
          action: () => {
            setSelectedPropertyId(p.id);
            setView('tenants');
            setShowPalette(false);
          }
        });
      }
    });

    // Filter tenants
    tenants.forEach(t => {
      if (t.name.toLowerCase().includes(paletteQuery.toLowerCase())) {
        results.push({
          text: `Tenant: ${t.name} (Rm ${t.roomNumber})`,
          category: 'Tenants',
          action: () => {
            setSelectedPropertyId(t.propertyId);
            setView('tenants');
            setShowPalette(false);
          }
        });
      }
    });

    // Navigation sections
    const sections = [
      { text: 'Analytics Dashboard', view: 'dashboard' },
      { text: 'Tenants Ledger', view: 'tenants' },
      { text: 'Bulk Readings & Billing', view: 'bulk-readings' },
      { text: 'Payments Ledger', view: 'payments' },
      { text: 'Preferences & Settings', view: 'settings' }
    ];

    sections.forEach(s => {
      if (s.text.toLowerCase().includes(paletteQuery.toLowerCase())) {
        results.push({
          text: `Go to ${s.text}`,
          category: 'Navigation',
          action: () => {
            setView(s.view as any);
            setShowPalette(false);
          }
        });
      }
    });

    return results.slice(0, 8);
  };

  const paletteResults = searchPaletteItems();

  if (isLoading) {
    return (
      <div className="flex min-h-screen bg-[#050505] items-center justify-center text-[#F4F4F6] relative overflow-hidden selection:bg-white/20 select-none screen-container">
        {/* Background Mesh Gradients - Premium Subtle Luminous White Ambience */}
        <div className="fixed inset-0 z-0 pointer-events-none overflow-hidden">
          <div className="absolute top-[5%] left-[5%] w-[45%] h-[45%] bg-white/[0.015] rounded-full blur-[160px] animate-pulse" />
          <div className="absolute bottom-[5%] right-[5%] w-[40%] h-[40%] bg-white/[0.012] rounded-full blur-[140px] animate-pulse delay-500" />
        </div>
        <div className="relative flex flex-col items-center space-y-4 z-10">
          <div className="w-12 h-12 rounded-full border-4 border-t-transparent border-white animate-spin shadow-lg shadow-white/10" />
          <p className="text-xs font-mono tracking-widest text-[#8A8D98] uppercase">Loading Administrative Hub...</p>
        </div>
      </div>
    );
  }

  if (!currentUser) {
    return (
      <div className="flex min-h-screen w-screen items-center justify-center bg-[#050505] p-4 relative overflow-hidden">
        {/* Background Mesh Gradients */}
        <div className="fixed inset-0 z-0 pointer-events-none overflow-hidden">
          <div className="absolute top-[10%] left-[10%] w-[50%] h-[50%] bg-white/[0.015] rounded-full blur-[170px] animate-pulse" />
          <div className="absolute bottom-[10%] right-[10%] w-[45%] h-[45%] bg-white/[0.012] rounded-full blur-[150px] animate-pulse delay-500" />
        </div>
        <div className="relative z-10 w-full max-w-md flex justify-center items-center">
          <LoginScreen onLogin={(user: any) => setCurrentUser(user)} />
        </div>
      </div>
    );
  }

  const handleFabClick = (view: ViewType) => {
    switch (view) {
      case 'payments':
        setPaymentModal({ open: true });
        break;
      case 'settings':
        setPropertyModal({ open: true });
        break;
      case 'bulk-readings':
        navigateTo('tenants');
        break;
      case 'dashboard':
      case 'tenants':
      default:
        navigateTo('bulk-readings');
        break;
    }
  };

  return (
    <div className="flex min-h-screen bg-[#050505] text-[#F4F4F6] relative overflow-hidden selection:bg-white/20 select-none screen-container">
      {/* Background Mesh Gradients - Premium Subtle Luminous White Ambience */}
      <div className="fixed inset-0 z-0 pointer-events-none overflow-hidden">
        <div className="absolute top-[5%] left-[5%] w-[45%] h-[45%] bg-white/[0.015] rounded-full blur-[160px] animate-pulse" />
        <div className="absolute bottom-[5%] right-[5%] w-[40%] h-[40%] bg-white/[0.012] rounded-full blur-[140px] animate-pulse delay-500" />
      </div>

      {/* 3.5 — Command Palette Overlay Modal */}
      <AnimatePresence>
        {showPalette && (
          <motion.div 
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 flex items-start justify-center bg-slate-950/80 backdrop-blur-md pt-[10vh] px-4 cursor-pointer"
            onClick={() => setShowPalette(false)}
          >
            <motion.div 
              initial={{ scale: 0.95, y: -10 }}
              animate={{ scale: 1, y: 0 }}
              exit={{ scale: 0.95, y: -10 }}
              className="w-full max-w-xl bg-[#121316] border border-white/10 rounded-[24px] p-4 shadow-2xl relative cursor-default"
              onClick={e => e.stopPropagation()}
            >
              <div className="relative">
                <Search className="absolute left-4 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-500" />
                <input
                  type="text"
                  autoFocus
                  placeholder="Ctrl+K Search tenants, properties, or sections..."
                  value={paletteQuery}
                  onChange={e => setPaletteQuery(e.target.value)}
                  className="w-full bg-slate-950 border border-white/5 text-slate-100 rounded-xl px-4 py-2.5 pl-11 text-xs focus:border-white/30 focus:outline-none font-sans font-medium"
                />
              </div>

              {paletteQuery && (
                <div className="mt-4 space-y-2 max-h-80 overflow-y-auto pr-1">
                  {paletteResults.length === 0 ? (
                    <p className="text-[11px] text-slate-500 italic text-center py-4">No matching records found.</p>
                  ) : (
                    paletteResults.map((item, idx) => (
                      <button
                        key={idx}
                        onClick={item.action}
                        className="w-full p-2.5 rounded-xl border border-white/5 hover:border-white/30 flex items-center justify-between text-left hover:bg-white/[0.02] cursor-pointer transition-all"
                      >
                        <span className="text-[11px] font-bold text-slate-200">{item.text}</span>
                        <span className="text-[9px] font-mono font-bold uppercase text-white bg-white/10 px-2 py-0.5 rounded-full border border-white/20">{item.category}</span>
                      </button>
                    ))
                  )}
                </div>
              )}

              <div className="flex items-center justify-between border-t border-white/5 pt-3 mt-3 text-[9px] font-mono text-slate-500">
                <span>Type to filter...</span>
                <span>ESC to close</span>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* 0.2 — Glass-morphism Rollover Thread-yield active state */}
      <AnimatePresence>
        {isRollingOver && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-[100] flex flex-col items-center justify-center bg-slate-950/80 backdrop-blur-md text-white border border-white/5"
          >
            <div className="relative flex flex-col items-center space-y-6 max-w-sm text-center px-6">
              <div className="relative">
                <div className="w-16 h-16 rounded-full border-4 border-t-transparent border-white animate-spin shadow-lg shadow-white/10" />
                <span className="absolute inset-x-0 bottom-0 text-[8px] font-black tracking-widest text-white uppercase font-mono text-center">NEX</span>
              </div>
              <div className="space-y-1.5">
                <h3 className="text-lg font-black tracking-tight font-sans uppercase">Rolling Over Cycle</h3>
                <p className="text-xs text-slate-400 font-mono leading-relaxed">Rolling over billing cycle. Please wait.</p>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      <Sidebar currentView={currentView} setView={setView} onFabClick={handleFabClick} hasOverdueAlert={smartAlerts.some(a => a.type === 'warning')} />
      
      <main className="flex-1 flex flex-col p-4 md:p-6 pb-[calc(108px+env(safe-area-inset-bottom,0px))] md:pb-28 max-w-6xl mx-auto w-full z-10">
        {/* Unified Application Bar */}
        <header className="h-14 w-full flex items-center justify-between px-1 mb-4 border-b border-[#2C2C2E] shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <h1 className="text-lg sm:text-xl font-bold text-white tracking-tight font-sans truncate">
              {currentView === 'dashboard'
                ? 'Rentflo'
                : currentView === 'tenants'
                  ? (viewingTenantId
                      ? (data.tenants.find(t => t.id === viewingTenantId)?.name || 'Tenant Details')
                      : 'Tenants Ledger')
                  : currentView === 'bulk-readings'
                    ? 'Bulk Readings & Billing'
                    : currentView === 'payments'
                      ? 'Payments Ledger'
                      : 'Settings'}
            </h1>
          </div>
          
          {/* Right: Actions with Undo/Redo and Single Notification Bell icon (24x24px touch target with red alert badge) */}
          <div className="flex items-center gap-3">
             {/* Dynamic Undo/Redo Engine */}
             <div className="flex items-center gap-0.5 bg-[#181818] border border-[#2C2C2E] p-0.5 rounded-lg">
               <button 
                onClick={handleUndo} 
                disabled={undoStack.length === 0}
                className="p-1 hover:bg-white/10 rounded-md disabled:opacity-20 transition-all text-[#A1A1AA] hover:text-white"
                title="Undo (Ctrl+Z)"
               >
                 <Undo2 className="w-3.5 h-3.5" />
               </button>
               <button 
                onClick={handleRedo} 
                disabled={redoStack.length === 0}
                className="p-1 hover:bg-white/10 rounded-md disabled:opacity-20 transition-all text-[#A1A1AA] hover:text-white"
                title="Redo (Ctrl+Shift+Z)"
               >
                 <Redo2 className="w-3.5 h-3.5" />
               </button>
             </div>

             {/* Single Notification Bell (24x24px touch target with red alert badge) aligned to far right */}
             <div className="relative shrink-0">
               <button 
                 onClick={() => setShowAlertsDropdown(prev => !prev)}
                 className="relative w-6 h-6 flex items-center justify-center text-[#A1A1AA] hover:text-white transition-colors cursor-pointer"
                 title="Notification Alerts"
                 aria-label="Notification Alerts"
               >
                 <Bell className="w-5 h-5" />
                 {smartAlerts.length > 0 && (
                   <span className="absolute -top-0.5 -right-0.5 w-2 h-2 bg-red-500 rounded-full ring-2 ring-[#0A0A0C]" />
                 )}
               </button>
               
               <AnimatePresence>
                 {showAlertsDropdown && (
                   <>
                     <div className="fixed inset-0 z-40" onClick={() => setShowAlertsDropdown(false)} />
                     <motion.div 
                       initial={{ opacity: 0, scale: 0.95, y: 10 }}
                       animate={{ opacity: 1, scale: 1, y: 0 }}
                       exit={{ opacity: 0, scale: 0.95, y: 10 }}
                       className="absolute right-0 mt-3 w-80 bg-[#161618] border border-[#2C2C2E] rounded-2xl shadow-2xl p-4 space-y-3 z-50 cursor-default"
                     >
                       <div className="flex items-center justify-between border-b border-[#2C2C2E] pb-2">
                         <span className="text-xs font-semibold uppercase tracking-wider text-[#A1A1AA]">Notifications</span>
                         <span className="text-[10px] font-mono text-white">{smartAlerts.length} active</span>
                       </div>
                       <div className="max-h-60 overflow-y-auto space-y-2 pr-1 custom-scrollbar">
                         {smartAlerts.length === 0 ? (
                           <p className="text-xs text-[#A1A1AA] italic text-center py-2">No unread notifications.</p>
                         ) : (
                           smartAlerts.map(alert => (
                             <div key={alert.id} className="p-2.5 rounded-xl border border-[#2C2C2E] flex items-start gap-2 bg-[#111113] text-left">
                               {alert.type === 'warning' ? (
                                 <ShieldAlert className="w-3.5 h-3.5 text-rose-500 shrink-0 mt-0.5" />
                               ) : (
                                 <AlertCircle className="w-3.5 h-3.5 text-sky-400 shrink-0 mt-0.5" />
                               )}
                               <span className="text-xs text-[#E4E4E7] font-medium leading-relaxed">{alert.text}</span>
                             </div>
                           ))
                         )}
                       </div>
                     </motion.div>
                   </>
                 )}
               </AnimatePresence>
             </div>
          </div>
        </header>

        <AnimatePresence mode="wait">
          <motion.div
            key={currentView}
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -12 }}
            transition={{ duration: 0.16 }}
            className="flex-1"
          >
            {currentView === 'dashboard' && (
              <DashboardView
                properties={properties}
                tenants={tenants}
                history={history}
                formatCurrency={formatCurrency}
                setView={setView}
                activeMonth={data.activeMonth || ''}
                calendarSystem={calendarSystem}
                onOpenQuickActions={() => setShowPalette(true)}
                downloadSummaryCSV={downloadSummaryCSV}
                isRolloverPending={isRolloverPending}
                pendingRolloverMonth={currentCalendarMonth}
                onStartRollover={() => navigateTo('bulk-readings')}
                onDismissRollover={() => dismissRollover(currentCalendarMonth)}
                onRemindTenant={shareViaWhatsApp}
                onOpenTenant={(tid) => navigateTo('tenants', tid)}
                onSettleTenant={(tenant) => {
                  const prop = properties.find(p => p.id === tenant.propertyId);
                  const b = prop ? getTenantBillingDetails(tenant, prop) : null;
                  const outstanding = b
                    ? (b.outstanding || b.totalDue)
                    : (tenant.manualOverrides?.totalDue !== undefined ? tenant.manualOverrides.totalDue : tenant.rent);
                  const paidAmount = b
                    ? b.paidAmount
                    : (tenant.manualOverrides?.paidAmount !== undefined ? tenant.manualOverrides.paidAmount : (tenant.paidAmount || 0));
                  const remaining = Math.max(0, outstanding - paidAmount);
                  if (remaining <= 0) return;

                  pushToUndo();
                  const now = Date.now();
                  const existingPayments = Array.isArray(tenant.payments) ? [...tenant.payments] : [];
                  const priorSum = existingPayments.reduce((sum, pay) => sum + (Number(pay.amount) || 0), 0);

                  if (paidAmount > priorSum + 0.01) {
                    existingPayments.push({
                      id: generateId(),
                      amount: Math.round((paidAmount - priorSum) * 100) / 100,
                      date: now,
                      note: 'Prior Payment Sync',
                      remainingBalance: remaining
                    });
                  }

                  const settledAmount = Math.round(remaining * 100) / 100;
                  const nextPaid = Math.round((paidAmount + settledAmount) * 100) / 100;

                  existingPayments.push({
                    id: generateId(),
                    amount: settledAmount,
                    date: now,
                    note: 'Full Settlement',
                    remainingBalance: 0
                  });

                  const updates: any = {
                    payments: existingPayments,
                    paidAmount: nextPaid,
                    isPaid: true
                  };
                  if (tenant.manualOverrides) {
                    updates.manualOverrides = {
                      ...tenant.manualOverrides,
                      paidAmount: nextPaid,
                      isPaid: true
                    };
                  }

                  updateTenant(tenant.id, updates);
                  if (addAuditLog) {
                    addAuditLog(
                      tenant.id,
                      tenant.name,
                      data.activeMonth || 'Current',
                      'Full Settlement',
                      formatCurrency(remaining),
                      formatCurrency(0)
                    );
                  }
                  showToast(`${tenant.name} settled for ${formatCurrency(remaining)}`);
                }}
              />
            )}
            {currentView === 'tenants' && (
              <TenantsView 
                tenants={filteredTenants}
                allTenants={tenants}
                properties={properties}
                selectedPropertyId={selectedPropertyId}
                setSelectedPropertyId={setSelectedPropertyId}
                searchQuery={searchQuery}
                setSearchQuery={setSearchQuery}
                statusFilter={statusFilter}
                setStatusFilter={setStatusFilter}
                updateTenant={updateTenant}
                updateTenants={updateTenants}
                deleteTenant={handleDeleteTenant}
                setTenantModal={setTenantModal}
                downloadSummaryCSV={downloadSummaryCSV}
                setBatchModal={setBatchModal}
                setBulkTableModal={setBulkTableModal}
                rolloverPrompt={rolloverPrompt}
                setRolloverPrompt={setRolloverPrompt}
                setPaymentModal={setPaymentModal}
                pushToUndo={pushToUndo}
                selectedTenantIds={selectedTenantIds}
                setSelectedTenantIds={setSelectedTenantIds}
                shareViaWhatsApp={shareViaWhatsApp}
                handleBulkWhatsApp={handleBulkWhatsApp}
                isBulkSending={isBulkSending}
                bulkProgress={bulkProgress}
                processingId={processingId}
                setProcessingId={setProcessingId}
                onOpenProfile={(tenant, property) => setProfileModal({ open: true, tenant, property })}
                recalculateBalances={recalculateBalances}
                activeMonth={data.activeMonth}
                calendarSystem={calendarSystem}
                downloadReceipt={downloadReceipt}
                handleBulkDownload={handleBulkDownload}
                printAllReceipts={handleBulkPrint}
                addAuditLog={addAuditLog}
                showToast={showToast}
                viewingTenantId={viewingTenantId}
                setViewingTenantId={(tid) => {
                  if (tid) {
                    navigateTo('tenants', tid);
                  } else {
                    handleGoBack();
                  }
                }}
                onBack={handleGoBack}
                onNavigateToBulkReadings={() => navigateTo('bulk-readings')}
              />
            )}
            {currentView === 'bulk-readings' && (
              <BulkReadingsView
                tenants={tenants}
                properties={properties}
                activeMonth={data.activeMonth || currentCalendarMonth}
                calendarSystem={calendarSystem}
                onMonthChange={setActiveMonth}
                onBack={handleGoBack}
                onNavigateToTenants={() => navigateTo('tenants')}
                onSave={(updates) => {
                  handleBatchSave(updates);
                }}
                addAuditLog={addAuditLog}
                recalculateBalances={recalculateBalances}
                showToast={showToast}
                updateTenant={updateTenant}
                updateTenants={updateTenants}
                rollover={rollover}
                addHistory={addHistory}
                history={history}
                downloadReceipt={downloadReceipt}
                confirmAndGenerateBill={confirmAndGenerateBill}
                currentUser={currentUser}
              />
            )}
            {currentView === 'payments' && (
              <PaymentsView
                tenants={tenants}
                properties={properties}
                setPaymentModal={setPaymentModal}
                updateTenant={updateTenant}
                pushToUndo={pushToUndo}
                activeMonth={data.activeMonth || ''}
                downloadReceipt={downloadReceipt}
                processingId={processingId}
              />
            )}
            {currentView === 'settings' && (
              <SettingsView
                properties={properties}
                addProperty={addProperty}
                updateProperty={updateProperty}
                deleteProperty={handleDeleteProperty}
                setPropertyModal={setPropertyModal}
                history={history}
                onShowDetail={(entry: any) => setHistoryModal({ open: true, data: entry })}
                updateHistoryTenant={(eid: string, tid: string, up: any) => {
                  pushToUndo();
                  updateHistoryTenant(eid, tid, up);
                }}
                data={data}
                restoreData={restoreData}
                quotaUsage={quotaUsage}
                cleanOldHistory={cleanOldHistory}
                dataStats={dataStats}
                recalculateBalances={recalculateBalances}
                auditLogs={auditLogs}
                supportMasterOverrideMode={supportMasterOverrideMode}
                toggleSupportMasterMode={toggleSupportMasterMode}
                clearAuditLogs={clearAuditLogs}
                googleUser={googleUser}
                googleToken={googleToken}
                googleBackups={googleBackups}
                isDriveBackingUp={isDriveBackingUp}
                isDriveLoadingBackups={isDriveLoadingBackups}
                isDriveRestoring={isDriveRestoring}
                googleAuthError={googleAuthError}
                setGoogleAuthError={setGoogleAuthError}
                handleGoogleSignIn={handleGoogleSignIn}
                handleGoogleLogout={handleGoogleLogout}
                handleBackupToDrive={handleBackupToDrive}
                handleRestoreFromDrive={handleRestoreFromDrive}
                fetchDriveBackups={fetchDriveBackups}
                showToast={showToast}
                calendarSystem={calendarSystem}
                setCalendarSystem={setCalendarSystem}
                isSimulatedCloud={isSimulatedCloud}
                setIsSimulatedCloud={handleToggleSimulatedCloud}
              />
            )}
          </motion.div>
        </AnimatePresence>
      </main>
      
      {/* Off-screen Receipt templates isolated outside visible layout (kept for print & WhatsApp share) */}
      <div
        className="fixed top-0 pointer-events-none"
        style={{ left: '-99999px', width: '380px', opacity: 0, contain: 'strict' }}
        aria-hidden="true"
      >
        {tenants.map(t => {
          const prop = properties.find(p => p.id === t.propertyId);
          if (!prop) return null;
          return <ReceiptTemplate key={t.id} property={prop} tenant={t} month={data.activeMonth || 'Current Cycle'} />;
        })}
      </div>

      {/* On-screen Print wrapper only displayed using CSS @media print */}
      <div id="print-receipts-container" className="hidden print:block print:bg-white text-black p-0 m-0" aria-hidden="true">
        {(() => {
          const targets = selectedTenantIds && selectedTenantIds.size > 0 
            ? tenants.filter((t: any) => selectedTenantIds.has(t.id))
            : tenants;
          return targets.map((t: any) => {
            const prop = properties.find((p: any) => p.id === t.propertyId);
            if (!prop) return null;
            return (
              <div key={t.id} className="print-page bg-white p-4 mb-8 break-after-page page-break-after-always">
                <ReceiptTemplate property={prop} tenant={t} month={data.activeMonth || "Current Cycle"} />
              </div>
            );
          });
        })()}
      </div>

      {/* Modals */}
      {profileModal.open && profileModal.tenant && profileModal.property && (
        <TenantProfileModal 
          isOpen={profileModal.open}
          onClose={() => setProfileModal({ open: false })}
          tenant={profileModal.tenant}
          property={profileModal.property}
          history={history}
          onSaveBillEdit={(tenantId, overrides) => {
            pushToUndo();
            updateTenant(tenantId, { manualOverrides: overrides });
            // Immediate UI feedback within the open profile modal
            setProfileModal(prev => {
              if (prev.tenant && prev.tenant.id === tenantId) {
                return {
                  ...prev,
                  tenant: {
                    ...prev.tenant,
                    manualOverrides: overrides
                  }
                };
              }
              return prev;
            });
          }}
          onOpenHistoryDetail={(entry) => setHistoryModal({ open: true, data: entry })}
          onUpdateTenant={(tenantId, updates) => {
            pushToUndo();
            updateTenant(tenantId, updates);
            // Immediate UI feedback within the open profile modal
            setProfileModal(prev => {
              if (prev.tenant && prev.tenant.id === tenantId) {
                return {
                  ...prev,
                  tenant: {
                    ...prev.tenant,
                    ...updates
                  }
                };
              }
              return prev;
            });
          }}
        />
      )}

      <PropertyModal 
        isOpen={propertyModal.open} 
        onClose={() => setPropertyModal({ open: false })}
        onSave={(p) => {
          pushToUndo();
          propertyModal.data ? updateProperty(p.id, p) : addProperty(p);
        }}
        initialData={propertyModal.data}
      />
      
      {tenantModal.propertyId && (
        <TenantModal 
          isOpen={tenantModal.open}
          onClose={() => setTenantModal({ open: false })}
          propertyId={tenantModal.propertyId}
          onSave={(t) => {
            pushToUndo();
            tenantModal.data ? updateTenant(t.id, t) : addTenant(t);
          }}
          initialData={tenantModal.data}
        />
      )}

      <BatchReadingModal 
        isOpen={batchModal.open}
        onClose={() => setBatchModal({ open: false, tenants: [] })}
        tenants={batchModal.tenants}
        onSave={handleBatchSave}
      />

      {paymentModal.open && (
        <PaymentModal
          isOpen={paymentModal.open}
          tenant={paymentModal.tenant}
          property={paymentModal.property}
          tenants={tenants}
          properties={properties}
          onClose={() => setPaymentModal({ open: false })}
          onSave={(tenantId, up) => {
            pushToUndo();
            updateTenant(tenantId, up);
          }}
        />
      )}

      <HistoryDetailModal 
        isOpen={historyModal.open}
        onClose={() => setHistoryModal({ open: false })}
        entry={historyModal.data}
        onUpdateTenant={updateHistoryTenant}
        supportMasterOverrideMode={supportMasterOverrideMode}
        addAuditLog={addAuditLog}
        recalculateBalances={recalculateBalances}
      />


      <BillingVerificationModal
        isOpen={!!verificationErrors && verificationErrors.length > 0}
        errors={verificationErrors || []}
        onClose={() => setVerificationErrors(null)}
        onAutoFix={handleAutoFixVerification}
      />

      <BulkTableModal
        isOpen={bulkTableModal.open}
        onClose={() => setBulkTableModal({ open: false })}
        tenants={tenants}
        properties={properties}
        onSave={(updates) => {
          handleBatchSave(updates);
          setBulkTableModal({ open: false });
        }}
      />

      <RolloverPromptModal
        isOpen={rolloverPrompt.open}
        month={rolloverPrompt.month}
        onClose={() => setRolloverPrompt({ open: false, month: '' })}
        onConfirm={(carryForward) => {
          const targetMonth = rolloverPrompt.month;
          setRolloverPrompt({ open: false, month: '' });
          handleRollover(targetMonth, carryForward);
        }}
      />

      <AnimatePresence>
        {isBulkSending && (
          <motion.div 
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-[200] bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-6"
          >
             <div className="glass-panel p-8 rounded-3xl max-w-sm w-full text-center space-y-6">
                <div className="w-16 h-16 bg-white/10 rounded-full flex items-center justify-center mx-auto text-white">
                   <Send className="w-8 h-8 animate-bounce" />
                </div>
                <div className="space-y-2">
                   <h2 className="text-xl font-bold text-white uppercase tracking-tight">Bulk Sending Active</h2>
                   <p className="text-xs text-slate-500 italic uppercase tracking-widest">Please handle each notification on your device</p>
                </div>
                
                <div className="w-full h-2 bg-white/5 rounded-full overflow-hidden">
                   <motion.div 
                    initial={{ width: 0 }}
                    animate={{ width: `${bulkProgress}%` }}
                    className="h-full bg-white shadow-[0_0_15px_rgba(255,255,255,0.5)]"
                   />
                </div>
                <p className="text-xs font-bold text-white font-mono">{bulkProgress}% Complete</p>
             </div>
          </motion.div>
        )}

        {bulkProcessing && (
          <div
            className="fixed bottom-[88px] left-1/2 -translate-x-1/2 sm:left-auto sm:right-6 sm:translate-x-0 z-[120] pointer-events-none bg-[#141414] border border-white/[0.08] text-[#FAFAFA] px-5 py-3 rounded-2xl shadow-2xl flex items-center gap-3 max-w-[92vw]"
            role="status"
            aria-live="polite"
          >
            <Loader2 className="w-4 h-4 text-[#FAFAFA] animate-spin shrink-0" />
            <div className="min-w-0">
              <p className="text-xs font-bold text-[#FAFAFA] uppercase tracking-wider whitespace-nowrap">Preparing Receipts Backup</p>
              <p ref={bulkProgressTextRef} className="text-[11px] text-[#A1A1AA] font-mono truncate">Preparing...</p>
            </div>
          </div>
        )}

        {toast && (
          <motion.div 
            initial={{ opacity: 0, y: 24 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 24 }}
            className="fixed bottom-[88px] left-1/2 -translate-x-1/2 px-5 py-2.5 bg-white text-[#050505] rounded-2xl shadow-2xl font-bold text-xs tracking-wide z-[110] pointer-events-none max-w-[92vw] text-center"
          >
            {toast}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

function LegacyDashboardPlaceholder({ data, setBatchModal, setBulkTableModal, properties }: { data: AppData; setBatchModal: any; setBulkTableModal: any; properties: Property[] }) {
  const stats = useMemo(() => {
    let totalPotential = 0;
    let totalCollected = 0;
    let totalArrears = 0;

    data.tenants.forEach(t => {
      const prop = properties.find(p => p.id === t.propertyId);
      if (!prop) return;

      const elecUnits = Math.max(0, t.currElecReading - t.prevElecReading);
      const waterUnits = Math.max(0, t.currWaterReading - t.prevWaterReading);
      const totalExtra = t.expenses.reduce((acc, exp) => acc + exp.amount, 0);
      
      const openingBalance = t.previousDues || 0;
      const monthlyDue = t.rent + (elecUnits * prop.electricRate) + (waterUnits * prop.waterRate) + totalExtra;
      const totalDue = monthlyDue + openingBalance;
      const paid = t.paidAmount || 0;

      totalPotential += totalDue;
      totalCollected += paid;
      totalArrears += openingBalance;
    });

    const pendingRevenue = totalPotential - totalCollected;
    const paidCount = data.tenants.filter(t => t.isPaid).length;
    const totalCount = data.tenants.length;

    return { totalPotential, totalCollected, pendingRevenue, totalCount, paidCount, totalArrears };
  }, [data.tenants, properties]);

  const collectionPercentage = useMemo(() => {
    if (stats.totalPotential === 0) return 100;
    return Math.round((stats.totalCollected / stats.totalPotential) * 100);
  }, [stats]);

  const occupancyRate = useMemo(() => {
    if (properties.length === 0) return 0;
    const estimatedCapacity = properties.length * 8; // Assumed ultra-elite units
    return Math.min(100, Math.round((data.tenants.length / estimatedCapacity) * 100));
  }, [data.tenants, properties]);

  const container = {
    hidden: { opacity: 0 },
    show: {
      opacity: 1,
      transition: {
        staggerChildren: 0.1
      }
    }
  };

  const item = {
    hidden: { opacity: 0, y: 15 },
    show: { opacity: 1, y: 0 }
  };

  return (
    <motion.div 
      variants={container}
      initial="hidden"
      animate="show"
      className="space-y-8 select-none"
    >
      {/* Premium Welcome Command Banner styled like a high-end luxury tablet interface */}
      <motion.div 
        variants={item}
        className="relative overflow-hidden p-8 rounded-3xl border border-white/20 bg-gradient-to-br from-[#0B0C10] via-[#0D111A] to-[#121824] shadow-2xl"
      >
        <div className="absolute inset-0 bg-white/[0.02] backdrop-blur-3xl" />
        <div className="absolute -top-40 -right-40 w-96 h-96 rounded-full bg-white/5 blur-[120px] pointer-events-none" />
        
        <div className="relative z-10 flex flex-col md:flex-row md:items-center justify-between gap-6">
          <div className="space-y-2">
            <div className="flex items-center gap-2">
              <span className="w-2.5 h-2.5 rounded-full bg-white animate-pulse shadow-[0_0_12px_#FFFFFF]" />
              <span className="text-[10px] uppercase tracking-[0.25em] text-white font-mono font-bold">RENTFLO DEPOSITORY PROTOCOL</span>
            </div>
            <h2 className="text-2xl md:text-3xl font-light font-serif text-[#FFFBF0]">
              Welcome Back, <span className="font-semibold text-white">Chief Commander</span>
            </h2>
            <p className="text-xs text-slate-400 max-w-xl font-medium leading-relaxed">
              System telemetry operational. Total portfolio yield optimization status is synchronized with cycle <span className="text-white font-semibold">{data.activeMonth}</span>.
            </p>
          </div>
          <div className="flex items-center gap-3 shrink-0">
            <button 
              onClick={() => setBulkTableModal({ open: true })}
              className="px-6 py-3 bg-gradient-to-r from-[#BF953F] to-[#FCF6BA] hover:from-[#FCF6BA] hover:to-[#BF953F] text-slate-950 font-serif font-black uppercase text-[10px] tracking-widest rounded-xl transition-all shadow-lg shadow-white/15 cursor-pointer"
            >
              Bulk Entry Terminal
            </button>
            <div className="px-4 py-3 bg-white/[0.03] border border-white/10 rounded-xl flex items-center gap-2">
              <span className="w-2 h-2 rounded-full bg-white shadow-[0_0_8px_rgba(255,255,255,0.5)]" />
              <span className="text-[9px] font-bold uppercase tracking-widest text-white font-mono">LIVE COGNITION ACCORD</span>
            </div>
          </div>
        </div>
      </motion.div>

      {/* Zone A: Gorgeous KPI Cards reflecting Salesforce layout with stacked occupant heads and progress-pills */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
        {[
          { 
            label: 'Portfolio Valuation', 
            value: formatCurrency(stats.totalPotential), 
            color: 'text-white', 
            icon: Database,
            progressUrl: 75,
            progressColor: 'from-[#BF953F] to-[#FCF6BA]',
            accent: 'from-[#0F1321] via-[#0D101C] to-[#080A12] border-white/20 hover:border-white/50',
            heads: [
              'https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=50&h=50&fit=crop',
              'https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?w=50&h=50&fit=crop',
              'https://images.unsplash.com/photo-1494790108377-be9c29b29330?w=50&h=50&fit=crop'
            ]
          },
          { 
            label: 'Secured Receipts', 
            value: formatCurrency(stats.totalCollected), 
            color: 'text-white', 
            icon: CheckCircle2,
            progressUrl: collectionPercentage,
            progressColor: 'from-white to-neutral-300',
            accent: 'from-[#0F1321] via-[#0B1516] to-[#080A12] border-white/15 hover:border-white/40',
            heads: [
              'https://images.unsplash.com/photo-1438761681033-6461ffad8d80?w=50&h=50&fit=crop',
              'https://images.unsplash.com/photo-1472099645785-5658abf4ff4e?w=50&h=50&fit=crop'
            ]
          },
          { 
            label: 'Pending Receivables', 
            value: formatCurrency(stats.pendingRevenue), 
            color: 'text-rose-400', 
            icon: CreditCard,
            progressUrl: Math.max(10, 100 - collectionPercentage),
            progressColor: 'from-rose-500 to-red-400',
            accent: 'from-[#0F1321] via-[#160D12] to-[#080A12] border-rose-500/15 hover:border-rose-500/40',
            heads: [
              'https://images.unsplash.com/photo-1544005313-94ddf0286df2?w=50&h=50&fit=crop'
            ]
          },
          { 
            label: 'Active Occupancy', 
            value: `${occupancyRate}%`, 
            color: 'text-white', 
            icon: Users,
            progressUrl: occupancyRate,
            progressColor: 'from-blue-500 to-indigo-400',
            accent: 'from-[#0F1321] via-[#0D1524] to-[#080A12] border-blue-500/15 hover:border-blue-500/40',
            heads: [
              'https://images.unsplash.com/photo-1506794778202-cad84cf45f1d?w=50&h=50&fit=crop',
              'https://images.unsplash.com/photo-1517841905240-472988babdf9?w=50&h=50&fit=crop',
              'https://images.unsplash.com/photo-1539571696357-5a69c17a67c6?w=50&h=50&fit=crop'
            ]
          }
        ].map((s, idx) => (
          <motion.div 
            key={idx} 
            variants={item} 
            className={cn(
              "p-6 rounded-[2rem] bg-gradient-to-br border backdrop-blur-md transition-all duration-300 relative group cursor-default shadow-xl",
              s.accent
            )}
          >
            <div className="flex justify-between items-start mb-4">
              <span className="text-[9px] text-slate-500 uppercase tracking-[0.25em] font-black group-hover:text-white transition-colors font-mono">{s.label}</span>
              <div className="p-2 bg-white/[0.02] border border-white/5 rounded-full text-white">
                <s.icon className="w-3.5 h-3.5" />
              </div>
            </div>
            <div>
              <p className={cn("text-xl md:text-2xl font-bold font-mono tracking-tight", s.color)}>{s.value}</p>
              
              {/* Miniature progress capsule bar & User pile from Salesforce reference image */}
              <div className="mt-5 flex items-center justify-between gap-3 bg-black/40 px-3.5 py-2 rounded-full border border-white/[0.04]">
                <div className="flex -space-x-2">
                  {s.heads.map((url, hidx) => (
                    <img 
                      key={hidx} 
                      src={url} 
                      className="w-4.5 h-4.5 rounded-full border border-slate-950 object-cover shrink-0" 
                      alt="occupant visual" 
                    />
                  ))}
                </div>
                <div className="flex-1 h-1 bg-white/10 rounded-full overflow-hidden">
                  <div className={cn("h-full bg-gradient-to-r rounded-full transition-all duration-1000", s.progressColor)} style={{ width: `${s.progressUrl}%` }} />
                </div>
                <span className="text-[8px] font-mono text-white font-bold">{s.progressUrl}%</span>
              </div>
            </div>
          </motion.div>
        ))}
      </div>

      {/* Zone B: Two Columns layout (66% Left / 33% Right) */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
        
        {/* Left Column (66%) */}
        <div className="lg:col-span-2 space-y-8">
          
          {/* Revenue Trend SVG Chart */}
          <motion.div 
            variants={item}
            className="p-6 rounded-3xl border border-white/15 bg-[#0B0C10]/90 backdrop-blur-md relative overflow-hidden shadow-xl"
          >
            <div className="flex justify-between items-center mb-6">
              <div>
                <p className="text-[10px] text-slate-500 uppercase tracking-widest font-mono">FINANCIAL FORECAST</p>
                <h3 className="text-lg font-serif font-bold text-white uppercase tracking-wider mt-1">Sovereign Revenue Matrix</h3>
              </div>
              <div className="flex items-center gap-2 bg-white/[0.02] border border-white/10 px-3 py-1.5 rounded-lg text-[9px] font-mono text-slate-400">
                <span className="w-1.5 h-1.5 rounded-full bg-white" />
                CURRENT BI-QUARTERLY TREND
              </div>
            </div>

            {/* Pristine Gold Vector SVG Line Chart */}
            <div className="w-full h-56 mt-4 relative">
              <svg className="w-full h-full overflow-visible" viewBox="0 0 500 200" preserveAspectRatio="none">
                <defs>
                  {/* Glowing gold drop shadow */}
                  <filter id="gold-glow" x="-20%" y="-20%" width="140%" height="140%">
                    <feDropShadow dx="0" dy="8" stdDeviation="6" floodColor="#FFFFFF" floodOpacity="0.25" />
                  </filter>
                  {/* Subtle vertical gradient fill */}
                  <linearGradient id="chart-gradient" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.12" />
                    <stop offset="100%" stopColor="#FFFFFF" stopOpacity="0.00" />
                  </linearGradient>
                </defs>

                {/* Grid Lines */}
                <line x1="0" y1="40" x2="500" y2="40" stroke="rgba(214,175,55,0.05)" strokeWidth="1" strokeDasharray="3 3" />
                <line x1="0" y1="90" x2="500" y2="90" stroke="rgba(214,175,55,0.05)" strokeWidth="1" strokeDasharray="3 3" />
                <line x1="0" y1="140" x2="500" y2="140" stroke="rgba(214,175,55,0.05)" strokeWidth="1" strokeDasharray="3 3" />
                
                {/* Real-looking revenue path curving up beautifully */}
                <path 
                  d="M 10 150 Q 100 130 180 90 T 350 70 T 490 35" 
                  fill="none" 
                  stroke="url(#chart-gradient)" 
                  strokeWidth="0"
                />
                
                {/* Gradient area */}
                <path 
                  d="M 10 150 Q 100 130 180 90 T 350 70 T 490 35 L 490 190 L 10 190 Z" 
                  fill="url(#chart-gradient)" 
                />

                {/* Main Glowing Gold Curve */}
                <path 
                  d="M 10 150 Q 100 130 180 90 T 350 70 T 490 35" 
                  fill="none" 
                  stroke="#FFFFFF" 
                  strokeWidth="2.5" 
                  strokeLinecap="round"
                  filter="url(#gold-glow)"
                />

                {/* Highlight Anchor Nodes */}
                <circle cx="10" cy="150" r="4" fill="#0B0C10" stroke="#FFFFFF" strokeWidth="2" />
                <circle cx="135" cy="113" r="4" fill="#0B0C10" stroke="#FFFFFF" strokeWidth="2" />
                <circle cx="265" cy="80" r="4" fill="#0B0C10" stroke="#FFFFFF" strokeWidth="2" />
                <circle cx="390" cy="50" r="4" fill="#0B0C10" stroke="#FFFFFF" strokeWidth="2" />
                <circle cx="490" cy="35" r="5" fill="#FFFBF0" stroke="#FFFFFF" strokeWidth="3" />
              </svg>
            </div>

            {/* X-Axis labels */}
            <div className="flex justify-between items-center px-2 pt-3 border-t border-white/[0.03] text-[9px] font-mono text-slate-500 uppercase tracking-widest leading-none">
              <span>Nov</span>
              <span>Jan</span>
              <span>Mar</span>
              <span>May</span>
              <span>Active Cycle ({data.activeMonth})</span>
            </div>
          </motion.div>

          {/* Properties Hub Showcase */}
          <motion.div 
            variants={item}
            className="p-6 rounded-3xl border border-white/5 bg-white/[0.01] backdrop-blur-md shadow-lg"
          >
            <div className="flex justify-between items-center mb-6">
              <div>
                <p className="text-[10px] text-slate-500 uppercase tracking-widest font-mono">REAL ESTATE PORTFOLIO</p>
                <h3 className="text-base font-serif font-bold text-white uppercase tracking-wider mt-1">Sovereign Properties</h3>
              </div>
              <span className="text-xs text-white font-mono font-bold">{properties.length} Active Holdings</span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {properties.slice(0, 4).map((p: any) => {
                const count = data.tenants.filter(t => t.propertyId === p.id).length;
                return (
                  <div key={p.id} className="p-4 rounded-2xl bg-white/[0.02] border border-white/10 flex items-center justify-between group hover:border-white/30 transition-all">
                    <div className="flex items-center gap-3">
                      <div className="w-10 h-10 bg-white/10 border border-white/20 rounded-xl flex items-center justify-center text-white">
                        <Home className="w-4 h-4" />
                      </div>
                      <div>
                        <h4 className="text-xs font-serif font-black text-white uppercase tracking-wide">{p.name}</h4>
                        <p className="text-[9px] font-mono text-slate-500 mt-0.5 uppercase tracking-wider">Rooms Occupied: {count}</p>
                      </div>
                    </div>
                    <ChevronRight className="w-4 h-4 text-slate-600 group-hover:text-white transition-all transform group-hover:translate-x-1" />
                  </div>
                );
              })}
            </div>
          </motion.div>

        </div>

        {/* Right Column (33%) */}
        <div className="space-y-8">
          
          {/* Financial Health Circular SVG Ring and details */}
          <motion.div 
            variants={item}
            className="p-6 rounded-3xl border border-white/15 bg-[#0B0C10]/95 backdrop-blur-md shadow-xl text-center flex flex-col justify-between"
          >
            <div>
              <p className="text-[10px] text-slate-500 uppercase tracking-widest font-mono mb-6">VAULT REVENUE DISTRIBUTION</p>
              
              {/* Premium Glow progress ring */}
              <div className="relative w-44 h-44 mx-auto mb-8 flex items-center justify-center">
                <svg className="w-full h-full transform -rotate-90" viewBox="0 0 100 100">
                  {/* Track ring */}
                  <circle 
                    cx="50" 
                    cy="50" 
                    r="40" 
                    fill="transparent" 
                    stroke="rgba(255,255,255,0.02)" 
                    strokeWidth="8" 
                  />
                  {/* Glowing neon shadow ring */}
                  <circle 
                    cx="50" 
                    cy="50" 
                    r="40" 
                    fill="transparent" 
                    stroke="#FFFFFF" 
                    strokeWidth="8" 
                    strokeDasharray={251.2}
                    strokeDashoffset={251.2 - (251.2 * collectionPercentage) / 100}
                    strokeLinecap="round"
                    className="opacity-20 blur-[4px]"
                  />
                  {/* Active gold progress ring */}
                  <circle 
                    cx="50" 
                    cy="50" 
                    r="40" 
                    fill="transparent" 
                    stroke="url(#gold-glow)" 
                    strokeWidth="8" 
                    strokeDasharray={251.2}
                    strokeDashoffset={251.2 - (251.2 * collectionPercentage) / 100}
                    strokeLinecap="round"
                    className="transition-all duration-1000 ease-out"
                    style={{ stroke: '#FFFFFF' }}
                  />
                </svg>
                {/* Center Stats */}
                <div className="absolute inset-0 flex flex-col items-center justify-center">
                  <span className="text-3xl font-bold font-mono text-[#FFFBF0] tracking-tight">{collectionPercentage}%</span>
                  <span className="text-[8px] font-black uppercase text-white font-mono tracking-widest mt-1">SECURED RATIO</span>
                </div>
              </div>

              {/* Status information ledger */}
              <div className="space-y-3.5 text-left pt-4 border-t border-white/[0.04] text-xs font-medium">
                <div className="flex justify-between items-center">
                  <div className="flex items-center gap-2">
                    <span className="w-2 h-2 rounded-full bg-white" />
                    <span className="text-slate-400">Paid Accounts</span>
                  </div>
                  <span className="font-mono text-white font-bold">{stats.paidCount} of {stats.totalCount}</span>
                </div>
                <div className="flex justify-between items-center">
                  <div className="flex items-center gap-2">
                    <span className="w-2 h-2 rounded-full bg-rose-500" />
                    <span className="text-slate-400">Awaiting Depositories</span>
                  </div>
                  <span className="font-mono text-white font-bold">{stats.totalCount - stats.paidCount} tenants</span>
                </div>
                <div className="flex justify-between items-center">
                  <div className="flex items-center gap-2">
                    <span className="w-2 h-2 rounded-full bg-amber-500" />
                    <span className="text-slate-400">Total Delayed Arrears</span>
                  </div>
                  <span className="font-mono text-slate-100 font-bold">{formatCurrency(stats.totalArrears)}</span>
                </div>
              </div>
            </div>
          </motion.div>

          {/* Quick Action shortcuts & Console Actions */}
          <motion.div 
            variants={item}
            className="p-6 rounded-3xl border border-white/5 bg-white/[0.01] backdrop-blur-md shadow-lg"
          >
            <p className="text-[10px] text-slate-500 uppercase tracking-widest font-mono mb-4 text-left">QUICK ACTION CONSOLE</p>
            <div className="space-y-3">
              <button 
                onClick={() => setBatchModal({ open: true })}
                className="w-full flex items-center justify-between p-3 rounded-xl bg-white/[0.02] border border-white/5 hover:border-white/35 hover:bg-white/[0.04] font-serif uppercase tracking-widest font-black text-[9px] text-white text-left transition-all cursor-pointer"
              >
                <span>Initialize Batch Overrides</span>
                <ChevronRight className="w-3.5 h-3.5 shrink-0" />
              </button>
              
              <div className="p-3 rounded-xl bg-white/5 border border-white/10 flex items-center gap-3">
                <FileText className="w-5 h-5 text-white shrink-0" />
                <div className="text-left">
                  <h4 className="text-[10px] font-serif font-black text-[#FFFBF0] uppercase">Auditable Logs Secure</h4>
                  <p className="text-[8px] text-slate-400 font-mono mt-0.5">Database integrity holds clean signatures.</p>
                </div>
              </div>
            </div>
          </motion.div>

        </div>

      </div>

    </motion.div>
  );
}

function _DeprecatedAdministrativeHubView({ 
  properties, addProperty, updateProperty, deleteProperty, setPropertyModal,
  history, onShowDetail, updateHistoryTenant,
  data, restoreData, quotaUsage, cleanOldHistory, dataStats, recalculateBalances, auditLogs, supportMasterOverrideMode, toggleSupportMasterMode, clearAuditLogs,
  googleUser,
  googleToken,
  googleBackups,
  isDriveBackingUp,
  isDriveLoadingBackups,
  isDriveRestoring,
  googleAuthError,
  setGoogleAuthError,
  setGoogleToken,
  setGoogleUser,
  handleGoogleSignIn,
  handleGoogleLogout,
  handleBackupToDrive,
  handleRestoreFromDrive,
  fetchDriveBackups,
  showToast,
  calendarSystem,
  setCalendarSystem,
  setActiveMonth
}: any) {
  const [activeSubTab, setActiveSubTab] = useState<'properties' | 'history' | 'settings'>('properties');
  
  return (
    <div className="space-y-6">
      {/* Sub tabs of Administrative Hub: Clean modern design, absolutely zero gold */}
      <div className="flex gap-2 p-1.5 bg-[#1A1B20]/80 rounded-[20px] border border-white/5 max-w-xl">
        {[
          { id: 'properties', label: 'Holdings & Properties' },
          { id: 'history', label: 'Transaction History' },
          { id: 'settings', label: 'System Configurations' }
        ].map(tab => (
          <button
            key={tab.id}
            onClick={() => setActiveSubTab(tab.id as any)}
            className={cn(
              "flex-1 py-2 text-[10px] font-bold uppercase tracking-wider rounded-xl transition-all cursor-pointer",
              activeSubTab === tab.id 
                ? "bg-white text-slate-950 font-black shadow-[0_4px_12px_rgba(255,255,255,0.15)]" 
                : "text-[#8A8D98] hover:text-white"
            )}
          >
            {tab.label}
          </button>
        ))}
      </div>

      <AnimatePresence mode="wait">
        <motion.div
          key={activeSubTab}
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -10 }}
          transition={{ duration: 0.2 }}
        >
          {activeSubTab === 'properties' && (
            <_DeprecatedPropertiesView 
              properties={properties} 
              addProperty={addProperty} 
              updateProperty={updateProperty} 
              deleteProperty={deleteProperty} 
              setPropertyModal={setPropertyModal}
            />
          )}
          {activeSubTab === 'history' && (
            <_DeprecatedHistoryView 
              history={history} 
              onShowDetail={onShowDetail}
              updateHistoryTenant={updateHistoryTenant}
            />
          )}
          {activeSubTab === 'settings' && (
            <_DeprecatedSettingsView 
              data={data} 
              restoreData={restoreData} 
              quotaUsage={quotaUsage} 
              cleanOldHistory={cleanOldHistory}
              dataStats={dataStats}
              recalculateBalances={recalculateBalances}
              auditLogs={auditLogs}
              supportMasterOverrideMode={supportMasterOverrideMode}
              toggleSupportMasterMode={toggleSupportMasterMode}
              clearAuditLogs={clearAuditLogs}
              googleUser={googleUser}
              googleToken={googleToken}
              googleBackups={googleBackups}
              isDriveBackingUp={isDriveBackingUp}
              isDriveLoadingBackups={isDriveLoadingBackups}
              isDriveRestoring={isDriveRestoring}
              googleAuthError={googleAuthError}
              setGoogleAuthError={setGoogleAuthError}
              setGoogleToken={setGoogleToken}
              setGoogleUser={setGoogleUser}
              handleGoogleSignIn={handleGoogleSignIn}
              handleGoogleLogout={handleGoogleLogout}
              handleBackupToDrive={handleBackupToDrive}
              handleRestoreFromDrive={handleRestoreFromDrive}
              fetchDriveBackups={fetchDriveBackups}
              showToast={showToast}
              calendarSystem={calendarSystem}
              setCalendarSystem={setCalendarSystem}
              setActiveMonth={setActiveMonth}
            />
          )}
        </motion.div>
      </AnimatePresence>
    </div>
  );
}

function _DeprecatedPropertiesView({ properties, addProperty, updateProperty, deleteProperty, setPropertyModal }: any) {
  return (
    <div className="space-y-6">
      <div className="flex justify-between items-center border-b border-white/5 pb-4">
        <div>
          <h2 className="text-lg font-black text-white uppercase tracking-wider">Properties Holdings</h2>
          <p className="text-[#8A8D98] text-[10px] uppercase font-mono tracking-widest mt-1 mb-1">{properties.length} Active Estates</p>
        </div>
        <button 
          onClick={() => setPropertyModal({ open: true })}
          className="px-4 py-2 bg-white hover:bg-neutral-100 text-slate-950 font-sans font-black uppercase text-[10px] tracking-widest rounded-xl transition-all shadow-md hover:scale-[1.02] cursor-pointer flex items-center gap-1.5"
        >
          <Plus className="w-3.5 h-3.5" />
          New Property
        </button>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
      {properties.map((p: any) => (
        <div key={p.id} className="card group hover:bg-white/[0.08]">
          <div className="p-6">
            <div className="flex justify-between items-start mb-6">
              <div className="w-12 h-12 bg-blue-500/10 rounded-2xl flex items-center justify-center border border-blue-500/20">
                <Home className="w-6 h-6 text-blue-400" />
              </div>
              <div className="flex gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                <button 
                  onClick={() => setPropertyModal({ open: true, data: p })}
                  className="p-2 hover:bg-white/10 rounded-xl text-slate-400 hover:text-white transition-colors"
                >
                  <Edit2 className="w-4 h-4" />
                </button>
                <button 
                  onClick={() => deleteProperty(p.id)}
                  className="p-2 hover:bg-red-500/10 rounded-xl text-slate-500 hover:text-red-400 transition-colors"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            </div>
            <h3 className="text-2xl font-bold text-white mb-1 tracking-tight">{p.name}</h3>
            <p className="text-slate-400 text-sm mb-6 line-clamp-1 opacity-60 italic">{p.address}</p>
            <div className="grid grid-cols-2 gap-4 pt-6 border-t border-white/10">
               <div>
                 <p className="text-[10px] font-bold text-slate-500 uppercase tracking-widest mb-1">Elec Rate</p>
                 <p className="font-mono font-bold text-blue-300">{formatCurrency(p.electricRate)}</p>
               </div>
               <div>
                 <p className="text-[10px] font-bold text-slate-500 uppercase tracking-widest mb-1">Water Rate</p>
                 <p className="font-mono font-bold text-blue-300">{formatCurrency(p.waterRate)}</p>
               </div>
            </div>
          </div>
        </div>
      ))}
      
      {/* Empty State / Add New */}
      {properties.length === 0 && (
         <div 
          onClick={() => setPropertyModal({ open: true })}
          className="col-span-full border-2 border-dashed border-white/10 rounded-3xl p-16 text-center hover:border-blue-500/50 hover:bg-white/5 transition-all cursor-pointer group"
         >
            <div className="w-16 h-16 bg-white/5 rounded-full flex items-center justify-center mx-auto mb-6 group-hover:bg-blue-500/20 transition-all">
              <Plus className="w-10 h-10 text-slate-600 group-hover:text-blue-400" />
            </div>
            <h3 className="text-xl font-bold text-white tracking-tight">Create your first property</h3>
            <p className="text-slate-500 text-sm mt-3 max-w-xs mx-auto">Add a house, building or society to start managed billing.</p>
         </div>
      )}
    </div>
    </div>
  );
}

function _DeprecatedTenantsView({ tenants, properties, selectedPropertyId, setSelectedPropertyId, searchQuery, setSearchQuery, statusFilter, setStatusFilter, updateTenant, deleteTenant, setTenantModal, downloadSummaryCSV, setBatchModal, setBulkTableModal, rolloverPrompt, setRolloverPrompt, setPaymentModal, pushToUndo, selectedTenantIds, setSelectedTenantIds, shareViaWhatsApp, handleBulkWhatsApp, isBulkSending, bulkProgress, processingId, setProcessingId, onOpenProfile, recalculateBalances, activeMonth, calendarSystem, showToast }: any) {
  const [bulkProcessing, setBulkProcessing] = useState(false);
  const [focusedTenantId, setFocusedTenantId] = useState<string | null>(null);
  
  const toggleSelection = (id: string, e: React.MouseEvent) => {
    e.stopPropagation(); // prevent selection card focus trigger
    const next = new Set(selectedTenantIds);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setSelectedTenantIds(next);
  };

  const toggleAll = () => {
    if (selectedTenantIds.size === tenants.length) {
      setSelectedTenantIds(new Set());
    } else {
      setSelectedTenantIds(new Set(tenants.map((t: any) => t.id)));
    }
  };

  const handleManualBatch = () => {
    if (tenants.length === 0) {
      alert('No tenants found in current selection');
      return;
    }
    setBatchModal({ open: true, tenants });
  };

  const downloadReceipt = async (tenant: any) => {
    setProcessingId(tenant.id);
    console.log(`Starting download for ${tenant.name}`);
    try {
      const element = document.getElementById(`receipt-${tenant.id}`);
      if (!element) throw new Error("Receipt element not found");
      
      const canvas = await safeHtml2Canvas(element, { 
        scale: 2, 
        useCORS: true, 
        logging: true,
        backgroundColor: '#FFFFFF'
      });
      const url = canvas.toDataURL("image/png");
      const link = document.createElement("a");
      link.href = url;
      link.download = `receipt_${tenant.name.replace(/\s+/g, '_')}_${tenant.roomNumber}.png`;
      link.click();
    } catch (e) {
      console.error("Download failed for tenant:", tenant.name, e);
      alert(`Failed to generate receipt for ${tenant.name}. Check console for details.`);
    } finally {
      setProcessingId(null);
    }
  };

  const getReceiptIdHelper = (tenantId: string, monthName: string) => {
    let hash = 0;
    const str = tenantId + monthName;
    for (let i = 0; i < str.length; i++) {
      hash = (hash << 5) - hash + str.charCodeAt(i);
      hash |= 0;
    }
    return Math.abs(hash % 90000) + 10000;
  };

  const generateReceiptHTML = (tenant: any): string => {
    const element = document.getElementById(`receipt-${tenant.id}`);
    if (!element) return '';
    
    // Copy the DOM element
    const clone = element.cloneNode(true) as HTMLElement;
    
    // Explicit style fixes requested: width 820px, margin 0 auto, style copy, Google fonts, no offset
    clone.style.width = '820px';
    clone.style.margin = '0 auto';
    clone.style.backgroundColor = '#FFFFFF';
    clone.style.color = '#0F172A';
    clone.style.padding = '32px';
    clone.style.boxShadow = 'none';
    clone.style.border = '1px solid #CBD5E1';
    clone.style.display = 'block';

    let stylesAndFontsHead = '';
    stylesAndFontsHead += `<link rel="preconnect" href="https://fonts.googleapis.com">\n`;
    stylesAndFontsHead += `<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>\n`;
    stylesAndFontsHead += `<link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800;900&family=JetBrains+Mono:wght@400;500;600;700&display=swap" rel="stylesheet">\n`;
    
    // Extract actual active CSS rules including programmatically injected CSSOM rules (like Vite/Tailwind inserts)
    let combinedSinglePrintCss = '';
    const processSinglePrintStyleSheet = (sheet: CSSStyleSheet) => {
      try {
        const rules = sheet.cssRules || sheet.rules;
        if (!rules) return;
        for (let i = 0; i < rules.length; i++) {
          const rule = rules[i];
          if (rule instanceof CSSImportRule && rule.styleSheet) {
            processSinglePrintStyleSheet(rule.styleSheet);
          } else if (rule.cssText) {
            combinedSinglePrintCss += rule.cssText + '\n';
          }
        }
      } catch (e) {
        // Ignore cross-origin stylesheet permission issues
      }
    };

    const activeSheetsForSingle = Array.from(document.styleSheets) as CSSStyleSheet[];
    for (const sheet of activeSheetsForSingle) {
      processSinglePrintStyleSheet(sheet);
    }

    const sanitizedSinglePrintCss = cleanModernColors(combinedSinglePrintCss);
    stylesAndFontsHead += `<style>${sanitizedSinglePrintCss}</style>\n`;

    return `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <title>Receipt - ${tenant.name}</title>
  ${stylesAndFontsHead}
  <style>
    body {
      background-color: #FFFFFF !important;
      color: #0F172A !important;
      padding: 40px 0 !important;
      margin: 0 !important;
    }
    .receipt-card {
      width: 380px !important;
      min-width: 380px !important;
      max-width: 380px !important;
      margin: 0 auto !important;
      background: #FFFFFF !important;
      color: #0A0A0A !important;
      box-shadow: none !important;
      border: 1px solid #E5E7EB !important;
      padding: 24px 20px !important;
    }
  </style>
</head>
<body>
  ${clone.outerHTML}
</body>
</html>`;
  };

  function handleBulkPrint() {
    const targets = selectedTenantIds && selectedTenantIds.size > 0 
      ? tenants.filter((t: any) => selectedTenantIds.has(t.id))
      : tenants;
    
    if (targets.length === 0) {
      alert("No receipts found to print.");
      return;
    }

    const iframe = document.createElement('iframe');
    iframe.style.position = 'fixed';
    iframe.style.right = '0';
    iframe.style.bottom = '0';
    iframe.style.width = '0';
    iframe.style.height = '0';
    iframe.style.border = '0';
    document.body.appendChild(iframe);

    const iframeDoc = iframe.contentWindow || iframe.contentDocument;
    if (!iframeDoc) {
      alert("Failed to build printing frame.");
      return;
    }

    let stylesAndFontsHead = '';
    stylesAndFontsHead += `<link rel="preconnect" href="https://fonts.googleapis.com">\n`;
    stylesAndFontsHead += `<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>\n`;
    stylesAndFontsHead += `<link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800;900&family=JetBrains+Mono:wght@400;500;600;700&display=swap" rel="stylesheet">\n`;
    
    // Extract actual active CSS rules including programmatically injected CSSOM rules (like Vite/Tailwind inserts)
    let combinedPrintCss = '';
    const processPrintStyleSheet = (sheet: CSSStyleSheet) => {
      try {
        const rules = sheet.cssRules || sheet.rules;
        if (!rules) return;
        for (let i = 0; i < rules.length; i++) {
          const rule = rules[i];
          if (rule instanceof CSSImportRule && rule.styleSheet) {
            processPrintStyleSheet(rule.styleSheet);
          } else if (rule.cssText) {
            combinedPrintCss += rule.cssText + '\n';
          }
        }
      } catch (e) {
        // Ignore cross-origin stylesheet permission issues
      }
    };

    const activeSheets = Array.from(document.styleSheets) as CSSStyleSheet[];
    for (const sheet of activeSheets) {
      processPrintStyleSheet(sheet);
    }

    const sanitizedPrintCss = cleanModernColors(combinedPrintCss);
    stylesAndFontsHead += `<style>${sanitizedPrintCss}</style>\n`;

    const receiptsPagesHTML = targets.map((tenant: any) => {
      const element = document.getElementById(`receipt-${tenant.id}`);
      if (!element) return '';
      const clone = element.cloneNode(true) as HTMLElement;
      clone.style.width = '100%';
      clone.style.maxWidth = '800px';
      clone.style.margin = '0 auto';
      clone.style.boxShadow = 'none';
      clone.style.border = '1px solid #CBD5E1';
      clone.style.padding = '24px';
      return `<div class="print-page receipt-page-wrapper" style="page-break-after: always; break-after: page; margin-bottom: 40px; background: #FFFFFF; padding: 20px;">
        ${clone.outerHTML}
      </div>`;
    }).join('\n');

    const printHTML = `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <title>Print Receipts</title>
  ${stylesAndFontsHead}
  <style>
    body {
      background-color: #FFFFFF !important;
      color: #0F172A !important;
      margin: 0 !important;
      padding: 0 !important;
    }
    .print-page {
      page-break-after: always !important;
      break-after: page !important;
    }
    @media print {
      body {
        background-color: #FFFFFF !important;
        color: #0F172A !important;
      }
      .receipt-page-wrapper {
        border: none !important;
        padding: 0 !important;
        margin: 0 !important;
        background: #FFFFFF !important;
      }
      .receipt-card {
        border: 1px solid #E5E7EB !important;
        box-shadow: none !important;
        background: #FFFFFF !important;
        color: #0A0A0A !important;
        padding: 24px 20px !important;
        width: 380px !important;
        min-width: 380px !important;
        max-width: 380px !important;
        margin: 0 auto !important;
      }
    }
  </style>
</head>
<body>
  ${receiptsPagesHTML}
  <script>
    window.onload = function() {
      setTimeout(function() {
        window.focus();
        window.print();
        setTimeout(function() {
          window.frameElement.remove();
        }, 1000);
      }, 500);
    };
  </script>
</body>
</html>`;

    const doc = (iframe.contentWindow?.document || (iframe.contentDocument as Document));
    doc.open();
    doc.write(printHTML);
    doc.close();
  };

  async function handleBulkDownload() {
    const targets = selectedTenantIds && selectedTenantIds.size > 0 
      ? tenants.filter((t: any) => selectedTenantIds.has(t.id))
      : tenants;

    if (targets.length === 0) {
      showToast?.('No receipts found to download.', 'info');
      return;
    }

    setBulkProcessing(true);
    const zip = new JSZip();
    const folder = zip.folder('receipts');
    const dateStr = new Date().toISOString().split('T')[0];
    const zipFilename = `Rentflo_Receipts_${dateStr}.zip`;
    let capturedCount = 0;

    try {
      if (document.fonts && document.fonts.ready) {
        try { await document.fonts.ready; } catch {}
      }

      const cachedDates = getCachedIssueDates();
      const propMap = new Map<string, Property>();
      for (let i = 0; i < properties.length; i++) {
        propMap.set(properties[i].id, properties[i]);
      }
      const CHUNK_SIZE = 8;

      for (let start = 0; start < targets.length; start += CHUNK_SIZE) {
        const chunk = targets.slice(start, start + CHUNK_SIZE);
        const rendered = chunk.map((tenant: any) => {
          const prop = propMap.get(tenant.propertyId);
          if (!prop) return { tenant, canvas: null as HTMLCanvasElement | null };
          try {
            return { tenant, canvas: renderReceiptToCanvas(prop, tenant, activeMonth || 'Current Cycle', 3, cachedDates) };
          } catch (itemErr) {
            console.error(`Failed to render receipt for ${tenant.name}`, itemErr);
            return { tenant, canvas: null as HTMLCanvasElement | null };
          }
        });

        const blobs = await Promise.all(
          rendered.map(async ({ tenant, canvas }) => {
            if (!canvas) return null;
            try {
              const blob = await canvasToPngBlob(canvas);
              return { tenant, blob };
            } finally {
              canvas.width = 0;
              canvas.height = 0;
            }
          })
        );

        for (const item of blobs) {
          if (item && item.blob && item.blob.size > 0) {
            const cleanName = String(item.tenant.name || 'tenant').replace(/[^a-zA-Z0-9_-]+/g, '_');
            const invoiceNum = getReceiptIdHelper(item.tenant.id, activeMonth || 'Current_Cycle');
            folder?.file(`${cleanName}-${dateStr}-${invoiceNum}.png`, item.blob);
            capturedCount++;
          }
        }
      }

      if (capturedCount === 0) {
        showToast?.('Could not generate any receipts. Please try again.', 'error');
        return;
      }

      const zipBlob = await zip.generateAsync({
        type: 'blob',
        compression: 'STORE',
        mimeType: 'application/zip'
      });

      let downloaded = false;
      try {
        const url = URL.createObjectURL(zipBlob);
        const link = document.createElement('a');
        link.href = url;
        link.download = zipFilename;
        link.style.display = 'none';
        document.body.appendChild(link);
        link.click();
        setTimeout(() => {
          document.body.removeChild(link);
          URL.revokeObjectURL(url);
        }, 4000);
        downloaded = true;
      } catch (anchorErr) {
        console.warn('Anchor ZIP download failed, trying fallbacks:', anchorErr);
      }

      if (!downloaded && typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
        try {
          const zipFile = new File([zipBlob], zipFilename, { type: 'application/zip' });
          if (!navigator.canShare || navigator.canShare({ files: [zipFile] })) {
            await navigator.share({ files: [zipFile], title: zipFilename });
            downloaded = true;
          }
        } catch (shareErr) {
          console.warn('Web Share API fallback failed:', shareErr);
        }
      }

      if (!downloaded) {
        saveAs(zipBlob, zipFilename);
      }

      showToast?.(`Downloaded ${capturedCount} receipt${capturedCount === 1 ? '' : 's'} as ZIP.`, 'success');
    } catch (e) {
      console.error('Bulk download failed', e);
      showToast?.('Failed to create receipts backup ZIP. Please try again.', 'error');
    } finally {
      setBulkProcessing(false);
    }
  };

  // Determine active detailed tenant profile
  const activeTenant = tenants.find((t: any) => t.id === focusedTenantId) || tenants[0];
  const activeProp = activeTenant ? properties.find((p: any) => p.id === activeTenant.propertyId) : null;
  const activeDetail = activeTenant && activeProp ? getTenantBillingDetails(activeTenant, activeProp) : null;

  return (
    <div className="space-y-6">
      {/* Main Dual-Column/Triple-Column Workspace transformed into a responsive bento-inspired high-fidelity grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        
        {/* COLUMN 1: VERTICAL CONTROLS DOCK (Separated but aligned vertically) */}
        <div className="lg:col-span-3 flex flex-col gap-4">
          
          {/* Glass Card 1: Search */}
          <div className="p-4 rounded-[24px] bg-[#1A1B20]/80 backdrop-blur-md border border-white/5 space-y-3">
            <span className="text-[9px] font-black text-[#8A8D98] uppercase tracking-widest block font-mono">Search Ledger</span>
            <div className="relative">
              <Search className="absolute left-4 top-1/2 -translate-y-1/2 w-4 h-4 text-[#8A8D98]" />
              <input 
                type="text" 
                placeholder="Search portfolios..." 
                className="w-full bg-[#282A30]/40 border border-white/5 rounded-full px-5 py-2.5 pl-11 text-xs text-white placeholder-[#8A8D98] focus:ring-1 focus:ring-white outline-none"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
              />
            </div>
          </div>

          {/* Glass Card 2: Property Filter */}
          <div className="p-4 rounded-[24px] bg-[#1A1B20]/80 backdrop-blur-md border border-white/5 space-y-3">
            <span className="text-[9px] font-black text-[#8A8D98] uppercase tracking-widest block font-mono">Holdings filter</span>
            <select 
              className="w-full bg-[#282A30]/50 hover:bg-[#282A30]/70 text-slate-300 font-mono text-[10px] uppercase tracking-wider rounded-full px-4 py-2.5 outline-none border border-white/5 cursor-pointer"
              value={selectedPropertyId}
              onChange={(e) => setSelectedPropertyId(e.target.value)}
            >
              <option value="all">Properties: All</option>
              {properties.map((p: any) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          </div>

          {/* Glass Card 3: Status Filter */}
          <div className="p-4 rounded-[24px] bg-[#1A1B20]/80 backdrop-blur-md border border-white/5 space-y-3">
            <span className="text-[9px] font-black text-[#8A8D98] uppercase tracking-widest block font-mono">Invoice status</span>
            <select 
              className="w-full bg-[#282A30]/50 hover:bg-[#282A30]/70 text-slate-300 font-mono text-[10px] uppercase tracking-wider rounded-full px-4 py-2.5 outline-none border border-white/5 cursor-pointer"
              value={statusFilter}
              onChange={(e: any) => setStatusFilter(e.target.value)}
            >
              <option value="all">Status: All</option>
              <option value="paid">Paid Only</option>
              <option value="unpaid">Unpaid Only</option>
            </select>
          </div>

          {/* Glass Card 4: Action & Operations */}
          <div className="p-4 rounded-[24px] bg-[#1A1B20]/80 backdrop-blur-md border border-white/5 space-y-3">
            <span className="text-[9px] font-black text-[#8A8D98] uppercase tracking-widest block font-mono">Actions</span>
            <div className="flex flex-col gap-2">
              <button 
                onClick={() => setBulkTableModal({ open: true })}
                className="w-full py-2.5 bg-slate-950 hover:bg-slate-900 border border-white/20 text-white font-black uppercase tracking-wider rounded-full transition-all cursor-pointer flex items-center justify-center gap-2 text-[10px]"
                title="Enter all electricity and water data units serially in a tabular format"
              >
                <Clipboard className="w-3.5 h-3.5" />
                Bulk Utility Entry
              </button>
              <button
                onClick={() => {
                  recalculateBalances();
                  alert('Arrears Recalculation Triggered: Auto-sync completed and remaining balances recalculated downstream.');
                }}
                className="w-full py-2.5 bg-white/10 hover:bg-white/20 text-white font-black uppercase tracking-wider rounded-full border border-white/30 transition-all cursor-pointer flex items-center justify-center gap-2 text-[10px]"
                title="Force synchronization with past months' arrears"
              >
                <ArrowDownUp className="w-3.5 h-3.5" />
                Sync Now
              </button>
            </div>
          </div>

          {/* Glass Card 5: Month Rollover Control */}
          <div className="p-4 rounded-[24px] bg-[#1A1B20]/80 backdrop-blur-md border border-white/5 space-y-3">
            <span className="text-[9px] font-black text-[#8A8D98] uppercase tracking-widest block font-mono">Monthly Rollover</span>
            <div className="bg-slate-950/50 p-3 rounded-xl border border-white/5 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-[10px] text-slate-400">Current Cycle</span>
                <span className="text-[10px] font-bold text-white font-mono">{activeMonth || 'Current Month'}</span>
              </div>
              <div className="flex items-center justify-between text-[9px] text-[#8A8D98] font-mono border-t border-white/5 pt-2">
                <span>Utility Carriage</span>
                <span className="text-white font-bold">Enabled</span>
              </div>
            </div>
            
            <button
              onClick={() => {
                const currentMonth = new Date().toLocaleDateString('en-IN', { month: 'long', year: 'numeric' });
                setRolloverPrompt({ open: true, month: currentMonth });
              }}
              className="w-full py-2.5 bg-gradient-to-r from-amber-500/10 to-amber-600/10 hover:from-amber-500/20 hover:to-amber-600/20 text-amber-400 font-black uppercase tracking-wider rounded-full border border-amber-500/20 hover:border-amber-500/40 transition-all cursor-pointer flex items-center justify-center gap-2 text-[10px]"
              title="Carry forward utility billing data to the next month"
            >
              <Calendar className="w-3.5 h-3.5" />
              Roll Over Month
            </button>
          </div>
        </div>

        {/* COLUMN 2: DIGITALLY POLISHED TENANT CARD GRID BLOCK (Replacing simple list/table) */}
        <div className="lg:col-span-4 space-y-4">
          <div className="neo-contrast-light-block p-6 flex flex-col min-h-[550px] relative">
            
            {/* Header capsule control band */}
            <div className="flex justify-between items-center mb-6 pb-4 border-b border-stone-200">
              <div>
                <span className="text-[9px] font-bold text-stone-400 uppercase tracking-widest block font-mono">PORTFOLIO REGISTRY</span>
                <h3 className="text-lg font-bold text-stone-900 tracking-tight font-serif flex items-center gap-2">
                  Bill Ledger Cards
                  <span className="px-2.5 py-0.5 bg-stone-100 text-stone-700 rounded-full font-mono font-black text-[9px]">{tenants.length}</span>
                </h3>
              </div>
              <div className="flex gap-1.5">
                <button 
                  onClick={toggleAll}
                  className="px-2.5 py-1 text-[8px] font-mono tracking-widest uppercase font-black bg-stone-50 hover:bg-stone-150 text-stone-700 rounded-md border border-stone-200 transition-colors cursor-pointer"
                >
                  {selectedTenantIds.size === tenants.length ? "Clear All" : "Select All"}
                </button>
              </div>
            </div>

            {/* Grid of cards replacing the current list/table */}
            <div className="space-y-4 flex-1 overflow-y-auto max-h-[480px] pr-1.5 custom-scrollbar">
              {tenants.map((t: any) => {
                const prop = properties.find((p: any) => p.id === t.propertyId)!;
                if (!prop) return null;
                
                const detail = getTenantBillingDetails(t, prop);
                const isSelected = selectedTenantIds.has(t.id);
                const isFocused = activeTenant?.id === t.id;

                const remaining = detail.remaining !== undefined ? detail.remaining : Math.max(0, detail.totalDue - (t.paidAmount || 0));

                // Status Badge Logic: Paid | Partial | Overdue
                let status = "Overdue";
                let statusClass = "bg-rose-500/10 text-rose-600 border border-rose-500/10";
                if (t.isPaid || remaining <= 0) {
                  status = "Paid";
                  statusClass = "bg-white/10 text-white border border-white/20";
                } else if ((t.paidAmount || 0) > 0 || (detail.paidAmount || 0) > 0) {
                  status = "Partial";
                  statusClass = "bg-amber-500/10 text-amber-600 border border-amber-500/15";
                }

                const dueColor = remaining <= 0 ? "text-white" : "text-rose-600";
                const initials = t.name.split(' ').map((n: string) => n[0]).join('').substring(0, 2).toUpperCase();

                return (
                  <div 
                    key={t.id} 
                    onClick={() => setFocusedTenantId(t.id)}
                    className={cn(
                      "p-4 rounded-3xl border transition-all duration-200 flex flex-col justify-between gap-4 cursor-pointer relative overflow-hidden text-left",
                      isFocused 
                        ? "bg-white/[0.08] border-white/20 shadow-[0_8px_30px_rgb(0,0,0,0.4)]" 
                        : "bg-white/[0.02] border-white/5 hover:border-white/15 hover:shadow-md"
                    )}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-center gap-3">
                        {/* selection checkbox */}
                        <button 
                          onClick={(e) => toggleSelection(t.id, e)}
                          className={cn(
                            "w-5 h-5 rounded-md flex items-center justify-center transition-colors border shrink-0",
                            isSelected 
                              ? "bg-white border-white text-slate-950" 
                              : isFocused 
                                ? "border-white/40 hover:border-white text-transparent"
                                : "border-white/20 hover:border-white/40 text-transparent"
                          )}
                        >
                          {isSelected && <Check className="w-3.5 h-3.5" />}
                        </button>

                        {/* Circular Avatar */}
                        <div className={cn(
                          "w-11 h-11 rounded-full font-bold font-sans text-xs flex items-center justify-center border shrink-0 uppercase shadow-sm",
                          isFocused 
                            ? "bg-white/15 text-white border-white/20" 
                            : "bg-white/[0.02] text-slate-400 border-white/5"
                        )}>
                          {initials}
                        </div>

                        <div className="space-y-0.5">
                          <h4 className="font-bold text-sm tracking-tight font-sans text-white">
                            {t.name}
                          </h4>
                          <p className="text-[10px] font-medium text-slate-400">
                            {prop ? prop.name : 'Unknown'} • Rm {t.roomNumber}
                          </p>
                        </div>
                      </div>

                      <div className="flex flex-col items-end gap-1 shrink-0 text-right">
                        <span className={cn("px-2 py-0.5 rounded-full text-[8px] font-black uppercase tracking-wider", statusClass)}>
                          {status}
                        </span>
                        <span className={cn("font-mono font-black text-xs tracking-tight", isFocused ? dueColor : remaining <= 0 ? "text-white" : "text-rose-500")}>
                          {formatCurrency(remaining)}
                        </span>
                      </div>
                    </div>

                    {/* Quick Buttons Grid for Tactile Operations in Center block */}
                    <div className="grid grid-cols-3 gap-2 border-t border-dashed pt-3 border-white/5">
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          setFocusedTenantId(t.id);
                          downloadReceipt(t);
                        }}
                        className={cn(
                          "py-2 text-[8px] font-black uppercase tracking-widest rounded-xl transition-all flex items-center justify-center gap-1 cursor-pointer border",
                          isFocused 
                            ? "bg-white/10 text-white border-white/20 hover:bg-white/20" 
                            : "bg-white/[0.02] text-slate-300 border-white/5 hover:bg-white/10"
                        )}
                      >
                        <Download className="w-3.5 h-3.5" />
                        Receipt
                      </button>

                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          setFocusedTenantId(t.id);
                          setPaymentModal({ open: true, tenant: t });
                        }}
                        className={cn(
                          "py-2 text-[8px] font-black uppercase tracking-widest rounded-xl transition-all flex items-center justify-center gap-1 cursor-pointer border",
                          isFocused 
                            ? "bg-white text-slate-950 border-white hover:bg-neutral-100" 
                            : "bg-white/10 text-white border-white/20 hover:bg-white/20"
                        )}
                      >
                        <CreditCard className="w-3.5 h-3.5" />
                        Pay
                      </button>

                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          shareViaWhatsApp(t);
                        }}
                        className={cn(
                          "py-2 text-[8px] font-black uppercase tracking-widest rounded-xl transition-all flex items-center justify-center gap-1 cursor-pointer border",
                          isFocused 
                            ? "bg-white/10 text-white border-white/20 hover:bg-white/20" 
                            : "bg-white/[0.02] text-slate-300 border-white/5 hover:bg-white/10"
                        )}
                      >
                        <MessageCircle className="w-3.5 h-3.5 text-white" />
                        Alert
                      </button>
                    </div>
                  </div>
                );
              })}

              {tenants.length === 0 && (
                <div className="py-20 text-center text-stone-400">
                  <Search className="w-10 h-10 mx-auto opacity-30 mb-2" />
                  <p className="text-xs italic">No matching tenants found.</p>
                </div>
              )}
            </div>

            {/* Bottom Outstanding Dues Display */}
            <div className="pt-4 border-t border-stone-200 mt-4 flex items-center justify-between text-stone-500">
              <span className="text-[9px] font-mono font-bold block">TOTAL OUTSTANDING DEPOSIT</span>
              <span className="text-sm font-bold font-serif text-stone-900">
                {formatCurrency(tenants.reduce((acc: number, t: any) => {
                   const prop = properties.find((p: any) => p.id === t.propertyId)!;
                   if (!prop) return acc;
                   const detail = getTenantBillingDetails(t, prop);
                   const rem = detail.remaining !== undefined ? detail.remaining : Math.max(0, detail.outstanding - (t.paidAmount || 0));
                   return acc + (rem > 0 ? rem : 0);
                }, 0))}
              </span>
            </div>
          </div>
        </div>

        {/* RIGHT COLUMN: Luxurious Dark obsidian dashboard detailed deck + separate vertical action dock */}
        <div className="lg:col-span-5 flex flex-col md:flex-row gap-4 items-start">
          {activeTenant ? (
            <>
              {/* Separate Vertical Action Dock (Sleek Glassmorphic Circles, separated but kept together) */}
              <div className="flex md:flex-col flex-row gap-3 w-full md:w-auto p-2 bg-[#1A1B20]/80 backdrop-blur-md rounded-[24px] border border-white/5 justify-center items-center md:sticky md:top-24 select-none shrink-0 md:h-[350px]">
                <div className="flex md:flex-col gap-3 p-1.5 justify-center items-center">
                  <button 
                    onClick={() => shareViaWhatsApp(activeTenant)}
                    className="w-11 h-11 bg-[#282A30]/60 hover:bg-white/10 hover:text-white hover:border-white/20 rounded-full text-slate-300 border border-white/5 transition-all flex items-center justify-center cursor-pointer group shadow-sm"
                    title="Send WhatsApp details"
                  >
                    {processingId === activeTenant.id ? (
                      <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                    ) : (
                      <MessageCircle className="w-5 h-5 group-hover:scale-110 transition-transform" />
                    )}
                  </button>
                  
                  <button 
                    onClick={() => downloadReceipt(activeTenant)}
                    className="w-11 h-11 bg-[#282A30]/60 hover:bg-white/10 hover:text-white hover:border-white/20 rounded-full text-slate-300 hover:text-white border border-white/5 transition-all flex items-center justify-center cursor-pointer group shadow-sm"
                    title="Generate Receipt Image"
                  >
                    {processingId === activeTenant.id ? (
                      <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                    ) : (
                      <Download className="w-5 h-5 group-hover:scale-110 transition-transform" />
                    )}
                  </button>

                  <button 
                    onClick={() => onOpenProfile(activeTenant, activeProp)}
                    className="w-11 h-11 bg-[#282A30]/60 hover:bg-white/10 hover:text-white hover:border-white/20 rounded-full text-slate-300 border border-white/5 transition-all flex items-center justify-center cursor-pointer group shadow-sm"
                    title="Ledger Ledger Manager"
                  >
                    <Edit2 className="w-4.5 h-4.5 group-hover:scale-110 transition-transform" />
                  </button>
                </div>

                <div className="w-full md:w-[1px] h-[1px] md:h-12 bg-white/5 my-1" />

                <div className="flex md:flex-col gap-3 p-1.5 justify-center items-center">
                  <button 
                    onClick={() => {
                      pushToUndo();
                      const willBePaid = !activeTenant.isPaid;
                      if (willBePaid) {
                        const detail = getTenantBillingDetails(activeTenant, activeProp);
                        const dueToPay = detail.outstandingBalance;
                        const newRecord: PaymentRecord = {
                          id: generateId(),
                          amount: dueToPay,
                          date: Date.now(),
                          note: 'Marked Fully Paid',
                          remainingBalance: 0
                        };
                        const newPaidAmount = detail.totalDue;
                        updateTenant(activeTenant.id, {
                          payments: [...(activeTenant.payments || []), newRecord],
                          paidAmount: newPaidAmount,
                          isPaid: true,
                          manualOverrides: activeTenant.manualOverrides ? {
                            ...activeTenant.manualOverrides,
                            paidAmount: newPaidAmount,
                            isPaid: true
                          } : undefined
                        });
                      } else {
                        updateTenant(activeTenant.id, {
                          payments: [],
                          paidAmount: 0,
                          isPaid: false,
                          manualOverrides: activeTenant.manualOverrides ? {
                            ...activeTenant.manualOverrides,
                            paidAmount: 0,
                            isPaid: false
                          } : undefined
                        });
                      }
                    }}
                    className={cn(
                      "w-11 h-11 rounded-full border transition-all flex items-center justify-center cursor-pointer shadow-md group",
                      activeTenant.isPaid 
                        ? "bg-rose-500/10 text-rose-400 border-rose-500/15 hover:bg-rose-500/20" 
                        : "bg-white/10 text-white border-white/15 hover:bg-white/20"
                    )}
                    title={activeTenant.isPaid ? 'Mark Unpaid' : 'Mark Paid'}
                  >
                    {activeTenant.isPaid ? <X className="w-4.5 h-4.5 group-hover:rotate-90 transition-transform" /> : <Check className="w-4.5 h-4.5 group-hover:scale-110 transition-transform" />}
                  </button>

                  <button 
                    onClick={() => deleteTenant(activeTenant.id)}
                    className="w-11 h-11 bg-rose-500/5 hover:bg-rose-500/20 rounded-full text-rose-400 border border-rose-500/10 transition-all flex items-center justify-center cursor-pointer shadow-md group"
                    title="Delete Record"
                  >
                    <Trash2 className="w-4.5 h-4.5 group-hover:scale-115 transition-transform" />
                  </button>
                </div>
              </div>

              {/* Main Detail Dossier Card */}
              <motion.div 
                layoutId={`active-tenant-panel-${activeTenant.id}`}
                className="flex-1 p-8 rounded-[24px] bg-[#1A1B20]/95 border border-white/5 relative overflow-hidden space-y-6 w-full"
              >
                {/* Backglow element */}
                <div className="absolute top-0 right-0 w-44 h-44 bg-white/[0.02] blur-3xl rounded-full pointer-events-none" />

                {/* Top Row: Name, room, and status */}
                <div className="flex flex-col sm:flex-row justify-between sm:items-center gap-4 border-b border-white/5 pb-5">
                  <div className="space-y-1">
                    <span className="text-[10px] font-bold text-[#8A8D98] uppercase tracking-[0.25em] font-mono">portfolio dossier</span>
                    <h3 className="text-2xl font-bold tracking-tight text-white">{activeTenant.name}</h3>
                    <div className="text-[11px] text-white tracking-wider uppercase font-semibold flex items-center gap-1.5 font-mono">
                      <Home className="w-3 h-3" />
                      Property: {activeProp?.name} — Room {activeTenant.roomNumber}
                    </div>
                  </div>
                  
                  <div className="flex items-center gap-2">
                    <button 
                      onClick={() => {
                        if (rolloverPrompt.month) {
                          setRolloverPrompt({ ...rolloverPrompt, open: true });
                        } else {
                          let nextMonth = '';
                          if (calendarSystem === 'BS') {
                            const nd = new NepaliDate();
                            nextMonth = `BS-${nd.getYear()}-${String(nd.getMonth() + 1).padStart(2, '0')}`;
                          } else {
                            const d = new Date();
                            nextMonth = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
                          }
                          setRolloverPrompt({ open: true, month: nextMonth });
                        }
                      }}
                      className="p-2 bg-white/[0.03] hover:bg-white/[0.08] text-slate-300 rounded-xl border border-white/10 transition-all flex items-center justify-center cursor-pointer"
                      title="Initialize Billing Month rollover"
                    >
                      <Calendar className="w-4 h-4" />
                    </button>
                    <span className={cn(
                      "px-4.5 py-1.5 rounded-full text-[10px] font-bold uppercase tracking-widest border",
                      activeTenant.isPaid 
                        ? "bg-white/10 text-white border-white/20" 
                        : "bg-rose-500/10 text-rose-400 border-rose-500/20 animate-pulse"
                    )}>
                      {activeTenant.isPaid ? 'Active / Paid' : 'Draft / Unpaid'}
                    </span>
                  </div>
                </div>

                {/* Billing Itemized Grid */}
                <div className="space-y-4">
                  <h4 className="text-[10px] font-black text-white uppercase tracking-widest font-mono">Billing Matrix Breakdown</h4>
                  
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    
                    {/* Rent Widget details */}
                    <div className="bg-[#282A30]/40 border border-white/5 rounded-2xl p-4 space-y-1">
                      <span className="text-[9px] text-[#8A8D98] uppercase font-mono tracking-wider font-bold">Standard Base Rent</span>
                      <p className="text-base font-bold font-mono text-white">{formatCurrency(activeDetail?.baseRent || 0)}</p>
                    </div>

                    {/* Arrears and balances breakdown */}
                    <div className="bg-[#282A30]/40 border border-white/5 rounded-2xl p-4 space-y-1">
                      <span className="text-[9px] text-[#8A8D98] uppercase font-mono tracking-wider font-bold">Outstanding Arrears</span>
                      <p className="text-base font-bold font-mono text-rose-400">{formatCurrency(activeDetail?.openingBalance || 0)}</p>
                    </div>

                    {/* Electricity detailed bill */}
                    <div className="bg-[#282A30]/40 border border-white/5 rounded-2xl p-4 space-y-2">
                      <div className="flex justify-between items-center">
                        <span className="text-[9px] text-[#8A8D98] uppercase font-mono tracking-wider font-bold">Electricity Cost</span>
                        <span className="text-[9px] text-white font-mono font-bold">Rate: {formatCurrency(activeProp?.electricRate || 0)}</span>
                      </div>
                      <p className="text-base font-bold font-mono text-white">{formatCurrency(activeDetail?.electricityCharges || 0)}</p>
                      <div className="text-[9px] text-slate-400 font-mono">
                        Cycle: {activeTenant.currElecReading} <span className="text-slate-500">prev ({activeTenant.prevElecReading})</span>
                      </div>
                    </div>

                    {/* Water detailed cost */}
                    <div className="bg-[#282A30]/40 border border-white/5 rounded-2xl p-4 space-y-2">
                      <div className="flex justify-between items-center">
                        <span className="text-[9px] text-[#8A8D98] uppercase font-mono tracking-wider font-bold">Water Consumption</span>
                        <span className="text-[9px] text-white font-mono font-bold">Rate: {formatCurrency(activeProp?.waterRate || 0)}</span>
                      </div>
                      <p className="text-base font-bold font-mono text-white">{formatCurrency(activeDetail?.waterCharges || 0)}</p>
                      <div className="text-[9px] text-slate-400 font-mono">
                        Cycle: {activeTenant.currWaterReading} <span className="text-slate-500 font-normal">prev ({activeTenant.prevWaterReading})</span>
                      </div>
                    </div>

                  </div>
                </div>

                {/* Utility usage progress capsule bar from Salesforce dashboard design */}
                <div className="bg-black/40 p-5 rounded-2xl border border-white/[0.03] space-y-3">
                  <span className="text-[9px] font-black text-[#8A8D98] uppercase tracking-widest block font-mono">Utility usage visual telemetry</span>
                  <div className="space-y-2">
                    <div className="flex justify-between text-[10px] font-mono">
                      <span className="text-slate-400">Electricity Reading Level</span>
                      <span className="text-white font-bold">{activeTenant.currElecReading} Units</span>
                    </div>
                    <div className="h-1.5 bg-[#282A30] rounded-full overflow-hidden">
                      <div className="h-full bg-white rounded-full" style={{ width: `${Math.min(100, (activeTenant.currElecReading / 1500) * 100)}%` }} />
                    </div>
                  </div>

                  <div className="space-y-2">
                    <div className="flex justify-between text-[10px] font-mono">
                      <span className="text-slate-400">Water Consumption Level</span>
                      <span className="text-white font-bold">{activeTenant.currWaterReading} Units</span>
                    </div>
                    <div className="h-1.5 bg-[#282A30] rounded-full overflow-hidden">
                      <div className="h-full bg-white rounded-full" style={{ width: `${Math.min(100, (activeTenant.currWaterReading / 1000) * 100)}%` }} />
                    </div>
                  </div>
                </div>

                {/* Combined Balance totals and fast payout button */}
                <div className="flex items-center justify-between p-5 bg-[#121316] rounded-3xl border border-white/5">
                  <div>
                    <span className="text-[9px] font-black text-[#8A8D98] uppercase tracking-widest font-mono block">Balance Due</span>
                    <span className="text-2xl font-bold font-mono tracking-tight text-white">{formatCurrency(activeDetail?.totalDue || 0)}</span>
                  </div>
                  
                  <button
                    onClick={() => setPaymentModal({ open: true, tenant: activeTenant, property: activeProp })}
                    className="px-6 py-3.5 rounded-full text-[10px] tracking-widest uppercase font-mono font-black bg-white hover:scale-105 active:scale-95 transition-all text-slate-950 flex items-center gap-2 cursor-pointer shadow-lg shadow-white/5"
                  >
                    <CreditCard className="w-3.5 h-3.5" />
                    Pay Out Now
                  </button>
                </div>
              </motion.div>
            </>
          ) : (
            <div className="glass-panel p-20 text-center rounded-[2rem] border-dashed border-white/10 text-slate-500">
              <Users className="w-12 h-12 opacity-10 mx-auto mb-4" />
              <p className="text-sm italic">Select a tenant ledger on the left card panel to preview operational details</p>
            </div>
          )}
        </div>

      </div>

      {/* Global export utilities row styled cleanly at bottom */}
      <div className="flex flex-col sm:flex-row justify-between items-center pt-2 gap-4">
        <div className="flex gap-2 w-full sm:w-auto">
          <button onClick={downloadSummaryCSV} className="btn-secondary text-[10px] px-4.5 py-2 uppercase font-bold rounded-xl border-white/5 select-none text-slate-400 hover:text-white">Export CSV</button>
          <button 
            onClick={handleBulkPrint} 
            className="btn-secondary text-[10px] px-4.5 py-2 uppercase font-bold rounded-xl border-white/5 select-none text-slate-400 hover:text-white"
          >
            {selectedTenantIds && selectedTenantIds.size > 0 
              ? `Print Selected (${selectedTenantIds.size})` 
              : "Print All"
            }
          </button>
          <button 
            disabled={bulkProcessing || tenants.length === 0}
            onClick={handleBulkDownload} 
            className="px-4.5 py-2 bg-white hover:scale-[1.02] text-slate-950 hover:bg-neutral-100 transition-all rounded-xl text-[10px] font-bold uppercase tracking-wider disabled:opacity-50 select-none"
          >
            {bulkProcessing 
              ? "Generating..." 
              : selectedTenantIds && selectedTenantIds.size > 0 
                ? `ZIP Selected (${selectedTenantIds.size})` 
                : "ZIP Receipts"
            }
          </button>
        </div>
      </div>
    </div>
  );
}

function _DeprecatedHistoryView({ history, onShowDetail, updateHistoryTenant }: any) {
  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
         <h2 className="text-xl font-bold text-white tracking-tight">Archive Records</h2>
         <div className="flex gap-2">
            <button className="btn btn-secondary text-[10px] uppercase font-bold tracking-widest px-3 py-1.5">Filter Month</button>
         </div>
      </div>
      
      {history.length === 0 ? (
        <div className="glass-panel p-20 text-center space-y-6 rounded-3xl">
           <div className="w-16 h-16 bg-white/5 rounded-full flex items-center justify-center mx-auto text-slate-600">
             <History className="w-8 h-8" />
           </div>
           <p className="text-slate-500 text-sm italic">The archive is currently empty.</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4">
           {history.map((h: any) => (
             <div key={h.id} className="glass-panel p-6 rounded-2xl flex items-center justify-between group hover:bg-white/5 transition-all">
                <div className="flex items-center gap-4">
                   <div className="w-10 h-10 bg-blue-500/10 rounded-xl flex items-center justify-center text-blue-400">
                     <FileText className="w-5 h-5" />
                   </div>
                   <div>
                     <h4 className="font-bold text-white tracking-wide">{h.snapshot?.property?.name || h.propertyName || h.propertyId}</h4>
                     <p className="text-[10px] text-slate-500 uppercase tracking-widest font-bold">{h.month}</p>
                   </div>
                </div>
                <button 
                  onClick={() => onShowDetail(h)}
                  className="btn btn-secondary text-[10px] uppercase font-bold tracking-widest gap-2"
                >
                  <FileText className="w-4 h-4" />
                  View Snapshot
                </button>
             </div>
           ))}
        </div>
      )}
    </div>
  );
}

function _DeprecatedSettingsView({ 
  data, 
  restoreData, 
  quotaUsage, 
  cleanOldHistory, 
  dataStats, 
  recalculateBalances, 
  auditLogs, 
  supportMasterOverrideMode, 
  toggleSupportMasterMode, 
  clearAuditLogs,
  googleUser,
  googleToken,
  googleBackups,
  isDriveBackingUp,
  isDriveLoadingBackups,
  isDriveRestoring,
  googleAuthError,
  setGoogleAuthError,
  setGoogleToken,
  setGoogleUser,
  handleGoogleSignIn,
  handleGoogleLogout,
  handleBackupToDrive,
  handleRestoreFromDrive,
  fetchDriveBackups,
  showToast,
  calendarSystem,
  setCalendarSystem,
  setActiveMonth
}: any) {
  const [activeTab, setActiveTab ] = React.useState<'backups' | 'overrides' | 'metrics' | 'preferences'>('backups');
  const [hasSystemBackup, setHasSystemBackup] = React.useState(false);
  const [manualTokenInput, setManualTokenInput] = React.useState('');
  const [showDomainGuide, setShowDomainGuide] = React.useState(false);
  const [domainCopied, setDomainCopied] = React.useState(false);

  const handleCopyDomain = () => {
    const hostname = window.location.hostname;
    navigator.clipboard.writeText(hostname).then(() => {
      setDomainCopied(true);
      setTimeout(() => setDomainCopied(false), 2000);
    });
  };

  const handleManualTokenConnect = async () => {
    if (!manualTokenInput.trim()) {
      alert('Please enter a valid Google OAuth Access Token.');
      return;
    }
    const token = manualTokenInput.trim();
    try {
      setGoogleAuthError(null);
      setGoogleToken(token);
      setGoogleUser({
        email: 'manual-session@nexum.com',
        displayName: 'Manual Session',
        photoURL: null
      });
      localStorage.setItem('google_drive_access_token', token);
      showToast('Connected using manual access token!');
      await fetchDriveBackups(token);
    } catch (e: any) {
      console.error('[Settings] Manual token connect failed:', e);
      alert('Failed to connect with token: ' + (e.message || e));
    }
  };

  React.useEffect(() => {
    db.get('ROLLOVER_BACKUP').then(val => {
      if (val) setHasSystemBackup(true);
    });
  }, []);

  const exportData = () => {
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `rentflo_backup_${new Date().toISOString().split('T')[0]}.json`;
    link.click();
  };

  const handleRestore = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      const reader = new FileReader();
      reader.onload = (event) => {
        try {
          const newData = JSON.parse(event.target?.result as string);
          if (confirm('Are you sure? This will overwrite your current data with the backup contents.')) {
            restoreData(newData);
            alert('Data restored successfully!');
          }
        } catch (err) {
          alert('Invalid backup file');
        }
      };
      reader.readAsText(file);
    }
  };

  const tabs = [
    { id: 'backups', label: 'Data & Backups', icon: Database },
    { id: 'overrides', label: 'Overrides & Logs', icon: Clipboard },
    { id: 'preferences', label: 'Calendar Settings', icon: Calendar },
    { id: 'metrics', label: 'Storage & Metrics', icon: History }
  ];

  return (
    <div className="max-w-4xl space-y-8">
      {/* Sub-tab Pill Button Selectors */}
      <div className="flex flex-wrap gap-2 bg-slate-950/80 backdrop-blur-md p-2 rounded-2xl border border-white/5 w-full sm:w-max">
        {tabs.map(tab => {
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              onClick={() => setActiveTab(tab.id as any)}
              className={cn(
                "flex items-center gap-2 py-2 px-4 rounded-xl text-[10px] font-black uppercase tracking-wider transition-all duration-300 select-none cursor-pointer border",
                active 
                  ? "bg-white/10 text-white border-white/20 shadow-md shadow-white/5"
                  : "bg-transparent text-slate-400 border-transparent hover:text-white"
              )}
            >
              <tab.icon className="w-3.5 h-3.5" />
              <span>{tab.label}</span>
            </button>
          )
        })}
      </div>

      <AnimatePresence mode="wait">
        {activeTab === 'backups' && (
          <motion.div
            key="backups"
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -10 }}
            className="space-y-6"
          >
            <section className="space-y-6">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div>
                  <h3 className="text-xl font-bold text-white tracking-tight flex items-center gap-3">
                    Data & Backup
                    <span className="w-1.5 h-1.5 rounded-full bg-white shadow-[0_0_8px_rgba(255,255,255,0.5)]" />
                  </h3>
                  <p className="text-[10px] text-slate-500 uppercase tracking-wider mt-1">Download and restore full JSON database records</p>
                </div>
                <div className="flex flex-wrap gap-2 self-start sm:self-center">
                  {hasSystemBackup && (
                    <button 
                      onClick={async () => {
                        const backup = await db.get('ROLLOVER_BACKUP');
                        if (backup && confirm('Are you sure you want to restore the pre-rollover backup? This will revert the entire billing cycle.')) {
                          restoreData(backup);
                          alert('System restored to pre-rollover state successfully!');
                          setHasSystemBackup(false);
                        }
                      }}
                      className="px-3.5 py-2 bg-amber-500/15 hover:bg-amber-500/25 rounded-xl text-[10px] font-extrabold text-amber-400 border border-amber-500/30 uppercase tracking-widest flex items-center gap-2 transition-all cursor-pointer"
                      title="Restore data from last rollover backup"
                    >
                      <History className="w-3 h-3 animate-spin duration-3000" />
                      Restore Rollover Backup
                    </button>
                  )}
                  <button onClick={exportData} className="px-3.5 py-2 bg-white/5 hover:bg-white/10 rounded-xl text-[10px] font-bold text-white border border-white/10 uppercase tracking-widest flex items-center gap-2 transition-all cursor-pointer">
                      <Download className="w-3 h-3" />
                      Backup JSON
                  </button>
                  <label className="px-3.5 py-2 bg-white/5 hover:bg-white/10 rounded-xl text-[10px] font-bold text-slate-400 border border-white/5 uppercase tracking-widest flex items-center gap-2 cursor-pointer transition-all">
                      <Upload className="w-3 h-3" />
                      Restore
                      <input type="file" className="hidden" accept=".json" onChange={handleRestore} />
                  </label>
                </div>
              </div>

              {/* Ledger Storage & Backup Information Panel */}
              <div className="border border-white/5 rounded-3xl p-6 bg-white/[0.01] space-y-4 relative overflow-hidden">
                <div className="absolute top-0 right-0 w-32 h-32 bg-white/[0.02] rounded-full blur-3xl pointer-events-none" />
                <div className="flex items-center gap-3 border-b border-white/5 pb-4">
                  <div className="w-12 h-12 bg-white/10 rounded-2xl flex items-center justify-center border border-white/20 text-white shadow-md shadow-white/5 shrink-0">
                    <Database className="w-6 h-6" />
                  </div>
                  <div>
                    <h3 className="text-sm font-bold text-white uppercase tracking-wider">Local Ledger Storage & File Backups</h3>
                    <p className="text-[10px] text-slate-400 mt-1 uppercase tracking-wide font-mono">Secure, 100% offline-first, private storage in your browser</p>
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2">
                  <div className="bg-slate-950/40 border border-white/5 p-4 rounded-2xl space-y-2">
                    <h4 className="text-[11px] font-mono uppercase tracking-widest text-white font-bold">Offline-First Privacy</h4>
                    <p className="text-[10px] text-slate-400 leading-relaxed font-sans">
                      All your property, tenant, and transaction records are saved securely in your browser's persistent storage engine. This data remains preserved across page reloads and browser restarts. No data ever leaves your device without your explicit action.
                    </p>
                  </div>

                  <div className="bg-slate-950/40 border border-white/5 p-4 rounded-2xl space-y-2">
                    <h4 className="text-[11px] font-mono uppercase tracking-widest text-white font-bold">Import & Export Guidelines</h4>
                    <p className="text-[10px] text-slate-400 leading-relaxed font-sans">
                      To safeguard against accidental browser cache clearance, we recommend clicking <strong>Backup JSON</strong> periodically to download your complete database dump. You can import this file anytime using the <strong>Restore</strong> file picker to restore your entire state.
                    </p>
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                <div className="glass-panel p-6 rounded-3xl space-y-4 border border-white/5 hover:border-rose-500/20 transition-all group">
                  <div className="w-10 h-10 bg-rose-500/10 rounded-xl flex items-center justify-center text-rose-400 group-hover:scale-110 transition-transform">
                     <Trash2 className="w-5 h-5" />
                  </div>
                  <div>
                    <h4 className="text-sm font-bold text-white">6 Months Pruning</h4>
                    <p className="text-[10px] text-slate-500 mt-1 leading-relaxed">Keep 6 months of archive history and delete older entries.</p>
                  </div>
                  <button onClick={() => confirm('Prune old history?') && cleanOldHistory(6)} className="w-full py-2 bg-rose-500/10 text-rose-400 rounded-xl text-[10px] font-bold uppercase tracking-widest hover:bg-rose-500 hover:text-white transition-all cursor-pointer">Prune Records</button>
                </div>

                <div className="glass-panel p-6 rounded-3xl space-y-4 border border-white/5 hover:border-blue-500/20 transition-all group">
                  <div className="w-10 h-10 bg-blue-500/10 rounded-xl flex items-center justify-center text-blue-400 group-hover:scale-110 transition-transform">
                     <History className="w-5 h-5" />
                  </div>
                  <div>
                    <h4 className="text-sm font-bold text-white">1 Year Archival</h4>
                    <p className="text-[10px] text-slate-500 mt-1 leading-relaxed">Efficient for long-term tracking. Deletes older than 12 months.</p>
                  </div>
                  <button onClick={() => confirm('Prune records older than 12 months?') && cleanOldHistory(12)} className="w-full py-2 bg-blue-500/10 text-blue-400 rounded-xl text-[10px] font-bold uppercase tracking-widest hover:bg-blue-500 hover:text-white transition-all cursor-pointer">Cleanup History</button>
                </div>

                <div className="glass-panel p-6 rounded-3xl space-y-4 border border-white/5 hover:border-white/20 transition-all group">
                  <div className="w-10 h-10 bg-white/10 rounded-xl flex items-center justify-center text-white group-hover:scale-110 transition-transform">
                     <ArrowDownUp className="w-5 h-5" />
                  </div>
                  <div>
                    <h4 className="text-sm font-bold text-white">Full Balance Audit</h4>
                    <p className="text-[10px] text-slate-500 mt-1 uppercase tracking-tighter leading-relaxed">Recalculate all arrears and opening balances across history.</p>
                  </div>
                  <button onClick={() => {
                    if (confirm('Run full accounting audit? This will recalculate all opening balances based on payment history.')) {
                      recalculateBalances();
                      alert('Audit complete! All balances synchronized.');
                    }
                  }} className="w-full py-2 bg-white/10 text-white rounded-xl text-[10px] font-bold uppercase tracking-widest hover:bg-neutral-200 hover:text-[#050505] transition-all cursor-pointer">Recalculate All</button>
                </div>
              </div>
            </section>
          </motion.div>
        )}

        {activeTab === 'overrides' && (
          <motion.div
            key="overrides"
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -10 }}
            className="space-y-6"
          >
            <section className="space-y-6 bg-gradient-to-b from-amber-500/[0.02] to-transparent p-6 rounded-3xl border border-amber-500/5">
              <div className="flex flex-col sm:flex-row items-center justify-between gap-4">
                <div>
                  <h3 className="text-xl font-bold text-white tracking-tight flex items-center gap-3">
                    Admin Master Support Control Panel
                    <span className={cn(
                      "w-1.5 h-1.5 rounded-full animate-pulse",
                      supportMasterOverrideMode ? "bg-amber-500 shadow-[0_0_8px_rgba(245,158,11,0.8)]" : "bg-slate-500"
                    )} />
                  </h3>
                  <p className="text-[10px] text-slate-500 uppercase tracking-wider mt-1">Authorized Audit Log & Override Engine</p>
                </div>
                <div className="flex items-center gap-3 bg-slate-900 border border-white/5 px-4 py-2 rounded-2xl select-none shrink-0 self-start sm:self-center">
                  <span className="text-[10px] text-slate-400 font-bold uppercase tracking-wider animate-pulse">Override Toggle</span>
                  <button
                    onClick={toggleSupportMasterMode}
                    className={cn(
                      "relative w-12 h-6 flex items-center rounded-full p-1 transition-colors duration-200 cursor-pointer",
                      supportMasterOverrideMode ? "bg-amber-500" : "bg-slate-700"
                    )}
                  >
                    <div
                      className={cn(
                        "bg-white w-4 h-4 rounded-full shadow-md transform transition-transform duration-200",
                        supportMasterOverrideMode ? "translate-x-6" : "translate-x-0"
                      )}
                    />
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                <div className="glass-panel p-6 rounded-3xl space-y-4 border border-white/5 hover:border-amber-500/20 transition-all flex flex-col justify-between">
                  <div>
                    <div className="w-10 h-10 bg-amber-500/10 rounded-xl flex items-center justify-center text-amber-400 mb-3">
                      <ArrowDownUp className="w-5 h-5" />
                    </div>
                    <h4 className="text-sm font-bold text-white">Manual Balance Sync & Override</h4>
                    <p className="text-[10px] text-slate-500 mt-1 uppercase tracking-tighter leading-normal">
                      Force synchronizes late payments and carryovers. Recalculates all balances downstream starting from any manual updates.
                    </p>
                  </div>
                  <button 
                    onClick={() => {
                      recalculateBalances();
                      alert('Verification success: Late payments synced and outstanding balances balanced downstream!');
                    }} 
                    className="w-full mt-4 py-2 bg-amber-500/10 hover:bg-amber-500 hover:text-slate-950 text-amber-400 rounded-xl text-[10px] font-bold uppercase tracking-widest transition-all cursor-pointer"
                  >
                    Sync Late Payments Now
                  </button>
                </div>

                <div className="glass-panel p-6 rounded-3xl space-y-4 border border-white/5 hover:border-blue-500/20 transition-all flex flex-col justify-between">
                  <div>
                    <div className="w-10 h-10 bg-blue-500/10 rounded-xl flex items-center justify-center text-blue-400 mb-3">
                      <Clipboard className="w-5 h-5" />
                    </div>
                    <h4 className="text-sm font-bold text-white">Security & Audit Status</h4>
                    <p className="text-[10px] text-slate-500 mt-1 uppercase tracking-tighter leading-normal">
                      Total Manual Alterations Recorded: {auditLogs.length} logs
                    </p>
                  </div>
                  <button 
                    disabled={auditLogs.length === 0}
                    onClick={() => {
                      if(confirm('Clear all historical system override logs?')) {
                        clearAuditLogs();
                      }
                    }} 
                    className="w-full mt-4 py-2 bg-slate-850 text-slate-400 rounded-xl text-[10px] font-bold uppercase tracking-widest hover:bg-rose-500/20 hover:text-rose-400 transition-all disabled:opacity-20 cursor-pointer"
                  >
                    Clear Audit Logs
                  </button>
                </div>
              </div>

              {/* Audit Details Ledger Grid */}
              <div className="glass-panel p-6 rounded-3xl border border-white/5 space-y-4 bg-slate-900/30">
                <p className="text-[10px] uppercase tracking-[0.2em] font-black text-slate-400 flex items-center gap-2">
                  Archived Adjustment Logs
                  <span className="w-1.5 h-1.5 rounded-full bg-slate-700 animate-pulse" />
                </p>
                {auditLogs.length === 0 ? (
                  <p className="text-[11px] text-slate-600 italic">No manual billing overrides have been recorded. System is fully synchronized chronologically.</p>
                ) : (
                  <div className="max-h-60 overflow-y-auto space-y-2 rounded-xl pr-2">
                    {auditLogs.map((log: any) => (
                      <div key={log.id} className="p-3 bg-slate-950 border border-white/5 rounded-xl flex flex-col sm:flex-row justify-between sm:items-center gap-2 text-xs group hover:bg-white/[0.01]">
                        <div className="space-y-1">
                          <p className="text-white font-bold text-[11px] flex items-center gap-2">
                            {log.tenantName} 
                            <span className="w-1 h-1 rounded-full bg-slate-700" />
                            <span className="text-blue-400 font-normal">{log.month}</span>
                          </p>
                          <p className="text-[10px] text-slate-500 font-mono">
                            Field: <span className="text-slate-300 font-semibold">{log.fieldName}</span> | Value Updated: <span className="text-rose-400 line-through">{log.oldValue}</span> → <span className="text-white font-bold">{log.newValue}</span>
                          </p>
                        </div>
                        <span className="text-[9px] text-slate-600 font-mono self-start sm:self-center bg-slate-900 border border-white/5 px-2 py-0.5 rounded-md whitespace-nowrap">{new Date(log.timestamp).toLocaleString()}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </section>
          </motion.div>
        )}

        {activeTab === 'preferences' && (
          <motion.div
            key="preferences"
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -10 }}
            className="space-y-6"
          >
            <section className="space-y-6">
              <div>
                <h3 className="text-xl font-bold text-white tracking-tight">Billing Calendar Preferences</h3>
                <p className="text-xs text-slate-400 font-mono mt-1 leading-relaxed">
                  Choose the calendar system used to track active billing periods and detect month boundaries. Toggling this will alter how the active month cycle is determined and automatically trigger billing month rollovers on the first day of the selected month system.
                </p>
              </div>

              {/* Selection cards */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div 
                  onClick={() => {
                    setCalendarSystem('AD');
                    showToast('Switched to English Gregorian Calendar (A.D.)');
                  }}
                  className={cn(
                    "p-6 rounded-2xl border transition-all duration-300 cursor-pointer text-left flex flex-col justify-between h-44 sm:h-40",
                    calendarSystem === 'AD'
                      ? "bg-white/5 border-white/40 shadow-lg shadow-white/5"
                      : "bg-slate-950/20 border-white/5 hover:border-white/10 hover:bg-slate-950/40"
                  )}
                >
                  <div>
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-black text-white uppercase tracking-widest font-mono">English Calendar (A.D.)</span>
                      {calendarSystem === 'AD' && <span className="w-2 h-2 rounded-full bg-white shadow-[0_0_8px_#FFFFFF]" />}
                    </div>
                    <p className="text-[10px] text-slate-500 font-mono mt-1 uppercase tracking-wider">Gregorian Solar Cycle</p>
                    <p className="text-xs text-slate-400 mt-3 leading-relaxed">
                      Maintains standard Western months (Jan, Feb, Mar...). Automatically prompts for billing rollover on the 1st of every Gregorian month.
                    </p>
                  </div>
                  <div className="text-[10px] text-slate-500 font-mono pt-2 border-t border-white/5 mt-auto">
                    Cycle Format: <span className="text-white font-bold font-sans">YYYY-MM</span>
                  </div>
                </div>

                <div 
                  onClick={() => {
                    setCalendarSystem('BS');
                    showToast('Switched to Nepali Bikram Sambat Calendar (B.S.)');
                  }}
                  className={cn(
                    "p-6 rounded-2xl border transition-all duration-300 cursor-pointer text-left flex flex-col justify-between h-44 sm:h-40",
                    calendarSystem === 'BS'
                      ? "bg-white/5 border-white/40 shadow-lg shadow-white/5"
                      : "bg-slate-950/20 border-white/5 hover:border-white/10 hover:bg-slate-950/40"
                  )}
                >
                  <div>
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-black text-white uppercase tracking-widest font-mono">Nepali Calendar (B.S.)</span>
                      {calendarSystem === 'BS' && <span className="w-2 h-2 rounded-full bg-white shadow-[0_0_8px_#FFFFFF]" />}
                    </div>
                    <p className="text-[10px] text-slate-500 font-mono mt-1 uppercase tracking-wider">Bikram Sambat Lunar-Solar Cycle</p>
                    <p className="text-xs text-slate-400 mt-3 leading-relaxed">
                      Maintains Nepali months (Baisakh, Jetha, Asar, Saun...). Automatically prompts for billing rollover exactly on the 1st day of the Nepali month change.
                    </p>
                  </div>
                  <div className="text-[10px] text-slate-500 font-mono pt-2 border-t border-white/5 mt-auto">
                    Cycle Format: <span className="text-white font-bold font-sans">BS-YYYY-MM</span>
                  </div>
                </div>
              </div>

              {/* Status and Resync Tool */}
              <div className="bg-white/[0.01] border border-white/5 p-6 rounded-2xl space-y-4">
                <h4 className="text-xs font-black text-white uppercase tracking-widest font-mono">📅 Calendar Sync Integrity Status</h4>
                
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs">
                  <div className="p-3 bg-slate-950/40 rounded-xl border border-white/5 space-y-1">
                    <p className="text-[9px] text-slate-500 uppercase tracking-widest font-mono">Current English Date</p>
                    <p className="font-bold text-white font-sans">{new Date().toLocaleDateString('en-IN', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' })}</p>
                  </div>
                  <div className="p-3 bg-slate-950/40 rounded-xl border border-white/5 space-y-1">
                    <p className="text-[9px] text-slate-500 uppercase tracking-widest font-mono">Current Nepali Date</p>
                    <p className="font-bold text-white font-sans">{new NepaliDate().format('YYYY MMMM DD')}</p>
                  </div>
                  <div className="p-3 bg-white/5 rounded-xl border border-white/10 space-y-1">
                    <p className="text-[9px] text-white/70 uppercase tracking-widest font-mono">Active Billing Cycle</p>
                    <p className="font-black text-white font-sans">{formatMonthStr(data.activeMonth)}</p>
                  </div>
                </div>

                <div className="pt-2 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 border-t border-white/5">
                  <div className="space-y-0.5">
                    <p className="text-[10px] font-bold text-white uppercase tracking-wider font-mono">Re-synchronize Billing Cycle period</p>
                    <p className="text-[10px] text-slate-500 leading-relaxed max-w-xl">
                      If you changed calendar systems, click below to safely re-sync and initialize your active billing cycle month indicator to today's active month under the new calendar system. This will NOT perform a rollover.
                    </p>
                  </div>
                  <button
                    onClick={() => {
                      let currentMonth = '';
                      if (calendarSystem === 'BS') {
                        const nd = new NepaliDate();
                        currentMonth = `BS-${nd.getYear()}-${String(nd.getMonth() + 1).padStart(2, '0')}`;
                      } else {
                        const d = new Date();
                        currentMonth = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
                      }
                      setActiveMonth(currentMonth);
                      showToast(`Active billing cycle initialized to ${formatMonthStr(currentMonth)}`);
                    }}
                    className="px-4 py-2 bg-slate-900 border border-white/10 hover:border-white/40 text-slate-300 hover:text-white rounded-xl text-[10px] font-bold uppercase tracking-widest transition-all cursor-pointer whitespace-nowrap self-start sm:self-center font-mono"
                  >
                    🔄 Initialize Cycle
                  </button>
                </div>
              </div>
            </section>
          </motion.div>
        )}

        {activeTab === 'metrics' && (
          <motion.div
            key="metrics"
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -10 }}
            className="space-y-6"
          >
            <section className="space-y-6">
              <div className="flex items-center justify-between">
                <h3 className="text-xl font-bold text-white tracking-tight">System Storage</h3>
                <span className={cn(
                  "text-[10px] font-black uppercase tracking-widest px-3 py-1 rounded-full border", 
                  quotaUsage > 80 ? "bg-rose-500/10 text-rose-400 border-rose-500/20 shadow-[0_0_15px_rgba(244,63,94,0.15)]" : "bg-white/10 text-white border-white/20"
                )}>
                  {quotaUsage.toFixed(2)}% Capacity Used
                </span>
              </div>
              <div className="w-full h-1.5 bg-slate-900 rounded-full overflow-hidden border border-white/5 p-0.5">
                 <div 
                   className={cn("h-full rounded-full transition-all duration-1000", quotaUsage > 80 ? "bg-rose-500" : "bg-blue-500 shadow-[0_0_10px_rgba(37,99,235,0.5)]")}
                   style={{ width: `${quotaUsage}%` }}
                 />
              </div>
              {quotaUsage > 80 && (
                <div className="flex gap-4 p-5 bg-rose-500/5 rounded-2xl border border-rose-500/20 text-rose-300 text-xs leading-relaxed animate-pulse">
                   <AlertCircle className="w-5 h-5 shrink-0" />
                   <p>High localStorage usage detected. To maintain performance, consider downloading a backup and clearing your old bill history or optimizing property metadata.</p>
                </div>
              )}
            </section>
            
            <section className="space-y-4 border-t border-white/5 pt-6">
              <h3 className="text-xs font-black text-slate-500 uppercase tracking-[0.3em]">Operational Metrics</h3>
              <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                 <div className="p-4 bg-white/5 rounded-2xl border border-white/5">
                    <p className="text-[9px] font-black text-slate-600 uppercase mb-1">Total Properties</p>
                    <p className="text-lg font-bold text-white">{data.properties.length}</p>
                 </div>
                 <div className="p-4 bg-white/5 rounded-2xl border border-white/5">
                    <p className="text-[9px] font-black text-slate-600 uppercase mb-1">Active Tenants</p>
                    <p className="text-lg font-bold text-white">{data.tenants.length}</p>
                 </div>
                 <div className="p-4 bg-white/5 rounded-2xl border border-white/10">
                    <p className="text-[9px] font-black text-white uppercase mb-1">History Entries</p>
                    <p className="text-lg font-bold text-white">{data.history.length}</p>
                 </div>
                 <div className="p-4 bg-white/5 rounded-2xl border border-white/5">
                    <p className="text-[9px] font-black text-slate-600 uppercase mb-1">Archive Size</p>
                    <p className="text-lg font-bold text-white">{(dataStats?.history / 1024).toFixed(1)} KB</p>
                 </div>
                 <div className="p-4 bg-white/5 rounded-2xl border border-white/5">
                    <p className="text-[9px] font-black text-slate-600 uppercase mb-1">Active Cycle</p>
                    <p className="text-xs font-bold text-white truncate">{data.activeMonth}</p>
                 </div>
              </div>
              <div className="grid grid-cols-2 gap-4 mt-4">
                 <div className="p-3 bg-white/[0.02] rounded-xl border border-white/5 flex justify-between items-center text-[10px]">
                    <span className="text-slate-500 uppercase tracking-widest">Metadata Props</span>
                    <span className="font-mono text-slate-300">{(dataStats?.properties / 1024).toFixed(1)} KB</span>
                 </div>
                 <div className="p-3 bg-white/[0.02] rounded-xl border border-white/5 flex justify-between items-center text-[10px]">
                    <span className="text-slate-500 uppercase tracking-widest">Metadata Tenants</span>
                    <span className="font-mono text-slate-300">{(dataStats?.tenants / 1024).toFixed(1)} KB</span>
                 </div>
              </div>
            </section>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

