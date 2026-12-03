export const PAYMENT_METHODS = {
  cash: 'نقداً (كاش)',
  vodafone_cash: 'فودافون كاش',
  instapay: 'إنستا باي'
};

export const EXPENSE_PAYMENT_TYPES = {
  cash: 'كاش',
  vodafone_cash: 'فودافون كاش',
  instapay: 'إنستا باي'
};

export const EXPENSE_CATEGORIES = {
  salaries: 'مرتبات وأجور',
  petty_cash: 'نثريات ومصروفات يومية',
  taxes: 'ضرائب ورسوم حكومية',
  utilities: 'كهرباء ومياه وإنترنت',
  rent: 'إيجارات',
  maintenance: 'صيانة وسيارات',
  other: 'مصروفات أخرى'
};

export const SECTION_CATALOG = [
  {
    group: 'لوحة التحكم',
    items: [{ id: 'dashboard', label: 'لوحة التحكم' }]
  },
  {
    group: 'العهدة',
    items: [{ id: 'rep-custody-invoice', label: 'العهدة (فاتورة مندوب / استعلام)' }]
  },
  {
    group: 'الخزنة',
    items: [
      { id: 'cash-balance', label: 'الرصيد العام والحركات' },
      { id: 'cash-operations', label: 'تسجيل عملية خزنة' },
      { id: 'expenses-list', label: 'قائمة المصروفات' }
    ]
  },
  {
    group: 'المخازن',
    items: [
      { id: 'warehouse-overview', label: 'نظرة عامة على المخازن' },
      { id: 'warehouse-detail', label: 'تفاصيل مخزن محدد' },
      { id: 'warehouse-movements', label: 'سجل حركات المخازن' }
    ]
  },
  {
    group: 'الفواتير والعمليات',
    items: [
      { id: 'sales-invoice', label: 'فاتورة مبيعات' },
      { id: 'return-invoice', label: 'فاتورة مرتجع' },
      { id: 'payment-invoice', label: 'فاتورة سداد عميل' },
      { id: 'transfer-invoice', label: 'فاتورة توريد للخزنة' },
      { id: 'payment-transfer', label: 'سداد وتوريد (شركات / بنك)' },
      { id: 'invoices-log', label: 'سجل الفواتير المجمّع' }
    ]
  },
  {
    group: 'العملاء',
    items: [
      { id: 'customers-list', label: 'قائمة العملاء والائتمان' },
      { id: 'customer-account', label: 'كشف حساب عميل' }
    ]
  },
  {
    group: 'مناديب المبيعات',
    items: [
      { id: 'sales-reps', label: 'قائمة المناديب والعهد' },
      { id: 'rep-report', label: 'تقرير مندوب ومديونياته' }
    ]
  },
  {
    group: 'المشتريات',
    items: [
      { id: 'purchase-invoice', label: 'فاتورة مشتريات' },
      { id: 'purchase-prices', label: 'تحديث قوائم الأسعار' },
      { id: 'purchase-returns', label: 'مرتجعات للشركات المنتجة' }
    ]
  },
  {
    group: 'الأصناف والأسعار',
    items: [
      { id: 'price-lists', label: 'قوائم الأسعار (جملة/تجزئة)' },
      { id: 'products', label: 'المنتجات والأصناف' }
    ]
  },
  {
    group: 'الشركات المنتجة',
    items: [
      { id: 'companies-list', label: 'الشركات المنتجة' },
      { id: 'company-accounts', label: 'حسابات وتوريدات الشركات' }
    ]
  },
  {
    group: 'المستخدمون والصلاحيات',
    items: [
      { id: 'admin-users', label: 'إدارة المستخدمين (الأدمن)' },
      { id: 'accounting-users', label: 'شاشة المحاسب' }
    ]
  }
];

export const ALL_SECTION_IDS = SECTION_CATALOG.flatMap(g => g.items.map(i => i.id));

