import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { Building2, Package, Search, SlidersHorizontal, Tag, LayoutGrid } from 'lucide-react';
import MainLayout from '@/components/layout/MainLayout';
import TopNavBar from '@/components/layout/TopNavBar';
import ProductCard from '@/components/ui/ProductCard';
import BrandLoader from '@/components/ui/BrandLoader';
import { Button } from '@/components/ui/button';
import SEOHead from '@/components/seo/SEOHead';
import ProductListStructuredData from '@/components/seo/ProductListStructuredData';
import { Company, MainCategory, Product, getCategories, getCompanyById, getProductsByCompany } from '@/lib/supabase';
import {
  DisplayProduct,
  displayProductName,
  displayProductPrice,
  expandProductSaleUnits,
  productCardKey,
} from '@/lib/productPurchase';

type SortType = 'newest' | 'price_asc' | 'price_desc' | 'name_asc';

const sortProducts = (items: DisplayProduct[], sort: SortType) => {
  const copy = [...items];
  if (sort === 'price_asc') return copy.sort((a, b) => displayProductPrice(a) - displayProductPrice(b));
  if (sort === 'price_desc') return copy.sort((a, b) => displayProductPrice(b) - displayProductPrice(a));
  if (sort === 'name_asc') return copy.sort((a, b) => displayProductName(a).localeCompare(displayProductName(b), 'ar'));
  return copy.sort((a, b) => new Date(b.created_at || 0).getTime() - new Date(a.created_at || 0).getTime());
};

const hasOffer = (p: DisplayProduct) =>
  p.displayType !== 'bulk' && Number(p.offer_price || 0) > 0 && Number(p.offer_price) < Number(p.price);

const count = (value: number) => value.toLocaleString('ar-EG');

