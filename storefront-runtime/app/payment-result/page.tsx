import {Footer} from "@/components/footer";
import {Header} from "@/components/header";
import {PaymentResultClient} from "@/components/payment-result-client";

export const metadata={title:"نتیجه پرداخت",robots:{index:false,follow:false}};

export default async function PaymentResultPage({searchParams}:{searchParams:Promise<Record<string,string|string[]|undefined>>}){
  const query=await searchParams;
  const orderID=typeof query.order==="string"?query.order:"";
  const status=typeof query.status==="string"?query.status:"unknown";
  return <><Header pathname="/payment-result"/><main id="main" className="page-width inner-page commerce-page payment-result-page"><PaymentResultClient orderID={orderID} callbackStatus={status}/></main><Footer pathname="/payment-result"/></>;
}