export const ROLE_PERMISSIONS = {
  'admin': {
    label: 'مدير النظام',
    badgeClass: 'bg-emerald-100 text-emerald-900 border-emerald-300',
    allowedSections: [
      'dashboard',
      'cash-balance', 'cash-operations', 'expenses-list',
      'warehouse-overview', 'warehouse-detail', 'warehouse-movements',
      'sales-invoice', 'return-invoice', 'payment-invoice', 'transfer-invoice', 'payment-transfer', 'rep-custody-invoice', 'invoices-log',
      'customers-list', 'customer-account',
      'sales-reps', 'rep-report',
      'purchase-invoice', 'purchase-prices', 'purchase-returns',
      'price-lists', 'products',
      'companies-list', 'company-accounts',
      'admin-users', 'accounting-users'
    ]
  },
  'accountant': {
    label: 'محاسب',
    badgeClass: 'bg-teal-100 text-teal-800 border-teal-200',
    allowedSections: [
      'dashboard',
      'cash-balance', 'cash-operations', 'expenses-list',
      'warehouse-overview', 'warehouse-detail', 'warehouse-movements',
      'sales-invoice', 'return-invoice', 'payment-invoice', 'transfer-invoice', 'payment-transfer', 'rep-custody-invoice', 'invoices-log',
      'customers-list', 'customer-account',
      'sales-reps', 'rep-report',
      'purchase-invoice', 'purchase-prices', 'purchase-returns',
      'price-lists', 'products',
      'companies-list', 'company-accounts',
      'accounting-users'
    ]
  }
};

export function getDefaultSectionsForRole(role) {
  const config = ROLE_PERMISSIONS[role];
  if (!config) return [];
  if (config.allowedSections.includes('*')) return [...ALL_SECTION_IDS];
  return [...config.allowedSections];
}

export function createEmptyData() {
  return {
    companies: [],
    warehouses: [],
    salesReps: [],
    customers: [],
    products: [],
    priceLists: { wholesale: [], retail: [] },
    priceHistory: [],
    stockBatches: [],
    invoices: [],
    customerLedger: [],
    warehouseMovements: [],
    expenses: [],
    companyReturns: [],
    cash: {
      openingBalance: 0,
      balance: 0,
      transactions: []
    },
    users: [
      { id: 1, username: 'admin', password: '1234', name: 'المدير العام', role: 'admin', status: 'active' },
      { id: 2, username: 'accountant', password: '1234', name: 'المحاسب', role: 'accountant', status: 'active' }
    ]
  };
}

export function createInitialData() {
  return createEmptyData();
}

