const crypto = require("node:crypto");

const FIREBASE_API_KEY = "AIzaSyD9ojNdDkM9M6iO16SW8k7wfWnnJbvHS40";
const ADMIN_UID = "WMp3gvu3zuegZLDAuqTPLQUDVJ62";
const CLOUDINARY_CLOUD_NAME = "emyi9k2e";
const UPLOAD_FOLDER = "it-pink-club";

module.exports = async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Vary", "Authorization, Origin");

  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ error: "Método não permitido." });
  }

  const authorization = String(req.headers.authorization || "");
  const match = authorization.match(/^Bearer\s+(.+)$/i);
  if (!match) return res.status(401).json({ error: "Faça login no painel para enviar imagens." });

  const apiKey = process.env.CLOUDINARY_API_KEY;
  const apiSecret = process.env.CLOUDINARY_API_SECRET;
  if (!apiKey || !apiSecret) {
    console.error("[cloudinary] signing_not_configured");
    return res.status(503).json({ error: "O envio seguro de imagens ainda não está configurado." });
  }

  try {
    const verifyResponse = await fetch(
      "https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=" + FIREBASE_API_KEY,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ idToken: match[1] })
      }
    );
    const identity = await verifyResponse.json().catch(() => ({}));
    const user = Array.isArray(identity.users) ? identity.users[0] : null;
    if (!verifyResponse.ok || !user || user.localId !== ADMIN_UID) {
      return res.status(403).json({ error: "Somente a administradora pode enviar imagens." });
    }

    const timestamp = Math.floor(Date.now() / 1000);
    const params = { allowed_formats: "jpg,png,webp", folder: UPLOAD_FOLDER, timestamp };
    const toSign = Object.keys(params).sort().map(key => key + "=" + params[key]).join("&");
    const signature = crypto.createHash("sha1").update(toSign + apiSecret).digest("hex");

    return res.status(200).json({
      cloudName: CLOUDINARY_CLOUD_NAME,
      apiKey,
      timestamp,
      folder: UPLOAD_FOLDER,
      allowedFormats: params.allowed_formats,
      signature
    });
  } catch (error) {
    console.error("[cloudinary] signing_failed", { type: error && error.name ? String(error.name).slice(0, 50) : "Error" });
    return res.status(502).json({ error: "Não foi possível preparar o envio da imagem." });
  }
};
