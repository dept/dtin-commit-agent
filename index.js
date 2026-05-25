#!/usr/bin/env node

/**
 * Git Pre-Commit Security Reviewer
 * ----------------------------------
 * Usage:
 *   node reviewer.js                  ← reviews staged git diff automatically
 *   node reviewer.js --diff file.diff ← reviews a specific diff file
 *   node reviewer.js --help           ← shows usage
 *
 * Requirements:
 *   - Node.js >= 18 (native fetch)
 *   - ANTHROPIC_API_KEY env var set
 */
const dotenv = require('dotenv');
const { execSync } = require("child_process");
const fs = require("fs");
const path = require("path");
dotenv.config();

// ─── Config ───────────────────────────────────────────────────────────────────

const CONFIG = {
  model: "claude-sonnet-4-6",
  maxTokens: 1024,
  apiUrl: "https://api.anthropic.com/v1/messages",
  blockOnIssues: true,
  blockSeverityThreshold: "MEDIUM", // NONE | LOW | MEDIUM | HIGH | CRITICAL
  outputFile: ".last-security-review.json",
};

// ─── Language Detection ───────────────────────────────────────────────────────

const EXTENSION_MAP = {
  // Web
  ".html": "HTML",
  ".htm": "HTML",
  ".css": "CSS",
  ".scss": "SCSS",
  ".sass": "SASS",
  ".less": "LESS",
  ".js": "JavaScript",
  ".mjs": "JavaScript",
  ".cjs": "JavaScript",
  ".jsx": "JavaScript (React)",
  ".ts": "TypeScript",
  ".tsx": "TypeScript (React)",
  ".vue": "Vue",
  ".svelte": "Svelte",
  // Backend
  ".java": "Java",
  ".kt": "Kotlin",
  ".py": "Python",
  ".rb": "Ruby",
  ".php": "PHP",
  ".go": "Go",
  ".rs": "Rust",
  ".cs": "C#",
  ".cpp": "C++",
  ".c": "C",
  ".h": "C/C++ Header",
  ".swift": "Swift",
  ".scala": "Scala",
  ".groovy": "Groovy",
  // Data / Config
  ".xml": "XML",
  ".json": "JSON",
  ".yaml": "YAML",
  ".yml": "YAML",
  ".toml": "TOML",
  ".env": "Environment Config",
  ".properties": "Java Properties",
  // Query
  ".sql": "SQL",
  ".graphql": "GraphQL",
  ".gql": "GraphQL",
  // Shell
  ".sh": "Shell Script",
  ".bash": "Bash",
  ".zsh": "Zsh",
  ".fish": "Fish Shell",
  ".ps1": "PowerShell",
  // Templates
  ".ejs": "EJS Template",
  ".hbs": "Handlebars",
  ".pug": "Pug",
  ".jinja": "Jinja2",
  ".j2": "Jinja2",
  // Infra
  ".tf": "Terraform (HCL)",
  ".proto": "Protocol Buffers",
};

const FILENAME_MAP = {
  Dockerfile: "Dockerfile",
  Makefile: "Makefile",
  ".env": "Environment Config",
  ".htaccess": "Apache Config",
  "nginx.conf": "Nginx Config",
  "docker-compose.yml": "Docker Compose",
  "package.json": "Node.js Package Config",
};

/**
 * Detect language from a file path.
 * Uses filename first, then falls back to extension.
 * @param {string} filePath
 * @returns {string}
 */
function detectLanguage(filePath) {
  const basename = path.basename(filePath);
  const ext = path.extname(basename).toLowerCase();

  if (FILENAME_MAP[basename]) return FILENAME_MAP[basename];
  if (EXTENSION_MAP[ext]) return EXTENSION_MAP[ext];
  return "Unknown";
}

// ─── Language Security Focus ──────────────────────────────────────────────────

