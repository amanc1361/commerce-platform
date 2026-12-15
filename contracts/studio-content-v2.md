# Studio content handoff

The admin accepts `commerce-section-v1` and `commerce-section-v2`. Studio now exports v2. Files describe proposals only; importing them does not publish or save content automatically.

Identity fields `theme`, `version`, `kind`, `pageKey`, `id` and `type` must match the selected section. `pageKey` is required for v2; legacy v1 defaults to `default` when omitted. Each field key may appear once.

A v2 change has `key`, `type`, `operation`, `before` and `before_present`. `before_present` distinguishes an absent setting from an explicit empty string.

- `operation: set` requires a string `value`. Normal field and list validation applies.
- `operation: inherit` must omit `value`. It removes the setting, allowing the source component's fallback to run. The field must declare `fallback: true` and must not be required. Bound values cannot be reset through this operation.

A missing proposal preserves the current setting. An empty set value writes an explicit empty string. These operations are deliberately distinct.

Example:

```json
{
  "format": "commerce-section-v2",
  "theme": "client-theme",
  "version": "1.2.0",
  "kind": "home",
  "pageKey": "default",
  "id": "campaign",
  "type": "campaign",
  "changes": [
    {
      "key": "heading",
      "type": "text",
      "operation": "inherit",
      "before": "Campaign title",
      "before_present": true
    },
    {
      "key": "caption",
      "type": "text",
      "operation": "set",
      "before": "",
      "before_present": false,
      "value": ""
    }
  ]
}
```

The review marks a conflict when the current value or presence differs from the baseline. Selected conflicts require confirmation. Before applying and after uploading images, the admin compares section identity, settings and field definitions with the reviewed snapshot. If they changed, proposals must be reviewed again. Server-side template revision checks still govern the eventual draft save.

Limits remain 13 MiB for a handoff file, 8 MiB total decoded image bytes, and the theme contract's string, list and document limits. Locally uploaded assets remain in the media library if applying proposals fails.

This format and its implementation have not been tested or built in this work session, at the user's request.


Managed component settings use the existing `set` operation for `number`, `select`, and `checkbox` as well. Numbers are canonical integer strings within the destination field limits; checkboxes are `true`, `false`, or the contract's optional empty string; choices must exist in the destination definition. The destination schema is authoritative. Clearing an optional image uses an empty set string and does not upload an image; it remains distinct from `inherit`.
