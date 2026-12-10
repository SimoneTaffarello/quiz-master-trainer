// ============================================================
// Supabase Edge Function: quiz-voice-eval  (Quiz Master Trainer v1.6.0)
// Riceve l'audio di una spiegazione, lo fa valutare a Gemini (piano gratuito)
// e salva il risultato in quiz_voice_evals + quiz_feedback (storico esistente).
//
// Secrets richiesti (Supabase > Edge Functions > Secrets):
//   QUIZ_GEMINI_API_KEY  chiave gratuita da Google AI Studio (account personale)
//                        (nome diverso da GEMINI_API_KEY, che è la chiave di NW Style nello stesso progetto)
//   QUIZ_GEMINI_MODEL    facoltativo: uno o più modelli separati da virgola, provati in ordine se il precedente
//                        è sovraccarico. Default "gemini-3.6-flash,gemini-3.8-flash,gemini-3.1-flash-lite".
// SUPABASE_URL e SUPABASE_SERVICE_ROLE_KEY sono già disponibili di default.
//
// Richiesta: POST multipart/form-data
//   token        uuid di sessione (lo stesso usato dalle RPC quiz_*)
//   kind         "breve" | "completa"
//   question_id  id domanda (facoltativo se c'è topic+task)
//   topic        argomento (facoltativo)
//   task         consegna libera (facoltativo, max 2000 caratteri)
//   points       punti chiave di riferimento (facoltativo, max 4000 caratteri; usati se manca question_id)
//   duration     durata in secondi (dichiarata dal client)
//   audio        file audio (audio/mp4, audio/aac, audio/wav, audio/ogg, audio/mpeg)
// ============================================================
import { createClient } from "npm:@supabase/supabase-js@2.45.4";
import { encodeBase64 } from "jsr:@std/encoding@1/base64";

