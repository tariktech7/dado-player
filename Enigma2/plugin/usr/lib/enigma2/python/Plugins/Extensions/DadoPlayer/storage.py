# -*- coding: utf-8 -*-
"""Atomic local JSON storage for profiles, favorites, resume history and settings.

Credentials are never written to logs or exception messages.
"""
from __future__ import unicode_literals

import json
import binascii
import hashlib
import hmac
import os
import tempfile
import time

from .compat import to_text
from .models import PLAYER_AUTO, item_key

DEFAULT_PATH = u"/etc/enigma2/dado_player.json"
HISTORY_LIMIT = 150
SCHEMA_VERSION = 1
TEMP_PREFIX = ".dado-player-settings-"


def default_state():
    return {
        "version": SCHEMA_VERSION,
        "profiles": [],
        "active_profile": None,
        "signed_out": False,
        "settings": {
            "player_type": PLAYER_AUTO,
            "aspect": u"fill",
            "live_format": u"ts",
            "timeout_seconds": 20,
            "language": u"de",
            "layout": u"modern",
            "theme": u"dark",
            "density": u"compact",
            "clock_format": u"H24",
            "watch_history": True,
            "autoplay_last": False,
            "audio_language": u"",
            "auto_update_check": True,
            "last_update_check": 0,
            "hidden_categories": {},
            "pin": {},
        },
        "favorites": {},
        "history": {},
        "teams": {},
    }


def _restrict_permissions(path):
    try:
        os.chmod(path, 0o600)
    except Exception:
        pass


