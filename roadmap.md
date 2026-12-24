# Import P2 and P3 locker numbers
- [x] Step 1 preview reported, nothing changed: P2 1,170 Full (Receiving 594, 1st Floor 378, Walkway Café 198); P3 588 (Block C 396, Block D 192; 516 Shoe incl. 24 single-letter Z + 72 Staff); no duplicates or invalid numbers; P1 has no single-letter Z lockers (only ZZ01–ZZ18, Staff). Parsed list kept at /tmp/plants_import.json (re-read the uploads if gone).
- [x] Step 2 applied: 1,170 P2 and 588 P3 lockers inserted (one all-or-nothing statement per plant, list fingerprints equal to the files), empty, blank key lock/unit/row, spare key blank; one audit entry per plant in the status log under Farid; no occupancy rows or map layout. Each locker also has an automatic "(new locker)" line in Locker change history, source "import".
- [x] Step 3 verified signed in as Farid: P2 1,170 (594 / 378 / 198) and P3 588 (396 / 192) with list fingerprints equal to the files; P1 still 11,490 live lockers with unchanged per-location and occupancy counts; Lockers, Occupancy, Spare Keys and Add Locker open in P2/P3; blank key lock shows "—" and the "No key lock" filter returns all 1,170.

# Plant-specific categories (replaces the Z = Shoe request)
- [x] Withdrew the Z = Shoe change (0018 restores the database rule; client helper restored).
- [x] Database (0018): plant scheme + site_categories (P1 standard 18/18/40/40; P2/P3 manual Full 18, IDL units unset), lockers.category (P2 1,170 and P3 588 = main, P1 blank), 'idl' allowed, triggers default/validate the stored category and copy it onto occupancy in manual plants, admin-only reclassify_lockers with change-log rows, plant_categories reader, optional category filter on Lockers and Spare Keys searches, occupancy stand-in rows use the stored category.
- [x] App: plant categories in Occupancy filter/import/clear, Status by Locker Category (IDL units "—"), Add Locker Category select, Lockers and Spare Keys category filter and export column, Edit Occupancy, P2/P3 Reclassify tab (typed range/list or uploaded list, preview, confirm), no Staff/Shoe/HR wording in P2/P3; P1 screens and requests unchanged.
- [x] Verified signed in as Farid: P1 table Full 10,224 / Staff 666 / Shoe 560 / HR 40 = 11,490, original filters and Reclassify scan tool; P2 Full 1,170 / IDL 0 and P3 Full 588 / IDL 0; moved P2 1A and 1B to IDL via typed list and back via range 1A-1B; uploaded-list preview (move / already / not found / problem); rollback-only database test as Farid for P1/P2/P3 rules; 13 rule tests pass; build OK. The 1A/1B test left four lines in P2's locker change history.
- [ ] Waits on Farid: the IDL locker list, and IDL compartments per cabinet (units_per_cabinet).
- [ ] Not built: Roster Sync and the Occupancy Excel import still expect P1's sheet layout; P2/P3 need their own file layout from Farid.

