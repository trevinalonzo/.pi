import fs from "node:fs/promises";
import fsSync from "node:fs";
import path from "node:path";
import os from "node:os";
import type { ExtensionAPI, ExtensionCommandContext } from "@earendil-works/pi-coding-agent";
import { DynamicBorder } from "@earendil-works/pi-coding-agent";
import { Container, type SelectItem, SelectList, Text } from "@earendil-works/pi-tui";

export default function (pi: ExtensionAPI) {
  const PI_HOME = path.join(os.homedir(), ".pi");
  const AGENT_DIR = path.join(PI_HOME, "agent");
  const PROFILES_DIR = path.join(PI_HOME, "profiles");

  async function ensureProfilesDir() {
    await fs.mkdir(PROFILES_DIR, { recursive: true });
    const entries = await fs.readdir(PROFILES_DIR).catch(() => []);
    if (entries.length === 0) {
      const defaultProfile = path.join(PROFILES_DIR, "default");
      await fs.mkdir(path.join(defaultProfile, "skills"), { recursive: true });
      await fs.mkdir(path.join(defaultProfile, "extensions"), { recursive: true });
      await fs.mkdir(path.join(defaultProfile, "prompts"), { recursive: true });
      await fs.mkdir(path.join(defaultProfile, "docs"), { recursive: true });
      await fs.writeFile(path.join(defaultProfile, "AGENTS.md"), "# Default Profile Instructions\n");
    }
  }

  async function getActiveProfile(): Promise<string | null> {
    try {
      const linkTarget = await fs.readlink(path.join(AGENT_DIR, "AGENTS.md"));
      const match = linkTarget.match(/profiles[/\\]([^/\\]+)/);
      return match ? match[1] : null;
    } catch (e) {
      return null;
    }
  }

  async function switchProfile(ctx: ExtensionCommandContext, selected: string, silent = false) {
    const profileDir = path.join(PROFILES_DIR, selected);

    // Create target directories if they don't exist
    await fs.mkdir(path.join(profileDir, "skills"), { recursive: true });
    await fs.mkdir(path.join(profileDir, "extensions"), { recursive: true });
    await fs.mkdir(path.join(profileDir, "prompts"), { recursive: true });
    await fs.mkdir(path.join(profileDir, "docs"), { recursive: true });
    if (!(await fs.stat(path.join(profileDir, "AGENTS.md")).catch(() => null))) {
      await fs.writeFile(path.join(profileDir, "AGENTS.md"), `# ${selected} Profile\n`);
    }

    // Update symlinks in ~/.pi/agent/
    const symlinks = [
      { src: `../profiles/${selected}/AGENTS.md`, dest: "AGENTS.md" },
      { src: `../../profiles/${selected}/skills`, dest: "skills/profile" },
      { src: `../../profiles/${selected}/extensions`, dest: "extensions/profile" },
      { src: `../../profiles/${selected}/prompts`, dest: "prompts/profile" },
      { src: `../../profiles/${selected}/docs`, dest: "docs/profile" }
    ];

    for (const link of symlinks) {
      const destPath = path.join(AGENT_DIR, link.dest);
      const absSrcPath = path.resolve(AGENT_DIR, link.src); // Absolute path to the source

      await fs.mkdir(path.dirname(destPath), { recursive: true });

      // Step 1: Handle existing symlink or file at destPath
      let shouldAttemptToCreateNewSymlink = true; // Flag to control creation of new symlink
      try {
        const stat = await fs.lstat(destPath);
        if (stat.isSymbolicLink()) {
          const symlinkTarget = await fs.readlink(destPath);
          // Resolve symlink target relative to its parent directory to get its absolute path
          const resolvedSymlinkTarget = path.resolve(path.dirname(destPath), symlinkTarget);

          let shouldUnlinkExistingSymlink = false;
          if (!fsSync.existsSync(resolvedSymlinkTarget)) {
            shouldUnlinkExistingSymlink = true; // Symlink points to a non-existent target
          } else {
            const targetStat = await fs.stat(resolvedSymlinkTarget);
            if (targetStat.isDirectory()) {
              const filesInTarget = await fs.readdir(resolvedSymlinkTarget);
              if (filesInTarget.length === 0) {
                shouldUnlinkExistingSymlink = true; // Symlink points to an empty directory
              }
            }
            // If it's a file, or a non-empty directory, it's considered valid
          }

          if (shouldUnlinkExistingSymlink) {
            await fs.unlink(destPath); // Remove the old, invalid/empty symlink
          } else {
            // Valid symlink to a non-empty directory/file, no need to recreate
            shouldAttemptToCreateNewSymlink = false;
          }
        } else if (link.dest === "AGENTS.md") {
          // If it's a regular file (AGENTS.md), rename it before creating the symlink
          await fs.rename(destPath, destPath + ".bak");
        } else {
          // It's a regular file that's not AGENTS.md, or a broken symlink that wasn't caught by isSymbolicLink. Just unlink it.
          await fs.unlink(destPath).catch(() => {}); // Use catch here for robustness if it was already gone
        }
      } catch (e) {
        // destPath does not exist, no pre-cleanup needed. shouldAttemptToCreateNewSymlink remains true.
      }

      // Step 2: Create new symlink only if source is valid and we haven't decided to skip
      if (shouldAttemptToCreateNewSymlink) {
        let createNewSymlink = false;
        if (fsSync.existsSync(absSrcPath)) {
          const srcStat = await fs.stat(absSrcPath);
          if (srcStat.isDirectory()) {
            const filesInSrc = await fs.readdir(absSrcPath);
            if (filesInSrc.length > 0) {
              createNewSymlink = true; // Source directory is not empty
            }
          } else { // It's a file (e.g., AGENTS.md)
            createNewSymlink = true;
          }
        }
        // If absSrcPath doesn't exist or is an empty directory, createNewSymlink remains false.

        if (createNewSymlink) {
          await fs.symlink(link.src, destPath);
        }
      }
    }

    if (!silent) {
      ctx.ui.notify(`Switched to profile: ${selected}`, "success");
    }
    await ctx.reload();
  }

  async function selectProfileInteractive(
    ctx: ExtensionCommandContext, 
    profilesData: {name: string, description?: string}[], 
    currentProfile: string, 
    title: string
  ) {
    const items: SelectItem[] = profilesData.map(p => {
      let desc = p.description;
      if (p.name === currentProfile) {
        desc = desc ? `[Active] ${desc}` : "Active profile";
      }
      return {
        label: p.name,
        value: p.name,
        description: desc
      };
    });

    return await ctx.ui.custom<string | undefined>((tui, theme, _kb, done) => {
      const container = new Container();

      container.addChild(new DynamicBorder((s: string) => theme.fg("accent", s)));
      container.addChild(new Text(theme.fg("accent", theme.bold(title)), 1, 0));

      const selectList = new SelectList(items, Math.min(items.length, 10), {
        selectedPrefix: (t) => theme.fg("accent", t),
        selectedText: (t) => theme.fg("accent", t),
        description: (t) => theme.fg("success", t), // or muted
        scrollInfo: (t) => theme.fg("dim", t),
        noMatch: (t) => theme.fg("warning", t),
      });
      selectList.onSelect = (item) => done(item.value);
      selectList.onCancel = () => done(undefined);
      container.addChild(selectList);

      container.addChild(new Text(theme.fg("dim", "↑↓ navigate • enter select • esc cancel"), 1, 0));
      container.addChild(new DynamicBorder((s: string) => theme.fg("accent", s)));

      return {
        render: (w) => container.render(w),
        invalidate: () => container.invalidate(),
        handleInput: (data) => { selectList.handleInput(data); tui.requestRender(); },
      };
    });
  }

  pi.on("session_start", async (_event, ctx) => {
    const profile = await getActiveProfile();
    if (profile) {
      ctx.ui.setStatus("profile", ctx.ui.theme.fg("accent", `Profile: ${profile}`));
    } else {
      ctx.ui.setStatus("profile", undefined);
    }
  });

  pi.registerCommand("profile", {
    description: "Manage profiles: /profile [switch|rename|describe|create] [name]",
    getArgumentCompletions: (prefix) => {
      try {
        const entries = fsSync.readdirSync(PROFILES_DIR, { withFileTypes: true });
        const profiles = entries.filter(e => e.isDirectory()).map(e => e.name);
        
        // Basic completion for top-level profiles and subcommands
        const options = [...profiles, "switch", "rename", "describe", "desc", "create"];
        const filtered = options
          .filter(p => p.startsWith(prefix))
          .map(p => ({ label: p, value: p }));
        return filtered.length > 0 ? filtered : null;
      } catch {
        return null;
      }
    },
    handler: async (args, ctx) => {
      await ensureProfilesDir();
      
      const entries = await fs.readdir(PROFILES_DIR, { withFileTypes: true });
      const profilesData = await Promise.all(entries.filter(e => e.isDirectory()).map(async e => {
        const descPath = path.join(PROFILES_DIR, e.name, "description.txt");
        const desc = await fs.readFile(descPath, "utf-8").catch(() => undefined);
        return { name: e.name, description: desc?.trim() };
      }));
      const profiles = profilesData.map(p => p.name);

      if (profiles.length === 0) {
        ctx.ui.notify("No profiles found in ~/.pi/profiles", "error");
        return;
      }

      let currentProfile = (await getActiveProfile()) || "";

      let [action, ...restArgs] = (args || "").trim().split(/\s+/);
      const validActions = ["switch", "rename", "describe", "desc", "create"];
      
      let profileName = "";
      if (validActions.includes(action)) {
        profileName = restArgs.join(" ");
      } else {
        // Assume they just typed the profile name directly or empty for list
        profileName = (args || "").trim();
        action = "switch";
      }

      if (action === "rename") {
        let oldName = restArgs[0];
        let newName = restArgs[1];
        if (!oldName || !newName) {
          oldName = await selectProfileInteractive(ctx, profilesData, currentProfile, "Select profile to rename");
          if (!oldName) return;
          newName = await ctx.ui.input(`Rename '${oldName}' to:`);
          if (!newName) return;
        }

        if (!profiles.includes(oldName)) {
          ctx.ui.notify(`Profile '${oldName}' not found`, "error");
          return;
        }
        if (profiles.includes(newName)) {
          ctx.ui.notify(`Profile '${newName}' already exists`, "error");
          return;
        }

        await fs.rename(path.join(PROFILES_DIR, oldName), path.join(PROFILES_DIR, newName));

        if (oldName === currentProfile) {
          // It's the active one, silently switch to update symlinks and reload
          await switchProfile(ctx, newName, true);
          ctx.ui.notify(`Renamed profile '${oldName}' to '${newName}'`, "success");
        } else {
          ctx.ui.notify(`Renamed profile '${oldName}' to '${newName}'`, "success");
        }
        return;
      }

      if (action === "describe" || action === "desc") {
        let targetProfile = restArgs[0];
        let description: string | undefined;

        if (!targetProfile || !profiles.includes(targetProfile)) {
          targetProfile = await selectProfileInteractive(ctx, profilesData, currentProfile, "Select profile to describe");
          if (!targetProfile) return;
          const currentDesc = profilesData.find(p => p.name === targetProfile)?.description || "";
          description = await ctx.ui.input(`Description for '${targetProfile}':`, currentDesc);
        } else if (restArgs.length === 1) {
          const currentDesc = profilesData.find(p => p.name === targetProfile)?.description || "";
          description = await ctx.ui.input(`Description for '${targetProfile}':`, currentDesc);
        } else {
          // Re-join the description text that was passed directly
          description = restArgs.slice(1).join(" ");
        }

        if (description === undefined) return; // cancelled

        const descPath = path.join(PROFILES_DIR, targetProfile, "description.txt");
        if (description.trim()) {
          await fs.writeFile(descPath, description.trim());
          ctx.ui.notify(`Updated description for '${targetProfile}'`, "success");
        } else {
          await fs.unlink(descPath).catch(() => {});
          ctx.ui.notify(`Cleared description for '${targetProfile}'`, "success");
        }
        return;
      }

      if (action === "create") {
        let newName = profileName;
        if (!newName) {
          newName = await ctx.ui.input("Enter name for new profile:") ?? "";
          if (!newName) return;
        }
        if (profiles.includes(newName)) {
          ctx.ui.notify(`Profile '${newName}' already exists`, "error");
          return;
        }
        await switchProfile(ctx, newName);
        return;
      }

      // Default: switch
      if (action === "switch") {
        let selected = profileName;
        
        if (!selected) {
          selected = await selectProfileInteractive(ctx, profilesData, currentProfile, "Select Profile") ?? "";
          if (!selected) return;
        } else if (!profiles.includes(selected)) {
          const create = await ctx.ui.confirm("Profile not found", `Create new profile '${selected}'?`);
          if (!create) return;
        }

        await switchProfile(ctx, selected);
        return;
      }
    }
  });
}