class Store(object):
    def __init__(self, path=DEFAULT_PATH):
        self.path = to_text(path)
        self.state = default_state()
        self.pin_tries = 0  # Wrong ones in a row, and when the next one is allowed.
        self.pin_after = 0

    def load(self):
        if not os.path.exists(self.path):
            self.state = default_state()
            return self.state
        try:
            with open(self.path, "rb") as handle:
                raw = handle.read().decode("utf-8")
            parsed = json.loads(raw)
            if not isinstance(parsed, dict) or parsed.get("version") != SCHEMA_VERSION:
                self.state = default_state()
                return self.state
            state = default_state()
            state["profiles"] = parsed.get("profiles") if isinstance(parsed.get("profiles"), list) else []
            state["active_profile"] = parsed.get("active_profile")
            state["signed_out"] = bool(parsed.get("signed_out"))
            if isinstance(parsed.get("settings"), dict):
                state["settings"].update(parsed["settings"])
                if state["settings"]["live_format"] == "default":  # Until 0.6.0 another name for TS.
                    state["settings"]["live_format"] = u"ts"
            state["favorites"] = parsed.get("favorites") if isinstance(parsed.get("favorites"), dict) else {}
            state["history"] = parsed.get("history") if isinstance(parsed.get("history"), dict) else {}
            state["teams"] = parsed.get("teams") if isinstance(parsed.get("teams"), dict) else {}
            self.state = state
        except Exception:
            self.state = default_state()
        return self.state

    def save(self):
        parent = os.path.dirname(self.path)
        if parent and not os.path.exists(parent):
            os.makedirs(parent)
        payload = json.dumps(self.state, ensure_ascii=False, indent=2)
        if not isinstance(payload, bytes):
            payload = payload.encode("utf-8")
        fd, tmp_path = tempfile.mkstemp(prefix=TEMP_PREFIX, dir=parent or ".")
        try:
            with os.fdopen(fd, "wb") as handle:
                handle.write(payload)
                handle.flush()
                os.fsync(handle.fileno())
            replace = getattr(os, "replace", os.rename)
            replace(tmp_path, self.path)
        finally:
            if os.path.exists(tmp_path):
                os.unlink(tmp_path)
        _restrict_permissions(self.path)

    def upsert_profile(self, profile, activate=True):
        profiles = self.state["profiles"]
        replaced = False
        for idx, existing in enumerate(profiles):
            if existing.get("id") == profile.get("id"):
                profiles[idx] = profile
                replaced = True
                break
        if not replaced:
            profiles.append(profile)
        if activate:
            self.state["active_profile"] = profile.get("id")
            self.state["signed_out"] = False
        self.save()

    def sign_out(self):
        self.state["signed_out"] = True
        self.save()

    def remove_profile(self, profile_id):
        parent = os.path.dirname(self.path) or "."
        if os.path.isdir(parent):
            stale = [os.path.join(parent, entry) for entry in os.listdir(parent) if entry.startswith(TEMP_PREFIX)]
            for path in stale + [self.path + ".tmp"]:
                if os.path.isfile(path):
                    os.unlink(path)
        self.state["profiles"] = [
            p for p in self.state["profiles"] if p.get("id") != profile_id
        ]
        if self.state.get("active_profile") == profile_id:
            self.state["active_profile"] = None
            self.state["signed_out"] = bool(self.state["profiles"])
        # 0.2 stored complete stream URLs in history and favorites. Keep the
        # metadata and positions, but erase addresses that embed credentials.
        for item in self.state["favorites"].get(profile_id, []):
            item.pop("url", None)
            item.pop("logo", None)
        for row in self.state["history"].get(profile_id, []):
            row.get("item", {}).pop("url", None)
            row.get("item", {}).pop("logo", None)
        self.save()

    def saved_profiles(self):
        active = self.state.get("active_profile")
        return sorted(self.state["profiles"], key=lambda p: p.get("id") != active)

    def set_setting(self, key, value):
        self.state["settings"][key] = value
        self.save()

    def hidden(self, profile_id, kind):
        return set(self.state["settings"]["hidden_categories"].get(profile_id, {}).get(kind, []))

    def toggle_category(self, profile_id, kind, category):
        values = self.hidden(profile_id, kind)
        if category in values:
            values.remove(category)
        else:
            values.add(category)
        hidden = self.state["settings"]["hidden_categories"]
        hidden.setdefault(profile_id, {})[kind] = sorted(values)
        self.save()

    def forget(self, profile_id, item):
        """Take one title out of the history."""
        key = item_key(item)
        rows = self.state["history"].get(profile_id, [])
        self.state["history"][profile_id] = [row for row in rows if item_key(row.get("item", {})) != key]
        self.save()

    def has_pin(self):
        return bool(self.state["settings"]["pin"])

    def set_pin(self, pin):
        if len(pin) != 4 or any(ch not in u"0123456789" for ch in pin):
            return False
        salt = os.urandom(16)
        digest = hashlib.pbkdf2_hmac("sha256", pin.encode("ascii"), salt, 100000)
        self.set_setting("pin", {"salt": to_text(binascii.hexlify(salt)),
                                 "hash": to_text(binascii.hexlify(digest))})
        return True

    def verify_pin(self, pin):
        policy = self.state["settings"]["pin"]
        try:
            salt = binascii.unhexlify(policy["salt"].encode("ascii"))
            expected = binascii.unhexlify(policy["hash"].encode("ascii"))
            actual = hashlib.pbkdf2_hmac("sha256", pin.encode("ascii"), salt, 100000)
            return hmac.compare_digest(actual, expected)
        except (KeyError, ValueError, TypeError):
            return False

    def locked(self, profile_id, item):
        locks = self.state["settings"].get("locks", {}).get(profile_id, [])
        if not self.has_pin():
            return False
        key = item_key(item)
        series_key = u"series:%s" % item.get("series_id") if item.get("series_id") else key
        return key in locks or series_key in locks

    def toggle_lock(self, profile_id, item):
        locks = self.state["settings"].setdefault("locks", {})
        current = set(locks.get(profile_id, []))
        key = item_key(item)
        current.symmetric_difference_update([key])
        locks[profile_id] = sorted(current)
        self.save()

    def startup_profile(self):
        if self.state.get("signed_out"):
            return None
        active = self.state.get("active_profile")
        for profile in self.state["profiles"]:
            if profile.get("id") == active:
                return profile
        if len(self.state["profiles"]) == 1:
            return self.state["profiles"][0]
        return None

    def favorites_for(self, profile_id):
        return list(self.state["favorites"].get(profile_id, []))

    def teams_for(self, profile_id):
        return list(self.state.setdefault("teams", {}).get(profile_id, []))

    def toggle_team(self, profile_id, team, same=None):
        teams = self.state.setdefault("teams", {})
        rows = list(teams.get(profile_id, []))
        tid = to_text(team.get("id", u""))
        is_term = bool(team.get("term")) or tid.startswith(u"term:")

        def matches(row):
            rid = to_text(row.get("id", u""))
            if same and not is_term and not row.get("term") and not rid.startswith(u"term:"):
                return same(rid, tid)
            return rid == tid

        filtered = [row for row in rows if not matches(row)]
        added = len(filtered) == len(rows)
        if added:
            entry = {"id": tid, "name": to_text(team.get("name", u""))}
            if team.get("sport"):
                entry["sport"] = to_text(team["sport"])
            if team.get("variant"):
                entry["variant"] = to_text(team["variant"])
            if team.get("term"):
                entry["term"] = True
            filtered.append(entry)
        teams[profile_id] = filtered
        self.save()
        return added

    def is_favorite(self, profile_id, item):
        key = item_key(item)
        for existing in self.state["favorites"].get(profile_id, []):
            if item_key(existing) == key:
                return True
        return False

    def toggle_favorite(self, profile_id, item):
        key = item_key(item)
        rows = list(self.state["favorites"].get(profile_id, []))
        filtered = [row for row in rows if item_key(row) != key]
        added = len(filtered) == len(rows)
        if added:
            slim = {
                "id": item.get("id"),
                "kind": item.get("kind"),
                "name": item.get("name"),
                "category": item.get("category", u""),
            }
            if item.get("series_id"):
                slim["series_id"] = item["series_id"]
            if "season" in item:
                slim["season"] = item["season"]
            if "episode" in item:
                slim["episode"] = item["episode"]
            filtered.append(slim)
        self.state["favorites"][profile_id] = filtered
        self.save()
        return added

    def history_for(self, profile_id):
        return list(self.state["history"].get(profile_id, []))

    def position_for(self, profile_id, item):
        key = item_key(item)
        for row in self.state["history"].get(profile_id, []):
            if item_key(row.get("item", {})) == key:
                return int(row.get("position") or 0)
        return 0

    def remember(self, profile_id, item, position=0, duration=0, now=None):
        if not self.state["settings"]["watch_history"]:
            return
        key = item_key(item)
        rows = [
            row for row in self.state["history"].get(profile_id, [])
            if item_key(row.get("item", {})) != key
        ]
        slim = {
            "id": item.get("id"),
            "kind": item.get("kind"),
            "name": item.get("name"),
            "category": item.get("category", u""),
        }
        if item.get("series_id"):
            slim["series_id"] = item["series_id"]
        if "season" in item:
            slim["season"] = item["season"]
        if "episode" in item:
            slim["episode"] = item["episode"]
        entry = {
            "item": slim,
            "position": 0 if item.get("kind") == u"live" else max(0, int(position)),
            "duration": max(0, int(duration)),
            "at": int(time.time() if now is None else now),
        }
        rows.insert(0, entry)
        self.state["history"][profile_id] = rows[:HISTORY_LIMIT]
        self.save()
