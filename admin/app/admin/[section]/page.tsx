import {connection} from "next/server";
import { AdminSEO } from "@/components/admin-seo";
import { notFound } from "next/navigation";
import { AdminStorefrontBuilder } from "@/components/admin-storefront-builder";
import { AdminChangeHistory } from "@/components/admin-change-history";
import { AdminCustomers } from "@/components/admin-customers";
import { AdminClient } from "@/components/admin-client";
import { AdminOrders } from "@/components/admin-orders";
import { AdminInventory } from "@/components/admin-inventory";
import { AdminPromotions } from "@/components/admin-promotions";
import { AdminReturns } from "@/components/admin-returns";
import { AdminReviews } from "@/components/admin-reviews";
import { AdminContent } from "@/components/admin-content";
import { AdminAccess } from "@/components/admin-access";
import { AdminImports } from "@/components/admin-imports";
import { AdminIntegrations } from "@/components/admin-integrations";
import { AdminPalette } from "@/components/admin-palette";
import { AdminStoreSettings } from "@/components/admin-store-settings";
import { adminNavigation, type AdminSection } from "@/lib/admin-navigation";

const sections = {
  seo: AdminSEO,
  builder: AdminStorefrontBuilder,
  history: AdminChangeHistory,
  customers: AdminCustomers,
  orders: AdminOrders,
  inventory: AdminInventory,
  promotions: AdminPromotions,
  returns: AdminReturns,
  reviews: AdminReviews,
  products: AdminClient,
  content: AdminContent,
  access: AdminAccess,
  imports: AdminImports,
  settings: AdminIntegrations,
  appearance: AdminPalette,
  store: AdminStoreSettings,
} satisfies Record<AdminSection, React.ComponentType>;

export function generateStaticParams() {
  return Object.keys(sections).map((section) => ({ section }));
}

export async function generateMetadata({ params }: { params: Promise<{ section: string }> }) {
  const { section } = await params;
  return { title: Object.hasOwn(sections, section) ? adminNavigation[section as AdminSection].label : "مدیریت", robots: { index: false, follow: false } };
}

export default async function AdminSectionPage({ params, searchParams }: {
  params: Promise<{ section: string }>;
  searchParams: Promise<{ category?: string | string[]; area?: string; entry?: string }>;
}) {
  await connection();
  const { section } = await params;
  if (!Object.hasOwn(sections, section)) notFound();
  if (section === "builder") return <AdminStorefrontBuilder storefrontOrigin={process.env.ADMIN_STOREFRONT_URL}/>;
  if (section === "content" || section === "store") {
    const {area,entry}=await searchParams;
    return section === "content" ? <AdminContent key={`${area??""}:${entry??""}`} initialWorkspace={area} entry={entry}/> : <AdminStoreSettings key={area} initialArea={area}/>;
  }
  if (section === "products") {
    const { category, area, entry } = await searchParams;
    return <AdminClient key={`${area??""}:${category??""}:${entry??""}`} initialCategory={typeof category === "string" ? category : undefined} initialTab={area==="categories"?"categories":undefined} initialProduct={entry} />;
  }
  const Component = sections[section as AdminSection];
  return <Component />;
}
