"""Deterministic normalized, fuzzy, and phonetic property-name resolution."""

from __future__ import annotations

from difflib import SequenceMatcher
import re
from typing import Any, Literal

MatchStatus = Literal["exact", "confirm", "ambiguous", "none"]

_STOPWORDS = frozenset(
    {
        "the",
        "and",
        "for",
        "with",
        "from",
        "that",
        "this",
        "show",
        "find",
        "book",
        "want",
        "need",
        "stay",
        "stays",
        "inspect",
        "check",
        "please",
        "about",
        "tell",
        "can",
        "you",
        "give",
        "into",
        "near",
    }
)

_TYPE_WORDS = frozenset(
    {
        "villa",
        "chalet",
        "sanctuary",
        "resort",
        "hotel",
        "house",
        "lodge",
        "retreat",
        "manor",
        "pavilion",
        "cottage",
        "residence",
        "bungalow",
        "palace",
        "haveli",
        "houseboat",
        "homestay",
        "estate",
        "camp",
        "cabin",
        "loft",
    }
)

_PROPERTY_REQUEST_RE = re.compile(
    r"\b(?:inspect|book|reserve|select|show\s+me|stay\s+at|check\s+availability\s+(?:for|at))\b",
    re.IGNORECASE,
)


def normalize_property_text(text: str) -> str:
    cleaned = re.sub(r"[^a-z0-9\s]", " ", (text or "").lower())
    return re.sub(r"\s+", " ", cleaned).strip()


def phonetic_key(token: str) -> str:
    """English + Indian-name-friendly phonetic normalization for ASR/typo tolerance."""
    t = re.sub(r"[^a-z0-9]", "", (token or "").lower())
    if not t:
        return ""
    replacements = (
        ("ph", "f"),
        ("gh", "g"),
        ("kh", "k"),
        ("dh", "d"),
        ("th", "t"),
        ("bh", "b"),
        ("sh", "s"),
        ("ch", "c"),
        ("ck", "k"),
        ("qu", "k"),
        ("ee", "i"),
        ("ea", "i"),
        ("oo", "u"),
        ("ou", "u"),
        ("aa", "a"),
        ("x", "ks"),
        ("z", "s"),
        ("w", "v"),
    )
    for src, dst in replacements:
        t = t.replace(src, dst)
    # Collapse consecutive duplicate characters
    collapsed = []
    for ch in t:
        if not collapsed or collapsed[-1] != ch:
            collapsed.append(ch)
    t = "".join(collapsed)
    if len(t) <= 2:
        return t
    head, tail = t[0], re.sub(r"[aeiouyh]", "", t[1:])
    return head + tail


def _token_similarity(user_tok: str, title_tok: str) -> tuple[float, bool]:
    """Return (similarity_score, is_exact_token)."""
    if user_tok == title_tok:
        return 1.0, True
    if len(user_tok) < 3 or len(title_tok) < 3:
        return 0.0, False
    pk_u = phonetic_key(user_tok)
    pk_t = phonetic_key(title_tok)
    seq = SequenceMatcher(None, user_tok, title_tok).ratio()
    if pk_u and pk_u == pk_t and seq >= 0.62:
        return max(0.88, seq), False
    if seq >= 0.80:
        return seq, False
    return 0.0, False


def _expand_compound_tokens(tokens: list[str]) -> list[str]:
    expanded = list(tokens)
    for i in range(len(tokens) - 1):
        expanded.append(tokens[i] + tokens[i + 1])
    return expanded


