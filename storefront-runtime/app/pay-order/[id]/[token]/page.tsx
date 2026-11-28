import { ManualOrderPayment } from "@/components/manual-order-payment";
export const metadata={title:"پرداخت سفارش",robots:{index:false,follow:false},referrer:"no-referrer" as const};
export default async function Page({params}:{params:Promise<{id:string;token:string}>}){const {id,token}=await params;return <main className="page-width commerce-page payment-result-page"><ManualOrderPayment id={id} token={token}/></main>}
