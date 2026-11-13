# Phase 14: access management

Phase 14 makes the identity tables operational without trusting role labels in
JWTs or importing users from another website.

## Backend

- paginated user search with current account state, roles and order count
- database-backed role and permission overview
- custom role creation, editing and safe deletion
- atomic user activation and role replacement
- session revocation after every user-access change
- protection against self-lockout and removal of the final active administrator
- protected built-in administrator role

The migration adds explicit `users.*` and `roles.*` permissions. Only the
administrator receives write access; order managers receive read-only user
access.

## Admin panel

The responsive access section supports user search, activation, multi-role
assignment, permission editing and custom role creation. It contains no seeded
or imported user data.
