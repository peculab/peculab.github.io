"""Normalize the event workbook and generate consent-gated static data."""
import argparse
import csv
import io
import json
import os
import re
import unicodedata
import urllib.request
import uuid
from collections import Counter
from pathlib import Path
from urllib.parse import urlsplit

ROOT = Path(__file__).resolve().parents[3]
EVENT = Path(__file__).resolve().parents[2]
CONFIG = Path(__file__).with_name("event.json")
PUBLIC_FIELDS = (
    "id", "display_name", "full_name", "preferred_name", "name_aliases",
    "organization", "professional_title", "professional_summary", "affiliations",
    "industry_categories", "expertise_tags", "networking_interests", "career_stage",
    "linkedin_url", "professional_website", "avatar_url", "event_roles", "updated_at",
)
VERIFIED = {"organizer_provided", "attendee_provided", "verified", "high_confidence"}
STATUSES = VERIFIED | {"pending_review", "ambiguous", "not_found"}
HEADERS = {
    "name": ("姓名", "Name", "Full Name"),
    "preferred_name": ("英文名", "Preferred Name"),
    "email": ("Email", "電子郵件"),
    "organization": ("公司（原始資料）", "Organization", "Company"),
    "background": ("職業／產業背景（原填）", "Professional Background", "Title"),
    "member": ("NATEA 會員", "NATEA Member"),
    "registration": ("Zeffy 活動報名", "Registration Status"),
    "tickets": ("有效票數", "Valid Tickets"),
    "checkin": ("現場報到", "Check-in"),
    "volunteer": ("志工狀態", "Volunteer Status"),
    "notes": ("備註／待核對", "Review Notes"),
    "order": ("Order ID", "訂單編號"),
    "linkedin": ("LinkedIn", "LinkedIn URL"),
}
MISSING = {"", "待補", "n/a", "unknown", "not specified", "—"}
LINKEDIN = re.compile(r"https://(?:www\.)?linkedin\.com/in/[\w%-]+/?", re.I | re.ASCII)
PRIVATE_TEXT = re.compile(r"[\w.+-]+@[\w.-]+\.[A-Za-z]{2,}|(?<!\w)(?:\+?1[-. ]?)?(?:\(\d{3}\)|\d{3})[-. ]?\d{3}[-. ]?\d{4}(?!\w)")


def clean(value):
    value = " ".join(unicodedata.normalize("NFKC", str(value or "")).split())
    return "" if value.casefold() in MISSING else value


def normalized_name(value, aliases):
    return aliases.get(clean(value).casefold(), clean(value))


def read_json(path, default):
    return json.loads(path.read_text(encoding="utf-8-sig")) if path.exists() else default


