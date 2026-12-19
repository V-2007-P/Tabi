"""AsyncPostgresSaver checkpointer lifecycle for LangGraph state persistence."""

from typing import Any

from langgraph.checkpoint.postgres.aio import AsyncPostgresSaver
from psycopg_pool import AsyncConnectionPool

from app.core.config import settings

_pool: AsyncConnectionPool | None = None
_checkpointer: AsyncPostgresSaver | None = None
_compiled_graph: Any = None


def _get_checkpoint_dsn() -> str:
    dsn = settings.sync_database_url or settings.database_url
    return dsn.replace("postgresql+asyncpg://", "postgresql://")


async def init_agent_runtime() -> Any:
    """Initialize AsyncConnectionPool, AsyncPostgresSaver tables, and compile graph."""
    global _pool, _checkpointer, _compiled_graph

    if _compiled_graph is not None:
        return _compiled_graph

    dsn = _get_checkpoint_dsn()
    _pool = AsyncConnectionPool(
        conninfo=dsn,
        min_size=1,
        max_size=5,
        open=False,
        kwargs={"autocommit": True, "prepare_threshold": 0},
    )
    await _pool.open()

    _checkpointer = AsyncPostgresSaver(_pool)
    await _checkpointer.setup()

    from app.agent.graph import build_tabi_graph

    _compiled_graph = build_tabi_graph(checkpointer=_checkpointer)
    return _compiled_graph


async def close_agent_runtime() -> None:
    """Close AsyncConnectionPool cleanly on FastAPI shutdown."""
    global _pool, _checkpointer, _compiled_graph
    if _pool is not None:
        await _pool.close()
    _pool = None
    _checkpointer = None
    _compiled_graph = None


def get_compiled_graph() -> Any:
    if _compiled_graph is None:
        raise RuntimeError("Tabi LangGraph runtime has not been initialized")
    return _compiled_graph
