// Leitura da foto do prato com o Gemini. A chave GEMINI_API_KEY fica nos "secrets" do Supabase, nunca no app.

// IDs das contas que podem usar a IA (a cota grátis é uma só).
const LIBERADOS: string[] = [/* id do usuário */];

const CORS = {
  "Access-Control-Allow-Origin": "https://tauamasseroni.github.io",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const responder = (corpo: unknown, status = 200) =>
  new Response(JSON.stringify(corpo), { status, headers: { ...CORS, "Content-Type": "application/json" } });

const PEDIDO = `Esta é a foto de uma refeição, tirada por quem vai comer, para um diário alimentar no Brasil.
Liste cada alimento ou bebida que aparece, com o nome em português do Brasil e a quantidade estimada em gramas (ou ml),
e as calorias, proteína, carboidrato e gordura dessa quantidade, considerando o preparo que dá para ver (óleo, molho, fritura).
Não invente alimento que não aparece. Se não houver comida na foto, devolva uma lista vazia.`;

const numero = { type: "NUMBER" };
const ESQUEMA = {
  type: "ARRAY",
  items: {
    type: "OBJECT",
    properties: { nome: { type: "STRING" }, gramas: numero, kcal: numero, p: numero, c: numero, g: numero },
    required: ["nome", "gramas", "kcal", "p", "c", "g"],
  },
};
// o primeiro é o fixado; os outros entram se ele sair do ar ou estiver sobrecarregado (o último é o mais leve)
const MODELOS = ["gemini-3.8-flash", "gemini-flash-latest", "gemini-flash-lite-latest"];

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return responder({ erro: "metodo" }, 405);

  // só conta liberada, conferida no próprio servidor de login
  const quem = await fetch(`${Deno.env.get("SUPABASE_URL")}/auth/v1/user`, {
    headers: { apikey: Deno.env.get("SUPABASE_ANON_KEY")!, Authorization: req.headers.get("Authorization") ?? "" },
  });
  if (!quem.ok) return responder({ erro: "sem_login" }, 401);
  if (!LIBERADOS.includes((await quem.json()).id)) return responder({ erro: "nao_liberado" }, 403);

  const chave = Deno.env.get("GEMINI_API_KEY");
  if (!chave) return responder({ erro: "sem_chave" }, 503);

  const { imagem } = await req.json().catch(() => ({}));
  if (typeof imagem !== "string" || !imagem || imagem.length > 2_000_000) return responder({ erro: "pedido" }, 400);

  const corpo = JSON.stringify({
    contents: [{ parts: [{ text: PEDIDO }, { inline_data: { mime_type: "image/jpeg", data: imagem } }] }],
    generationConfig: { responseMimeType: "application/json", responseSchema: ESQUEMA },
  });

  let status = 0;
  for (const modelo of MODELOS) {
    try {
      const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${modelo}:generateContent`, {
        method: "POST",
        headers: { "x-goog-api-key": chave, "Content-Type": "application/json" },
        body: corpo,
        signal: AbortSignal.timeout(30_000),
      });
      status = r.status;
      if (!r.ok) {
        console.error(modelo, status, (await r.text()).slice(0, 500));
        if (status === 404 || status === 429 || status >= 500) continue;
        break;
      }
      const j = await r.json();
      const texto = (j.candidates?.[0]?.content?.parts ?? []).map((p: { text?: string }) => p.text ?? "").join("");
      const lista = JSON.parse(texto);
      if (!Array.isArray(lista)) throw new Error("formato");
      const n = (v: unknown) => Math.max(0, Math.round(Number(v) * 10) / 10 || 0);
      return responder({
        itens: lista.slice(0, 20).map((x) => ({
          nome: String(x?.nome ?? "Alimento").slice(0, 50),
          gramas: n(x?.gramas), kcal: n(x?.kcal), p: n(x?.p), c: n(x?.c), g: n(x?.g),
        })),
      });
    } catch (e) {
      console.error(modelo, e);
    }
  }
  if (status === 429) return responder({ erro: "limite" }, 429);
  if (status === 400 || status === 401 || status === 403) return responder({ erro: "chave_ruim" }, 502);
  return responder({ erro: "ia" }, 502);
});
