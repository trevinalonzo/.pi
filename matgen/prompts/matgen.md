# Materials Generation Pipeline

Execute the complete materials pipeline for a target company or vertical. After generation:
notify that materials are ready for review.

## Step 0: Select Target

Determine the target. Check args:

- **Specific company slug**: `{company-slug}` (e.g., `acme-corp`)
- **Vertical name**: `{vertical}` (e.g., `realestate`) → batch mode for all qualified leads
- **None specified**: List qualified CSVs available and ask user to pick

If a company slug is given, find its data:
1. Search `~/pi-leadgen/.pi/leads/enriched-*.json` and qualified CSVs for matching company/domain/slug (may take a moment — grep across all lead files)
2. If found, read the ICP file for that vertical
3. If not found, ask the user which vertical/ICP to use

## Step 1: Industry Discovery Deep-Dive

Run `industry-analyst` subagent. Task prompt:

```
Analyze {company} for AI automation integration. Use these sources:

ICP: ~/pi-leadgen/.pi/leads/{icpFile}
Research: ~/pi-leadgen/.pi/leads/{researchFile}
Enriched: ~/pi-leadgen/.pi/leads/{enrichedFile}

Deliver a comprehensive discovery document covering:

1. COMPANY PROFILE
   - What they do, size, market position
   - Tech stack summary (from enriched data)
   - Recent signals (hiring, funding, migrations)

2. INDUSTRY PAIN POINTS
   - Top 3-5 operational inefficiencies in their vertical
   - Compliance/regulatory pressures specific to their industry
   - How competitors are addressing these

3. INTEGRATION OPPORTUNITIES
   - Specific workflows ripe for automation
   - Data sources and APIs available in their stack
   - Integration surface area (CRM, ERP, comms, analytics)

4. TECHNICAL APPROACH
   - Proposed architecture at a high level
   - Key integration points
   - Estimated complexity (low/medium/high per integration)

5. ROI PROJECTION
   - Quantified time/cost savings per workflow
   - Revenue impact opportunities
   - Payback period estimate

Save to: ~/pi-leadgen/.pi/materials/discovery/{vertical}/{company-slug}.md

Format as markdown. Be specific. Cite sources. No vague generalizations.
```

Wait for the analyst to finish before proceeding to Step 2.

### Analyst Output Check (run before proceeding):
```bash
# Confirm metrics.json exists and has required fields
cat ~/pi-leadgen/.pi/materials/discovery/{vertical}/{company-slug}.metrics.json | jq '.companyMetrics, .industryStats, .roiInputs'
# Verify at least 3 industryStats entries have source URLs
cat ~/pi-leadgen/.pi/materials/discovery/{vertical}/{company-slug}.metrics.json | jq '[.industryStats[] | select(.source != null)] | length'
# Verify companyMetrics has real data (not placeholder)
cat ~/pi-leadgen/.pi/materials/discovery/{vertical}/{company-slug}.metrics.json | jq '.companyMetrics.employees'
```
If metrics.json is missing or empty, FAIL the step and retry the industry-analyst. Do NOT proceed to Step 2 without validated metrics.

## Step 2: Generate Materials (Parallel)

Once discovery is complete, run these 3 agents in parallel:

### 2a: Deckbuilder

```
Build a PowerPoint pitch deck for {company} targeting {contact} ({title}).

Discovery file: ~/pi-leadgen/.pi/materials/discovery/{vertical}/{company-slug}.md
ICP file: ~/pi-leadgen/.pi/leads/{icpFile}

SLIDE STRUCTURE (10 slides):
1. Title — Company name + "AI Automation Integration"
2. The Problem — Their top operational pain point with industry context
3. Current State — Their tech stack today, what works, what doesn't
4. The Gap — What's missing between where they are and where they need to be
5. Our Solution — High-level proposed system, 3 pillars
6. Technical Architecture — Integration points diagram description, data flow
7. Implementation Timeline — 3 phases over 12 weeks
8. Investment & ROI — Pricing model + projected savings
9. Case Study / Proof — Relevant industry example with metrics
10. Next Steps — Clear call to action

RULES:
- **Use the canonical HTML template**: `~/pi-leadgen/.pi/materials/decks/build_deck.py`
  - Run: `python3 ~/pi-leadgen/.pi/materials/decks/build_deck.py "{Company}" "{Contact}" {vertical} {company-slug}`
  - Auto-reads metrics.json, applies portfolio-site design system, outputs HTML with keyboard/clicker nav + Calendly CTA
  - Output: `~/pi-leadgen/.pi/materials/decks/{vertical}/{company-slug}.html`
- **PPTX**: Write a separate self-contained python-pptx script with same slide structure + speaker notes from discovery
  - `pip install python-pptx --break-system-packages` if needed
  - Output: `~/pi-leadgen/.pi/materials/decks/{vertical}/{company-slug}.pptx`
- Design system (from portfolio-site): black (#000) bg, off-white (#ededed) text, muted (#a3a3a3) body, subtle (#737373) labels, surface cards with rgba(255,255,255,0.02) + 0.08 border
- HTML includes: keyboard/clicker nav, progress indicator, noindex meta, Calendly CTA slide
- **Do NOT upload proposals or case studies** — only the HTML deck and PPTX go to the website
- If python-pptx unavailable: still generate HTML + fallback markdown outline at .md

### Website rendering (for reference)

When published to yourdomain.com, the deck is served by:
- Viewer page: `~/code/portfolio-site/app/materials/[vertical]/[slug]/page.tsx`
- Contact CTA: `~/code/portfolio-site/components/MaterialBottom.tsx` — embeds ContactForm + Calendly
- Registry: `~/code/portfolio-site/app/materials/registry.json` — updated by `/publish` command
```

