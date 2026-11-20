CREATE TABLE store_profile (
    singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
    profile jsonb NOT NULL CHECK (jsonb_typeof(profile) = 'object')
);
