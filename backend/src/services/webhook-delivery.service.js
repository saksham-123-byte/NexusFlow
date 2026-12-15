
const DEFAULT_TIMEOUT = 5000;

// Deliver an event to a configured webhook URL
const deliverWebhook = async (
    webhookUrl,
    eventPayload,
    timeout = DEFAULT_TIMEOUT
) => {
    try {
        // Validate webhook URL
        const parsedUrl = new URL(webhookUrl);

        if (!["http:", "https:"].includes(parsedUrl.protocol)) {
            throw new Error("Webhook URL must use HTTP or HTTPS");
        }

        // Send webhook event using HTTP POST
        const response = await fetch(parsedUrl, {
            method: "POST",
            headers: {
                "Content-Type": "application/json"
            },
            body: JSON.stringify(eventPayload),
            signal: AbortSignal.timeout(timeout)
        });

        const responseBody = await response.text();

        if (!response.ok) {
            throw new Error(
                `Webhook delivery failed with HTTP status ${response.status}`
            );
        }

        return {
            success: true,
            statusCode: response.status,
            message: "Webhook delivered successfully",
            response: responseBody
        };
    } catch (error) {
        return {
            success: false,
            statusCode: null,
            message: error.message
        };
    }
};

module.exports = {
    deliverWebhook
};
