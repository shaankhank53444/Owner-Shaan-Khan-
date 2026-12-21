const axios = require("axios");
const fs = require("fs-extra");
const path = require("path");

const API_CONFIG_URL = "https://raw.githubusercontent.com/xalmandevv/xalmanx210/refs/heads/main/apis.json";

const apiKey = () => "xalman-hub";
const FALLBACK = () => "https://xalman-apis.vercel.app";

let apiBaseUrl = null;
let apiConfigRequest = null;

async function getApiBaseUrl() {
  if (apiBaseUrl) return apiBaseUrl;

  if (!apiConfigRequest) {
    apiConfigRequest = axios
      .get(API_CONFIG_URL, { timeout: 15000 })
      .then(({ data }) => {
        const key = apiKey();
        const baseUrl = data?.[key];

        if (typeof baseUrl !== "string" || !baseUrl.trim()) {
          throw new Error(`Missing API key in apis.json: ${key}`);
        }

        apiBaseUrl = baseUrl.replace(/\/+$/, "");
        return apiBaseUrl;
      })
      .catch((error) => {
        const fallback = FALLBACK();
        if (fallback && fallback.trim()) {
          apiBaseUrl = fallback.replace(/\/+$/, "");
          return apiBaseUrl;
        }
        throw error;
      })
      .finally(() => {
        apiConfigRequest = null;
      });
  }

  return apiConfigRequest;
}

function extractReplyPhotoUrl(event) {
  const replyAttachments =
    (event.type === "message_reply" && event.messageReply?.attachments) ||
    event.messageReply?.attachments ||
    [];

  if (Array.isArray(replyAttachments) && replyAttachments.length > 0) {
    const photo = replyAttachments.find((att) => att && att.type === "photo" && att.url);
    if (photo) return photo.url;
  }
  return null;
}

async function safeRemoveFile(filePath) {
  if (!filePath) return;
  try {
    if (await fs.pathExists(filePath)) {
      await fs.unlink(filePath);
    }
  } catch (_) {}
}

module.exports.config = {
  name: "gen",
  version: "1.0.1",
  hasPermssion: 2,
  credits: "Shaan Khan",
  description: "AI Image & Video Generation with style support",
  commandCategory: "AI",
  usages: "<prompt> [--ar 9:16] [--s angel] | (reply image) [--s anime] | (reply image) --v | list",
  cooldowns: 5
};

