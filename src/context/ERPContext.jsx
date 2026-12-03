import React, { createContext, useContext, useState, useEffect, useMemo } from 'react';
import {
  createInitialData,
  createEmptyData,
  ROLE_PERMISSIONS,
  PAYMENT_METHODS,
  EXPENSE_PAYMENT_TYPES,
  EXPENSE_CATEGORIES,
  getDefaultSectionsForRole
} from '../data/initialData';
import { isSupabaseConfigured } from '../lib/supabase';
import { fetchInitialErpState, syncSalesInvoiceToSupabase, syncCashOpeningBalanceToSupabase } from '../services/erpApi';

const ERPContext = createContext(null);
const STORAGE_KEY = 'almuhandis_erp_state_v1';

function adjustCustodyItems(existingItems = [], deltaItems = [], sign = 1) {
  const next = Array.isArray(existingItems) ? existingItems.map(i => ({ ...i })) : [];
  (Array.isArray(deltaItems) ? deltaItems : []).forEach(item => {
    const qtyVal = Number(item?.qty || 0);
    if (qtyVal <= 0) return;
    const pId = Number(item.productId);
    const unit = item.unit || 'كارتون';
    const deltaQty = sign * qtyVal;
    const unitPrice = Number(item.price ?? item.catalogPrice ?? item.unitPrice ?? 0);

    const existing = next.find(x => Number(x.productId) === pId && (x.unit || 'كارتون') === unit);
    if (existing) {
      existing.qty = Math.max(0, Number(existing.qty || 0) + deltaQty);
      if (unitPrice > 0) existing.unitPrice = unitPrice;
    } else if (deltaQty > 0) {
      next.push({
        productId: pId,
        productName: item.productName || 'صنف',
        unit,
        qty: deltaQty,
        unitPrice
      });
    }
  });
  return next.filter(i => Number(i.qty || 0) > 0);
}

function adjustStockBatches(batches, warehouseId, items, sign, meta = {}) {
  const list = Array.isArray(batches) ? batches.map(b => ({ ...b })) : [];
  const wId = Number(warehouseId);
  const deltaItems = Array.isArray(items) ? items : [];

  if (sign < 0) {
    deltaItems.forEach(item => {
      let remaining = Number(item?.qty || 0);
      if (remaining <= 0) return;
      const pId = Number(item.productId);
      const preferredUnit = item.unit || '';

      const candidateIndices = [];
      list.forEach((b, idx) => {
        if (Number(b.warehouseId) === wId && Number(b.productId) === pId && Number(b.qty || 0) > 0) {
          candidateIndices.push(idx);
        }
      });

      candidateIndices.sort((ia, ib) => {
        const a = list[ia];
        const b = list[ib];
        if (preferredUnit) {
          const aMatch = (a.unit || '') === preferredUnit ? 0 : 1;
          const bMatch = (b.unit || '') === preferredUnit ? 0 : 1;
          if (aMatch !== bMatch) return aMatch - bMatch;
        }
        const expA = a.expiryDate || '9999-99-99';
        const expB = b.expiryDate || '9999-99-99';
        if (expA !== expB) return expA.localeCompare(expB);
        const dateA = a.date || '';
        const dateB = b.date || '';
        if (dateA !== dateB) return dateA.localeCompare(dateB);
        return Number(a.id || 0) - Number(b.id || 0);
      });

      for (const idx of candidateIndices) {
        if (remaining <= 0) break;
        const avail = Number(list[idx].qty || 0);
        const take = Math.min(avail, remaining);
        list[idx].qty = avail - take;
        remaining -= take;
      }
    });
    return list;
  }

  if (sign > 0) {
    let nextBatchId = list.reduce((m, b) => Math.max(m, Number(b.id) || 0), 0) + 1;
    deltaItems.forEach(item => {
      const q = Number(item?.qty || 0);
      if (q <= 0) return;
      const pId = Number(item.productId);
      const targetUnit = item.unit || 'كارتون';

      const existing = list.find(b =>
        Number(b.warehouseId) === wId &&
        Number(b.productId) === pId &&
        (!item.unit || (b.unit || 'كارتون') === targetUnit)
      );

      if (existing) {
        existing.qty = Number(existing.qty || 0) + q;
      } else {
        list.unshift({
          id: nextBatchId++,
          productId: pId,
          productName: item.productName || meta.resolveProductName?.(pId) || 'صنف',
          companyId: meta.companyId ?? null,
          warehouseId: wId,
          unit: targetUnit,
          qty: q,
          unitCost: Number(item.unitCost ?? item.price ?? 0),
          expiryDate: meta.expiryDate || '',
          purchaseInvoiceNumber: meta.refNumber || '',
          date: meta.date || new Date().toISOString().split('T')[0]
        });
      }
    });
  }

  return list;
}

const LEGACY_ACCOUNTANT_USERNAMES = new Set([
  'acc-sales',
  'acc-purchases',
  'acc-warehouse',
  'acc-customers',
  'acc-expenses'
]);

function migrateLegacyState(parsed) {
  if (!parsed) return parsed;
  let updated = { ...parsed };

  // 1. Migrate legacy accountant users & restrict login roles to admin and accountant
  if (Array.isArray(updated.users)) {
    let users = updated.users
      .filter(u => !LEGACY_ACCOUNTANT_USERNAMES.has(u.username))
      .map(u => (
        typeof u.role === 'string' && u.role.startsWith('accounting-')
          ? { ...u, role: 'accountant' }
          : { ...u }
      ))
      .filter(u => u.role === 'admin' || u.role === 'accountant');

    if (!users.some(u => u.username === 'admin')) {
      const id = Math.max(0, ...users.map(u => Number(u.id) || 0)) + 1;
      users.unshift({ id, username: 'admin', password: '1234', name: 'المدير العام', role: 'admin', status: 'active' });
    }
    if (!users.some(u => u.username === 'accountant')) {
      const id = Math.max(0, ...users.map(u => Number(u.id) || 0)) + 1;
      users.push({ id, username: 'accountant', password: '1234', name: 'المحاسب', role: 'accountant', status: 'active' });
    }
    updated.users = users;
  }

  // 2. Enforce 1 warehouse per company (consolidate legacy multi-warehouse state & remap references)
  if (Array.isArray(updated.warehouses) && Array.isArray(updated.companies)) {
    const idRemap = new Map();
    const consolidatedWarehouses = [];
    let nextWarehouseId = updated.warehouses.reduce((max, w) => Math.max(max, Number(w.id) || 0), 0) + 1;

    updated.companies.forEach((comp) => {
      const compWarehouses = updated.warehouses.filter(w => Number(w.companyId) === Number(comp.id));
      if (compWarehouses.length === 0) {
        consolidatedWarehouses.push({
          id: nextWarehouseId++,
          name: `مخزن ${comp.name}`,
          companyId: comp.id,
          openingBalance: 0,
          goodsValue: 0,
          cash: 0,
          repGoods: 0,
          repCash: 0
        });
      } else {
        const primary = compWarehouses[0];
        const isLegacyName = typeof primary.name === 'string' && (
          /^مخزن \d+ - شركة \d+$/.test(primary.name.trim()) ||
          primary.name.trim() === `${comp.name} - مخزن 1` ||
          /\s-\sمخزن\s\d+$/.test(primary.name.trim())
        );

        const merged = compWarehouses.length === 1
          ? {
              ...primary,
              name: isLegacyName ? `مخزن ${comp.name}` : primary.name
            }
          : {
              ...primary,
              name: `مخزن ${comp.name}`,
              openingBalance: compWarehouses.reduce((s, w) => s + Number(w.openingBalance || 0), 0),
              goodsValue: compWarehouses.reduce((s, w) => s + Number(w.goodsValue || 0), 0),
              cash: compWarehouses.reduce((s, w) => s + Number(w.cash || 0), 0),
              repGoods: compWarehouses.reduce((s, w) => s + Number(w.repGoods || 0), 0),
              repCash: compWarehouses.reduce((s, w) => s + Number(w.repCash || 0), 0)
            };

        consolidatedWarehouses.push(merged);
        compWarehouses.forEach(w => idRemap.set(Number(w.id), merged.id));
      }
    });

    updated.warehouses = consolidatedWarehouses;
    const validIds = new Set(consolidatedWarehouses.map(w => w.id));
    const fallbackWarehouseId = consolidatedWarehouses[0]?.id || 1;
    const resolveWarehouseId = (wId) => {
      if (wId === null || wId === undefined) return wId;
      const numId = Number(wId);
      if (idRemap.has(numId)) return idRemap.get(numId);
      return validIds.has(numId) ? numId : fallbackWarehouseId;
    };

    if (Array.isArray(updated.salesReps)) {
      updated.salesReps = updated.salesReps.map(r => ({
        ...r,
        warehouseId: r.warehouseId ? resolveWarehouseId(r.warehouseId) : null,
        address: r.address || '',
        creditLimit: Number(r.creditLimit ?? 50000),
        debtDueDate: r.debtDueDate || '',
        custodyItems: Array.isArray(r.custodyItems) ? r.custodyItems : []
      }));
    }
    if (Array.isArray(updated.invoices)) {
      updated.invoices = updated.invoices.map(inv =>
        inv.warehouseId != null ? { ...inv, warehouseId: resolveWarehouseId(inv.warehouseId) } : inv
      );
    }
    if (Array.isArray(updated.warehouseMovements)) {
      updated.warehouseMovements = updated.warehouseMovements.map(m =>
        m.warehouseId != null ? { ...m, warehouseId: resolveWarehouseId(m.warehouseId) } : m
      );
    }
    if (Array.isArray(updated.companyReturns)) {
      updated.companyReturns = updated.companyReturns.map(ret =>
        ret.warehouseId != null ? { ...ret, warehouseId: resolveWarehouseId(ret.warehouseId) } : ret
      );
    }
  }

  if (!Array.isArray(updated.stockBatches)) {
    updated.stockBatches = [];
  }
  if (!Array.isArray(updated.priceHistory)) {
    updated.priceHistory = [];
  }
  if (Array.isArray(updated.expenses)) {
    updated.expenses = updated.expenses.map(exp => ({
      ...exp,
      category: exp.category || (EXPENSE_CATEGORIES[exp.type] ? exp.type : 'petty_cash')
    }));
  }
  if (Array.isArray(updated.warehouseMovements)) {
    updated.warehouseMovements = updated.warehouseMovements.map(m =>
      m.type === 'صرف مبيعات' ? { ...m, type: 'صرف عهدة' } : m
    );
  }

  return updated;
}

