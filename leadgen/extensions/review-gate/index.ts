/**
 * Review Gate — Human-in-the-loop approval for outreach drafts.
 *
 * NEVER auto-sends. Every outgoing message requires explicit human approval.
 *
 * Commands:
 *   /review-outreach          — List all drafts with previews
 *   /approve <company-slug>   — Mark draft as approved
 *   /reject <company-slug>    — Mark draft as rejected
 *   /tailor <slug> "instr"    — Edit draft in external editor
 *   /send-approved            — Send all approved drafts (with confirmation)
 *
 * Optional Discord webhook: set reviewGate.discordWebhookUrl in settings.json
 */

import * as fs from "node:fs";
import * as path from "node:path";
import { getAgentDir } from "@earendil-works/pi-coding-agent";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import nodemailer from "nodemailer";

const LEADS_DIR = ".pi/leads";
const OUTREACH_DIR = path.join(LEADS_DIR, "outreach");

interface DraftMeta {
  status: "pending" | "approved" | "rejected" | "sent";
  company: string;
  contact: string;
  email: string;
  title: string;
  signal: string;
  draftedAt?: string;
  approvedAt?: string;
  rejectedAt?: string;
}

interface DraftInfo {
  slug: string;
  filePath: string;
  meta: DraftMeta;
  subjectOptions: string[];
  body: string;
}

function parseFrontmatterSimple(content: string): { meta: Record<string, string>; body: string } {
  const lines = content.split("\n");
  if (lines[0]?.trim() !== "---") return { meta: {}, body: content };

  const endIdx = lines.findIndex((l, i) => i > 0 && l.trim() === "---");
  if (endIdx === -1) return { meta: {}, body: content };

  const meta: Record<string, string> = {};
  for (let i = 1; i < endIdx; i++) {
    const line = lines[i];
    const colonIdx = line.indexOf(":");
    if (colonIdx > 0) {
      meta[line.slice(0, colonIdx).trim()] = line.slice(colonIdx + 1).trim();
    }
  }

  return { meta, body: lines.slice(endIdx + 1).join("\n").trim() };
}

function scanDrafts(projectDir: string): DraftInfo[] {
  const dir = path.join(projectDir, OUTREACH_DIR);
  if (!fs.existsSync(dir)) return [];

  const drafts: DraftInfo[] = [];
  try {
    for (const entry of fs.readdirSync(dir)) {
      if (!entry.endsWith(".md")) continue;
      const filePath = path.join(dir, entry);
      const content = fs.readFileSync(filePath, "utf-8");
      const { meta, body } = parseFrontmatterSimple(content);

      const status = (meta.status || "pending") as DraftMeta["status"];
      const company = meta.company || entry.replace(".md", "");

      const subjectSection = body.match(/## Subject Options?\n([\s\S]*?)(?=\n## Draft|\n##\s)/);
      const subjectOptions = subjectSection
        ? subjectSection[1]
            .trim()
            .split("\n")
            .filter((l) => /^\d+\.\s/.test(l))
            .map((l) => l.replace(/^\d+\.\s*/, "").trim())
        : [];

      const draftSection = body.match(/## Draft\n([\s\S]*)/);
      const draftBody = draftSection ? draftSection[1].trim() : "";

      drafts.push({
        slug: entry.replace(".md", ""),
        filePath,
        meta: {
          status,
          company,
          contact: meta.contact || "Unknown",
          email: meta.email || "Unknown",
          title: meta.title || "",
          signal: meta.signal || "",
          draftedAt: meta.draftedAt,
          approvedAt: meta.approvedAt,
          rejectedAt: meta.rejectedAt,
        },
        subjectOptions,
        body: draftBody,
      });
    }
  } catch {
    return [];
  }

  drafts.sort((a, b) => (b.meta.draftedAt || "").localeCompare(a.meta.draftedAt || ""));
  return drafts;
}

function updateDraftStatus(filePath: string, status: DraftMeta["status"], extraMeta?: Record<string, string>): boolean {
  try {
    let content = fs.readFileSync(filePath, "utf-8");
    const { meta } = parseFrontmatterSimple(content);

    meta.status = status;
    const now = new Date().toISOString();
    if (status === "approved") meta.approvedAt = now;
    if (status === "rejected") meta.rejectedAt = now;
    if (extraMeta) Object.assign(meta, extraMeta);

    const fmLines = ["---"];
    for (const [key, value] of Object.entries(meta)) {
      fmLines.push(`${key}: ${value}`);
    }
    fmLines.push("---");

    const bodyContent = content.split("---").slice(2).join("---").trim();
    fs.writeFileSync(filePath, fmLines.join("\n") + "\n\n" + bodyContent + "\n");
    return true;
  } catch {
    return false;
  }
}

// settings.json is tracked in git; secrets live in the gitignored settings.local.json.
function loadSettings(): Record<string, any> {
  const agentDir = getAgentDir();
  const read = (name: string) => {
    try {
      return JSON.parse(fs.readFileSync(path.join(agentDir, name), "utf-8"));
    } catch {
      return {};
    }
  };
  const base = read("settings.json");
  const local = read("settings.local.json");
  return {
    ...base,
    ...local,
    reviewGate: { ...base?.reviewGate, ...local?.reviewGate },
    smtp: { ...base?.smtp, ...local?.smtp },
    discordBot: { ...base?.discordBot, ...local?.discordBot },
  };
}

function getDiscordWebhookUrl(): string | undefined {
  return loadSettings()?.reviewGate?.discordWebhookUrl as string | undefined;
}

function getSmtpConfig() {
  const smtp = loadSettings()?.smtp as {
    host: string; port: number; secure: boolean;
    user: string; pass: string;
    fromName?: string; fromEmail?: string;
  } | undefined;
  return smtp?.pass ? smtp : undefined;
}

async function postToDiscord(content: string, signal?: AbortSignal): Promise<void> {
  const webhookUrl = getDiscordWebhookUrl();
  if (!webhookUrl) return;
  try {
    await fetch(webhookUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ content, allowed_mentions: { parse: [] } }),
      signal,
    });
  } catch {
    // Best-effort
  }
}

