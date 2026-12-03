import React, { useState } from 'react';
import { useERP } from '../../context/ERPContext';
import StatCard from '../ui/StatCard';
import SectionCard from '../ui/SectionCard';
import Badge from '../ui/Badge';
import Modal from '../ui/Modal';

export default function RepReportSection() {
  const {
    data,
    setActiveSection,
    selectedRepId,
    setSelectedRepId,
    setSelectedCustomerId,
    getCustomerName
  } = useERP();

  const [selectedInvoice, setSelectedInvoice] = useState(null);

  const rep = data.salesReps.find(r => r.id === Number(selectedRepId)) || data.salesReps[0];
  const repCustomers = data.customers.filter(c => c.repId === rep?.id);
  const totalRepDebt = repCustomers.reduce((s, c) => s + Number(c.currentBalance || 0), 0);
  const repSalesInvoices = data.invoices.filter(
    inv => inv.type === 'sales' && Number(inv.repId) === Number(rep?.id)
  );
  const repCreditInvoices = repSalesInvoices.filter(inv => inv.paymentType === 'credit');
  const exceededCreditLimit =
    rep && Number(rep.creditLimit || 0) > 0 && Number(rep.repGoods || 0) > Number(rep.creditLimit || 0);

  // Build chronological detailed statement for the sales rep himself
  const rawRepMovements = rep
    ? data.invoices
        .filter(inv => Number(inv.repId) === Number(rep.id))
        .map((inv) => {
          if (inv.type === 'custody') {
            return {
              id: inv.id,
              date: inv.date || '',
              number: inv.number,
              invoice: inv,
              kind: 'فاتورة عهدة بضاعة',
              variant: 'warning',
              description: inv.warehouseName || inv.notes || 'استلام عهدة بضاعة',
              debit: Number(inv.total || 0),
              credit: 0
            };
          }
          if (inv.type === 'transfer') {
            return {
              id: inv.id,
              date: inv.date || '',
              number: inv.number,
              invoice: inv,
              kind: 'توريد نقدية للخزنة',
              variant: 'success',
              description: inv.notes || 'توريد نقدي للخزنة الرئيسية',
              debit: 0,
              credit: Number(inv.total || 0)
            };
          }
          if (inv.type === 'return' && inv.returnDirection === 'rep_to_warehouse') {
            return {
              id: inv.id,
              date: inv.date || '',
              number: inv.number,
              invoice: inv,
              kind: 'مرتجع بضاعة للمخزن',
              variant: 'info',
              description: inv.returnReason || 'رد عهدة للمخزن',
              debit: 0,
              credit: Number(inv.total || 0)
            };
          }
          if (inv.type === 'sales') {
            const paidVal = inv.paidAmount != null
              ? Number(inv.paidAmount)
              : (inv.paymentStatus === 'paid' ? Number(inv.total || 0) : 0);
            const settledDirectly = paidVal > 0 && inv.cashDestination !== 'rep_cash';
            return {
              id: inv.id,
              date: inv.date || '',
              number: inv.number,
              invoice: inv,
              kind: settledDirectly
                ? 'مبيعات مسددة للخزنة'
                : inv.paymentStatus === 'paid'
                ? 'مبيعات كاش (عهدة نقدية)'
                : 'مبيعات آجل على العميل',
              variant: settledDirectly ? 'success' : 'info',
              description: `العميل: ${inv.customerName || getCustomerName(inv.customerId)} — قيمة الفاتورة ${Number(inv.total || 0).toLocaleString()} ج.م`,
              debit: 0,
              credit: settledDirectly ? paidVal : 0
            };
          }
          return null;
        })
        .filter(Boolean)
        .sort((a, b) => {
          const dateCmp = (a.date || '').localeCompare(b.date || '');
          if (dateCmp !== 0) return dateCmp;
          return Number(a.id || 0) - Number(b.id || 0);
        })
    : [];

  let runningRepBalance = 0;
  const repStatementRows = rawRepMovements.map((row) => {
    const balanceBefore = runningRepBalance;
    const balanceAfter = Math.max(0, Math.round((balanceBefore + row.debit - row.credit) * 100) / 100);
    runningRepBalance = balanceAfter;
    return { ...row, balanceBefore, balanceAfter };
  });

  const repTotalDebit = repStatementRows.reduce((s, r) => s + r.debit, 0);
  const repTotalCredit = repStatementRows.reduce((s, r) => s + r.credit, 0);
  const repFinalRemaining = repStatementRows.length > 0
    ? repStatementRows[repStatementRows.length - 1].balanceAfter
    : Number(rep?.repGoods || 0) + Number(rep?.repCash || 0);

  // Compute totals per rep customer from customerLedger
  const repCustomerRows = repCustomers.map((c) => {
    const custLedger = data.customerLedger.filter(l => l.customerId === c.id);
    const invoicesTotal = custLedger.reduce((s, l) => s + Number(l.debit || 0), 0);
    const paidTotal = custLedger.reduce((s, l) => s + Number(l.credit || 0), 0);
    const remainingTotal = Number(c.currentBalance || 0);
    return {
      ...c,
      invoicesTotal,
      paidTotal,
      remainingTotal
    };
  });

  const sumCustInvoices = repCustomerRows.reduce((s, c) => s + c.invoicesTotal, 0);
  const sumCustPaid = repCustomerRows.reduce((s, c) => s + c.paidTotal, 0);
  const sumCustRemaining = repCustomerRows.reduce((s, c) => s + c.remainingTotal, 0);

  return (
    <div className="space-y-6 animate-fadeIn">
      <SectionCard
        title="📊 تقرير مندوب ومديونية عملائه"
        subtitle="كشف حساب المندوب التفصيلي ومتابعة عهدته ومبيعاته ومديونيات عملائه"
        actions={
          <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
            <label className="text-xs font-bold text-slate-700">اختر المندوب:</label>
            <select
              value={rep?.id || ''}
              onChange={(e) => setSelectedRepId(Number(e.target.value))}
              className="w-full sm:w-auto max-w-full p-2.5 border border-slate-300 rounded-xl text-sm font-bold bg-slate-50"
            >
              {data.salesReps.map(r => (
                <option key={r.id} value={r.id}>{r.name}</option>
              ))}
            </select>
          </div>
        }
      >
        {!rep ? (
          <div className="p-8 text-center text-sm text-slate-400 font-bold">
            لا يوجد مناديب مبيعات مسجلون حالياً
          </div>
        ) : (
          <>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
              <StatCard
                color="orange"
                label="عهدة البضاعة"
                value={`${Number(rep.repGoods || 0).toLocaleString()} ج.م`}
                subtitle={`الحد الائتماني: ${Number(rep.creditLimit || 0).toLocaleString()} ج.م`}
              />
              <StatCard
                color="blue"
                label="إجمالي مبيعات المندوب"
                value={`${Number(rep.totalSales || 0).toLocaleString()} ج.م`}
                subtitle={`عدد فواتير المبيعات: ${repSalesInvoices.length}`}
              />
              <StatCard
                color="purple"
                label="تاريخ التسوية / الاستحقاق"
                value={rep.debtDueDate || 'غير محدد'}
                subtitle={`فواتير آجلة مسجلة: ${repCreditInvoices.length}`}
              />
              <StatCard
                color="green"
                label="عدد العملاء النشطين"
                value={`${repCustomers.length} عميل`}
                subtitle={`إجمالي المديونيات: ${totalRepDebt.toLocaleString()} ج.م`}
              />
            </div>

            {exceededCreditLimit && (
              <div className="mb-4 bg-amber-50 border border-amber-300 text-amber-950 rounded-2xl p-3 text-xs font-bold">
                ⚠️ تنبيه عهدة: قيمة البضاعة في عهدة المندوب ({Number(rep.repGoods || 0).toLocaleString()} ج.م) تجاوزت الحد الائتماني المحدد ({Number(rep.creditLimit || 0).toLocaleString()} ج.م).
              </div>
            )}

            <div className="mb-6 bg-slate-50 border border-slate-200 rounded-2xl p-3.5 grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
              <div>
                <span className="text-slate-500 block">عهدة البضاعة الحالية:</span>
                <strong className="text-sm text-amber-800">{Number(rep.repGoods || 0).toLocaleString()} ج.م</strong>
              </div>
              <div>
                <span className="text-slate-500 block">النقدية في عهدة المندوب:</span>
                <strong className="text-sm text-emerald-700">{Number(rep.repCash || 0).toLocaleString()} ج.م</strong>
              </div>
              <div>
                <span className="text-slate-500 block">مديونيات عند عملاء المندوب:</span>
                <strong className="text-sm text-rose-700">{totalRepDebt.toLocaleString()} ج.م</strong>
              </div>
            </div>

            <h3 className="text-base font-extrabold text-[#065f46] mb-3">
              كشف حساب المندوب التفصيلي ({rep.name})
            </h3>
            <div className="overflow-x-auto mb-8">
              <table className="w-full text-right border-collapse">
                <thead className="bg-slate-100 text-xs font-bold text-slate-700">
                  <tr>
                    <th className="p-3">التاريخ</th>
                    <th className="p-3">رقم الفاتورة / المرجع</th>
                    <th className="p-3">نوع الحركة / البيان</th>
                    <th className="p-3">الرصيد قبل الحركة</th>
                    <th className="p-3">قيمة الفاتورة / العهدة</th>
                    <th className="p-3">المبلغ المسدد / المورد</th>
                    <th className="p-3">المتبقي عليه</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-sm">
                  {repStatementRows.length === 0 ? (
                    <tr>
                      <td colSpan="7" className="p-6 text-center text-slate-400">
                        لا توجد حركات عهدة أو توريدات مسجلة لهذا المندوب بعد
                      </td>
                    </tr>
                  ) : (
                    repStatementRows.map((row) => (
                      <tr key={`${row.number}-${row.id}`} className="hover:bg-slate-50">
                        <td className="p-3 font-mono text-xs">{row.date}</td>
                        <td className="p-3 font-mono text-xs font-bold text-emerald-700">
                          <button
                            type="button"
                            onClick={() => setSelectedInvoice(row.invoice)}
                            className="underline hover:text-emerald-950 cursor-pointer"
                            title="عرض تفاصيل الفاتورة"
                          >
                            {row.number}
                          </button>
                        </td>
                        <td className="p-3 text-xs">
                          <Badge variant={row.variant}>{row.kind}</Badge>
                          <div className="text-slate-600 mt-1">{row.description}</div>
                        </td>
                        <td className="p-3 font-semibold text-slate-600">
                          {row.balanceBefore.toLocaleString()} ج.م
                        </td>
                        <td className="p-3 font-bold text-rose-700">
                          {row.debit > 0 ? `${row.debit.toLocaleString()} ج.م` : '-'}
                        </td>
                        <td className="p-3 font-bold text-emerald-700">
                          {row.credit > 0 ? `${row.credit.toLocaleString()} ج.م` : '-'}
                        </td>
                        <td className="p-3 font-extrabold text-[#065f46]">
                          {row.balanceAfter.toLocaleString()} ج.م
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
                {repStatementRows.length > 0 && (
                  <tfoot className="bg-slate-100 border-t-2 border-slate-300 text-sm font-extrabold">
                    <tr>
                      <td colSpan="4" className="p-3 text-slate-800">الإجمالي</td>
                      <td className="p-3 text-rose-700">{repTotalDebit.toLocaleString()} ج.م</td>
                      <td className="p-3 text-emerald-700">{repTotalCredit.toLocaleString()} ج.م</td>
                      <td className="p-3 text-[#065f46]">{repFinalRemaining.toLocaleString()} ج.م</td>
                    </tr>
                  </tfoot>
                )}
              </table>
            </div>

            <h3 className="text-base font-extrabold text-[#065f46] mb-3">
              قائمة عملاء ({rep.name}) ومديونياتهم المالية
            </h3>
            <div className="overflow-x-auto mb-8">
              <table className="w-full text-right border-collapse">
                <thead className="bg-slate-100 text-xs font-bold text-slate-700">
                  <tr>
                    <th className="p-3">#</th>
                    <th className="p-3">اسم العميل</th>
                    <th className="p-3">قيمة الفاتورة</th>
                    <th className="p-3">المبلغ المدفوع</th>
                    <th className="p-3">المتبقي لديه</th>
                    <th className="p-3">الحالة</th>
                    <th className="p-3">كشف الحساب</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-sm">
                  {repCustomerRows.length === 0 ? (
                    <tr>
                      <td colSpan="7" className="p-6 text-center text-slate-400">
                        لا يوجد عملاء مرتبطون بهذا المندوب
                      </td>
                    </tr>
                  ) : (
                    repCustomerRows.map((c, idx) => (
                      <tr key={c.id} className="hover:bg-slate-50">
                        <td className="p-3">{idx + 1}</td>
                        <td className="p-3 font-bold text-slate-800">{c.name}</td>
                        <td className="p-3 font-bold text-slate-700">{c.invoicesTotal.toLocaleString()} ج.م</td>
                        <td className="p-3 font-bold text-emerald-700">{c.paidTotal.toLocaleString()} ج.م</td>
                        <td className="p-3 font-extrabold text-rose-700">{c.remainingTotal.toLocaleString()} ج.م</td>
                        <td className="p-3">
                          <Badge variant={c.remainingTotal > 0 ? 'danger' : 'success'}>
                            {c.remainingTotal > 0 ? 'مدين' : 'مسدد'}
                          </Badge>
                        </td>
                        <td className="p-3">
                          <button
                            onClick={() => {
                              setSelectedCustomerId(c.id);
                              setActiveSection('customer-account');
                            }}
                            className="px-3 py-1 bg-emerald-50 text-emerald-800 rounded-lg text-xs font-bold cursor-pointer"
                          >
                            عرض الحساب
                          </button>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
                {repCustomerRows.length > 0 && (
                  <tfoot className="bg-slate-100 border-t-2 border-slate-300 text-sm font-extrabold">
                    <tr>
                      <td colSpan="2" className="p-3 text-slate-800">الإجمالي</td>
                      <td className="p-3 text-slate-800">{sumCustInvoices.toLocaleString()} ج.م</td>
                      <td className="p-3 text-emerald-700">{sumCustPaid.toLocaleString()} ج.م</td>
                      <td className="p-3 text-rose-700">{sumCustRemaining.toLocaleString()} ج.م</td>
                      <td colSpan="2" />
                    </tr>
                  </tfoot>
                )}
              </table>
            </div>

            <h3 className="text-base font-extrabold text-[#065f46] mb-3">
              مواعيد استحقاق الفواتير الآجلة لـ ({rep.name})
            </h3>
            <div className="overflow-x-auto">
              <table className="w-full text-right border-collapse">
                <thead className="bg-slate-100 text-xs font-bold text-slate-700">
                  <tr>
                    <th className="p-3">رقم الفاتورة</th>
                    <th className="p-3">العميل</th>
                    <th className="p-3">تاريخ الفاتورة</th>
                    <th className="p-3">تاريخ الاستحقاق</th>
                    <th className="p-3">الإجمالي</th>
                    <th className="p-3">الحالة</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-sm">
                  {repCreditInvoices.length === 0 ? (
                    <tr>
                      <td colSpan="6" className="p-6 text-center text-slate-400">
                        لا توجد فواتير آجلة مسجلة لهذا المندوب
                      </td>
                    </tr>
                  ) : (
                    repCreditInvoices.map((inv) => (
                      <tr key={inv.id} className="hover:bg-slate-50">
                        <td className="p-3 font-mono text-xs font-bold text-emerald-700">{inv.number}</td>
                        <td className="p-3 font-bold text-slate-800">{getCustomerName(inv.customerId)}</td>
                        <td className="p-3 font-mono text-xs">{inv.date}</td>
                        <td className="p-3 font-mono text-xs font-bold text-rose-700">
                          {inv.dueDate || rep.debtDueDate || '-'}
                        </td>
                        <td className="p-3 font-extrabold text-[#065f46]">{Number(inv.total || 0).toLocaleString()} ج.م</td>
                        <td className="p-3">
                          <Badge variant={inv.paymentStatus === 'paid' ? 'success' : 'warning'}>
                            {inv.paymentStatus === 'paid' ? 'مسددة' : inv.paymentStatus === 'partial' ? 'سداد جزئي' : 'آجل مستحق'}
                          </Badge>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </>
        )}
      </SectionCard>

      <Modal
        isOpen={Boolean(selectedInvoice)}
        onClose={() => setSelectedInvoice(null)}
        title={`تفاصيل الفاتورة ${selectedInvoice?.number || ''}`}
        maxWidth="max-w-2xl"
      >
        {selectedInvoice && (
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-3 bg-slate-50 p-3 rounded-xl border border-slate-200 text-xs">
              <div><span className="text-slate-500">التاريخ:</span> <strong className="font-mono">{selectedInvoice.date}</strong></div>
              <div><span className="text-slate-500">الإجمالي:</span> <strong className="text-[#065f46]">{Number(selectedInvoice.total || 0).toLocaleString()} ج.م</strong></div>
              {selectedInvoice.customerName && (
                <div><span className="text-slate-500">العميل:</span> <strong>{selectedInvoice.customerName}</strong></div>
              )}
              {selectedInvoice.warehouseName && (
                <div><span className="text-slate-500">المخزن:</span> <strong>{selectedInvoice.warehouseName}</strong></div>
              )}
            </div>
            {Array.isArray(selectedInvoice.items) && selectedInvoice.items.length > 0 && (
              <div className="overflow-x-auto">
                <table className="w-full text-right border-collapse text-xs">
                  <thead className="bg-slate-100 font-bold text-slate-700">
                    <tr>
                      <th className="p-2.5">الصنف</th>
                      <th className="p-2.5">الكمية</th>
                      <th className="p-2.5">السعر</th>
                      <th className="p-2.5">الإجمالي</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {selectedInvoice.items.map((it, idx) => (
                      <tr key={idx}>
                        <td className="p-2.5 font-bold text-slate-800">{it.productName}</td>
                        <td className="p-2.5">{it.qty} {it.unit || 'كارتون'}</td>
                        <td className="p-2.5 font-mono">{Number(it.price || 0).toLocaleString()} ج.م</td>
                        <td className="p-2.5 font-extrabold text-[#065f46]">{Number(it.net ?? it.total ?? 0).toLocaleString()} ج.م</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </Modal>
    </div>
  );
}
