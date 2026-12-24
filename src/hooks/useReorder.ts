import { useCallback, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useCart } from '@/contexts/useCart';
import { useToast } from '@/hooks/use-toast';
import { productsCount } from '@/lib/arabicCount';
import { getProductsByIds } from '@/lib/branchProductIds';
import { planReorder, reorderableIds, type PastItem } from '@/lib/reorder';

const listNames = (names: string[]) => names.length <= 2
  ? names.join('، ')
  : `${names.slice(0, 2).join('، ')} و${productsCount(names.length - 2)} كمان`;

/** "اطلبه تاني": puts a past order in the bag with today's prices and stock, then opens the bag. */
export function useReorder() {
  const { items: bag, addToCart, isInitialized } = useCart();
  const { toast } = useToast();
  const navigate = useNavigate();
  const [busyId, setBusyId] = useState<string | null>(null);

  const reorder = useCallback(async (orderId: string, items: PastItem[]) => {
    if (busyId || !isInitialized) return;
    setBusyId(orderId);
    try {
      const plan = planReorder(items, await getProductsByIds(reorderableIds(items)), bag);
      if (!plan.add.length && !plan.already) {
        toast({ title: 'المنتجات دي مش متوفرة دلوقتي', description: 'أول ما ترجع هتلاقيها في مكانها.', variant: 'destructive' });
        return;
      }
      for (const line of plan.add) {
        const bulkName = line.is_bulk ? String(line.product.bulk_name || '').trim() : '';
        const bulkImage = line.is_bulk ? String(line.product.bulk_image_url || '').trim() : '';
        addToCart({
          ...line.product,
          name: bulkName || line.product.name,
          image_urls: bulkImage ? [bulkImage] : line.product.image_urls,
          quantity: line.quantity,
          is_bulk: line.is_bulk,
          ...(line.weighted ? { unit_of_measure: 'weight' } : {}),
        });
      }
      const notes = [
        plan.missing.length ? `مش متوفر دلوقتي: ${listNames(plan.missing)}.` : '',
        plan.short.length ? `الكمية أقل من المرة اللي فاتت: ${listNames(plan.short)}.` : '',
      ].filter(Boolean);
      toast({
        title: plan.add.length ? `حطينا ${productsCount(plan.add.length)} في الشنطة` : 'الطلب ده في الشنطة خلاص',
        description: notes.join(' ') || 'بأسعار النهارده. راجعهم وكمّل الطلب.',
      });
      navigate('/cart');
    } catch {
      toast({ title: 'معرفناش نجهّز الطلب', description: 'راجع النت وجرّب تاني.', variant: 'destructive' });
    } finally {
      setBusyId(null);
    }
  }, [addToCart, bag, busyId, isInitialized, navigate, toast]);

  return { reorder, busyId, ready: isInitialized };
}
