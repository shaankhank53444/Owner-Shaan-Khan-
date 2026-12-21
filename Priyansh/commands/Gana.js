const fs = require("fs-extra");
const path = require("path");
const axios = require("axios");
const yts = require("yt-search");
const { Transform } = require("stream");
const { pipeline } = require("stream/promises");

// Jannat ki SavenNow API — direct file download endpoint
const DOWNLOAD_API = "https://yt-mian-amir.vercel.app/api/file";
const MAX_BYTES = 24_000_000; // Messenger ki ~25MB limit se thora kam

module.exports.config = {
    name: "gana",
    version: "5.0.0",
    hasPermssion: 0,
    credits: "Shaan Khan",
    description: "YouTube se MP3 Audio ya 360p Video download (SavenNow API)",
    commandCategory: "Media",
    usages: ".gana [song name] | .gana [song name] video",
    cooldowns: 5
};

function getExtensionFromResponse(response, fallback) {
    const disposition = response.headers["content-disposition"] || "";
    const filename = disposition.match(/filename\*?=(?:UTF-8''|")?([^";]+)/i)?.[1];

    if (filename) {
        try {
            const cleanName = decodeURIComponent(filename.replace(/"/g, ""));
            const extension = path.extname(cleanName).slice(1);
            if (extension) return extension.toLowerCase().replace(/[^a-z0-9]/g, "");
        } catch (_) {
            // Filename decode na ho to content-type se extension le lo.
        }
    }

    const contentType = String(response.headers["content-type"] || "").toLowerCase();
    if (contentType.includes("audio/mpeg")) return "mp3";
    if (contentType.includes("audio/mp4") || contentType.includes("m4a")) return "m4a";
    if (contentType.includes("ogg") || contentType.includes("opus")) return "opus";
    if (contentType.includes("audio")) return "mp3";
    if (contentType.includes("video")) return "mp4";

    return fallback;
}

function extractYouTubeId(text) {
    const match = String(text).match(
        /(?:youtube\.com\/(?:watch\?(?:[^#\s]*&)*v=|shorts\/|live\/|embed\/)|youtu\.be\/)([A-Za-z0-9_-]{11})/
    );
    return match ? match[1] : null;
}

function sendMessage(api, message, threadID, messageID) {
    return new Promise((resolve, reject) => {
        api.sendMessage(message, threadID, (err, info) => {
            if (err) reject(err);
            else resolve(info);
        }, messageID);
    });
}

module.exports.run = async function ({ api, event, args }) {
    const { threadID, messageID } = event;

    if (!args.length) {
        return api.sendMessage(
            "❌ Gaane ka naam likho!\n\n🎵 Audio: .gana <song name>\n🎬 Video: .gana <song name> video",
            threadID,
            messageID
        );
    }

    let isVideo = false;
    let input = args.join(" ").trim();

    if (input.toLowerCase().endsWith(" video")) {
        isVideo = true;
        input = input.slice(0, -6).trim();
    }

    if (!input) {
        return api.sendMessage(
            "❌ Gaane ka naam likho! Jaise: .gana pasoori ya .gana pasoori video",
            threadID,
            messageID
        );
    }

    const cacheDir = path.join(__dirname, "cache");
    const cacheId = `${Date.now()}-${process.pid}-${Math.random().toString(36).slice(2, 8)}`;
    const sourcePath = path.join(cacheDir, `${cacheId}.download`);
    let cachePath = null;
    let processingMsg = null;

    await fs.ensureDir(cacheDir);

    try {
        processingMsg = await sendMessage(
            api,
            "✅ Apki Request Jari Hai Please Wait...",
            threadID,
            messageID
        ).catch(() => null);

        // Agar user ne seedha YouTube link diya hai to search skip karo.
        // Warna yt-search se pehli video lo.
        let video;
        const directId = extractYouTubeId(input);

        if (directId) {
            video = {
                videoId: directId,
                url: `https://www.youtube.com/watch?v=${directId}`,
                title: "YouTube Video",
                author: { name: "Unknown" },
                timestamp: ""
            };
        } else {
            const searchResult = await yts(input);
            video = searchResult?.videos?.[0];
            if (!video || !video.videoId) {
                throw new Error("Kuch nahi mila! Dusra naam try karo.");
            }
        }

        // SavenNow API:
        // Video = format=360 (Messenger 25MB limit ke liye low quality)
        // Audio = format=mp3
        const format = isVideo ? "360" : "mp3";
        const downloadUrl =
            `${DOWNLOAD_API}?url=${encodeURIComponent(video.url)}&format=${format}`;

        const response = await axios({
            url: downloadUrl,
            method: "GET",
            responseType: "stream",
            headers: {
                "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
                "Accept": "*/*"
            },
            timeout: 300000,
            maxRedirects: 5,
            validateStatus: (status) => status >= 200 && status < 300
        });

        const contentType = String(response.headers["content-type"] || "").toLowerCase();
        if (contentType.includes("text/html") || contentType.includes("application/json")) {
            response.data.destroy();
            throw new Error("API se file nahi mili, dobara try karo.");
        }

        const extension = getExtensionFromResponse(response, isVideo ? "mp4" : "mp3");
        cachePath = path.join(cacheDir, `${cacheId}.${extension}`);

        // Download ke doran hi size check — 24MB se bari file foran rok do.
        let downloadedBytes = 0;
        const sizeGuard = new Transform({
            transform(chunk, _encoding, callback) {
                downloadedBytes += chunk.length;
                if (downloadedBytes > MAX_BYTES) {
                    callback(new Error("FILE_TOO_BIG"));
                    return;
                }
                callback(null, chunk);
            }
        });

        try {
            await pipeline(response.data, sizeGuard, fs.createWriteStream(sourcePath));
        } catch (err) {
            if (err.message === "FILE_TOO_BIG") {
                throw new Error("File 25MB se bari hai — koi chhoti video ya audio try karo.");
            }
            throw err;
        }

        const fileSize = (await fs.stat(sourcePath)).size;
        if (fileSize === 0) throw new Error("API ne khali file bheji, dobara try karo.");
        if (fileSize > MAX_BYTES) {
            throw new Error("File 25MB se bari hai — koi chhoti video ya audio try karo.");
        }

        await fs.move(sourcePath, cachePath, { overwrite: true });

        const typeLabel = isVideo ? "🎬 𝗩𝗜𝗗𝗘𝗢 (360p)" : "🎵 𝗔𝗨𝗗𝗜𝗢 (MP3)";
        const artist = video.author?.name || "Unknown";
        const duration = video.timestamp ? `\n⏱ 𝗗𝘂𝗿𝗮𝘁𝗶𝗼𝗻: ${video.timestamp}` : "";
        const infoMsg =
            `🖤 𝗧𝗶𝘁𝗹𝗲: ${video.title}\n` +
            `👤 𝗔𝗿𝘁𝗶𝘀𝘁: ${artist}${duration}\n\n` +
            `»»𝑶𝑾𝑵𝑬𝑹««★™  »»𝑺𝑯𝑨𝑨𝑵 𝑲𝑯𝑨𝑵««🥀\n\n` +
            `𝒀𝑬 𝑳𝑶 𝑩𝑨𝑩𝒀 𝑨𝑷𝑲𝑰 ${typeLabel} 👈`;

        await sendMessage(
            api,
            { body: infoMsg, attachment: fs.createReadStream(cachePath) },
            threadID
        );
    } catch (err) {
        console.error("[gana] Error:", err?.response?.status || "", err?.message || err);

        let errorText = err?.message || "Download fail ho gaya, dobara try karo.";
        if (err?.code === "ECONNABORTED") {
            errorText = "API ne zyada time le liya, dobara try karo.";
        } else if (err?.response?.status) {
            errorText = `API error (${err.response.status}) — dobara try karo.`;
        }

        await sendMessage(api, `❌ ${errorText}`, threadID, messageID).catch(() => null);
    } finally {
        if (processingMsg?.messageID && typeof api.unsendMessage === "function") {
            await new Promise((resolve) => {
                api.unsendMessage(processingMsg.messageID, () => resolve());
            }).catch(() => null);
        }

        await fs.remove(sourcePath).catch(() => null);
        if (cachePath) await fs.remove(cachePath).catch(() => null);
    }
};