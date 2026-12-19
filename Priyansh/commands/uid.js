const fs = require("fs-extra");
const path = require("path");
const axios = require("axios");
const { createCanvas, loadImage, registerFont } = require("canvas");

module.exports.config = {
  name: "uid",
  version: "2.2.1",
  hasPermssion: 0,
  credits: "Shaan Khan",
  description: "Photo, naam aur UID ke sath aik chota cover card dikhata hai",
  commandCategory: "Info",
  usages: "uid (kisi ko reply karein, mention karein, ya apne liye istemal karein)",
  cooldowns: 5,
  dependencies: {
    "fs-extra": "",
    "axios": "",
    "canvas": ""
  }
};

// ───── Font loading: .ttf/.otf files ko ./uid_fonts (is file ke sath) mein rakhein ─────
const FONT_DIR = path.join(__dirname, "uid_fonts");
const EXTRA_FAMILIES = [];

try {
  if (fs.existsSync(FONT_DIR)) {
    fs.readdirSync(FONT_DIR)
      .filter((f) => /\.(ttf|otf)$/i.test(f))
      .forEach((f, i) => {
        const family = `UIDFont${i}`;
        registerFont(path.join(FONT_DIR, f), { family });
        EXTRA_FAMILIES.push(`"${family}"`);
      });
  }
} catch (e) {
  console.log("[uid] font load error:", e);
}

const FONT = [
  ...EXTRA_FAMILIES,
  '"Noto Sans Bengali"',
  '"Noto Sans"',
  '"Noto Sans Symbols"',
  '"Noto Sans Symbols 2"',
  '"Noto Music"',
  '"Noto Sans Tibetan"',
  '"Noto Sans Ethiopic"',
  '"Noto Sans CJK JP"',
  "Symbola",
  "Unifont",
  '"Segoe UI"',
  "Arial",
  "sans-serif"
].join(", ");

module.exports.onLoad = function () {};

function fitName(ctx, name, maxWidth) {
  let size = 44;
  while (size > 22) {
    ctx.font = `bold ${size}px ${FONT}`;
    if (ctx.measureText(name).width <= maxWidth) return { text: name, size };
    size -= 2;
  }
  ctx.font = `bold ${size}px ${FONT}`;
  const chars = Array.from(name);
  while (chars.length > 1 && ctx.measureText(chars.join("") + "...").width > maxWidth) {
    chars.pop();
  }
  return { text: chars.join("") + "...", size };
}

async function makeCard(name, uid, picBuffer) {
  const W = 800;
  const H = 260;
  const canvas = createCanvas(W, H);
  const ctx = canvas.getContext("2d");

  // Background
  const bg = ctx.createLinearGradient(0, 0, W, H);
  bg.addColorStop(0, "#0f172a");
  bg.addColorStop(0.55, "#1e3a8a");
  bg.addColorStop(1, "#6d28d9");
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);

  // Soft decoration circles
  ctx.fillStyle = "rgba(255,255,255,0.06)";
  ctx.beginPath();
  ctx.arc(720, 40, 120, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.arc(640, 250, 90, 0, Math.PI * 2);
  ctx.fill();

  // Profile picture (ring ke sath circle)
  const cx = 150,
    cy = H / 2,
    r = 90;
  ctx.beginPath();
  ctx.arc(cx, cy, r + 6, 0, Math.PI * 2);
  ctx.fillStyle = "#ffffff";
  ctx.fill();

  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.closePath();
  ctx.clip();
  const img = await loadImage(picBuffer);
  ctx.drawImage(img, cx - r, cy - r, r * 2, r * 2);
  ctx.restore();

  // Naam
  const textX = 265;
  const maxW = W - textX - 20;
  const fitted = fitName(ctx, name, maxW);
  ctx.fillStyle = "#ffffff";
  ctx.textBaseline = "alphabetic";
  ctx.font = `bold ${fitted.size}px ${FONT}`;
  ctx.fillText(fitted.text, textX, 125);

  // Divider
  ctx.fillStyle = "rgba(255,255,255,0.35)";
  ctx.fillRect(textX, 145, 140, 3);

  // UID
  ctx.fillStyle = "#cbd5e1";
  ctx.font = `600 32px ${FONT}`;
  ctx.fillText(uid, textX, 195);

  return canvas.toBuffer("image/png");
}

function getUserInfoAsync(api, uid) {
  return new Promise((resolve) => {
    if (typeof api.getUserInfo !== "function") return resolve(null);
    if (api.getUserInfo.length >= 2) {
      api.getUserInfo(uid, (err, data) => resolve(err ? null : data));
    } else {
      Promise.resolve(api.getUserInfo(uid))
        .then((data) => resolve(data))
        .catch(() => resolve(null));
    }
  });
}

async function fetchProfileBuffer(uid) {
  const urls = [
    `https://graph.facebook.com/${uid}/picture?height=300&width=300&access_token=6628568379%7Cc1e620fa708a1d5696fb991c1bde5662`,
    `https://graph.facebook.com/${uid}/picture?type=large`
  ];
  for (const url of urls) {
    try {
      const res = await axios.get(url, {
        responseType: "arraybuffer",
        timeout: 15000
      });
      if (res.data && res.data.byteLength > 200) {
        return Buffer.from(res.data);
      }
    } catch (_) {}
  }
  return null;
}

module.exports.run = async function ({ api, event }) {
  const { threadID, messageID, senderID, messageReply, mentions } = event;

  let uid;
  if (messageReply && messageReply.senderID) {
    uid = String(messageReply.senderID);
  } else if (mentions && Object.keys(mentions).length > 0) {
    uid = String(Object.keys(mentions)[0]);
  } else {
    uid = String(senderID);
  }

  const cacheDir = path.join(__dirname, "cache");
  const imgPath = path.join(cacheDir, `uid_${uid}_${Date.now()}.png`);

  try {
    const info = await getUserInfoAsync(api, uid);
    const u = info && (info[uid] || info[Number(uid)]);
    const name = (u && (u.name || u.alternateName)) || `User ${uid}`;

    const picBuffer = await fetchProfileBuffer(uid);
    if (!picBuffer) {
      return api.sendMessage(uid, threadID, messageID);
    }

    const cardBuffer = await makeCard(name, uid, picBuffer);

    await fs.ensureDir(cacheDir);
    await fs.writeFile(imgPath, cardBuffer);

    return api.sendMessage(
      { body: uid, attachment: fs.createReadStream(imgPath) },
      threadID,
      () => {
        fs.remove(imgPath).catch(() => {});
      },
      messageID
    );
  } catch (e) {
    console.log("uid error:", e);
    fs.remove(imgPath).catch(() => {});
    return api.sendMessage(uid, threadID, messageID);
  }
};
