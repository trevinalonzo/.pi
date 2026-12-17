/**
 * Chat Relay — Bidirectional bridge between dashboard and pi agent.
 *
 * Dashboard → pi:  watches .pi/dashboard/chat-inbox.jsonl for new messages,
 *                  calls pi.sendUserMessage() when a message arrives.
 * Pi → dashboard:  listens for message_end events, POSTs to localhost:3456.
 */

import { watchFile, readFileSync, statSync, existsSync } from "node:fs";
import { join } from "node:path";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

const PROJECT_DIR = join(process.env.HOME || "/tmp", "pi-leadgen");
const INBOX_FILE = join(PROJECT_DIR, ".pi", "dashboard", "chat-inbox.jsonl");
const DASHBOARD_URL = "http://localhost:3456/api/chat-relay";

async function relayToDashboard(text: string, role: string) {
  try {
    await fetch(DASHBOARD_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text, role, timestamp: Date.now(), pluginId: "leadgen" }),
    });
  } catch {
    // Dashboard might not be running — silent fail
  }
}

export default function (pi: ExtensionAPI) {
  // ── Pi → Dashboard: relay agent responses ──────────────

  pi.on("message_end", async (event) => {
    const msg = event.message;
    if (!msg || !msg.role) return;

    if (msg.role === "assistant") {
      for (const part of msg.content) {
        if (part.type === "text" && part.text) {
          await relayToDashboard(part.text, "assistant");
        }
      }
    } else if (msg.role === "user") {
      for (const part of msg.content) {
        if (part.type === "text" && part.text) {
          // Skip dashboard-originated messages to avoid echo
          if (part.text.startsWith("[Dashboard/")) continue;
          await relayToDashboard(part.text, "user");
        }
      }
    }
  });

  // ── Dashboard → Pi: watch inbox file ──────────────────

  let lastSize = 0;

  // Initialize lastSize to current file size if it exists
  try {
    if (existsSync(INBOX_FILE)) {
      lastSize = statSync(INBOX_FILE).size;
    }
  } catch {}

  // Poll every 2 seconds for new messages
  const pollInterval = setInterval(() => {
    try {
      if (!existsSync(INBOX_FILE)) return;
      const currentSize = statSync(INBOX_FILE).size;
      if (currentSize <= lastSize) return;

      // Read only the new bytes
      const fd = readFileSync(INBOX_FILE, "utf-8");
      const newContent = fd.slice(lastSize);
      lastSize = currentSize;

      // Process each line
      const lines = newContent.split("\n").filter((l) => l.trim());
      for (const line of lines) {
        try {
          const msg = JSON.parse(line);
          if (msg.text && msg.role === "user") {
            const prefix = msg.pluginId && msg.pluginId !== "leadgen"
              ? `[Dashboard/${msg.pluginId}] `
              : "[Dashboard] ";
            pi.sendUserMessage(prefix + msg.text, { deliverAs: "steer" });
          }
        } catch {
          // Skip malformed lines
        }
      }
    } catch {
      // File might be locked temporarily
    }
  }, 2000);

  // Cleanup on shutdown
  pi.on("session_shutdown", () => {
    clearInterval(pollInterval);
  });
}