const CompanyProducts = () => {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const [company, setCompany] = useState<Company | null>(null);
  const [allProducts, setAllProducts] = useState<DisplayProduct[]>([]);
  const [categories, setCategories] = useState<MainCategory[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [search, setSearch] = useState('');
  const [sort, setSort] = useState<SortType>('newest');
  const [categoryId, setCategoryId] = useState<string | null>(null);
  const [offersOnly, setOffersOnly] = useState(false);
  const [aboutOpen, setAboutOpen] = useState(false);

  const load = async () => {
    if (!id) return;
    setLoading(true);
    setError(false);
    try {
      const [companyData, productsData, categoryRows] = await Promise.all([
        getCompanyById(id),
        getProductsByCompany(id),
        getCategories().catch(() => [] as MainCategory[]),
      ]);
      if (!companyData) throw new Error('Company not found');
      setCompany(companyData as Company);
      setAllProducts(expandProductSaleUnits((productsData || []) as Product[]));
      setCategories(categoryRows || []);
    } catch (loadError) {
      console.error('Error loading company page:', loadError);
      setCompany(null);
      setAllProducts([]);
      setError(true);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    setCategoryId(null);
    setOffersOnly(false);
    setSearch('');
    void load();
  }, [id]);

  // Only the sections this company actually has products in, most products first.
  const companyCategories = useMemo(() => {
    const names = new Map(categories.map(c => [c.id, c.name]));
    const counts = new Map<string, number>();
    for (const p of allProducts) if (p.main_category_id && names.has(p.main_category_id)) counts.set(p.main_category_id, (counts.get(p.main_category_id) || 0) + 1);
    return [...counts.entries()].sort((a, b) => b[1] - a[1]).map(([cid, n]) => ({ id: cid, name: names.get(cid)!, count: n }));
  }, [allProducts, categories]);
  const offersCount = useMemo(() => allProducts.filter(hasOffer).length, [allProducts]);

  const products = useMemo(() => {
    const query = search.trim().toLocaleLowerCase('ar');
    const filtered = allProducts.filter(product =>
      (!query || displayProductName(product).toLocaleLowerCase('ar').includes(query)) &&
      (!categoryId || product.main_category_id === categoryId) &&
      (!offersOnly || hasOffer(product)));
    return sortProducts(filtered, sort);
  }, [allProducts, search, sort, categoryId, offersOnly]);

  const companyInitial = company?.name?.trim()?.charAt(0) || 'ش';
  const filtersActive = Boolean(search.trim() || categoryId || offersOnly);
  const longAbout = (company?.description || '').length > 160;
  const chip = (active: boolean) =>
    `flex h-9 shrink-0 items-center gap-1.5 rounded-full border px-3.5 text-xs font-bold transition ${active ? 'border-[#005931] bg-[#005931] text-white' : 'border-slate-200 bg-white text-slate-700'}`;

  return (
    <MainLayout>
      <SEOHead
        title={company ? `${company.name} - سوبر ماركو` : 'الشركة - سوبر ماركو'}
        description={company?.description || (company ? `تسوق منتجات ${company.name} من سوبر ماركو` : 'تسوق منتجات الشركات من سوبر ماركو')}
        image={company?.logo_url || undefined}
        type="product.group"
      />
      {products.length > 0 && company && <ProductListStructuredData products={products} listName={`منتجات ${company.name}`} />}

      <TopNavBar variant="title" hideLogo hideSearch hideCart pageTitle={company?.name || 'الشركة'} showBackButton onBack={() => navigate(-1)} />

      <div className="mx-auto max-w-6xl px-4 py-5 sm:px-6">
        {loading ? (
          <div className="flex min-h-72 items-center justify-center"><BrandLoader label="جاري تحميل منتجات الشركة" /></div>
        ) : error || !company ? (
          <section role="alert" className="mx-auto max-w-lg rounded-3xl border border-red-100 bg-white p-8 text-center shadow-sm">
            <span className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl bg-red-50 text-red-600"><Building2 size={30} /></span>
            <h1 className="mt-4 text-xl font-bold">تعذر تحميل الشركة</h1>
            <p className="mt-2 text-sm leading-6 text-gray-500">راجع اتصالك وحاول مرة تانية.</p>
            <Button className="mt-5 rounded-xl" onClick={() => void load()}>إعادة المحاولة</Button>
          </section>
        ) : (
          <div className="space-y-4">
            <section className="relative overflow-hidden rounded-[28px] bg-gradient-to-bl from-[#005931] to-[#0a7a45] p-5 text-white shadow-[0_14px_40px_rgba(0,89,49,0.22)] sm:p-7">
              <div className="pointer-events-none absolute -left-10 -top-10 h-40 w-40 rounded-full bg-white/10" aria-hidden="true" />
              <div className="relative flex items-center gap-4">
                <div className="flex h-20 w-20 shrink-0 items-center justify-center overflow-hidden rounded-3xl bg-white shadow-md sm:h-24 sm:w-24">
                  {company.logo_url ? (
                    <img src={company.logo_url} alt={`شعار ${company.name}`} className="h-full w-full object-contain p-2" loading="eager" onError={event => { event.currentTarget.style.display = 'none'; }} />
                  ) : (
                    <span className="text-3xl font-black text-[#005931]">{companyInitial}</span>
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-semibold text-[#FFC120]">تسوق حسب الشركة</p>
                  <h1 className="mt-1 break-words text-2xl font-black sm:text-3xl">{company.name}</h1>
                </div>
              </div>
              {company.description && (
                <div className="relative mt-4">
                  <p className={`whitespace-pre-line text-sm leading-7 text-white/85 ${longAbout && !aboutOpen ? 'line-clamp-2' : ''}`}>{company.description}</p>
                  {longAbout && <button type="button" onClick={() => setAboutOpen(open => !open)} className="mt-1 text-xs font-bold text-[#FFC120]">{aboutOpen ? 'أقل' : 'اقرأ أكتر'}</button>}
                </div>
              )}
              <div className="relative mt-5 grid grid-cols-3 gap-2">
                {[
                  { icon: Package, value: allProducts.length, label: 'منتج متاح' },
                  { icon: Tag, value: offersCount, label: 'عليه عرض' },
                  { icon: LayoutGrid, value: companyCategories.length, label: 'قسم' },
                ].map(({ icon: Icon, value, label }) => (
                  <div key={label} className="rounded-2xl bg-white/12 px-2 py-3 text-center ring-1 ring-white/15">
                    <Icon size={16} className="mx-auto text-[#FFC120]" />
                    <strong className="mt-1 block text-lg font-black leading-none">{count(value)}</strong>
                    <span className="mt-1 block text-[11px] font-semibold text-white/80">{label}</span>
                  </div>
                ))}
              </div>
            </section>

            <section className="sticky top-[var(--top-nav-height,64px)] z-10 -mx-4 space-y-3 bg-[#f6f8f7]/95 px-4 py-3 backdrop-blur sm:-mx-6 sm:px-6">
              <div className="flex gap-2">
                <label className="relative flex-1">
                  <Search className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-gray-400" size={18} />
                  <input
                    type="search"
                    value={search}
                    onChange={event => setSearch(event.target.value)}
                    placeholder={`دور في منتجات ${company.name}`}
                    aria-label={`البحث في منتجات ${company.name}`}
                    className="h-11 w-full rounded-xl border border-gray-200 bg-white pr-10 pl-3 text-sm outline-none transition focus:border-[#005931]"
                  />
                </label>
                <label className="relative w-[42%] max-w-56">
                  <SlidersHorizontal className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-gray-400" size={16} />
                  <select value={sort} onChange={event => setSort(event.target.value as SortType)} aria-label="ترتيب المنتجات" className="h-11 w-full appearance-none rounded-xl border border-gray-200 bg-white pr-9 pl-2 text-xs font-bold outline-none focus:border-[#005931]">
                    <option value="newest">الأحدث</option>
                    <option value="price_asc">الأرخص الأول</option>
                    <option value="price_desc">الأغلى الأول</option>
                    <option value="name_asc">بالاسم</option>
                  </select>
                </label>
              </div>
              {(companyCategories.length > 1 || offersCount > 0) && (
                <div className="flex gap-2 overflow-x-auto pb-0.5 [scrollbar-width:none]" role="group" aria-label="تصفية المنتجات">
                  <button type="button" className={chip(!categoryId && !offersOnly)} onClick={() => { setCategoryId(null); setOffersOnly(false); }}>الكل</button>
                  {offersCount > 0 && (
                    <button type="button" aria-pressed={offersOnly} className={chip(offersOnly)} onClick={() => setOffersOnly(value => !value)}>
                      <Tag size={13} />العروض · {count(offersCount)}
                    </button>
                  )}
                  {companyCategories.length > 1 && companyCategories.map(c => (
                    <button key={c.id} type="button" aria-pressed={categoryId === c.id} className={chip(categoryId === c.id)} onClick={() => setCategoryId(current => current === c.id ? null : c.id)}>
                      {c.name} · {count(c.count)}
                    </button>
                  ))}
                </div>
              )}
            </section>

            {products.length > 0 ? (
              <section>
                <p role="status" className="mb-3 text-xs font-semibold text-slate-500">{filtersActive ? `${count(products.length)} من ${count(allProducts.length)} منتج` : `${count(products.length)} منتج`}</p>
                <div className="grid grid-cols-3 gap-2 sm:grid-cols-4 sm:gap-3 lg:grid-cols-5 xl:grid-cols-6">
                  {products.map(product => <ProductCard key={productCardKey(product)} product={product} />)}
                </div>
              </section>
            ) : (
              <section className="rounded-3xl border border-gray-100 bg-white p-8 text-center shadow-sm">
                <span className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl bg-gray-50 text-gray-400"><Package size={30} /></span>
                <h2 className="mt-4 text-xl font-bold">{filtersActive ? 'مفيش منتجات بالاختيار ده' : 'مفيش منتجات للشركة حاليًا'}</h2>
                <p className="mt-2 text-sm text-gray-500">{filtersActive ? 'جرّب كلمة تانية أو شيل التصفية.' : 'لما تتضاف منتجات جديدة هتظهر هنا تلقائيًا.'}</p>
                {filtersActive && <Button variant="outline" className="mt-5 rounded-xl" onClick={() => { setSearch(''); setCategoryId(null); setOffersOnly(false); }}>شيل التصفية</Button>}
              </section>
            )}
          </div>
        )}
      </div>
    </MainLayout>
  );
};

export default CompanyProducts;
