import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import BoughtTogetherRail from '@/components/sections/BoughtTogetherRail';
import { useQueryClient } from '@tanstack/react-query';
import { useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { readProductBrowseState } from '@/lib/productBrowsing';
import { prepareProductBrowseImages } from '@/lib/productImagePipeline';
import { prefersReducedProductMotion } from '@/lib/productSheetMotion';
import ProductSwipePeek from '@/components/product/ProductSwipePeek';
import CompanyLink from '@/components/product/CompanyLink';
import { productCardImage } from '@/lib/productCardImage';
import { useIsMobile } from '@/hooks/use-mobile';
import { Bell, BellRing, Check, ImageIcon, Loader2, Minus, Package, Plus, Scale, Share2, ShoppingCart, Trash2, X } from 'lucide-react';
import { SHEET_GALLERY, SHEET_IMAGE, SHEET_ROUND_BUTTON } from '@/components/product/productSheetLayout';
import TopNavBar from '@/components/layout/TopNavBar';
import MainLayout from '@/components/layout/MainLayout';
import ProductStructuredData from '@/components/seo/ProductStructuredData';
import BreadcrumbStructuredData from '@/components/seo/BreadcrumbStructuredData';
import SEOHead from '@/components/seo/SEOHead';
import FavoriteButton from '@/components/ui/FavoriteButton';
import WeightSelector from '@/components/ui/LazyWeightSelector';
import {
  detailCompanyKey, detailProductKey, detailRelatedKey, fetchDetailProduct,
  getCachedDetailProduct, prefetchAdjacentProductDetails, PRODUCT_DETAIL_GC_MS, PRODUCT_DETAIL_STALE_MS, seedProductBrowseCache, warmAdjacentProductPages,
} from '@/lib/productDetailCache';
import { Button } from '@/components/ui/button';
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from '@/components/ui/accordion';
import { useToast } from '@/hooks/use-toast';
import { useCart } from '@/contexts/useCart';
import { Product, getRelatedProducts, getCompanyById, Company } from '@/lib/supabase';
import { formatWeightAmount, hasBulkPurchase, isWeightedProduct, productUnitPrice, productWeightStepGrams } from '@/lib/productPurchase';
import '@/components/ui/product-badges.css';
import { useIsBestSeller } from '@/hooks/useBestSellers';
import { useProductSoldTier } from '@/hooks/useProductSoldTier';
import { useBackInStockReminder } from '@/services/backInStockReminders';

const ProductSuggestions = React.lazy(() => import('@/components/product/ProductSuggestions'));

const money = (value: number) => Number(value || 0).toLocaleString('ar-EG', { maximumFractionDigits: 2 });

const ProductDetail = () => {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const isMobile = useIsMobile();
  const location = useLocation();
  const inCatalogOverlay = isMobile && Boolean((location.state as { backgroundLocation?: unknown } | null)?.backgroundLocation);
  // The underlying catalog already renders MainLayout and bottom navigation.
  // Don't mount a second layout or its fade-in animation above the catalog.
  const DetailShell = inCatalogOverlay ? React.Fragment : MainLayout;
  const browse = useMemo(() => readProductBrowseState(location.state), [location.state]);
  // Switching between retail and bulk keeps browsing anchored to the original item.
  const exactBrowseIndex = browse?.paths.indexOf(location.pathname + location.search) ?? -1;
  const browseIndex = exactBrowseIndex >= 0
    ? exactBrowseIndex
    : (browse?.paths.findIndex(path => path.split('?')[0] === location.pathname) ?? -1);
  const canSwipePrevious = browseIndex > 0;
  const canSwipeNext = browseIndex >= 0 && browseIndex < (browse?.paths.length ?? 0) - 1;
  const sheetTouch = useRef<{ x: number; y: number; at: number; axis: 'pending' | 'vertical' | 'horizontal' | 'dismiss'; fromTop: boolean } | null>(null);
  const backdropRef = useRef<HTMLDivElement>(null);
  const sheetStage = useRef<HTMLDivElement>(null);
  const sheetCardRef = useRef<HTMLElement>(null);
  const dismissGesture = useRef<{ pointerId: number; y: number; at: number } | null>(null);
  const dismissOffset = useRef(0);
  const swipeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const swipeFrame = useRef<number | null>(null);
  const dragFrame = useRef<number | null>(null);
  const dragOffset = useRef(0);
  const pendingSwipeNavigation = useRef<(() => void) | null>(null);
  // Stable peek callback: rendering unrelated product details won't repaint
  // adjacent cards or their already-decoded thumbnails.
  const browseActionRef = useRef<(offset: -1 | 1) => void>(() => {});
  const onPeekOpen = React.useCallback((offset: number) => {
    if (offset === -1 || offset === 1) browseActionRef.current(offset);
  }, []);
  const closeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const closingRef = useRef(false);
  // The entrance is a compositor-only slide driven by --product-dismiss-y
  // (see the entrance effect), so no React re-render happens mid-animation.
  const [sheetVisible] = useState(true);
  const enteredRef = useRef(false);
  const [sheetDragging, setSheetDragging] = useState(false);
  const [swipeAnimating, setSwipeAnimating] = useState(false);
  const [swipeLocked, setSwipeLocked] = useState(false);
  // Keep the incoming *same DOM card* painted over the new detail content for
  // a brief handoff. It fades away only after the next route is committed.
  // This removes the flash of product content rebuilding on every swipe.
  const [handoffPath, setHandoffPath] = useState<string | null>(null);
  const [handoffExiting, setHandoffExiting] = useState(false);
  // All three mounted cards share exactly one translation. Updating the
  // stage's CSS variable moves the *entire sheets*, not their product content.
  // This avoids per-touch React renders and keeps drag 1:1 with the finger.
  // The variables are registered as non-inherited (@property in index.css) and
  // written on each card, so a drag frame restyles 3 elements instead of the
  // whole product sheet subtree (which cost up to ~45ms of style recalc/frame).
  const setCardsVar = (name: '--product-swipe-x' | '--product-dismiss-y', value: string) => {
    sheetStage.current?.querySelectorAll<HTMLElement>('[data-product-center-card], [data-product-swipe-card]')
      .forEach(card => card.style.setProperty(name, value));
  };
  const setSheetOffset = (x: number) => setCardsVar('--product-swipe-x', `${x}px`);
  // Touchmove may fire more often than the screen can paint. Coalesce drag
  // coordinates to one compositor transform write per animation frame.
  const cancelDragFrame = () => {
    if (dragFrame.current !== null) cancelAnimationFrame(dragFrame.current);
    dragFrame.current = null;
  };
  const scheduleSheetOffset = (x: number) => {
    dragOffset.current = x;
    if (dragFrame.current !== null) return;
    dragFrame.current = requestAnimationFrame(() => {
      dragFrame.current = null;
      setSheetOffset(dragOffset.current);
    });
  };
  const setCarouselMotion = (animate: boolean) => {
    const cards = sheetStage.current?.querySelectorAll<HTMLElement>(
      '[data-product-center-card], [data-product-swipe-card]',
    );
    // Apply the transition before the shared X variable changes.
    cards?.forEach(card => {
      card.style.transition = animate && !prefersReducedProductMotion()
        ? 'transform 220ms cubic-bezier(0.22, 1, 0.36, 1)'
        : 'none';
    });
  };
  // Use the exact same Y transition for center and both neighbors.
  // A single --product-dismiss-y variable moves all three as one stack.
  const setDismissMotion = (animate: boolean, duration = 220) => {
    const cards = sheetStage.current?.querySelectorAll<HTMLElement>(
      '[data-product-center-card], [data-product-swipe-card]',
    );
    cards?.forEach(card => {
      card.style.transition = animate && !prefersReducedProductMotion()
        ? `transform ${duration}ms cubic-bezier(0.2, 0.8, 0.2, 1)`
        : 'none';
    });
  };
  const nextCategory = !canSwipeNext ? browse?.nextCategory : undefined;
  const requestedBulk = searchParams.get('unit') === 'bulk';
  const requestedVariantId = searchParams.get('variant');
  const requestedStoreId = searchParams.get('store');

  const [loadedProduct, setProduct] = useState<Product | null>(null);
  const queryClient = useQueryClient();
  // Only the current and two adjacent sheets render; other items stay in cache.
  const rail = useMemo(() => {
    if (!browse || browseIndex < 0 || typeof window === 'undefined') return [];
    const previews = new Map(browse.previews.map(preview => [preview.path, preview]));
    const slides: {
      path: string;
      offset: number;
      preview: (typeof browse.previews)[number];
      product: Product | null;
    }[] = [];
    for (let offset = -1; offset <= 1; offset++) {
      const path = browse.paths[browseIndex + offset];
      const preview = path ? previews.get(path) : undefined;
      if (!path || !preview) continue;
      let cached: Product | null = null;
      try {
        const url = new URL(path, window.location.origin);
        const productId = decodeURIComponent(url.pathname.slice('/product/'.length));
        cached = getCachedDetailProduct(queryClient, productId, url.searchParams.get('store'));
      } catch { /* Keep the catalog preview even if a malformed URL slips in. */ }
      slides.push({ path, offset, preview, product: cached });
    }
    return slides;
  }, [browse, browseIndex, queryClient]);
  // Prefetched data is available during the first render after a swipe, so no
  // in-between loading sheet is shown. Fallback to the current request's state.
  const cachedProduct = getCachedDetailProduct(queryClient, id, requestedStoreId);
  const serverProduct = cachedProduct || (
    loadedProduct?.id === id && (!requestedStoreId || loadedProduct.marketplace_branch_id === requestedStoreId)
      ? loadedProduct
      : null
  );
  const pendingPreview = browse?.previews.find(preview => preview.path === location.pathname + location.search);
  // A browse card is sufficient to paint a smooth incoming sheet, even when
  // the canonical detail request is still in flight. Never use it for checkout.
  const isPreviewOnly = !serverProduct && Boolean(isMobile && browseIndex >= 0 && id && pendingPreview);
  const previewDisplayProduct = useMemo<Product | null>(() => isPreviewOnly ? ({
    id: id!,
    name: pendingPreview!.name || 'المنتج',
    image_urls: pendingPreview!.image ? [pendingPreview!.image] : [],
    price: 0,
    quantity: 0,
    unit_of_measure: 'قطعة',
  } as Product) : null, [id, isPreviewOnly, pendingPreview?.name, pendingPreview?.image]);
  const product: Product | null = serverProduct || previewDisplayProduct;
  const bestSeller = useIsBestSeller(product?.id);
  const soldTier = useProductSoldTier(product?.id);
  const [relatedProducts, setRelatedProducts] = useState<Product[]>([]);
  const [relatedLoading, setRelatedLoading] = useState(false);
  const [extrasForId, setExtrasForId] = useState<string | null>(null);
  const mobileScrollRef = useRef<HTMLDivElement>(null);
  const mobileExtraTriggerRef = useRef<HTMLDivElement>(null);
  const desktopExtraTriggerRef = useRef<HTMLDivElement>(null);
  const shouldLoadExtras = extrasForId === id;
  const [fullResolutionProductId, setFullResolutionProductId] = useState<string | null>(null);
  const [company, setCompany] = useState<Company | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [quantity, setQuantity] = useState(1);
  const [selectedImageIndex, setSelectedImageIndex] = useState(0);
  const [detailWeight, setDetailWeight] = useState(0);
  const [weightOpen, setWeightOpen] = useState(false);
  const [touchStartX, setTouchStartX] = useState<number | null>(null);
  const { addToCart, items, updateQuantity, removeFromCart, isInitialized } = useCart();
  const { toast } = useToast();

  // Fade the incoming preview away only once React Router has committed the
  // selected product. The selected preview is kept in the same keyed rail.
  useEffect(() => {
    if (!handoffPath || location.pathname + location.search !== handoffPath) return;
    const frame = requestAnimationFrame(() => setHandoffExiting(true));
    const timer = window.setTimeout(() => setHandoffPath(null), 240);
    return () => { cancelAnimationFrame(frame); window.clearTimeout(timer); };
  }, [handoffPath, location.pathname, location.search]);

  // Pause background banner work while a catalog sheet is open.
  useEffect(() => {
    const previous = document.body.style.overflow;
    if (isMobile) document.body.style.overflow = 'hidden';
    if (inCatalogOverlay) document.body.dataset.productSheetOpen = 'true';
    return () => {
      document.body.style.overflow = previous;
      if (inCatalogOverlay) delete document.body.dataset.productSheetOpen;
    };
  }, [isMobile, inCatalogOverlay]);

  const closeSheet = () => {
    if (closingRef.current) return;
    closingRef.current = true;
    pendingSwipeNavigation.current = null;
    if (swipeTimer.current) clearTimeout(swipeTimer.current);
    if (swipeFrame.current !== null) cancelAnimationFrame(swipeFrame.current);
    cancelDragFrame();
    const finish = () => {
      closeTimer.current = null;
      if (browse) navigate(-1);
      else navigate('/', { replace: true });
    };
    if (prefersReducedProductMotion()) {
      finish();
      return;
    }
    // All three cards slide down off-screen together and the backdrop fades:
    // transform + opacity on layers that already exist, nothing to repaint.
    setDismissMotion(true, 240);
    setCardsVar('--product-dismiss-y', `${Math.round(window.innerHeight)}px`);
    const backdrop = backdropRef.current;
    if (backdrop) {
      backdrop.style.transition = 'opacity 240ms ease-out';
      backdrop.style.opacity = '0';
    }
    closeTimer.current = setTimeout(finish, 250);
  };

  // ---- Drag down to close -------------------------------------------------
  // Works from the top strip and from anywhere on the sheet while it is
  // scrolled to the top (like native bottom sheets). Finger moves are
  // coalesced to one compositor-only write per frame; the backdrop fades on
  // its own layer instead of repainting the full-screen stage.
  // Recent finger samples; velocity is measured over the last ~100ms so a
  // slow drag never counts as a flick because of one bunched touch event.
  const dismissTrack = useRef<{ y: number; t: number }[]>([]);
  const dismissFrame = useRef<number | null>(null);
  const beginDismiss = (y: number) => {
    dismissOffset.current = 0;
    dismissTrack.current = [{ y, t: performance.now() }];
    setDismissMotion(false);
    sheetStage.current?.querySelectorAll<HTMLElement>('[data-product-center-card], [data-product-swipe-card]')
      .forEach(card => { card.style.willChange = 'transform'; });
    if (backdropRef.current) backdropRef.current.style.transition = 'none';
  };
  const moveDismiss = (pointerY: number, startY: number) => {
    const now = performance.now();
    const track = dismissTrack.current;
    track.push({ y: pointerY, t: now });
    while (track.length > 2 && now - track[0].t > 100) track.shift();
    dismissOffset.current = Math.max(0, Math.min(560, pointerY - startY));
    if (dismissFrame.current !== null) return;
    dismissFrame.current = requestAnimationFrame(() => {
      dismissFrame.current = null;
      const y = dismissOffset.current;
      setCardsVar('--product-dismiss-y', `${y}px`);
      if (backdropRef.current) backdropRef.current.style.opacity = String(Math.max(0, 1 - y / 520));
    });
  };
  const endDismiss = (cancelled = false) => {
    if (dismissFrame.current !== null) cancelAnimationFrame(dismissFrame.current);
    dismissFrame.current = null;
    const dy = dismissOffset.current;
    const track = dismissTrack.current;
    const first = track[0];
    const last = track[track.length - 1];
    const velocity = first && last && last.t - first.t >= 30 && performance.now() - last.t < 120
      ? (last.y - first.y) / (last.t - first.t)
      : 0;
    dismissOffset.current = 0;
    if (!cancelled && (dy > 120 || (dy > 30 && velocity > .45))) {
      closeSheet();
      return;
    }
    // Spring back: cards and backdrop return together.
    setDismissMotion(true, 240);
    if (backdropRef.current) {
      backdropRef.current.style.transition = 'opacity 240ms cubic-bezier(0.2, 0.8, 0.2, 1)';
      backdropRef.current.style.opacity = '1';
    }
    requestAnimationFrame(() => setCardsVar('--product-dismiss-y', '0px'));
    window.setTimeout(() => {
      if (closingRef.current || dismissGesture.current) return;
      sheetStage.current?.querySelectorAll<HTMLElement>(
        '[data-product-center-card], [data-product-swipe-card]',
      ).forEach(card => { card.style.removeProperty('transition'); card.style.removeProperty('will-change'); });
    }, 265);
  };

  const onHeaderPointerDown = (event: React.PointerEvent<HTMLElement>) => {
    if (event.pointerType === 'mouse' || closingRef.current || swipeLocked || weightOpen) return;
    if ((event.target as HTMLElement).closest('button, a, input, textarea')) return;
    dismissGesture.current = { pointerId: event.pointerId, y: event.clientY, at: Date.now() };
    beginDismiss(event.clientY);
    event.currentTarget.setPointerCapture(event.pointerId);
  };

  const onHeaderPointerMove = (event: React.PointerEvent<HTMLElement>) => {
    const gesture = dismissGesture.current;
    if (!gesture || gesture.pointerId !== event.pointerId) return;
    moveDismiss(event.clientY, gesture.y);
  };

  const onHeaderPointerEnd = (event: React.PointerEvent<HTMLElement>, cancelled = false) => {
    const gesture = dismissGesture.current;
    if (!gesture || gesture.pointerId !== event.pointerId) return;
    dismissGesture.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    endDismiss(cancelled);
  };

  // Route changes re-center the newly selected card *before the browser paints*.
  // Suppressing the reset transition avoids the old "slide back" flash.
  useLayoutEffect(() => {
    cancelDragFrame();
    const cards = sheetStage.current?.querySelectorAll<HTMLElement>('[data-product-swipe-card], [data-product-center-card]');
    // Recenter the three *complete card elements* synchronously before
    // routing paints the newly selected product.
    cards?.forEach(card => { card.style.transition = 'none'; });
    setSheetOffset(0);
    if (mobileScrollRef.current) mobileScrollRef.current.scrollTop = 0;
    setSelectedImageIndex(0);
    setSwipeAnimating(false);
    setSwipeLocked(false);
    const frame = requestAnimationFrame(() => {
      cards?.forEach(card => { card.style.removeProperty('transition'); });
    });
    return () => cancelAnimationFrame(frame);
  }, [id, location.search]);

  useEffect(() => () => {
    if (swipeTimer.current) clearTimeout(swipeTimer.current);
    if (swipeFrame.current !== null) cancelAnimationFrame(swipeFrame.current);
    cancelDragFrame();
    if (closeTimer.current) clearTimeout(closeTimer.current);
  }, []);

  const completeSwipeNavigation = () => {
    const action = pendingSwipeNavigation.current;
    if (!action) return;
    pendingSwipeNavigation.current = null;
    if (swipeTimer.current) clearTimeout(swipeTimer.current);
    swipeTimer.current = null;
    action();
  };

  const browseProduct = (offset: -1 | 1) => {
    if (!browse || browseIndex < 0 || weightOpen || swipeLocked || closingRef.current) return;
    // An unfinished opening FLIP must not keep the center card locked while
    // tapping an adjacent peek or flicking immediately after opening.
    const next = browse.paths[browseIndex + offset];
    const destination = next || (offset === 1 ? browse.nextCategory?.path : undefined);
    if (!destination) return;
    // Seed synchronously before the navigation so the next card never waits
    // on its own network request to show image, name or price.
    if (next) seedProductBrowseCache(queryClient, browse.paths, browseIndex + offset);
    cancelDragFrame();
    setSwipeLocked(true);
    setSheetDragging(false);
    setSwipeAnimating(true);
    sheetTouch.current = null;
    setCarouselMotion(true);
    const navigateTo = () => {
      if (next) {
        // Preserve the incoming slide already at the center of the viewport.
        // The same keyed DOM element covers React's detail update, then fades.
        setHandoffPath(next);
        setHandoffExiting(false);
        navigate(next, { replace: true, state: location.state });
      } else {
        navigate(destination);
      }
    };
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      navigateTo();
      return;
    }
    pendingSwipeNavigation.current = navigateTo;
    // Match the actual card width + gutter so the adjacent card lands at 0,
    // rather than stopping early and appearing to jump on route update.
    const cardWidth = sheetStage.current?.querySelector<HTMLElement>('[data-product-center-card]')?.clientWidth
      || Math.min(window.innerWidth * .92, 680);
    const distance = cardWidth + 8;
    if (swipeFrame.current !== null) cancelAnimationFrame(swipeFrame.current);
    swipeFrame.current = requestAnimationFrame(() => {
      swipeFrame.current = null;
      setSheetOffset(offset === 1 ? -distance : distance);
    });
    // A fallback for hidden-tab and cancelled transitions; the normal path is
    // the center card's transform transitionend event.
    if (swipeTimer.current) clearTimeout(swipeTimer.current);
    swipeTimer.current = setTimeout(completeSwipeNavigation, 330);
  };

  browseActionRef.current = browseProduct;

  const startSheetSwipe = (event: React.TouchEvent<HTMLDivElement>) => {
    const touch = event.touches[0];
    if (!touch || weightOpen || swipeLocked || closingRef.current || !sheetVisible) return;
    const target = event.target as HTMLElement;
    // Preserve normal vertical scrolling and nested recommendation rails.
    if (target.closest('[data-product-recommendations]')) return;
    if (target.closest('button,a,input,textarea,select,[role="button"],summary')) return;
    sheetTouch.current = {
      x: touch.clientX,
      y: touch.clientY,
      at: Date.now(),
      axis: 'pending',
      fromTop: (mobileScrollRef.current?.scrollTop ?? 0) <= 0,
    };
    setCarouselMotion(false);
  };

  const moveSheetSwipe = (event: React.TouchEvent<HTMLDivElement>) => {
    const start = sheetTouch.current;
    const touch = event.touches[0];
    if (!start || !touch || weightOpen || swipeLocked) return;
    const dx = touch.clientX - start.x;
    const dy = touch.clientY - start.y;
    if (start.axis === 'pending') {
      if (Math.abs(dx) < 9 && Math.abs(dy) < 9) return;
      start.axis = Math.abs(dx) >= Math.abs(dy) * 1.2
        ? 'horizontal'
        // Pulling down while already at the top drags the sheet closed.
        : dy > 0 && start.fromTop && !closingRef.current ? 'dismiss' : 'vertical';
      if (start.axis === 'dismiss') beginDismiss(start.y);
      if (start.axis === 'horizontal') {
        setSheetDragging(true);
        setSwipeAnimating(false);
      }
    }
    if (start.axis === 'dismiss') {
      moveDismiss(touch.clientY, start.y);
      return;
    }
    if (start.axis !== 'horizontal') return;
    // The main photo belongs to this card: swiping across it moves the
    // *entire product* as well. Additional images are still available by
    // tapping the gallery indicators; gallery swipes no longer trap a card.
    const allowed = dx < 0 ? (canSwipeNext || Boolean(nextCategory)) : canSwipePrevious;
    const max = Math.min(window.innerWidth * .92, 700);
    const distance = allowed ? Math.max(-max, Math.min(max, dx)) : dx * .12;
    scheduleSheetOffset(distance);
  };

  const finishSheetSwipe = (event: React.TouchEvent<HTMLDivElement>) => {
    const start = sheetTouch.current;
    sheetTouch.current = null;
    const end = event.changedTouches[0];
    if (start?.axis === 'dismiss') {
      endDismiss();
      return;
    }
    if (!start || !end || weightOpen || swipeLocked || start.axis !== 'horizontal') return;
    const dx = end.clientX - start.x;
    const dy = end.clientY - start.y;
    const elapsed = Math.max(1, Date.now() - start.at);
    const fastFlick = Math.abs(dx) >= 27 && Math.abs(dx) / elapsed >= .5;
    const cardWidth = sheetCardRef.current?.clientWidth || window.innerWidth * .92;
    const enoughDistance = Math.abs(dx) >= Math.min(85, cardWidth * .22);
    if ((enoughDistance || fastFlick) && Math.abs(dx) >= Math.abs(dy) * 1.2) {
      const offset = dx < 0 ? 1 : -1;
      if ((offset === 1 && (canSwipeNext || nextCategory)) || (offset === -1 && canSwipePrevious)) {
        browseProduct(offset);
        return;
      }
    }
    // Cancelled/incomplete flick: every card eases back to its original slot.
    cancelDragFrame();
    setSheetDragging(false);
    setSwipeAnimating(true);
    setCarouselMotion(true);
    if (swipeFrame.current !== null) cancelAnimationFrame(swipeFrame.current);
    swipeFrame.current = requestAnimationFrame(() => {
      swipeFrame.current = null;
      setSheetOffset(0);
    });
  };

  const weighted = product ? isWeightedProduct(product) : false;
  const bulkAvailable = product ? hasBulkPurchase(product) : false;
  const variantMatches = !requestedVariantId || product?.bulk_variant_id === requestedVariantId;
  const bulkMode = Boolean(product && requestedBulk && bulkAvailable && variantMatches);
  const unitPrice = product ? productUnitPrice(product) : 0;
  const pack = product ? Math.max(1, Number(product.bulk_quantity || 1)) : 1;
  const packNumber = String(Math.max(1, Math.trunc(pack)));
  const bulkImageUrl = product ? String(product.bulk_image_url || '').trim() : '';
  const bulkUnitType = product
    ? (String((product as Product & { bulk_variant_type?: string | null }).bulk_variant_type || '').trim() || 'جملة')
    : 'جملة';
  const displayName = product
    ? bulkMode
      ? (String(product.bulk_name || '').trim() || product.name)
      : product.name
    : '';
  const favoriteVariantId = bulkMode ? product?.bulk_variant_id || null : null;
  const stock = Math.max(0, Number(product?.quantity || 0));
  const maxRegularQuantity = Math.floor(stock);
  const maxBulkQuantity = Math.floor(stock / pack);
  const weightStep = product && weighted ? productWeightStepGrams(product) : 0;
  const maxWeight = weighted ? Math.floor(stock * 1000) : 0;
  const listingId = product?.marketplace_listing_id || null;
  const regularCartItem = items.find(item => item.product.id === id && (item.marketplace_listing_id || null) === listingId && !item.is_bulk && item.unit_of_measure !== 'weight');
  const weightedCartItem = items.find(item => item.product.id === id && (item.marketplace_listing_id || null) === listingId && !item.is_bulk && item.unit_of_measure === 'weight');
  const bulkCartItem = items.find(item => item.product.id === id && (item.marketplace_listing_id || null) === listingId && item.is_bulk);
  const activeCartItem = isPreviewOnly ? undefined : bulkMode ? bulkCartItem : weighted ? weightedCartItem : regularCartItem;
  const currentWeight = weighted && product
    ? Math.min(maxWeight || weightStep, Math.max(1, Math.round(Number(weightedCartItem?.quantity || detailWeight || weightStep))))
    : 0;
  const displayPrice = product
    ? bulkMode
      ? Number(product.bulk_price || 0)
      : weighted
        ? unitPrice * currentWeight / 1000
        : unitPrice
    : 0;
  const originalWeightedPrice = product && weighted
    ? Number(product.price || 0) * currentWeight / 1000
    : 0;
  // Carton: shown as an offer against buying the same pieces one by one.
  const regularPrice = bulkMode ? unitPrice * pack : Number(product?.price || 0);
  const comparedPrice = bulkMode ? Number(product?.bulk_price || 0) : unitPrice;
  const discount = regularPrice > comparedPrice && comparedPrice > 0
    ? Math.round((1 - comparedPrice / regularPrice) * 100)
    : 0;
  const unavailable = isPreviewOnly || (bulkMode ? maxBulkQuantity <= 0 : weighted ? maxWeight <= 0 : maxRegularQuantity <= 0);
  const limitedStock = !weighted && !unavailable && (bulkMode ? maxBulkQuantity : maxRegularQuantity) <= 5;
  // Out of stock (not just still loading): no price, a "tell me when it's back" button instead of buying.
  const outOfStock = unavailable && !isPreviewOnly;
  const reminder = useBackInStockReminder(product?.id || '', favoriteVariantId, outOfStock && Boolean(product));
  const stockLeft = bulkMode ? maxBulkQuantity : maxRegularQuantity;

  useEffect(() => {
    if (!id) return;
    let active = true;
    const cached = getCachedDetailProduct(queryClient, id, requestedStoreId);
    setLoading(!cached);
    setLoadError(false);
    setProduct(cached);
    setSelectedImageIndex(0);
    // Restore the already-warmed supplementary sections before the route paints.
    setRelatedProducts(cached
      ? queryClient.getQueryData<Product[]>(detailRelatedKey(cached)) || []
      : []);
    setCompany(cached?.company_id
      ? queryClient.getQueryData<Company>(detailCompanyKey(cached.company_id)) || null
      : null);
    setQuantity(1);
    setDetailWeight(cached && isWeightedProduct(cached) ? productWeightStepGrams(cached) : 0);

    void queryClient.fetchQuery({
      queryKey: detailProductKey(id, requestedStoreId),
      queryFn: () => fetchDetailProduct(id, requestedStoreId),
      staleTime: PRODUCT_DETAIL_STALE_MS,
      gcTime: PRODUCT_DETAIL_GC_MS,
    }).then(data => {
      if (!active) return;
      setProduct(data);
      if (isWeightedProduct(data)) setDetailWeight(productWeightStepGrams(data));
    }).catch(error => {
      console.error('Error fetching product:', error);
      if (active) setLoadError(true);
    }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [id, requestedStoreId, queryClient]);

  useEffect(() => {
    if (!browse || browseIndex < 0 || !isMobile) return;
    prepareProductBrowseImages(browse.previews, browse.paths, browseIndex);
    warmAdjacentProductPages(queryClient, browse.paths, browseIndex);
    // Prefetch data without re-rendering visible sheets
    // in the middle of the gesture. New cache entries are consumed on the next
    // selected index; the catalog preview already paints adjacent cards.
    const timer = window.setTimeout(() => {
      void prefetchAdjacentProductDetails(queryClient, browse.paths, browseIndex);
    }, 90);
    return () => window.clearTimeout(timer);
  }, [browse, browseIndex, queryClient, isMobile]);

  // Entrance: all three cards slide up from below together while the
  // backdrop fades in. Positioned off-screen before the first paint, then
  // animated by changing one non-inherited variable per card (no re-render).
  useLayoutEffect(() => {
    if (!product || !isMobile || enteredRef.current || closingRef.current) return;
    enteredRef.current = true;
    if (prefersReducedProductMotion()) return;
    const backdrop = backdropRef.current;
    setDismissMotion(false);
    setCardsVar('--product-dismiss-y', `${Math.round(window.innerHeight * .9)}px`);
    if (backdrop) { backdrop.style.transition = 'none'; backdrop.style.opacity = '0'; }
    let second = 0;
    const first = requestAnimationFrame(() => {
      second = requestAnimationFrame(() => {
        setDismissMotion(true, 340);
        setCardsVar('--product-dismiss-y', '0px');
        if (backdrop) {
          backdrop.style.transition = 'opacity 280ms ease-out';
          backdrop.style.opacity = '1';
        }
      });
    });
    const settle = window.setTimeout(() => {
      if (closingRef.current || dismissGesture.current) return;
      sheetStage.current?.querySelectorAll<HTMLElement>('[data-product-center-card], [data-product-swipe-card]')
        .forEach(card => card.style.removeProperty('transition'));
    }, 380);
    return () => { cancelAnimationFrame(first); cancelAnimationFrame(second); window.clearTimeout(settle); };
  }, [Boolean(product), isMobile]);

  // Only begin secondary network work once the user gets near the bottom of
  // the sheet (or the lower section on desktop). The hero renders independently.
  useEffect(() => {
    if (!product || isPreviewOnly || !id || shouldLoadExtras) return;
    const target = isMobile ? mobileExtraTriggerRef.current : desktopExtraTriggerRef.current;
    if (!target) return;
    if (typeof IntersectionObserver === 'undefined') {
      setExtrasForId(id);
      return;
    }
    const observer = new IntersectionObserver(entries => {
      if (entries.some(entry => entry.isIntersecting)) {
        setExtrasForId(id);
        observer.disconnect();
      }
    }, {
      root: isMobile ? mobileScrollRef.current : null,
      rootMargin: '140px 0px',
    });
    observer.observe(target);
    return () => observer.disconnect();
  }, [id, product, isMobile, shouldLoadExtras, isPreviewOnly]);

  useEffect(() => {
    if (!product || isPreviewOnly || !shouldLoadExtras) return;
    let active = true;
    const relatedKey = detailRelatedKey(product);
    const companyKey = product.company_id ? detailCompanyKey(product.company_id) : null;
    const cachedRelated = queryClient.getQueryData<Product[]>(relatedKey);
    setRelatedProducts(cachedRelated || []);
    setRelatedLoading(!cachedRelated);
    setCompany(companyKey ? queryClient.getQueryData<Company>(companyKey) || null : null);

    // Keep networking out of the first animation frames. Every request is
    // non-blocking, and late results from a prior product are ignored.
    const timer = window.setTimeout(() => {
      void queryClient.fetchQuery({
        queryKey: relatedKey,
        queryFn: () => getRelatedProducts(product),
        staleTime: PRODUCT_DETAIL_STALE_MS,
        gcTime: PRODUCT_DETAIL_GC_MS,
      }).then(related => {
        if (active) setRelatedProducts(related);
      }).catch(() => {
        if (active) setRelatedProducts([]);
      }).finally(() => {
        if (active) setRelatedLoading(false);
      });
      if (companyKey) {
        void queryClient.fetchQuery({
          queryKey: companyKey,
          queryFn: () => getCompanyById(product.company_id),
          staleTime: PRODUCT_DETAIL_STALE_MS,
          gcTime: PRODUCT_DETAIL_GC_MS,
        }).then(data => { if (active) setCompany(data); }).catch(() => {});
      }
    }, isMobile ? 320 : 0);
    return () => { active = false; window.clearTimeout(timer); };
  }, [product, queryClient, isMobile, shouldLoadExtras, isPreviewOnly]);

  // Use the small card image for the entrance animation; load full resolution
  // only after the sheet has settled, never before the user sees name/price.
  useEffect(() => {
    // The catalog preview must remain light while canonical details are pending.
    if (!product || isPreviewOnly) return;
    const timer = window.setTimeout(() => setFullResolutionProductId(id || null), isMobile ? 500 : 0);
    return () => window.clearTimeout(timer);
  }, [id, isMobile, isPreviewOnly, serverProduct]);

  const images = useMemo(() => {
    if (!product) return [];
    if (isPreviewOnly) return product.image_urls?.filter(Boolean) || [];
    if (bulkMode) return bulkImageUrl ? [bulkImageUrl] : [];
    return product.image_urls?.filter(Boolean) || [];
  }, [product, bulkMode, bulkImageUrl, isPreviewOnly]);
  const activeImageIndex = Math.min(selectedImageIndex, Math.max(0, images.length - 1));

  // Stable list so the memoized suggestions rail (many product cards) is not
  // re-rendered by unrelated swipe/drag state updates.
  const suggestionProducts = useMemo(
    () => relatedProducts.filter(item => item.id !== product?.id && (!requestedStoreId || item.marketplace_branch_id === requestedStoreId)),
    [relatedProducts, product?.id, requestedStoreId],
  );

  const structuredProduct = useMemo(() => {
    if (!product || !bulkMode) return product;
    return {
      ...product,
      name: displayName,
      price: Number(product.bulk_price || 0),
      offer_price: undefined,
      image_urls: bulkImageUrl ? [bulkImageUrl] : [],
    } as Product;
  }, [product, bulkMode, displayName, bulkImageUrl]);

  useEffect(() => {
    setSelectedImageIndex(0);
  }, [bulkMode]);

  const notifyAdded = () => toast({ title: 'تمت الإضافة', description: `اتضاف ${displayName || 'المنتج'} للشنطة.` });

  const openRegular = () => {
    if (!product) return;
    navigate(`/product/${product.id}${requestedStoreId ? `?store=${encodeURIComponent(requestedStoreId)}` : ''}`, { replace: true, state: location.state });
  };

  const openBulk = () => {
    if (!product || !bulkAvailable) return;
    const variant = product.bulk_variant_id ? `&variant=${encodeURIComponent(product.bulk_variant_id)}` : '';
    navigate(`/product/${product.id}?unit=bulk${variant}${requestedStoreId ? `&store=${encodeURIComponent(requestedStoreId)}` : ''}`, { replace: true, state: location.state });
  };

  const addRegular = () => {
    if (!product || !isInitialized || unavailable) return;
    const safeQuantity = Math.min(quantity, maxRegularQuantity);
    const result = addToCart({ ...product, price: product.price, quantity: safeQuantity, is_bulk: false });
    if (result === 'added') {
      setQuantity(1);
      notifyAdded();
    }
  };

  const addBulk = () => {
    if (!product || !isInitialized || !bulkMode || unavailable) return;
    const result = addToCart({
      ...product,
      name: displayName,
      image_urls: bulkImageUrl ? [bulkImageUrl] : product.image_urls,
      price: product.price,
      quantity: 1,
      is_bulk: true,
    });
    if (result === 'added') notifyAdded();
  };

  const changePieceQuantity = (bulk: boolean, delta: number) => {
    if (!product || !isInitialized) return;
    const item = bulk ? bulkCartItem : regularCartItem;
    if (!item) return;
    const max = bulk ? maxBulkQuantity : maxRegularQuantity;
    const next = item.quantity + delta;
    if (next <= 0) {
      removeFromCart(product.id, bulk, listingId);
      return;
    }
    updateQuantity(product.id, Math.min(max, next), bulk, listingId);
  };

  const applyWeight = (grams: number) => {
    if (!product || !weighted || !isInitialized || maxWeight <= 0) return;
    const next = Math.min(maxWeight, Math.max(1, Math.round(grams)));
    setDetailWeight(next);
    if (weightedCartItem) {
      updateQuantity(product.id, next, false, listingId);
    } else {
      const result = addToCart({
        ...product,
        quantity: next,
        price: product.price,
        unit_of_measure: 'weight',
        is_bulk: false,
      });
      if (result === 'added') notifyAdded();
    }
  };

  const changeWeight = (delta: number) => {
    if (!product || !weightedCartItem || !isInitialized) return;
    const next = currentWeight + delta * weightStep;
    if (next <= 0 || (delta < 0 && currentWeight <= weightStep)) {
      removeFromCart(product.id, false, listingId);
      return;
    }
    updateQuantity(product.id, Math.min(maxWeight, next), false, listingId);
  };

  const handleShare = async () => {
    if (!product) return;
    const { getCurrentUrl } = await import('@/utils/urlUtils');
    const shareUrl = getCurrentUrl();

    if (navigator.share) {
      try {
        await navigator.share({ title: displayName, text: product.description || '', url: shareUrl });
        return;
      } catch (error) {
        if ((error as { name?: string })?.name === 'AbortError') return;
      }
    }

    try {
      await navigator.clipboard.writeText(shareUrl);
      toast({ title: 'تم النسخ', description: 'تم نسخ رابط المنتج.' });
    } catch {
      toast({ title: 'تعذر النسخ', description: 'حاول مرة تانية.', variant: 'destructive' });
    }
  };

  const goToImage = (direction: 1 | -1) => {
    if (images.length <= 1) return;
    setSelectedImageIndex(current => (current + direction + images.length) % images.length);
  };

  const finishSwipe = (endX: number) => {
    if (touchStartX === null) return;
    const distance = endX - touchStartX;
    if (Math.abs(distance) > 45) goToImage(distance < 0 ? 1 : -1);
    setTouchStartX(null);
  };

  if (!product && (loading || (!loadError && loadedProduct?.id !== id))) {
    return (
      <DetailShell>
        <div className="hidden md:block">
          <TopNavBar hideLogo hideSearch pageTitle="تفاصيل المنتج" showBackButton onBack={() => navigate(-1)} />
          <div role="status" aria-label="جاري تجهيز تفاصيل المنتج" className="mx-auto max-w-5xl px-6 pt-6">
            <div className="grid gap-6 md:grid-cols-2">
              <div className="aspect-square animate-pulse rounded-[28px] bg-slate-100" />
              <div className="space-y-5 rounded-[28px] bg-white p-7">
                <div className="h-6 w-2/3 animate-pulse rounded-lg bg-slate-100" />
                <div className="h-4 w-1/3 animate-pulse rounded-lg bg-slate-100" />
                <div className="h-10 w-1/2 animate-pulse rounded-lg bg-slate-100" />
              </div>
            </div>
          </div>
        </div>
        <div className="fixed inset-0 z-[100] flex items-end justify-center bg-slate-950/50 pt-5 md:hidden">
          <div role="status" aria-live="polite" aria-label="جاري تجهيز تفاصيل المنتج" dir="rtl"
            className="relative flex h-[calc(100dvh-64px)] w-[92vw] max-w-[680px] flex-col overflow-hidden rounded-t-[30px] bg-[#f7f9f8]">
            <button type="button" onClick={() => { if (browse) navigate(-1); else navigate('/', { replace: true }); }} aria-label="رجوع"
              className={`${SHEET_ROUND_BUTTON} absolute right-4 top-5 z-30`}><X size={22} strokeWidth={2.2} /></button>
            <div className="min-h-0 flex-1 space-y-3 overflow-hidden px-3">
              <div className={SHEET_GALLERY}>
                {pendingPreview?.image
                  ? <img src={productCardImage(pendingPreview.image)} alt="" decoding="async" className={SHEET_IMAGE} />
                  : <div className="skeleton-shimmer h-44 w-44 rounded-3xl" />}
              </div>
              <div className="space-y-3 rounded-[24px] bg-white px-4 py-5">
                <div className="skeleton-shimmer h-6 w-4/5" />
                <div className="skeleton-shimmer h-4 w-1/3" />
                <div className="skeleton-shimmer h-4 w-2/5" />
                <div className="skeleton-shimmer h-9 w-1/3" />
              </div>
              <div className="space-y-3 rounded-[24px] bg-white px-4 py-5">
                <div className="skeleton-shimmer h-4 w-1/4" />
                <div className="skeleton-shimmer h-4 w-full" />
                <div className="skeleton-shimmer h-4 w-2/3" />
              </div>
            </div>
            <div className="shrink-0 border-t border-slate-100 bg-white px-4 pb-[max(12px,env(safe-area-inset-bottom))] pt-3">
              <div className="skeleton-shimmer h-12 rounded-2xl" />
            </div>
          </div>
        </div>
      </DetailShell>
    );
  }

  const invalidBulkPage = Boolean(product && !isPreviewOnly && requestedBulk && (!bulkAvailable || !variantMatches));

  if (!product || (loadError && !cachedProduct && !isPreviewOnly) || invalidBulkPage) {
    return (
      <DetailShell>
        <TopNavBar hideLogo hideSearch pageTitle={requestedBulk ? 'تفاصيل الجملة' : 'تفاصيل المنتج'} showBackButton onBack={() => navigate(-1)} />
        <section className="mx-auto mt-10 max-w-md rounded-[28px] border border-slate-100 bg-white p-7 text-center shadow-sm">
          <Package className="mx-auto text-slate-300" size={42} />
          <h1 className="mt-4 text-xl font-black text-slate-900">{requestedBulk ? 'وحدة الجملة مش متاحة دلوقتي' : 'المنتج مش متاح دلوقتي'}</h1>
          <p className="mt-2 text-sm leading-6 text-slate-500">ارجع للمنتجات واختار بديل، أو جرّب فتح الصفحة تاني.</p>
          <Button className="mt-5 rounded-xl" onClick={() => navigate(-1)}>رجوع</Button>
        </section>
      </DetailShell>
    );
  }

  const currentCartQuantity = Number(activeCartItem?.quantity || 0);
  const purchaseTotal = weighted
    ? displayPrice
    : displayPrice * (activeCartItem ? currentCartQuantity : bulkMode ? 1 : quantity);
  const unitDescription = weighted
    ? `${money(unitPrice)} ج.م / كجم`
    : bulkMode
      ? `${bulkUnitType} · ${packNumber} قطعة`
      : String(product.unit_of_measure || '').trim() || 'قطعة';

  // Opened from a catalog card before the product request finished.
  const showSkeleton = isPreviewOnly && !loadError;

  const piecePurchaseControl = (
    <div className="space-y-3">
      {activeCartItem ? (
        <div className="flex h-14 items-center justify-between overflow-hidden rounded-2xl bg-[#eef9f3] text-[#005931]">
          <button
            type="button"
            onClick={() => changePieceQuantity(bulkMode, -1)}
            className="flex h-14 w-14 items-center justify-center"
            aria-label={currentCartQuantity <= 1 ? 'حذف من الشنطة' : 'تقليل الكمية'}
          >
            {currentCartQuantity <= 1 ? <Trash2 size={20} /> : <Minus size={20} />}
          </button>
          <div className="text-center">
            <strong className="block text-lg font-black text-slate-950">{money(currentCartQuantity)}</strong>
            <span className="text-[11px] font-semibold text-slate-500">{bulkMode ? bulkUnitType : 'قطعة'}</span>
          </div>
          <button
            type="button"
            onClick={() => changePieceQuantity(bulkMode, 1)}
            disabled={currentCartQuantity >= (bulkMode ? maxBulkQuantity : maxRegularQuantity)}
            className="flex h-14 w-14 items-center justify-center bg-[#005931] text-white disabled:opacity-30"
            aria-label="زيادة الكمية"
          >
            <Plus size={21} />
          </button>
        </div>
      ) : (
        <div className="flex items-center gap-2 md:flex-col md:items-stretch md:gap-3">
          {!bulkMode && (
            <div className="flex h-12 w-[104px] shrink-0 items-center justify-between rounded-2xl border border-slate-200 bg-white md:w-full">
              <button type="button" onClick={() => setQuantity(value => Math.max(1, value - 1))} className="flex h-12 w-9 shrink-0 items-center justify-center md:w-12" aria-label="تقليل الكمية"><Minus size={17} /></button>
              <strong className="text-sm font-black">{money(quantity)}</strong>
              <button type="button" onClick={() => setQuantity(value => Math.min(maxRegularQuantity, value + 1))} disabled={quantity >= maxRegularQuantity} className="flex h-12 w-9 shrink-0 items-center justify-center disabled:opacity-30 md:w-12" aria-label="زيادة الكمية"><Plus size={17} /></button>
            </div>
          )}
          <Button
            type="button"
            disabled={!isInitialized || unavailable}
            onClick={bulkMode ? addBulk : addRegular}
            className="h-12 min-w-0 flex-1 rounded-2xl bg-[#005931] px-3 text-sm font-black shadow-[0_8px_20px_rgba(0,89,49,0.14)] md:h-14 md:w-full md:flex-none md:text-base"
          >
            <span className="flex w-full items-center justify-between gap-2">
              <span className="flex shrink-0 items-center gap-1"><Plus size={17} />أضف للشنطة</span>
              <span className="truncate text-xs md:text-base">{money(purchaseTotal)} ج.م</span>
            </span>
          </Button>
        </div>
      )}
    </div>
  );

  const reminderControl = (
    <Button type="button" variant="outline" disabled={reminder.pending} onClick={() => void reminder.toggle()} aria-pressed={reminder.active}
      className={`h-14 w-full rounded-2xl text-base font-black ${reminder.active ? 'border-emerald-200 bg-emerald-50 text-[#005931]' : 'border-slate-200 text-slate-800'}`}>
      {reminder.pending ? <Loader2 size={18} className="ml-2 animate-spin" /> : reminder.active ? <BellRing size={18} className="ml-2" /> : <Bell size={18} className="ml-2" />}
      {reminder.active ? 'هنبلغك أول ما يتوفر' : 'غير متوفر · أعلمني لما يتوفر'}
    </Button>
  );

  const weightedPurchaseControl = (
    <div className="space-y-3">
      {weightedCartItem ? (
        <div className="flex h-14 items-center justify-between overflow-hidden rounded-2xl bg-[#eef9f3] text-[#005931]">
          <button type="button" onClick={() => changeWeight(-1)} className="flex h-14 w-14 items-center justify-center" aria-label={currentWeight <= weightStep ? 'حذف من الشنطة' : 'تقليل الوزن'}>
            {currentWeight <= weightStep ? <Trash2 size={20} /> : <Minus size={20} />}
          </button>
          <button type="button" onClick={() => setWeightOpen(true)} className="min-w-0 flex-1 text-center" aria-label="تعديل الوزن">
            <strong className="block text-base font-black text-slate-950">{formatWeightAmount(currentWeight)}</strong>
            <span className="text-[11px] font-semibold text-slate-500">{money(displayPrice)} ج.م</span>
          </button>
          <button type="button" onClick={() => changeWeight(1)} disabled={currentWeight >= maxWeight} className="flex h-14 w-14 items-center justify-center bg-[#005931] text-white disabled:opacity-30" aria-label="زيادة الوزن"><Plus size={21} /></button>
        </div>
      ) : (
        <Button type="button" disabled={!isInitialized || unavailable} onClick={() => setWeightOpen(true)} className="h-14 w-full rounded-2xl bg-[#005931] text-base font-black shadow-[0_10px_24px_rgba(0,89,49,0.16)]">
          <span className="flex w-full items-center justify-between gap-3">
            <span className="flex items-center gap-2"><Scale size={18} />اختار الوزن</span>
            <span>من {money(unitPrice * weightStep / 1000)} ج.م</span>
          </span>
        </Button>
      )}
    </div>
  );

  return (
    <DetailShell>
      {/* SEO/structured data only for the standalone page: inside the catalog
          overlay they rewrote ~13 <head> tags on every open and swipe. */}
      {!inCatalogOverlay && <SEOHead
        title={`${displayName} - سوبر ماركو`}
        description={product.description || `اشتري ${displayName} من سوبر ماركو`}
        image={images[0]}
        type="product"
      />}
      {!inCatalogOverlay && structuredProduct && !isPreviewOnly && <ProductStructuredData product={structuredProduct} />}
      {!inCatalogOverlay && <BreadcrumbStructuredData items={[
        { name: 'الرئيسية', url: '/' },
        { name: bulkMode ? 'منتجات الجملة' : 'المنتجات', url: bulkMode ? '/bulk-products' : '/categories' },
        { name: displayName, url: bulkMode ? `/product/${product.id}?unit=bulk` : `/product/${product.id}` },
      ]} />}

      <div className="hidden md:block"><TopNavBar hideLogo hideSearch pageTitle="تفاصيل المنتج" showBackButton onBack={() => navigate(-1)} /></div>

      {/* Three-card carousel: neighbors stay mounted and follow the same GPU transform. */}
      {/* Inline display (not the .flex class) keeps these large containers out of the
          `.flex:has(...)` product-card rules, whose invalidation re-styled the whole
          sheet whenever a peek card or section was swapped during a swipe. */}
      <div ref={sheetStage} className="product-sheet-stage fixed inset-0 z-[100] items-end justify-center overflow-hidden px-0 pt-5 md:hidden">
        <div ref={backdropRef} aria-hidden="true" className="pointer-events-none absolute inset-0 bg-slate-950/50 will-change-[opacity]" />
        {rail.filter(slide => Math.abs(slide.offset) <= 1).map(slide => (
          <ProductSwipePeek
            key={slide.path}
            offset={slide.offset}
            preview={slide.preview}
            product={slide.product}
            locked={swipeLocked || weightOpen || Math.abs(slide.offset) !== 1}
            visible={sheetVisible && (slide.offset !== 0 || handoffPath === slide.path)}
            handoff={slide.offset === 0 && handoffPath === slide.path}
            handoffExiting={handoffExiting}
            transitioning={!sheetDragging && swipeAnimating}
            moving={sheetDragging || swipeAnimating}
            onOpen={onPeekOpen}
          />
        ))}
        <section
          ref={sheetCardRef}
          data-product-center-card
          role="dialog"
          aria-modal="true"
          aria-label={`تفاصيل ${displayName}`}
          dir="rtl"
          className={`product-sheet-card relative z-10 h-[calc(100dvh-64px)] w-[92vw] max-w-[680px] overflow-hidden rounded-t-[30px] bg-[#f7f9f8] motion-reduce:transition-none will-change-transform ${sheetDragging ? 'transition-none' : swipeAnimating ? 'transition-transform duration-[220ms] ease-[cubic-bezier(0.22,1,0.36,1)]' : ''}`}
          style={{ transform: 'translate3d(var(--product-swipe-x, 0px), var(--product-dismiss-y, 0px), 0)' }}
          onTransitionEnd={event => {
            if (event.currentTarget !== event.target || event.propertyName !== 'transform') return;
            if (pendingSwipeNavigation.current) {
              completeSwipeNavigation();
            } else if (swipeAnimating) {
              // An aborted flick springs back. Release its GPU layers instead
              // of retaining will-change and a transform transition forever.
              setSwipeAnimating(false);
              sheetStage.current?.querySelectorAll<HTMLElement>(
                '[data-product-swipe-card], [data-product-center-card]',
              ).forEach(card => card.style.removeProperty('transition'));
            }
          }}
        >
          {/* No title bar: the photo starts at the top of the sheet. A thin
              top strip keeps drag-down-to-close; the close button floats. */}
          <header
            className="absolute inset-x-0 top-0 z-30 h-9 select-none rounded-t-[30px]"
            style={{ touchAction: 'none' }}
            onPointerDown={onHeaderPointerDown}
            onPointerMove={onHeaderPointerMove}
            onPointerUp={onHeaderPointerEnd}
            onPointerCancel={event => onHeaderPointerEnd(event, true)}
            aria-label="اسحب لأسفل لإغلاق تفاصيل المنتج"
          >
            <div data-product-drag-handle className="mx-auto flex h-5 w-20 items-end justify-center" aria-hidden="true">
              <span className="h-1 w-10 rounded-full bg-slate-300/90" />
            </div>
          </header>
          <button type="button" onClick={closeSheet} aria-label="إغلاق تفاصيل المنتج"
            className={`${SHEET_ROUND_BUTTON} absolute right-4 top-5 z-30`}>
            <X size={22} strokeWidth={2.2} />
          </button>
          <div
            ref={mobileScrollRef}
            className="min-h-0 flex-1 touch-pan-y space-y-3 overflow-y-auto overscroll-none px-3 pb-5"
            onTouchStart={startSheetSwipe}
            onTouchMove={moveSheetSwipe}
            onTouchEnd={finishSheetSwipe}
            onTouchCancel={() => {
              if (sheetTouch.current?.axis === 'dismiss') {
                sheetTouch.current = null;
                endDismiss(true);
                return;
              }
              cancelDragFrame();
              sheetTouch.current = null;
              setSheetDragging(false);
              setSwipeAnimating(true);
              setCarouselMotion(true);
              if (swipeFrame.current !== null) cancelAnimationFrame(swipeFrame.current);
              swipeFrame.current = requestAnimationFrame(() => {
                swipeFrame.current = null;
                setSheetOffset(0);
              });
            }}
          >
            <div data-product-gallery className={SHEET_GALLERY}>
              {/* Favourite and share float on the photo and scroll with it. */}
              <div className="absolute left-4 top-5 z-20 flex flex-col gap-3">
                <div className={SHEET_ROUND_BUTTON}><FavoriteButton productId={product.id} variantId={favoriteVariantId} size="sm" /></div>
                <button type="button" onClick={handleShare} aria-label="مشاركة المنتج" className={SHEET_ROUND_BUTTON}><Share2 size={20} strokeWidth={2} /></button>
              </div>
              {bulkMode && !bulkImageUrl ? (
                <div className="flex h-40 w-40 items-center justify-center rounded-[30px] bg-[#005931] text-6xl font-black text-white">{packNumber}</div>
              ) : images.length > 0 ? (
                <>
                  {productCardImage(images[activeImageIndex]) !== images[activeImageIndex] && (
                    <img
                      src={productCardImage(images[activeImageIndex])}
                      alt=""
                      aria-hidden="true"
                      draggable={false}
                      className={`absolute inset-0 ${SHEET_IMAGE}`}
                      onError={event => {
                        const fallback = images[activeImageIndex];
                        if (event.currentTarget.src !== fallback) {
                          event.currentTarget.onerror = null;
                          event.currentTarget.src = fallback;
                        }
                      }}
                    />
                  )}
                  {(fullResolutionProductId === id || productCardImage(images[activeImageIndex]) === images[activeImageIndex]) && (
                    <img
                      className={`relative ${SHEET_IMAGE}`}
                      src={images[activeImageIndex] || '/placeholder.svg'}
                      alt={displayName}
                      decoding="async"
                      draggable={false}
                      onError={event => { event.currentTarget.onerror = null; event.currentTarget.src = '/placeholder.svg'; }}
                    />
                  )}
                </>
              ) : (
                <div className="flex flex-col items-center gap-2 text-slate-400"><ImageIcon size={45} /><span>لا توجد صورة</span></div>
              )}
              {discount > 0 && <span className="pb-sale pb-sale--lg absolute bottom-4 right-4">-{money(discount)}٪</span>}
              {images.length > 1 && (
                <div className="absolute bottom-4 left-4 flex items-center gap-1 rounded-full bg-white/90 px-2 py-1.5">
                  {images.map((_, index) => (
                    <button
                      key={index}
                      type="button"
                      onClick={() => setSelectedImageIndex(index)}
                      aria-label={`عرض صورة ${index + 1}`}
                      aria-pressed={index === selectedImageIndex}
                      className={`flex h-5 items-center justify-center px-0.5`}
                    >
                      <span className={`h-1.5 rounded-full transition-all ${index === selectedImageIndex ? 'w-5 bg-[#005931]' : 'w-1.5 bg-slate-300'}`} />
                    </button>
                  ))}
                </div>
              )}
            </div>
            {showSkeleton ? (
              // The photo is already on screen from the catalog; details shimmer
              // in place until the product data arrives.
              <div role="status" aria-label="جاري تحميل تفاصيل المنتج" className="space-y-3">
                <section className="space-y-3 rounded-[24px] bg-white px-4 py-5">
                  <div className="skeleton-shimmer h-6 w-4/5" />
                  <div className="skeleton-shimmer h-4 w-1/3" />
                  <div className="skeleton-shimmer h-4 w-2/5" />
                  <div className="skeleton-shimmer h-9 w-1/3" />
                </section>
                <section className="space-y-3 rounded-[24px] bg-white px-4 py-5">
                  <div className="skeleton-shimmer h-4 w-1/4" />
                  <div className="skeleton-shimmer h-4 w-full" />
                  <div className="skeleton-shimmer h-4 w-11/12" />
                  <div className="skeleton-shimmer h-4 w-2/3" />
                </section>
              </div>
            ) : (
            <section className="rounded-[24px] border border-slate-100 bg-white px-4 pb-4 pt-4">
              <div className="pd-chips mb-2">
                {isPreviewOnly ? (
                  <span className="pd-chip pd-chip--muted">{loadError ? 'تعذر تحميل التفاصيل — تقدر تكمّل التقليب' : 'جاري تحديث بيانات المنتج'}</span>
                ) : unavailable ? (
                  <span className="pd-chip pd-chip--muted">غير متوفر</span>
                ) : limitedStock ? (
                  <span className="pd-chip pd-chip--low">فاضل {money(stockLeft)} بس، الحق اطلب</span>
                ) : (
                  <span className="pd-chip pd-chip--ok">متوفر للطلب</span>
                )}
                {discount > 0 && !isPreviewOnly && <span className="pd-chip pd-chip--sale">عرض · خصم {money(discount)}٪</span>}
                {!isPreviewOnly && bestSeller && <span className="pd-chip pd-chip--hot">الأكثر طلبًا</span>}
                {!isPreviewOnly && soldTier && <span className="pd-chip pd-chip--sold">اتباع منه +{money(soldTier)} في آخر شهر</span>}
                {bulkMode && <span className="pd-chip pd-chip--bulk">جملة</span>}
              </div>
              <h1 className="text-[21px] font-black leading-[1.45] text-slate-950">{displayName}</h1>
              <p className="mt-1 text-xs font-medium text-slate-500">{weighted ? 'يباع بالوزن · ' : ''}{unitDescription}</p>
              {company && <CompanyLink company={company} onOpen={() => navigate(`/company/${company.id}`)} className="mt-3" />}
              <div className="mt-4 border-t border-slate-100 pt-4">
                {outOfStock ? (
                  <strong className="text-2xl font-black leading-none text-slate-500">غير متوفر</strong>
                ) : (
                  <div className="flex items-end gap-1.5">
                    <strong className="text-[31px] font-black leading-none tracking-tight text-[#005931]">{isPreviewOnly ? pendingPreview?.price || '—' : money(displayPrice)}</strong>
                    <span className="pb-0.5 text-sm font-black text-[#cf9700]">ج.م</span>
                  </div>
                )}
                {discount > 0 && !unavailable && (
                  <div className="pd-offer">
                    <span>بدل <del>{money(weighted ? originalWeightedPrice : regularPrice)} ج.م</del></span>
                    <span className="pb-save">هتوفّر {money((weighted ? originalWeightedPrice : regularPrice) - displayPrice)} ج.م</span>
                  </div>
                )}
              </div>
              {product.commerce_source === 'marketplace' && product.marketplace_branch_id && (
                <button type="button" className="mt-4 flex w-full items-center justify-between rounded-xl bg-[#f1f8f4] px-3 py-2.5 text-right text-xs font-bold text-[#005931]" onClick={() => navigate(`/stores/${product.marketplace_branch_id}`)}>
                  <span className="truncate">يباع بواسطة {product.merchant_name || 'متجر شريك'}</span>
                  <span className="shrink-0 text-[11px]">عرض المتجر</span>
                </button>
              )}
              {bulkAvailable && !weighted && (
                <div className="mt-4 grid grid-cols-2 gap-2 rounded-2xl bg-slate-100 p-1">
                  <button type="button" onClick={openRegular} aria-pressed={!bulkMode}
                    className={`rounded-xl px-2 py-3 text-xs font-bold ${!bulkMode ? 'bg-white text-[#005931] shadow-sm' : 'text-slate-600'}`}>
                    قطاعي{outOfStock ? '' : ` · ${money(unitPrice)} ج.م`}
                  </button>
                  <button type="button" onClick={openBulk} aria-pressed={bulkMode}
                    className={`rounded-xl px-2 py-3 text-xs font-bold ${bulkMode ? 'bg-white text-[#005931] shadow-sm' : 'text-slate-600'}`}>
                    {bulkUnitType}{outOfStock ? '' : ` · ${money(Number(product.bulk_price || 0))} ج.م`}
                  </button>
                </div>
              )}
            </section>
            )}
            <div className="overflow-hidden rounded-[24px] border border-slate-100 bg-white">
              {product.description && (
                <details className="group border-b border-slate-100">
                  <summary className="flex cursor-pointer list-none items-center justify-between px-4 py-4 text-sm font-extrabold text-slate-900">
                    <span>وصف المنتج</span>
                    <span className="text-lg text-slate-400 group-open:rotate-45">+</span>
                  </summary>
                  <p className="whitespace-pre-line px-4 pb-4 text-sm leading-7 text-slate-600">{product.description}</p>
                </details>
              )}
            </div>
            <div ref={mobileExtraTriggerRef} className="h-px" aria-hidden="true" />
            {shouldLoadExtras && (
              <React.Suspense fallback={<div className="h-40 animate-pulse rounded-[24px] bg-slate-100" />}>
                {product && <BoughtTogetherRail productIds={[product.id]} title="بيتشروا معاه" subtitle="حاجات العملاء بياخدوها مع المنتج ده" className="mb-5" />}
                <ProductSuggestions
                  products={suggestionProducts}
                  loading={relatedLoading}
                  layout="mobile"
                />
              </React.Suspense>
            )}
          </div>
          <footer className="shrink-0 border-t border-slate-100 bg-white px-4 pb-[max(12px,env(safe-area-inset-bottom))] pt-3">
            {showSkeleton ? <div className="skeleton-shimmer h-12 rounded-2xl" /> : outOfStock ? reminderControl : weighted ? weightedPurchaseControl : piecePurchaseControl}
          </footer>
        </section>
      </div>

      {!isMobile && (
      <main className="mx-auto hidden max-w-6xl px-3 pb-40 pt-2 sm:px-5 md:block md:pb-10">
        <div className="grid gap-4 md:grid-cols-2 md:items-start lg:grid-cols-[1.06fr_.94fr] lg:gap-6">
          <section className="relative overflow-hidden rounded-[28px] bg-white p-3 shadow-[0_10px_35px_rgba(15,23,42,0.05)] ring-1 ring-black/[0.035] sm:p-5">
            <div
              className={`relative aspect-square touch-pan-y overflow-hidden rounded-[24px] ${bulkMode && !bulkImageUrl ? 'bg-emerald-50' : 'bg-[#f7f8f7]'}`}
              onTouchStart={event => setTouchStartX(event.touches[0]?.clientX ?? null)}
              onTouchEnd={event => finishSwipe(event.changedTouches[0]?.clientX ?? 0)}
            >
              {bulkMode && !bulkImageUrl ? (
                <div className="flex h-full w-full items-center justify-center p-8" aria-label={`${bulkUnitType} ${packNumber} قطعة`}>
                  <div className="flex aspect-square w-[52%] max-w-56 items-center justify-center rounded-[26%] bg-[#005931] shadow-[0_18px_44px_rgba(0,89,49,0.22)]">
                    <span className="select-none text-6xl font-black leading-none tracking-tight text-white sm:text-7xl">{packNumber}</span>
                  </div>
                </div>
              ) : images.length > 0 ? (
                <img
                  src={images[activeImageIndex] || '/placeholder.svg'}
                  alt={displayName}
                  className="h-full w-full object-contain p-6 sm:p-8"
                  onError={event => { event.currentTarget.onerror = null; event.currentTarget.src = '/placeholder.svg'; }}
                />
              ) : (
                <div className="flex h-full w-full flex-col items-center justify-center gap-3 text-slate-300"><ImageIcon size={42} /><span className="text-sm font-semibold">لا توجد صورة</span></div>
              )}

              <div className="absolute right-3 top-3 flex flex-col gap-2">
                <button onClick={handleShare} aria-label="مشاركة المنتج" className="flex h-10 w-10 items-center justify-center rounded-full bg-white/95 shadow-[0_6px_18px_rgba(15,23,42,.12)] backdrop-blur"><Share2 size={18} className="text-slate-700" /></button>
                <div className="flex h-10 w-10 items-center justify-center rounded-full bg-white/95 shadow-[0_6px_18px_rgba(15,23,42,.12)] backdrop-blur"><FavoriteButton productId={product.id} variantId={favoriteVariantId} size="sm" /></div>
              </div>

              <div className="absolute left-3 top-3 flex flex-col items-start gap-1.5">
                {discount > 0 && <span className="pb-sale pb-sale--lg">-{money(discount)}٪</span>}
                {bulkMode && <span className="pd-chip pd-chip--bulk">{bulkUnitType}</span>}
              </div>

              {images.length > 1 && !bulkMode && (
                <div className="absolute bottom-3 left-1/2 flex -translate-x-1/2 gap-1.5 rounded-full bg-white/85 px-2.5 py-1.5 shadow-sm backdrop-blur sm:hidden">
                  {images.map((_, index) => <span key={index} className={`h-1.5 rounded-full transition-all ${selectedImageIndex === index ? 'w-5 bg-[#005931]' : 'w-1.5 bg-slate-300'}`} />)}
                </div>
              )}
            </div>

            {!bulkMode && images.length > 1 && (
              <div className="mt-3 hidden gap-2 overflow-x-auto pb-1 sm:flex">
                {images.map((url, index) => (
                  <button key={`${url}-${index}`} type="button" aria-label={`عرض صورة ${index + 1}`} aria-pressed={selectedImageIndex === index} onClick={() => setSelectedImageIndex(index)} className={`h-16 w-16 shrink-0 overflow-hidden rounded-2xl bg-[#f7f8f7] p-1 ring-2 transition ${selectedImageIndex === index ? 'ring-[#005931]' : 'ring-transparent'}`}>
                    <img src={url} alt="" className="h-full w-full object-contain" />
                  </button>
                ))}
              </div>
            )}
          </section>

          <section className="rounded-[28px] bg-white p-5 shadow-[0_10px_35px_rgba(15,23,42,0.05)] ring-1 ring-black/[0.035] sm:p-7 md:sticky md:top-[calc(var(--top-nav-height,68px)+16px)]">
            <div className="pd-chips">
              {unavailable ? (
                <span className="pd-chip pd-chip--muted">غير متوفر</span>
              ) : limitedStock ? (
                <span className="pd-chip pd-chip--low">فاضل {money(stockLeft)} بس، الحق اطلب</span>
              ) : (
                <span className="pd-chip pd-chip--ok">متوفر للطلب</span>
              )}
              {discount > 0 && <span className="pd-chip pd-chip--sale">عرض · خصم {money(discount)}٪</span>}
              {bestSeller && <span className="pd-chip pd-chip--hot">الأكثر طلبًا</span>}
              {soldTier && <span className="pd-chip pd-chip--sold">اتباع منه +{money(soldTier)} في آخر شهر</span>}
              {weighted && <span className="pd-chip pd-chip--ok"><Scale size={13} />بالوزن</span>}
            </div>

            <h1 className="mt-4 text-[25px] font-black leading-[1.45] text-slate-950 sm:text-3xl">{displayName}</h1>
            {product.commerce_source === 'marketplace' && product.marketplace_branch_id && <button type="button" onClick={() => navigate(`/stores/${product.marketplace_branch_id}`)} className="mt-3 w-full rounded-2xl border border-emerald-100 bg-emerald-50 p-4 text-right"><span className="block text-xs text-slate-500">يباع بواسطة</span><strong className="text-primary">{product.merchant_name || 'متجر شريك'}</strong><span className="mt-1 block text-xs text-primary">عرض جميع منتجات المتجر ←</span></button>}
            <p className="mt-1.5 text-sm font-medium text-slate-500">{unitDescription}</p>

            {bulkAvailable && !weighted && (
              <div className="mt-5 grid grid-cols-2 gap-2 rounded-2xl bg-[#f6f8f7] p-1.5">
                <button type="button" onClick={openRegular} className={`rounded-xl px-3 py-3 text-right transition ${!bulkMode ? 'bg-white shadow-sm ring-1 ring-black/[0.04]' : 'text-slate-500'}`}>
                  <span className="block text-xs font-semibold">قطاعي</span>
                  {!outOfStock && <strong className={`mt-0.5 block text-sm ${!bulkMode ? 'text-[#005931]' : 'text-slate-700'}`}>{money(unitPrice)} ج.م</strong>}
                </button>
                <button type="button" onClick={openBulk} className={`rounded-xl px-3 py-3 text-right transition ${bulkMode ? 'bg-white shadow-sm ring-1 ring-black/[0.04]' : 'text-slate-500'}`}>
                  <span className="block text-xs font-semibold">{bulkUnitType}</span>
                  {!outOfStock && <strong className={`mt-0.5 block text-sm ${bulkMode ? 'text-[#005931]' : 'text-slate-700'}`}>{money(Number(product.bulk_price || 0))} ج.م</strong>}
                </button>
              </div>
            )}

            <div className="mt-5 border-y border-slate-100 py-5">
              {outOfStock ? (
                <strong className="text-3xl font-black tracking-tight text-slate-500">غير متوفر</strong>
              ) : (
                <div className="flex flex-wrap items-end gap-x-2 gap-y-1">
                  <strong className="text-4xl font-black tracking-tight text-[#005931]">{money(displayPrice)}</strong>
                  <span className="pb-1 text-sm font-black text-[#cf9700]">ج.م</span>
                  {weighted && <span className="pb-1 text-xs font-bold text-slate-500">/ {formatWeightAmount(currentWeight)}</span>}
                </div>
              )}
              {discount > 0 && !outOfStock && (
                <div className="pd-offer">
                  <span>بدل <del>{money(weighted ? originalWeightedPrice : regularPrice)} ج.م</del></span>
                  <span className="pb-save">هتوفّر {money((weighted ? originalWeightedPrice : regularPrice) - displayPrice)} ج.م</span>
                </div>
              )}
              {company && <CompanyLink company={company} onOpen={() => navigate(`/company/${company.id}`)} className="mt-4" />}
            </div>

            <div className="mt-5 hidden md:block">
              {outOfStock ? reminderControl : weighted ? weightedPurchaseControl : piecePurchaseControl}
              {activeCartItem && <button type="button" onClick={() => navigate('/cart')} className="mt-3 flex h-12 w-full items-center justify-center gap-2 rounded-2xl border border-emerald-100 bg-emerald-50 text-sm font-bold text-[#005931]"><ShoppingCart size={17} />مراجعة الشنطة</button>}
            </div>
          </section>
        </div>

        <section className="mt-4 overflow-hidden rounded-[28px] bg-white px-5 shadow-[0_10px_35px_rgba(15,23,42,0.04)] ring-1 ring-black/[0.035] sm:px-6">
          <Accordion type="single" collapsible defaultValue={product.description ? 'description' : undefined}>
            {product.description && (
              <AccordionItem value="description" className="border-slate-100">
                <AccordionTrigger className="py-5 text-base font-black text-slate-900 hover:no-underline">عن المنتج</AccordionTrigger>
                <AccordionContent className="pb-5 text-sm leading-7 text-slate-600"><p className="whitespace-pre-line">{product.description}</p></AccordionContent>
              </AccordionItem>
            )}
            <AccordionItem value="details" className="border-slate-100">
              <AccordionTrigger className="py-5 text-base font-black text-slate-900 hover:no-underline">تفاصيل البيع</AccordionTrigger>
              <AccordionContent className="pb-5">
                <div className="grid grid-cols-2 gap-2 text-sm">
                  <div className="rounded-2xl bg-[#f7f8f7] p-3"><span className="block text-xs text-slate-400">طريقة البيع</span><strong className="mt-1 block text-slate-800">{weighted ? 'بالوزن' : bulkMode ? bulkUnitType : 'بالقطعة'}</strong></div>
                  <div className="rounded-2xl bg-[#f7f8f7] p-3"><span className="block text-xs text-slate-400">الوحدة</span><strong className="mt-1 block text-slate-800">{unitDescription}</strong></div>
                  {bulkAvailable && <div className="col-span-2 rounded-2xl bg-emerald-50 p-3"><span className="block text-xs text-emerald-700">الجملة متاحة</span><strong className="mt-1 block text-[#005931]">{bulkUnitType} = {packNumber} قطعة{outOfStock ? '' : ` · ${money(Number(product.bulk_price || 0))} ج.م`}</strong></div>}
                </div>
              </AccordionContent>
            </AccordionItem>
            {company && (
              <AccordionItem value="brand" className="border-0">
                <AccordionTrigger className="py-5 text-base font-black text-slate-900 hover:no-underline">الشركة / البراند</AccordionTrigger>
                <AccordionContent className="pb-5"><button type="button" onClick={() => navigate(`/company/${company.id}`)} className="flex w-full items-center justify-between rounded-2xl bg-[#f7f8f7] p-4 text-right"><span><strong className="block text-slate-900">{company.name}</strong>{company.description && <span className="mt-1 line-clamp-2 block text-xs leading-5 text-slate-500">{company.description}</span>}</span><span className="text-sm font-bold text-[#005931]">عرض المنتجات</span></button></AccordionContent>
              </AccordionItem>
            )}
          </Accordion>
        </section>

        <div ref={desktopExtraTriggerRef} className="h-px" aria-hidden="true" />
        {shouldLoadExtras && (
          <React.Suspense fallback={<div className="mt-5 h-40 animate-pulse rounded-[26px] bg-slate-100" />}>
            {product && <BoughtTogetherRail productIds={[product.id]} title="بيتشروا معاه" subtitle="حاجات العملاء بياخدوها مع المنتج ده" className="mb-5" />}
            <ProductSuggestions
              products={suggestionProducts}
              loading={relatedLoading}
              layout="desktop"
            />
          </React.Suspense>
        )}
      </main>
      )}

      {weightOpen && weighted && (
        <WeightSelector product={product} isOpen={weightOpen} onClose={() => setWeightOpen(false)} initialWeight={weightedCartItem ? currentWeight : weightStep} onSelect={applyWeight} />
      )}
    </DetailShell>
  );
};

export default ProductDetail;
