import {ShieldCheck} from "lucide-react";
import {Header} from "@/components/header";
import {Footer} from "@/components/footer";
import {CartClient} from "@/components/cart-client";

export const metadata={title:"سبد خرید",robots:{index:false,follow:false}};
export default function CartPage(){return <><Header pathname="/cart"/><main id="main" className="page-width inner-page commerce-page cart-page"><header className="cart-page-heading"><div><p className="eyebrow"><i/> خرید امن و مطمئن</p><h1>سبد خرید</h1><p>کالاها، تعداد و مبلغ سفارش را پیش از ادامه بررسی کنید.</p></div><span><ShieldCheck/><b>اطلاعات سفارش محفوظ است</b></span></header><CartClient/></main><Footer pathname="/cart"/></>}