# Multi-plant support (P1 / P2 / P3)
- [x] Phase 1 read-only audit and plan reported; baseline row counts captured (lockers 11,499 incl. 9 soft-deleted, occupancy 11,935, terminations 2,622). Nothing changed.
- [x] Phase 2 database applied in one migration (0013): sites P1/P2/P3, user_site_access (all 6 users P1; Farid P1+P2+P3; any admin may grant), site_id NOT NULL on 23 tables backfilled to P1, per-site uniqueness (lockers, active occupancy, terminated occupancy, terminations), site-leading indexes, restrictive "Site access required" policy on every site table, site-scoped RPCs/triggers/views, attachment read guard. Verified: all 23 table counts and content fingerprints identical before/after; P2-only user sees 0 rows and every RPC is blocked for P1; "1A" created in P2 beside P1's (rolled back); P1 write paths pass in rollback. Waits for Farid's OK for Phase 3.
- [x] Review follow-up (0014): cross-site re-linking of replies/terminations/audit rows is blocked on update; public ticket lookup filters replies by site; roster upload now matches on site + locker number (works again once published).
- [x] Access rules replaced on Farid's change note (0015): "Plants" wording; user_sites = one assigned plant per user (all 6 on P1); admin_site_access = plants each admin may open (5 admins P1; Farid P1+P2+P3); user_site_ids() gives admins their granted plants and non-admins only their assigned plant; only admins can change either table; promotion to admin keeps the assigned plant; user_site_access retired read-only. Verified in rollback: viewer cannot move or grant themselves, a viewer moved to P2 sees 0 P1 rows and P1 calls are refused, an unassigned user sees nothing, a P1-only admin cannot read or write P2, Farid lists P1/P2/P3; all 26 table fingerprints identical to the Phase 2 baseline. Waits for Farid's OK for Phase 3.
- [x] Phase 3 app (0016 + app): the chosen plant is sent with every database request and the database narrows access and files new rows under it; admin-only "Select a plant" page (search, locker/occupant counts) and header "Plant" selector with remembered last plant; non-admins go straight into their assigned plant; Admin → Users "Plant" control (one plant for non-admins, plant access ticks for admins, plant for new accounts); per-plant saved settings, map layout and data backups; /p2/... and /p3/... public pages, QR links and plant-aware lookup/ticket/FAQ services (deployed). Verified signed in as Farid: chooser, P1 pages unchanged, P2 empty on every page, a locker added in P2 lands in P2 and P1's 1A is untouched, P2-only backup, public P1/P2/P3 lookups; all 26 table fingerprints identical apart from one real live lookup; test rows removed.
- [ ] After Farid publishes: remove the TEMPORARY P1 bridge (P1 fallback in current_site_id()/default_site_id()) so a request without a plant is refused instead of landing in P1.
- [ ] Not clicked through: a non-admin account's sign-in, and changing a user's plant from Admin → Users (covered by database tests only).

# Simplify Admin sections
- [x] Remove Core Operations, Data & Reconciliation, and People Lifecycle shortcuts; preserve Overview counts and all routes.
- [x] Move unchanged Backup & Restore below System audit/migration check and above histories; discard removed saved section values.
- [x] Verified signed-in three remaining sections, retained Overview pending counts, correct System panel order, discarded legacy keys, unchanged restore controls, and real Data Backup (7 tables / 26,017 rows); no restore executed. Desktop/666px checks, targeted unused-import lint, browser errors, and preview compilation pass.

# Admin deletion cleanup and locker change history
- [x] Removed Deletion Audit and its unused component; duplicate cleanup RPC no longer writes audits. Deleted exactly 18 matching entries; 10 unrelated entries and table retained.
- [x] Added non-blocking field-level trigger, masked ID/prefix-change handling, insertion/deletion rows, indexed admin-only reads and no automatic retention job. Explicitly revoked inherited app writes in follow-up migration; operation sources set in existing RPCs and bulk status wrapper.
- [x] Added 50-row filters/exports, last 10 identity changes, shared Locker Detail links and admin-only per-locker history; no Lockers/Occupancy route changes.
- [x] Verified as Farid: 1001F name/badge/masked ID three rows; bulk Empty→Unknown→Empty rows; blank test details restored and no test Occupancy rows. Twelve JS tests and rollback-only DB masking, prefix, noise, delete, relocation, fail-open, access and 50/5 paging tests passed. Filtered CSV/Excel, locker opening and mobile no-overflow passed; runtime errors absent, build OK. Complete report supplied.

# Approved permanent relocation with preserved Map
- [x] Captured all nine signed-in Map tabs/counts and cells; category/status and location totals saved in private batch audit.
- [x] Backfilled map_location for all 11,499 records and masked view; new-locker payload and insert trigger initialize placement. Saved/default layouts untouched.
- [x] Atomically relocated 5,670 lockers and 6,176 Occupancy rows with reversible mapping and Farid audit; protected fields, 5,820 outside-range lockers and historical snapshots verified unchanged. Refreshed all requested caches and current location choices.
- [x] Ten range rules and ten JS tests pass; signed-in examples verified on both pages, 1516A absent before/after. Map tabs/counts/order/positions and category table identical; separate live transfer changed cells 416/970 between captures. Latest build OK, no runtime errors; report lists all 15 changed files.

# Lookup attempt visibility
- [x] Added private ID-free snapshots, admin-only 50-row search/filter/export, trailing-hour review flags and shared Locker Detail; deployed existing lookup/ticket services while excluding throttle logs from their unchanged rate-limit counters.
- [x] Daily 02:00 UTC 90-day cleanup active; rollback-only threshold/retention/privacy rules and eight focused tests pass. Verified live success/four generic failures, five enriched sample rows, pagination, exports, standard detail, desktop/mobile and build OK. No Lockers/Occupancy/public-page edits; user-agent not already logged, ID checks not added. First scheduled cleanup awaits its normal daily run.

