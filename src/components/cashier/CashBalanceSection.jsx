import React, { useState } from 'react';
import { useERP } from '../../context/ERPContext';
import StatCard from '../ui/StatCard';
import SectionCard from '../ui/SectionCard';
import Modal from '../ui/Modal';
import { PlusCircle, Wallet, ArrowDownCircle, ArrowUpCircle, Edit } from 'lucide-react';

export default function CashBalanceSection() {
  const { data, currentUser, setActiveSection, setCashOpeningBalance } = useERP();
  const canEditOpening = currentUser?.role === 'admin' || currentUser?.role === 'accountant';
  const [openingModalOpen, setOpeningModalOpen] = useState(false);
  const [openingAmount, setOpeningAmount] = useState('');
  const [openingDate, setOpeningDate] = useState(() => new Date().toISOString().split('T')[0]);
  const [openingNotes, setOpeningNotes] = useState('رصيد افتتاحي للخزنة الرئيسية');

  const totalSales = data.invoices
    .filter(inv => inv.type === 'sales')
    .reduce((s, inv) => s + Number(inv.total || 0), 0);

  const totalExpenses = data.expenses
    .reduce((s, exp) => s + Number(exp.amount || 0), 0);

  const totalPurchases = data.companies
    .reduce((s, comp) => s + Number(comp.totalPurchases || 0), 0);

  return (
    <div className="space-y-6 animate-fadeIn">
      <SectionCard
        title="إدارة الخزنة الرئيسية والسيولة"
        subtitle={`الرصيد الفعلي الحالي بالخزنة: ${data.cash.balance.toLocaleString()} ج.م`}
        icon={Wallet}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {canEditOpening && (
              <button
                type="button"
                onClick={() => {
                  setOpeningAmount(String(data.cash.openingBalance || 0));
                  setOpeningDate(new Date().toISOString().split('T')[0]);
                  setOpeningNotes('رصيد افتتاحي للخزنة الرئيسية');
                  setOpeningModalOpen(true);
                }}
                className="px-4 py-2 bg-amber-500 hover:bg-amber-600 text-white text-xs font-bold rounded-xl flex items-center gap-1.5 cursor-pointer"
              >
                <Edit className="w-4 h-4" />
                <span>تعيين رصيد افتتاحي</span>
              </button>
            )}
            <button
              onClick={() => setActiveSection('cash-operations')}
              className="px-4 py-2 bg-[#065f46] hover:bg-[#047857] text-white text-xs font-bold rounded-xl flex items-center gap-1.5 cursor-pointer"
            >
              <PlusCircle className="w-4 h-4" />
              <span>تسجيل حركة خزنة</span>
            </button>
          </div>
        }
      >
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <StatCard
            color="blue"
            label="رصيد افتتاحي"
            value={`${data.cash.openingBalance.toLocaleString()} ج.م`}
          />
          <StatCard
            color="green"
            label="إجمالي المبيعات"
            value={`${totalSales.toLocaleString()} ج.م`}
          />
          <StatCard
            color="purple"
            label="إجمالي المشتريات"
            value={`${totalPurchases.toLocaleString()} ج.م`}
          />
          <StatCard
            color="orange"
            label="إجمالي المصروفات"
            value={`${totalExpenses.toLocaleString()} ج.م`}
          />
        </div>
      </SectionCard>

      <SectionCard
        title="سجل حركات الخزنة التفصيلي"
        subtitle="مرتبط تلقائياً بفواتير المبيعات النقدية وسندات السداد والمصروفات والتوريدات"
      >
        <div className="overflow-x-auto">
          <table className="w-full text-right border-collapse">
            <thead className="bg-slate-100 text-xs font-bold text-slate-700">
              <tr>
                <th className="p-3">#</th>
                <th className="p-3">التاريخ</th>
                <th className="p-3">النوع</th>
                <th className="p-3">الوصف / البيان</th>
                <th className="p-3">المبلغ</th>
                <th className="p-3">الرصيد بعد الحركة</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {data.cash.transactions.slice().reverse().map((t, index) => (
                <tr key={t.id || index} className="hover:bg-slate-50">
                  <td className="p-3 font-mono text-xs text-slate-400">
                    {data.cash.transactions.length - index}
                  </td>
                  <td className="p-3 font-mono text-xs">{t.date}</td>
                  <td className="p-3">
                    {t.type === 'incoming' ? (
                      <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-100 text-emerald-800 text-xs font-bold">
                        <ArrowDownCircle className="w-3.5 h-3.5" />
                        وارد
                      </span>
                    ) : t.category === 'company_payment' ? (
                      <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-100 text-emerald-800 text-xs font-bold">
                        <ArrowUpCircle className="w-3.5 h-3.5" />
                        تسديد شركة
                      </span>
                    ) : t.category === 'bank_deposit' ? (
                      <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-amber-100 text-amber-800 text-xs font-bold">
                        <ArrowUpCircle className="w-3.5 h-3.5" />
                        توريد للبنك
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-rose-100 text-rose-800 text-xs font-bold">
                        <ArrowUpCircle className="w-3.5 h-3.5" />
                        صادر
                      </span>
                    )}
                  </td>
                  <td className="p-3 font-semibold text-slate-800">{t.description}</td>
                  <td className={`p-3 font-bold ${t.type === 'incoming' ? 'text-emerald-700' : 'text-rose-700'}`}>
                    {t.type === 'incoming' ? '+' : '-'}{t.amount.toLocaleString()} ج.م
                  </td>
                  <td className="p-3 font-extrabold text-[#065f46]">
                    {t.balance.toLocaleString()} ج.م
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </SectionCard>

      {canEditOpening && (
        <Modal
          isOpen={openingModalOpen}
          onClose={() => setOpeningModalOpen(false)}
          title="تعيين / تعديل الرصيد الافتتاحي للخزنة"
        >
          <form
            onSubmit={(e) => {
              e.preventDefault();
              setCashOpeningBalance({
                amount: Number(openingAmount || 0),
                date: openingDate,
                notes: openingNotes
              });
              setOpeningModalOpen(false);
            }}
            className="space-y-3"
          >
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">الرصيد الافتتاحي للخزنة (ج.م):</label>
              <input
                type="number"
                min="0"
                step="any"
                value={openingAmount}
                onChange={(e) => setOpeningAmount(e.target.value)}
                className="w-full p-2.5 border border-slate-300 rounded-xl text-sm font-bold"
                placeholder="0.00"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">التاريخ:</label>
              <input
                type="date"
                value={openingDate}
                onChange={(e) => setOpeningDate(e.target.value)}
                className="w-full p-2.5 border border-slate-300 rounded-xl text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">البيان / الملاحظات:</label>
              <input
                type="text"
                value={openingNotes}
                onChange={(e) => setOpeningNotes(e.target.value)}
                className="w-full p-2.5 border border-slate-300 rounded-xl text-sm"
              />
            </div>
            <div className="flex justify-end gap-2 pt-3">
              <button
                type="button"
                onClick={() => setOpeningModalOpen(false)}
                className="px-4 py-2 bg-slate-200 rounded-xl text-xs font-bold cursor-pointer"
              >
                إلغاء
              </button>
              <button
                type="submit"
                className="px-5 py-2 bg-[#065f46] text-white rounded-xl text-xs font-bold cursor-pointer"
              >
                حفظ الرصيد الافتتاحي
              </button>
            </div>
          </form>
        </Modal>
      )}
    </div>
  );
}
