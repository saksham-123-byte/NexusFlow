
const { of } = require("rxjs");

const {
    map,
    filter,
    tap
} = require("rxjs/operators");

// Existing workflow data pipeline
const createWorkflowObservable = (inputData) => {
    if (!Array.isArray(inputData)) {
        throw new Error("Input data must be an array");
    }

    return of(...inputData).pipe(
        map((value) => {
            if (typeof value !== "number" || !Number.isFinite(value)) {
                throw new Error("Workflow values must be finite numbers");
            }

            return value * 2;
        }),

        filter((value) => value > 10),

        tap((value) => {
            console.log("Processed workflow value:", value);
        })
    );
};

// Telemetry processing pipeline
const createTelemetryObservable = (telemetryData) => {
    return of(telemetryData).pipe(
        map((data) => {
            if (
                !data ||
                !(data.timestamp instanceof Date) ||
                Number.isNaN(data.timestamp.getTime()) ||
                !data.metadata ||
                !data.metadata.deviceId ||
                typeof data.value !== "number" ||
                !Number.isFinite(data.value)
            ) {
                throw new Error("Invalid telemetry data for RxJS processing");
            }

            return data;
        }),

        tap((data) => {
            console.log(
                `RxJS processed telemetry from device: ${data.metadata.deviceId}`
            );
        })
    );
};

module.exports = {
    createWorkflowObservable,
    createTelemetryObservable
};