const LANGUAGE_SECURITY_FOCUS = {
  JavaScript: [
    "XSS via innerHTML / dangerouslySetInnerHTML",
    "prototype pollution",
    "insecure eval() or Function() usage",
    "hardcoded secrets or API keys",
    "open redirect vulnerabilities",
    "insecure deserialization",
  ],
  TypeScript: [
    "type casting bypasses (as any, as unknown)",
    "XSS vulnerabilities",
    "hardcoded secrets",
    "insecure type assertions hiding injection points",
  ],
  "JavaScript (React)": [
    "dangerouslySetInnerHTML usage",
    "XSS via user-controlled data",
    "exposed sensitive data in props/state",
    "client-side secret storage",
  ],
  "TypeScript (React)": [
    "dangerouslySetInnerHTML usage",
    "XSS via user-controlled data",
    "exposed sensitive data in props/state",
  ],
  HTML: [
    "inline event handlers",
    "external resource loading from untrusted origins",
    "missing Content-Security-Policy hints",
    "embedded sensitive data",
    "open redirect via meta refresh",
  ],
  CSS: [
    "CSS injection via user-controlled values",
    "url() loading from external untrusted sources",
  ],
  Java: [
    "SQL injection",
    "deserialization vulnerabilities",
    "path traversal",
    "hardcoded credentials",
    "insecure random number generation",
    "XXE (XML External Entity)",
    "SSRF vulnerabilities",
  ],
  Python: [
    "SQL injection",
    "command injection via subprocess/os.system",
    "pickle deserialization",
    "path traversal",
    "hardcoded secrets",
    "insecure use of eval()/exec()",
    "SSRF",
  ],
  SQL: [
    "dynamic SQL construction (injection risk)",
    "missing parameterization",
    "overly permissive grants",
  ],
  "Environment Config": [
    "actual secret values committed (not placeholders)",
    "production credentials in non-production files",
    "overly permissive values",
  ],
  JSON: [
    "hardcoded credentials or tokens",
    "exposed internal endpoints",
    "overly permissive CORS or CSP settings",
  ],
  YAML: [
    "hardcoded secrets",
    "insecure deserialization (YAML bomb)",
    "exposed service credentials",
    "overly permissive IAM roles",
  ],
  XML: [
    "XXE injection",
    "DTD-based attacks",
    "hardcoded credentials",
    "exposed internal paths",
  ],
  Go: [
    "SQL injection",
    "command injection",
    "hardcoded credentials",
    "insecure HTTP (no TLS)",
  ],
  PHP: [
    "SQL injection",
    "remote code execution via eval/exec",
    "file inclusion vulnerabilities",
    "XSS",
    "CSRF",
    "hardcoded credentials",
  ],
  "Shell Script": [
    "command injection",
    "hardcoded credentials",
    "insecure temp file creation",
    "unsafe variable expansion",
  ],
  "Terraform (HCL)": [
    "overly permissive IAM policies",
    "public S3 buckets",
    "unencrypted storage",
    "hardcoded secrets",
  ],
  Dockerfile: [
    "running as root",
    "hardcoded secrets in ENV or ARG",
    "using :latest tags",
    "exposed unnecessary ports",
  ],
};

function getSecurityFocus(language) {
  return (
    LANGUAGE_SECURITY_FOCUS[language] || [
      "hardcoded credentials or secrets",
      "injection vulnerabilities",
      "insecure data handling",
      "authentication or authorization flaws",
    ]
  );
}

// ─── Diff Parsing ─────────────────────────────────────────────────────────────

/**
 * Get staged diff from git.
 * @returns {string}
 */
function getStagedDiff() {
  return execSync("git diff --cached --unified=5", {
    encoding: "utf8",
    maxBuffer: 10 * 1024 * 1024,
  });
}

/**
 * Read diff from a file path.
 * @param {string} filePath
 * @returns {string}
 */
function getDiffFromFile(filePath) {
  if (!fs.existsSync(filePath)) {
    console.error(`[reviewer] File not found: ${filePath}`);
    process.exit(1);
  }
  return fs.readFileSync(filePath, "utf8");
}

/**
 * Split a unified diff into per-file chunks.
 * @param {string} rawDiff
 * @returns {Array<{ filePath: string, language: string, diff: string }>}
 */
function parseDiffByFile(rawDiff) {
  const files = [];
  const chunks = rawDiff.split(/^diff --git /m).filter(Boolean);

  for (const chunk of chunks) {
    const firstLine = chunk.split("\n")[0];         // e.g. "a/src/app.js b/src/app.js"
    const match = firstLine.match(/b\/(.+)$/);
    if (!match) continue;

    const filePath = match[1].trim();
    const language = detectLanguage(filePath);

    files.push({
      filePath,
      language,
      diff: "diff --git " + chunk,
    });
  }

  return files;
}

// ─── Prompt Builder ───────────────────────────────────────────────────────────

/**
 * Build a language-aware security review prompt.
 * @param {string} filePath
 * @param {string} language
 * @param {string} diff
 * @returns {string}
 */