export function createSeedData() {
  const companies = [
    { id: 1, name: 'شركة الأمل الغذائية', address: 'القاهرة - المنطقة الصناعية', phone: '01012345678', totalPurchases: 1800000, paidToCompany: 1500000 },
    { id: 2, name: 'شركة النور للمواد الغذائية', address: 'الجيزة - السادس من أكتوبر', phone: '01098765432', totalPurchases: 1800000, paidToCompany: 1650000 },
    { id: 3, name: 'شركة البركة للأغذية', address: 'الإسكندرية - برج العرب', phone: '01055555555', totalPurchases: 1800000, paidToCompany: 1700000 }
  ];

  const warehouses = companies.map((company, idx) => ({
    id: company.id,
    name: `مخزن ${company.name}`,
    companyId: company.id,
    openingBalance: 100000 * (idx + 1),
    goodsValue: 500000 * (idx + 1),
    cash: 25000 * (idx + 1),
    repGoods: 10000 * (idx + 1),
    repCash: 5000 * (idx + 1)
  }));

  const salesReps = [
    {
      id: 1,
      name: 'مندوب جملة 1 (أحمد محمود)',
      type: 'wholesale',
      phone: '01011223344',
      address: 'القاهرة - مدينة نصر',
      creditLimit: 50000,
      debtDueDate: '2026-12-05',
      warehouseId: 1,
      vehicleName: 'شيفروليه جامبو',
      vehicleNumber: 'أ ب ج 1234',
      totalSales: 15000,
      repGoods: 5000,
      repCash: 2000,
      custodyItems: [
        { productId: 1, productName: 'سكر سكريات (باكتة 10 كجم)', unit: 'كارتون', qty: 20, unitPrice: 250 }
      ]
    },
    {
      id: 2,
      name: 'مندوب تجزئة 1 (محمد سعيد)',
      type: 'retail',
      phone: '01055667788',
      address: 'الجيزة - فيصل',
      creditLimit: 30000,
      debtDueDate: '2026-12-05',
      warehouseId: 2,
      vehicleName: 'سوزوكي فان',
      vehicleNumber: 'س ص ع 5678',
      totalSales: 8000,
      repGoods: 3000,
      repCash: 1500,
      custodyItems: [
        { productId: 2, productName: 'زيت طعام نقي (كرتونة 12 زجاجة)', unit: 'كارتون', qty: 5, unitPrice: 600 }
      ]
    },
    {
      id: 3,
      name: 'مندوب جملة 2 (إبراهيم حسن)',
      type: 'wholesale',
      phone: '01099887766',
      address: 'الإسكندرية - محرم بك',
      creditLimit: 50000,
      debtDueDate: '2026-12-10',
      warehouseId: 3,
      vehicleName: 'شيفروليه دبابة',
      vehicleNumber: 'م ن هـ 9012',
      totalSales: 0,
      repGoods: 4000,
      repCash: 1000,
      custodyItems: [
        { productId: 1, productName: 'سكر سكريات (باكتة 10 كجم)', unit: 'كارتون', qty: 16, unitPrice: 250 }
      ]
    }
  ];

  const customers = [
    {
      id: 1,
      name: 'عميل جملة 1 (أسواق التوحيد)',
      type: 'wholesale',
      monthlyLimit: 50000,
      annualLimit: 500000,
      currentBalance: 15000,
      repId: 1,
      address: 'القاهرة - مدينة نصر',
      phone: '01011111111'
    },
    {
      id: 2,
      name: 'عميل تجزئة 1 (سوبر ماركت الأمانة)',
      type: 'retail',
      monthlyLimit: 10000,
      annualLimit: 100000,
      currentBalance: 0,
      repId: 2,
      address: 'الجيزة - الدقي',
      phone: '01022222222'
    },
    {
      id: 3,
      name: 'عميل جملة 2 (مؤسسة الرضوان للتوزيع)',
      type: 'wholesale',
      monthlyLimit: 75000,
      annualLimit: 750000,
      currentBalance: 25000,
      repId: 1,
      address: 'الإسكندرية - سموحة',
      phone: '01033333333'
    }
  ];

  const products = [
    { id: 1, name: 'سكر سكريات (باكتة 10 كجم)', companyId: 1, category: 'سكريات', expiry: '2026-12-31', unit: 'باكتة' },
    { id: 2, name: 'زيت طعام نقي (كرتونة 12 زجاجة)', companyId: 1, category: 'زيوت', expiry: '2027-06-30', unit: 'كرتونة' },
    { id: 3, name: 'مكرونة فاخرة (كرتونة 20 كيس)', companyId: 2, category: 'مأكولات', expiry: '2026-11-30', unit: 'كرتونة' },
    { id: 4, name: 'لبن بودرة كامل الدسم (علبة 2.5 كجم)', companyId: 3, category: 'ألبان', expiry: '2027-03-31', unit: 'علبة' },
    { id: 5, name: 'أرز مصري فاخر (شكارة 25 كجم)', companyId: 2, category: 'حبوب', expiry: '2027-01-15', unit: 'شكارة' },
    { id: 6, name: 'سمن نباتي (صفيحة 11 كجم)', companyId: 3, category: 'سمون وزيوت', expiry: '2027-05-20', unit: 'صفيحة' }
  ];

  const priceLists = {
    wholesale: [
      { id: 1, productId: 1, price: 250, expiry: '2026-12-31' },
      { id: 2, productId: 2, price: 540, expiry: '2027-06-30' },
      { id: 3, productId: 3, price: 180, expiry: '2026-11-30' },
      { id: 4, productId: 4, price: 480, expiry: '2027-03-31' },
      { id: 5, productId: 5, price: 650, expiry: '2027-01-15' },
      { id: 6, productId: 6, price: 720, expiry: '2027-05-20' }
    ],
    retail: [
      { id: 1, productId: 1, price: 280, expiry: '2026-12-31' },
      { id: 2, productId: 2, price: 600, expiry: '2027-06-30' },
      { id: 3, productId: 3, price: 210, expiry: '2026-11-30' },
      { id: 4, productId: 4, price: 530, expiry: '2027-03-31' },
      { id: 5, productId: 5, price: 700, expiry: '2027-01-15' },
      { id: 6, productId: 6, price: 780, expiry: '2027-05-20' }
    ]
  };

  const invoices = [
    {
      id: 1,
      type: 'sales',
      number: 'INV-1001',
      date: '2026-11-01',
      customerId: 1,
      repId: 1,
      warehouseId: 1,
      companyId: 1,
      paymentType: 'credit',
      paymentMethod: 'cash',
      bonuses: '2 باكتة سكر بونص على الكمية',
      subtotal: 13157.89,
      totalDiscount: 0,
      taxRate: 14,
      taxAmount: 1842.11,
      total: 15000,
      paymentStatus: 'unpaid',
      items: [
        { productId: 1, productName: 'سكر سكريات (باكتة 10 كجم)', qty: 30, price: 250, discount: 0, discountType: 'amount', total: 7500, net: 7500 },
        { productId: 2, productName: 'زيت طعام نقي (كرتونة 12 زجاجة)', qty: 10, price: 565.79, discount: 0, discountType: 'amount', total: 5657.89, net: 5657.89 }
      ]
    },
    {
      id: 2,
      type: 'sales',
      number: 'INV-1002',
      date: '2026-11-02',
      customerId: 2,
      repId: 2,
      warehouseId: 1,
      companyId: 1,
      paymentType: 'cash',
      paymentMethod: 'cash',
      bonuses: '',
      subtotal: 7017.54,
      totalDiscount: 0,
      taxRate: 14,
      taxAmount: 982.46,
      total: 8000,
      paymentStatus: 'paid',
      items: [
        { productId: 1, productName: 'سكر سكريات (باكتة 10 كجم)', qty: 25, price: 280.7, discount: 0, discountType: 'amount', total: 7017.54, net: 7017.54 }
      ]
    },
    {
      id: 3,
      type: 'custody',
      number: 'CST-401',
      date: '2026-11-01',
      repId: 1,
      repName: 'مندوب جملة 1 (أحمد محمود)',
      warehouseId: 1,
      warehouseName: 'مخزن شركة الأمل الغذائية',
      vehicleName: 'شيفروليه جامبو',
      vehicleNumber: 'أ ب ج 1234',
      total: 5000,
      paymentStatus: 'paid',
      notes: 'عهدة افتتاحية للسيارة',
      items: [
        { productId: 1, productName: 'سكر سكريات (باكتة 10 كجم)', qty: 20, unit: 'كارتون', price: 250, total: 5000, details: 'عهدة افتتاحية' }
      ]
    },
    {
      id: 4,
      type: 'purchase',
      number: 'PUR-501',
      date: '2026-11-01',
      companyId: 1,
      companyName: 'شركة الأمل الغذائية',
      warehouseId: 1,
      warehouseName: 'مخزن شركة الأمل الغذائية',
      total: 64800,
      paymentStatus: 'unpaid',
      notes: 'توريد بضاعة افتتاحي للمخزن',
      items: [
        { productId: 1, productName: 'سكر سكريات (باكتة 10 كجم)', qty: 120, unit: 'كارتون', expiryDate: '2026-12-31', unitCost: 220, total: 26400 },
        { productId: 2, productName: 'زيت طعام نقي (كرتونة 12 زجاجة)', qty: 80, unit: 'كارتون', expiryDate: '2027-06-30', unitCost: 480, total: 38400 }
      ]
    }
  ];

  const stockBatches = [
    { id: 1, productId: 1, productName: 'سكر سكريات (باكتة 10 كجم)', companyId: 1, warehouseId: 1, unit: 'كارتون', qty: 120, unitCost: 220, expiryDate: '2026-12-31', purchaseInvoiceNumber: 'PUR-501', date: '2026-11-01' },
    { id: 2, productId: 2, productName: 'زيت طعام نقي (كرتونة 12 زجاجة)', companyId: 1, warehouseId: 1, unit: 'كارتون', qty: 80, unitCost: 480, expiryDate: '2027-06-30', purchaseInvoiceNumber: 'PUR-501', date: '2026-11-01' },
    { id: 3, productId: 3, productName: 'مكرونة فاخرة (كرتونة 20 كيس)', companyId: 2, warehouseId: 2, unit: 'كارتون', qty: 95, unitCost: 155, expiryDate: '2026-11-30', purchaseInvoiceNumber: 'PUR-502', date: '2026-10-15' },
    { id: 4, productId: 4, productName: 'لبن بودرة كامل الدسم (علبة 2.5 كجم)', companyId: 3, warehouseId: 3, unit: 'كارتون', qty: 60, unitCost: 430, expiryDate: '2027-03-31', purchaseInvoiceNumber: 'PUR-503', date: '2026-11-02' },
    { id: 5, productId: 5, productName: 'أرز مصري فاخر (شكارة 25 كجم)', companyId: 2, warehouseId: 2, unit: 'كارتون', qty: 50, unitCost: 590, expiryDate: '2027-01-15', purchaseInvoiceNumber: 'PUR-502', date: '2026-10-15' },
    { id: 6, productId: 6, productName: 'سمن نباتي (صفيحة 11 كجم)', companyId: 3, warehouseId: 3, unit: 'كارتون', qty: 45, unitCost: 660, expiryDate: '2027-05-20', purchaseInvoiceNumber: 'PUR-503', date: '2026-11-02' }
  ];

  const priceHistory = [];

  const customerLedger = [
    { id: 1, customerId: 1, date: '2026-11-01', type: 'فاتورة مبيعات آجل', refNumber: 'INV-1001', debit: 15000, credit: 0, balanceAfter: 15000, notes: 'مبيعات آجلة عبر مندوب جملة 1' },
    { id: 2, customerId: 2, date: '2026-11-02', type: 'فاتورة مبيعات كاش', refNumber: 'INV-1002', debit: 8000, credit: 8000, balanceAfter: 0, notes: 'سداد فوري نقداً عند الاستلام' },
    { id: 3, customerId: 3, date: '2026-10-28', type: 'رصيد سابق', refNumber: 'OPEN-03', debit: 25000, credit: 0, balanceAfter: 25000, notes: 'رصيد مديونية مرحل' }
  ];

  const warehouseMovements = [
    { id: 1, date: '2026-11-01', warehouseId: 1, type: 'صرف عهدة', refNumber: 'INV-1001', description: 'صرف بضاعة لفاتورة عميل جملة 1', qty: 40, value: 13158 },
    { id: 2, date: '2026-11-02', warehouseId: 1, type: 'صرف عهدة', refNumber: 'INV-1002', description: 'صرف بضاعة لفاتورة عميل تجزئة 1 (كاش)', qty: 25, value: 7018 },
    { id: 3, date: '2026-11-01', warehouseId: 1, type: 'فاتورة مشتريات', refNumber: 'PUR-501', description: 'توريد بضاعة افتتاحي من شركة الأمل الغذائية', qty: 200, value: 64800 }
  ];

  const expenses = [
    { id: 1, date: '2026-11-02', category: 'petty_cash', type: 'petty_cash', description: 'مصروفات عامة ونثريات المقر', amount: 5000 }
  ];

  const companyReturns = [
    { id: 1, date: '2026-11-01', companyId: 1, warehouseId: 1, productId: 1, qty: 5, value: 1250, reason: 'تلف في التغليف أثناء النقل' }
  ];

  const cash = {
    openingBalance: 100000,
    balance: 110000,
    transactions: [
      { id: 1, date: '2026-11-01', type: 'incoming', category: 'opening', description: 'رصيد افتتاحي للخزنة الرئيسية', amount: 100000, balance: 100000 },
      { id: 2, date: '2026-11-02', type: 'outgoing', category: 'expense', description: 'مصروفات عامة ونثريات المقر', amount: 5000, balance: 95000 },
      { id: 3, date: '2026-11-03', type: 'incoming', category: 'sales', description: 'مبيعات كاش وتوريدات نقدية', amount: 15000, balance: 110000 }
    ]
  };

  const users = [
    { id: 1, username: 'admin', password: '1234', name: 'المدير العام', role: 'admin', status: 'active' },
    { id: 2, username: 'accountant', password: '1234', name: 'المحاسب', role: 'accountant', status: 'active' }
  ];

  return {
    companies,
    warehouses,
    salesReps,
    customers,
    products,
    priceLists,
    priceHistory,
    stockBatches,
    invoices,
    customerLedger,
    warehouseMovements,
    expenses,
    companyReturns,
    cash,
    users
  };
}
