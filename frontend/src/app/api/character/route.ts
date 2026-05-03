import {
  createOffchainClient,
  ChainName,
} from "@thenamespace/offchain-manager";

const API_KEY = process.env.NAMESPACE_API_KEY;
const PARENT = process.env.NAMESPACE_PARENT ?? "homer-ai.eth";
const NETWORK = (process.env.NAMESPACE_NETWORK ?? "mainnet") as
  | "mainnet"
  | "sepolia";

function client() {
  if (!API_KEY) throw new Error("NAMESPACE_API_KEY not set");
  return createOffchainClient({
    mode: NETWORK,
    timeout: 10_000,
    defaultApiKey: API_KEY,
  });
}

// Subname labels: lowercase, alphanumerics + hyphens, 3–32 chars.
function sanitizeLabel(raw: string): string {
  return raw
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 32);
}

interface CharacterBody {
  label?: string;
  name?: string;
  class?: string;
  race?: string;
  background?: string;
  bio?: string;
  appearance?: string;
  avatar?: string;
  stats?: Record<string, number>;
  address?: string;
}

const ZERO_ADDR = "0x0000000000000000000000000000000000000000";

/**
 * GET /api/character
 *   ?action=list                  → list all characters under PARENT (game scoped)
 *   ?label=alice                  → availability check for that label
 *   ?label=alice&action=load      → fetch full character record from texts
 */
export async function GET(request: Request): Promise<Response> {
  const url = new URL(request.url);
  const action = url.searchParams.get("action");
  const labelRaw = url.searchParams.get("label") ?? "";

  try {
    const c = client();

    if (action === "list") {
      const page = await c.getFilteredSubnames({
        parentName: PARENT,
        page: 1,
        size: 50,
      });
      const items = (page.items ?? [])
        .filter((i: { metadata?: Record<string, string>; texts?: Record<string, string> }) => {
          if (i.metadata?.game === "homers-adventure") return true;
          // Older records whose metadata was wiped by an earlier PATCH bug:
          // recognize anything carrying any of our text-record keys.
          const t = i.texts ?? {};
          return Boolean(
            t["character.class"] ||
              t["character.stats"] ||
              t["character.race"] ||
              t["character.background"] ||
              t["character.appearance"] ||
              t.avatar ||
              t.description,
          );
        })
        .map(parseSubnameItem);
      return Response.json({ parent: PARENT, items });
    }

    const label = sanitizeLabel(labelRaw);
    if (!label || label.length < 3) {
      return Response.json(
        { error: "label must be 3+ chars (a-z, 0-9, -)" },
        { status: 400 },
      );
    }
    const fullName = `${label}.${PARENT}`;

    if (action === "load") {
      const page = await c.getFilteredSubnames({
        parentName: PARENT,
        labelSearch: label,
        page: 1,
        size: 5,
      });
      const item = (page.items ?? []).find(
        (i: { fullName: string }) => i.fullName === fullName,
      );
      if (!item) {
        return Response.json({ error: "not found", fullName }, { status: 404 });
      }
      return Response.json(parseSubnameItem(item));
    }

    const { isAvailable } = await c.isSubnameAvailable(fullName);
    return Response.json({ label, fullName, parent: PARENT, isAvailable });
  } catch (err) {
    const message = err instanceof Error ? err.message : "unknown error";
    return Response.json({ error: message }, { status: 500 });
  }
}

function parseSubnameItem(item: {
  fullName: string;
  label: string;
  texts?: Record<string, string>;
  metadata?: Record<string, string>;
}) {
  const texts = item.texts ?? {};
  let stats: Record<string, number> | undefined;
  if (texts["character.stats"]) {
    try {
      stats = JSON.parse(texts["character.stats"]);
    } catch {
      stats = undefined;
    }
  }
  return {
    fullName: item.fullName,
    label: item.label,
    parent: PARENT,
    name: texts.name ?? item.label,
    class: texts["character.class"] ?? "",
    race: texts["character.race"] ?? "",
    background: texts["character.background"] ?? "",
    bio: texts.description ?? "",
    appearance: texts["character.appearance"] ?? "",
    avatar: texts.avatar ?? "",
    stats,
    createdAt: item.metadata?.createdAt ?? null,
  };
}

/**
 * POST /api/character
 * Body: { label, name, class, race?, background?, bio?, stats?, address? }
 * Creates an offchain ENS subname `<label>.<PARENT>` carrying the character
 * sheet as ENS text records and metadata.
 */