function buildPrompt(filePath, language, diff) {
  const focusAreas = getSecurityFocus(language);
  const focusList = focusAreas.map((f, i) => `${i + 1}. ${f}`).join("\n");

  return `You are a senior application security engineer performing a pre-commit security review.

## File Under Review
- **Path**: \`${filePath}\`
- **Language**: ${language}

## Security Focus Areas for ${language}
${focusList}

## Diff to Review
\`\`\`diff
${diff}
\`\`\`

## Instructions
Analyze ONLY the changed lines (lines starting with + or -) for real, exploitable security issues.
Do not flag unchanged context lines. Do not flag style or best-practice issues.
Focus on genuine vulnerabilities only.

Respond with raw JSON only (no markdown fences, no preamble):
{
  "hasIssues": boolean,
  "severity": "NONE" | "LOW" | "MEDIUM" | "HIGH" | "CRITICAL",
  "issues": [
    {
      "line": "the specific changed line with the issue (max 120 chars)",
      "type": "short issue category e.g. SQL Injection",
      "description": "clear explanation of the security risk",
      "recommendation": "concrete fix or mitigation"
    }
  ],
  "summary": "1-2 sentence overall assessment",
  "safeToCommit": boolean
}

If there are no issues: hasIssues: false, severity: "NONE", issues: [], safeToCommit: true.`;
}

// ─── Claude API ───────────────────────────────────────────────────────────────

/**
 * Send a diff to Claude and get back a structured security review.
 * @param {string} filePath
 * @param {string} language
 * @param {string} diff
 * @returns {Promise<object>}
 */
async function reviewWithClaude(filePath, language, diff) {
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) {
    console.error("[reviewer] ANTHROPIC_API_KEY is not set.");
    process.exit(1);
  }

  const response = await fetch(CONFIG.apiUrl, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-api-key": apiKey,
      "anthropic-version": "2023-06-01",
    },
    body: JSON.stringify({
      model: CONFIG.model,
      max_tokens: CONFIG.maxTokens,
      messages: [
        { role: "user", content: buildPrompt(filePath, language, diff) },
      ],
    }),
  });

  if (!response.ok) {
    const errText = await response.text();
    throw new Error(`API error ${response.status}: ${errText}`);
  }

  const data = await response.json();

  // Collect all text blocks from the response
  const rawText = data.content
    .filter((block) => block.type === "text")
    .map((block) => block.text)
    .join("");

  // Strip markdown fences if the model wrapped the JSON
  const cleaned = rawText.replace(/```json|```/g, "").trim();

  return JSON.parse(cleaned);
}

// ─── Severity Helpers ─────────────────────────────────────────────────────────

const SEVERITY_ORDER = { NONE: 0, LOW: 1, MEDIUM: 2, HIGH: 3, CRITICAL: 4 };

function isHigherSeverity(a, b) {
  return (SEVERITY_ORDER[a] || 0) > (SEVERITY_ORDER[b] || 0);
}

function meetsThreshold(severity, threshold) {
  return (SEVERITY_ORDER[severity] || 0) >= (SEVERITY_ORDER[threshold] || 0);
}

// ─── Terminal Output ──────────────────────────────────────────────────────────

const C = {
  reset:   "\x1b[0m",
  bold:    "\x1b[1m",
  red:     "\x1b[31m",
  green:   "\x1b[32m",
  yellow:  "\x1b[33m",
  cyan:    "\x1b[36m",
  gray:    "\x1b[90m",
  magenta: "\x1b[35m",
};

function paint(text, ...codes) {
  return codes.map((k) => C[k] || "").join("") + text + C.reset;
}

function severityTag(severity) {
  switch (severity) {
    case "CRITICAL": return paint(severity, "bold", "red");
    case "HIGH":     return paint(severity, "red");
    case "MEDIUM":   return paint(severity, "yellow");
    case "LOW":      return paint(severity, "cyan");
    default:         return paint(severity, "green");
  }
}

function printFileResult(filePath, language, result) {
  const line = paint("─".repeat(64), "gray");
  console.log("\n" + line);
  console.log(paint("📄 " + filePath, "bold") + paint(` [${language}]`, "gray"));
  console.log(
    "   Severity    : " + severityTag(result.severity) +
    "   Safe to commit: " +
    (result.safeToCommit ? paint("✓ YES", "green") : paint("✗ NO", "red"))
  );
  console.log(paint("   " + result.summary, "gray"));

  if (result.issues && result.issues.length > 0) {
    console.log("");
    for (const issue of result.issues) {
      console.log("   " + paint("⚠  " + issue.type, "bold", "yellow"));
      console.log(paint("   Line: ", "gray") + issue.line);
      console.log(paint("   Risk: ", "gray") + issue.description);
      console.log(paint("   Fix:  ", "gray") + paint(issue.recommendation, "cyan"));
      console.log("");
    }
  }
}

