
const DEFAULT_TIMEOUT = 5000;
const DEFAULT_MAX_RETRIES = 2;
const DEFAULT_RETRY_DELAY = 500;

const sleep = (ms) =>
    new Promise((resolve) => setTimeout(resolve, ms));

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

    // Validate options before sending any requests
    if (!Number.isInteger(timeout) || timeout <= 0) {
        return {
            success: false,
            statusCode: null,
            attempts: 0,
            message: "Timeout must be a positive integer"
        };
    }

    if (!Number.isInteger(maxRetries) || maxRetries < 0 || maxRetries > 5) {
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

    let parsedUrl;

    try {
        parsedUrl = new URL(webhookUrl);

        if (!["http:", "https:"].includes(parsedUrl.protocol)) {
            throw new Error("Webhook URL must use HTTP or HTTPS");
        }
    } catch (error) {
        return {
            success: false,
            statusCode: null,
            attempts: 0,
            message: error.message
        };
    }

    let requestBody;

    try {
        requestBody = JSON.stringify(eventPayload);

        if (requestBody === undefined) {
            throw new Error("Webhook payload must be JSON serializable");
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

    for (let attempt = 1; attempt <= totalAttempts; attempt++) {
        let statusCode = null;
        let errorMessage = "";

        try {
            const response = await fetch(parsedUrl, {
                method: "POST",
                headers: {
                    "Content-Type": "application/json"
                },
                body: requestBody,
                signal: AbortSignal.timeout(timeout),
                redirect: "manual"
            });

            statusCode = response.status;

            // Read the response body only for successful requests.
            if (response.ok) {
                const responseBody = await response.text();

                return {
                    success: true,
                    statusCode,
                    attempts: attempt,
                    message: "Webhook delivered successfully",
                    response: responseBody
                };
            }

            errorMessage =
                `Webhook delivery failed with HTTP status ${statusCode}`;

            // Retry only temporary server errors and rate limits.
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
            errorMessage = error.message;

            if (attempt === totalAttempts) {
                return {
                    success: false,
                    statusCode,
                    attempts: attempt,
                    message: errorMessage
                };
            }
        }

        // Exponential backoff: 500ms, 1000ms, ...
        await sleep(retryDelay * 2 ** (attempt - 1));
    }
};

module.exports = {
    deliverWebhook
};
