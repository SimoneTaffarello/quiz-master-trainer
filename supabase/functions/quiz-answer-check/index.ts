// ============================================================
// Supabase Edge Function: quiz-answer-check  (Quiz Master Trainer v1.7.0)
// Quiz a voce, risposta "a parole": riceve il TESTO trascritto dal telefono
// e chiede a Gemini quale delle risposte corrisponde per senso.
// Usata SOLO quando il confronto locale nel telefono non è sicuro.
//
// Secrets (gli stessi di quiz-voice-eval, nessuna nuova chiave):
//   QUIZ_GEMINI_API_KEY  chiave gratuita del quiz (NON GEMINI_API_KEY, che è la chiave di NW Style nello stesso progetto)
//   QUIZ_GEMINI_MODEL    facoltativo: modelli separati da virgola, provati in ordine se il precedente è sovraccarico
// Pubblicata con verify_jwt = false: la chiave publishable dell'app non è un JWT; il token di sessione si verifica qui.
//
// Richiesta: POST JSON { token, question_id, transcript, mode: "lettura" | "parole" }
// Risposta:  { choice, correct, correct_choice, comment, used_today, daily_limit }
//            choice = numero della risposta riconosciuta (1..n) nell'ordine del database, 0 se nessuna
// ============================================================
import { createClient } from "npm:@supabase/supabase-js@2.45.4";

