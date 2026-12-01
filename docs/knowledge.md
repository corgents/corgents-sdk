# Knowledge base

The knowledge base gives the agent background it can't get from your actions: policies, FAQs, product docs. The agent searches it with a built-in `search_knowledge_base` tool whenever a question needs it.

You can add knowledge in two ways, and use both at once.

## In your repo

Keep Markdown files in `corgents/knowledge/`, next to your code, so they're reviewed and versioned like everything else:

```
corgents/knowledge/
├── refunds.md
└── shipping.md
```

```md
<!-- corgents/knowledge/refunds.md -->
# Refund policy

Customers can request a refund within 30 days of purchase.
Refunds take 5 to 10 business days to appear.
```

Upload them with your project's API key:

```bash
CORGENTS_API_KEY=sk_... npx corgents knowledge push
# ✓ Pushed 2 knowledge files (1 added, 1 updated)
```

- **Push mirrors the folder.** New files are added, changed files are re-indexed, unchanged files are skipped, and files you deleted are removed from the cloud.
- **File names** must be plain names ending in `.md`, such as `faq.md` or `billing-v2.md`. Other files are skipped.
- **Limits:** up to 200 files, 1 MB each.

To get the files onto another machine, run `npx corgents knowledge pull`.

Run `push` in CI after a deploy to keep the agent's knowledge in step with your docs.

## In the dashboard

Open **Knowledge Base** in your project and add pasted text, or a URL to import one web page. `knowledge push` never changes or removes these sources.

## What else the agent knows

Your registered actions are indexed automatically, so the agent can answer "what can you do?" without any extra work.
