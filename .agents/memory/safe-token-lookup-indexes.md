---
name: Safe token lookup indexes
description: Avoid destructive schema prompts when indexing nullable random access-token hashes.
---

For random 256-bit access tokens, a non-unique database index is sufficient for lookup; collision risk is negligible. If a unique constraint is genuinely required on a populated table, use a deliberate migration rather than accepting a prompt to truncate existing rows.

**Why:** Drizzle's schema push requested truncating the populated assessment-session table when a new unique constraint was introduced, and the non-interactive run could not safely proceed.

**How to apply:** When indexing a new nullable hash column for high-entropy tokens, add a non-unique index. Never approve a truncation prompt just to make schema push succeed.
