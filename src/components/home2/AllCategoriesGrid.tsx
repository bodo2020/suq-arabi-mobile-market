import React from 'react';
import { Link } from 'react-router-dom';
import { categoryArt } from '@/lib/categoryStyle';
import type { MainCategory } from '@/lib/supabase';

/** Every category with stock, as small tiles at the end of the page. */
const AllCategoriesGrid = ({ categories }: { categories: MainCategory[] }) => {
  if (!categories.length) return null;
  return (
    <section className="home2-section" aria-labelledby="home2-all-cats">
      <div className="home2-head">
        <h2 id="home2-all-cats" className="home2-title">كل الأقسام</h2>
        <Link to="/categories" className="home2-more">صفحة الأقسام ‹</Link>
      </div>
      <div className="home2-catgrid">
        {categories.map(cat => {
          const art = categoryArt(cat.id) || cat.image_url || null;
          return (
            <Link key={cat.id} to={`/category/${cat.id}`} className="home2-cattile">
              {art ? <img src={art} alt="" loading="lazy" decoding="async" /> : <span className="home2-cattile__blank" />}
              <span>{cat.name}</span>
            </Link>
          );
        })}
      </div>
    </section>
  );
};

export default AllCategoriesGrid;
