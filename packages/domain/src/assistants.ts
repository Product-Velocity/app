// AI assistants that can connect to /mcp (docs/27-AI-ASSISTANTS-AND-MEMORY.md). The server is one and the same for all of them: the same tools,
// prompts, rules and role checks. This file only knows the small differences between clients: how to recognise them, what they can and cannot
// do with MCP, and how a person connects them. Pure: no database, no tool code.

export type Assistant = "claude" | "chatgpt" | "gemini" | "other";
export const ASSISTANT_IDS: readonly Assistant[] = ["claude", "chatgpt", "gemini", "other"];

export type AssistantInfo = {
  id: Assistant;
  /** The product name as people say it. */
  label: string;
  /** Can the client start MCP prompts (slash commands)? When it cannot, `get_playbook` gives the same text as a tool call. */
  prompts: boolean;
  /** Needs the plain `search` and `fetch` tools (ChatGPT deep research and company knowledge only use those two). */
  searchFetch: boolean;
  /** Accepts only a small subset of JSON Schema in tool definitions, so the schemas are simplified for it. */
  simpleSchemas: boolean;
};

export const ASSISTANT_INFO: Readonly<Record<Assistant, AssistantInfo>> = {
  claude: { id: "claude", label: "Claude", prompts: true, searchFetch: false, simpleSchemas: false },
  chatgpt: { id: "chatgpt", label: "ChatGPT", prompts: false, searchFetch: true, simpleSchemas: false },
  gemini: { id: "gemini", label: "Gemini", prompts: true, searchFetch: false, simpleSchemas: true },
  other: { id: "other", label: "your AI assistant", prompts: false, searchFetch: false, simpleSchemas: false },
};

/**
 * Which assistant a client is, from the name it registered with at the OAuth server ("Claude", "Claude Code (product-velocity)", "ChatGPT",
 * "Gemini CLI MCP Client") or from its User-Agent. The first name that says something wins. This is a label for the person and a hint for
 * how to present tools, never a permission: every client gets the same role checks. The SQL function `assistant_of` mirrors these patterns
 * (a test keeps them in step).
 */
export function detectAssistant(...names: (string | null | undefined)[]): Assistant {
  for (const raw of names) {
    const n = (raw ?? "").toLowerCase();
    if (!n) continue;
    if (/claude|anthropic/.test(n)) return "claude";
    if (/chatgpt|openai|gpt/.test(n)) return "chatgpt";
    if (/gemini|google/.test(n)) return "gemini";
  }
  return "other";
}

export const assistantLabel = (a: Assistant): string => ASSISTANT_INFO[a].label;

/** Where Product Velocity is listed in Claude's connector directory (Ashu, 2026-11-18). */
export const CLAUDE_DIRECTORY_URL = "https://claude.ai/directory/connectors/product-velocity";

export type SetupGuide = { assistant: Assistant; title: string; steps: string[]; snippet?: { label: string; code: string }; note?: string };

/** How a person connects each assistant. `url` is this deployment's connector address. Menu names move between releases, so each guide says what to look for. */
export function setupGuides(url: string): SetupGuide[] {
  return [
    {
      assistant: "claude",
      title: "Claude (claude.ai, desktop app, Claude Code)",
      steps: [
        `claude.ai or the desktop app: browse for Product Velocity in the Claude connector directory, or open ${CLAUDE_DIRECTORY_URL}, and choose Connect. If you do not see it, open Settings, then Connectors, choose Add custom connector, paste the connector URL and name it Product Velocity.`,
        "Connect, sign in if asked, choose one or several workspaces and approve on the consent screen.",
        "Claude Code: run the command below, then run /mcp in Claude Code, choose product-velocity and authenticate.",
      ],
      snippet: { label: "Claude Code", code: `claude mcp add --transport http product-velocity ${url}` },
    },
    {
      assistant: "chatgpt",
      title: "ChatGPT",
      steps: [
        "In ChatGPT open Settings, then Apps and Connectors, then Advanced settings, and turn on Developer mode. On Business, Enterprise and Edu plans a ChatGPT workspace admin has to allow custom connectors first.",
        "Back under Connectors choose Create, name it Product Velocity, paste the connector URL as the MCP server URL and choose OAuth as the authentication.",
        "Connect, sign in to Product Velocity, choose one or several workspaces and approve on the consent screen.",
        "In a new chat, add the Product Velocity connector from the + menu (Developer mode). ChatGPT asks you to confirm each tool call that changes something.",
      ],
      note: "ChatGPT cannot start prompts, so say \"use the pv-prd playbook\" or simply describe what you want; the assistant reads the same instructions through the get_playbook tool. Deep research and company knowledge use the search and fetch tools, which are read-only.",
    },
    {
      assistant: "gemini",
      title: "Gemini (Gemini app, Antigravity, Gemini Code Assist, Gemini CLI)",
      steps: [
        "Direct connection (Recommended): In the Gemini app (Connected Apps, or gemini.google.com/devmode while in preview) or in Antigravity / Gemini Code Assist under Settings → Connectors / MCP Servers, add the connector URL below.",
        "Sign in and approve: In the browser window that opens, sign in to Product Velocity, choose one or several workspaces, and approve the connection.",
        "Developer / CLI alternative: In Gemini CLI, run the command below, then run /mcp auth product-velocity.",
        "Skills and prompts: Use skills like /pv-prd and /pv-discovery or prompts (pv-prd, pv-discovery, pv-company and the other pv- skills) by typing / or asking in natural language.",
      ],
      snippet: {
        label: "Gemini Connector URL (Direct) & CLI setup",
        code: `${url}\n\n# in settings.json (Antigravity / Gemini Code Assist):\n{\n  "mcpServers": {\n    "product-velocity": { "httpUrl": "${url}" }\n  }\n}\n\n# or in Gemini CLI:\ngemini mcp add --transport http product-velocity ${url}`,
      },
      note: "Connect directly with the remote URL above in Antigravity or any MCP-enabled Gemini client. Tool definitions are simplified for Gemini; Product Velocity validates every value strictly on the server.",
    },
  ];
}

/** Added to the always-on instructions: how a client reaches the flows. A client that cannot start MCP prompts (ChatGPT) gets the same text through get_playbook. */
export function playbookInstructions(clientStartsPrompts: boolean): string {
  const skills = " The pv- prompts are skills the person starts as pv-<skill> [initiative] [their words] [--draft] (for example pv-premortem R-12); pv-help lists them. Each reads the company profile and the workspace, asks once, and saves a document as an AI draft.";
  return clientStartsPrompts
    ? "The prompts pv-prd, pv-discovery and pv-company start the PRD, discovery and company-profile flows; the other pv- skills are building blocks they can run. The older names write_prd, write_discovery and research_company still work." + skills
    : "This client cannot start prompts: when the person asks for one of the flows pv-prd, pv-discovery or pv-company (or by their older names write_prd, write_discovery or research_company), or types a command that starts with pv- (for example pv-premortem R-12 --draft), call get_playbook with its name (the pv- skill name without anything after it) and the rest of what they typed as input, and follow the text it returns." + skills;
}
