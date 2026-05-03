import { writeFile, mkdir } from "node:fs/promises";
import path from "node:path";

const OPENAI_API_KEY = process.env.OPENAI_API_KEY;
const PINATA_JWT = process.env.PINATA_JWT;
// PUBLIC gateway: used in the URL written to the ENS `avatar` text record so
// any wallet / explorer / third party can resolve the image without a key.
const PINATA_PUBLIC_GATEWAY =
  process.env.PINATA_PUBLIC_GATEWAY?.replace(/\/$/, "") ??
  process.env.PINATA_GATEWAY?.replace(/\/$/, "") ??
  "https://gateway.pinata.cloud";
// PRIVATE gateway: dedicated Pinata gateway used by THIS app for fetching
// previews. Kept separate so we don't burn the rate limit of the public one.
// Falls back to the public gateway if no dedicated one is configured.
const PINATA_PRIVATE_GATEWAY =
  process.env.PINATA_PRIVATE_GATEWAY?.replace(/\/$/, "") ?? PINATA_PUBLIC_GATEWAY;

/**
 * Pin a PNG buffer to IPFS via Pinata. Returns urls for both public and
 * private gateways plus the raw ipfs:// URI. Throws on any non-2xx response.
 */
async function pinToIpfs(
  png: Buffer,
  filename: string,
): Promise<{
  cid: string;
  publicUrl: string;
  privateUrl: string;
  ipfsUri: string;
}> {
  if (!PINATA_JWT) throw new Error("PINATA_JWT not set");
  const form = new FormData();
  form.append(
    "file",
    new Blob([new Uint8Array(png)], { type: "image/png" }),
    filename,
  );
  form.append(
    "pinataMetadata",
    JSON.stringify({ name: filename, keyvalues: { app: "homers-adventure" } }),
  );
  const res = await fetch("https://api.pinata.cloud/pinning/pinFileToIPFS", {
    method: "POST",
    headers: { Authorization: `Bearer ${PINATA_JWT}` },
    body: form,
  });
  if (!res.ok) {
    const detail = await res.text();
    throw new Error(`Pinata ${res.status}: ${detail}`);
  }
  const json = (await res.json()) as { IpfsHash?: string };
  const cid = json.IpfsHash;
  if (!cid) throw new Error("Pinata response missing IpfsHash");
  return {
    cid,
    publicUrl: `${PINATA_PUBLIC_GATEWAY}/ipfs/${cid}`,
    privateUrl: `${PINATA_PRIVATE_GATEWAY}/ipfs/${cid}`,
    ipfsUri: `ipfs://${cid}`,
  };
}

interface PortraitBody {
  label?: string;
  name?: string;
  class?: string;
  race?: string;
  appearance?: string;
}

const sanitizeLabel = (raw: string): string =>
  raw
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 32);

/**
 * POST /api/character/portrait
 * Body: { label, name, class, race?, appearance }
 * Generates a fantasy portrait via OpenAI gpt-image-1 and saves it to
 * public/assets/portraits/{label}.png. Returns { url } so the caller can
 * persist it as the `avatar` text record on the ENS subname.
 */
export async function POST(request: Request): Promise<Response> {
  if (!OPENAI_API_KEY) {
    return Response.json(
      { error: "OPENAI_API_KEY not set" },
      { status: 500 },
    );
  }

  let body: PortraitBody;
  try {
    body = (await request.json()) as PortraitBody;
  } catch {
    return Response.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const label = sanitizeLabel(body.label ?? body.name ?? "");
  if (!label || label.length < 3) {
    return Response.json(
      { error: "label/name must produce 3+ chars" },
      { status: 400 },
    );
  }

  const name = (body.name ?? "").trim() || "Adventurer";
  const klass = (body.class ?? "").trim() || "Adventurer";
  const race = (body.race ?? "").trim();
  const appearance = (body.appearance ?? "").trim();

  const subject = [
    race ? `${race.toLowerCase()} ${klass.toLowerCase()}` : klass.toLowerCase(),
    `named ${name}`,
  ].join(" ");

  const prompt = [
    `Hand-painted dark fantasy oil-painting portrait of a ${subject}.`,
    appearance
      ? `Appearance: ${appearance}.`
      : "Striking, weathered features; battle-worn yet noble.",
    "Bust shot, head and shoulders, three-quarter view, dramatic torchlit lighting,",
    "deep shadows, painterly brushwork, rich colors, high contrast,",
    "moody dungeon atmosphere in the background, no text, no UI, no watermark.",
    "Square 1:1 composition.",
  ].join(" ");

  const res = await fetch("https://api.openai.com/v1/images/generations", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${OPENAI_API_KEY}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model: "gpt-image-1",
      prompt,
      size: "1024x1024",
      n: 1,
    }),
  });

  if (!res.ok) {
    const detail = await res.text();
    return Response.json(
      { error: `OpenAI ${res.status}: ${detail}` },
      { status: 500 },
    );
  }

  const json = (await res.json()) as { data?: Array<{ b64_json?: string }> };
  const b64 = json.data?.[0]?.b64_json;
  if (!b64) {
    return Response.json(
      { error: "no b64_json in OpenAI response" },
      { status: 500 },
    );
  }

  const png = Buffer.from(b64, "base64");

  // Always keep a local copy so the dev server can serve a preview without
  // hitting the IPFS gateway. The on-chain text record uses the ipfs:// URI.
  const outDir = path.resolve(process.cwd(), "public", "assets", "portraits");
  await mkdir(outDir, { recursive: true });
  const outFile = path.join(outDir, `${label}.png`);
  await writeFile(outFile, png);
  const localUrl = `/assets/portraits/${label}.png?t=${Date.now()}`;

  // If Pinata is configured, pin the image and return its public gateway URL
  // as the canonical `url` (what gets written to the ENS `avatar` text record).
  // ENS avatar resolvers accept any https URL, and an https gateway URL works
  // out of the box in browsers and wallet UIs without an ipfs:// resolver.
  // We also expose the raw `ipfs://<cid>` URI for clients that prefer it.
  if (PINATA_JWT) {
    try {
      const { cid, publicUrl, privateUrl, ipfsUri } = await pinToIpfs(
        png,
        `${label}.png`,
      );
      return Response.json({
        ok: true,
        // Canonical URL stored on ENS — public gateway, no auth needed.
        url: publicUrl,
        publicUrl,
        // App-only preview URL using the private/dedicated gateway.
        previewUrl: privateUrl,
        ipfsUri,
        cid,
        localUrl,
        label,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : "ipfs pin failed";
      return Response.json(
        { ok: true, url: localUrl, localUrl, label, ipfsError: message },
        { status: 200 },
      );
    }
  }

  return Response.json({ ok: true, url: localUrl, localUrl, label });
}
