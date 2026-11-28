BEGIN;
CREATE TABLE storefront_templates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  kind text NOT NULL CHECK(kind IN ('home','product','category','page')),
  key text NOT NULL,
  name text NOT NULL,
  draft jsonb NOT NULL CHECK(jsonb_typeof(draft)='object'),
  revision bigint NOT NULL DEFAULT 1 CHECK(revision>0),
  published_release_id uuid,
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(kind,key)
);
CREATE TABLE storefront_releases (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  template_id uuid NOT NULL REFERENCES storefront_templates(id),
  draft_revision bigint NOT NULL,
  document jsonb NOT NULL,
  actor_id uuid REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(template_id,id),
  UNIQUE(template_id,draft_revision)
);
ALTER TABLE storefront_templates ADD CONSTRAINT storefront_published_release_fk
  FOREIGN KEY(id,published_release_id) REFERENCES storefront_releases(template_id,id);
CREATE TABLE storefront_assignments (
  kind text NOT NULL CHECK(kind IN ('product','category')),
  resource_key text NOT NULL,
  template_id uuid NOT NULL REFERENCES storefront_templates(id),
  PRIMARY KEY(kind,resource_key)
);
INSERT INTO storefront_templates(kind,key,name,draft) VALUES
('home','default','صفحه اصلی','{"version":1,"theme":"reference","seo":{"title":"","description":""},"sections":[{"id":"welcome","type":"hero","settings":{"title":"{{store.name}}","text":"انتخاب و خرید از محصولات فروشگاه","label":"مشاهده محصولات","href":"/shop"}},{"id":"products","type":"product-grid","settings":{"title":"محصولات فروشگاه","limit":"8"}}]}'),
('product','default','قالب پیش‌فرض محصول','{"version":1,"theme":"reference","seo":{"title":"","description":""},"sections":[{"id":"main","type":"product-main","settings":{}},{"id":"description","type":"text","settings":{"title":"معرفی محصول","text":"{{product.description}}"}},{"id":"specifications","type":"specifications","settings":{"title":"مشخصات محصول"}}]}'),
('category','default','قالب پیش‌فرض دسته','{"version":1,"theme":"reference","seo":{"title":"","description":""},"sections":[{"id":"intro","type":"hero","settings":{"title":"{{category.name}}","text":"{{category.description}}"}},{"id":"products","type":"product-grid","settings":{"title":"محصولات این دسته","limit":"12"}}]}');
COMMIT;
