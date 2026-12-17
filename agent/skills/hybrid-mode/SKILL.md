---
name: hybrid-mode
description: Tools for facilitating hybrid mode sessions, ensuring proper setup and delegation to local coding agents.
---

# Hybrid Mode Skill

This skill enforces best practices for Hybrid Mode, where the main session runs a high-reasoning Cloud model (via `/login`), and all coding tasks are delegated to a local subagent (`code-only-agent`) running a coding model (like Qwen 2.5 Coder 7B).

## Setup
The `code-only-agent` must be created in `~/.pi/agent/agents/code-only-agent.md`.
The local Ollama server must be running with `qwen2.5-coder:7b`.

## Rules
1. Never write substantial code yourself. Use the `subagent` tool with `agent: "code-only-agent"`.
2. Give clear, specific, isolated tasks to the subagent.
3. Include the paths to any files the subagent needs to read or edit.
4. If you have a large task, break it down using the `chain` or `tasks` parameters of the `subagent` tool, or just loop through them sequentially.
