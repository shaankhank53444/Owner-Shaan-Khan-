module.exports.config = {
        name: "uns",
        version: "1.0.2",
        hasPermssion: 0,
        credits: "Shaan Khan",
        description: "Unsend bot message on reply",
        commandCategory: "system",
        usages: "reply to bot message + uns",
        cooldowns: 0
};

module.exports.languages = {
        "vi": {
                "returnCant": "Không thể gỡ tin nhắn của người khác.",
                "missingReply": "Hãy reply tin nhắn cần gỡ."
        },
        "en": {
                "returnCant": "Can't unsend message from another user.",
                "missingReply": "Reply to the bot message you want to unsend."
        }
};

module.exports.run = async function({ api, event, getText }) {
        if (event.type !== "message_reply" || !event.messageReply) {
                return api.sendMessage(getText("missingReply"), event.threadID, event.messageID);
        }

        if (String(event.messageReply.senderID) !== String(api.getCurrentUserID())) {
                return api.sendMessage(getText("returnCant"), event.threadID, event.messageID);
        }

        try {
                await api.setMessageReaction("⌛", event.messageID, () => {}, true);
                await api.unsendMessage(event.messageReply.messageID);
                return api.setMessageReaction("✅", event.messageID, () => {}, true);
        } catch (err) {
                return api.sendMessage(`Unsend failed: ${err.message || err}`, event.threadID, event.messageID);
        }
};