export async function POST(request: Request): Promise<Response> {
  let body: CharacterBody;
  try {
    body = (await request.json()) as CharacterBody;
  } catch {
    return Response.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const label = sanitizeLabel(body.label ?? body.name ?? "");
  if (!label || label.length < 3) {
    return Response.json(
      { error: "label/name must produce 3+ chars (a-z, 0-9, -)" },
      { status: 400 },
    );
  }
  if (!body.name || !body.class) {
    return Response.json(
      { error: "name and class are required" },
      { status: 400 },
    );
  }

  const owner =
    typeof body.address === "string" && /^0x[a-fA-F0-9]{40}$/.test(body.address)
      ? body.address
      : ZERO_ADDR;

  const fullName = `${label}.${PARENT}`;

  try {
    const c = client();

    const { isAvailable } = await c.isSubnameAvailable(fullName);
    if (!isAvailable) {
      return Response.json(
        { error: `Subname ${fullName} already taken`, fullName },
        { status: 409 },
      );
    }

    const texts: Array<{ key: string; value: string }> = [
      { key: "name", value: body.name },
      { key: "description", value: body.bio ?? "" },
      { key: "character.class", value: body.class },
    ];
    if (body.race) texts.push({ key: "character.race", value: body.race });
    if (body.background)
      texts.push({ key: "character.background", value: body.background });
    if (body.appearance)
      texts.push({ key: "character.appearance", value: body.appearance });
    if (body.avatar) texts.push({ key: "avatar", value: body.avatar });
    if (body.stats)
      texts.push({ key: "character.stats", value: JSON.stringify(body.stats) });
    texts.push({ key: "game", value: "Homer's Adventure" });

    await c.createSubname({
      label,
      parentName: PARENT,
      texts,
      addresses:
        owner !== ZERO_ADDR
          ? [{ chain: ChainName.Ethereum, value: owner }]
          : [],
      owner,
      metadata: [
        { key: "game", value: "homers-adventure" },
        { key: "createdAt", value: new Date().toISOString() },
      ],
    });

    return Response.json({
      ok: true,
      fullName,
      label,
      parent: PARENT,
      network: NETWORK,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "unknown error";
    return Response.json({ error: message }, { status: 500 });
  }
}

/**
 * PATCH /api/character
 * Body: { fullName, bio?, appearance?, avatar?, stats?, race?, background?, class?, name? }
 * Updates text records on an existing offchain subname. Only provided fields
 * are sent — keys absent from the body are left unchanged.
 */
export async function PATCH(request: Request): Promise<Response> {
  let body: CharacterBody & { fullName?: string };
  try {
    body = (await request.json()) as CharacterBody & { fullName?: string };
  } catch {
    return Response.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const fullName = body.fullName?.trim();
  if (!fullName || !/^[a-z0-9-]+\.[a-z0-9.-]+$/.test(fullName)) {
    return Response.json(
      { error: "fullName is required (e.g. alice.homer-ai.eth)" },
      { status: 400 },
    );
  }

  const texts: Array<{ key: string; value: string }> = [];
  if (typeof body.name === "string") texts.push({ key: "name", value: body.name });
  if (typeof body.bio === "string")
    texts.push({ key: "description", value: body.bio });
  if (typeof body.class === "string" && body.class)
    texts.push({ key: "character.class", value: body.class });
  if (typeof body.race === "string" && body.race)
    texts.push({ key: "character.race", value: body.race });
  if (typeof body.background === "string" && body.background)
    texts.push({ key: "character.background", value: body.background });
  if (typeof body.appearance === "string")
    texts.push({ key: "character.appearance", value: body.appearance });
  if (typeof body.avatar === "string")
    texts.push({ key: "avatar", value: body.avatar });
  if (body.stats)
    texts.push({ key: "character.stats", value: JSON.stringify(body.stats) });

  if (texts.length === 0) {
    return Response.json({ error: "no updatable fields provided" }, { status: 400 });
  }

  try {
    const c = client();

    // The Namespace SDK's updateSubname REPLACES the entire texts and metadata
    // arrays — it does not merge. Fetch the existing record and overlay only
    // the keys provided in this PATCH so we don't wipe other fields.
    let existingTexts: Record<string, string> = {};
    let existingMetadata: Record<string, string> = {};
    try {
      const page = await c.getFilteredSubnames({
        parentName: PARENT,
        page: 1,
        size: 50,
      });
      const item = (page.items ?? []).find(
        (i: { fullName: string }) => i.fullName === fullName,
      );
      if (item) {
        existingTexts = item.texts ?? {};
        existingMetadata = item.metadata ?? {};
      }
    } catch {
      /* non-fatal — fall back to overwriting */
    }

    const merged: Record<string, string> = { ...existingTexts };
    for (const t of texts) merged[t.key] = t.value;
    const mergedTexts = Object.entries(merged).map(([key, value]) => ({
      key,
      value,
    }));

    const mergedMetadata: Record<string, string> = {
      ...existingMetadata,
      game: "homers-adventure",
      updatedAt: new Date().toISOString(),
    };
    const metadataArr = Object.entries(mergedMetadata).map(([key, value]) => ({
      key,
      value,
    }));

    await c.updateSubname(fullName, {
      texts: mergedTexts,
      metadata: metadataArr,
    });
    return Response.json({ ok: true, fullName, updated: texts.map((t) => t.key) });
  } catch (err) {
    const message = err instanceof Error ? err.message : "unknown error";
    return Response.json({ error: message }, { status: 500 });
  }
}
