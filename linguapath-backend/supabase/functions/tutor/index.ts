// AI tutor for the Learn Language app.
//
// The app never holds a model API key. It sends the player's token and the conversation here.
// This function checks the request, registers the player if needed, charges one AI message
// through the spend_ai_message RPC, and only then calls the model with the server-side key.
//
// Secrets (set with `supabase secrets set`): ANTHROPIC_API_KEY.
// SUPABASE_URL and SUPABASE_ANON_KEY are provided by the Supabase runtime.

type Role = "user" | "assistant";
type Turn = { role: Role; content: string };

const SUPABASE_URL = Deno.env.get("SUPABASE_URL") ?? "";
const SUPABASE_ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY") ?? "";
const ANTHROPIC_API_KEY = Deno.env.get("ANTHROPIC_API_KEY") ?? "";

const ANTHROPIC_URL = "https://api.anthropic.com/v1/messages";
const ANTHROPIC_VERSION = "2023-06-01";
const MAX_TOKENS = 1024;

const MODEL_PATTERN = /^claude-[a-z0-9.-]{1,60}$/;
const MAX_SYSTEM_CHARS = 8000;
const MAX_TURNS = 30;
const MAX_TURN_CHARS = 4000;
const MIN_TOKEN_CHARS = 32;
const MAX_TOKEN_CHARS = 200;

const CORS_HEADERS = {
  "access-control-allow-origin": "*",
  "access-control-allow-headers": "authorization, apikey, content-type, x-client-info",
  "access-control-allow-methods": "POST, OPTIONS",
};

function json(status: number, body: Record<string, unknown>): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS_HEADERS, "content-type": "application/json" },
  });
}

type ParsedRequest = {
  token: string;
  model: string;
  system: string;
  messages: Turn[];
};

/** Returns the checked request, or a short error code for a 400 response. */
function parseRequest(raw: unknown): ParsedRequest | string {
  if (typeof raw !== "object" || raw === null) return "invalid_request";
  const body = raw as Record<string, unknown>;

  const { token, model, system, messages } = body;
  if (typeof token !== "string" || token.length < MIN_TOKEN_CHARS || token.length > MAX_TOKEN_CHARS) {
    return "invalid_request";
  }
  if (typeof model !== "string" || !MODEL_PATTERN.test(model)) return "invalid_request";
  if (typeof system !== "string" || system.length > MAX_SYSTEM_CHARS) return "invalid_request";
  if (!Array.isArray(messages) || messages.length === 0 || messages.length > MAX_TURNS) {
    return "invalid_request";
  }

  const turns: Turn[] = [];
  for (const item of messages) {
    if (typeof item !== "object" || item === null) return "invalid_request";
    const turn = item as Record<string, unknown>;
    const role = turn.role;
    const content = turn.content;
    if (role !== "user" && role !== "assistant") return "invalid_request";
    if (typeof content !== "string" || content.length === 0 || content.length > MAX_TURN_CHARS) {
      return "invalid_request";
    }
    turns.push({ role, content });
  }
  if (turns[turns.length - 1].role !== "user") return "invalid_request";

  return { token, model, system, messages: turns };
}

/** Calls a Supabase RPC with the anon key, as the app does. */
async function rpc(name: string, args: Record<string, unknown>): Promise<Record<string, unknown>> {
  const response = await fetch(`${SUPABASE_URL}/rest/v1/rpc/${name}`, {
    method: "POST",
    headers: {
      apikey: SUPABASE_ANON_KEY,
      Authorization: `Bearer ${SUPABASE_ANON_KEY}`,
      "content-type": "application/json",
    },
    body: JSON.stringify(args),
  });
  if (!response.ok) throw new Error(`rpc ${name} returned ${response.status}`);
  return (await response.json()) as Record<string, unknown>;
}

/** Returns the reply text from a Messages API response. */
function replyText(data: Record<string, unknown>): string {
  const blocks = Array.isArray(data.content) ? data.content : [];
  return blocks
    .filter((block): block is { type: string; text: string } =>
      typeof block === "object" && block !== null &&
      (block as Record<string, unknown>).type === "text" &&
      typeof (block as Record<string, unknown>).text === "string")
    .map((block) => block.text)
    .join("")
    .trim();
}

async function handle(req: Request): Promise<Response> {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS_HEADERS });
  if (req.method !== "POST") return json(405, { error: "method_not_allowed" });

  if (!SUPABASE_URL || !SUPABASE_ANON_KEY || !ANTHROPIC_API_KEY) {
    return json(503, { error: "unavailable" });
  }

  let raw: unknown;
  try {
    raw = await req.json();
  } catch {
    return json(400, { error: "invalid_request" });
  }
  const parsed = parseRequest(raw);
  if (typeof parsed === "string") return json(400, { error: parsed });

  try {
    // Registers the player on first use; a known token is returned unchanged.
    const profile = await rpc("ensure_player", { p_token: parsed.token });
    if (profile.ok === false) return json(403, { error: String(profile.error ?? "invalid_token") });

    // Charges one AI message. Refused before the model is called when energy is short.
    const charge = await rpc("spend_ai_message", { p_token: parsed.token });
    if (charge.ok === false) {
      const error = String(charge.error ?? "invalid_token");
      if (error === "not_enough_energy") {
        return json(402, { error, energy: charge.energy ?? 0, cost: charge.cost ?? 0 });
      }
      return json(403, { error });
    }

    const upstream = await fetch(ANTHROPIC_URL, {
      method: "POST",
      headers: {
        "x-api-key": ANTHROPIC_API_KEY,
        "anthropic-version": ANTHROPIC_VERSION,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        model: parsed.model,
        max_tokens: MAX_TOKENS,
        system: parsed.system,
        messages: parsed.messages,
      }),
    });
    if (!upstream.ok) {
      console.error(`model call failed with status ${upstream.status}`);
      return json(503, { error: "unavailable" });
    }

    const reply = replyText((await upstream.json()) as Record<string, unknown>);
    if (!reply) return json(503, { error: "unavailable" });

    return json(200, { reply, energy: charge.energy ?? null });
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    return json(503, { error: "unavailable" });
  }
}

Deno.serve(handle);