module.exports.run = async function ({ api, event, args }) {
  const { threadID, messageID, senderID } = event;

  const sendMsg = (msg, attachment, cb) =>
    api.sendMessage(
      attachment ? { body: msg, attachment } : msg,
      threadID,
      cb || (() => {})
    );

  const adminList = global?.config?.ADMINBOT || [];
  if (!adminList.map(String).includes(String(senderID))) {
    return sendMsg("🚫 Sirf bot admin hi is command ko use kar sakte hain.\n»»𝑶𝑾𝑵𝑬𝑹««★™ »»𝑺𝑯𝑨𝑨𝑵 𝑲𝑯𝑨𝑵««");
  }

  let promptArgs = [];
  let ratio = null;
  let style = null;
  let isVideo = false;
  let imageUrl = extractReplyPhotoUrl(event);

  for (let i = 0; i < args.length; i++) {
    const arg = args[i].toLowerCase();
    if ((arg === "--ratio" || arg === "--ar") && i + 1 < args.length) {
      ratio = args[i + 1];
      i++;
    } else if ((arg === "--style" || arg === "--s") && i + 1 < args.length) {
      style = args[i + 1];
      i++;
    } else if (arg === "--video" || arg === "--v") {
      isVideo = true;
    } else {
      promptArgs.push(args[i]);
    }
  }

  const prompt = promptArgs.join(" ").trim();
  const isListCommand = Boolean(args[0] && args[0].toLowerCase() === "list");

  if (!prompt && !imageUrl && !isListCommand) {
    return sendMsg(
      "⚠️ Please provide a prompt or reply to an image.\n" +
      "Example: gen a cute girl --ratio 9:16 --style angel\n" +
      "Type gen list to see available styles.\n" +
      "»»𝑶𝑾𝑵𝑬𝑹««★™ »»𝑺𝑯𝑨𝑨𝑵 𝑲𝑯𝑨𝑵««"
    );
  }

  let outPath = null;

  try {
    if (typeof api.setMessageReaction === "function") {
      api.setMessageReaction("⏳", messageID, () => {}, true);
    }

    const base = await getApiBaseUrl();

    if (isListCommand || (!prompt && !imageUrl)) {
      const listRes = await axios.get(`${base}/api/gen`, {
        timeout: 15000,
        validateStatus: () => true
      });

      let d = listRes.data;
      if (typeof d === "string") {
        try {
          d = JSON.parse(d);
        } catch (_) {}
      }

      const ratioList = Array.isArray(d?.available_ratios) && d.available_ratios.length
        ? d.available_ratios.join(", ")
        : "Unknown";
      const styleList = Array.isArray(d?.available_styles) && d.available_styles.length
        ? d.available_styles.join("\n• ")
        : "Unknown";

      const listMsg =
        `🎨 𝗚𝗘𝗡 𝗦𝗧𝗔𝗧𝗨𝗦\n━━━━━━━━━━━━━━━━━━\n` +
        `📐 𝗔𝘃𝗮𝗶𝗹𝗮𝗯𝗹𝗲 𝗥𝗮𝘁𝗶𝗼𝘀:\n• ${ratioList}\n\n` +
        `👗 𝗔𝘃𝗮𝗶𝗹𝗮𝗯𝗹𝗲 𝗦𝘁𝘆𝗹𝗲𝘀:\n• ${styleList}\n\n` +
        `📝 𝗨𝘀𝗮𝗴𝗲:\n` +
        `gen <prompt> [--ratio 1:1] [--style angel]\n` +
        `gen [--video] (reply to image)\n` +
        `»»𝑶𝑾𝑵𝑬𝑹««★™ »»𝑺𝑯𝑨𝑨𝑵 𝑲𝑯𝑨𝑵««`;

      if (typeof api.setMessageReaction === "function") {
        api.setMessageReaction("✅", messageID, () => {}, true);
      }
      return sendMsg(listMsg);
    }

    const query = [];
    if (prompt) query.push(`prompt=${encodeURIComponent(prompt)}`);
    if (imageUrl) query.push(`imageUrl=${encodeURIComponent(imageUrl)}`);
    if (ratio) query.push(`ratio=${encodeURIComponent(ratio)}`);
    if (style) query.push(`style=${encodeURIComponent(style)}`);
    if (isVideo) query.push(`type=video`);

    const apiUrl = `${base}/api/gen?${query.join("&")}`;

    const res = await axios.get(apiUrl, {
      responseType: "arraybuffer",
      timeout: 180000,
      validateStatus: () => true,
      headers: { "User-Agent": "Mozilla/5.0" }
    });

    const contentType = String(res.headers?.["content-type"] || "").toLowerCase();

    if (!contentType.includes("image") && !contentType.includes("video")) {
      let errMsg = "Failed to generate media.";
      try {
        const jsonStr = Buffer.from(res.data).toString("utf8");
        const json = JSON.parse(jsonStr);

        if (json.message) errMsg = json.message;
        if (Array.isArray(json.available_ratios) && Array.isArray(json.available_styles)) {
          const rList = json.available_ratios.join(", ");
          const sList = json.available_styles.join("\n• ");
          errMsg += `\n\n📐 𝗔𝘃𝗮𝗶𝗹𝗮𝗯𝗹𝗲 𝗥𝗮𝘁𝗶𝗼𝘀:\n• ${rList}\n\n👗 𝗔𝘃𝗮𝗶𝗹𝗮𝗯𝗹𝗲 𝗦𝘁𝘆𝗹𝗲𝘀:\n• ${sList}`;
        }
      } catch (_) {
        errMsg += `\n(Status: ${res.status})`;
      }

      if (typeof api.setMessageReaction === "function") {
        api.setMessageReaction("❌", messageID, () => {}, true);
      }
      return sendMsg(`❌ ${errMsg}\n»»𝑶𝑾𝑵𝑬𝑹««★™ »»𝑺𝑯𝑨𝑨𝑵 𝑲𝑯𝑨𝑵««`);
    }

    const isVideoRes = contentType.includes("video");
    const ext = isVideoRes ? "mp4" : "png";

    const cacheDir = path.join(__dirname, "cache");
    await fs.ensureDir(cacheDir);
    outPath = path.join(cacheDir, `gen_${Date.now()}.${ext}`);
    await fs.writeFile(outPath, Buffer.from(res.data));

    if (typeof api.setMessageReaction === "function") {
      api.setMessageReaction("✅", messageID, () => {}, true);
    }

    let caption = `🎨 𝗚𝗘𝗡 𝗚𝗘𝗡𝗘𝗥𝗔𝗧𝗘𝗗\n━━━━━━━━━━━━━━━━━━`;
    if (isVideoRes) {
      caption += `\n🎬 Type: Video`;
      if (style) caption += `\n👗 Style: ${style}`;
    } else if (imageUrl) {
      caption += `\n🖼️ Mode: image2image`;
      if (style) caption += `\n👗 Style: ${style}`;
    } else {
      caption += `\n🖼️ Mode: Text2Image`;
      if (ratio) caption += `\n📐 Ratio: ${ratio}`;
      if (style) caption += `\n👗 Style: ${style}`;
    }
    caption += `\n»»𝑶𝑾𝑵𝑬𝑹««★™ »»𝑺𝑯𝑨𝑨𝑵 𝑲𝑯𝑨𝑵««`;

    const stream = fs.createReadStream(outPath);
    return sendMsg(caption, stream, async () => {
      await safeRemoveFile(outPath);
    });
  } catch (err) {
    console.error("[gen] Error:", err);
    await safeRemoveFile(outPath);
    if (typeof api.setMessageReaction === "function") {
      api.setMessageReaction("❌", messageID, () => {}, true);
    }
    return sendMsg(`❌ Error: ${err.message}\n»»𝑶𝑾𝑵𝑬𝑹««★™ »»𝑺𝑯𝑨𝑨𝑵 𝑲𝑯𝑨𝑵««`);
  }
};
