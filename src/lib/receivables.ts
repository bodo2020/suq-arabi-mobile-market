/* The customer's credit account ("حسابي الآجل"): what the shop's server returns and how a statement line reads. */
export type ReceivableAccount = { branch_id: string; branch_name: string; balance: number; credit_enabled: boolean; credit_limit: number; credit_available: number };

export type ReceivableEntry = {
  id: string;
  branch_name: string;
  entry_type: 'charge' | 'payment' | 'adjustment_increase' | 'adjustment_decrease' | 'writeoff';
  signed_amount: number;
  balance_after: number;
  created_at: string;
  invoice_number: string | null;
  invoice_total: number | null;
  paid_on_sale: number | null;
  payment_breakdown: Array<{ name?: string | null; base_amount?: number | null }> | null;
};

export type Receivables = { total_balance: number; total_credit_limit: number; total_credit_available: number; accounts: ReceivableAccount[]; ledger: ReceivableEntry[] };

export const egp = (value: unknown) => `${Number(value || 0).toLocaleString('ar-EG', { maximumFractionDigits: 2 })} ج.م`;

/** The section exists only for customers the shop opened credit for, or who still owe. */
export const hasCreditAccount = (data?: Receivables | null) => !!data?.accounts?.some(account => account.credit_enabled || Number(account.balance) > 0);

const LABELS: Record<ReceivableEntry['entry_type'], string> = {
  charge: 'شراء آجل', payment: 'سداد', adjustment_increase: 'تعديل بالزيادة', adjustment_decrease: 'تعديل بالنقص', writeoff: 'مبلغ اتشال من حسابك',
};

/** The staff's own ledger notes are never shown; the line is written from the figures. */
export function entryText(entry: ReceivableEntry): { label: string; note: string } {
  const paid = Number(entry.paid_on_sale || 0);
  const note = entry.entry_type === 'charge' && paid > 0
    ? `الفاتورة ${egp(entry.invoice_total)}، دفعت منها ${egp(paid)}`
    : (entry.payment_breakdown || []).filter(part => part.name).map(part => `${part.name} ${egp(part.base_amount)}`).join(' + ');
  return { label: LABELS[entry.entry_type] || 'حركة على الحساب', note };
}

/* What the shop holds for the customer: coin change kept for next time. */
export type WalletEntry = { id: string; branch_name: string; entry_type: 'keep_change' | 'spend' | 'cash_back' | 'adjust'; signed_amount: number; balance_after: number; created_at: string };
export type CustomerWallet = { total: number; ledger: WalletEntry[] };

export const WALLET_LABELS: Record<WalletEntry['entry_type'], string> = { keep_change: 'فكة اتحفظت ليك', spend: 'استخدمتها في فاتورة', cash_back: 'استلمتها كاش', adjust: 'تعديل من المحل' };

/** The section exists once the customer has money at the shop, or had any. */
export const hasWallet = (wallet?: CustomerWallet | null) => !!wallet && (Number(wallet.total) > 0 || wallet.ledger.length > 0);
