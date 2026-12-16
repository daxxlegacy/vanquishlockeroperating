# src/lib rules
- Locker number formats: `src/lib/locker-number-format.ts` and SQL `locker_number_format_ok()`; digits-only numbers are valid only where the plant has the `rented` category, enforced by the `lockers_manual_category` trigger, and sort as one run after digits+letters in both `locker_sort_text` and `lockerSortKey` (reindex if the SQL changes).
