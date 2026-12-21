
const http = require("node:http");
const https = require("node:https");
const net = require("node:net");

const {
    resolveWebhookUrl
} = require("../utils/webhook-url-validator");

const DEFAULT_TIMEOUT = 5000;
const DEFAULT_MAX_RETRIES = 2;
const DEFAULT_RETRY_DELAY = 500;

const sleep = (ms) =>
    new Promise((resolve) => setTimeout(resolve, ms));

const requestWebhook = (
    parsedUrl,
    addresses,
    requestBody,
    timeout
) => {
    return new Promise((resolve, reject) => {
        const hostname = parsedUrl.hostname.replace(/^\[|\]$/g, "");
        const address = addresses[0];

        if (!address) {
            reject(new Error("No validated connection address available"));
            return;
        }

        const client = parsedUrl.protocol === "https:" ? https : http;

        const lookup = (requestedHostname, options, callback) => {
            if (requestedHostname !== hostname) {
                callback(new Error("Unexpected hostname lookup"));
                return;
            }

            if (options && options.all) {
                callback(null, addresses);
                return;
            }

            callback(null, address.address, address.family);
        };

        const requestOptions = {
            protocol: parsedUrl.protocol,
            hostname,
            port: parsedUrl.port || undefined,
            path: `${parsedUrl.pathname}${parsedUrl.search}`,
            method: "POST",
            headers: {
                "Content-Type": "application/json",
                "Content-Length": Buffer.byteLength(requestBody)
            },
            lookup,
            agent: false
        };

        // Preserve hostname-based TLS verification and SNI.
        if (
            parsedUrl.protocol === "https:" &&
            !net.isIP(hostname)
        ) {
            requestOptions.servername = hostname;
        }

        const request = client.request(requestOptions, (response) => {
            let responseBody = "";
            let responseSize = 0;

            response.setEncoding("utf8");

            response.on("data", (chunk) => {
                responseSize += Buffer.byteLength(chunk);

                // Keep the returned response body bounded.
                if (responseSize <= 65536) {
                    responseBody += chunk;
                }
            });

            response.on("end", () => {
                resolve({
                    statusCode: response.statusCode,
                    response: responseBody,
                    responseTruncated: responseSize > 65536
                });
            });

            response.on("error", reject);
        });

        request.setTimeout(timeout, () => {
            request.destroy(new Error("Webhook request timed out"));
        });

        request.on("error", reject);
        request.end(requestBody);
    });
};

const createWebhookDeliveryService = ({
    resolveWebhookUrlFn = resolveWebhookUrl
} = {}) => {
    const deliverWebhook = async (
        webhookUrl,
        eventPayload,
        timeout = DEFAULT_TIMEOUT,
        options = {}
    ) => {
        const {
            maxRetries = DEFAULT_MAX_RETRIES,
            retryDelay = DEFAULT_RETRY_DELAY
        } = options;

        if (!Number.isInteger(timeout) || timeout <= 0) {
            return {
                success: false,
                statusCode: null,
                attempts: 0,
                message: "Timeout must be a positive integer"
            };
        }

        if (
            !Number.isInteger(maxRetries) ||
            maxRetries < 0 ||
            maxRetries > 5
        ) {
            return {
                success: false,
                statusCode: null,
                attempts: 0,
                message: "maxRetries must be between 0 and 5"
            };
        }

        if (!Number.isInteger(retryDelay) || retryDelay < 0) {
            return {
                success: false,
                statusCode: null,
                attempts: 0,
                message: "retryDelay must be a non-negative integer"
            };
        }

        let resolved;

        try {
            resolved = await resolveWebhookUrlFn(webhookUrl);
        } catch (error) {
            return {
                success: false,
                statusCode: null,
                attempts: 0,
                message: error.message
            };
        }

        // Validate resolver output before making a network request.
        if (
            !resolved ||
            !(resolved.url instanceof URL) ||
            !["http:", "https:"].includes(resolved.url.protocol) ||
            !Array.isArray(resolved.addresses) ||
            resolved.addresses.length === 0 ||
            resolved.addresses.some((entry) => {
                if (!entry || typeof entry !== "object") {
                    return true;
                }

                const { address, family } = entry;

                return (
                    typeof address !== "string" ||
                    ![4, 6].includes(family) ||
                    net.isIP(address) !== family
                );
            })
        ) {
            return {
                success: false,
                statusCode: null,
                attempts: 0,
                message: "Webhook URL resolver returned invalid connection details"
            };
        }

        let requestBody;

        try {
            requestBody = JSON.stringify(eventPayload);

            if (requestBody === undefined) {
                throw new Error(
                    "Webhook payload must be JSON serializable"
                );
            }
        } catch (error) {
            return {
                success: false,
                statusCode: null,
                attempts: 0,
                message: error.message
            };
        }

        const totalAttempts = maxRetries + 1;
        const parsedUrl = resolved.url;
        const addresses = resolved.addresses;

        for (let attempt = 1; attempt <= totalAttempts; attempt++) {
            try {
                const response = await requestWebhook(
                    parsedUrl,
                    addresses,
                    requestBody,
                    timeout
                );

                const statusCode = response.statusCode;

                if (statusCode >= 200 && statusCode < 300) {
                    return {
                        success: true,
                        statusCode,
                        attempts: attempt,
                        message: "Webhook delivered successfully",
                        response: response.response,
                        responseTruncated: response.responseTruncated
                    };
                }

                const errorMessage =
                    `Webhook delivery failed with HTTP status ${statusCode}`;

                const retryable =
                    statusCode === 408 ||
                    statusCode === 429 ||
                    statusCode >= 500;

                if (!retryable || attempt === totalAttempts) {
                    return {
                        success: false,
                        statusCode,
                        attempts: attempt,
                        message: errorMessage
                    };
                }
            } catch (error) {
                if (attempt === totalAttempts) {
                    return {
                        success: false,
                        statusCode: null,
                        attempts: attempt,
                        message: error.message
                    };
                }
            }

            await sleep(retryDelay * 2 ** (attempt - 1));
        }
    };

    return { deliverWebhook };
};

// Default production service always uses the real URL validator.
const { deliverWebhook } = createWebhookDeliveryService();

module.exports = {
    deliverWebhook,
    createWebhookDeliveryService
};