const CORS = {
  "Access-Control-Allow-Origin": "https://simonetaffarello.github.io",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const MAX_BYTES = 12 * 1024 * 1024;           // 12 MB
const MAX_SEC = { breve: 75, completa: 320 }; // margine sui 60 s / 300 s
const ALLOWED = ["audio/mp4", "audio/aac", "audio/wav", "audio/x-wav", "audio/ogg", "audio/mpeg", "audio/webm"];
// 3.6 prima: a dicembre 2026 il 3.8 nel piano gratuito era spesso sovraccarico o bloccato.
const MODELS = (Deno.env.get("QUIZ_GEMINI_MODEL") || "gemini-3.6-flash,gemini-3.8-flash,gemini-3.1-flash-lite")
  .split(",").map((m) => m.trim()).filter(Boolean);
const BUDGET_MS = 135_000; // la funzione viene chiusa a 150 s: si risponde prima con un errore chiaro
const MODEL_WAIT_MS = { breve: 40_000, completa: 70_000 }; // attesa massima per modello prima di passare al successivo

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ error: "metodo_non_valido" }, 405);

  const t0 = Date.now();
  const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);

  try {
    const form = await req.formData();
    const token = String(form.get("token") ?? "");
    const kind = String(form.get("kind") ?? "");
    const questionId = String(form.get("question_id") ?? "").slice(0, 60) || null;
    let topic = String(form.get("topic") ?? "").slice(0, 60);
    let task = String(form.get("task") ?? "").slice(0, 2000);
    const points = String(form.get("points") ?? "").slice(0, 4000);
    const duration = Math.round(Number(form.get("duration") ?? 0));
    const audio = form.get("audio");

    if (!/^[0-9a-f-]{36}$/i.test(token)) return json({ error: "sessione_non_valida" }, 401);
    if (kind !== "breve" && kind !== "completa") return json({ error: "dati_non_validi" }, 400);
    if (!(audio instanceof File) || audio.size === 0) return json({ error: "audio_mancante" }, 400);
    if (audio.size > MAX_BYTES) return json({ error: "audio_troppo_grande" }, 413);
    const mime = (audio.type || "").split(";")[0].toLowerCase();
    if (!ALLOWED.includes(mime)) return json({ error: "formato_audio_non_supportato" }, 415);
    if (duration > MAX_SEC[kind]) return json({ error: "audio_troppo_lungo" }, 400);

    // 1) Utente dalla sessione (stessa funzione delle RPC)
    const { data: userId, error: uErr } = await db.rpc("quiz__user_from_token", { p_token: token });
    if (uErr || !userId) return json({ error: "sessione_non_valida" }, 401);
    const { data: u } = await db.from("quiz_users").select("must_change").eq("id", userId).single();
    if (u?.must_change) return json({ error: "cambia_pin_prima" }, 403);

    // 2) Limite giornaliero (ora italiana)
    const { data: cfg } = await db.from("quiz_config").select("value").eq("key", "voice_eval_daily_limit").maybeSingle();
    const limit = Number(cfg?.value ?? 10) || 10;
    const romeDay = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Rome" }).format(new Date());
    const { data: todays } = await db.from("quiz_voice_evals").select("created_at")
      .eq("user_id", userId).gte("created_at", new Date(Date.now() - 36 * 3600e3).toISOString());
    const usedToday = (todays ?? []).filter((r) =>
      new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Rome" }).format(new Date(r.created_at)) === romeDay).length;
    if (usedToday >= limit) return json({ error: "limite_giornaliero", used_today: usedToday, daily_limit: limit }, 429);

    // 3) Domanda e punti chiave
    let keyPoints = "";
    if (questionId) {
      const { data: q } = await db.from("quiz_questions")
        .select("topic, question, options, answer, explanation").eq("id", questionId).maybeSingle();
      if (q) {
        topic = topic || q.topic || "";
        task = task || q.question;
        const opts = Array.isArray(q.options) ? q.options : [];
        // nell'app "answer" è l'indice dell'opzione giusta a partire da 0 (shuffledView, KEYS[q.answer])
        const ANSWER_BASE = 0;
        const correct = opts[(q.answer ?? ANSWER_BASE) - ANSWER_BASE] ?? "";
        keyPoints = [`Risposta corretta del quiz: ${correct}`, q.explanation ? `Nota: ${q.explanation}` : ""]
          .filter(Boolean).join("\n");
      }
    }
    if (!keyPoints && points) keyPoints = points;
    if (!task) return json({ error: "consegna_mancante" }, 400);

    // 4) Gemini
    const prompt = `Sei un valutatore esperto di didattica del Nordic Walking (scuola SINW, corso Master Trainer).
Un corsista ha registrato una spiegazione a voce. Ascolta l'audio e rispondi SOLO con il JSON richiesto, in italiano.

CONSEGNA: ${task}
ARGOMENTO: ${topic || "-"}
PUNTI DI RIFERIMENTO (non noti al corsista): ${keyPoints || "-"}
TIPO DI PROVA: ${kind === "breve"
  ? "RISPOSTA BREVE (max 1 minuto): valuta soprattutto sintesi, andare dritto al punto, niente giri di parole."
  : "SPIEGAZIONE COMPLETA (max 5 minuti): valuta completezza, ordine logico, chiarezza didattica per un allievo."}

REGOLE PER LA TRASCRIZIONE:
- Trascrivi parola per parola ESATTAMENTE ciò che viene detto, SENZA correggere né ripulire.
- Mantieni TUTTI gli intercalari e riempitivi (ehm, eh, mm, cioè, praticamente, diciamo, tipo, allora, quindi ripetuti, ok, no?) e le ripetizioni e false partenze.
- Segna le pause lunghe (oltre 2 secondi) con [pausa].
- Racchiudi OGNI intercalare/riempitivo tra doppie parentesi quadre, es. [[ehm]], [[cioè]], in TUTTA la trascrizione, anche se lunga.
- Il campo "intercalari" deve contare esattamente le parole racchiuse tra [[ ]] nella trascrizione.

VALUTAZIONE: voto da 1 a 10 (anche mezzi punti), sincero e costruttivo, rivolgendoti al corsista con il "tu".`;

    const schema = {
      type: "OBJECT",
      properties: {
        trascrizione: { type: "STRING" },
        intercalari: { type: "ARRAY", items: { type: "OBJECT",
          properties: { parola: { type: "STRING" }, volte: { type: "INTEGER" } }, required: ["parola", "volte"] } },
        voto: { type: "NUMBER" },
        giudizio: { type: "STRING" },
        punti_forti: { type: "ARRAY", items: { type: "STRING" } },
        da_migliorare: { type: "ARRAY", items: { type: "STRING" } },
        punti_mancanti: { type: "ARRAY", items: { type: "STRING" } },
        errori_tecnici: { type: "ARRAY", items: { type: "STRING" } },
        sintesi: { type: "STRING", description: "Solo per prova breve: quanto è andato dritto al punto" },
      },
      required: ["trascrizione", "intercalari", "voto", "giudizio", "punti_forti", "da_migliorare", "punti_mancanti"],
    };

    const apiKey = Deno.env.get("QUIZ_GEMINI_API_KEY");
    if (!apiKey) { console.error("QUIZ_GEMINI_API_KEY mancante"); return json({ error: "valutazione_non_riuscita" }, 500); }
    const audioPart = { inline_data: { mime_type: mime === "audio/x-wav" ? "audio/wav" : mime, data: encodeBase64(await audio.arrayBuffer()) } };
    // Modelli in ordine: se uno è sovraccarico (503/429/5xx) o troppo lento si passa al successivo.
    let r: Record<string, unknown> | null = null, busy = false;
    for (const model of MODELS) {
      const left = BUDGET_MS - (Date.now() - t0);
      if (left < 15_000) break;
      let thinking = true; // thinking basso = risposta più rapida; se il modello non lo accetta si riprova senza
      for (let attempt = 0; attempt < 2; attempt++) {
        let gRes: Response;
        try {
          gRes = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
            method: "POST",
            signal: AbortSignal.timeout(Math.min(BUDGET_MS - (Date.now() - t0), MODEL_WAIT_MS[kind])),
            headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
            body: JSON.stringify({
              contents: [{ role: "user", parts: [{ text: prompt }, audioPart] }],
              generationConfig: { temperature: 0.2, responseMimeType: "application/json", responseSchema: schema,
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
    if (!r) return json({ error: busy ? "quota_gemini_esaurita" : "valutazione_non_riuscita" }, busy ? 503 : 502);

    const voto = Math.max(1, Math.min(10, Number(r.voto) || 1));
    const fillers: Record<string, number> = {};
    for (const f of (r.intercalari as { parola: string; volte: number }[]) ?? []) {
      if (f?.parola) fillers[String(f.parola).toLowerCase()] = Number(f.volte) || 0;
    }

    // 5) Salvataggio: prima la copia nello storico "Spiega a voce" esistente (quiz_feedback)
    const lista = (t: string, a: unknown) => Array.isArray(a) && a.length ? `\n${t}:\n- ${a.join("\n- ")}` : "";
    const totFill = Object.values(fillers).reduce((s, n) => s + n, 0);
    const feedbackText = `🎙️ Valutazione in-app (${kind === "breve" ? "risposta breve" : "spiegazione completa"})\n` +
      `Voto: ${voto}/10\n${r.giudizio ?? ""}` +
      lista("Punti forti", r.punti_forti) + lista("Da migliorare", r.da_migliorare) +
      lista("Punti mancanti", r.punti_mancanti) + lista("Errori tecnici", r.errori_tecnici) +
      `\nIntercalari: ${totFill}` + (totFill ? ` (${Object.entries(fillers).map(([k, v]) => `${k} ×${v}`).join(", ")})` : "");
    const { data: fb } = await db.from("quiz_feedback").insert({
      user_id: userId, topic, task, score: voto, feedback: feedbackText.slice(0, 20000),
    }).select("id").single();

    const { data: saved, error: sErr } = await db.from("quiz_voice_evals").insert({
      user_id: userId, question_id: questionId, topic, kind, duration_sec: duration || null,
      transcript: String(r.trascrizione ?? ""), fillers, score: voto, result: r, feedback_id: fb?.id ?? null,
    }).select("id, created_at").single();
    if (sErr) throw sErr;

    return json({ id: saved.id, created_at: saved.created_at, used_today: usedToday + 1, daily_limit: limit,
      score: voto, fillers, ...r });
  } catch (e) {
    console.error(e);
    return json({ error: "errore_interno" }, 500);
  }
});
