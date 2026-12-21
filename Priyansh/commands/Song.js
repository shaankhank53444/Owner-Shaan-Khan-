const fs = require("fs-extra");
const path = require("path");
const axios = require("axios");
const yts = require("yt-search");

// Jannat ki SavenNow API — direct file download endpoint
const API_BASE = "https://yt-mian-amir.vercel.app";
const DOWNLOAD_API = `${API_BASE}/api/file`;
const MAX_BYTES = 24_000_000; // Messenger ki ~25MB limit se thora kam

module.exports.config = {
    name: "song",
    version: "5.3.1",
    hasPermssion: 0,
    credits: "Shaan Khan",
    description: "YouTube se MP3 Audio ya 360p Video download (SavenNow API)",
    commandCategory: "Media",
    usages: ".song [song name] | .song [song name] video | song [song name]",
    cooldowns: 5
};

function sleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
}

function getFilenameFromResponse(response) {
    const disposition = response.headers["content-disposition"] || "";
    const filename = disposition.match(/filename\*?=(?:UTF-8''|")?([^";]+)/i)?.[1];
    if (!filename) return "";

    try {
        return decodeURIComponent(filename.replace(/"/g, ""));
    } catch (_) {
        return filename.replace(/"/g, "");
    }
}

function getExtensionFromResponse(response, fallback) {
    const filename = getFilenameFromResponse(response);
    const extension = path.extname(filename).slice(1).toLowerCase().replace(/[^a-z0-9]/g, "");
    if (extension) return extension;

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

// Kuch bot frameworks callback nahi chalate, is liye timeout bhi rakha hai
// taake command hamesha ke liye atak na jaye.
function sendMessage(api, message, threadID, messageID = null, timeoutMs = 120000) {
    return new Promise((resolve, reject) => {
        let settled = false;
        const timer = setTimeout(() => {
            if (!settled) {
                settled = true;
                resolve(null);
            }
        }, timeoutMs);

        try {
            const callback = (err, info) => {
                if (settled) return;
                settled = true;
                clearTimeout(timer);
                if (err) reject(err);
                else resolve(info);
            };

            if (messageID) {
                api.sendMessage(message, threadID, callback, messageID);
            } else {
                api.sendMessage(message, threadID, callback);
            }
        } catch (err) {
            if (!settled) {
                settled = true;
                clearTimeout(timer);
                reject(err);
            }
        }
    });
}

function isValidMedia(buffer, format) {
    if (!buffer || buffer.length < 12) return false;

    const head = buffer.subarray(0, 64).toString("utf8").trimStart().toLowerCase();
    if (head.startsWith("<!doctype") || head.startsWith("<html") || head.startsWith("{")) {
        return false;
    }

    if (format === "mp3") {
        const hasId3 = buffer.subarray(0, 3).toString("ascii") === "ID3";
        const hasFrameSync = buffer[0] === 0xff && (buffer[1] & 0xe0) === 0xe0;
        return hasId3 || hasFrameSync;
    }

    if (["360", "480", "720", "1080", "4k", "8k"].includes(format)) {
        return buffer.subarray(4, 8).toString("ascii") === "ftyp";
    }

    return true;
}

async function downloadFromApi(videoUrl, format) {
    const downloadUrl =
        `${DOWNLOAD_API}?url=${encodeURIComponent(videoUrl)}&format=${format}`;

    let lastError = null;

    // API kabhi kabhi pehli dafa 502 de deti hai (serverless browser job).
    // Is liye 3 dafa try karo; dusri try se pehle cache refresh kar do.
    for (let attempt = 1; attempt <= 4; attempt++) {
        try {
            if (attempt > 1) {
                await axios({
                    url: `${API_BASE}/api/link?url=${encodeURIComponent(videoUrl)}&format=${format}&refresh=1`,
                    method: "GET",
                    headers: { "Accept": "application/json" },
                    timeout: 300000,
                    validateStatus: () => true
                }).catch(() => null);
            }

            const response = await axios({
                url: downloadUrl,
                method: "GET",
                responseType: "arraybuffer",
                headers: {
                    "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
                    "Accept": "*/*"
                },
                timeout: 300000,
                maxRedirects: 5,
                maxContentLength: MAX_BYTES,
                maxBodyLength: MAX_BYTES,
                validateStatus: (status) => status >= 200 && status < 300
            });

            const buffer = Buffer.from(response.data);
            const contentType = String(response.headers["content-type"] || "").toLowerCase();

            if (contentType.includes("text/html") || contentType.includes("application/json")) {
                throw new Error("API se file nahi mili, dobara try karo.");
            }
            if (!buffer.length) {
                throw new Error("API ne khali file bheji, dobara try karo.");
            }
            if (!isValidMedia(buffer, format)) {
                // API kabhi ad/redirect HTML ko mp3/mp4 keh kar bhej deti hai.
                // Aisi file Messenger par nahi bhejni; refresh karke retry hoga.
                throw new Error("API ne ghalat file bheji, dobara try kar raha hun.");
            }
            if (buffer.length > MAX_BYTES) {
                const tooBig = new Error("File 25MB se bari hai — koi chhoti video ya audio try karo.");
                tooBig.code = "
