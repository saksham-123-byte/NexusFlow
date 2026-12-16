
const dns = require("node:dns").promises;
const net = require("node:net");

// Check whether an IPv4 address belongs to a restricted range.
const isPrivateIPv4 = (address) => {
    const parts = address.split(".").map(Number);

    if (parts.length !== 4 || parts.some(
        (part) => !Number.isInteger(part) || part < 0 || part > 255
    )) {
        return true;
    }

    const [a, b] = parts;

    return (
        a === 0 ||
        a === 10 ||
        a === 127 ||
        (a === 100 && b >= 64 && b <= 127) ||
        (a === 169 && b === 254) ||
        (a === 172 && b >= 16 && b <= 31) ||
        (a === 192 && b === 168) ||
        (a === 198 && (b === 18 || b === 19)) ||
        a >= 224
    );
};

// Check whether an IPv6 address belongs to a restricted range.
const isPrivateIPv6 = (address) => {
    const normalized = address.toLowerCase();

    return (
        normalized === "::" ||
        normalized === "::1" ||
        normalized.startsWith("fc") ||
        normalized.startsWith("fd") ||
        normalized.startsWith("fe8") ||
        normalized.startsWith("fe9") ||
        normalized.startsWith("fea") ||
        normalized.startsWith("feb") ||
        normalized.startsWith("ff")
    );
};

const isPublicAddress = (address) => {
    const version = net.isIP(address);

    if (version === 4) {
        return !isPrivateIPv4(address);
    }

    if (version === 6) {
        return !isPrivateIPv6(address);
    }

    return false;
};

const validateWebhookUrl = async (webhookUrl) => {
    let parsedUrl;

    try {
        parsedUrl = new URL(webhookUrl);
    } catch {
        throw new Error("Invalid webhook URL");
    }

    if (!["http:", "https:"].includes(parsedUrl.protocol)) {
        throw new Error("Webhook URL must use HTTP or HTTPS");
    }

    if (parsedUrl.username || parsedUrl.password) {
        throw new Error("Webhook URL must not contain credentials");
    }

    const hostname = parsedUrl.hostname.replace(/^\[|\]$/g, "");

    if (hostname.toLowerCase() === "localhost") {
        throw new Error("Localhost webhook URLs are not allowed");
    }

    const ipVersion = net.isIP(hostname);

    let addresses;

    if (ipVersion) {
        addresses = [{ address: hostname, family: ipVersion }];
    } else {
        try {
            addresses = await dns.lookup(hostname, {
                all: true,
                verbatim: true
            });
        } catch {
            throw new Error("Webhook hostname could not be resolved");
        }
    }

    if (
        addresses.length === 0 ||
        addresses.some(({ address }) => !isPublicAddress(address))
    ) {
        throw new Error(
            "Webhook URL resolves to a restricted network address"
        );
    }

    return parsedUrl;
};

module.exports = {
    validateWebhookUrl,
    isPublicAddress
};