# Bulk spare key status card
- [x] Added isolated admin-only card, shared title-aware reader, tested preview/normalization, downloads and 100-row paging; original status card and Lockers/Occupancy pages unchanged.
- [x] Added admin-only guarded 500-row RPC with atomic spare-key audit, optimistic/cache reconciliation and clearly marked Spare key log entries; numeric and stale rows skipped and unsigned/501-row calls rejected.
- [x] Verified five distinct lockers / six input rows: one change, two unchanged, three problems; sample 1B changed Missing → Unknown and restored Missing through the same card, all other fields unchanged, Spare Keys and Spare key audit UI readback passed. 301-change typed confirmation and pagination verified; 14 tests and compilation pass. New card fits mobile; pre-existing Upload tab strip overflows at 375px and was left unchanged. Four verification audit entries remain (two apply/restore runs).

# Copyright and proprietary license
- [x] Add exact owner license, private package metadata, ownership-only README and non-generated source headers.
- [x] Add shared non-overlapping footer, root author/copyright metadata and authenticated leaf noindex, nofollow without hiding public QR pages.
- [x] Verified 108 source headers with no library/component code changes, 28 existing rule tests, authenticated footers and noindex on eight pages, public QR footers without noindex at 1280/375/320px, unchanged Lockers/Occupancy content positions, no runtime errors and passing preview compilation; complete 114-file list supplied.

# Correct Phase 3 map placement
- [x] Previewed live row: 6631 | 6632 | 6633 | WUXI | empty | empty → 6631 | 6632 | 6633 | 6796 | 6797 | 6798; columns 6/7 free, no grid expansion needed.
- [x] Updated only Phase 3 saved cells with guarded transaction and matched the default to the saved Phase 3 sheet. Preserved other cells and locations; removed prior below-row duplicates and WUXI. Signed-in verification: new units green, 0/6, clicking 6796 opens 6796A–F; three tests pass. Count discrepancy explained: tab previously 112 including WUXI plus the already-added three units; now 111 real units (108 original +3), not the requested 112.

# Add 18 lockers 6796A–6798F
- [x] Preview checked: no target collisions, exact Phase 3 Locker Room exists; 6794/6795 are Parking Manager, so proposed defaults come from all 648 Phase 3 numeric lockers. Visible total 11,472 (11,481 including 9 soft-deleted); location 648. Await confirmation before insertion.
- [x] Revised numeric-lock preview: exact key_lock and unit_type Numeric Lock, row_label Phase 3 Locker Room from closest series 6633. Propose explicit spare_key_status null (existing numeric rows incorrectly retain missing/available; do not copy those). Existing spare query/export/summary and combination-lock warnings exclude numeric locks; missing identity filters count only active lockers. No inserts or existing-row changes.
- [x] Inserted all 18 approved empty unassigned Numeric Lock lockers atomically with null spare-key status and confirmed Phase 3 row label; one Farid audit entry and zero Occupancy rows. Saved map groups placed below 6631–6633 without overlaps; default map extended without moving existing cells.
- [x] Published 18 committed rows through existing cache patch and map refresh; signed-in map opens all three six-compartment groups and detail shows N/A. Verified total 11,490, Phase 3 648 → 666, Spare Keys 6,035 total / 3,763 missing unchanged; searches exclude all three series and actual Excel export has 6,035 rows with zero new lockers. Six rule tests pass and build OK.

# Remove Spare Key sync and Upload History (replacement request)
- [x] Removed the added Spare Keys upload button/dialog and deleted exclusive sync helper/tests; original listing/export unchanged. Shared reader no longer has spare mode; roster parser/header helper retained.
- [x] Upload has exactly the five requested tabs in order and the exact subtitle; no history UI/reads or stale links remain. Roster Sync's upload_history insert, backups, generated types, database records and migrations retained. Tabs are not persisted; stale URLs open Roster Sync.
- [x] Signed-in verification opened all five panels, parsed title-row CSV through the retained roster worker, exported 6,035 Spare Keys rows and confirmed no upload button/history reads/browser errors. Six roster tests pass, changed reader/Upload imports lint clean, latest build OK. Prior isolated test locker 1D is restored to available.

