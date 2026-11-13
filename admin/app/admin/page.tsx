import {
  BarChart3,
  Boxes,
  PackageSearch,
  ShoppingCart,
  Tags,
  Upload,
  RotateCcw,
  MessageSquareText,
  FileText,
  UsersRound,
} from "lucide-react";
import { AdminClient } from "@/components/admin-client";
export const metadata = {
  title: "مدیریت فروشگاه",
  robots: { index: false, follow: false },
};
export default function AdminPage() {
  return (
    <main className="admin-shell">
      <aside>
        <h1>
          دایسون‌کالا <span>مدیریت</span>
        </h1>
        <nav>
          <a className="active" href="#analytics">
            <BarChart3 />
            داشبورد
          </a>
          <a href="#orders">
            <ShoppingCart />
            سفارش‌ها
          </a>
          <a href="#inventory">
            <Boxes />
            موجودی
          </a>
          <a href="#promotions">
            <Tags />
            تخفیف‌ها
          </a>
          <a href="#returns">
            <RotateCcw />
            مرجوعی‌ها
          </a>
          <a href="#reviews">
            <MessageSquareText />
            نقد و امتیاز
          </a>
          <a href="#products">
            <PackageSearch />
            محصولات
          </a>
          <a href="#content">
            <FileText />
            مدیریت محتوا
          </a>
          <a href="#access">
            <UsersRound />
            کاربران و دسترسی
          </a>
          <a href="#imports">
            <Upload />
            ایمپورت داده
          </a>
        </nav>
      </aside>
      <section id="dashboard">
        <header>
          <div>
            <p>نمای عملیاتی</p>
            <h2>مدیریت فروشگاه</h2>
          </div>
          <a href="/حساب">حساب کاربری</a>
        </header>
        <AdminClient />
      </section>
    </main>
  );
}
