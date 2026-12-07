const crypto = require("node:crypto");
const { put, get } = require("@vercel/blob");

const PATH = "private/melhor-envio/tokens.enc";

function key() {
  const value = process.env.MELHOR_ENVIO_TOKEN_ENCRYPTION_KEY || "";
  if (!/^[a-f0-9]{64}$/i.test(value)) throw new Error("Token encryption is not configured");
  return Buffer.from(value, "hex");
}

function encrypt(data) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", key(), iv);
  const body = Buffer.concat([cipher.update(JSON.stringify(data), "utf8"), cipher.final()]);
  return JSON.stringify({
    v: 1,
    iv: iv.toString("base64"),
    tag: cipher.getAuthTag().toString("base64"),
    data: body.toString("base64")
  });
}

function decrypt(raw) {
  const item = JSON.parse(raw);
  if (item.v !== 1) throw new Error("Unsupported token record");
  const decipher = crypto.createDecipheriv("aes-256-gcm", key(), Buffer.from(item.iv, "base64"));
  decipher.setAuthTag(Buffer.from(item.tag, "base64"));
  const plain = Buffer.concat([
    decipher.update(Buffer.from(item.data, "base64")),
    decipher.final()
  ]).toString("utf8");
  return JSON.parse(plain);
}

async function saveTokens(tokens) {
  await put(PATH, encrypt(tokens), {
    access: "private",
    contentType: "application/json",
    allowOverwrite: true,
    cacheControlMaxAge: 60
  });
}

async function readTokens() {
  const result = await get(PATH, { access: "private" });
  if (!result || result.statusCode !== 200) return null;
  const raw = await new Response(result.stream).text();
  return decrypt(raw);
}

module.exports = { saveTokens, readTokens };
