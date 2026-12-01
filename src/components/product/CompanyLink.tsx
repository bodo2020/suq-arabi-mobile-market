import React from 'react';
import { ChevronLeft } from 'lucide-react';
import type { Company } from '@/lib/supabase';

/** The product's company (logo, name) linking to all its products; shown on the product page. */
export default function CompanyLink({ company, onOpen, className = '' }: { company: Company; onOpen: () => void; className?: string }) {
  const initial = company.name?.trim().charAt(0) || 'ش';
  return (
    <button
      type="button"
      onClick={onOpen}
      className={`flex w-full items-center gap-3 rounded-2xl border border-slate-100 bg-[#f7f9f8] p-2.5 text-right transition active:scale-[0.99] ${className}`}
      aria-label={`كل منتجات ${company.name}`}
    >
      <span className="flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-white ring-1 ring-black/[0.04]">
        {company.logo_url
          ? <img src={company.logo_url} alt="" className="h-full w-full object-contain p-1" loading="lazy" onError={event => { event.currentTarget.style.display = 'none'; }} />
          : <span className="text-lg font-black text-[#005931]">{initial}</span>}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-[11px] font-semibold text-slate-500">من إنتاج</span>
        <strong className="block truncate text-sm font-black text-slate-900">{company.name}</strong>
      </span>
      <span className="flex shrink-0 items-center gap-0.5 text-xs font-bold text-[#005931]">كل منتجاتها<ChevronLeft size={16} /></span>
    </button>
  );
}
