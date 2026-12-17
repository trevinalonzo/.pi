# Full Lead Gen Pipeline

Execute the complete pipeline. After outreach: notify that drafts are ready for review.

## Step 0: Define Target ICP
Before research, read or confirm the target ICP. Check for an ICP config file at `.pi/leads/icp.json`. If it doesn't exist, ask the user:

- Target industry/vertical (e.g., "real estate brokerages 20+ agents", "B2B SaaS marketing teams")
- Company size range (employees/revenue)
- Decision-maker titles to target
- Geography preference
- Any exclusion criteria (e.g., "skip companies with no US presence")

Save the ICP to `.pi/leads/icp.json`:
```json
{
  "vertical": "description",
  "companySize": "range",
  "targetTitles": ["VP Engineering", "CTO", "COO"],
  "geography": "US",
  "exclude": ["no US presence"],
  "offeringDescription": "AI automation services — custom agents, workflow automation...",
  "configuredAt": "ISO timestamp"
}
```

If ICP already exists, read it and confirm it's current with the user before proceeding (or proceed if user explicitly requested full pipeline).

## Step 1: Parallel Research
Run 3 researcher agents in parallel. Pass the ICP as the task so each researcher knows what to target. Use UNIQUE output filenames:

1. **Job market signals** — Companies actively hiring in target roles in the last 30 days.
   - Output: `.pi/leads/research-jobs-{icp_vertical}.json`
2. **Funding signals** — Recently funded companies (Series A/B, last 6 months) in the target vertical.
   - Output: `.pi/leads/research-funding-{icp_vertical}.json`
3. **Tech shift signals** — Companies undergoing migrations, rewrites, or scaling in the target vertical.
   - Output: `.pi/leads/research-techshift-{icp_vertical}.json`

Each researcher receives the ICP as context in their task.

## Step 2: Merge & Deduplicate Research
After all 3 researchers finish, merge their outputs:

1. Read all 3 research files
2. Combine into one array
3. Deduplicate by domain (keep the entry with the most signals/richest data)
4. If a company appears in multiple research files, merge their signals, keyPeople, and sourceUrls
5. Write merged file to `.pi/leads/research-{icp_vertical}.json`

## Step 3: Enrichment
Run enricher agent on the merged research file. Deep-dive: confirmed tech stack, funding details, decision-makers, open roles, email formats. Pass the merged research file path explicitly.

Save to `.pi/leads/enriched-{icp_vertical}.json`.

## Step 4: Qualification
Run qualifier agent on enriched data. Score against ICP criteria, rank by fit. Output top 20.

Save to `.pi/leads/qualified-{icp_vertical}.csv`.

## Step 5: Outreach Drafts
Run outreach agent on qualified leads. Pass the ICP so the agent knows which vertical/pitch to use. Write personalized drafts to `.pi/leads/outreach/{company-slug}.md`. Set status: pending in frontmatter.

**CRITICAL: Use the standard draft format consistently for ALL drafts:**
```markdown
---
status: pending
company: Company Name
contact: Contact Name
email: email@example.com
title: Their Title
signal: Why we're reaching out
draftedAt: ISO timestamp
---

## Subject Options
1. Subject A
2. Subject B
3. Subject C

## Draft
Email body here...
```

Never use the old flat format. Every draft must have `## Subject Options` and `## Draft` sections.

**IMPORTANT: Do NOT send any emails. Only write draft files.**

## Step 6: Notify
Call notify_drafts_ready to ping Discord (if configured). Then tell the user to run /review-outreach to review drafts.
