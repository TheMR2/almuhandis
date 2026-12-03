-- ============================================================================
-- Al-Muhandis ERP — Pre-Handover Database Cleanup (Empty Business Data)
-- Keeps only the 2 clean login accounts (admin, accountant).
-- Run in Supabase Dashboard -> SQL Editor -> New Query
-- ============================================================================

truncate table
  public.invoices,
  public.customer_ledger,
  public.warehouse_movements,
  public.expenses,
  public.company_returns,
  public.stock_batches,
  public.price_history,
  public.price_lists,
  public.products,
  public.customers,
  public.sales_reps,
  public.warehouses,
  public.companies,
  public.cash_transactions
restart identity cascade;

insert into public.cash_state (id, opening_balance, balance)
values (1, 0, 0)
on conflict (id) do update
set opening_balance = 0, balance = 0, updated_at = now();

delete from public.app_users;

insert into public.app_users (id, username, password, name, role, rep_id, rep_type, allowed_sections, status) values
  (1, 'admin', '1234', 'المدير العام', 'admin', null, null, null, 'active'),
  (2, 'accountant', '1234', 'المحاسب', 'accountant', null, null, null, 'active');

select setval(pg_get_serial_sequence('public.app_users', 'id'), coalesce((select max(id) from public.app_users), 1));
