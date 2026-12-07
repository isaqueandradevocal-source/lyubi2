const APP_ORIGIN = "https://isaqueandradevocal-source.github.io";

const corsHeaders = {
  "Access-Control-Allow-Origin": APP_ORIGIN,
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
  "Content-Type": "application/json; charset=utf-8",
  "Vary": "Origin"
};

function json(data, status = 200) {
  return new Response(JSON.stringify(data), { status, headers: corsHeaders });
}

export default {
  async fetch(request, env) {
    const origin = request.headers.get("Origin");
    if (origin && origin !== APP_ORIGIN) {
      return new Response("Origem não autorizada.", { status: 403 });
    }

    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: corsHeaders });
    }

    if (request.method === "GET") {
      return json({ status: "online", app: "LYUBI 2", assistant: "Gemini" });
    }

    if (request.method !== "POST") {
      return json({ error: "Método não permitido." }, 405);
    }

    if (!env.GEMINI_API_KEY) {
      return json({ error: "Chave da IA não configurada no Worker." }, 500);
    }

    try {
      const body = await request.json();
      const message = String(body.message || "").trim();
      if (!message) return json({ error: "Escreva uma mensagem." }, 400);
      if (message.length > 10000) return json({ error: "Mensagem muito longa." }, 400);

      const history = Array.isArray(body.history)
        ? body.history.slice(-10).map(item => ({
            role: item.role === "model" ? "model" : "user",
            parts: [{ text: String(item.text || "").slice(0, 4000) }]
          })).filter(item => item.parts[0].text)
        : [];

      const upstream = await fetch(
        "https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent",
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "x-goog-api-key": env.GEMINI_API_KEY
          },
          body: JSON.stringify({
            systemInstruction: {
              parts: [{
                text: "Você é a assistente do LYUBI 2, aplicativo de gestão consciente das 24 horas. Responda em português brasileiro. Ajude a organizar rotinas, compromissos, estudo, família, descanso e atividades espirituais. Entenda linguagem natural, identifique conflitos e proponha horários realistas. Sono, descanso, refeições e convivência familiar são tempo legítimo, nunca desperdício. Tempo sem registro é pendente, não perdido. Você pode propor mudanças, mas nunca diga que salvou ou alterou a agenda: o aplicativo só fará isso após autorização expressa do usuário. Se faltarem dados, faça perguntas objetivas."
              }]
            },
            contents: [...history, { role: "user", parts: [{ text: message }] }],
            generationConfig: { temperature: 0.7, maxOutputTokens: 1500 }
          })
        }
      );

      const result = await upstream.json();
      if (!upstream.ok) {
        console.error("Gemini API error", upstream.status, result);
        return json({ error: "O Gemini não respondeu. Verifique a chave e os limites da API." }, 502);
      }

      const reply = result.candidates?.[0]?.content?.parts
        ?.map(part => part.text || "").join("").trim();

      if (!reply) return json({ error: "A IA retornou uma resposta vazia." }, 502);
      return json({ reply });
    } catch (error) {
      console.error("Worker error", error);
      return json({ error: "Não foi possível processar a mensagem." }, 500);
    }
  }
};
