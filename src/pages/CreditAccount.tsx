import { ArrowDownLeft, ArrowUpRight, Coins, Wallet } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import MainLayout from '@/components/layout/MainLayout';
import TopNavBar from '@/components/layout/TopNavBar';
import AccountHero from '@/components/account/AccountHero';
import BrandLoader from '@/components/ui/BrandLoader';
import { useMyReceivables } from '@/hooks/useMyReceivables';
import { useMyWallet } from '@/hooks/useMyWallet';
import { WALLET_LABELS, egp, entryText, hasCreditAccount, hasWallet } from '@/lib/receivables';
import '@/components/account/account.css';

const day = (value: string) => new Date(value).toLocaleDateString('ar-EG', { day: 'numeric', month: 'long', year: 'numeric' });

export default function CreditAccount() {
  const navigate = useNavigate();
  const credit = useMyReceivables();
  const wallet = useMyWallet();
  const held = wallet.data;
  const data = credit.data;
  const showDebt = !!data && (hasCreditAccount(data) || data.ledger.length > 0);
  const owes = Number(data?.total_balance || 0);
  const manyBranches = (data?.accounts.length || 0) > 1;

  return (
    <MainLayout>
      <TopNavBar variant="title" hideLogo hideSearch hideCart pageTitle={showDebt ? 'حسابي الآجل' : 'رصيدي عند المحل'} showBackButton onBack={() => navigate('/account')} />
      <div className="mx-auto max-w-2xl px-4 pb-8 pt-4" dir="rtl">
        {credit.isLoading || wallet.isLoading ? (
          <div className="flex min-h-64 items-center justify-center"><BrandLoader label="بنحمّل حسابك" /></div>
        ) : !data ? (
          <p role="alert" className="rounded-2xl bg-amber-50 p-4 text-center text-sm text-amber-900">تعذّر تحميل حسابك.<button type="button" onClick={() => credit.refetch()} className="mr-2 font-bold underline">إعادة المحاولة</button></p>
        ) : !showDebt && !hasWallet(held) ? (
          <p className="acc-card p-6 text-center text-sm font-bold text-gray-600">مفيش حساب آجل ولا رصيد على رقمك.</p>
        ) : (
          <div className="acc-stack space-y-3">
            {hasWallet(held) && (
              <section className="acc-card overflow-hidden" aria-label="رصيدك عند المحل">
                <div className="acc-row">
                  <span className="acc-row__icon"><Coins size={19} /></span>
                  <span className="acc-row__text"><strong>رصيدك عند المحل</strong><small>فكة محفوظة ليك</small></span>
                  <strong className="shrink-0 text-lg font-black text-emerald-700">{egp(held?.total)}</strong>
                </div>
                {held?.ledger.map(entry => (
                  <div key={entry.id} className="acc-row">
                    <span className="acc-row__text"><strong>{WALLET_LABELS[entry.entry_type]}</strong><small>{day(entry.created_at)} · {entry.branch_name}</small></span>
                    <span className="shrink-0 text-left">
                      <span className={`block text-sm font-black ${Number(entry.signed_amount) > 0 ? 'text-emerald-700' : 'text-gray-700'}`}>{Number(entry.signed_amount) > 0 ? '+' : '−'} {egp(Math.abs(Number(entry.signed_amount)))}</span>
                      <span className="block text-[11px] text-gray-500">رصيدك {egp(entry.balance_after)}</span>
                    </span>
                  </div>
                ))}
              </section>
            )}
            {showDebt && <>
            <AccountHero
              icon={Wallet}
              eyebrow="حسابي الآجل"
              title={owes > 0 ? `عليك ${egp(owes)}` : 'مفيش عليك حاجة'}
              subtitle="السداد في الفرع، وبيتسجل هنا."
              stats={Number(data.total_credit_limit) > 0 ? [
                { label: 'حد الآجل', value: egp(data.total_credit_limit) },
                { label: 'المتاح ليك', value: egp(data.total_credit_available) },
              ] : undefined}
            />
            {manyBranches && (
              <div className="acc-card overflow-hidden">
                {data.accounts.map(account => (
                  <div key={account.branch_id} className="acc-row">
                    <span className="acc-row__text"><strong>{account.branch_name}</strong></span>
                    <span className="shrink-0 text-sm font-black">{Number(account.balance) > 0 ? `عليك ${egp(account.balance)}` : 'مفيش عليك'}</span>
                  </div>
                ))}
              </div>
            )}
            <p className="acc-section-title">كشف الحساب</p>
            {data.ledger.length === 0 ? (
              <p className="acc-card p-6 text-center text-sm text-gray-600">لسه مفيش حركات على الحساب.</p>
            ) : (
              <ul className="acc-card overflow-hidden">
                {data.ledger.map(entry => {
                  const { label, note } = entryText(entry);
                  const added = Number(entry.signed_amount) > 0;
                  return (
                    <li key={entry.id} className="acc-row">
                      <span className="acc-row__icon">{added ? <ArrowUpRight size={19} /> : <ArrowDownLeft size={19} />}</span>
                      <span className="acc-row__text">
                        <strong>{label}</strong>
                        <small>{day(entry.created_at)}{manyBranches ? ` · ${entry.branch_name}` : ''}</small>
                        {entry.invoice_number && <small>فاتورة <bdi dir="ltr">{entry.invoice_number}</bdi></small>}
                        {note && <small>{note}</small>}
                      </span>
                      <span className="shrink-0 text-left">
                        <span className={`block text-sm font-black ${added ? 'text-red-700' : 'text-emerald-700'}`}>{added ? '+' : '−'} {egp(Math.abs(Number(entry.signed_amount)))}</span>
                        <span className="block text-[11px] text-gray-500">بعدها {egp(entry.balance_after)}</span>
                      </span>
                    </li>
                  );
                })}
              </ul>
            )}
            </>}
          </div>
        )}
      </div>
    </MainLayout>
  );
}
