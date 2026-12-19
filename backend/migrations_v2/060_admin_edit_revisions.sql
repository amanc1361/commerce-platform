ALTER TABLE products ADD COLUMN revision bigint NOT NULL DEFAULT 0;
ALTER TABLE seo_metadata ADD COLUMN revision bigint NOT NULL DEFAULT 0;
ALTER TABLE store_profile ADD COLUMN revision bigint NOT NULL DEFAULT 0;
ALTER TABLE brands ADD COLUMN revision bigint NOT NULL DEFAULT 0;
ALTER TABLE categories ADD COLUMN revision bigint NOT NULL DEFAULT 0;

CREATE FUNCTION bump_admin_edit_revision() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN NEW.revision := OLD.revision + 1; RETURN NEW; END $$;

CREATE TRIGGER products_edit_revision BEFORE UPDATE OF slug,name,model,brand_id,primary_category_id,short_description,description,state ON products FOR EACH ROW EXECUTE FUNCTION bump_admin_edit_revision();
CREATE TRIGGER seo_edit_revision BEFORE UPDATE ON seo_metadata FOR EACH ROW EXECUTE FUNCTION bump_admin_edit_revision();
CREATE TRIGGER profile_edit_revision BEFORE UPDATE ON store_profile FOR EACH ROW EXECUTE FUNCTION bump_admin_edit_revision();
CREATE TRIGGER brands_edit_revision BEFORE UPDATE ON brands FOR EACH ROW EXECUTE FUNCTION bump_admin_edit_revision();
CREATE TRIGGER categories_edit_revision BEFORE UPDATE ON categories FOR EACH ROW EXECUTE FUNCTION bump_admin_edit_revision();
