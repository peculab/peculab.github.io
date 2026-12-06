import json
import tempfile
import unittest
from pathlib import Path

import sync_attendees as sync


class NetworkingDataTests(unittest.TestCase):
    def setUp(self):
        self.config = sync.read_json(sync.CONFIG, {})

    def test_workbook_csv_status_aliases_and_deduplication(self):
        with tempfile.TemporaryDirectory() as temp:
            path = Path(temp) / "roster.xlsx"
            from openpyxl import Workbook
            workbook = Workbook()
            sheet = workbook.active
            sheet.title = self.config["source"]["roster_sheets"][0]
            rows = [
                ["姓名", "Zeffy 活動報名", "有效票數", "Order ID", "公司（原始資料）"],
                ["Fixture Legacy", "已完成", 2, "first", "待補"],
                ["Fixture Updated", "已完成", 2, "first", ""],
                ["Fixture Updated", "已完成", 1, "second", ""],
                ["Fixture One", "尚未完成", 0, "", ""],
                ["Fixture Two", "尚未完成", 0, "", ""],
                ["Fixture Three", "尚未完成", 0, "", ""],
            ]
            for row in rows:
                sheet.append(row)
            workbook.save(path)
            registry = {}
            aliases = {"fixture legacy": "Fixture Updated"}
            people, duplicates = sync.normalize(sync.roster_rows(str(path), self.config), registry, aliases)
            csv_path = Path(temp) / "roster.csv"
            import csv
            with csv_path.open("w", encoding="utf-8-sig", newline="") as stream:
                csv.writer(stream).writerows(rows)
            repeated, _ = sync.normalize(sync.roster_rows(str(csv_path), self.config), registry, aliases)
        self.assertEqual(set(people), set(repeated))
        self.assertEqual(duplicates, 2)
        self.assertEqual(len(people), 4)
        davis = next(p for p in people.values() if p["display_name"] == "Fixture Updated")
        self.assertEqual(davis["original_organization"], "")
        self.assertEqual(davis["valid_tickets"], 3)
        self.assertEqual(davis["unidentified_additional_tickets"], 2)
        sync.merge_reviews(people, {}, {})
        stats = sync.summarize(people, duplicates)
        self.assertEqual((stats["confirmed_registrations"], stats["pending_registrations"]), (1, 3))

    def test_approval_gates_allowlist_and_featured_deduplication(self):
        rows = list(sync.table([["Name", "Registration Status"], ["Test Attendee", "confirmed"], ["Test Organizer", "confirmed"]], True))
        people, duplicates = sync.normalize(rows, {})
        by_name = {p["display_name"]: p["id"] for p in people.values()}
        basic = {"publication_consent": "approved", "identity_verification": "verified", "professional_verification": "verified", "attending_in_person": True}
        decisions = {person_id: {**basic, "profile": {"display_name": name, "email": "example@example.invalid",
            "linkedin_url": "https://www.linkedin.com/in/example/"}} for name, person_id in by_name.items()}
        featured = [{"id": "lead", "display_name": "Test Organizer", "publication_consent": "approved", "attending_in_person": False}]
        sync.merge_reviews(people, decisions, {})
        public = sync.build_public(self.config, people, featured, sync.summarize(people, duplicates))
        self.assertEqual(len(public["attendees"]), 1)
        self.assertFalse(public["featured"][0]["available_on_site"])
        self.assertIsNone(public["statistics"]["confirmed_registrations"])
        self.assertNotIn("example@example.invalid", json.dumps(public))
        self.assertNotIn("publication_consent", json.dumps(public))
        person_id = by_name["Test Attendee"]
        decisions[person_id]["identity_verification"] = "ambiguous"
        sync.merge_reviews(people, decisions, {})
        self.assertEqual(sync.build_public(self.config, people, featured, sync.summarize(people, 0))["attendees"], [])
        decisions[person_id]["identity_verification"] = "verified"
        decisions[person_id]["publication_consent"] = "revoked"
        sync.merge_reviews(people, decisions, {})
        self.assertEqual(sync.build_public(self.config, people, featured, sync.summarize(people, 0))["attendees"], [])

    def test_confirmed_participant_can_publish_without_enrichment(self):
        rows = list(sync.table([["Name", "Registration Status"], ["Basic Fixture", "confirmed"], ["Pending Fixture", "pending"]], True))
        people, duplicates = sync.normalize(rows, {})
        decisions = {
            person_id: {"publication_consent": "approved", "profile": {"organization": "Tentative employer", "linkedin_url": "https://www.linkedin.com/in/unverified-example/"}}
            for person_id in people
        }
        sync.merge_reviews(people, decisions, {})
        public = sync.build_public(self.config, people, [], sync.summarize(people, duplicates))
        self.assertEqual([p["display_name"] for p in public["attendees"]], ["Basic Fixture"])
        self.assertNotIn("linkedin_url", public["attendees"][0])
        self.assertNotIn("organization", public["attendees"][0])

    def test_workbook_enrichment_and_email_stay_in_organizer_directory(self):
        rows = list(sync.table([
            ["Name", "Registration Status", "Email", "Organization (enriched)",
             "LinkedIn URL (candidate)", "Professional title / background", "Expertise"],
            ["Test Person", "confirmed", "example@example.invalid", "Test Company",
             "https://www.linkedin.com/in/unverified-example/", "Test engineer", "Testing"],
        ], True))
        people, duplicates = sync.normalize(rows, {})
        person_id = next(iter(people))
        sync.merge_reviews(people, {person_id: {"publication_consent": "approved"}}, {})
        private = sync.organizer_directory(people, [])[0]
        self.assertEqual(private["registration_email"], "example@example.invalid")
        self.assertEqual(private["organization"], "Test Company")
        self.assertEqual(private["linkedin_candidates"], ["https://www.linkedin.com/in/unverified-example/"])
        public = sync.build_public(self.config, people, [], sync.summarize(people, duplicates))["attendees"][0]
        self.assertEqual(public["display_name"], "Test Person")
        self.assertNotIn("registration_email", public)
        self.assertNotIn("linkedin_url", public)
        self.assertNotIn("organization", public)

    def test_community_insights_include_pending_and_suppress_small_groups(self):
        results = sync.community_insights([
            *[{"registration_status":"confirmed", "professional_title":"Software Engineer"} for _ in range(5)],
            *[{"registration_status":"confirmed", "professional_title":"Investment Analyst"} for _ in range(4)],
            {"registration_status":"pending", "professional_title":"Investment Analyst"},
            {"registration_status":"pending", "professional_title":"Government staff"},
            *[{"registration_status":"featured_only", "professional_title":"Government staff"} for _ in range(5)],
        ])
        self.assertEqual(results["industry"], [
            {"label":"Business and professional services", "count":5},
            {"label":"Technology and engineering", "count":5},
        ])
        self.assertEqual(results["background"], [
            {"label":"Business, operations and community", "count":5},
            {"label":"Engineering, technology and research", "count":5},
        ])

    def test_disallowed_profile_values(self):
        for fields in [
            {"linkedin_url": "https://linkedin.com.evil.example/in/example"},
            {"professional_summary": "Reach me at example@example.invalid"},
            {"networking_interests": ["Mentorship"]},
            {"industry_categories": ["Invented industry"]},
            {"avatar_url": "../assets/speakers/../../private.jpg"},
        ]:
            with self.subTest(fields=fields), self.assertRaises(ValueError):
                sync.project({"display_name": "Fixture", **fields}, "fixture", False, True, self.config)

    def test_rejects_private_path_in_checkout(self):
        with self.assertRaises(ValueError):
            sync.ensure_private(sync.ROOT / "private-test")


if __name__ == "__main__":
    unittest.main()
