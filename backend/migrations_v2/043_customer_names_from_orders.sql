-- Only use orders whose recipient phone matches the verified account phone.
WITH latest AS (
  SELECT DISTINCT ON (u.id) u.id,
    trim(regexp_replace(o.address_snapshot->>'recipient_name', '[[:space:]]+', ' ', 'g')) AS full_name
  FROM users u
  JOIN orders o ON o.user_id=u.id AND o.address_snapshot->>'phone'=u.phone
  WHERE u.phone_verified_at IS NOT NULL AND o.status<>'cancelled'
    AND (NULLIF(trim(u.first_name),'') IS NULL OR NULLIF(trim(u.last_name),'') IS NULL)
    AND NOT EXISTS (SELECT 1 FROM user_roles ur JOIN roles r ON r.id=ur.role_id WHERE ur.user_id=u.id AND r.code<>'customer')
    AND char_length(trim(o.address_snapshot->>'recipient_name')) BETWEEN 1 AND 160
  ORDER BY u.id,o.created_at DESC,o.id DESC
)
UPDATE users u
SET first_name=COALESCE(NULLIF(trim(u.first_name),''),NULLIF(split_part(latest.full_name,' ',1),'')),
    last_name=COALESCE(NULLIF(trim(u.last_name),''),NULLIF(substr(latest.full_name,strpos(latest.full_name,' ')+1),''))
FROM latest
WHERE u.id=latest.id AND strpos(latest.full_name,' ')>0
  AND char_length(split_part(latest.full_name,' ',1))<=80
  AND char_length(substr(latest.full_name,strpos(latest.full_name,' ')+1))<=80;
