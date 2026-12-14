import React from 'react';
import { Banknote, PhoneCall } from 'lucide-react';

/** Two promises the market keeps today; nothing here depends on numbers we can't show yet. */
const TrustStrip = () => (
  <ul className="home2-trust" aria-label="إزاي بنوصّلك">
    <li><Banknote size={17} aria-hidden="true" /><span>ادفع كاش عند الاستلام أو بمحفظة إلكترونية</span></li>
    <li><PhoneCall size={17} aria-hidden="true" /><span>لو حاجة خلصت بنسألك الأول قبل ما نبدّلها</span></li>
  </ul>
);

export default TrustStrip;
