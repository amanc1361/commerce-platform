-- Related/complementary products are public catalog data too.
CREATE CONSTRAINT TRIGGER storefront_cache_revision
 AFTER INSERT OR UPDATE OR DELETE ON related_products
 DEFERRABLE INITIALLY DEFERRED FOR EACH ROW
 EXECUTE FUNCTION storefront_bump_revision('catalog');