### 2b: Proposal Writer

```
Write a detailed integration proposal for {company}.

Discovery file: ~/pi-leadgen/.pi/materials/discovery/{vertical}/{company-slug}.md
ICP file: ~/pi-leadgen/.pi/leads/{icpFile}

PROPOSAL STRUCTURE:
---
status: pending
client: {company}
vertical: {vertical}
type: proposal
contact: {contact}
icpFile: {icpFile}
generatedAt: {ISO timestamp}
---

# Integration Proposal: {Company Name}

## Executive Summary
2-3 paragraphs. Their challenge → our solution → expected outcome.

## Current State Analysis
Their tech stack, workflows, pain points. Show you understand their business.

## Proposed Solution
3-4 integration pillars. Each:
- What it does
- How it integrates with their stack
- Expected impact (time saved, revenue, efficiency)

## Implementation Plan
Phase 1 (Weeks 1-4): Foundation
Phase 2 (Weeks 5-8): Core integrations
Phase 3 (Weeks 9-12): Optimization & handoff

## Pricing
Clear pricing model. Options if applicable (e.g., one-time build vs. ongoing retainer).

## About Us
1 paragraph on AI automation expertise. Link to yourdomain.com.

## Next Steps
Schedule a call: https://calendly.com/your-handle/30min

RULES:
- Be specific, not generic. Reference their actual tech stack, actual pain points.
- No fluff. Every paragraph should contain concrete detail.
- Keep under 2000 words.
- Save to: ~/pi-leadgen/.pi/materials/proposals/{vertical}/{company-slug}.md
```

### 2c: Case Writer

```
Write an industry-specific case study / ROI narrative for {company}'s vertical.

Discovery file: ~/pi-leadgen/.pi/materials/discovery/{vertical}/{company-slug}.md
ICP file: ~/pi-leadgen/.pi/leads/{icpFile}

CASE STUDY STRUCTURE:
---
status: pending
vertical: {vertical}
type: case-study
topic: {topic derived from discovery}
icpFile: {icpFile}
generatedAt: {ISO timestamp}
---

# {Title}: How {industry archetype} achieves {key outcome}

## The Challenge
Industry-wide problem that {company} and peers face. Stats if available.

## The Solution
How AI automation addresses this. Generic enough for the vertical, specific enough to be credible.

## Results / Projected ROI
Quantified benefits:
- Time savings: X hours/week per {role}
- Cost reduction: $X/year
- Revenue impact: X% improvement in {metric}

## Why AI Automation
2 paragraphs on why custom AI agents beat off-the-shelf tools for this use case.

RULES:
- Write as if this is a published case study from a similar company in their vertical
- Use "a leading {vertical} company" or similar when specifics aren't available
- Include at least 3 quantified metrics
- Keep under 1500 words
- Save to: ~/pi-leadgen/.pi/materials/cases/{vertical}/{topic-slug}.md
```

## Step 3: Review Notification

Once all 3 agents finish (or as many as were requested):

1. **Spot-check metrics integrity.** Pick one random number from each output and grep for it in metrics.json:
   ```bash
   # Example spot-check
   echo "=== Spot-check: Proposal numbers ==="
   grep -o '\$[0-9,]\+' ~/pi-leadgen/.pi/materials/proposals/{vertical}/{company-slug}.md | head -3
   echo "=== Cross-reference in metrics.json ==="
   cat ~/pi-leadgen/.pi/materials/discovery/{vertical}/{company-slug}.metrics.json | jq '.roiInputs'
   ```
2. If any number in the outputs does NOT appear in metrics.json, flag the material as **REJECTED — unsourced metric** and tell user which file has the problem.
3. Summarize what was generated and where
4. Tell user: "Materials ready for {company}. Run `/review-materials` to review."
5. If any agent failed, report what failed and what succeeded
6. If user approves: "Run `/publish {company-slug}` to push materials to yourdomain.com for sharing."

## Step 4: Publish (after approval)

Once the user approves materials, they can publish with `/publish {company-slug}`.
After publishing:
1. URL is saved to `~/pi-leadgen/.pi/materials/published-urls.txt` for easy reference
2. From outreach emails, link directly to:

```
https://yourdomain.com/materials/{vertical}/{company-slug}
```

This page embeds the HTML deck, offers PPTX download, and includes a contact CTA.
**Proposals and case studies are NOT uploaded to the website** — deck only.

## Batch Mode (`/matgen-batch`)

When targeting an entire vertical:

1. Read `~/pi-leadgen/.pi/leads/qualified-{vertical}.csv`
2. For each company (top N or all, ask user if > 5):
   - Run Steps 1-2 in sequence
   - Report: "{company} done ({n}/{total})"
3. When all complete: "Batch complete. {total} companies. Run `/review-materials`."
