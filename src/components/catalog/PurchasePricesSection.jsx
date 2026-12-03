import React, { useState } from 'react';
import { useERP } from '../../context/ERPContext';
import SectionCard from '../ui/SectionCard';
import { Percent, ShieldCheck, Search } from 'lucide-react';

export default function PurchasePricesSection() {
  const { data, getCompanyName, savePriceItem, bulkUpdatePrices } = useERP();
  const [bulkListType, setBulkListType] = useState('wholesale');
  const [bulkPct, setBulkPct] = useState('5');
  const [companyFilter, setCompanyFilter] = useState('all');
  const [productSearch, setProductSearch] = useState('');
  const [inlineWholesale, setInlineWholesale] = useState({});
  const [inlineRetail, setInlineRetail] = useState({});

  const q = productSearch.trim().toLowerCase();
  const filteredProducts = data.products.filter(prod => {
    const matchesCompany = companyFilter === 'all' ? true : Number(prod.companyId) === Number(companyFilter);
    const matchesSearch = !q || (prod.name || '').toLowerCase().includes(q);
    return matchesCompany && matchesSearch;
  });

  return (
    <div className="space-y-6 animate-fadeIn">
      <SectionCard
        title="📈 تحديث قوائم الأسعار (المشتريات والتسعير)"
        subtitle="تحديث أسعار الجملة والتجزئة فردياً أو بنسبة مئوية جماعية"
        actions={
          <div className="flex flex-wrap items-center gap-2 bg-emerald-50 p-2 rounded-xl border border-emerald-200">
            <Percent className="w-4 h-4 text-emerald-700" />
            <select
              value={bulkListType}
              onChange={(e) => setBulkListType(e.target.value)}
              className="p-1.5 border border-slate-300 rounded-lg text-xs font-bold bg-white"
            >
              <option value="wholesale">قائمة الجملة</option>
              <option value="retail">قائمة التجزئة</option>
            </select>
            <input
              type="number"
              step="any"
              value={bulkPct}
              onChange={(e) => setBulkPct(e.target.value)}
              className="w-20 p-1.5 border border-slate-300 rounded-lg text-xs font-bold bg-white text-center"
              placeholder="%"
            />
            <button
              onClick={() => bulkUpdatePrices({
                listType: bulkListType,
                percentage: Number(bulkPct),
                companyId: companyFilter === 'all' ? null : Number(companyFilter)
              })}
              className="px-3 py-1.5 bg-[#065f46] text-white text-xs font-bold rounded-lg cursor-pointer"
            >
              تحديث جماعي (%)
            </button>
          </div>
        }
      >
        <div className="mb-4 p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-900 text-xs font-bold flex items-center gap-2">
          <ShieldCheck className="w-4 h-4 text-emerald-700 shrink-0" />
          <span>
            تأكيد محاسبي: أي تعديل في الأسعار يسري على الوارد الجديد والفواتير الصادرة بعد تاريخ التحديث فقط، ولا يؤثر على البضاعة القديمة بالمخازن أو الفواتير السابقة.
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-3 mb-4">
          <div className="relative flex-1 min-w-[220px]">
            <Search className="w-4 h-4 text-slate-400 absolute right-3.5 top-2.5" />
            <input
              type="text"
              value={productSearch}
              onChange={(e) => setProductSearch(e.target.value)}
              placeholder="ابحث باسم المنتج..."
              className="w-full pr-10 pl-4 py-2 border border-slate-300 rounded-xl text-sm bg-white"
            />
          </div>
          <select
            value={companyFilter}
            onChange={(e) => setCompanyFilter(e.target.value)}
            className="px-3 py-2 border border-slate-300 rounded-xl text-xs font-bold bg-slate-50"
          >
            <option value="all">جميع الشركات المنتجة ({data.companies.length})</option>
            {data.companies.map(c => (
              <option key={c.id} value={c.id}>{c.name}</option>
            ))}
          </select>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-right border-collapse">
            <thead className="bg-slate-100 text-xs font-bold text-slate-700">
              <tr>
                <th className="p-3">المنتج</th>
                <th className="p-3">الشركة المنتجة</th>
                <th className="p-3">سعر الجملة الحالي</th>
                <th className="p-3">تعديل الجملة</th>
                <th className="p-3">سعر التجزئة الحالي</th>
                <th className="p-3">تعديل التجزئة</th>
                <th className="p-3">آخر تحديث</th>
                <th className="p-3">إجراء</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {filteredProducts.length === 0 ? (
                <tr>
                  <td colSpan="8" className="p-6 text-center text-slate-400">
                    لا توجد أصناف مطابقة للبحث أو الشركة المختارة
                  </td>
                </tr>
              ) : (
                filteredProducts.map((prod) => {
                  const wItem = data.priceLists.wholesale.find(x => x.productId === prod.id);
                  const rItem = data.priceLists.retail.find(x => x.productId === prod.id);
                  const lastUpdate = wItem?.updatedAt || rItem?.updatedAt || 'افتراضي';
                  return (
                    <tr key={prod.id} className="hover:bg-slate-50">
                      <td className="p-3 font-bold text-slate-800">{prod.name}</td>
                      <td className="p-3 text-xs text-slate-600">{getCompanyName(prod.companyId)}</td>
                      <td className="p-3 font-bold text-blue-700">{wItem ? `${wItem.price} ج.م` : '-'}</td>
                      <td className="p-3">
                        <input
                          type="number"
                          placeholder={wItem ? String(wItem.price) : '0'}
                          value={inlineWholesale[prod.id] ?? ''}
                          onChange={(e) => setInlineWholesale({ ...inlineWholesale, [prod.id]: e.target.value })}
                          className="w-24 p-1.5 border border-slate-300 rounded-lg text-xs font-bold"
                        />
                      </td>
                      <td className="p-3 font-bold text-emerald-700">{rItem ? `${rItem.price} ج.م` : '-'}</td>
                      <td className="p-3">
                        <input
                          type="number"
                          placeholder={rItem ? String(rItem.price) : '0'}
                          value={inlineRetail[prod.id] ?? ''}
                          onChange={(e) => setInlineRetail({ ...inlineRetail, [prod.id]: e.target.value })}
                          className="w-24 p-1.5 border border-slate-300 rounded-lg text-xs font-bold"
                        />
                      </td>
                      <td className="p-3 font-mono text-xs text-slate-500">{lastUpdate}</td>
                      <td className="p-3">
                        <button
                          onClick={() => {
                            const wVal = Number(inlineWholesale[prod.id]);
                            const rVal = Number(inlineRetail[prod.id]);
                            if ((!wVal || wVal <= 0) && (!rVal || rVal <= 0)) return;
                            if (wVal > 0) savePriceItem({ listType: 'wholesale', productId: prod.id, price: wVal });
                            if (rVal > 0) savePriceItem({ listType: 'retail', productId: prod.id, price: rVal });
                            setInlineWholesale({ ...inlineWholesale, [prod.id]: '' });
                            setInlineRetail({ ...inlineRetail, [prod.id]: '' });
                          }}
                          className="px-3 py-1.5 bg-emerald-600 text-white text-xs font-bold rounded-lg cursor-pointer"
                        >
                          حفظ السعر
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
  );
}
