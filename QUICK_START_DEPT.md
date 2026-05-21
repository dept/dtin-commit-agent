# Quick Setup for dept/dtin-commit-agent

## Your Organization Details
- **GitHub Org:** `dept`
- **Central Repo:** `dept/dtin-commit-agent`
- **Repo URL:** https://github.com/dept/dtin-commit-agent
- **Visibility:** Private

---

## Step 1: Add Secrets to Central Repo

```bash
# Add to the central repo (dept/dtin-commit-agent)
gh secret set AI_PROVIDER --repo dept/dtin-commit-agent --body "claude"
gh secret set ANTHROPIC_API_KEY --repo dept/dtin-commit-agent --body "sk-ant-api03-YOUR_KEY_HERE"
```

**Or via GitHub UI:**
1. Go to: https://github.com/dept/dtin-commit-agent/settings/secrets/actions
2. Click **New repository secret**
3. Add:
   - Name: `AI_PROVIDER`, Value: `claude`
   - Name: `ANTHROPIC_API_KEY`, Value: `sk-ant-api03-...`

---

## Step 2: Consumer Repo Workflow

In each repo you want to protect, create `.github/workflows/code-guardian.yml`:

```yaml
name: Code Guardian
on:
  pull_request:
    types: [opened, synchronize, reopened]

permissions:
  contents: read
  pull-requests: write
  issues: write

jobs:
  scan:
    uses: dept/dtin-commit-agent/.github/workflows/code-guardian.yml@main
    secrets:
      AI_PROVIDER: ${{ secrets.AI_PROVIDER }}
      ANTHROPIC_API_KEY: ${{ secrets.ANTHROPIC_API_KEY }}
```

**Note:** Since your central repo is **private**, the consumer repos must be in the same `dept` organization to access the reusable workflow.

---

## Step 3: Test

Create a test PR with a violation:

```bash
cd your-consumer-repo
git checkout -b test/guardian

# Create violation
cat > src/TestUnsafe.jsx <<'EOF'
export function Unsafe({ html }) {
  return <div dangerouslySetInnerHTML={{ __html: html }} />;
}
EOF

git add src/TestUnsafe.jsx
git commit -m "test: code guardian"
git push -u origin test/guardian
gh pr create --title "Test Code Guardian" --body "Testing"
```

**Expected:**
- Workflow runs
- Shows: `[guardian] AI Provider: claude`
- Posts violation comment
- Blocks merge button

---

## Alternative: Use secrets: inherit

If you add secrets to central repo only:

```yaml
jobs:
  scan:
    uses: dept/dtin-commit-agent/.github/workflows/code-guardian.yml@main
    secrets: inherit  # Simpler - inherits all secrets from central repo
```

---

## Quick Commands Reference

```bash
# Check secrets in central repo
gh secret list --repo dept/dtin-commit-agent

# Add more secrets (Slack, email)
gh secret set SLACK_WEBHOOK_URL --repo dept/dtin-commit-agent --body "https://hooks.slack.com/..."

# Rotate API key
gh secret set ANTHROPIC_API_KEY --repo dept/dtin-commit-agent --body "NEW_KEY"

# Check workflow runs
gh run list --repo dept/YOUR_CONSUMER_REPO --workflow "Code Guardian"
```

---

## Important: Private Repo Considerations

Since `dept/dtin-commit-agent` is **private**:

✅ **Will work:** Consumer repos in the `dept` organization  
❌ **Won't work:** Repos outside `dept` organization (can't access private workflows)  

If you need to support repos outside `dept`, you must either:
1. Make `dept/dtin-commit-agent` public, OR
2. Duplicate the workflow file in each external repo (not recommended)

---

## Support

- **Full Setup Guide:** `SETUP.md`
- **Troubleshooting:** `docs/TROUBLESHOOTING.md`
- **What's New:** `WHATS_NEW_v1.1.0.md`
- **Changes Log:** `CHANGES.md`
