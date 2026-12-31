// Onexal Ai v2 — Multi-Provider Serverless Chat Engine with Automatic Failover
// Supports: Google Gemini, Groq, OpenRouter, Mistral, Cerebras, SambaNova, GitHub Models

const DEFAULT_SYSTEM =
  process.env.SYSTEM_PROMPT ||
  "You are Onexal Ai, a sharp, creative, and helpful AI assistant. Give clear, well-structured answers using clean Markdown formatting.";

const MODEL_REGISTRY = {
  // Google AI Studio (Free — 1M Context + Vision)
  "gemini-3.8-flash": { provider: "gemini", apiModel: "gemini-3.8-flash", label: "Gemini 3.8 Flash · 1M" },
  "gemini-3.6-flash": { provider: "gemini", apiModel: "gemini-3.6-flash", label: "Gemini 3.6 Flash · 1M" },
  "gemini-3.5-flash-lite": { provider: "gemini", apiModel: "gemini-3.5-flash-lite", label: "Gemini 3.5 Flash-Lite" },

  // Groq (Free — Ultra-Fast LPU)
  "groq-gpt-oss-120b": { provider: "groq", apiModel: "openai/gpt-oss-120b", label: "Groq GPT-OSS 120B" },
  "groq-gpt-oss-20b": { provider: "groq", apiModel: "openai/gpt-oss-20b", label: "Groq GPT-OSS 20B" },
  "groq-llama-3.3-70b": { provider: "groq", apiModel: "llama-3.3-70b-versatile", label: "Groq Llama 3.3 70B" },

  // Mistral AI (Free Tier — Great for writing & coding)
  "mistral-small": { provider: "mistral", apiModel: "mistral-small-latest", label: "Mistral Small" },
  "mistral-codestral": { provider: "mistral", apiModel: "codestral-latest", label: "Mistral Codestral" },

  // Cerebras (Free — Extreme speed, up to 1M tokens/day)
  "cerebras-gpt-oss-120b": { provider: "cerebras", apiModel: "gpt-oss-120b", label: "Cerebras GPT-OSS 120B" },
  "cerebras-llama-3.3-70b": { provider: "cerebras", apiModel: "llama-3.3-70b", label: "Cerebras Llama 3.3 70B" },

  // SambaNova (Free — High-speed open weights)
  "sambanova-llama-3.3-70b": { provider: "sambanova", apiModel: "Meta-Llama-3.3-70B-Instruct", label: "SambaNova Llama 3.3 70B" },

  // GitHub Models (Free with GitHub Personal Access Token)
  "github-gpt-4o-mini": { provider: "github", apiModel: "gpt-4o-mini", label: "GitHub GPT-4o Mini" },

  // OpenRouter (Free Auto-Router across 20+ free open models)
  "openrouter-free": { provider: "openrouter", apiModel: "openrouter/free", label: "OpenRouter Auto-Free" }
};

const OPENAI_ENDPOINTS = {
  groq: "https://api.groq.com/openai/v1/chat/completions",
  mistral: "https://api.mistral.ai/v1/chat/completions",
  cerebras: "https://api.cerebras.ai/v1/chat/completions",
  sambanova: "https://api.sambanova.ai/v1/chat/completions",
  github: "https://models.inference.ai.azure.com/chat/completions",
  openrouter: "https://openrouter.ai/api/v1/chat/completions"
};

const ENV_KEY_MAP = {
  gemini: "GEMINI_API_KEY",
  groq: "GROQ_API_KEY",
  mistral: "MISTRAL_API_KEY",
  cerebras: "CEREBRAS_API_KEY",
  sambanova: "SAMBANOVA_API_KEY",
  github: "GITHUB_TOKEN",
  openrouter: "OPENROUTER_API_KEY"
};

function getKey(provider, clientKeys = {}) {
  const envVar = ENV_KEY_MAP[provider];
  const fromEnv = envVar ? (process.env[envVar] || "").trim() : "";
  const fromClient = (clientKeys[provider] || "").trim();
  return fromEnv || fromClient;
}

