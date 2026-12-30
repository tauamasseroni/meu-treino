// Leitura das fotos de evolução. A chave ANTHROPIC_API_KEY fica nos "secrets" do Supabase, nunca no app.
import Anthropic from "npm:@anthropic-ai/sdk";

// IDs das contas que podem usar a IA (cada leitura custa dinheiro na conta da Anthropic).
const LIBERADOS: string[] = [/* id do usuário */];

const CORS = {
  "Access-Control-Allow-Origin": "https://tauamasseroni.github.io",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const responder = (corpo: unknown, status = 200) =>
  new Response(JSON.stringify(corpo), { status, headers: { ...CORS, "Content-Type": "application/json" } });

const INSTRUCAO = `Você comenta fotos de evolução física dentro de um app de treino, para a própria pessoa da foto.
Responda em português do Brasil, em texto simples (sem markdown), curto, direto e respeitoso, com estes blocos:
"O que dá para notar:" mudanças visíveis de postura, volume e definição por região (ou, com uma foto só, o ponto de partida).
"Para o próximo mês:" até 3 sugestões práticas de treino e hábito.
"Para comparar melhor:" diferenças de luz, distância, pose ou roupa que atrapalhem a comparação.
Não dê percentual de gordura nem peso, não faça diagnóstico nem comentário sobre saúde ou aparência do rosto, e não invente mudança que não dá para ver.
Se a pessoa parecer menor de idade, se houver nudez, ou se não for uma foto de evolução física, apenas diga que não pode analisar essa foto.`;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return responder({ erro: "metodo" }, 405);

  // só conta liberada, conferida no próprio servidor de login
  const quem = await fetch(`${Deno.env.get("SUPABASE_URL")}/auth/v1/user`, {
    headers: { apikey: Deno.env.get("SUPABASE_ANON_KEY")!, Authorization: req.headers.get("Authorization") ?? "" },
  });
  if (!quem.ok) return responder({ erro: "sem_login" }, 401);
  if (!LIBERADOS.includes((await quem.json()).id)) return responder({ erro: "nao_liberado" }, 403);

  const chave = Deno.env.get("ANTHROPIC_API_KEY");
  if (!chave) return responder({ erro: "sem_chave" }, 503);

  const { imagens } = await req.json().catch(() => ({}));
  if (!Array.isArray(imagens) || imagens.length < 1 || imagens.length > 2 ||
      !imagens.every((i) => typeof i?.dados === "string" && i.dados.length < 2_000_000)) {
    return responder({ erro: "pedido" }, 400);
  }

  const conteudo: Anthropic.Beta.BetaContentBlockParam[] = [];
  for (const i of imagens) {
    conteudo.push({ type: "text", text: String(i.rotulo ?? "Foto").slice(0, 60) });
    conteudo.push({ type: "image", source: { type: "base64", media_type: "image/jpeg", data: i.dados } });
  }
  conteudo.push({ type: "text", text: imagens.length > 1 ? "Compare o antes e o depois." : "Comente esta foto." });

  try {
    const r = await new Anthropic({ apiKey: chave }).beta.messages.create({
      model: "claude-opus-5-6",
      max_tokens: 8000,
      output_config: { effort: "medium" },
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      system: INSTRUCAO,
      messages: [{ role: "user", content: conteudo }],
    });
    if (r.stop_reason === "refusal") return responder({ erro: "recusado" }, 422);
    const texto = r.content.flatMap((b) => (b.type === "text" ? [b.text] : [])).join("\n").trim();
    return texto ? responder({ texto: texto.slice(0, 6000) }) : responder({ erro: "vazio" }, 502);
  } catch (e) {
    const semSaldo = e instanceof Anthropic.APIError &&
      (e.status === 401 || e.status === 403 || /credit balance/i.test(e.message));
    console.error(e);
    return responder({ erro: semSaldo ? "sem_saldo" : "ia" }, 502);
  }
});