function printFinalVerdict(worstSeverity, blockCommit, totalIssues, fileCount) {
  const line = paint("═".repeat(64), "gray");
  console.log("\n" + line);
  console.log(paint("  Files reviewed : ", "gray") + fileCount);
  console.log(paint("  Issues found   : ", "gray") + (totalIssues > 0 ? paint(totalIssues, "yellow") : paint(totalIssues, "green")));
  console.log(paint("  Worst severity : ", "gray") + severityTag(worstSeverity));

  if (blockCommit) {
    console.log(paint(`\n  ✗  COMMIT BLOCKED — fix ${worstSeverity} issue(s) above.\n`, "bold", "red"));
    console.log(paint("  To bypass (not recommended): git commit --no-verify\n", "yellow"));
  } else {
    console.log(paint("\n  ✓  All clear — commit approved.\n", "bold", "green"));
  }
}

// ─── Main ─────────────────────────────────────────────────────────────────────

async function main() {
  const args = process.argv.slice(2);

  // --help
  if (args.includes("--help") || args.includes("-h")) {
    console.log(`
Usage:
  node reviewer.js                    Review staged git diff
  node reviewer.js --diff <file>      Review a specific .diff file
  node reviewer.js --help             Show this help

Environment:
  ANTHROPIC_API_KEY                   Required — your Anthropic API key

Config (edit top of file):
  blockOnIssues                       true/false — block commit on issues
  blockSeverityThreshold              NONE | LOW | MEDIUM | HIGH | CRITICAL
`);
    process.exit(0);
  }

  // Determine diff source
  let rawDiff;
  const diffFlagIndex = args.indexOf("--diff");

  if (diffFlagIndex !== -1) {
    const diffFile = args[diffFlagIndex + 1];
    if (!diffFile) {
      console.error("[reviewer] --diff requires a file path.");
      process.exit(1);
    }
    console.log(paint(`\n🔐 Security Reviewer — reading from ${diffFile}\n`, "bold", "cyan"));
    rawDiff = getDiffFromFile(diffFile);
  } else {
    console.log(paint("\n🔐 Security Reviewer — staged changes\n", "bold", "cyan"));
    rawDiff = getStagedDiff();
  }

  if (!rawDiff.trim()) {
    console.log(paint("   No changes to review.\n", "gray"));
    process.exit(0);
  }

  // Parse into per-file chunks
  const files = parseDiffByFile(rawDiff);

  if (files.length === 0) {
    console.log(paint("   No reviewable file changes found.\n", "gray"));
    process.exit(0);
  }

  console.log(paint(`   ${files.map(f => `${f.filePath} [${f.language}]`).join("\n   ")}\n`, "gray"));

  // Review each file
  let worstSeverity = "NONE";
  let blockCommit = false;
  let totalIssues = 0;
  const allResults = [];

  for (const { filePath, language, diff } of files) {
    process.stdout.write(paint(`   Reviewing ${filePath}...`, "gray"));

    try {
      const result = await reviewWithClaude(filePath, language, diff);
      process.stdout.write(paint(" done\n", "green"));

      printFileResult(filePath, language, result);
      allResults.push({ filePath, language, result });

      totalIssues += result.issues?.length || 0;

      if (isHigherSeverity(result.severity, worstSeverity)) {
        worstSeverity = result.severity;
      }

      if (
        CONFIG.blockOnIssues &&
        !result.safeToCommit &&
        meetsThreshold(result.severity, CONFIG.blockSeverityThreshold)
      ) {
        blockCommit = true;
      }
    } catch (err) {
      process.stdout.write(paint(" failed\n", "red"));
      console.error(paint(`   Error: ${err.message}`, "red"));
      // Fail open — don't block commits due to API/network errors
    }
  }

  // Save results to disk
  fs.writeFileSync(
    CONFIG.outputFile,
    JSON.stringify({ timestamp: new Date().toISOString(), worstSeverity, blockCommit, files: allResults }, null, 2)
  );

  printFinalVerdict(worstSeverity, blockCommit, totalIssues, files.length);

  process.exit(blockCommit ? 1 : 0);
}

main().catch((err) => {
  console.error(paint("\n[reviewer] Fatal: " + err.message, "red"));
  process.exit(0); // Fail open on unexpected errors
});