# Spare Key export-compatible sync
- [x] Accept export and legacy headers (including source typo Physicial Key) through shared title-aware multi-sheet worker; show detected columns and legacy last-row-wins duplicate overrides.
- [x] Preview all changes including unlisted-to-missing, require Confirm, apply with previous-status guards, patch returned committed rows and audit spare-key transitions; no Occupancy writes or page/cache modifications.
- [x] Eleven rule tests passed; signed-in original sample detects row 3 on both sheets (2,191 + 97 rows), previews 1,273 changes including 492 unlisted-to-missing without applying. Full export/title-row CSV confirms one isolated change, reads it back, then restores original status; audit rows verified with admin email. Browser errors absent, build OK; logic lint clean excluding repository formatting conventions.

# Roster Check shared reader
- [x] Added shared header-name reader for all sheets/CSV and repeated contractor headers, safe badges, summaries and ephemeral background worker parsing; six new rule tests passed.
- [x] All three cards use the reader; matching priorities/settings and full exports retained, permission-aware ID display/export masking and confirmations preserved, all result tables scrollable with 100 rendered rows.
- [x] Signed-in imports passed for 11,200-row equivalent workbook, all match modes, title-row CSV and specific missing-ID feedback. Both fill downloads verified against existing locker matches without writes; no browser errors, build OK, 12 combined rule tests passed. Original October workbook absent, so exact 11,196-row sample verification remains unavailable.

# Remove Reconcile Duplicates tab
- [x] Remove the tab, content, unused imports, and its exclusive component/export helpers; preserve Occupancy duplicate tools and shared dependencies.
- [x] Audited whole-codebase leftovers: no exclusive external helpers, i18n, links, RPCs or tables; retained historical/generated page_duplicates permission references and all shared dependencies. No database changes.
- [x] Signed-in verification passed: default and stale duplicate URLs open HR Listing; all four remaining tabs and Occupancy duplicate tools open, with live history/reactivation results. Preview build OK, targeted unused-import lint clean, 13 preserved-rule tests passed, no browser errors. Outer tabs were never persisted; HR bucket persistence unchanged.

# Termination type, reason and category
- [x] Added safe multi-layout HR parser, exact reason mapping, warnings, Needs check list, no HR national ID output and local-date defaults; 14 combined rule tests passed.
- [x] Added nullable metadata and exact-only backfill in 0005; extended atomic termination and existing paged occupancy search, role-masked history RPC; 0006 preserves HR OTHER rows with missing type while manual forms require it.
- [x] Updated both termination forms, HR Listing editable reasons/admin-only expanded notes/exports and Occupancy badges/filter/history/masked exports; same-origin in-memory handoff preserves private notes without URLs or persistence.
- [x] Signed-in checks passed for AWOL filtering and second page, OTHER type validation, real HR import, editable reason and new-tab handoff; rollback-only SQL verified metadata, idempotent retry, spare keys, admin/viewer detail masking and failure rollback. Parsed 177 rows from Terminated_List_Fatihah_-_19_May_26.xlsx, zero Needs check; five sanitized samples available. Build OK; no new live test terminations.

# Restore verification test lockers
- [x] Restored 1000A, 1000B, 1000C, 1001A and 1001B in one transaction using equivalent admin snapshot logic; recovered national IDs from the preserved occupancy rows, reactivated those same rows without inserts, and marked all five terminations undone.
- [x] Added one status audit note per locker: Restored after verification testing, under Farid's admin identity. Verified all five saved names/badges/statuses and matching national IDs; signed-in Occupancy shows Active 9,526 and Duplicate Terminated 0 groups, and Admin marks restored history. No browser errors.

# WX locker rename
- [x] Preview 216 lockers and confirm no collisions.
- [x] Rename all 216 lockers and exact linked references atomically, preserving unit_type, categories, dates, and audit mapping.
- [x] Rename 36 map labels without changing positions and refresh all three caches plus saved map layout.
- [x] Verify total 11,472, zero WX, unchanged non-number data, 6103A search/history/key fields, 6108A transfer history, and map compartments in Farid's signed-in session.

