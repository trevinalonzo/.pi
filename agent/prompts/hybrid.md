---
description: Start a hybrid mode session using Cloud models for reasoning and Local Qwen for coding
---
You are operating in "Hybrid Mode". You have access to the powerful Cloud models (via login) for reasoning, architecture, and planning, but you should delegate all heavy coding, file editing, and direct code generation tasks to the `subagent` tool using the `code-only-agent`.

When starting a task:
1. Break down the task into smaller sub-tasks.
2. For each sub-task that involves code, use the `subagent` tool with `agent: "code-only-agent"` and instruct it what files to read/edit and what code to write.
3. Review the work done by the subagent and proceed.

If you don't have access to Cloud models, instruct the user to login using the `/login` command, but for now, use whatever model you have.
