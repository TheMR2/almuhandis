import React, { useState, useMemo } from 'react';
import { useERP } from '../../context/ERPContext';
import SectionCard from '../ui/SectionCard';
import Modal from '../ui/Modal';
import Badge from '../ui/Badge';
import { Plus, Trash2, Printer, Save, RotateCcw, ShoppingBag, Eye, Gift } from 'lucide-react';
import logoImg from '../../assets/logo.svg';

function defaultExpiryDate() {
  const d = new Date();
  d.setMonth(d.getMonth() + 6);
  return d.toISOString().split('T')[0];
}

export default function PurchaseInvoiceSection() {
  const {
    data,
    getCompanyName,
    getWarehouseName,
    createPurchaseInvoice
  } = useERP();

  const todayStr = new Date().toISOString().split('T')[0];
  const initialCompanyId = String(data.companies[0]?.id || '1');

  const [invDate, setInvDate] = useState(todayStr);
  const [invNumber, setInvNumber] = useState('');
  const [companyId, setCompanyId] = useState(initialCompanyId);
  const [notes, setNotes] = useState('');
  const [viewingInvoice, setViewingInvoice] = useState(null);
  const [bonusEnabled, setBonusEnabled] = useState(false);
  const [bonusItems, setBonusItems] = useState([]);
  const [paidAmountInput, setPaidAmountInput] = useState('0');

  const linkedWarehouse = useMemo(
    () => data.warehouses.find(w => Number(w.companyId) === Number(companyId)) || data.warehouses[0],
    [data.warehouses, companyId]
  );

  const companyProducts = useMemo(() => {
    const filtered = data.products.filter(p => Number(p.companyId) === Number(companyId));
    return filtered.length > 0 ? filtered : data.products;
  }, [data.products, companyId]);

  const getDefaultCost = (prodId) => {
    const found = data.priceLists?.wholesale?.find(p => Number(p.productId) === Number(prodId));
    return found ? Number(found.price) : 0;
  };

  const makeRow = (prodId) => {
    const pId = Number(prodId || companyProducts[0]?.id || data.products[0]?.id || 1);
    return {
      productId: pId,
      qty: 10,
      unit: 'كارتون',
      expiryDate: defaultExpiryDate(),
      unitCost: getDefaultCost(pId),
      discount: 0,
      discountType: 'amount'
    };
  };

  const [items, setItems] = useState(() => [makeRow()]);

  const handleCompanyChange = (newCompId) => {
    setCompanyId(newCompId);
    const nextProds = data.products.filter(p => Number(p.companyId) === Number(newCompId));
    const fallbackList = nextProds.length > 0 ? nextProds : data.products;
    const firstProdId = fallbackList[0]?.id || 1;
    setItems([makeRow(firstProdId)]);
  };

  const handleItemChange = (index, field, value) => {
    setItems(prev =>
      prev.map((row, idx) => {
        if (idx !== index) return row;
        if (field === 'productId') {
          const pId = Number(value);
          return { ...row, productId: pId, unitCost: getDefaultCost(pId) };
        }
        return { ...row, [field]: value };
      })
    );
  };

  const addItemRow = () => {
    const firstProd = companyProducts[0]?.id || data.products[0]?.id || 1;
    setItems(prev => [...prev, makeRow(firstProd)]);
  };

  const removeItemRow = (index) => {
    if (items.length <= 1) return;
    setItems(prev => prev.filter((_, i) => i !== index));
  };

  const toggleBonusEnabled = (checked) => {
    setBonusEnabled(checked);
    if (checked && bonusItems.length === 0) {
      const firstProd = companyProducts[0]?.id || data.products[0]?.id || 1;
      setBonusItems([
        {
          productId: firstProd,
          qty: 1,
          unit: 'كارتون',
          expiryDate: defaultExpiryDate(),
          details: ''
        }
      ]);
    }
  };

  const handleBonusItemChange = (index, field, val) => {
    setBonusItems(prev =>
      prev.map((item, idx) => {
        if (idx !== index) return item;
        if (field === 'productId') {
          return { ...item, productId: Number(val) };
        }
        return { ...item, [field]: val };
      })
    );
  };

  const addBonusItemRow = () => {
    const firstProd = companyProducts[0]?.id || data.products[0]?.id || 1;
    setBonusItems(prev => [
      ...prev,
      {
        productId: firstProd,
        qty: 1,
        unit: 'كارتون',
        expiryDate: defaultExpiryDate(),
        details: ''
      }
    ]);
  };

  const removeBonusItemRow = (index) => {
    setBonusItems(prev => {
      const next = prev.filter((_, i) => i !== index);
      if (next.length === 0) setBonusEnabled(false);
      return next;
    });
  };

  const calculatedItems = items.map(row => {
    const qty = Number(row.qty) || 0;
    const unitCost = Number(row.unitCost) || 0;
    const disc = Number(row.discount) || 0;
    const total = Math.round(qty * unitCost * 100) / 100;
    const discountValue = row.discountType === 'percent' ? total * (disc / 100) : disc;
    const net = Math.max(0, Math.round((total - discountValue) * 100) / 100);
    const prod = data.products.find(p => Number(p.id) === Number(row.productId));
    return {
      ...row,
      productName: prod ? prod.name : 'صنف',
      qty,
      unit: row.unit || 'كارتون',
      unitCost,
      total,
      discountValue: Math.round(discountValue * 100) / 100,
      net
    };
  });

  const calculatedBonusItems = bonusEnabled
    ? bonusItems.map(item => {
        const qty = Number(item.qty) || 0;
        const prod = data.products.find(p => Number(p.id) === Number(item.productId));
        return {
          ...item,
          productId: Number(item.productId),
          productName: prod ? prod.name : 'صنف',
          qty,
          unit: item.unit || 'كارتون',
          expiryDate: item.expiryDate || defaultExpiryDate(),
          details: item.details || '',
          unitCost: 0,
          total: 0,
          isBonus: true
        };
      })
    : [];

  const totalQty = calculatedItems.reduce((s, i) => s + i.qty, 0);
  const bonusTotalQty = calculatedBonusItems.reduce((s, i) => s + i.qty, 0);
  const subtotal = Math.round(calculatedItems.reduce((s, i) => s + i.total, 0) * 100) / 100;
  const totalDiscount = Math.round(calculatedItems.reduce((s, i) => s + i.discountValue, 0) * 100) / 100;
  const grandTotal = Math.max(0, Math.round((subtotal - totalDiscount) * 100) / 100);
  const paidVal = Math.min(grandTotal, Math.max(0, Math.round((Number(paidAmountInput) || 0) * 100) / 100));
  const remainingVal = Math.max(0, Math.round((grandTotal - paidVal) * 100) / 100);

  const resetForm = () => {
    setInvNumber('');
    setNotes('');
    setBonusEnabled(false);
    setBonusItems([]);
    setPaidAmountInput('0');
    const firstProd = companyProducts[0]?.id || data.products[0]?.id || 1;
    setItems([makeRow(firstProd)]);
  };

  const handleSave = () => {
    if (!companyId || !linkedWarehouse) {
      alert('يرجى اختيار الشركة المنتجة والمخزن التابع لها');
      return;
    }
    if (calculatedItems.some(i => i.qty <= 0 || i.unitCost <= 0 || !i.expiryDate)) {
      alert('يرجى إدخال الكمية وتاريخ الصلاحية وسعر التكلفة لجميع الأصناف');
      return;
    }
    const validBonusItems = calculatedBonusItems.filter(b => b.qty > 0);
    const bonusesSummary = validBonusItems
      .map(b => `${b.qty} ${b.unit} ${b.productName}`)
      .join('، ');

    createPurchaseInvoice({
      number: invNumber.trim() || undefined,
      date: invDate,
      companyId: Number(companyId),
      warehouseId: linkedWarehouse.id,
      items: calculatedItems,
      subtotal,
      totalDiscount,
      bonuses: bonusesSummary,
      bonusItems: validBonusItems,
      paidAmount: paidVal,
      remainingAmount: remainingVal,
      total: grandTotal,
      notes: notes.trim()
    });
    resetForm();
  };

  const purchaseInvoices = data.invoices.filter(inv => inv.type === 'purchase');

  return (
    <div className="space-y-6 animate-fadeIn">
      <div className="bg-white rounded-2xl p-4 sm:p-6 md:p-8 shadow-sm border border-slate-200 max-w-6xl mx-auto">
        <div className="text-center border-b-2 border-[#065f46] pb-4 mb-6">
          <img
            src={logoImg}
            alt="شعار شركة المهندس"
            className="w-16 h-16 sm:w-20 sm:h-20 rounded-full object-cover mx-auto mb-2 shadow-sm ring-2 ring-emerald-100"
          />
          <div className="inline-flex items-center gap-2 text-[#065f46] mb-1">
            <ShoppingBag className="w-5 h-5 sm:w-6 sm:h-6 shrink-0" />
            <h2 className="text-lg sm:text-2xl font-extrabold">
              شركة المهندس
            </h2>
          </div>
          <p className="text-sm font-bold text-emerald-800 mt-1">
            فاتورة مشتريات — توريد بضاعة جديدة للمخزن
          </p>

          <div className="flex flex-wrap items-center justify-center gap-2.5 sm:gap-4 mt-3 text-xs">
            <div className="flex items-center gap-1.5">
              <span className="font-bold text-slate-700">التاريخ:</span>
              <input
                type="date"
                value={invDate}
                onChange={(e) => setInvDate(e.target.value)}
                className="p-1.5 border border-slate-300 rounded-lg"
              />
            </div>
            <div className="flex items-center gap-1.5">
              <span className="font-bold text-slate-700">رقم فاتورة المشتريات:</span>
              <input
                type="text"
                value={invNumber}
                onChange={(e) => setInvNumber(e.target.value)}
                placeholder={`تلقائي (PUR-${500 + data.invoices.length + 1})`}
                className="w-44 max-w-full p-1.5 border border-slate-300 rounded-lg font-mono"
              />
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mb-6 bg-emerald-50/50 p-4 rounded-2xl border border-emerald-200">
          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1">الشركة المنتجة (المورّد):</label>
            <select
              value={companyId}
              onChange={(e) => handleCompanyChange(e.target.value)}
              className="w-full p-2.5 border border-slate-300 rounded-xl text-sm font-bold bg-white"
            >
              {data.companies.map(c => (
                <option key={c.id} value={c.id}>{c.name}</option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1">المخزن المستلم (تلقائي حسب الشركة):</label>
            <div className="w-full p-2.5 border border-emerald-200 rounded-xl text-sm font-extrabold bg-white text-[#065f46] flex items-center justify-between gap-2">
              <span>{linkedWarehouse ? linkedWarehouse.name : 'غير محدد'}</span>
              {linkedWarehouse && (
                <span className="text-[11px] font-bold text-blue-700 bg-blue-50 px-2 py-0.5 rounded-lg">
                  الرصيد الحالي: {Number(linkedWarehouse.goodsValue || 0).toLocaleString()} ج.م
                </span>
              )}
            </div>
          </div>
        </div>

        <div className="overflow-x-auto mb-4">
          <table className="w-full text-right border-collapse">
            <thead className="bg-slate-100 text-xs font-bold text-slate-700 border-b border-slate-200">
              <tr>
                <th className="p-2.5">#</th>
                <th className="p-2.5 min-w-44">الصنف</th>
                <th className="p-2.5 w-44">الكمية والوحدة</th>
                <th className="p-2.5 w-36">تاريخ الصلاحية</th>
                <th className="p-2.5 w-28">تكلفة الوحدة (ج.م)</th>
                <th className="p-2.5 w-24">الإجمالي</th>
                <th className="p-2.5 w-36">الخصم</th>
                <th className="p-2.5 w-24">الصافي</th>
                <th className="p-2.5 w-14 no-print">حذف</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {calculatedItems.map((row, idx) => (
                <tr key={idx} className="hover:bg-slate-50">
                  <td className="p-2.5 font-bold text-slate-500">{idx + 1}</td>
                  <td className="p-2.5">
                    <select
                      value={row.productId}
                      onChange={(e) => handleItemChange(idx, 'productId', e.target.value)}
                      className="w-full p-2 border border-slate-300 rounded-lg text-xs font-bold"
                    >
                      {companyProducts.map(p => (
                        <option key={p.id} value={p.id}>{p.name}</option>
                      ))}
                    </select>
                  </td>
                  <td className="p-2.5">
                    <div className="flex items-center gap-1">
                      <input
                        type="number"
                        min="1"
                        value={row.qty}
                        onChange={(e) => handleItemChange(idx, 'qty', e.target.value)}
                        className="w-18 p-2 border border-slate-300 rounded-lg text-xs font-bold text-center"
                      />
                      <select
                        value={row.unit || 'كارتون'}
                        onChange={(e) => handleItemChange(idx, 'unit', e.target.value)}
                        className="p-2 border border-slate-300 rounded-lg text-xs font-bold bg-slate-50"
                      >
                        <option value="كارتون">كارتون</option>
                        <option value="حبة">حبة</option>
                      </select>
                    </div>
                  </td>
                  <td className="p-2.5">
                    <input
                      type="date"
                      value={row.expiryDate}
                      onChange={(e) => handleItemChange(idx, 'expiryDate', e.target.value)}
                      className="w-full p-2 border border-slate-300 rounded-lg text-xs font-mono"
                    />
                  </td>
                  <td className="p-2.5">
                    <input
                      type="number"
                      min="1"
                      step="any"
                      value={row.unitCost}
                      onChange={(e) => handleItemChange(idx, 'unitCost', e.target.value)}
                      className="w-full p-2 border border-slate-300 rounded-lg text-xs font-bold text-center"
                    />
                  </td>
                  <td className="p-2.5 font-semibold text-slate-700">
                    {row.total.toLocaleString()}
                  </td>
                  <td className="p-2.5">
                    <div className="flex items-center gap-1">
                      <input
                        type="number"
                        min="0"
                        step="any"
                        value={row.discount}
                        onChange={(e) => handleItemChange(idx, 'discount', e.target.value)}
                        className="w-16 p-2 border border-slate-300 rounded-lg text-xs"
                      />
                      <select
                        value={row.discountType}
                        onChange={(e) => handleItemChange(idx, 'discountType', e.target.value)}
                        className="p-2 border border-slate-300 rounded-lg text-xs font-bold bg-slate-50"
                      >
                        <option value="amount">ج.م</option>
                        <option value="percent">%</option>
                      </select>
                    </div>
                  </td>
                  <td className="p-2.5 font-extrabold text-[#065f46]">
                    {row.net.toLocaleString()} ج.م
                  </td>
                  <td className="p-2.5 no-print">
                    <button
                      type="button"
                      onClick={() => removeItemRow(idx)}
                      className="p-1.5 bg-rose-50 hover:bg-rose-100 text-rose-600 rounded-lg cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="flex flex-wrap items-center gap-3 mb-6 no-print">
          <button
            type="button"
            onClick={addItemRow}
            className="px-4 py-2 bg-slate-700 hover:bg-slate-800 text-white text-xs font-bold rounded-xl inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>إضافة صنف لفاتورة المشتريات</span>
          </button>

          <label className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl border border-emerald-300 bg-emerald-50 text-xs font-bold text-emerald-900 cursor-pointer">
            <input
              type="checkbox"
              checked={bonusEnabled}
              onChange={(e) => toggleBonusEnabled(e.target.checked)}
              className="rounded text-emerald-700"
            />
            <Gift className="w-4 h-4 text-emerald-700" />
            <span>إضافة هدايا ومنح مجانية من الشركة المنتجة (بسعر 0 ج.م)</span>
          </label>
        </div>

        {bonusEnabled && (
          <div className="mb-6 rounded-2xl border-2 border-emerald-200 bg-emerald-50/40 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
              <div className="flex items-center gap-2">
                <Gift className="w-4 h-4 text-emerald-700" />
                <h3 className="text-sm font-extrabold text-emerald-900">
                  هدايا ومنح مجانية من الشركة المنتجة (تُضاف للمخزن بتكلفة 0 ج.م)
                </h3>
              </div>
              <button
                type="button"
                onClick={addBonusItemRow}
                className="no-print px-3 py-1.5 bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold rounded-xl inline-flex items-center gap-1 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>إضافة صنف منحة</span>
              </button>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-right border-collapse bg-white rounded-xl overflow-hidden">
                <thead className="bg-emerald-100/80 text-xs font-bold text-emerald-950 border-b border-emerald-200">
                  <tr>
                    <th className="p-2.5">#</th>
                    <th className="p-2.5 min-w-44">صنف المنحة / الهدية</th>
                    <th className="p-2.5 min-w-32">ملاحظة</th>
                    <th className="p-2.5 w-44">الكمية والوحدة</th>
                    <th className="p-2.5 w-36">تاريخ الصلاحية</th>
                    <th className="p-2.5 w-24">التكلفة</th>
                    <th className="p-2.5 w-14 no-print">حذف</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-emerald-100 text-sm">
                  {calculatedBonusItems.map((row, idx) => (
                    <tr key={idx} className="hover:bg-emerald-50/40">
                      <td className="p-2.5 font-bold text-emerald-700">{idx + 1}</td>
                      <td className="p-2.5">
                        <select
                          value={row.productId}
                          onChange={(e) => handleBonusItemChange(idx, 'productId', e.target.value)}
                          className="w-full p-2 border border-emerald-300 rounded-lg text-xs font-bold bg-white"
                        >
                          {companyProducts.map(p => (
                            <option key={p.id} value={p.id}>{p.name}</option>
                          ))}
                        </select>
                      </td>
                      <td className="p-2.5">
                        <input
                          type="text"
                          value={row.details || ''}
                          onChange={(e) => handleBonusItemChange(idx, 'details', e.target.value)}
                          placeholder="بونص / منحة..."
                          className="w-full p-2 border border-emerald-200 rounded-lg text-xs"
                        />
                      </td>
                      <td className="p-2.5">
                        <div className="flex items-center gap-1">
                          <input
                            type="number"
                            min="1"
                            value={row.qty}
                            onChange={(e) => handleBonusItemChange(idx, 'qty', e.target.value)}
                            className="w-18 p-2 border border-emerald-300 rounded-lg text-xs font-bold text-center"
                          />
                          <select
                            value={row.unit || 'كارتون'}
                            onChange={(e) => handleBonusItemChange(idx, 'unit', e.target.value)}
                            className="p-2 border border-emerald-300 rounded-lg text-xs font-bold bg-emerald-50"
                          >
                            <option value="كارتون">كارتون</option>
                            <option value="حبة">حبة</option>
                          </select>
                        </div>
                      </td>
                      <td className="p-2.5">
                        <input
                          type="date"
                          value={row.expiryDate}
                          onChange={(e) => handleBonusItemChange(idx, 'expiryDate', e.target.value)}
                          className="w-full p-2 border border-emerald-200 rounded-lg text-xs font-mono"
                        />
                      </td>
                      <td className="p-2.5">
                        <span className="inline-block px-2.5 py-1 rounded-lg bg-emerald-100 text-emerald-800 text-xs font-extrabold">
                          0 ج.م (مجانية)
                        </span>
                      </td>
                      <td className="p-2.5 no-print">
                        <button
                          type="button"
                          onClick={() => removeBonusItemRow(idx)}
                          className="p-1.5 bg-rose-50 hover:bg-rose-100 text-rose-600 rounded-lg cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        <div className="grid grid-cols-1 md:grid-cols-2 gap-6 pt-4 border-t border-slate-200">
          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1">ملاحظات التوريد:</label>
            <textarea
              rows="4"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="رقم بوليصة الشحن أو ملاحظات الاستلام..."
              className="w-full p-2.5 border border-slate-300 rounded-xl text-xs"
            />
          </div>
          <div className="bg-emerald-50 p-4 rounded-2xl border border-emerald-200 flex flex-col justify-center space-y-2 text-sm">
            <div className="flex justify-between text-slate-700 text-xs">
              <span>الشركة المنتجة:</span>
              <span className="font-bold">{getCompanyName(companyId)}</span>
            </div>
            <div className="flex justify-between text-slate-700 text-xs">
              <span>إجمالي الكمية:</span>
              <span className="font-bold">
                {totalQty.toLocaleString()} وحدة
                {bonusTotalQty > 0 ? ` (+ ${bonusTotalQty.toLocaleString()} هدية)` : ''}
              </span>
            </div>
            <div className="flex justify-between text-slate-600 text-xs">
              <span>المجموع الفرعي:</span>
              <span className="font-bold">{subtotal.toLocaleString()} ج.م</span>
            </div>
            <div className="flex justify-between text-rose-600 text-xs">
              <span>إجمالي الخصم:</span>
              <span className="font-bold">- {totalDiscount.toLocaleString()} ج.م</span>
            </div>
            {bonusEnabled && bonusTotalQty > 0 && (
              <div className="flex justify-between text-emerald-700 text-xs">
                <span>الهدايا والمنح ({bonusTotalQty} وحدة):</span>
                <span className="font-bold">0 ج.م (مجانية)</span>
              </div>
            )}
            <div className="flex justify-between text-lg font-extrabold text-emerald-900 pt-2 border-t border-emerald-200">
              <span>إجمالي تكلفة الفاتورة (الصافي):</span>
              <span>{grandTotal.toLocaleString()} ج.م</span>
            </div>
            <div className="pt-2 border-t border-emerald-200 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="text-xs font-extrabold text-emerald-950">المبلغ المدفوع (ما تم دفعه):</label>
                <div className="flex items-center gap-1.5 no-print">
                  <button
                    type="button"
                    onClick={() => setPaidAmountInput(String(grandTotal))}
                    className="px-2 py-1 bg-emerald-200 hover:bg-emerald-300 text-emerald-950 rounded-lg text-[11px] font-bold cursor-pointer"
                  >
                    دفع كامل
                  </button>
                  <button
                    type="button"
                    onClick={() => setPaidAmountInput('0')}
                    className="px-2 py-1 bg-white hover:bg-slate-100 text-slate-700 border border-slate-200 rounded-lg text-[11px] font-bold cursor-pointer"
                  >
                    صفر (آجل)
                  </button>
                </div>
              </div>
              <input
                type="number"
                min="0"
                max={grandTotal}
                step="any"
                value={paidAmountInput}
                onChange={(e) => setPaidAmountInput(e.target.value)}
                className="w-full p-2.5 border-2 border-emerald-400 rounded-xl text-sm font-extrabold bg-white text-emerald-950"
                placeholder="0.00"
              />
              <div className="flex justify-between text-base font-extrabold pt-1">
                <span className="text-slate-700">المتبقي للشركة:</span>
                <span className={remainingVal > 0 ? 'text-rose-700' : 'text-emerald-700'}>
                  {remainingVal.toLocaleString()} ج.م
                </span>
              </div>
            </div>
          </div>
        </div>

        <div className="no-print mt-6 flex flex-wrap items-center justify-center gap-3">
          <button
            type="button"
            onClick={handleSave}
            className="w-full sm:w-auto justify-center px-6 py-3 bg-[#065f46] hover:bg-[#047857] text-white font-bold rounded-xl shadow flex items-center gap-2 cursor-pointer"
          >
            <Save className="w-4 h-4" />
            <span>حفظ فاتورة المشتريات وتوريد للمخزن</span>
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className="w-full sm:w-auto justify-center px-5 py-3 bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded-xl flex items-center gap-2 cursor-pointer"
          >
            <Printer className="w-4 h-4" />
            <span>طباعة الفاتورة</span>
          </button>
          <button
            type="button"
            onClick={resetForm}
            className="w-full sm:w-auto justify-center px-5 py-3 bg-slate-200 hover:bg-slate-300 text-slate-800 font-bold rounded-xl flex items-center gap-2 cursor-pointer"
          >
            <RotateCcw className="w-4 h-4" />
            <span>إعادة تعيين</span>
          </button>
        </div>
      </div>

      <div className="max-w-6xl mx-auto">
        <SectionCard
          title={`سجل فواتير المشتريات (${purchaseInvoices.length})`}
          subtitle="جميع فواتير التوريد المسجلة من الشركات المنتجة إلى المخازن"
          icon={ShoppingBag}
        >
          <div className="overflow-x-auto">
            <table className="w-full text-right border-collapse">
              <thead className="bg-slate-100 text-xs font-bold text-slate-700">
                <tr>
                  <th className="p-3">رقم الفاتورة</th>
                  <th className="p-3">التاريخ</th>
                  <th className="p-3">الشركة المنتجة</th>
                  <th className="p-3">المخزن المستلم</th>
                  <th className="p-3">عدد الأصناف</th>
                  <th className="p-3">التكلفة الإجمالية</th>
                  <th className="p-3">المبلغ المدفوع</th>
                  <th className="p-3">المتبقي</th>
                  <th className="p-3">التفاصيل</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {purchaseInvoices.length === 0 ? (
                  <tr>
                    <td colSpan="9" className="p-6 text-center text-slate-400">
                      لا توجد فواتير مشتريات مسجلة بعد
                    </td>
                  </tr>
                ) : (
                  purchaseInvoices.map(inv => {
                    const invTotal = Number(inv.total || 0);
                    const invPaid = Number(inv.paidAmount || 0);
                    const invRem = inv.remainingAmount != null ? Number(inv.remainingAmount) : Math.max(0, invTotal - invPaid);
                    return (
                      <tr key={inv.id} className="hover:bg-slate-50">
                        <td className="p-3 font-mono text-xs font-bold text-emerald-800">{inv.number}</td>
                        <td className="p-3 font-mono text-xs">{inv.date}</td>
                        <td className="p-3 font-bold text-slate-800">
                          {inv.companyName || getCompanyName(inv.companyId)}
                        </td>
                        <td className="p-3 text-xs text-slate-600">
                          {inv.warehouseName || getWarehouseName(inv.warehouseId)}
                        </td>
                        <td className="p-3">
                          <Badge variant="info">{(inv.items || []).length} صنف</Badge>
                        </td>
                        <td className="p-3 font-extrabold text-[#065f46]">
                          {invTotal.toLocaleString()} ج.م
                        </td>
                        <td className="p-3 font-bold text-emerald-700">
                          {invPaid.toLocaleString()} ج.م
                        </td>
                        <td className="p-3 font-extrabold text-rose-700">
                          {invRem.toLocaleString()} ج.م
                        </td>
                        <td className="p-3">
                          <button
                            type="button"
                            onClick={() => setViewingInvoice(inv)}
                            className="px-2.5 py-1 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 rounded-lg text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
                          >
                            <Eye className="w-3.5 h-3.5" />
                            <span>عرض</span>
                          </button>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </SectionCard>
      </div>

      <Modal
        isOpen={Boolean(viewingInvoice)}
        onClose={() => setViewingInvoice(null)}
        title={`تفاصيل فاتورة المشتريات ${viewingInvoice?.number || ''}`}
        maxWidth="max-w-2xl"
      >
        {viewingInvoice && (
          <div className="space-y-4">
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 bg-slate-50 p-3 rounded-xl border border-slate-200 text-xs">
              <div><span className="text-slate-500 font-semibold">الشركة:</span> <strong>{viewingInvoice.companyName || getCompanyName(viewingInvoice.companyId)}</strong></div>
              <div><span className="text-slate-500 font-semibold">التاريخ:</span> <strong className="font-mono">{viewingInvoice.date}</strong></div>
              <div><span className="text-slate-500 font-semibold">المخزن:</span> <strong>{viewingInvoice.warehouseName || getWarehouseName(viewingInvoice.warehouseId)}</strong></div>
              <div><span className="text-slate-500 font-semibold">الإجمالي:</span> <strong className="text-[#065f46]">{Number(viewingInvoice.total || 0).toLocaleString()} ج.م</strong></div>
              <div><span className="text-slate-500 font-semibold">الخصم:</span> <strong className="text-rose-700">{Number(viewingInvoice.totalDiscount || 0).toLocaleString()} ج.م</strong></div>
              <div><span className="text-slate-500 font-semibold">المدفوع:</span> <strong className="text-emerald-700">{Number(viewingInvoice.paidAmount || 0).toLocaleString()} ج.م</strong></div>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-right border-collapse text-xs">
                <thead className="bg-slate-100 font-bold text-slate-700">
                  <tr>
                    <th className="p-2.5">الصنف</th>
                    <th className="p-2.5">الكمية</th>
                    <th className="p-2.5">تاريخ الصلاحية</th>
                    <th className="p-2.5">تكلفة الوحدة</th>
                    <th className="p-2.5">الخصم</th>
                    <th className="p-2.5">الصافي</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {(viewingInvoice.items || []).map((it, idx) => (
                    <tr key={idx}>
                      <td className="p-2.5 font-bold text-slate-800">{it.productName}</td>
                      <td className="p-2.5 font-bold">{it.qty} {it.unit || 'كارتون'}</td>
                      <td className="p-2.5 font-mono">{it.expiryDate || '-'}</td>
                      <td className="p-2.5">{Number(it.unitCost || 0).toLocaleString()} ج.م</td>
                      <td className="p-2.5 text-rose-700">{Number(it.discountValue || 0).toLocaleString()} ج.م</td>
                      <td className="p-2.5 font-extrabold text-[#065f46]">{Number(it.net ?? it.total ?? 0).toLocaleString()} ج.م</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {Array.isArray(viewingInvoice.bonusItems) && viewingInvoice.bonusItems.length > 0 && (
              <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-3 text-xs">
                <div className="font-extrabold text-emerald-900 mb-1.5">الهدايا والمنح المجانية:</div>
                <ul className="list-disc list-inside space-y-0.5 text-emerald-800 font-semibold">
                  {viewingInvoice.bonusItems.map((b, i) => (
                    <li key={i}>{b.productName} — {b.qty} {b.unit || 'كارتون'} (مجانية)</li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        )}
      </Modal>
    </div>
  );
}