def save_json(path, data):
    path.parent.mkdir(parents=True, exist_ok=True)
    temp = path.with_suffix(".json.tmp")
    temp.write_text(json.dumps(data, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    temp.replace(path)


def roster_rows(source, config):
    if source == "google-drive":
        token = os.environ.get("NATEA_DRIVE_ACCESS_TOKEN")
        if not token:
            raise ValueError("Set NATEA_DRIVE_ACCESS_TOKEN or provide a local workbook.")
        file_id = config["source"].get("drive_file_id") or os.environ.get("NATEA_DRIVE_FILE_ID")
        if not file_id or not re.fullmatch(r"[\w-]+", file_id):
            raise ValueError("Set NATEA_DRIVE_FILE_ID to the private workbook ID.")
        request = urllib.request.Request(
            f"https://www.googleapis.com/drive/v3/files/{file_id}?alt=media",
            headers={"Authorization": f"Bearer {token}"},
        )
        with urllib.request.urlopen(request, timeout=30) as response:
            source = io.BytesIO(response.read())
    else:
        source = Path(source).resolve()
        ensure_private(source)
        if source.suffix.lower() == ".csv":
            with source.open(encoding="utf-8-sig", newline="") as stream:
                yield from table(csv.reader(stream), True)
            return

    from openpyxl import load_workbook

    workbook = load_workbook(source, read_only=True, data_only=True)
    try:
        first, *extras = config["source"]["roster_sheets"]
        yield from table(workbook[first].values, True)
        for name in extras:
            if name in workbook:
                yield from table(workbook[name].values, True)
        for name in config["source"]["review_sheets"]:
            if name in workbook:
                yield from table(workbook[name].values, False)
    finally:
        workbook.close()


def table(rows, consolidated):
    for headers in rows:
        columns = {clean(value).casefold(): index for index, value in enumerate(headers)}
        mapping = {
            field: next((columns[clean(label).casefold()] for label in labels if clean(label).casefold() in columns), None)
            for field, labels in HEADERS.items()
        }
        if mapping["name"] is not None and mapping["registration"] is not None:
            break
    else:
        raise ValueError("Could not find name and registration columns in a roster sheet.")
    for row in rows:
        record = {
            field: clean(row[index]) if index is not None and index < len(row) else ""
            for field, index in mapping.items()
        }
        if record["name"]:
            yield record, consolidated


def normalize(rows, registry, name_aliases=None):
    name_aliases = name_aliases or {}
    canonical_names = {value.casefold() for value in name_aliases.values()}
    people = {}
    identities = registry.setdefault("identities", {})
    duplicates = 0
    for raw, consolidated in rows:
        name = normalized_name(raw["name"], name_aliases)
        name_key = f"name:{name.casefold()}"
        email_key = f"email:{raw['email'].casefold()}" if "@" in raw["email"] else None
        # Known aliases use the organizer's canonical name. Other same-name
        # entries with conflicting contact keys remain distinct for review.
        known = name.casefold() in canonical_names
        primary = f"{email_key}|{name_key}" if email_key and not known else name_key
        aliases = registry.setdefault("unique_names", {})
        previous = aliases.get(name_key)
        remembered_id = identities.get(primary)
        if not remembered_id and previous and email_key and previous["primary"] == email_key:
            remembered_id = previous["id"]
        if not remembered_id and previous and (not email_key or previous["primary"] == name_key):
            remembered_id = previous["id"]
        person_id = identities.setdefault(primary, remembered_id or str(uuid.uuid4()))
        if name_key not in aliases:
            aliases[name_key] = {"id": person_id, "primary": primary}
        elif aliases[name_key] and aliases[name_key]["id"] != person_id:
            aliases[name_key] = None
        is_new = person_id not in people
        if not is_new and consolidated and people[person_id]["consolidated"]:
            duplicates += 1
        record = people.setdefault(person_id, {
            "id": person_id, "display_name": name, "original_names": [], "name_aliases": [],
            "consolidated": False, "registration_status": "pending", "original_organization": "",
            "original_background": "", "is_member": False, "checked_in": False,
            "volunteer_status": "unknown", "source_notes": [], "orders": {}, "preferred_name": "",
            "attendee_linkedin_url": None,
        })
        record["consolidated"] |= consolidated
        for field, value in [("original_names", raw["name"]), ("name_aliases", raw["name"] if raw["name"] != name else ""), ("source_notes", raw["notes"])]:
            if value and value not in record[field]:
                record[field].append(value)
        for field, value in [("original_organization", raw["organization"]), ("original_background", raw["background"]), ("preferred_name", raw["preferred_name"])]:
            if value and not record[field]:
                record[field] = value
        if LINKEDIN.fullmatch(raw["linkedin"]):
            record["attendee_linkedin_url"] = raw["linkedin"]
        record["is_member"] |= raw["member"].casefold() in {"是", "yes", "true"}
        record["checked_in"] |= raw["checkin"].casefold() in {"已報到", "checked in"}
        if "主辦／協調" in raw["notes"]:
            record["volunteer_status"] = "organizer"
        elif record["volunteer_status"] != "organizer":
            volunteer = {"已加入LINE志工群": "volunteer", "想先了解志工": "interested", "只想當來賓": "guest"}
            record["volunteer_status"] = volunteer.get(raw["volunteer"], record["volunteer_status"])
        if raw["registration"].casefold() in {"已完成", "confirmed", "complete", "completed"} and consolidated:
            record["registration_status"] = "confirmed"
            tickets = int(raw["tickets"] or 0)
            if tickets < 0:
                raise ValueError("Valid-ticket counts must be non-negative.")
            order_key = raw["order"] or "consolidated row"
            record["orders"][order_key] = max(tickets, record["orders"].get(order_key, 0))

    for record in people.values():
        canonical_aliases = [alias for alias, name in name_aliases.items() if name == record["display_name"]]
        recorded = {alias.casefold() for alias in record["name_aliases"]}
        record["name_aliases"].extend(alias for alias in canonical_aliases if alias not in recorded)
        record["valid_tickets"] = sum(record.pop("orders").values())
        record["unidentified_additional_tickets"] = max(0, record["valid_tickets"] - 1)
    return people, duplicates


def merge_reviews(people, decisions, previous):
    old_records = {row["id"]: row for row in previous.get("roster", [])}
    for person_id, row in people.items():
        decision = decisions.get(person_id, {})
        row["review"] = decision
        row["previous_registration_status"] = old_records.get(person_id, {}).get("registration_status")
        row["new_record"] = person_id not in old_records
        row["identity_verification"] = decision.get("identity_verification", "pending_review")
        row["professional_verification"] = decision.get("professional_verification", "pending_review")
        if not {row["identity_verification"], row["professional_verification"]} <= STATUSES:
            raise ValueError("Invalid verification status.")
        row["publication_consent"] = decision.get("publication_consent", "unknown")
        if row["publication_consent"] not in {"approved", "unknown", "denied", "revoked"}:
            raise ValueError("Invalid publication consent.")
        row["attending_in_person"] = decision.get("attending_in_person")
        if row["attending_in_person"] is None and row["checked_in"]:
            row["attending_in_person"] = True
        row["missing_information"] = [
            field for field in ("organization", "professional_title", "linkedin_url")
            if not decision.get("profile", {}).get(field)
        ]


def publication_allowed(row):
    return (
        row["publication_consent"] == "approved"
        and row["identity_verification"] != "ambiguous"
    )


def project(profile, person_id, featured, available, config):
    result = {field: profile[field] for field in PUBLIC_FIELDS if field in profile}
    result.update(id=person_id, featured=featured, available_on_site=available)
    if not isinstance(result.get("display_name"), str) or not result["display_name"].strip():
        raise ValueError("A public profile requires a display name.")
    array_fields = {"name_aliases", "affiliations", "industry_categories", "expertise_tags", "networking_interests", "event_roles"}
    for field in PUBLIC_FIELDS:
        if field not in result:
            continue
        value = result[field]
        if field in array_fields:
            if not isinstance(value, list) or any(not isinstance(item, str) for item in value):
                raise ValueError(f"{field} must be a list of strings.")
        elif value is not None and not isinstance(value, str):
            raise ValueError(f"{field} must be a string.")
        if field != "id" and PRIVATE_TEXT.search(" ".join(value) if isinstance(value, list) else value or ""):
            raise ValueError(f"Contact-like content in public field {field}.")
    for field, allowed in config["taxonomy"].items():
        values = result.get(field) or []
        if isinstance(values, str):
            values = [values]
        if not set(values) <= set(allowed):
            raise ValueError(f"Unknown taxonomy value in {field}.")
    if result.get("networking_interests") and profile.get("interests_attendee_provided") is not True:
        raise ValueError("Networking interests require attendee-provided evidence.")
    url = result.get("linkedin_url")
    if url and not LINKEDIN.fullmatch(url):
        raise ValueError("Invalid LinkedIn profile URL.")
    if result.get("professional_website"):
        url = urlsplit(result["professional_website"])
        if url.scheme != "https" or not url.hostname or url.username or url.password or url.query or url.fragment:
            raise ValueError("Professional website must be a clean HTTPS URL.")
    if result.get("avatar_url") and not re.fullmatch(r"\.\./assets/speakers/[\w-]+\.(?:jpg|jpeg|png|webp)", result["avatar_url"]):
        raise ValueError("Avatars must use approved local speaker assets.")
    return result


def build_public(config, people, featured, summary):
    by_name = {}
    for row in people.values():
        by_name.setdefault(row["display_name"].casefold(), []).append(row)
    approved_featured = []
    suppressed_ids = set()
    feature_ids = set()
    for item in featured:
        name = clean(item.get("full_name") or item["display_name"])
        matches = by_name.get(name.casefold(), [])
        linked = people.get(item.get("roster_id"))
        if linked is None and len(matches) == 1:
            linked = matches[0]
        if linked and (item.get("attending_in_person") is False or item.get("publication_consent") == "approved"):
            suppressed_ids.add(linked["id"])
        if item.get("publication_consent") != "approved":
            continue
        eligible = bool(linked and linked["registration_status"] == "confirmed" and item.get("attending_in_person") is True)
        person_id = item["id"]
        if person_id in feature_ids:
            raise ValueError("Duplicate featured ID.")
        feature_ids.add(person_id)
        approved_featured.append(project(item, person_id, True, eligible, config))
    attendees = []
    for person_id, row in people.items():
        if person_id in suppressed_ids or person_id in feature_ids or not publication_allowed(row):
            continue
        if not row["consolidated"] or row["registration_status"] != "confirmed" or row["attending_in_person"] is False:
            continue
        review = row["review"]
        reviewed_profile = review.get("profile", {})
        profile = {"display_name": reviewed_profile.get("display_name") or row["display_name"]}
        if row["professional_verification"] in {"verified", "organizer_provided", "attendee_provided"}:
            profile.update(reviewed_profile)
        # A tentative enrichment URL never blocks an eligible directory listing.
        profile.pop("linkedin_url", None)
        linkedin_status = review.get("linkedin_verification", row["identity_verification"])
        linkedin_url = reviewed_profile.get("linkedin_url") or ""
        if linkedin_status in {"verified", "organizer_provided", "attendee_provided"} and LINKEDIN.fullmatch(linkedin_url):
            profile["linkedin_url"] = linkedin_url
        attendees.append(project(profile, person_id, False, row["attending_in_person"] is True, config))
    confirmed = summary["confirmed_registrations"]
    return {
        "event_id": config["event_id"], "event_label": config["event_label"],
        "taxonomy": config["taxonomy"], "featured": approved_featured,
        "attendees": sorted(attendees, key=lambda profile: profile["display_name"].casefold()),
        "statistics": {"confirmed_registrations": confirmed if confirmed >= 5 or confirmed == 0 else None},
    }


def summarize(people, duplicates):
    roster = [row for row in people.values() if row["consolidated"]]
    status = Counter(row["identity_verification"] for row in people.values())
    return {
        "consolidated_records": len(roster),
        "additional_review_records": len(people) - len(roster),
        "confirmed_registrations": sum(row["registration_status"] == "confirmed" for row in roster),
        "pending_registrations": sum(row["registration_status"] == "pending" for row in roster),
        "valid_tickets": sum(row["valid_tickets"] for row in roster),
        "members": sum(row["is_member"] for row in roster),
        "unidentified_additional_tickets": sum(row["unidentified_additional_tickets"] for row in roster),
        "duplicate_records": duplicates,
        "organizer_provided_linkedin": sum(bool(row["review"].get("organizer_linkedin_url")) for row in people.values()),
        "attendee_provided_linkedin": sum(bool(row["attendee_linkedin_url"]) for row in people.values()),
        "candidate_records": sum(bool(row["review"].get("candidate_urls")) for row in people.values()),
        "profiles_without_linkedin": sum(not (row["review"].get("profile", {}).get("linkedin_url") or row["review"].get("candidate_urls") or row["review"].get("organizer_linkedin_url") or row["attendee_linkedin_url"]) for row in people.values()),
        "verified": status["verified"],
        "ambiguous": status["ambiguous"],
        "not_found": status["not_found"],
        "manual_review": sum(not publication_allowed(row) for row in people.values()),
        "approved_records": sum(publication_allowed(row) for row in people.values()),
    }


def report(private, people):
    fields = (
        "id", "original_names", "display_name", "registration_status", "previous_registration_status",
        "new_record", "attending_in_person", "original_organization", "original_background",
        "organization", "professional_title", "linkedin_url", "candidate_urls", "source_urls",
        "industry_categories", "expertise_tags", "identity_verification", "professional_verification",
        "match_confidence", "publication_consent", "missing_information", "review_notes", "last_verified_at",
    )
    with (private / "organizer-review.csv").open("w", encoding="utf-8-sig", newline="") as stream:
        writer = csv.DictWriter(stream, fields, extrasaction="ignore")
        writer.writeheader()
        for row in people.values():
            reviewed = row["review"]
            item = {**reviewed.get("profile", {}), **row, **reviewed}
            item["linkedin_url"] = item.get("linkedin_url") or reviewed.get("organizer_linkedin_url") or row["attendee_linkedin_url"]
            for field in fields:
                value = item.get(field)
                if isinstance(value, list):
                    value = " | ".join(value)
                # Prevent spreadsheet formula execution when opening the review.
                if isinstance(value, str) and value.lstrip().startswith(("=", "+", "-", "@")):
                    value = "'" + value
                item[field] = value
            writer.writerow(item)


def ensure_private(path):
    if path.is_relative_to(ROOT) or any((parent / ".git").exists() for parent in (path, *path.parents)):
        raise ValueError("Private inputs and outputs must stay outside Git worktrees and GitHub Pages assets.")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source", required=True)
    parser.add_argument("--private-dir", required=True, type=Path)
    parser.add_argument("--event-config", type=Path, default=CONFIG)
    parser.add_argument("--public-output", type=Path, default=EVENT / "data/public/networking.json")
    parser.add_argument("--review-only", action="store_true")
    args = parser.parse_args()
    private = args.private_dir.resolve()
    ensure_private(private)
    private.mkdir(parents=True, exist_ok=True)
    config = read_json(args.event_config, {})
    registry = read_json(private / "identity-registry.json", {})
    if registry.get("event_id", config["event_id"]) != config["event_id"]:
        raise ValueError("Use a new private directory for each event.")
    registry["event_id"] = config["event_id"]
    decisions = read_json(private / "decisions.json", {})
    featured = read_json(private / "featured-review.json", [])
    previous = read_json(private / "normalized.json", {})
    aliases = read_json(private / "aliases.json", {})
    people, duplicates = normalize(roster_rows(args.source, config), registry, aliases)
    merge_reviews(people, decisions, previous)
    summary = summarize(people, duplicates)
    public = build_public(config, people, featured, summary)
    summary.update(published_featured=len(public["featured"]), published_attendees=len(public["attendees"]))
    save_json(private / "identity-registry.json", registry)
    save_json(private / "normalized.json", {"roster": list(people.values()), "featured_review": featured})
    save_json(private / "summary.json", summary)
    if not (private / "decisions.json").exists():
        save_json(private / "decisions.json", decisions)
    report(private, people)
    if not args.review_only:
        save_json(args.public_output.resolve(), public)
    print(json.dumps(summary, indent=2))


if __name__ == "__main__":
    main()
