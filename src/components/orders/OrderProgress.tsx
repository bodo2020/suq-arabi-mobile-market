const PROGRESS_STEPS = [
  { label: 'اتأكد', statuses: ['pending', 'confirmed'] },
  { label: 'بيتجهز', statuses: ['preparing', 'ready'] },
  { label: 'خرج', statuses: ['shipped'] },
  { label: 'وصل', statuses: ['delivered'] },
];

/** Four-step progress bar: confirmed, preparing, out for delivery, delivered. */
export default function OrderProgress({ status, className = 'mt-4' }: { status: string; className?: string }) {
  const current = Math.max(0, PROGRESS_STEPS.findIndex(step => step.statuses.includes(status)));
  return (
    <ol className={`${className} grid grid-cols-4 gap-1.5`} aria-label="مراحل الطلب">
      {PROGRESS_STEPS.map((step, index) => {
        const done = index < current;
        const isActive = index === current;
        return (
          <li key={step.label} className="min-w-0" aria-current={isActive ? 'step' : undefined}>
            <span className={`block h-1.5 rounded-full ${done || isActive ? 'bg-[#005931]' : 'bg-[#e3ece6] dark:bg-white/10'} ${isActive ? 'animate-pulse' : ''}`} />
            <span className={`mt-1.5 block truncate text-center text-[11px] font-bold ${isActive ? 'text-[#005931] dark:text-[#8fe0b4]' : done ? 'text-slate-600' : 'text-slate-400'}`}>
              {step.label}
            </span>
          </li>
        );
      })}
    </ol>
  );
}