def resolve_property_mention(
    text: str,
    catalog: list[dict[str, str]],
) -> dict[str, Any]:
    """Resolve property mentions with confidence tiers: exact, confirm, ambiguous, or none."""
    cleaned = normalize_property_text(text)
    looks_like_req = bool(_PROPERTY_REQUEST_RE.search(text or ""))
    if not cleaned or not catalog:
        return {
            "status": "none",
            "match": None,
            "candidates": [],
            "confidence": 0.0,
            "looks_like_property_request": looks_like_req,
        }

    # 1. Exact full title or slug substring match (longest title first)
    exact_subs: list[dict[str, str]] = []
    cleaned_nospace = cleaned.replace(" ", "")
    for item in sorted(catalog, key=lambda c: len(c.get("title", "")), reverse=True):
        t_norm = normalize_property_text(item.get("title", ""))
        s_norm = normalize_property_text(item.get("slug", ""))
        if (t_norm and t_norm in cleaned) or (s_norm and s_norm in cleaned):
            exact_subs.append(item)
        elif t_norm and len(t_norm.replace(" ", "")) >= 8 and t_norm.replace(" ", "") in cleaned_nospace:
            exact_subs.append(item)

    if len(exact_subs) == 1:
        return {
            "status": "exact",
            "match": exact_subs[0],
            "candidates": [exact_subs[0]],
            "confidence": 1.0,
            "looks_like_property_request": looks_like_req,
        }
    if len(exact_subs) > 1:
        # Prefer longest exact title match if it strictly contains shorter ones
        return {
            "status": "exact",
            "match": exact_subs[0],
            "candidates": [exact_subs[0]],
            "confidence": 0.98,
            "looks_like_property_request": looks_like_req,
        }

    # 2. Token + phonetic + fuzzy scoring across catalog
    raw_tokens = [t for t in cleaned.split() if len(t) >= 3 and t not in _STOPWORDS]
    if not raw_tokens:
        return {
            "status": "none",
            "match": None,
            "candidates": [],
            "confidence": 0.0,
            "looks_like_property_request": looks_like_req,
        }
    user_tokens = _expand_compound_tokens(raw_tokens)

    scored: list[tuple[float, int, int, dict[str, str]]] = []
    for item in catalog:
        title_all = [
            t for t in normalize_property_text(item.get("title", "")).split() if len(t) >= 3 and t not in _STOPWORDS
        ]
        if not title_all:
            continue

        distinctive = [t for t in title_all if t not in _TYPE_WORDS]
        type_toks = [t for t in title_all if t in _TYPE_WORDS]
        loc_toks = [
            t
            for t in normalize_property_text(item.get("location", "")).split()
            if len(t) >= 3 and t not in _STOPWORDS and t != "india"
        ]

        if not distinctive:
            distinctive = list(title_all)
            type_toks = []

        dist_score_sum = 0.0
        dist_hits = 0
        exact_dist_hits = 0
        for dt in distinctive:
            best_tok_sim = 0.0
            best_is_exact = False
            for ut in user_tokens:
                sim, is_ex = _token_similarity(ut, dt)
                if sim > best_tok_sim:
                    best_tok_sim = sim
                    best_is_exact = is_ex
            if best_tok_sim > 0:
                dist_score_sum += best_tok_sim
                dist_hits += 1
                if best_is_exact:
                    exact_dist_hits += 1

        if dist_hits == 0:
            continue

        type_hits = 0
        for tt in type_toks:
            if any(_token_similarity(ut, tt)[0] > 0 for ut in user_tokens):
                type_hits += 1

        loc_hits = 0
        for lt in loc_toks:
            if any(_token_similarity(ut, lt)[0] >= 0.85 for ut in user_tokens):
                loc_hits += 1

        # Weighted coverage score
        dist_cov = dist_score_sum / len(distinctive)
        type_bonus = (0.15 * (type_hits / len(type_toks))) if type_toks else 0.0
        loc_bonus = 0.15 if loc_hits > 0 else 0.0
        total_score = min(1.0, dist_cov * 0.85 + type_bonus + loc_bonus)

        # Require either >=2 hits (distinctive + type/loc/distinctive) OR a strong single distinctive hit
        if dist_hits == 1 and len(distinctive) >= 3 and type_hits == 0 and loc_hits == 0:
            # Single generic-ish word out of 3+ distinctive words without type/loc context
            if exact_dist_hits == 0:
                continue

        if total_score >= 0.42:
            scored.append((total_score, exact_dist_hits, dist_hits, item))

    if not scored:
        return {
            "status": "none",
            "match": None,
            "candidates": [],
            "confidence": 0.0,
            "looks_like_property_request": looks_like_req,
        }

    scored.sort(key=lambda row: (-row[0], -row[1], -row[2], row[3].get("title", "")))
    best_score, best_exact_hits, best_dist_hits, best_item = scored[0]
    second_score = scored[1][0] if len(scored) > 1 else 0.0

    # Multiple plausible matches with close scores -> ambiguous
    close_candidates = [
        row[3] for row in scored if row[0] >= 0.42 and (best_score - row[0]) < 0.14
    ]
    if len(close_candidates) >= 2 and not (best_score >= 0.85 and best_exact_hits >= 2 and (best_score - second_score) >= 0.10):
        return {
            "status": "ambiguous",
            "match": None,
            "candidates": close_candidates[:4],
            "confidence": round(best_score, 3),
            "looks_like_property_request": looks_like_req,
        }

    # High-confidence match: all matched distinctive tokens are exact (no phonetic/fuzzy guesswork),
    # OR descriptor+type+location exact match (e.g. "glass chalet in Manali").
    all_hits_exact = best_dist_hits > 0 and best_exact_hits == best_dist_hits
    is_loc_type_exact = (
        all_hits_exact
        and best_score >= 0.55
        and (best_score - second_score) >= 0.18
    )
    if (all_hits_exact and best_score >= 0.65 and (best_score - second_score) >= 0.14) or is_loc_type_exact:
        return {
            "status": "exact",
            "match": best_item,
            "candidates": [best_item],
            "confidence": round(best_score, 3),
            "looks_like_property_request": looks_like_req,
        }

    # Moderate or phonetic-only match -> confirm with user
    return {
        "status": "confirm",
        "match": best_item,
        "candidates": [best_item],
        "confidence": round(best_score, 3),
        "looks_like_property_request": looks_like_req,
    }


def resolve_property_clarification_reply(
    text: str,
    pending_candidates: list[dict[str, str]],
) -> tuple[Literal["resolved", "rejected", "unclear"], dict[str, str] | None]:
    """Resolve user's follow-up reply when confirming or disambiguating property candidates."""
    lower = (text or "").strip().lower()
    if not pending_candidates:
        return "unclear", None

    if re.match(r"^(?:no|nope|nah|neither|none|wrong|not that)\b", lower):
        return "rejected", None

    if len(pending_candidates) == 1 and re.match(
        r"^(?:yes|yeah|yep|sure|correct|right|that one|that'?s it|please|ok|okay)\b",
        lower,
    ):
        return "resolved", pending_candidates[0]

    # Ordinal selection ("first", "second", "1", "2", etc.)
    ordinal_map = {
        "1": 0,
        "first": 0,
        "1st": 0,
        "one": 0,
        "2": 1,
        "second": 1,
        "2nd": 1,
        "two": 1,
        "3": 2,
        "third": 2,
        "3rd": 2,
        "three": 2,
        "4": 3,
        "fourth": 3,
        "4th": 3,
        "four": 3,
    }
    for tok in re.findall(r"[a-z0-9]+", lower):
        if tok in ordinal_map:
            idx = ordinal_map[tok]
            if idx < len(pending_candidates):
                return "resolved", pending_candidates[idx]

    # Match against the pending candidate titles/locations
    sub = resolve_property_mention(text, pending_candidates)
    if sub["status"] in ("exact", "confirm") and sub["match"] is not None:
        return "resolved", sub["match"]

    return "unclear", None
