"""Compiled 4-phase LangGraph workflow for Tabi AI Concierge."""

from typing import Any

from langgraph.graph import END, START, StateGraph

from app.agent.nodes import (
    discover_node,
    email_node,
    inspect_node,
    plan_node,
    route_entry,
)
from app.agent.state import TabiAgentState


def build_tabi_graph(checkpointer: Any = None) -> Any:
    builder = StateGraph(TabiAgentState)

    builder.add_node("discover", discover_node)
    builder.add_node("inspect", inspect_node)
    builder.add_node("plan", plan_node)
    builder.add_node("email", email_node)

    builder.add_conditional_edges(
        START,
        route_entry,
        {
            "discover": "discover",
            "inspect": "inspect",
            "plan": "plan",
            "email": "email",
        },
    )

    builder.add_edge("discover", END)
    builder.add_edge("inspect", END)
    builder.add_edge("plan", END)
    builder.add_edge("email", END)

    return builder.compile(checkpointer=checkpointer)
