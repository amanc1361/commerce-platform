CREATE TABLE hero_editor_drafts (
    actor_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    editor_key text NOT NULL,
    payload jsonb NOT NULL,
    PRIMARY KEY(actor_id, editor_key)
);

CREATE TABLE hero_editor_versions (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    slide_id uuid NOT NULL REFERENCES hero_slides(id) ON DELETE CASCADE,
    payload jsonb NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX hero_editor_versions_slide_idx ON hero_editor_versions(slide_id,id DESC);

CREATE TABLE editorial_media_library (
    url text PRIMARY KEY,
    created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE page_editor_versions (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    page_id uuid NOT NULL REFERENCES content_pages(id) ON DELETE CASCADE,
    payload jsonb NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX page_editor_versions_page_idx ON page_editor_versions(page_id,id DESC);

CREATE FUNCTION save_page_editor_version() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    INSERT INTO page_editor_versions(page_id,payload)
    SELECT OLD.id, jsonb_build_object('id',OLD.id,'slug',OLD.slug,'title',OLD.title,'body',OLD.body,'status',OLD.status,'seo',
        COALESCE((SELECT jsonb_build_object('title',COALESCE(s.title,''),'description',COALESCE(s.description,''),'canonical_url',COALESCE(s.canonical_url,''),'robots',COALESCE(s.robots,''),'og_image_url',COALESCE(s.og_image_url,''),'structured_data',s.structured_data) FROM seo_metadata s WHERE s.page_id=OLD.id),'{}'::jsonb));
    RETURN NEW;
END $$;
CREATE TRIGGER save_page_editor_version BEFORE UPDATE ON content_pages FOR EACH ROW EXECUTE FUNCTION save_page_editor_version();
