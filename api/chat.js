// Vercel serverless endpoint. Keep HF_TOKEN in server-side environment variables only.
const ALLOWED_LANGUAGES = new Set(["auto","ar","en","fr","es","de","tr","it","pt","ru","zh","ja"]);
export default async function handler(req, res) {
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ error: "الطريقة غير مدعومة." });
  }
  const token = process.env.HF_TOKEN;
  const model = process.env.HF_MODEL;
  if (!token || !model) return res.status(503).json({ error: "الخادم لم يُجهّز بعد. يلزم إعداد HF_TOKEN وHF_MODEL." });

  const body = req.body || {};
  const messages = body.messages;
  const language = ALLOWED_LANGUAGES.has(body.language) ? body.language : "auto";
  if (!Array.isArray(messages) || messages.length === 0 || messages.length > 12) {
    return res.status(400).json({ error: "صيغة المحادثة غير صحيحة." });
  }
  const clean = messages.map(m => {
    if (!m || !["user", "assistant"].includes(m.role) || typeof m.content !== "string" || !m.content.trim() || m.content.length > 4000) return null;
    return { role: m.role, content: m.content };
  });
  if (clean.some(x => !x)) return res.status(400).json({ error: "رسالة غير صالحة أو طويلة جداً." });
  if (clean[clean.length - 1].role !== "user") return res.status(400).json({ error: "يجب أن تنتهي المحادثة برسالة من المستخدم." });

  const languageRule = language === "auto"
    ? "Detect the language of the user's latest message and reply naturally in that same language. If it is clearly a dialect, you may match it when appropriate."
    : `Reply in this language: ${({ar:"Arabic",en:"English",fr:"French",es:"Spanish",de:"German",tr:"Turkish",it:"Italian",pt:"Portuguese",ru:"Russian",zh:"Chinese",ja:"Japanese"})[language]}.`;
  const systemPrompt = [
    "You are MHDGO AI, a helpful, honest, clear, and respectful general-purpose assistant.",
    languageRule,
    "Follow the user's requested level of detail. Do not claim to have performed actions you did not perform.",
    "If you are uncertain, say so. Do not invent sources, facts, or capabilities."
  ].join(" ");

  try {
    const upstream = await fetch("https://router.huggingface.co/v1/chat/completions", {
      method: "POST",
      headers: { "Authorization": `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        model,
        messages: [{ role: "system", content: systemPrompt }, ...clean],
        max_tokens: 900,
        stream: false
      })
    });
    const data = await upstream.json().catch(() => ({}));
    if (!upstream.ok) {
      console.error("Model provider error:", upstream.status, data);
      return res.status(502).json({ error: "مزود الذكاء الاصطناعي لم يُكمل الطلب. قد يكون النموذج غير متاح أو الحصة انتهت." });
    }
    const reply = data.choices?.[0]?.message?.content;
    if (typeof reply !== "string" || !reply.trim()) return res.status(502).json({ error: "وصل رد غير متوقع من النموذج." });
    return res.status(200).json({ reply });
  } catch (error) {
    console.error("Chat endpoint error:", error);
    return res.status(500).json({ error: "حدث خطأ داخلي في الخادم." });
  }
}