# Duplicate termination fix
- [x] Deduplicate termination history cards without changing Active/Transfer/Swap events or delete targets; display reason and admin email.
- [x] Make occupancy termination synchronization idempotent and refresh caches in the correct order.
- [x] Remove identical terminated occupancy duplicates (0 found/removed) and add the unique guard plus conflict-safe insert RPC.
- [x] Run 5 passing rule tests and verify isolated termination from Lockers through Occupancy history; one new terminated occupancy record, one kept card with reason/email, retry unchanged. Existing stat counts one terminated locker per locker number, not every historical row. Test fixture removed; locker total restored to 11,472. Build OK.

# Simplified Add Locker
- [x] Three-field form with validated number, existing location/key dropdowns, and friendly duplicates.
- [x] Empty unassigned insert with derived unit category and immediate naturally sorted first-page update, followed by server reconciliation.
- [x] Nine rule tests passed; signed-in invalid/duplicate/add flow and desktop/mobile dialog verified; test locker removed. Build OK.

# Admin cleanup
- [x] Confirm RunHistoryPanel has no other consumers; remove automation card, state key, run-history block, unused imports, and automation wording.
- [x] Delete both automation redirect routes and the unused run-history panel; leave occupancy synchronization and retained audit panels unchanged.
- [x] Generated route tree contains neither redirect; signed-in Admin shows Termination History and Deletion Audit without automation, stale saved automation state is discarded, no browser errors, and build OK.

# Status log cleanup noise
- [x] Remove status-log writes from duplicate-history and duplicate-occupant cleanup; confirm terminated cleanup RPC logs only deletion audit.
- [x] Hide duplicate-removed entries in the viewer without touching Lockers/Occupancy search, pagination, or caching.
- [x] Deleted 2,262 matching status-log entries; zero remain. Filter rule test passed, signed-in viewer excludes cleanup noise, no browser errors, and build OK. Applied as a one-time data cleanup, not a schema migration.

# Atomic termination
- [x] Capture real before/after records for Lockers 1000A and HR Listing 1000B; both produced one occupancy row, one independent termination, no fallback insert. One unrelated same-name/different-badge history pair exists across lockers.
- [x] Added admin-only atomic RPC and both unique guards in 0004; exact occupancy duplicates removed: 0; existing active termination duplicate groups: 0.
- [x] All four terminateLocker callers use final committed cache state; both dialogs no longer invent patches; HR failures toast per locker; upload failures stop with a toast. No search/pagination changes.
- [x] Verified 1000C single and 1001A/1001B HR bulk, each one occupancy row/termination/history card; simultaneous duplicated requests returned 200/200 with one write. Rollback-only database rule tests passed for normalized multi-category rows, other-person history, spare keys, Undo snapshot, noop retry, fallback, rollback and admin-only access. Seven code tests pass, controlled UI error visible, no browser errors, build OK. Five requested real test terminations retained; Active occupancy 9,526 → 9,521, lockers 11,472 unchanged, duplicate badge groups 0. An unrelated live termination happened during checks, so historical total comparison is not isolated.
# Occupancy categories in P2/P3 (fix request)
- [x] Checked all five causes: already fixed in the preview by the plant-categories work (not yet published). P2 Full 1,170 / IDL 0, P3 Full 588 / IDL 0, P1 four categories unchanged. Only leftover fixed: phone layout showed the raw category code.

# Shared lockers (P2/P3)
- [x] Database 0019/0020: plant setting, locker flags (limit fixed at 2), sharers table closed to direct access, guards, masked reader, RPCs, promote wrapper, reveal, search by sharer, Occupancy sharer rows.
- [x] Locker window section, termination promote choice (both forms), Lockers badge/filter/export, Occupancy rows/history/export/End sharing, HR Listing ends sharers, Roster Check and ID check count sharers, Locker Inquiry finds sharers (badge only, confirmed by Farid).
- [x] Verified in P2 on locker 1A with test people, then removed them; P1 counts and pages unchanged.
- [ ] Not done: Roster Sync and the Mednefits tab work on main occupants only; Lockers export still gives the main occupant's full ID to people allowed to see IDs (existing behaviour) - waits on Farid's decision.