export function ERPProvider({ children }) {
  const [data, setData] = useState(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved) {
        return migrateLegacyState(JSON.parse(saved));
      }
    } catch (e) {
      console.error('Failed to load state from localStorage:', e);
    }
    return createInitialData();
  });

  const [currentUser, setCurrentUser] = useState(null);
  const [activeSection, setActiveSectionState] = useState('dashboard');
  const [sectionHistory, setSectionHistory] = useState([]);
  const [selectedCustomerId, setSelectedCustomerId] = useState(1);
  const [selectedWarehouseId, setSelectedWarehouseId] = useState(1);
  const [selectedRepId, setSelectedRepId] = useState(1);
  const [notifications, setNotifications] = useState([]);
  const [isLoadingBackend, setIsLoadingBackend] = useState(isSupabaseConfigured);
  const backendMode = isSupabaseConfigured ? 'supabase' : 'local';

  useEffect(() => {
    if (!isSupabaseConfigured) return;
    let active = true;
    fetchInitialErpState()
      .then((remoteData) => {
        if (!active || !remoteData) return;
        if (remoteData.users?.length > 0) {
          setData(migrateLegacyState(remoteData));
        }
      })
      .catch((err) => {
        console.error('Supabase initial load failed, using local fallback:', err);
      })
      .finally(() => {
        if (active) setIsLoadingBackend(false);
      });
    return () => { active = false; };
  }, []);

  const setActiveSection = (nextSection) => {
    setActiveSectionState(prev => {
      if (prev && prev !== nextSection) {
        setSectionHistory(hist => [...hist.slice(-19), prev]);
      }
      return nextSection;
    });
  };

  const goBack = () => {
    setSectionHistory(hist => {
      if (hist.length > 0) {
        const previous = hist[hist.length - 1];
        setActiveSectionState(previous);
        return hist.slice(0, -1);
      }
      if (activeSection !== 'dashboard') {
        setActiveSectionState('dashboard');
      }
      return hist;
    });
  };

  const canGoBack = sectionHistory.length > 0 || activeSection !== 'dashboard';

  const currentRep = null;

  const expiryAlerts = useMemo(() => {
    const batches = Array.isArray(data.stockBatches) ? data.stockBatches : [];
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const todayMs = today.getTime();

    return batches
      .filter(b => Number(b.qty || 0) > 0 && b.expiryDate)
      .map(b => {
        const expDate = new Date(b.expiryDate);
        expDate.setHours(0, 0, 0, 0);
        const daysRemaining = Math.ceil((expDate.getTime() - todayMs) / 86400000);
        const severity = daysRemaining <= 0 ? 'expired' : daysRemaining <= 30 ? 'critical' : 'warning';
        const comp = data.companies.find(c => c.id === Number(b.companyId));
        const wh = data.warehouses.find(w => w.id === Number(b.warehouseId));
        return {
          ...b,
          daysRemaining,
          severity,
          companyName: comp ? comp.name : 'غير معروف',
          warehouseName: wh ? wh.name : 'غير محدد'
        };
      })
      .filter(a => a.daysRemaining <= 60)
      .sort((a, b) => a.daysRemaining - b.daysRemaining);
  }, [data.stockBatches, data.companies, data.warehouses]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
    } catch (e) {
      console.error('Failed to save state to localStorage:', e);
    }
  }, [data]);

  const notify = (message, type = 'success', details = []) => {
    const id = Date.now() + Math.random();
    setNotifications(prev => [{ id, message, type, details }, ...prev.slice(0, 3)]);
    setTimeout(() => {
      setNotifications(prev => prev.filter(n => n.id !== id));
    }, 6000);
  };

  const dismissNotification = (id) => {
    setNotifications(prev => prev.filter(n => n.id !== id));
  };

  const canAccessForUser = (user, sectionId) => {
    if (!user) return false;
    if (Array.isArray(user.allowedSections)) {
      if (user.allowedSections.includes('*')) return true;
      return user.allowedSections.includes(sectionId);
    }
    const normalizedRole =
      typeof user.role === 'string' && user.role.startsWith('accounting-')
        ? 'accountant'
        : user.role;
    const roleConfig = ROLE_PERMISSIONS[normalizedRole];
    if (!roleConfig) return true;
    if (roleConfig.allowedSections.includes('*')) return true;
    return roleConfig.allowedSections.includes(sectionId);
  };

  // Auth
  const login = (username, password) => {
    const found = data.users.find(
      u => u.username.toLowerCase() === username.trim().toLowerCase() && u.password === password.trim()
    );
    if (!found) {
      return { ok: false, error: 'اسم المستخدم أو كلمة المرور غير صحيحة' };
    }
    if (found.status !== 'active') {
      return { ok: false, error: 'هذا الحساب غير نشط حالياً، يرجى مراجعة المدير' };
    }
    setCurrentUser(found);
    setSectionHistory([]);
    const initialSection = canAccessForUser(found, 'dashboard')
      ? 'dashboard'
      : ((Array.isArray(found.allowedSections) && found.allowedSections[0]) ||
          getDefaultSectionsForRole(found.role)[0] ||
          'dashboard');
    setActiveSectionState(initialSection);
    notify(`مرحباً بك يا ${found.name} في نظام شركة المهندس`, 'info');
    return { ok: true };
  };

  const logout = () => {
    setCurrentUser(null);
    setSectionHistory([]);
    setActiveSectionState('dashboard');
  };

  const canAccessSection = (sectionId) => canAccessForUser(currentUser, sectionId);

  // Helpers
  const getCompanyName = (companyId) => {
    const c = data.companies.find(x => x.id === Number(companyId));
    return c ? c.name : 'غير معروف';
  };

  const getWarehouseName = (warehouseId) => {
    const w = data.warehouses.find(x => x.id === Number(warehouseId));
    return w ? w.name : 'غير محدد';
  };

  const getRepName = (repId) => {
    const r = data.salesReps.find(x => x.id === Number(repId));
    return r ? r.name : 'غير محدد';
  };

  const getCustomerName = (customerId) => {
    const c = data.customers.find(x => x.id === Number(customerId));
    return c ? c.name : 'غير محدد';
  };

  const getProductName = (productId) => {
    const p = data.products.find(x => x.id === Number(productId));
    return p ? p.name : 'غير معروف';
  };

  const getPaymentMethodLabel = (method) => {
    if (PAYMENT_METHODS[method]) return PAYMENT_METHODS[method];
    if (method === 'bank') return 'إيداع بنكي';
    if (method === 'check') return 'شيك';
    return 'نقداً (كاش)';
  };

  // 1. INTERCONNECTED SALES INVOICE (فاتورة مبيعات تسمّع في المخزن، العميل، المندوب، والخزنة)
  const createSalesInvoice = (payload) => {
    const {
      number,
      date,
      customerId,
      repId,
      warehouseId,
      paymentType, // 'cash' | 'credit'
      paymentMethod, // 'cash' | 'bank' | 'check'
      cashDestination, // 'main_treasury' | 'warehouse_cash' | 'rep_cash'
      bonuses,
      bonusItems = [],
      items,
      subtotal,
      totalDiscount,
      taxRate,
      taxAmount,
      total,
      paidAmount,
      dueDate
    } = payload;

    const custId = Number(customerId);
    const wId = Number(warehouseId);
    const rId = repId ? Number(repId) : null;
    const grandTotal = Number(total);
    const rawPaid = paidAmount !== undefined && paidAmount !== ''
      ? Number(paidAmount)
      : (paymentType === 'cash' ? grandTotal : 0);
    const paidVal = Math.min(grandTotal, Math.max(0, Number.isFinite(rawPaid) ? Math.round(rawPaid * 100) / 100 : 0));
    const remainingVal = Math.max(0, Math.round((grandTotal - paidVal) * 100) / 100);
    const effectivePaymentType = remainingVal <= 0 ? 'cash' : 'credit';
    const effectivePaymentStatus = remainingVal <= 0 ? 'paid' : (paidVal > 0 ? 'partial' : 'unpaid');
    const netGoodsVal = Number(subtotal) - Number(totalDiscount);
    const totalQty = items.reduce((s, item) => s + Number(item.qty || 0), 0);

    const normalizedBonusItems = Array.isArray(bonusItems)
      ? bonusItems.filter(b => Number(b.qty || 0) > 0)
      : [];
    const bonusGoodsVal = normalizedBonusItems.reduce(
      (s, item) => s + (Number(item.goodsValue) || Number(item.qty || 0) * Number(item.catalogPrice || 0)),
      0
    );
    const bonusTotalQty = normalizedBonusItems.reduce((s, item) => s + Number(item.qty || 0), 0);
    const totalWarehouseDeduction = netGoodsVal + bonusGoodsVal;

    const warehouseObj = data.warehouses.find(w => w.id === wId);
    const companyId = warehouseObj ? warehouseObj.companyId : 1;

    const invNumber = number || `INV-${1000 + data.invoices.length + 1}`;
    const invDate = date || new Date().toISOString().split('T')[0];

    const effects = [];

    const allSoldItems = [...items, ...normalizedBonusItems];

    setData(prev => {
      // A. Update Warehouse (Deduct from repGoods when sold by rep, or goodsValue if no rep; add cash if warehouse_cash)
      const warehouses = prev.warehouses.map(w => {
        if (w.id !== wId) return w;
        const updatedGoods = rId ? w.goodsValue : Math.max(0, w.goodsValue - totalWarehouseDeduction);
        const updatedRepGoods = rId ? Math.max(0, Number(w.repGoods || 0) - totalWarehouseDeduction) : w.repGoods;
        const addedCash = (paidVal > 0 && cashDestination === 'warehouse_cash') ? paidVal : 0;
        return {
          ...w,
          goodsValue: updatedGoods,
          repGoods: updatedRepGoods,
          cash: w.cash + addedCash
        };
      });
      if (rId) {
        effects.push(`خصم بضاعة مبيعات بقيمة ${totalWarehouseDeduction.toLocaleString()} ج.م من عهدة المندوب (${getRepName(rId)})`);
      } else {
        effects.push(`خصم بضاعة مبيعات بقيمة ${netGoodsVal.toLocaleString()} ج.م من (${getWarehouseName(wId)})`);
      }
      if (bonusGoodsVal > 0 || bonusTotalQty > 0) {
        effects.push(`خصم منح مجانية (${bonusTotalQty} وحدة) بقيمة ${bonusGoodsVal.toLocaleString()} ج.م — مجانية للعميل (0 ج.م)`);
      }

      // B. Add Warehouse Movement(s)
      const newMovements = [];
      let nextMovementId = prev.warehouseMovements.length + 1;
      if (normalizedBonusItems.length > 0) {
        newMovements.push({
          id: nextMovementId++,
          date: invDate,
          warehouseId: wId,
          type: 'صرف منح مجانية',
          refNumber: invNumber,
          description: `منح مجانية / بونص فاتورة (${invNumber}) للعميل: ${getCustomerName(custId)}${bonuses ? ` (${bonuses})` : ''}`,
          qty: bonusTotalQty,
          value: bonusGoodsVal
        });
      }
      const payLabel = remainingVal <= 0 ? 'كاش' : (paidVal > 0 ? 'سداد جزئي' : 'آجل');
      newMovements.push({
        id: nextMovementId++,
        date: invDate,
        warehouseId: wId,
        type: 'صرف عهدة',
        refNumber: invNumber,
        description: `فاتورة مبيعات (${payLabel}) للعميل: ${getCustomerName(custId)}`,
        qty: totalQty,
        value: netGoodsVal
      });
      const warehouseMovements = [
        ...newMovements,
        ...prev.warehouseMovements
      ];

      // C. Update Customer Balance & Customer Ledger
      let updatedCustBalance = 0;
      const customers = prev.customers.map(c => {
        if (c.id !== custId) return c;
        updatedCustBalance = Number(c.currentBalance || 0) + remainingVal;
        return {
          ...c,
          currentBalance: updatedCustBalance
        };
      });

      if (remainingVal > 0) {
        if (paidVal > 0) {
          effects.push(`تحصيل ${paidVal.toLocaleString()} ج.م وإضافة المتبقي (${remainingVal.toLocaleString()} ج.م) على حساب (${getCustomerName(custId)})`);
        } else {
          effects.push(`إضافة مديونية ${remainingVal.toLocaleString()} ج.م على حساب (${getCustomerName(custId)})`);
        }
      } else {
        effects.push(`فاتورة مسددة بالكامل (${getPaymentMethodLabel(paymentMethod)})`);
      }

      const ledgerType = remainingVal <= 0
        ? 'فاتورة مبيعات كاش'
        : paidVal > 0
        ? 'فاتورة مبيعات (سداد جزئي)'
        : 'فاتورة مبيعات آجل';

      const customerLedger = [
        {
          id: prev.customerLedger.length + 1,
          customerId: custId,
          date: invDate,
          type: ledgerType,
          refNumber: invNumber,
          debit: grandTotal,
          credit: paidVal,
          balanceAfter: updatedCustBalance,
          notes: `مبيعات من ${getWarehouseName(wId)} ${bonuses ? `- منح: ${bonuses}` : ''}`
        },
        ...prev.customerLedger
      ];

      // D. Update Sales Rep (totalSales, deduct repGoods & custodyItems, and if cash to rep, increase repCash)
      const salesReps = prev.salesReps.map(r => {
        if (!rId || r.id !== rId) return r;
        const addedRepCash = (paidVal > 0 && cashDestination === 'rep_cash') ? paidVal : 0;
        return {
          ...r,
          totalSales: r.totalSales + grandTotal,
          repGoods: Math.max(0, Number(r.repGoods || 0) - totalWarehouseDeduction),
          custodyItems: adjustCustodyItems(r.custodyItems, allSoldItems, -1),
          repCash: r.repCash + addedRepCash
        };
      });
      if (rId) {
        effects.push(`زيادة إجمالي مبيعات المندوب (${getRepName(rId)}) بمقدار ${grandTotal.toLocaleString()} ج.م`);
      }

      // E. Update Cash / Main Treasury if paidVal > 0 & main_treasury
      let cash = { ...prev.cash };
      if (paidVal > 0 && (!cashDestination || cashDestination === 'main_treasury')) {
        const newBalance = prev.cash.balance + paidVal;
        cash = {
          ...prev.cash,
          balance: newBalance,
          transactions: [
            ...prev.cash.transactions,
            {
              id: prev.cash.transactions.length + 1,
              date: invDate,
              type: 'incoming',
              category: 'sales',
              description: `تحصيل فاتورة مبيعات رقم ${invNumber} - ${getCustomerName(custId)}`,
              amount: paidVal,
              balance: newBalance
            }
          ]
        };
        effects.push(`توريد ${paidVal.toLocaleString()} ج.م مباشرة إلى الخزنة الرئيسية`);
      } else if (paidVal > 0 && cashDestination === 'warehouse_cash') {
        effects.push(`إضافة ${paidVal.toLocaleString()} ج.م إلى نقدية (${getWarehouseName(wId)})`);
      } else if (paidVal > 0 && cashDestination === 'rep_cash' && rId) {
        effects.push(`إضافة ${paidVal.toLocaleString()} ج.م إلى عهدة نقدية المندوب (${getRepName(rId)})`);
      }

      // F. Save Invoice (immutable snapshot of items, prices, and names so old invoices are never affected)
      const newInvoice = {
        id: prev.invoices.length + 1,
        type: 'sales',
        number: invNumber,
        date: invDate,
        customerId: custId,
        customerName: getCustomerName(custId),
        repId: rId,
        repName: rId ? getRepName(rId) : 'غير محدد',
        warehouseId: wId,
        warehouseName: getWarehouseName(wId),
        companyId,
        paymentType: effectivePaymentType,
        paymentMethod,
        cashDestination,
        bonuses,
        bonusItems: normalizedBonusItems.map(item => ({ ...item })),
        bonusGoodsValue: bonusGoodsVal,
        subtotal: Number(subtotal),
        totalDiscount: Number(totalDiscount),
        taxRate: Number(taxRate),
        taxAmount: Number(taxAmount),
        total: grandTotal,
        paidAmount: paidVal,
        remainingAmount: remainingVal,
        dueDate: remainingVal > 0 ? (dueDate || '') : '',
        paymentStatus: effectivePaymentStatus,
        items: items.map(item => ({ ...item }))
      };

      return {
        ...prev,
        warehouses,
        warehouseMovements,
        customers,
        customerLedger,
        salesReps,
        cash,
        invoices: [newInvoice, ...prev.invoices]
      };
    });

    if (isSupabaseConfigured) {
      syncSalesInvoiceToSupabase({
        number: invNumber,
        date: invDate,
        customerId: custId,
        repId: rId,
        warehouseId: wId,
        paymentType,
        paymentMethod,
        cashDestination,
        bonuses,
        bonusItems: normalizedBonusItems,
        bonusGoodsValue: bonusGoodsVal,
        items,
        subtotal: Number(subtotal),
        totalDiscount: Number(totalDiscount),
        taxRate: Number(taxRate),
        taxAmount: Number(taxAmount),
        total: grandTotal,
        paidAmount: paidVal,
        remainingAmount: remainingVal,
        dueDate: remainingVal > 0 ? (dueDate || '') : ''
      }).catch((err) => {
        console.error('Failed to sync sales invoice to Supabase:', err);
        notify('تم حفظ الفاتورة محلياً، لكن تعذر المزامنة مع Supabase', 'error');
      });
    }

    notify(`تم حفظ فاتورة المبيعات (${invNumber}) وتسميع الحركات بنجاح!`, 'success', effects);
    return invNumber;
  };

  // 2. INTERCONNECTED RETURN INVOICE (فاتورة مرتجع من عميل تسمّع في المخزن وحساب العميل والمندوب والخزنة)
  const createReturnInvoice = (payload) => {
    const {
      number,
      date,
      customerId,
      repId,
      warehouseId,
      returnReason,
      settlementType, // 'deduct_balance' | 'cash_refund'
      items,
      total
    } = payload;

    const custId = Number(customerId);
    const wId = Number(warehouseId);
    const rId = repId ? Number(repId) : null;
    const returnTotal = Number(total);
    const totalQty = items.reduce((s, item) => s + Number(item.qty || 0), 0);
    const retNumber = number || `RET-${100 + data.invoices.length + 1}`;
    const retDate = date || new Date().toISOString().split('T')[0];

    const effects = [];

    setData(prev => {
      // A. Return goods to Rep Custody (when rep is attached) or Warehouse fallback
      const warehouses = prev.warehouses.map(w => {
        if (w.id !== wId) return w;
        return rId
          ? { ...w, repGoods: Number(w.repGoods || 0) + returnTotal }
          : { ...w, goodsValue: Number(w.goodsValue || 0) + returnTotal };
      });
      if (rId) {
        effects.push(`إضافة بضاعة مرتجعة بقيمة ${returnTotal.toLocaleString()} ج.م إلى عهدة المندوب (${getRepName(rId)})`);
      } else {
        effects.push(`إرجاع بضاعة بقيمة ${returnTotal.toLocaleString()} ج.م إلى (${getWarehouseName(wId)})`);
      }

      // B. Warehouse Movement
      const warehouseMovements = [
        {
          id: prev.warehouseMovements.length + 1,
          date: retDate,
          warehouseId: wId,
          type: 'مرتجع مبيعات',
          refNumber: retNumber,
          description: `مرتجع من العميل: ${getCustomerName(custId)} (السبب: ${returnReason})`,
          qty: totalQty,
          value: returnTotal
        },
        ...prev.warehouseMovements
      ];

      // C. Customer balance & ledger
      let updatedCustBalance = 0;
      const customers = prev.customers.map(c => {
        if (c.id !== custId) return c;
        updatedCustBalance = settlementType === 'deduct_balance'
          ? Math.max(0, c.currentBalance - returnTotal)
          : c.currentBalance;
        return {
          ...c,
          currentBalance: updatedCustBalance
        };
      });

      if (settlementType === 'deduct_balance') {
        effects.push(`خصم ${returnTotal.toLocaleString()} ج.م من مديونية العميل (${getCustomerName(custId)})`);
      }

      const customerLedger = [
        {
          id: prev.customerLedger.length + 1,
          customerId: custId,
          date: retDate,
          type: 'فاتورة مرتجع مبيعات',
          refNumber: retNumber,
          debit: settlementType === 'cash_refund' ? returnTotal : 0,
          credit: returnTotal,
          balanceAfter: updatedCustBalance,
          notes: `مرتجع مبيعات (${returnReason}) إلى ${getWarehouseName(wId)}`
        },
        ...prev.customerLedger
      ];

      // D. Update Sales Rep totalSales & add returned goods back into Rep Custody
      const salesReps = prev.salesReps.map(r => {
        if (!rId || r.id !== rId) return r;
        return {
          ...r,
          totalSales: Math.max(0, r.totalSales - returnTotal),
          repGoods: Number(r.repGoods || 0) + returnTotal,
          custodyItems: adjustCustodyItems(r.custodyItems, items, +1)
        };
      });
      if (rId) {
        effects.push(`تعديل صافي مبيعات المندوب (${getRepName(rId)})`);
      }

      // E. If cash_refund, deduct from main treasury
      let cash = { ...prev.cash };
      if (settlementType === 'cash_refund') {
        const newBal = prev.cash.balance - returnTotal;
        cash = {
          ...prev.cash,
          balance: newBal,
          transactions: [
            ...prev.cash.transactions,
            {
              id: prev.cash.transactions.length + 1,
              date: retDate,
              type: 'outgoing',
              category: 'return_refund',
              description: `رد نقدية لمرتجع مبيعات رقم ${retNumber} - ${getCustomerName(custId)}`,
              amount: returnTotal,
              balance: newBal
            }
          ]
        };
        effects.push(`صرف ${returnTotal.toLocaleString()} ج.م نقداً من الخزنة للعميل`);
      }

      // F. Save Return Invoice (immutable snapshot)
      const newInvoice = {
        id: prev.invoices.length + 1,
        type: 'return',
        number: retNumber,
        date: retDate,
        customerId: custId,
        customerName: getCustomerName(custId),
        repId: rId,
        repName: rId ? getRepName(rId) : 'غير محدد',
        warehouseId: wId,
        warehouseName: getWarehouseName(wId),
        receivedBy: rId ? `المندوب: ${getRepName(rId)}` : 'المندوب',
        returnReason,
        settlementType: settlementType || 'deduct_balance',
        total: returnTotal,
        paymentStatus: 'paid',
        items: items.map(item => ({ ...item }))
      };

      return {
        ...prev,
        warehouses,
        warehouseMovements,
        customers,
        customerLedger,
        salesReps,
        cash,
        invoices: [newInvoice, ...prev.invoices]
      };
    });

    notify(`تم حفظ فاتورة المرتجع (${retNumber}) وتحديث المخزن والحسابات!`, 'success', effects);
  };

  // 2B. ACCOUNTANT RETURN INVOICE (مرتجع من المندوب للمخزن أو من المخزن للشركة المنتجة)
  const createAccountantReturnInvoice = (payload) => {
    const {
      direction, // 'rep_to_warehouse' | 'warehouse_to_company'
      number,
      date,
      repId,
      companyId,
      warehouseId,
      returnReason,
      items,
      total
    } = payload;

    const returnTotal = Number(total || 0);
    const totalQty = (items || []).reduce((s, item) => s + Number(item.qty || 0), 0);
    const retDate = date || new Date().toISOString().split('T')[0];
    const retNumber = (number || '').trim() || `RET-${100 + data.invoices.length + 1}`;
    const effects = [];

    if (direction === 'rep_to_warehouse') {
      const rId = Number(repId);
      const wId = Number(warehouseId);

      setData(prev => {
        const salesReps = prev.salesReps.map(r => {
          if (r.id !== rId) return r;
          return {
            ...r,
            repGoods: Math.max(0, Number(r.repGoods || 0) - returnTotal),
            custodyItems: adjustCustodyItems(r.custodyItems, items, -1)
          };
        });
        effects.push(`خصم بضاعة بقيمة ${returnTotal.toLocaleString()} ج.م من عهدة المندوب (${getRepName(rId)})`);

        const warehouses = prev.warehouses.map(w => {
          if (w.id !== wId) return w;
          return {
            ...w,
            goodsValue: Number(w.goodsValue || 0) + returnTotal,
            repGoods: Math.max(0, Number(w.repGoods || 0) - returnTotal)
          };
        });
        effects.push(`إرجاع بضاعة بقيمة ${returnTotal.toLocaleString()} ج.م إلى (${getWarehouseName(wId)})`);

        const warehouseMovements = [
          {
            id: prev.warehouseMovements.length + 1,
            date: retDate,
            warehouseId: wId,
            type: 'مرتجع من مندوب للمخزن',
            refNumber: retNumber,
            description: `مرتجع عهدة من المندوب ${getRepName(rId)} (${returnReason || 'مرتجع'})`,
            qty: totalQty,
            value: returnTotal
          },
          ...prev.warehouseMovements
        ];

        const newInvoice = {
          id: prev.invoices.length + 1,
          type: 'return',
          returnDirection: 'rep_to_warehouse',
          number: retNumber,
          date: retDate,
          repId: rId,
          repName: getRepName(rId),
          warehouseId: wId,
          warehouseName: getWarehouseName(wId),
          returnReason: returnReason || '',
          total: returnTotal,
          paymentStatus: 'paid',
          items: (items || []).map(item => ({ ...item }))
        };

        const wCompanyId = prev.warehouses.find(w => w.id === wId)?.companyId ?? null;
        return {
          ...prev,
          salesReps,
          warehouses,
          stockBatches: adjustStockBatches(prev.stockBatches, wId, items, +1, {
            companyId: wCompanyId,
            refNumber: retNumber,
            date: retDate,
            resolveProductName: getProductName
          }),
          warehouseMovements,
          invoices: [newInvoice, ...prev.invoices]
        };
      });

      notify(`تم حفظ فاتورة مرتجع من المندوب للمخزن (${retNumber}) بنجاح!`, 'success', effects);
      return retNumber;
    }

    // warehouse_to_company
    const cId = Number(companyId);
    const linkedW = data.warehouses.find(w => Number(w.companyId) === cId);
    const wId = Number(warehouseId || linkedW?.id || data.warehouses[0]?.id || 1);

    setData(prev => {
      const warehouses = prev.warehouses.map(w =>
        w.id === wId ? { ...w, goodsValue: Math.max(0, Number(w.goodsValue || 0) - returnTotal) } : w
      );
      effects.push(`خصم بضاعة بقيمة ${returnTotal.toLocaleString()} ج.م من (${getWarehouseName(wId)})`);

      const companies = prev.companies.map(c =>
        c.id === cId ? { ...c, totalPurchases: Math.max(0, Number(c.totalPurchases || 0) - returnTotal) } : c
      );
      effects.push(`تنزيل ${returnTotal.toLocaleString()} ج.م من حساب مشتريات (${getCompanyName(cId)})`);

      const warehouseMovements = [
        {
          id: prev.warehouseMovements.length + 1,
          date: retDate,
          warehouseId: wId,
          type: 'مرتجع من المخزن للشركة',
          refNumber: retNumber,
          description: `مرتجع بضاعة إلى ${getCompanyName(cId)} (${returnReason || 'مرتجع'})`,
          qty: totalQty,
          value: returnTotal
        },
        ...prev.warehouseMovements
      ];

      let nextCompRetId = (prev.companyReturns || []).length + 1;
      const newCompanyReturns = (items || []).map(it => ({
        id: nextCompRetId++,
        date: retDate,
        companyId: cId,
        warehouseId: wId,
        productId: Number(it.productId),
        qty: Number(it.qty || 0),
        value: Number(it.total || 0),
        reason: returnReason || 'مرتجع للشركة المنتجة'
      }));

      const newInvoice = {
        id: prev.invoices.length + 1,
        type: 'return',
        returnDirection: 'warehouse_to_company',
        number: retNumber,
        date: retDate,
        companyId: cId,
        companyName: getCompanyName(cId),
        warehouseId: wId,
        warehouseName: getWarehouseName(wId),
        returnReason: returnReason || '',
        total: returnTotal,
        paymentStatus: 'paid',
        items: (items || []).map(item => ({ ...item }))
      };

      return {
        ...prev,
        warehouses,
        companies,
        stockBatches: adjustStockBatches(prev.stockBatches, wId, items, -1),
        warehouseMovements,
        companyReturns: [...newCompanyReturns, ...(prev.companyReturns || [])],
        invoices: [newInvoice, ...prev.invoices]
      };
    });

    notify(`تم حفظ فاتورة مرتجع للشركة المنتجة (${retNumber}) بنجاح!`, 'success', effects);
    return retNumber;
  };

  // 3. INTERCONNECTED PAYMENT INVOICE (سند تحصيل / سداد من عميل يسمّع في حساب العميل والخزنة أو عهدة المندوب)
  const createPaymentInvoice = (payload) => {
    const {
      customerId,
      repId,
      amount,
      paymentMethod, // 'cash' | 'bank' | 'check'
      destination, // 'main_treasury' | 'rep_cash' | 'warehouse_cash'
      warehouseId,
      date,
      notes
    } = payload;

    const custId = Number(customerId);
    const payAmount = Number(amount);
    const payDate = date || new Date().toISOString().split('T')[0];
    const refNumber = `PAY-${200 + data.customerLedger.length + 1}`;
    const effects = [];

    setData(prev => {
      let updatedBalance = 0;
      const customers = prev.customers.map(c => {
        if (c.id !== custId) return c;
        updatedBalance = Math.max(0, c.currentBalance - payAmount);
        return {
          ...c,
          currentBalance: updatedBalance
        };
      });
      effects.push(`تنزيل ${payAmount.toLocaleString()} ج.م من مديونية العميل (${getCustomerName(custId)})`);

      const methodLabel = getPaymentMethodLabel(paymentMethod);

      const customerLedger = [
        {
          id: prev.customerLedger.length + 1,
          customerId: custId,
          date: payDate,
          type: `سند سداد (${methodLabel})`,
          refNumber,
          debit: 0,
          credit: payAmount,
          balanceAfter: updatedBalance,
          notes: notes || `تحصيل دفعة من العميل (${methodLabel})`
        },
        ...prev.customerLedger
      ];

      let cash = { ...prev.cash };
      let salesReps = [...prev.salesReps];
      let warehouses = [...prev.warehouses];

      if (!destination || destination === 'main_treasury') {
        const newBal = prev.cash.balance + payAmount;
        cash = {
          ...prev.cash,
          balance: newBal,
          transactions: [
            ...prev.cash.transactions,
            {
              id: prev.cash.transactions.length + 1,
              date: payDate,
              type: 'incoming',
              category: 'customer_payment',
              description: `سداد من العميل: ${getCustomerName(custId)} (${methodLabel}) - ${refNumber}`,
              amount: payAmount,
              balance: newBal
            }
          ]
        };
        effects.push(`إيداع ${payAmount.toLocaleString()} ج.م في الخزنة الرئيسية`);
      } else if (destination === 'rep_cash' && repId) {
        const rId = Number(repId);
        salesReps = prev.salesReps.map(r => r.id === rId ? { ...r, repCash: r.repCash + payAmount } : r);
        effects.push(`إضافة ${payAmount.toLocaleString()} ج.م إلى عهدة نقدية المندوب (${getRepName(rId)})`);
      } else if (destination === 'warehouse_cash' && warehouseId) {
        const wId = Number(warehouseId);
        warehouses = prev.warehouses.map(w => w.id === wId ? { ...w, cash: w.cash + payAmount } : w);
        effects.push(`إضافة ${payAmount.toLocaleString()} ج.م إلى نقدية (${getWarehouseName(wId)})`);
      }

      const newInvoice = {
        id: prev.invoices.length + 1,
        type: 'payment',
        number: refNumber,
        date: payDate,
        customerId: custId,
        repId: repId ? Number(repId) : null,
        paymentMethod,
        total: payAmount,
        paymentStatus: 'paid',
        notes
      };

      return {
        ...prev,
        customers,
        customerLedger,
        cash,
        salesReps,
        warehouses,
        invoices: [newInvoice, ...prev.invoices]
      };
    });

    notify(`تم تسجيل سند السداد (${refNumber}) وتحديث الأرصدة تلقائياً!`, 'success', effects);
  };

  // 4. INTERCONNECTED TRANSFER INVOICE (فاتورة توريد نقدية من مندوب أو مخزن إلى الخزنة الرئيسية)
  const createTransferInvoice = (payload) => {
    const {
      sourceType = 'rep', // 'warehouse' | 'rep'
      warehouseId,
      repId,
      amount,
      paymentMethod = 'cash',
      date,
      notes
    } = payload;

    const transferAmount = Number(amount);
    const transDate = date || new Date().toISOString().split('T')[0];
    const refNumber = `TRN-${300 + data.cash.transactions.length + 1}`;
    const methodLabel = getPaymentMethodLabel(paymentMethod);
    const effects = [];

    setData(prev => {
      let warehouses = [...prev.warehouses];
      let salesReps = [...prev.salesReps];
      let warehouseMovements = [...prev.warehouseMovements];
      let sourceDesc = '';

      if (sourceType === 'warehouse') {
        const wId = Number(warehouseId);
        sourceDesc = getWarehouseName(wId);
        warehouses = prev.warehouses.map(w => {
          if (w.id !== wId) return w;
          return {
            ...w,
            cash: Math.max(0, w.cash - transferAmount)
          };
        });
        warehouseMovements = [
          {
            id: prev.warehouseMovements.length + 1,
            date: transDate,
            warehouseId: wId,
            type: 'توريد نقدية للخزنة',
            refNumber,
            description: notes || `توريد نقدية (${methodLabel}) من ${sourceDesc} إلى الخزنة الرئيسية`,
            qty: 0,
            value: transferAmount
          },
          ...prev.warehouseMovements
        ];
        effects.push(`خصم ${transferAmount.toLocaleString()} ج.م من نقدية (${sourceDesc})`);
      } else {
        const rId = Number(repId);
        sourceDesc = `المندوب: ${getRepName(rId)}`;
        salesReps = prev.salesReps.map(r => {
          if (r.id !== rId) return r;
          return {
            ...r,
            repCash: Math.max(0, r.repCash - transferAmount)
          };
        });
        const repObj = prev.salesReps.find(r => r.id === rId);
        if (repObj && repObj.warehouseId) {
          warehouses = warehouses.map(w =>
            w.id === repObj.warehouseId
              ? { ...w, repCash: Math.max(0, w.repCash - transferAmount) }
              : w
          );
        }
        effects.push(`خصم ${transferAmount.toLocaleString()} ج.م من عهدة (${sourceDesc})`);
      }

      const newBalance = prev.cash.balance + transferAmount;
      const cash = {
        ...prev.cash,
        balance: newBalance,
        transactions: [
          ...prev.cash.transactions,
          {
            id: prev.cash.transactions.length + 1,
            date: transDate,
            type: 'incoming',
            category: 'transfer',
            paymentMethod,
            description: `فاتورة توريد (${refNumber}) من ${sourceDesc} (${methodLabel}) ${notes ? `- ${notes}` : ''}`,
            amount: transferAmount,
            balance: newBalance
          }
        ]
      };
      effects.push(`إيداع ${transferAmount.toLocaleString()} ج.م (${methodLabel}) في الخزنة الرئيسية`);

      const newInvoice = {
        id: prev.invoices.length + 1,
        type: 'transfer',
        number: refNumber,
        date: transDate,
        repId: sourceType === 'rep' ? Number(repId) : null,
        repName: sourceType === 'rep' ? getRepName(repId) : '-',
        warehouseId: sourceType === 'warehouse' ? Number(warehouseId) : null,
        warehouseName: sourceType === 'warehouse' ? getWarehouseName(warehouseId) : '-',
        paymentMethod,
        total: transferAmount,
        paymentStatus: 'paid',
        notes: notes || ''
      };

      return {
        ...prev,
        warehouses,
        salesReps,
        warehouseMovements,
        cash,
        invoices: [newInvoice, ...prev.invoices]
      };
    });

    notify(`تم حفظ فاتورة التوريد (${refNumber}) بنجاح!`, 'success', effects);
  };

  // 5B. REP CUSTODY INVOICE (فاتورة مندوب / تسليم عهدة بالسيارة)
  const createRepCustodyInvoice = (payload) => {
    if (currentUser?.role !== 'admin' && currentUser?.role !== 'accountant') {
      notify('عذراً، صرف وتسجيل العهدة متاح للمحاسب ومدير النظام فقط', 'error');
      return null;
    }

    const {
      number,
      date,
      repId,
      warehouseId,
      vehicleName,
      vehicleNumber,
      items,
      total,
      notes
    } = payload;

    const rId = Number(repId);
    const wId = Number(warehouseId);
    const val = Number(total);
    const totalQty = items.reduce((s, item) => s + Number(item.qty || 0), 0);
    const invNumber = number || `CST-${400 + data.invoices.length + 1}`;
    const invDate = date || new Date().toISOString().split('T')[0];
    const effects = [];

    setData(prev => {
      const warehouses = prev.warehouses.map(w => {
        if (w.id !== wId) return w;
        return {
          ...w,
          goodsValue: Math.max(0, w.goodsValue - val),
          repGoods: w.repGoods + val
        };
      });
      effects.push(`صرف بضاعة عهدة بقيمة ${val.toLocaleString()} ج.م من (${getWarehouseName(wId)})`);

      const salesReps = prev.salesReps.map(r => {
        if (r.id !== rId) return r;
        return {
          ...r,
          repGoods: r.repGoods + val,
          custodyItems: adjustCustodyItems(r.custodyItems, items, +1),
          vehicleName: vehicleName || r.vehicleName || '',
          vehicleNumber: vehicleNumber || r.vehicleNumber || ''
        };
      });
      effects.push(`إضافة العهدة إلى المندوب (${getRepName(rId)}) - سيارة: ${vehicleName} (${vehicleNumber})`);

      const warehouseMovements = [
        {
          id: prev.warehouseMovements.length + 1,
          date: invDate,
          warehouseId: wId,
          type: 'صادر عهدة مندوب',
          refNumber: invNumber,
          description: `فاتورة مندوب (${getRepName(rId)}) - سيارة: ${vehicleName || '-'} (${vehicleNumber || '-'})${notes ? ` - ${notes}` : ''}`,
          qty: totalQty,
          value: val
        },
        ...prev.warehouseMovements
      ];

      const newInvoice = {
        id: prev.invoices.length + 1,
        type: 'custody',
        number: invNumber,
        date: invDate,
        repId: rId,
        repName: getRepName(rId),
        warehouseId: wId,
        warehouseName: getWarehouseName(wId),
        vehicleName: vehicleName || '',
        vehicleNumber: vehicleNumber || '',
        total: val,
        paymentStatus: 'paid',
        notes: notes || '',
        items: items.map(item => ({ ...item }))
      };

      return {
        ...prev,
        warehouses,
        salesReps,
        stockBatches: adjustStockBatches(prev.stockBatches, wId, items, -1),
        warehouseMovements,
        invoices: [newInvoice, ...prev.invoices]
      };
    });

    notify(`تم حفظ فاتورة عهدة المندوب (${invNumber}) بنجاح!`, 'success', effects);
    return invNumber;
  };

  const canManageWarehouses = () => {
    const role = currentUser?.role;
    return role === 'admin' || role === 'accountant' || (typeof role === 'string' && role.startsWith('accounting-'));
  };

  // 5C. MANUAL WAREHOUSE MOVEMENT (صادر فقط) & EDIT MOVEMENT
  const addWarehouseMovement = ({ warehouseId, date, description, qty, value, refNumber }) => {
    if (!canManageWarehouses()) {
      notify('عذراً، تعديل المخازن متاح للمحاسب ومدير النظام فقط', 'error');
      return;
    }
    const wId = Number(warehouseId);
    const val = Number(value || 0);
    const q = Number(qty || 1);
    const moveDate = date || new Date().toISOString().split('T')[0];
    const ref = refNumber?.trim() || `OUT-${Date.now().toString().slice(-4)}`;

    setData(prev => {
      const warehouses = prev.warehouses.map(w =>
        w.id === wId ? { ...w, goodsValue: Math.max(0, w.goodsValue - val) } : w
      );
      const newMovement = {
        id: prev.warehouseMovements.length ? Math.max(...prev.warehouseMovements.map(m => Number(m.id) || 0)) + 1 : 1,
        date: moveDate,
        warehouseId: wId,
        type: 'صادر',
        refNumber: ref,
        description: description || 'عملية صادر مخزن',
        qty: q,
        value: val
      };
      return {
        ...prev,
        warehouses,
        warehouseMovements: [newMovement, ...prev.warehouseMovements]
      };
    });
    notify(`تم تسجيل عملية صادر مخزن (${ref}) بنجاح`, 'success');
  };

  const updateWarehouseMovement = (movementId, updates) => {
    if (!canManageWarehouses()) {
      notify('عذراً، تعديل المخازن متاح للمحاسب ومدير النظام فقط', 'error');
      return;
    }
    setData(prev => {
      const existing = prev.warehouseMovements.find(m => m.id === movementId);
      if (!existing) return prev;

      const oldVal = Number(existing.value || 0);
      const newVal = Number(updates.value ?? oldVal);
      const valDiff = newVal - oldVal;
      const oldWId = Number(existing.warehouseId);
      const newWId = Number(updates.warehouseId ?? oldWId);

      const warehouses = prev.warehouses.map(w => {
        if (oldWId === newWId && w.id === oldWId) {
          return { ...w, goodsValue: Math.max(0, w.goodsValue - valDiff) };
        }
        if (w.id === oldWId) {
          return { ...w, goodsValue: w.goodsValue + oldVal };
        }
        if (w.id === newWId) {
          return { ...w, goodsValue: Math.max(0, w.goodsValue - newVal) };
        }
        return w;
      });

      const warehouseMovements = prev.warehouseMovements.map(m =>
        m.id === movementId
          ? {
              ...m,
              date: updates.date ?? m.date,
              warehouseId: newWId,
              refNumber: updates.refNumber ?? m.refNumber,
              description: updates.description ?? m.description,
              qty: Number(updates.qty ?? m.qty),
              value: newVal
            }
          : m
      );

      return { ...prev, warehouses, warehouseMovements };
    });
    notify('تم تعديل سجل حركة المخزن بنجاح', 'success');
  };

  // 5. REP CUSTODY DISPATCH (تحميل بضاعة من مخزن لعهدة مندوب)
  const dispatchGoodsToRep = ({ warehouseId, repId, amount, notes }) => {
    const wId = Number(warehouseId);
    const rId = Number(repId);
    const val = Number(amount);
    const today = new Date().toISOString().split('T')[0];

    setData(prev => {
      const warehouses = prev.warehouses.map(w => {
        if (w.id !== wId) return w;
        return {
          ...w,
          goodsValue: Math.max(0, w.goodsValue - val),
          repGoods: w.repGoods + val
        };
      });

      const salesReps = prev.salesReps.map(r => {
        if (r.id !== rId) return r;
        return {
          ...r,
          repGoods: r.repGoods + val
        };
      });

      const warehouseMovements = [
        {
          id: prev.warehouseMovements.length + 1,
          date: today,
          warehouseId: wId,
          type: 'تحميل عهدة مندوب',
          refNumber: `DSP-${Date.now().toString().slice(-4)}`,
          description: notes || `صرف بضاعة لعهدة ${getRepName(rId)}`,
          qty: 1,
          value: val
        },
        ...prev.warehouseMovements
      ];

      return { ...prev, warehouses, salesReps, warehouseMovements };
    });

    notify(`تم تحميل بضاعة بقيمة ${val.toLocaleString()} ج.م من (${getWarehouseName(wId)}) إلى عهدة (${getRepName(rId)})`, 'success');
  };

  // 6. CASHIER OPERATIONS & EXPENSES
  const addCashOperation = ({
    type,
    amount,
    description,
    date,
    expenseCategory,
    companyId,
    bankName
  }) => {
    if (type === 'incoming') {
      notify('عذراً، حركات الوارد اليدوية ملغاة — التوريد للخزنة يتم عبر المناديب فقط', 'error');
      return;
    }

    const val = Number(amount);
    const opDate = date || new Date().toISOString().split('T')[0];

    let summaryMsg = '';
    setData(prev => {
      const newBal = prev.cash.balance - val;
      let nextExpenses = prev.expenses;
      let nextCompanies = prev.companies;
      let txCategory = 'manual';
      let txDesc = description || '';

      if (type === 'outgoing') {
        const catKey = expenseCategory || 'other';
        const catLabel = EXPENSE_CATEGORIES[catKey] || catKey;
        txCategory = 'expense';
        txDesc = `صادر (${catLabel}): ${description}`;
        const nextExpId = prev.expenses.length
          ? Math.max(...prev.expenses.map(e => Number(e.id) || 0)) + 1
          : 1;
        nextExpenses = [
          {
            id: nextExpId,
            date: opDate,
            category: catKey,
            type: catKey,
            description,
            amount: val
          },
          ...prev.expenses
        ];
        summaryMsg = `تم تسجيل صادر (${catLabel}) بقيمة ${val.toLocaleString()} ج.م وتحديث الخزنة وقائمة المصروفات`;
      } else if (type === 'company_payment') {
        const cId = Number(companyId);
        const compName = getCompanyName(cId);
        txCategory = 'company_payment';
        txDesc = `تسديد للشركة المنتجة (${compName})${description ? ` - ${description}` : ''}`;
        nextCompanies = prev.companies.map(c =>
          c.id === cId
            ? { ...c, paidToCompany: Number(c.paidToCompany || 0) + val }
            : c
        );
        summaryMsg = `تم تسجيل تسديد للشركة المنتجة (${compName}) بقيمة ${val.toLocaleString()} ج.م`;
      } else if (type === 'bank_deposit') {
        const bank = (bankName || '').trim() || 'البنك';
        txCategory = 'bank_deposit';
        txDesc = `توريد للبنك (${bank})${description ? ` - ${description}` : ''}`;
        summaryMsg = `تم تسجيل توريد للبنك (${bank}) بقيمة ${val.toLocaleString()} ج.م`;
      }

      return {
        ...prev,
        expenses: nextExpenses,
        companies: nextCompanies,
        cash: {
          ...prev.cash,
          balance: newBal,
          transactions: [
            ...prev.cash.transactions,
            {
              id: prev.cash.transactions.length + 1,
              date: opDate,
              type: 'outgoing',
              category: txCategory,
              expenseCategory: type === 'outgoing' ? (expenseCategory || 'other') : undefined,
              companyId: type === 'company_payment' ? Number(companyId) : undefined,
              bankName: type === 'bank_deposit' ? (bankName || '').trim() : undefined,
              description: txDesc,
              amount: val,
              balance: newBal
            }
          ]
        }
      };
    });

    notify(summaryMsg || `تم تسجيل حركة الخزنة بقيمة ${val.toLocaleString()} ج.م`, 'success');
  };

  const addExpense = ({ type, date, description, amount }) => {
    const val = Number(amount);
    const expDate = date || new Date().toISOString().split('T')[0];

    const paymentTypeLabel = EXPENSE_PAYMENT_TYPES[type] || 'كاش';

    setData(prev => {
      const newExpense = {
        id: prev.expenses.length + 1,
        date: expDate,
        type,
        description,
        amount: val
      };
      const newBal = prev.cash.balance - val;
      const cash = {
        ...prev.cash,
        balance: newBal,
        transactions: [
          ...prev.cash.transactions,
          {
            id: prev.cash.transactions.length + 1,
            date: expDate,
            type: 'outgoing',
            category: 'expense',
            paymentMethod: type,
            description: `مصروف (${paymentTypeLabel}): ${description}`,
            amount: val,
            balance: newBal
          }
        ]
      };
      return {
        ...prev,
        expenses: [newExpense, ...prev.expenses],
        cash
      };
    });

    notify(`تم حفظ المصروف (${paymentTypeLabel}) وخصم ${val.toLocaleString()} ج.م من الخزنة الرئيسية تلقائياً`, 'success');
  };

  const deleteExpense = (id) => {
    const exp = data.expenses.find(e => e.id === id);
    if (!exp) return;
    setData(prev => {
      const newBal = prev.cash.balance + exp.amount;
      return {
        ...prev,
        expenses: prev.expenses.filter(e => e.id !== id),
        cash: {
          ...prev.cash,
          balance: newBal,
          transactions: [
            ...prev.cash.transactions,
            {
              id: prev.cash.transactions.length + 1,
              date: new Date().toISOString().split('T')[0],
              type: 'incoming',
              category: 'reversal',
              description: `إلغاء مصروف: ${exp.description}`,
              amount: exp.amount,
              balance: newBal
            }
          ]
        }
      };
    });
    notify('تم حذف المصروف ورد المبلغ للخزنة', 'info');
  };

  // 7. PURCHASES & COMPANY RETURNS (فاتورة مشتريات، مرتجعات للشركات المنتجة وتحديث الأسعار)
  const createPurchaseInvoice = ({
    number,
    date,
    companyId,
    warehouseId,
    items,
    subtotal,
    totalDiscount = 0,
    bonuses = '',
    bonusItems = [],
    paidAmount = 0,
    total,
    notes
  }) => {
    if (!canAccessSection('purchase-invoice')) {
      notify('عذراً، صلاحية تسجيل فواتير المشتريات متاحة للمحاسب ومدير النظام فقط', 'error');
      return null;
    }

    const cId = Number(companyId);
    const linkedWarehouse = data.warehouses.find(w => Number(w.companyId) === cId);
    const wId = Number(warehouseId || linkedWarehouse?.id || data.warehouses[0]?.id || 1);
    const grandTotal = Number(total || 0);
    const subTotalVal = Number(subtotal ?? grandTotal);
    const discountVal = Number(totalDiscount || 0);
    const paidVal = Math.min(grandTotal, Math.max(0, Math.round((Number(paidAmount) || 0) * 100) / 100));
    const remainingVal = Math.max(0, Math.round((grandTotal - paidVal) * 100) / 100);
    const paymentStatus = remainingVal <= 0 && grandTotal > 0 ? 'paid' : (paidVal > 0 ? 'partial' : 'unpaid');
    const validBonusItems = Array.isArray(bonusItems) ? bonusItems.filter(b => Number(b.qty || 0) > 0) : [];
    const bonusTotalQty = validBonusItems.reduce((s, b) => s + Number(b.qty || 0), 0);
    const totalQty = (items || []).reduce((s, item) => s + Number(item.qty || 0), 0);
    const invNumber = (number || '').trim() || `PUR-${500 + data.invoices.length + 1}`;
    const invDate = date || new Date().toISOString().split('T')[0];
    const effects = [];

    setData(prev => {
      const warehouses = prev.warehouses.map(w =>
        w.id === wId ? { ...w, goodsValue: Number(w.goodsValue || 0) + grandTotal } : w
      );
      effects.push(`إضافة بضاعة بقيمة ${grandTotal.toLocaleString()} ج.م إلى (${getWarehouseName(wId)})`);

      const companies = prev.companies.map(c =>
        c.id === cId
          ? {
              ...c,
              totalPurchases: Number(c.totalPurchases || 0) + grandTotal,
              paidToCompany: Number(c.paidToCompany || 0) + paidVal
            }
          : c
      );
      effects.push(`تحديث إجمالي مشتريات (${getCompanyName(cId)})`);

      let nextBatchId = (prev.stockBatches || []).reduce((m, b) => Math.max(m, Number(b.id) || 0), 0) + 1;
      const newBatches = [
        ...(items || [])
          .filter(it => Number(it.qty || 0) > 0)
          .map(it => ({
            id: nextBatchId++,
            productId: Number(it.productId),
            productName: it.productName || getProductName(it.productId),
            companyId: cId,
            warehouseId: wId,
            unit: it.unit || 'كارتون',
            qty: Number(it.qty || 0),
            unitCost: Number(it.unitCost || 0),
            expiryDate: it.expiryDate || '',
            purchaseInvoiceNumber: invNumber,
            date: invDate
          })),
        ...validBonusItems.map(it => ({
          id: nextBatchId++,
          productId: Number(it.productId),
          productName: it.productName || getProductName(it.productId),
          companyId: cId,
          warehouseId: wId,
          unit: it.unit || 'كارتون',
          qty: Number(it.qty || 0),
          unitCost: 0,
          expiryDate: it.expiryDate || '',
          purchaseInvoiceNumber: invNumber,
          date: invDate
        }))
      ];

      let nextMovId = prev.warehouseMovements.length + 1;
      const newMovements = [
        {
          id: nextMovId++,
          date: invDate,
          warehouseId: wId,
          type: 'فاتورة مشتريات',
          refNumber: invNumber,
          description: `فاتورة مشتريات من ${getCompanyName(cId)}${notes ? ` - ${notes}` : ''}`,
          qty: totalQty,
          value: grandTotal
        }
      ];
      if (validBonusItems.length > 0) {
        newMovements.push({
          id: nextMovId++,
          date: invDate,
          warehouseId: wId,
          type: 'وارد هدايا ومنح مجانية',
          refNumber: invNumber,
          description: `هدايا ومنح مجانية مع فاتورة (${invNumber}) من ${getCompanyName(cId)}${bonuses ? ` (${bonuses})` : ''}`,
          qty: bonusTotalQty,
          value: 0
        });
        effects.push(`استلام هدايا ومنح مجانية (${bonusTotalQty} وحدة) بقيمة 0 ج.م في (${getWarehouseName(wId)})`);
      }

      const warehouseMovements = [
        ...newMovements,
        ...prev.warehouseMovements
      ];

      let cash = { ...prev.cash };
      if (paidVal > 0) {
        const newBal = prev.cash.balance - paidVal;
        cash = {
          ...prev.cash,
          balance: newBal,
          transactions: [
            ...prev.cash.transactions,
            {
              id: prev.cash.transactions.length + 1,
              date: invDate,
              type: 'outgoing',
              category: 'company_payment',
              companyId: cId,
              description: `سداد مع فاتورة مشتريات (${invNumber}) لشركة ${getCompanyName(cId)}`,
              amount: paidVal,
              balance: newBal
            }
          ]
        };
        effects.push(`خصم ${paidVal.toLocaleString()} ج.م من الخزنة وتسجيله مدفوعاً لشركة (${getCompanyName(cId)})`);
      }

      const newInvoice = {
        id: prev.invoices.length + 1,
        type: 'purchase',
        number: invNumber,
        date: invDate,
        companyId: cId,
        companyName: getCompanyName(cId),
        warehouseId: wId,
        warehouseName: getWarehouseName(wId),
        subtotal: subTotalVal,
        totalDiscount: discountVal,
        bonuses,
        bonusItems: validBonusItems.map(item => ({ ...item })),
        total: grandTotal,
        paidAmount: paidVal,
        remainingAmount: remainingVal,
        paymentStatus,
        notes: notes || '',
        items: (items || []).map(item => ({ ...item }))
      };

      return {
        ...prev,
        warehouses,
        companies,
        stockBatches: [...newBatches, ...(prev.stockBatches || [])],
        warehouseMovements,
        cash,
        invoices: [newInvoice, ...prev.invoices]
      };
    });

    notify(`تم حفظ فاتورة المشتريات (${invNumber}) وتوريد البضاعة للمخزن بنجاح!`, 'success', effects);
    return invNumber;
  };

  const addCompanyReturn = ({ companyId, warehouseId, productId, qty, value, reason, date }) => {
    const cId = Number(companyId);
    const wId = Number(warehouseId);
    const pId = Number(productId);
    const q = Number(qty);
    const val = Number(value);
    const retDate = date || new Date().toISOString().split('T')[0];

    setData(prev => {
      const warehouses = prev.warehouses.map(w =>
        w.id === wId ? { ...w, goodsValue: Math.max(0, w.goodsValue - val) } : w
      );

      const companies = prev.companies.map(c =>
        c.id === cId ? { ...c, totalPurchases: Math.max(0, (c.totalPurchases || 0) - val) } : c
      );

      const warehouseMovements = [
        {
          id: prev.warehouseMovements.length + 1,
          date: retDate,
          warehouseId: wId,
          type: 'مرتجع لشركة منتجة',
          refNumber: `CRET-${prev.companyReturns.length + 1}`,
          description: `مرتجع ${getProductName(pId)} إلى ${getCompanyName(cId)} (${reason})`,
          qty: q,
          value: val
        },
        ...prev.warehouseMovements
      ];

      const companyReturns = [
        {
          id: prev.companyReturns.length + 1,
          date: retDate,
          companyId: cId,
          warehouseId: wId,
          productId: pId,
          qty: q,
          value: val,
          reason
        },
        ...prev.companyReturns
      ];

      return {
        ...prev,
        warehouses,
        companies,
        stockBatches: adjustStockBatches(prev.stockBatches, wId, [{ productId: pId, qty: q }], -1),
        warehouseMovements,
        companyReturns
      };
    });

    notify(
      `تم تسجيل مرتجع للشركة المنتجة (${getCompanyName(cId)}) وخصم ${val.toLocaleString()} ج.م من المخزن وحساب الشركة`,
      'success'
    );
  };

  const supplyFromCompanyToWarehouse = ({ companyId, warehouseId, amount, paidAmount, notes }) => {
    const cId = Number(companyId);
    const wId = Number(warehouseId);
    const val = Number(amount);
    const paid = Number(paidAmount || 0);
    const today = new Date().toISOString().split('T')[0];

    setData(prev => {
      const warehouses = prev.warehouses.map(w =>
        w.id === wId ? { ...w, goodsValue: w.goodsValue + val } : w
      );

      const companies = prev.companies.map(c =>
        c.id === cId
          ? {
              ...c,
              totalPurchases: (c.totalPurchases || 0) + val,
              paidToCompany: (c.paidToCompany || 0) + paid
            }
          : c
      );

      const warehouseMovements = [
        {
          id: prev.warehouseMovements.length + 1,
          date: today,
          warehouseId: wId,
          type: 'استلام بضاعة (مشتريات)',
          refNumber: `PUR-${Date.now().toString().slice(-4)}`,
          description: notes || `توريد بضاعة من ${getCompanyName(cId)}`,
          qty: 1,
          value: val
        },
        ...prev.warehouseMovements
      ];

      let cash = { ...prev.cash };
      if (paid > 0) {
        const newBal = prev.cash.balance - paid;
        cash = {
          ...prev.cash,
          balance: newBal,
          transactions: [
            ...prev.cash.transactions,
            {
              id: prev.cash.transactions.length + 1,
              date: today,
              type: 'outgoing',
              category: 'company_payment',
              description: `سداد دفعة لشركة ${getCompanyName(cId)} مقابل توريد بضاعة`,
              amount: paid,
              balance: newBal
            }
          ]
        };
      }

      return { ...prev, warehouses, companies, warehouseMovements, cash };
    });

    notify(`تم استلام بضاعة بقيمة ${val.toLocaleString()} ج.م في (${getWarehouseName(wId)}) وتحديث حساب الشركة!`, 'success');
  };

  // CRUD for Entities (Warehouses, Customers, Reps, Companies, Products, Prices, Users)
  const saveWarehouse = (warehouseData) => {
    if (!canManageWarehouses()) {
      notify('عذراً، تعديل المخازن متاح للمحاسب ومدير النظام فقط', 'error');
      return;
    }
    let blocked = false;
    setData(prev => {
      if (warehouseData.id) {
        return {
          ...prev,
          warehouses: prev.warehouses.map(w =>
            w.id === warehouseData.id
              ? { ...w, ...warehouseData, companyId: w.companyId }
              : w
          )
        };
      }
      const targetCompanyId = Number(warehouseData.companyId);
      if (prev.warehouses.some(w => Number(w.companyId) === targetCompanyId)) {
        blocked = true;
        return prev;
      }
      const newW = {
        id: prev.warehouses.length ? Math.max(...prev.warehouses.map(w => w.id)) + 1 : 1,
        name: warehouseData.name,
        companyId: targetCompanyId,
        openingBalance: Number(warehouseData.openingBalance || 0),
        goodsValue: Number(warehouseData.goodsValue ?? warehouseData.openingBalance ?? 0),
        cash: Number(warehouseData.cash || 0),
        repGoods: Number(warehouseData.repGoods || 0),
        repCash: Number(warehouseData.repCash || 0)
      };
      return { ...prev, warehouses: [...prev.warehouses, newW] };
    });
    if (blocked) {
      notify('لكل شركة منتجة مخزن واحد فقط يتم إنشاؤه تلقائياً مع الشركة', 'info');
    } else {
      notify('تم حفظ بيانات المخزن بنجاح', 'success');
    }
  };

  const deleteWarehouse = (id) => {
    if (!canManageWarehouses()) {
      notify('عذراً، تعديل المخازن متاح للمحاسب ومدير النظام فقط', 'error');
      return;
    }
    setData(prev => ({ ...prev, warehouses: prev.warehouses.filter(w => w.id !== id) }));
    notify('تم حذف المخزن', 'info');
  };

  const saveCustomer = (customerData) => {
    setData(prev => {
      const normalized = {
        ...customerData,
        monthlyLimit: Number(customerData.monthlyLimit || 0),
        annualLimit: Number(customerData.annualLimit || 0),
        currentBalance: Number(customerData.currentBalance || 0),
        repId: customerData.repId ? Number(customerData.repId) : null,
        address: customerData.address || '',
        phone: customerData.phone || ''
      };
      if (normalized.id) {
        return {
          ...prev,
          customers: prev.customers.map(c => c.id === normalized.id ? { ...c, ...normalized } : c)
        };
      }
      const newC = {
        id: prev.customers.length ? Math.max(...prev.customers.map(c => c.id)) + 1 : 1,
        ...normalized
      };
      let customerLedger = prev.customerLedger;
      if (normalized.currentBalance > 0) {
        const nextLedgerId = prev.customerLedger.length
          ? Math.max(...prev.customerLedger.map(l => Number(l.id) || 0)) + 1
          : 1;
        customerLedger = [
          {
            id: nextLedgerId,
            customerId: newC.id,
            date: new Date().toISOString().split('T')[0],
            type: 'رصيد افتتاحي (سابق)',
            refNumber: `OPEN-${newC.id}`,
            debit: normalized.currentBalance,
            credit: 0,
            balanceAfter: normalized.currentBalance,
            notes: 'رصيد مديونية افتتاحي مرحّل عند إنشاء العميل'
          },
          ...prev.customerLedger
        ];
      }
      return { ...prev, customers: [...prev.customers, newC], customerLedger };
    });
    notify('تم حفظ بيانات العميل بنجاح', 'success');
  };

  const deleteCustomer = (id) => {
    setData(prev => ({ ...prev, customers: prev.customers.filter(c => c.id !== id) }));
    notify('تم حذف العميل', 'info');
  };

  const saveRep = (repData) => {
    setData(prev => {
      const normalized = {
        ...repData,
        type: repData.type || 'wholesale',
        phone: repData.phone || '',
        address: repData.address || '',
        creditLimit: Number(repData.creditLimit || 0),
        debtDueDate: repData.debtDueDate || '',
        warehouseId: repData.warehouseId ? Number(repData.warehouseId) : null
      };
      if (normalized.id) {
        return {
          ...prev,
          salesReps: prev.salesReps.map(r => r.id === normalized.id ? { ...r, ...normalized } : r)
        };
      }
      const newR = {
        id: prev.salesReps.length ? Math.max(...prev.salesReps.map(r => r.id)) + 1 : 1,
        ...normalized,
        totalSales: Number(repData.totalSales || 0),
        repGoods: Number(repData.repGoods || 0),
        repCash: Number(repData.repCash || 0),
        custodyItems: Array.isArray(repData.custodyItems) ? repData.custodyItems : []
      };
      return { ...prev, salesReps: [...prev.salesReps, newR] };
    });
    notify('تم حفظ بيانات المندوب بنجاح', 'success');
  };

  const deleteRep = (id) => {
    setData(prev => ({ ...prev, salesReps: prev.salesReps.filter(r => r.id !== id) }));
    notify('تم حذف المندوب', 'info');
  };

  const saveCompany = (companyData) => {
    const isEditing = Boolean(companyData.id);
    setData(prev => {
      if (isEditing) {
        const oldCompany = prev.companies.find(c => c.id === companyData.id);
        return {
          ...prev,
          companies: prev.companies.map(c => c.id === companyData.id ? { ...c, ...companyData } : c),
          warehouses: prev.warehouses.map(w => {
            if (w.companyId !== companyData.id) return w;
            if (oldCompany && w.name === `مخزن ${oldCompany.name}`) {
              return { ...w, name: `مخزن ${companyData.name}` };
            }
            return w;
          })
        };
      }
      const newCompId = prev.companies.length ? Math.max(...prev.companies.map(c => c.id)) + 1 : 1;
      const newComp = {
        id: newCompId,
        name: companyData.name,
        address: companyData.address || '',
        phone: companyData.phone || '',
        totalPurchases: Number(companyData.totalPurchases || 0),
        paidToCompany: Number(companyData.paidToCompany || 0)
      };
      const newWarehouseId = prev.warehouses.length ? Math.max(...prev.warehouses.map(w => w.id)) + 1 : 1;
      const newWarehouse = {
        id: newWarehouseId,
        name: `مخزن ${companyData.name}`,
        companyId: newCompId,
        openingBalance: 0,
        goodsValue: 0,
        cash: 0,
        repGoods: 0,
        repCash: 0
      };
      return {
        ...prev,
        companies: [...prev.companies, newComp],
        warehouses: [...prev.warehouses, newWarehouse]
      };
    });
    notify(
      isEditing
        ? 'تم تحديث بيانات الشركة المنتجة بنجاح'
        : 'تم إضافة الشركة المنتجة وإنشاء مخزنها التابع تلقائياً بنجاح',
      'success'
    );
  };

  const deleteCompany = (id) => {
    setData(prev => ({
      ...prev,
      companies: prev.companies.filter(c => c.id !== id),
      warehouses: prev.warehouses.filter(w => w.companyId !== id)
    }));
    notify('تم حذف الشركة ومخزنها التابع', 'info');
  };

  const canManageProducts = () => {
    const role = currentUser?.role;
    return role === 'admin' || role === 'accountant' || (typeof role === 'string' && role.startsWith('accounting-'));
  };

  const saveProduct = (productData) => {
    if (!canManageProducts()) {
      notify('عذراً، صلاحية إضافة أو تعديل المنتجات مقتصرة على المدير العام والمحاسب فقط', 'error');
      return;
    }
    setData(prev => {
      if (productData.id) {
        return {
          ...prev,
          products: prev.products.map(p => p.id === productData.id ? { ...p, ...productData, companyId: Number(productData.companyId) } : p)
        };
      }
      const newP = {
        id: prev.products.length ? Math.max(...prev.products.map(p => p.id)) + 1 : 1,
        name: productData.name,
        companyId: Number(productData.companyId),
        category: productData.category || 'عام',
        expiry: productData.expiry || '2026-12-31',
        unit: productData.unit || 'كرتونة'
      };
      return { ...prev, products: [...prev.products, newP] };
    });
    notify('تم حفظ بيانات الصنف بنجاح', 'success');
  };

  const deleteProduct = (id) => {
    if (!canManageProducts()) {
      notify('عذراً، صلاحية حذف المنتجات مقتصرة على المدير العام والمحاسب فقط', 'error');
      return;
    }
    setData(prev => ({ ...prev, products: prev.products.filter(p => p.id !== id) }));
    notify('تم حذف الصنف', 'info');
  };

  const savePriceItem = ({ listType, productId, price, expiry }) => {
    if (!canManageProducts()) {
      notify('عذراً، صلاحية تعديل قوائم الأسعار مقتصرة على المدير العام والمحاسب فقط', 'error');
      return;
    }
    const pId = Number(productId);
    const val = Number(price);
    const today = new Date().toISOString().split('T')[0];
    setData(prev => {
      const list = prev.priceLists[listType] || [];
      const existing = list.find(item => item.productId === pId);
      const oldPrice = existing ? Number(existing.price) : null;
      let updatedList;
      if (existing) {
        updatedList = list.map(item =>
          item.productId === pId
            ? { ...item, price: val, expiry: expiry || item.expiry, updatedAt: today }
            : item
        );
      } else {
        updatedList = [
          ...list,
          { id: list.length + 1, productId: pId, price: val, expiry: expiry || '2026-12-31', updatedAt: today }
        ];
      }
      const nextHistId = (prev.priceHistory || []).length + 1;
      const historyEntry = {
        id: nextHistId,
        date: today,
        listType,
        productId: pId,
        oldPrice,
        newPrice: val
      };
      return {
        ...prev,
        priceLists: {
          ...prev.priceLists,
          [listType]: updatedList
        },
        priceHistory: [historyEntry, ...(prev.priceHistory || [])]
      };
    });
    notify(`تم تحديث السعر في قائمة (${listType === 'wholesale' ? 'الجملة' : 'التجزئة'}) من تاريخ اليوم فقط دون المساس بالبضاعة القديمة`, 'success');
  };

  const deletePriceItem = (id, listType) => {
    if (!canManageProducts()) {
      notify('عذراً، صلاحية حذف الأسعار مقتصرة على المدير العام والمحاسب فقط', 'error');
      return;
    }
    setData(prev => ({
      ...prev,
      priceLists: {
        ...prev.priceLists,
        [listType]: prev.priceLists[listType].filter(item => item.id !== id)
      }
    }));
    notify('تم حذف السعر من القائمة', 'info');
  };

  const bulkUpdatePrices = ({ listType, percentage, companyId = null }) => {
    const pct = Number(percentage);
    if (isNaN(pct) || pct === 0) return;
    const today = new Date().toISOString().split('T')[0];
    setData(prev => {
      const targetProductIds = companyId
        ? new Set(prev.products.filter(p => Number(p.companyId) === Number(companyId)).map(p => p.id))
        : null;
      const updated = prev.priceLists[listType].map(item => {
        if (targetProductIds && !targetProductIds.has(item.productId)) return item;
        return {
          ...item,
          price: Math.round(item.price * (1 + pct / 100) * 100) / 100,
          updatedAt: today
        };
      });
      return {
        ...prev,
        priceLists: {
          ...prev.priceLists,
          [listType]: updated
        }
      };
    });
    const scopeLabel = companyId ? ` لشركة (${getCompanyName(companyId)})` : '';
    notify(`تم تحديث أسعار قائمة (${listType === 'wholesale' ? 'الجملة' : 'التجزئة'})${scopeLabel} بنسبة ${pct}% على الجديد فقط`, 'success');
  };

  const saveUser = (userData) => {
    const normalizedRole = userData.role === 'admin' ? 'admin' : 'accountant';
    const normalized = {
      ...userData,
      role: normalizedRole,
      repId: null,
      repType: null,
      phone: userData.phone || '',
      address: userData.address || '',
      status: userData.status || 'active',
      allowedSections: Array.isArray(userData.allowedSections)
        ? [...new Set(userData.allowedSections)]
        : null
    };
    setData(prev => {
      if (normalized.id) {
        return {
          ...prev,
          users: prev.users.map(u => u.id === normalized.id ? { ...u, ...normalized } : u)
        };
      }
      const newU = {
        id: prev.users.length ? Math.max(...prev.users.map(u => u.id)) + 1 : 1,
        username: normalized.username,
        password: normalized.password || '1234',
        name: normalized.name,
        role: normalizedRole,
        repId: normalized.repId,
        repType: normalized.repType,
        phone: normalized.phone,
        address: normalized.address,
        allowedSections: normalized.allowedSections,
        status: normalized.status
      };
      return { ...prev, users: [...prev.users, newU] };
    });
    if (currentUser && normalized.id && currentUser.id === normalized.id) {
      setCurrentUser(prev => ({ ...prev, ...normalized }));
    }
    notify('تم حفظ بيانات المستخدم بنجاح', 'success');
  };

  const deleteUser = (id) => {
    setData(prev => ({ ...prev, users: prev.users.filter(u => u.id !== id) }));
    notify('تم حذف المستخدم', 'info');
  };

  const resetAllData = () => {
    const fresh = createInitialData();
    setData(fresh);
    localStorage.setItem(STORAGE_KEY, JSON.stringify(fresh));
    notify('تم استعادة البيانات الافتراضية للنظام بنجاح', 'info');
  };

  const setCashOpeningBalance = ({ amount, date, notes }) => {
    if (currentUser?.role !== 'admin' && currentUser?.role !== 'accountant') {
      notify('عذراً، تعديل الرصيد الافتتاحي للخزنة متاح للمدير العام والمحاسب فقط', 'error');
      return;
    }
    const newOpening = Math.max(0, Math.round((Number(amount) || 0) * 100) / 100);
    const opDate = date || new Date().toISOString().split('T')[0];
    const desc = (notes || '').trim() || 'رصيد افتتاحي للخزنة الرئيسية';

    let finalBalance = newOpening;
    setData(prev => {
      const existingTx = Array.isArray(prev.cash?.transactions) ? prev.cash.transactions : [];
      const hasOpeningRow = existingTx.some(t => t.category === 'opening');
      let updatedTx;
      if (hasOpeningRow) {
        updatedTx = existingTx.map(t =>
          t.category === 'opening'
            ? { ...t, date: opDate, description: desc, amount: newOpening }
            : { ...t }
        );
      } else if (newOpening > 0) {
        const nextId = existingTx.length ? Math.max(...existingTx.map(t => Number(t.id) || 0)) + 1 : 1;
        updatedTx = [
          {
            id: nextId,
            date: opDate,
            type: 'incoming',
            category: 'opening',
            description: desc,
            amount: newOpening,
            balance: newOpening
          },
          ...existingTx.map(t => ({ ...t }))
        ];
      } else {
        updatedTx = existingTx.map(t => ({ ...t }));
      }

      let running = 0;
      const recalculatedTx = updatedTx.map(t => {
        const amt = Number(t.amount || 0);
        running = t.type === 'incoming' ? running + amt : running - amt;
        running = Math.round(running * 100) / 100;
        return { ...t, balance: running };
      });

      finalBalance = recalculatedTx.length > 0 ? running : newOpening;

      return {
        ...prev,
        cash: {
          ...prev.cash,
          openingBalance: newOpening,
          balance: finalBalance,
          transactions: recalculatedTx
        }
      };
    });

    if (isSupabaseConfigured) {
      syncCashOpeningBalanceToSupabase({ openingBalance: newOpening, balance: finalBalance }).catch((err) => {
        console.error('Failed to sync cash opening balance to Supabase:', err);
      });
    }

    notify('تم تحديث الرصيد الافتتاحي للخزنة بنجاح', 'success');
  };

  const clearAllBusinessData = () => {
    const empty = createEmptyData();
    setData(empty);
    localStorage.setItem(STORAGE_KEY, JSON.stringify(empty));
    notify('تم تفريغ جميع البيانات التجريبية وتصفير الأرصدة بنجاح', 'success');
  };

  return (
    <ERPContext.Provider
      value={{
        data,
        backendMode,
        isLoadingBackend,
        currentUser,
        currentRep,
        activeSection,
        setActiveSection,
        goBack,
        canGoBack,
        selectedCustomerId,
        setSelectedCustomerId,
        selectedWarehouseId,
        setSelectedWarehouseId,
        selectedRepId,
        setSelectedRepId,
        notifications,
        dismissNotification,
        expiryAlerts,
        notify,
        login,
        logout,
        canAccessSection,
        getCompanyName,
        getWarehouseName,
        getRepName,
        getCustomerName,
        getProductName,
        getPaymentMethodLabel,
        createSalesInvoice,
        createReturnInvoice,
        createAccountantReturnInvoice,
        createPaymentInvoice,
        createTransferInvoice,
        createRepCustodyInvoice,
        createPurchaseInvoice,
        dispatchGoodsToRep,
        addWarehouseMovement,
        updateWarehouseMovement,
        addCashOperation,
        addExpense,
        deleteExpense,
        addCompanyReturn,
        supplyFromCompanyToWarehouse,
        saveWarehouse,
        deleteWarehouse,
        saveCustomer,
        deleteCustomer,
        saveRep,
        deleteRep,
        saveCompany,
        deleteCompany,
        saveProduct,
        deleteProduct,
        savePriceItem,
        deletePriceItem,
        bulkUpdatePrices,
        saveUser,
        deleteUser,
        resetAllData,
        setCashOpeningBalance,
        clearAllBusinessData
      }}
    >
      {children}
    </ERPContext.Provider>
  );
}

export function useERP() {
  const ctx = useContext(ERPContext);
  if (!ctx) throw new Error('useERP must be used inside ERPProvider');
  return ctx;
}
