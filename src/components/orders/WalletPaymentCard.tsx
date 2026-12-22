import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, Clock3, ImageUp, type LucideIcon } from 'lucide-react';
import { useToast } from '@/hooks/use-toast';
import { getMyWalletPaymentStatus, RECEIPT_MAX_BYTES, RECEIPT_TYPES, uploadPaymentReceipt, type WalletPaymentStatus } from '@/lib/paymentReceipt';

const money = (value: number) => new Intl.NumberFormat('ar-EG', { maximumFractionDigits: 2 }).format(Number(value || 0));

const COPY: Record<WalletPaymentStatus['state'], { icon: LucideIcon; title: string; text: (due: string) => string; box: string; upload?: string }> = {
  confirmed: { icon: CheckCircle2, title: 'الدفع اتأكد', text: due => `وصلنا ${due} ج.م، شكرًا ليك.`, box: 'border-emerald-200 bg-emerald-50 text-emerald-900' },
  checking: { icon: Clock3, title: 'بنتأكد من التحويل', text: () => 'صورتك وصلت. هنأكد الدفع أول ما التحويل يوصلنا.', box: 'border-[#f1d78a] bg-[#fffaeb] text-gray-900' },
  review: { icon: Clock3, title: 'التحويل بيتراجع', text: () => 'المحل بيراجع التحويل بنفسه. مش محتاج تحوّل تاني.', box: 'border-[#f1d78a] bg-[#fffaeb] text-gray-900', upload: 'ابعت صورة تانية' },
  unclear: { icon: ImageUp, title: 'الصورة مش واضحة', text: () => 'رقم العملية مش واضح في الصورة. ابعت صورة أوضح، أو استنى وهنراجعها إحنا. مش محتاج تحوّل تاني.', box: 'border-[#f1d78a] bg-[#fffaeb] text-gray-900', upload: 'ابعت صورة أوضح' },
  no_receipt: { icon: ImageUp, title: 'ابعت صورة التحويل', text: due => `بعد ما تحوّل ${due} ج.م، ابعت صورة يكون ظاهر فيها رقم العملية والمبلغ.`, box: 'border-[#f1d78a] bg-[#fffaeb] text-gray-900', upload: 'اختار الصورة' },
};

/** Where the wallet transfer of one order stands, with a way to send a clearer photo. Hidden for other payment methods. */
export default function WalletPaymentCard({ orderId }: { orderId: string }) {
  const { toast } = useToast();
  const client = useQueryClient();
  const [uploading, setUploading] = useState(false);
  const { data } = useQuery({
    queryKey: ['wallet-payment', orderId],
    queryFn: () => getMyWalletPaymentStatus(orderId),
    retry: false,
    staleTime: 10_000,
    refetchInterval: query => query.state.data && query.state.data.state !== 'confirmed' ? 20_000 : false,
  });
  if (!data) return null;
  const copy = COPY[data.state];
  const Icon = copy.icon;

  const send = async (file?: File) => {
    if (!file || uploading) return;
    if (!RECEIPT_TYPES.includes(file.type) || file.size > RECEIPT_MAX_BYTES) {
      toast({ title: 'الصورة لازم تكون JPG أو PNG أو WEBP وأقل من 5 ميجا', variant: 'destructive' });
      return;
    }
    setUploading(true);
    try {
      await uploadPaymentReceipt(file, orderId);
      toast({ title: 'الصورة وصلتنا', description: 'هنراجعها ونأكد الدفع.' });
      await client.invalidateQueries({ queryKey: ['wallet-payment', orderId] });
    } catch {
      toast({ title: 'تعذر رفع الصورة', description: 'حاول مرة تانية.', variant: 'destructive' });
    } finally {
      setUploading(false);
    }
  };

  return (
    <section className={`rounded-[22px] border p-4 text-right ${copy.box}`} dir="rtl" role="status">
      <div className="flex items-start gap-3">
        <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-[#005931] text-[#FFC120]"><Icon size={19} /></span>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-black">{copy.title}</p>
          <p className="mt-0.5 text-xs leading-6">{copy.text(money(data.due))}</p>
          {data.reference && <p className="mt-1 text-xs">رقم العملية: <bdi className="break-all font-mono font-bold">{data.reference}</bdi></p>}
        </div>
      </div>
      {copy.upload && (
        <label className={`mt-3 flex min-h-[48px] cursor-pointer items-center justify-center gap-2 rounded-2xl bg-[#005931] px-4 text-sm font-black text-white focus-within:ring-2 focus-within:ring-[#FFC120] ${uploading ? 'pointer-events-none opacity-60' : ''}`}>
          <ImageUp size={18} />{uploading ? 'بنرفع الصورة…' : copy.upload}
          <input type="file" accept={RECEIPT_TYPES.join(',')} className="sr-only" disabled={uploading}
            onChange={event => { void send(event.target.files?.[0]); event.target.value = ''; }} />
        </label>
      )}
    </section>
  );
}