# Rented Locker, P3 without IDL, key locks (P2/P3)
- [x] Preview approved; "Pull Lock" saved as P1's "Pull Key Lock Rectangle".
- [x] Database 0022/0023: 'rented' category (P2), IDL removed from P3, 3-digit numbers for Rented only, 001-090 sort as one run.
- [x] Data: 90 Rented lockers added; key locks set (P2 Walkway Café 198 Numeric Lock, 1st Floor 378 and Rented 90 Pull Key Lock Rectangle, P3 588 Pull Key Lock Rectangle); one audit entry per plant.
- [x] Verified in P2, P3 and P1 in the preview; 67 rule tests pass.
- [ ] Waiting on Farid: key lock for P2 Receiving (594, blank); units per cabinet for Rented and IDL; the IDL list.

# Fourth plant: Coherent Malaysia P2A
- [x] Database 0025: plant P2A (order P1, P2, P2A, P3), Full Locker only, Farid's access, plant codes no longer a fixed list.
- [x] Public /p2a/... addresses checked against the plant list; browser storage of P2 no longer overlaps P2A.
- [x] Shared lockers switched on in P2A at Farid's request (data change after 0025).
- [x] Review: unknown or unverifiable plant addresses no longer open a public page. Not done: shared-lockers-on for P2A is a live setting, not in a migration (data-only; needs Farid to ask).
- [x] Verified in the preview: chooser and header order, every page empty with no errors in P2A, Add Locker shows only Full Locker, QR addresses /p2a/..., P1 11,490 / P2 1,260 / P3 588 unchanged; rollback-only server test for the 1A test locker and a non-admin without P2A.

# Spare key quantities (P2 / P2A / P3)
- [x] Database 0026: plant setting, locker counts, log table, take / return / set total / bulk RPCs, status sync, out-of-keys filter and key totals; rollback-only rule test passed.
- [x] Spare Keys page: columns, cards, out-of-keys filter, actions, history, plant-wide log, bulk set total (filters, list, file).
- [x] Locker Detail and Lockers list "Keys: n/m available"; Terminate warning from counts.
- [x] Verified in the preview: P1 unchanged, P2 100A set 2 / take / take / third blocked / return, log with admin email, Numeric Lock without controls, bulk preview by location (377) and a confirmed 3-locker range; test data removed.
- [x] Review fixes (0027): hand-edited status can no longer contradict the counts; log email comes from the signed-in account.
- [ ] Not clicked: Terminate warning (no occupied P2 locker with a key taken), bulk file upload, Excel export, phone layout.

# Rented Locker DSO label and NationGate lockers (P2)
- [x] Label of P2 category 'rented' is "Rented Locker DSO" (setup row); no hard-coded label left in code or in the 3-digit refusal messages (0028); files accept the new label, the old one and the code. Verified in P2 (90), P1 / P2A / P3 unchanged.
- [x] NationGate Step 2 (0029): category 'nationgate' in P2, P7-0000 numbers only for it (server and app), typed ranges read the hyphen, 50 lockers P7-0749 … P7-0798 added at Walkway Café with Pull Key Lock Rectangle, one audit entry.
- [x] Verified in the preview: P2 1,170 / 0 / 90 / 50 = 1,310, Walkway Café 338 (198 Numeric, 140 Pull), search with and without hyphen, order, Locker Detail, Add Locker refusals; P1 11,490, P2A 0, P3 588 unchanged.
- [x] Review: a P7 number typed without its hyphen (P70750) is now found in Lockers, Occupancy and Spare Keys, in P2 only.
- [ ] Not clicked: Reclassify and bulk key totals with a typed P7 range (covered by rule tests), exports, the public identity-update form with a P7 number, Record Intake.
- [ ] Waiting on Farid: units per cabinet for Rented Locker DSO and NationGate.

# Identity Update plant titles
- [x] Read the URL's active plant code from sites for the public heading and browser title; label Support QR cards and PNG filenames with the selected plant.
- [x] Verified four public URLs and tab titles, unknown plant 404, P2-only submission (removed after check), four Support QR headings and PNG downloads, 84 tests, and build OK.

# Protected Owner accounts
- [x] Confirm both Farid accounts; protect the current account and reserve automatic ownership for the Gmail signup.
- [x] Add owner guards, restore filtering, badge, locked controls and audit display.
- [x] Finish lifecycle guards, owner-change audit, self-recovery fix (0032) and concurrency checks.
- [x] Verified in preview as Farid: Owner badge, Owner protection log, Restore system skipping owner rows (test log row removed), 88 rule tests and build OK.
- [ ] Not verified live with a non-owner admin account (creating a temporary test user was declined); direct failed table writes are blocked by triggers but Postgres rolls back inserts inside an aborted transaction.
