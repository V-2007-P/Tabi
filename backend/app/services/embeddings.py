"""Embedding service with Gemini support and deterministic 768-dim local fallback."""

import hashlib
import math
import re
from typing import Any

from app.core.config import settings

EMBEDDING_DIM = 768

# Lightweight travel-domain synonym expansion for high-signal offline semantic matching
DOMAIN_SYNONYMS: dict[str, list[str]] = {
    "beach": ["coastal", "ocean", "oceanfront", "sea", "cove", "surf", "island", "pool"],
    "coastal": ["beach", "ocean", "sea", "sunset", "cliffside"],
    "ocean": ["beach", "coastal", "sea", "cliffside", "surf"],
    "alpine": ["mountain", "mountains", "chalet", "cabin", "glacier", "ski", "snow", "peaks"],
    "mountain": ["alpine", "chalet", "cabin", "peaks", "ridge", "trail", "himalayan"],
    "cabin": ["alpine", "timber", "aframe", "forest", "fireplace", "cozy"],
    "chalet": ["alpine", "mountain", "timber", "fireplace", "sauna"],
    "fireplace": ["hearth", "stove", "cozy", "warm", "chalet", "cabin"],
    "city": ["urban", "skyline", "boutique", "loft", "heritage", "historic", "machiya"],
    "workcation": ["work", "remote", "wifi", "fiber", "workspace", "desk", "quiet", "focus"],
    "remote": ["workcation", "wifi", "fiber", "workspace", "quiet"],
    "wifi": ["workcation", "remote", "fiber", "workspace"],
    "romantic": ["sunset", "honeymoon", "couple", "cozy", "plunge", "terrace"],
    "sunset": ["romantic", "golden", "cliffside", "ocean", "terrace"],
    "family": ["group", "spacious", "bedrooms", "park", "pool"],
    "villa": ["pool", "infinity", "cliffside", "terrace", "private"],
    "quiet": ["serene", "calm", "secluded", "peaceful", "slow"],
}


def build_stay_document(stay: Any) -> str:
    """Build a rich, unified text document from a Stay ORM model or dict."""
    if isinstance(stay, dict):
        title = stay.get("title", "")
        location = stay.get("location", "")
        category = stay.get("category", "")
        badge = stay.get("badge", "")
        summary = stay.get("summary") or stay.get("shortSummary", "")
        description = stay.get("description") or stay.get("detailedDescription", "")
        highlights = stay.get("highlights", [])
        amenities = stay.get("amenities", [])
        activities = stay.get("suggested_activities") or stay.get("suggestedActivities", [])
        vibe_tags = stay.get("vibe_tags") or stay.get("aiContextTags", [])
    else:
        title = stay.title
        location = stay.location
        category = stay.category
        badge = stay.badge
        summary = stay.summary
        description = stay.description
        highlights = stay.highlights or []
        amenities = stay.amenities or []
        activities = stay.suggested_activities or []
        vibe_tags = stay.vibe_tags or []

    activity_titles = [
        act.get("title", "") if isinstance(act, dict) else str(act)
        for act in activities
    ]

    parts = [
        f"Title: {title}",
        f"Location: {location}",
        f"Category: {category} ({badge})",
        f"Summary: {summary}",
        f"Description: {description}",
        f"Highlights: {'; '.join(str(h) for h in highlights)}",
        f"Amenities: {', '.join(str(a) for a in amenities)}",
        f"Activities: {', '.join(a for a in activity_titles if a)}",
        f"Vibe Tags: {', '.join(str(v) for v in vibe_tags)}",
    ]
    return "\n".join(parts)


def _tokenize_with_expansion(text: str) -> list[tuple[str, float]]:
    """Extract weighted tokens, bigrams, character 3-grams, and domain synonyms."""
    cleaned = re.sub(r"[^a-z0-9\s-]", " ", text.lower())
    raw_tokens = [t for t in re.split(r"[\s-]+", cleaned) if len(t) >= 2]

    weighted: list[tuple[str, float]] = []
    for tok in raw_tokens:
        weighted.append((f"w:{tok}", 2.0))
        if tok in DOMAIN_SYNONYMS:
            for syn in DOMAIN_SYNONYMS[tok]:
                weighted.append((f"w:{syn}", 1.15))
        if len(tok) >= 4:
            for i in range(len(tok) - 2):
                weighted.append((f"c3:{tok[i:i+3]}", 0.45))

    for i in range(len(raw_tokens) - 1):
        weighted.append((f"b2:{raw_tokens[i]}_{raw_tokens[i+1]}", 1.6))

    return weighted


def local_deterministic_embedding(text: str) -> list[float]:
    """Generate a deterministic, L2-normalized 768-dim semantic vector offline."""
    vec = [0.0] * EMBEDDING_DIM
    tokens = _tokenize_with_expansion(text)

    if not tokens:
        vec[0] = 1.0
        return vec

    for token, weight in tokens:
        digest = hashlib.blake2b(token.encode("utf-8"), digest_size=8).digest()
        idx = int.from_bytes(digest[:4], "big") % EMBEDDING_DIM
        sign = 1.0 if (digest[4] & 1) == 0 else -1.0
        vec[idx] += sign * weight

    norm = math.sqrt(sum(v * v for v in vec))
    if norm <= 1e-12:
        vec[0] = 1.0
        return vec

    return [v / norm for v in vec]


async def _try_gemini_embedding(text: str) -> list[float] | None:
    api_key = (settings.gemini_api_key or "").strip()
    if not api_key or api_key == "your_gemini_api_key_here":
        return None

    try:
        from google import genai
        from google.genai import types
        from app.services.llm_guard import invoke_with_backoff

        client = genai.Client(api_key=api_key)

        async def _call() -> list[float] | None:
            resp = await client.aio.models.embed_content(
                model=settings.gemini_embedding_model,
                contents=text,
                config=types.EmbedContentConfig(output_dimensionality=EMBEDDING_DIM),
            )
            if resp.embeddings and len(resp.embeddings) > 0:
                values = resp.embeddings[0].values
                if values and len(values) == EMBEDDING_DIM:
                    return [float(x) for x in values]
            return None

        return await invoke_with_backoff(_call)
    except Exception:
        return None


async def embed_text_with_mode(text: str) -> tuple[list[float], str]:
    """Return (768-dim embedding, mode) using Gemini when available or local fallback."""
    gemini_vec = await _try_gemini_embedding(text)
    if gemini_vec is not None:
        return gemini_vec, "gemini"
    return local_deterministic_embedding(text), "local-deterministic"


async def embed_text(text: str) -> list[float]:
    """Return a 768-dimensional embedding vector for the input text."""
    vec, _ = await embed_text_with_mode(text)
    return vec
