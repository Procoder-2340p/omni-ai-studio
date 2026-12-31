export default function handler(req, res) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET, OPTIONS");
  if (req.method === "OPTIONS") return res.status(200).end();

  return res.status(200).json({
    ok: true,
    providers: {
      gemini: Boolean((process.env.GEMINI_API_KEY || "").trim()),
      groq: Boolean((process.env.GROQ_API_KEY || "").trim()),
      openrouter: Boolean((process.env.OPENROUTER_API_KEY || "").trim()),
      mistral: Boolean((process.env.MISTRAL_API_KEY || "").trim()),
      cerebras: Boolean((process.env.CEREBRAS_API_KEY || "").trim()),
      sambanova: Boolean((process.env.SAMBANOVA_API_KEY || "").trim()),
      github: Boolean((process.env.GITHUB_TOKEN || "").trim()),
      cloudflare: Boolean(
        (process.env.CLOUDFLARE_ACCOUNT_ID || "").trim() &&
        (process.env.CLOUDFLARE_API_TOKEN || "").trim()
      )
    }
  });
}
