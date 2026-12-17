
const dns = require("node:dns").promises;
const net = require("node:net");

const blockedIPv4 = new net.BlockList();
const blockedIPv6 = new net.BlockList();
const globalIPv6 = new net.BlockList();

// Restricted IPv4 ranges
[
    ["0.0.0.0", 8],
    ["10.0.0.0", 8],
    ["100.64.0.0", 10],
    ["127.0.0.0", 8],
    ["169.254.0.0", 16],
    ["172.16.0.0", 12],
    ["192.0.0.0", 24],
    ["192.0.2.0", 24],
    ["192.88.99.0", 24],
    ["192.168.0.0", 16],
    ["198.18.0.0", 15],
    ["198.51.100.0", 24],
    ["203.0.113.0", 24],
    ["224.0.0.0", 4],
    ["240.0.0.0", 4]
].forEach(([address, prefix]) => {
    blockedIPv4.addSubnet(address, prefix, "ipv4");
});

// IPv6 global unicast allocation: 2000::/3
globalIPv6.addSubnet("2000::", 3, "ipv6");

// Restricted IPv6 ranges
[
    ["::", 128],
    ["::1", 128],
    ["::ffff:0:0", 96],
    ["64:ff9b::", 96],
    ["64:ff9b:1::", 48],
    ["100::", 64],
    ["2001::", 23],
    ["2001:db8::", 32],
    ["2002::", 16],
    ["fc00::", 7],
    ["fe80::", 10],
    ["ff00::", 8]
].forEach(([address, prefix]) => {
    blockedIPv6.addSubnet(address, prefix, "ipv6");
});

const isPublicAddress = (address) => {
    const family = net.isIP(address);

    if (family === 4) {
        return !blockedIPv4.check(address, "ipv4");
    }

    if (family === 6) {
        const globallyRoutable = globalIPv6.check(address, "ipv6");

        if (!globallyRoutable) {
            return false;
        }

        return !blockedIPv6.check(address, "ipv6");
    }

    return false;
};

// Resolve URL and retain validated connection addresses.
const resolveWebhookUrl = async (webhookUrl) => {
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
    const normalizedHostname = hostname.toLowerCase();

    // Reject localhost and local network hostnames.
    if (
        normalizedHostname === "localhost" ||
        normalizedHostname.endsWith(".localhost") ||
        normalizedHostname.endsWith(".local")
    ) {
        throw new Error("Local network webhook URLs are not allowed");
    }

    // Allow only standard HTTP and HTTPS ports.
    if (parsedUrl.port) {
        const port = Number(parsedUrl.port);

        if (port !== 80 && port !== 443) {
            throw new Error("Webhook URL uses a disallowed port");
        }
    }

    let addresses;

    const ipVersion = net.isIP(hostname);

    if (ipVersion) {
        addresses = [{
            address: hostname,
            family: ipVersion
        }];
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

    return {
        url: parsedUrl,
        addresses
    };
};

const validateWebhookUrl = async (webhookUrl) => {
    const result = await resolveWebhookUrl(webhookUrl);
    return result.url;
};

module.exports = {
    validateWebhookUrl,
    resolveWebhookUrl,
    isPublicAddress
};
