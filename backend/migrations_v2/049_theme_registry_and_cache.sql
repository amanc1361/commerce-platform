CREATE TABLE storefront_themes (
 id text NOT NULL,
 version text NOT NULL,
 manifest jsonb NOT NULL CHECK(jsonb_typeof(manifest)='object'),
 actor_id uuid REFERENCES users(id),
 created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(id,version)
);
CREATE TABLE storefront_template_rules (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 category_id uuid NOT NULL UNIQUE REFERENCES categories(id),
 template_id uuid NOT NULL REFERENCES storefront_templates(id),
 include_descendants boolean NOT NULL DEFAULT true,
 priority integer NOT NULL DEFAULT 0 CHECK(priority BETWEEN 0 AND 1000),
 updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE FUNCTION storefront_template_for(page_kind text,resource text) RETURNS uuid LANGUAGE sql STABLE AS $$
 WITH RECURSIVE direct_categories(id) AS (
   SELECT p.primary_category_id FROM products p WHERE page_kind='product' AND p.slug=resource AND p.primary_category_id IS NOT NULL
   UNION SELECT pc.category_id FROM product_categories pc JOIN products p ON p.id=pc.product_id WHERE page_kind='product' AND p.slug=resource
 ), ancestors(id) AS (
   SELECT id FROM direct_categories UNION SELECT c.parent_id FROM categories c JOIN ancestors a ON c.id=a.id WHERE c.parent_id IS NOT NULL
 )
 SELECT COALESCE(
   (SELECT template_id FROM storefront_assignments WHERE kind=page_kind AND resource_key=resource),
   (SELECT r.template_id FROM storefront_template_rules r JOIN storefront_templates t ON t.id=r.template_id
    WHERE page_kind='product' AND t.kind='product' AND t.published_release_id IS NOT NULL
     AND (r.category_id IN (SELECT id FROM direct_categories) OR r.include_descendants AND r.category_id IN (SELECT id FROM ancestors))
    ORDER BY r.priority DESC,r.updated_at DESC,r.id LIMIT 1),
   (SELECT id FROM storefront_templates WHERE kind=page_kind AND key=CASE WHEN page_kind='page' THEN resource ELSE 'default' END)
 )
$$;
CREATE TABLE storefront_state (
 singleton boolean PRIMARY KEY DEFAULT true CHECK(singleton),
 epoch uuid NOT NULL DEFAULT gen_random_uuid(),
 catalog_revision bigint NOT NULL DEFAULT 1,
 content_revision bigint NOT NULL DEFAULT 1
);
INSERT INTO storefront_state(singleton) VALUES(true);
CREATE FUNCTION storefront_bump_revision() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF current_setting('commerce.cache_' || TG_ARGV[0],true)='1' THEN RETURN NULL; END IF;
 PERFORM set_config('commerce.cache_' || TG_ARGV[0],'1',true);
 IF TG_ARGV[0]='catalog' THEN
  UPDATE storefront_state SET catalog_revision=catalog_revision+1 WHERE singleton;
 ELSE
  UPDATE storefront_state SET content_revision=content_revision+1 WHERE singleton;
 END IF;
 RETURN NULL;
END $$;
DO $$ DECLARE relation text; BEGIN
 FOREACH relation IN ARRAY ARRAY['products','categories','brands','product_categories','product_variants','variant_prices','inventory','product_media','attributes','attribute_options','product_attribute_values','variant_attribute_values','catalog_listing','product_rating_summary','seo_metadata'] LOOP
  EXECUTE format('CREATE CONSTRAINT TRIGGER storefront_cache_revision AFTER INSERT OR UPDATE OR DELETE ON %I DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION storefront_bump_revision(''catalog'')',relation);
 END LOOP;
 FOREACH relation IN ARRAY ARRAY['store_profile','content_pages','collections','collection_products','redirects','hero_slides','hero_slide_categories','storefront_assignments','storefront_template_rules','storefront_themes'] LOOP
  EXECUTE format('CREATE CONSTRAINT TRIGGER storefront_cache_revision AFTER INSERT OR UPDATE OR DELETE ON %I DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION storefront_bump_revision(''content'')',relation);
 END LOOP;
END $$;
CREATE CONSTRAINT TRIGGER storefront_publication_revision AFTER UPDATE OF published_release_id ON storefront_templates
 DEFERRABLE INITIALLY DEFERRED FOR EACH ROW WHEN(OLD.published_release_id IS DISTINCT FROM NEW.published_release_id) EXECUTE FUNCTION storefront_bump_revision('content');
CREATE TABLE seo_bulk_plans (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 actor_id uuid NOT NULL REFERENCES users(id),
 payload jsonb NOT NULL,
 expires_at timestamptz NOT NULL DEFAULT now()+interval '10 minutes',
 applied_at timestamptz,
 created_at timestamptz NOT NULL DEFAULT now()
);