async function callGemini({ apiKey, apiModel, messages, systemPrompt, attachments }) {
  const contents = [];

  for (let i = 0; i < messages.length; i++) {
    const m = messages[i];
    const parts = [];
    if (m.content) parts.push({ text: m.content });

    if (i === messages.length - 1 && m.role === "user" && Array.isArray(attachments)) {
      for (const att of attachments) {
        if (att.type === "image" && att.base64 && att.mimeType) {
          parts.push({
            inlineData: { mimeType: att.mimeType, data: att.base64 }
          });
        } else if (att.type === "text" && att.textContent) {
          parts.push({
            text: `\n--- Attached File: ${att.name || "document.txt"} ---\n${att.textContent}\n--- End of File ---\n`
          });
        }
      }
    }

    contents.push({
      role: m.role === "assistant" ? "model" : "user",
      parts
    });
  }

  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(apiModel)}:generateContent`;
  const resp = await fetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-goog-api-key": apiKey
    },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: systemPrompt }] },
      contents,
      generationConfig: {
        temperature: 0.75,
        maxOutputTokens: 8192
      }
    })
  });

  const data = await resp.json().catch(() => ({}));
  if (!resp.ok) {
    const err = new Error(data?.error?.message || `Gemini HTTP ${resp.status}`);
    err.status = resp.status;
    throw err;
  }

  const text = (data?.candidates?.[0]?.content?.parts || [])
    .map((p) => p.text || "")
    .join("")
    .trim();

  if (!text) {
    throw new Error("Gemini returned an empty response.");
  }

  return { reply: text, usage: data?.usageMetadata || null };
}

async function callOpenAICompatible({ endpoint, apiKey, apiModel, messages, systemPrompt, attachments, extraHeaders = {} }) {
  const formatted = [{ role: "system", content: systemPrompt }];

  for (let i = 0; i < messages.length; i++) {
    const m = messages[i];
    let text = m.content || "";
    if (i === messages.length - 1 && m.role === "user" && Array.isArray(attachments)) {
      for (const att of attachments) {
        if (att.type === "text" && att.textContent) {
          text += `\n\n--- Attached File: ${att.name || "document.txt"} ---\n${att.textContent}\n--- End of File ---`;
        } else if (att.type === "image") {
          text += `\n\n[Note: User attached image "${att.name || "image"}". Switch to a Gemini model for native image vision.]`;
        }
      }
    }
    formatted.push({ role: m.role === "assistant" ? "assistant" : "user", content: text });
  }

  const resp = await fetch(endpoint, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`,
      ...extraHeaders
    },
    body: JSON.stringify({
      model: apiModel,
      messages: formatted,
      temperature: 0.75,
      max_tokens: 4096
    })
  });

  const data = await resp.json().catch(() => ({}));
  if (!resp.ok) {
    const err = new Error(data?.error?.message || data?.message || `Provider HTTP ${resp.status}`);
    err.status = resp.status;
    throw err;
  }

  const reply = data?.choices?.[0]?.message?.content?.trim();
  if (!reply) throw new Error("Provider returned an empty response.");

  return { reply, usage: data?.usage || null };
}

async function runModel(modelId, { messages, systemPrompt, attachments, clientKeys }) {
  const cfg = MODEL_REGISTRY[modelId];
  if (!cfg) throw new Error(`Unknown model: ${modelId}`);

  const apiKey = getKey(cfg.provider, clientKeys);
  if (!apiKey) {
    const err = new Error(`Missing ${ENV_KEY_MAP[cfg.provider]}. Add it in Vercel Environment Variables or Settings.`);
    err.status = 401;
    throw err;
  }

  if (cfg.provider === "gemini") {
    return callGemini({ apiKey, apiModel: cfg.apiModel, messages, systemPrompt, attachments });
  }

  const extraHeaders = cfg.provider === "openrouter"
    ? { "HTTP-Referer": "https://onexal.vercel.app", "X-Title": "Onexal Ai" }
    : {};

  return callOpenAICompatible({
    endpoint: OPENAI_ENDPOINTS[cfg.provider],
    apiKey,
    apiModel: cfg.apiModel,
    messages,
    systemPrompt,
    attachments,
    extraHeaders
  });
}

export default async function handler(req, res) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");

  if (req.method === "OPTIONS") return res.status(200).end();
  if (req.method !== "POST") return res.status(405).json({ error: "Method not allowed" });

  try {
    const {
      model = "gemini-3.8-flash",
      messages = [],
      systemPrompt = DEFAULT_SYSTEM,
      attachments = [],
      clientKeys = {},
      autoFailover = true
    } = req.body || {};

    if (!Array.isArray(messages) || messages.length === 0) {
      return res.status(400).json({ error: "Messages array is required." });
    }

    const fallbackOrder = [
      model,
      "gemini-3.8-flash",
      "gemini-3.5-flash-lite",
      "groq-gpt-oss-120b",
      "cerebras-gpt-oss-120b",
      "mistral-small",
      "github-gpt-4o-mini",
      "sambanova-llama-3.3-70b",
      "openrouter-free"
    ].filter((v, idx, arr) => arr.indexOf(v) === idx);

    const candidates = autoFailover ? fallbackOrder : [model];
    let lastError = null;

    for (let i = 0; i < candidates.length; i++) {
      const candidateId = candidates[i];
      const cfg = MODEL_REGISTRY[candidateId];
      if (!cfg) continue;

      if (i > 0 && !getKey(cfg.provider, clientKeys)) continue;

      try {
        const result = await runModel(candidateId, {
          messages,
          systemPrompt,
          attachments,
          clientKeys
        });

        return res.status(200).json({
          reply: result.reply,
          modelUsed: candidateId,
          modelLabel: cfg.label,
          failoverUsed: candidateId !== model,
          usage: result.usage
        });
      } catch (err) {
        lastError = err;
        if (!autoFailover) break;
      }
    }

    return res.status(lastError?.status || 500).json({
      error: lastError?.message || "All configured AI providers failed. Please check your API keys."
    });
  } catch (err) {
    return res.status(500).json({ error: err.message || "Unexpected server error." });
  }
}
