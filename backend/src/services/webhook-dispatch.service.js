const {
    deliverWebhook
} = require("./webhook-delivery.service");

// Create a dispatcher with injectable configuration and delivery functions.
const createWebhookDispatchService = ({
    getActiveWebhooksFn,
    deliverWebhookFn = deliverWebhook
} = {}) => {
    if (typeof getActiveWebhooksFn !== "function") {
        throw new Error("getActiveWebhooksFn must be a function");
    }

    const dispatchWebhookEvent = async (eventType, eventPayload) => {
        if (
            typeof eventType !== "string" ||
            eventType.trim().length === 0
        ) {
            throw new Error("Event type must be a non-empty string");
        }

        if (
            !eventPayload ||
            typeof eventPayload !== "object" ||
            Array.isArray(eventPayload)
        ) {
            throw new Error("Event payload must be a valid object");
        }

        // Retrieve configurations matching this event type.
        // The configuration provider must return active webhooks only.
        const webhooks = await getActiveWebhooksFn(eventType);

        if (!Array.isArray(webhooks)) {
            throw new Error("Active webhook configurations must be an array");
        }

        // Deliver independently so one failure does not stop other deliveries.
        const results = await Promise.all(
            webhooks.map(async (webhook) => {
                const webhookId = webhook?._id
                    ? String(webhook._id)
                    : webhook?.id
                        ? String(webhook.id)
                        : null;

                if (
                    !webhook ||
                    typeof webhook.url !== "string" ||
                    webhook.url.trim().length === 0
                ) {
                    return {
                        webhookId,
                        success: false,
                        attempts: 0,
                        statusCode: null,
                        message: "Webhook configuration has an invalid URL"
                    };
                }

                try {
                    const delivery = await deliverWebhookFn(
                        webhook.url,
                        eventPayload
                    );

                    return {
                        webhookId,
                        success: delivery.success === true,
                        attempts: delivery.attempts ?? 0,
                        statusCode: delivery.statusCode ?? null,
                        message: delivery.message
                    };
                } catch (error) {
                    return {
                        webhookId,
                        success: false,
                        attempts: 0,
                        statusCode: null,
                        message: error.message
                    };
                }
            })
        );

        const successfulDeliveries = results.filter(
            (result) => result.success
        ).length;

        return {
            eventType,
            totalWebhooks: results.length,
            successfulDeliveries,
            failedDeliveries: results.length - successfulDeliveries,
            results
        };
    };

    return { dispatchWebhookEvent };
};

module.exports = {
    createWebhookDispatchService
};
