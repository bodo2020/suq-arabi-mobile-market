import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase, getCurrentDeliveryBranchId } from '@/lib/supabase';
import { appNavigate } from '@/lib/appNavigation';
import { useToast } from '@/hooks/use-toast';

export type BackInStockReminderRow = {
  id: string;
  product_id: string;
  variant_id: string | null;
  delivery_branch_id: string;
  created_at: string;
};

export type BackInStockReminderResult = {
  active: boolean;
  available: boolean;
  reminder_id?: string;
};

export const backInStockReminderKey = (productId: string, variantId?: string | null) =>
  variantId ? `variant:${variantId}` : `product:${productId}`;

export async function getMyBackInStockReminders(deliveryBranchId: string): Promise<BackInStockReminderRow[]> {
  const { data, error } = await (supabase as any).rpc('get_my_back_in_stock_reminders_v1', {
    p_delivery_branch_id: deliveryBranchId,
  });
  if (error) throw error;
  return Array.isArray(data) ? data as BackInStockReminderRow[] : [];
}

export async function setBackInStockReminder(input: {
  productId: string;
  variantId?: string | null;
  deliveryBranchId: string;
  enabled: boolean;
}): Promise<BackInStockReminderResult> {
  const { data, error } = await (supabase as any).rpc('set_back_in_stock_reminder_v1', {
    p_product_id: input.productId,
    p_variant_id: input.variantId || null,
    p_delivery_branch_id: input.deliveryBranchId,
    p_enabled: input.enabled,
  });
  if (error) throw error;
  return (data || { active: false, available: false }) as BackInStockReminderResult;
}

const remindersQueryKey = ['back-in-stock-reminders'] as const;

/**
 * Reminder state and toggle for one product card or detail page. One shared request per branch for all cards, and only
 * once some unavailable product asks (enabled). Signed-out customers are sent to sign in.
 */
export function useBackInStockReminder(productId: string, variantId: string | null, enabled: boolean) {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const [pending, setPending] = useState(false);
  const { data } = useQuery({
    queryKey: remindersQueryKey,
    enabled,
    staleTime: 5 * 60_000,
    queryFn: async () => {
      const { data: session } = await supabase.auth.getSession();
      const branchId = session.session ? await getCurrentDeliveryBranchId() : null;
      const rows = branchId ? await getMyBackInStockReminders(branchId) : [];
      return { branchId, keys: new Set(rows.map(r => backInStockReminderKey(r.product_id, r.variant_id))) };
    },
  });
  const key = backInStockReminderKey(productId, variantId);
  const active = Boolean(data?.keys.has(key));

  const toggle = async () => {
    if (pending) return;
    const { data: session } = await supabase.auth.getSession();
    if (!session.session) { appNavigate('/phone-login'); return; }
    const branchId = data?.branchId || await getCurrentDeliveryBranchId();
    if (!branchId) {
      toast({ title: 'اختار عنوان التوصيل', description: 'لازم نعرف فرعك علشان نبلغك وقت توفر المنتج.' });
      return;
    }
    setPending(true);
    try {
      const result = await setBackInStockReminder({ productId, variantId, deliveryBranchId: branchId, enabled: !active });
      queryClient.setQueryData(remindersQueryKey, (old: typeof data) => {
        const keys = new Set(old?.keys);
        if (result.active) keys.add(key); else keys.delete(key);
        return { branchId, keys };
      });
      toast(result.available
        ? { title: 'المنتج متوفر دلوقتي', description: 'حدّث الصفحة وضيفه للشنطة.' }
        : result.active
          ? { title: 'التذكير اتفعل', description: 'هنبلغك أول ما المنتج يرجع متوفر في فرعك.' }
          : { title: 'التذكير اتلغى', description: 'مش هنبعت تنبيه توفر للمنتج ده.' });
    } catch (error) {
      console.error('Unable to update back-in-stock reminder:', error);
      toast({ title: 'معرفناش نحفظ التذكير', description: 'جرّب تاني بعد شوية.', variant: 'destructive' });
    } finally {
      setPending(false);
    }
  };

  return { active, pending, toggle };
}
