import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { existsSync, mkdirSync, copyFileSync, writeFileSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { homedir } from "node:os";

const LEADGEN_DIR = join(homedir(), "pi-leadgen");
const PORTFOLIO_DIR = join(homedir(), "code", "portfolio-site");
const MATERIALS_SRC = join(LEADGEN_DIR, ".pi", "materials");
const MATERIALS_DST = join(PORTFOLIO_DIR, "public", "materials");
const REGISTRY_PATH = join(PORTFOLIO_DIR, "app", "materials", "registry.json");

interface RegistryEntry {
  slug: string;
  company: string;
  vertical: string;
  contactName: string;
  contactEmail: string;
  publishedAt: string;
  files: {
    html?: string;
    pptx?: string;
    proposal?: string;
    caseStudy?: string;
  };
}

function loadRegistry(): RegistryEntry[] {
  if (existsSync(REGISTRY_PATH)) {
    try {
      return JSON.parse(readFileSync(REGISTRY_PATH, "utf-8"));
    } catch {
      return [];
    }
  }
  return [];
}

function saveRegistry(entries: RegistryEntry[]) {
  writeFileSync(REGISTRY_PATH, JSON.stringify(entries, null, 2) + "\n");
}

export default function (pi: ExtensionAPI) {
  pi.registerCommand("publish", {
    description: "Publish approved materials to yourdomain.com",
    handler: async (args, ctx) => {
      const slug = args?.trim();
      if (!slug) {
        // List publishable materials
        const registry = loadRegistry();
        const published = new Set(registry.map((e) => e.slug));

        const candidates: string[] = [];
        const dirs = ["discovery", "decks", "proposals", "cases"];
        for (const dir of dirs) {
          const srcDir = join(MATERIALS_SRC, dir);
          if (!existsSync(srcDir)) continue;
          for (const vertical of listDirs(srcDir)) {
            for (const file of listDirs(join(srcDir, vertical))) {
              const slug = file.replace(/\.(md|pptx|html)$/, "");
              if (!candidates.includes(slug)) candidates.push(slug);
            }
          }
        }

        const choices = candidates.map((s) => {
          const prefix = published.has(s) ? "✓" : "○";
          return `${prefix} ${s}`;
        });

        if (choices.length === 0) {
          ctx.ui.notify("No materials found to publish.", "warning");
          return;
        }

        const choice = await ctx.ui.select("Select material to publish:", choices);
        if (!choice) return;
        const selectedSlug = choice.replace(/^[✓○] /, "");
        await publishMaterial(selectedSlug, ctx);
        return;
      }

      await publishMaterial(slug, ctx);
    },
  });

  // Also register as a tool so the LLM can call it after /approve
  pi.registerTool({
    name: "publish_materials",
    label: "Publish Materials",
    description: "Publish approved pitch deck and proposal to yourdomain.com. Provide the company slug (e.g., 'acme-corp').",
    parameters: {
      type: "object",
      properties: {
        slug: { type: "string", description: "Company slug to publish (e.g., 'acme-corp')" },
      },
      required: ["slug"],
    } as any,
    async execute(_toolCallId, params: { slug: string }, _signal, _onUpdate, ctx) {
      const results = publishMaterialSync(params.slug);
      return {
        content: [{ type: "text", text: results.join("\n") }],
        details: { published: results },
      };
    },
  });
}

function listDirs(dir: string): string[] {
  try {
    const { readdirSync } = require("node:fs");
    return readdirSync(dir, { withFileTypes: true })
      .filter((d: any) => d.isDirectory())
      .map((d: any) => d.name);
  } catch {
    return [];
  }
}

async function publishMaterial(slug: string, ctx: any) {
  const results = publishMaterialSync(slug);
  for (const r of results) {
    ctx.ui.notify(r, r.startsWith("❌") ? "error" : "info");
  }
}

function publishMaterialSync(slug: string): string[] {
  const results: string[] = [];
  const registry = loadRegistry();

  // Find the vertical by searching materials dirs
  let vertical = "";
  for (const dir of ["decks", "proposals", "cases"]) {
    const srcDir = join(MATERIALS_SRC, dir);
    if (!existsSync(srcDir)) continue;
    for (const v of listDirs(srcDir)) {
      const htmlPath = join(srcDir, v, `${slug}.html`);
      const pptxPath = join(srcDir, v, `${slug}.pptx`);
      const mdPath = join(srcDir, v, `${slug}.md`);
      if (existsSync(htmlPath) || existsSync(pptxPath) || existsSync(mdPath)) {
        vertical = v;
        break;
      }
    }
    if (vertical) break;
  }

  if (!vertical) {
    return [`❌ Material not found for slug: ${slug}`];
  }

  // Read proposal for metadata
  const proposalPath = join(MATERIALS_SRC, "proposals", vertical, `${slug}.md`);
  let meta: any = { company: slug, contactName: "", contactEmail: "" };
  if (existsSync(proposalPath)) {
    const content = readFileSync(proposalPath, "utf-8");
    const frontmatterMatch = content.match(/^---\n([\s\S]*?)\n---/);
    if (frontmatterMatch) {
      const fm = frontmatterMatch[1];
      const lines = fm.split("\n");
      for (const line of lines) {
        const m = line.match(/^(\w+):\s*(.+)/);
        if (m) meta[m[1]] = m[2].trim();
      }
    }
  }

  // Copy files (deck only — no proposals or case studies on website)
  const dstDir = join(MATERIALS_DST, vertical, slug);
  mkdirSync(dstDir, { recursive: true });
  const files: RegistryEntry["files"] = {};

  // Copy HTML deck
  const htmlSrc = join(MATERIALS_SRC, "decks", vertical, `${slug}.html`);
  if (existsSync(htmlSrc)) {
    const htmlDst = join(dstDir, "deck.html");
    copyFileSync(htmlSrc, htmlDst);
    files.html = `/materials/${vertical}/${slug}/deck.html`;
    results.push(`✓ Published HTML deck`);
  }

  // Copy PPTX
  const pptxSrc = join(MATERIALS_SRC, "decks", vertical, `${slug}.pptx`);
  if (existsSync(pptxSrc)) {
    const pptxDst = join(dstDir, "deck.pptx");
    copyFileSync(pptxSrc, pptxDst);
    files.pptx = `/materials/${vertical}/${slug}/deck.pptx`;
    results.push(`✓ Published PPTX`);
  }

  // Update registry
  const existing = registry.findIndex((e) => e.slug === slug);
  const entry: RegistryEntry = {
    slug,
    company: meta.company || meta.client || slug,
    vertical,
    contactName: meta.contactName || meta.contact || "",
    contactEmail: meta.contactEmail || "",
    publishedAt: new Date().toISOString(),
    files,
  };

  if (existing >= 0) {
    registry[existing] = entry;
  } else {
    registry.push(entry);
  }
  saveRegistry(registry);

  results.push(`📋 Registry updated (${registry.length} published)`);
  const url = `https://yourdomain.com/materials/${vertical}/${slug}`;
  results.push(`🔗 ${url}`);

  // Append to published URLs log for easy reference
  const urlLog = join(MATERIALS_SRC, "published-urls.txt");
  const logLine = `${meta.company || slug} — ${url}\n`;
  appendFileSync(urlLog, logLine);
  results.push(`📝 URL saved to ${urlLog}`);

  return results;
}
