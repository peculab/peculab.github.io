# NATEA Seattle networking maintenance

The networking tab runs on GitHub Pages. The static page reads one generated JSON file, and bookmarks, notes, and preferences stay in localStorage under the event ID. The browser has no access to registration data or organizer decisions.

## Synchronize registration

Keep an event-specific organizer folder in approved private storage outside any Git worktree. Keep the original workbook there and update the existing roster as registrations change. The event configuration in `natea-digitimes-2026/scripts/attendee_networking/event.json` names the consolidated roster, on-site additions, and additional review sheets. The summary worksheet is informational. The parser recalculates counts directly from roster rows.

From the website repository root, using Python 3.10 or later:

```sh
python -m pip install openpyxl
python natea-digitimes-2026/scripts/attendee_networking/sync_attendees.py --source /private/roster.xlsx --private-dir /private/natea-2026 --review-only
```

For CSV, export the consolidated roster using UTF-8 and keep the registration status column. The file can use the original Chinese headers or the English aliases in the script. For a source with order-level rows, include an Order ID to sum distinct purchases. Unkeyed duplicate rows use the maximum reported ticket total and should be reviewed. Unidentified extra tickets remain a private count.

For authenticated Drive sync, obtain an authorized Drive read access token for the organizer’s account through the organization’s OAuth flow. Set it as `NATEA_DRIVE_ACCESS_TOKEN` in the current process environment and use `--source google-drive`. Set `NATEA_DRIVE_FILE_ID` to the source workbook ID. The importer uses Drive’s file download endpoint. Keep its sharing settings private.

## Review and enrich

Use the organizer’s enriched workbook as the local roster source. Its candidate LinkedIn, enriched organization, professional background, expertise, verification, and research columns are carried into the restricted review. The private `normalized.json` includes a deduplicated `directory` with both registration statuses and organizer contact coverage. Keep it private. Workbook evidence and registration status do not grant publication permission. Community Insights exports only broad industry and professional-background totals for the consolidated roster, including confirmed and pending registrations, with a minimum group size of five. The confirmed-registration count is reported separately. The map displays these aggregates separately from published profile affiliations. Reuse documented permissions and the existing batch workflow before exporting public profiles.


- Open `organizer-review.csv` and `summary.json` for every normalized record and aggregate results. The two roster scopes remain visible in `normalized.json`. Keep `identity-registry.json` together with `decisions.json` on every run so bookmarks survive updates. Keep `aliases.json` in the same folder. Its keys are normalized lowercase source names and its values are organizer-confirmed display names.
- Use the attendee name and known professional context to search employer, university, speaker, or personal websites. Record candidate LinkedIn links and evidence in `decisions.json` under the roster ID. Search with professional context and keep private contact information out of search queries. Record uncertainty and alternative URLs. Confirm name-only matches with the attendee. Contact the organizer to link a corrected identity across imports using the existing private registry.
- Edit the `profile` object under that ID to set the public-facing name, organization, title, summary, expertise, taxonomy fields, and confirmed LinkedIn URL. Leave an uncertain URL in `candidate_urls`. Set `linkedin_verification` to `verified`, `organizer_provided`, or `attendee_provided` for a reviewed link. The source fields remain available for comparison. For attendee-provided networking interests, set `profile.interests_attendee_provided` to true.
- Set `identity_verification` and `professional_verification` independently. The accepted values are `organizer_provided`, `attendee_provided`, `verified`, `high_confidence`, `pending_review`, `ambiguous`, and `not_found`. Record `candidate_urls`, `source_urls`, `match_confidence`, `review_notes`, and `last_verified_at` when available.
- Check the event registration notice for permission to list the participant in the public directory. If it covers this use, record the notice as evidence and set `publication_consent` to `approved`. Otherwise ask once: “May NATEA Seattle list your name and the professional details you choose on the public DIGITIMES 2026 networking page? You can request a correction or removal at any time.” Record a yes before publishing. A confirmed registration and permission are enough for a basic name-only card unless the identity is ambiguous. Add only professional details the participant supplied or the organizer confirmed for public display. Mark them as attendee-provided, organizer-provided, or verified so draft enrichment stays private. Set `attending_in_person` to true only when known, or false when the attendee will be absent. A completed check-in also establishes on-site attendance. Explicit attendance and confirmed registration are required for recommendations.
- Edit the ordered `featured-review.json` array in the organizer folder. Keep each featured ID stable and link the matching roster using `roster_id` if identity cannot be resolved by exact canonical name. Featured profiles require separate publication consent in that file. Keep Shih-Chieh Hsu’s in-person flag false. Review local avatar authorization before enabling it.
- Set consent to `revoked` or `denied` to remove a profile in the next export. If a person is featured, change the consent in the featured file as well. Keep public Git history in mind when handling removal requests.

## Generate and publish

Run the same synchronization command without `--review-only` to regenerate `natea-digitimes-2026/data/public/networking.json`. Review the exact public diff, verify each profile’s approvals and content, and check the preview. Commit only site code, the generated public JSON, and supporting source files. Merge the review PR through the site’s normal GitHub Pages workflow. The default correction channel is the existing NATEA Seattle LinkedIn page. If an organizer email is confirmed, set `organizerContactEmail` in the forum configuration.

To preview from the website repository root, run `python -m http.server 8000` and open `http://localhost:8000/natea-digitimes-2026/networking/`. Serve only the website checkout. Keep review files in private storage. The public dataset stays empty until permission is documented. If permission covers an attendee-only directory, keep those profiles out of GitHub Pages.

Run tests with:

```sh
python -m unittest discover -s natea-digitimes-2026/scripts/attendee_networking
node --test natea-digitimes-2026/scripts/attendee_networking/networking.test.mjs
```

## Reuse at a future event

Copy the event directory and adjust its homepage, forum configuration, and networking introduction. Supply a new event configuration and a new private folder to the importer. Set the event ID, output destination, taxonomy, workbook ID and sheet names. Prepare featured records and obtain attendance and publication decisions for that event. Any reused professional biography still requires review and fresh event consent.