const CORS = {
  "Access-Control-Allow-Origin": "https://simonetaffarello.github.io",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
// nell'app "answer" è l'indice dell'opzione giusta a partire da 0 (come in quiz-voice-eval)
const ANSWER_BASE = 0;
const MODELS = (Deno.env.get("QUIZ_GEMINI_MODEL") || "gemini-3.6-flash,gemini-3.8-flash,gemini-3.1-flash-lite")
  .split(",").map((m) => m.trim()).filter(Boolean);
const BUDGET_MS = 20_000;     // il telefono aspetta: meglio un errore rapido e il ripiego locale
const MODEL_WAIT_MS = 10_000; // attesa massima per modello

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ error: "metodo_non_valido" }, 405);
  const t0 = Date.now();
  const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);

  try {
    const { token, question_id, transcript, mode } = await req.json();
    if (!/^[0-9a-f-]{36}$/i.test(String(token ?? ""))) return json({ error: "sessione_non_valida" }, 401);
    const said = String(transcript ?? "").trim().slice(0, 1000);
    const questionId = String(question_id ?? "").slice(0, 60);
    if (!questionId || said.length < 2) return json({ error: "dati_non_validi" }, 400);

    const { data: userId, error: uErr } = await db.rpc("quiz__user_from_token", { p_token: token });
    if (uErr || !userId) return json({ error: "sessione_non_valida" }, 401);
    const { data: u } = await db.from("quiz_users").select("must_change").eq("id", userId).single();
    if (u?.must_change) return json({ error: "cambia_pin_prima" }, 403);

    // Limite giornaliero (ora italiana)
    const { data: cfg } = await db.from("quiz_config").select("value").eq("key", "answer_check_daily_limit").maybeSingle();
    const limit = Number(cfg?.value ?? 300) || 300;
    const fmt = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Rome" });
    const today = fmt.format(new Date());
    const { data: recent } = await db.from("quiz_answer_checks").select("created_at")
      .eq("user_id", userId).gte("created_at", new Date(Date.now() - 36 * 3600e3).toISOString());
    const usedToday = (recent ?? []).filter((r) => fmt.format(new Date(r.created_at)) === today).length;
    if (usedToday >= limit) return json({ error: "limite_giornaliero", used_today: usedToday, daily_limit: limit }, 429);

    const { data: q } = await db.from("quiz_questions")
      .select("question, options, answer").eq("id", questionId).maybeSingle();
    if (!q || !Array.isArray(q.options)) return json({ error: "domanda_non_trovata" }, 404);
    const correctChoice = Number(q.answer ?? ANSWER_BASE) - ANSWER_BASE + 1; // 1..n

    const opts = q.options.map((o: string, i: number) => `${i + 1}) ${o}`).join("\n");
    const prompt = `Quiz di didattica del Nordic Walking. Un corsista ha risposto A VOCE (testo trascritto automaticamente, può contenere errori di trascrizione).
${mode === "lettura" ? "Il corsista ha provato a LEGGERE una delle risposte." : "Il corsista ha espresso la risposta CON PAROLE SUE."}

DOMANDA: ${q.question}
RISPOSTE POSSIBILI:
${opts}

FRASE DEL CORSISTA: "${said}"

Indica quale risposta corrisponde PER SENSO alla frase del corsista (numero da 1 a ${q.options.length}), oppure 0 se non corrisponde chiaramente a nessuna o è ambigua tra più risposte.
Attenzione alle negazioni: una frase senza "non" non corrisponde a una risposta che dice il contrario.
Non giudicare se è la risposta giusta: dimmi solo quale ha scelto.
In "commento" scrivi UNA frase breve (max 20 parole), in italiano con il "tu", su come si è espresso: chiarezza, termini tecnici usati o mancanti. Se choice è 0, spiega brevemente cosa non era chiaro.`;

    const apiKey = Deno.env.get("QUIZ_GEMINI_API_KEY");
    if (!apiKey) { console.error("QUIZ_GEMINI_API_KEY mancante"); return json({ error: "verifica_non_riuscita" }, 500); }
    const schema = { type: "OBJECT", properties: {
      choice: { type: "INTEGER" }, sicurezza: { type: "NUMBER" }, commento: { type: "STRING" } },
      required: ["choice", "commento"] };
    // Modelli in ordine: se uno è sovraccarico (429/5xx) o lento si passa al successivo.
    let r: { choice?: number; commento?: string } | null = null, busy = false;
    for (const model of MODELS) {
      const left = BUDGET_MS - (Date.now() - t0);
      if (left < 3_000) break;
      let thinking = true; // thinking basso = risposta più rapida; se il modello non lo accetta si riprova senza
      for (let attempt = 0; attempt < 2; attempt++) {
        let gRes: Response;
        try {
          gRes = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
            method: "POST",
            signal: AbortSignal.timeout(Math.min(BUDGET_MS - (Date.now() - t0), MODEL_WAIT_MS)),
            headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
            body: JSON.stringify({
              contents: [{ role: "user", parts: [{ text: prompt }] }],
              generationConfig: { temperature: 0, responseMimeType: "application/json", responseSchema: schema,
                ...(thinking ? { thinkingConfig: { thinkingLevel: "low" } } : {}) },
            }),
          });
        } catch (e) { console.error("Gemini", model, "timeout/rete", String(e)); busy = true; break; }
        if (gRes.ok) {
          const g = await gRes.json();
          const text = g?.candidates?.[0]?.content?.parts?.map((p: { text?: string; thought?: boolean }) => p.thought ? "" : p.text ?? "").join("") ?? "";
          try { r = JSON.parse(text); } catch { console.error("Gemini", model, "JSON non valido", text.slice(0, 300)); }
          break;
        }
        const body = (await gRes.text()).slice(0, 500);
        console.error("Gemini", model, gRes.status, body);
        if (gRes.status === 400 && thinking && /thinking/i.test(body)) { thinking = false; continue; }
        if (gRes.status === 429 || gRes.status >= 500) busy = true;
        break;
      }
      if (r) break;
      if (!busy) break; // errore non temporaneo: inutile provare altri modelli
    }
    if (!r) return json({ error: busy ? "quota_gemini_esaurita" : "verifica_non_riuscita" }, busy ? 503 : 502);

    let choice = Math.round(Number(r.choice) || 0);
    if (choice < 0 || choice > q.options.length) choice = 0;
    const correct = choice > 0 && choice === correctChoice;

    await db.from("quiz_answer_checks").insert({ user_id: userId, question_id: questionId, choice, correct });

    return json({ choice, correct, correct_choice: correctChoice, comment: String(r.commento ?? "").slice(0, 300),
      used_today: usedToday + 1, daily_limit: limit });
  } catch (e) {
    console.error(e);
    return json({ error: "errore_interno" }, 500);
  }
});
