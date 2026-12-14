import React from 'react';
import { Link } from 'react-router-dom';
import { LayoutGrid } from 'lucide-react';
import { categoryArt } from '@/lib/categoryStyle';
import type { MainCategory } from '@/lib/supabase';

/** One short row of category chips at the top; the full grid sits at the bottom of the page. */
const QuickCategories = ({ categories, loading }: { categories: MainCategory[]; loading: boolean }) => {
  if (loading && !categories.length) {
    return (
      <div className="home2-chips" aria-hidden="true">
        {Array.from({ length: 6 }).map((_, i) => <span key={i} className="home2-chip"><span className="home2-chip__img animate-pulse" /><span className="h-3 w-12 rounded bg-gray-200" /></span>)}
      </div>
    );
  }
  if (!categories.length) return null;
  return (
    <nav aria-label="الأقسام" className="home2-chips hide-scrollbar">
      {categories.slice(0, 8).map(cat => {
        const art = categoryArt(cat.id) || cat.image_url || null;
        return (
          <Link key={cat.id} to={`/category/${cat.id}`} className="home2-chip">
            <span className="home2-chip__img">{art ? <img src={art} alt="" loading="lazy" decoding="async" /> : null}</span>
            <span className="home2-chip__label">{cat.name}</span>
          </Link>
        );
      })}
      <Link to="/categories" className="home2-chip home2-chip--all">
        <span className="home2-chip__img"><LayoutGrid size={20} aria-hidden="true" /></span>
        <span className="home2-chip__label">كل الأقسام</span>
      </Link>
    </nav>
  );
};

export default QuickCategories;
