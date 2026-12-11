
const test = require("node:test");
const assert = require("node:assert/strict");
const { lastValueFrom } = require("rxjs");

const {
    createTelemetryObservable
} = require("../src/services/rxjs.service");

const createValidTelemetry = (overrides = {}) => ({
    timestamp: new Date("2026-12-11T10:00:00.000Z"),
    metadata: {
        deviceId: "device-101",
        sensorType: "temperature",
        source: "sensor"
    },
    value: 28.5,
    unit: "Celsius",
    status: "active",
    ...overrides
});

test("should process valid telemetry without changing its data", async () => {
    const telemetry = createValidTelemetry();

    const result = await lastValueFrom(
        createTelemetryObservable(telemetry)
    );

    assert.deepEqual(result, telemetry);
});

test("should preserve inactive telemetry records", async () => {
    const telemetry = createValidTelemetry({
        status: "inactive"
    });

    const result = await lastValueFrom(
        createTelemetryObservable(telemetry)
    );

    assert.deepEqual(result, telemetry);
});

test("should reject invalid timestamp", async () => {
    const telemetry = createValidTelemetry({
        timestamp: "invalid-date"
    });

    await assert.rejects(
        lastValueFrom(createTelemetryObservable(telemetry)),
        /Invalid telemetry data/
    );
});

test("should reject non-numeric telemetry value", async () => {
    const telemetry = createValidTelemetry({
        value: "28.5"
    });

    await assert.rejects(
        lastValueFrom(createTelemetryObservable(telemetry)),
        /Invalid telemetry data/
    );
});

test("should reject missing device metadata", async () => {
    const telemetry = createValidTelemetry({
        metadata: null
    });

    await assert.rejects(
        lastValueFrom(createTelemetryObservable(telemetry)),
        /Invalid telemetry data/
    );
});