export default function (pi: ExtensionAPI) {
  // ── Commands ──────────────────────────────────────────

  pi.registerCommand("review-outreach", {
    description: "Review pending outreach drafts",
    handler: async (_args, ctx) => {
      const drafts = scanDrafts(ctx.cwd);
      const pending = drafts.filter((d) => d.meta.status === "pending");
      const approved = drafts.filter((d) => d.meta.status === "approved");
      const rejected = drafts.filter((d) => d.meta.status === "rejected");

      if (drafts.length === 0) {
        ctx.ui.notify("No drafts found in .pi/leads/outreach/", "info");
        return;
      }

      const sections: { label: string; items: DraftInfo[]; level: "warning" | "success" | "error" }[] = [
        { label: "PENDING", items: pending, level: "warning" },
        { label: "APPROVED", items: approved, level: "success" },
        { label: "REJECTED", items: rejected, level: "error" },
      ];

      for (const section of sections) {
        if (section.items.length === 0) continue;
        ctx.ui.notify(`── ${section.label} (${section.items.length}) ──`, section.level);

        for (const d of section.items) {
          const preview = d.body.slice(0, 150).replace(/\n/g, " ");
          const contactInfo = d.meta.contact !== "Unknown" ? ` → ${d.meta.contact} <${d.meta.email}>` : "";
          ctx.ui.notify(
            `${d.slug}  ${d.meta.company}${contactInfo}\n  ${preview}…\n  Signal: ${d.meta.signal || "none"}`,
            "info",
          );
        }
      }

      if (pending.length > 0) {
        ctx.ui.notify(
          "Actions: /approve <slug>  |  /reject <slug>  |  /tailor <slug> \"instruction\"  |  /send-approved",
          "info",
        );
      }
    },
  });

  pi.registerCommand("approve", {
    description: "Approve an outreach draft: /approve <company-slug>",
    handler: async (args, ctx) => {
      const slug = args.trim();
      if (!slug) {
        ctx.ui.notify("Usage: /approve <company-slug>", "error");
        return;
      }

      const filePath = path.join(ctx.cwd, OUTREACH_DIR, `${slug}.md`);
      if (!fs.existsSync(filePath)) {
        ctx.ui.notify(`Draft not found: ${slug}`, "error");
        return;
      }

      if (updateDraftStatus(filePath, "approved")) {
        ctx.ui.notify(`✓ Approved: ${slug}`, "success");
        postToDiscord(`✅ **Approved** for sending: \`${slug}\``);
      } else {
        ctx.ui.notify(`Failed to update: ${slug}`, "error");
      }
    },
  });

  pi.registerCommand("reject", {
    description: "Reject an outreach draft: /reject <company-slug>",
    handler: async (args, ctx) => {
      const slug = args.trim();
      if (!slug) {
        ctx.ui.notify("Usage: /reject <company-slug>", "error");
        return;
      }

      const filePath = path.join(ctx.cwd, OUTREACH_DIR, `${slug}.md`);
      if (!fs.existsSync(filePath)) {
        ctx.ui.notify(`Draft not found: ${slug}`, "error");
        return;
      }

      if (updateDraftStatus(filePath, "rejected")) {
        ctx.ui.notify(`✗ Rejected: ${slug}`, "info");
        postToDiscord(`❌ **Rejected**: \`${slug}\``);
      } else {
        ctx.ui.notify(`Failed to update: ${slug}`, "error");
      }
    },
  });

  pi.registerCommand("tailor", {
    description: 'Edit a draft with instruction: /tailor <slug> "instruction"',
    handler: async (args, ctx) => {
      const match = args.match(/^(\S+)\s+(.+)$/s);
      if (!match) {
        ctx.ui.notify('Usage: /tailor <slug> "make it more casual"', "error");
        return;
      }

      const [, slug, instruction] = match;
      const cleanInstruction = instruction.replace(/^["']|["']$/g, "").trim();

      const filePath = path.join(ctx.cwd, OUTREACH_DIR, `${slug}.md`);
      if (!fs.existsSync(filePath)) {
        ctx.ui.notify(`Draft not found: ${slug}`, "error");
        return;
      }

      const content = fs.readFileSync(filePath, "utf-8");
      const edited = await ctx.ui.editor(`Editing: ${slug}\nInstruction: ${cleanInstruction}`, content);

      if (edited !== undefined) {
        fs.writeFileSync(filePath, edited);
        ctx.ui.notify(`✓ Updated and approved: ${slug}`, "success");
        updateDraftStatus(filePath, "approved");
      } else {
        ctx.ui.notify("Edit cancelled.", "info");
      }
    },
  });

  pi.registerCommand("send-approved", {
    description: "Send all approved drafts (requires confirmation)",
    handler: async (_args, ctx) => {
      const drafts = scanDrafts(ctx.cwd);
      const approved = drafts.filter((d) => d.meta.status === "approved");

      if (approved.length === 0) {
        ctx.ui.notify("No approved drafts. Use /approve <slug> first.", "warning");
        return;
      }

      const summary = approved
        .map((d) => `  • ${d.meta.company} → ${d.meta.contact} <${d.meta.email}>`)
        .join("\n");

      const ok = await ctx.ui.confirm(
        `Send ${approved.length} email(s)?`,
        `${summary}\n\nThis sends real emails. Confirm?`,
      );
      if (!ok) {
        ctx.ui.notify("Send cancelled.", "info");
        return;
      }

      // Queue send instructions for the agent
      const sendInstructions = approved
        .map(
          (d, i) =>
            `### Email ${i + 1}: ${d.meta.company}\n` +
            `Use email_send:\n` +
            `  to: ${d.meta.contact} <${d.meta.email}>\n` +
            `  subject: "${d.subjectOptions[0] || "Quick thought"}"\n` +
            `  body: the draft below\n` +
            `After sending, update ${d.slug}.md status to "sent".\n\n` +
            d.body,
        )
        .join("\n\n---\n\n");

      pi.sendUserMessage(
        `Send ${approved.length} approved outreach emails now. Use email_send for each one.\n\n${sendInstructions}`,
        { deliverAs: "followUp" },
      );

      ctx.ui.notify(`Queued ${approved.length} email(s) for sending.`, "success");
      postToDiscord(
        `📤 **Sending ${approved.length} approved emails**\n${approved.map((d) => `• ${d.meta.company} → ${d.meta.contact}`).join("\n")}`,
      );
    },
  });

  // ── Tool: notify_drafts_ready ─────────────────────────

  // Minimal schema for no-param tool
  const paramsSchema = { type: "object" as const, properties: {}, required: [] as string[] };

  pi.registerTool({
    name: "notify_drafts_ready",
    label: "Notify Drafts Ready",
    description: "Ping Discord that outreach drafts are ready for review.",
    parameters: paramsSchema as any,
    async execute() {
      const webhookUrl = getDiscordWebhookUrl();
      if (webhookUrl) {
        await postToDiscord("📋 **New outreach drafts ready** — run `/review-outreach` to approve or reject.");
        return {
          content: [{ type: "text", text: "Discord notification sent." }],
          details: {},
        };
      }
      return {
        content: [{ type: "text", text: "Discord webhook not configured. See settings.json → reviewGate.discordWebhookUrl" }],
        details: {},
      };
    },
  });

  // ── Tool: email_send ──────────────────────────────────

  pi.registerTool({
    name: "email_send",
    label: "Send Email",
    description: "Send an email via SMTP. Use only for approved outreach after /send-approved confirmation.",
    parameters: {
      type: "object",
      properties: {
        to: { type: "string", description: "Recipient email address or \"Name <email@example.com>\"" },
        subject: { type: "string", description: "Email subject line" },
        body: { type: "string", description: "Plain text email body" },
      },
      required: ["to", "subject", "body"],
    },
    async execute(params: Record<string, unknown>) {
      const smtp = getSmtpConfig();
      if (!smtp) {
        return {
          content: [{ type: "text", text: "SMTP not configured. Add smtp section to settings.json." }],
          details: {},
        };
      }

      const to = params.to as string;
      const subject = params.subject as string;
      const body = params.body as string;

      if (!to || !subject || !body) {
        return {
          content: [{ type: "text", text: "Missing required fields: to, subject, body" }],
          details: {},
        };
      }

      try {
        const transporter = nodemailer.createTransport({
          host: smtp.host,
          port: smtp.port,
          secure: smtp.secure,
          auth: { user: smtp.user, pass: smtp.pass },
        });

        const fromName = smtp.fromName || "Your Name";
        const fromEmail = smtp.fromEmail || smtp.user;

        const info = await transporter.sendMail({
          from: `"${fromName}" <${fromEmail}>`,
          to,
          subject,
          text: body,
        });

        return {
          content: [{
            type: "text",
            text: `Email sent successfully to ${to}. Message ID: ${info.messageId}`,
          }],
          details: { messageId: info.messageId },
        };
      } catch (err: any) {
        return {
          content: [{
            type: "text",
            text: `Failed to send email: ${err.message || String(err)}`,
          }],
          details: {},
        };
      }
    },
  });

};
