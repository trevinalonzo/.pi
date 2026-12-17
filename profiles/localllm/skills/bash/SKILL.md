# Bash

## Description
Execute a bash command.

## Tools
You have access to a `bash` tool. Here's how to use it:

```json
{
  "name": "bash",
  "description": "Execute a bash command.",
  "parameters": {
    "type": "object",
    "properties": {
      "command": {
        "type": "string",
        "description": "The bash command to execute."
      }
    },
    "required": ["command"]
  }
}
```
