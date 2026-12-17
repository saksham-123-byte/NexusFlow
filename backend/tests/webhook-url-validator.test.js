
const test = require("node:test");
const assert = require("node:assert/strict");

const {
    validateWebhookUrl,
    isPublicAddress
} = require("../src/utils/webhook-url-validator");

// Test 1: Public IPv4 address
test("Should allow public IPv4 addresses", () => {
    assert.equal(isPublicAddress("8.8.8.8"), true);
});

// Test 2: Private IPv4 address
test("Should reject private IPv4 addresses", () => {
    assert.equal(isPublicAddress("192.168.1.1"), false);
    assert.equal(isPublicAddress("10.0.0.1"), false);
    assert.equal(isPublicAddress("172.16.0.1"), false);
});

// Test 3: Loopback address
test("Should reject loopback addresses", () => {
    assert.equal(isPublicAddress("127.0.0.1"), false);
    assert.equal(isPublicAddress("::1"), false);
});

// Test 4: Public IPv6 address
test("Should allow public IPv6 addresses", () => {
    assert.equal(isPublicAddress("2001:4860:4860::8888"), true);
});

// Test 5: Restricted IPv6 address
test("Should reject restricted IPv6 addresses", () => {
    assert.equal(isPublicAddress("fc00::1"), false);
    assert.equal(isPublicAddress("fe80::1"), false);
});

// Test 6: Reject localhost hostname
test("Should reject localhost webhook URLs", async () => {
    await assert.rejects(
        validateWebhookUrl("http://localhost:3000/webhook"),
        /Local network/
    );
});

// Test 7: Reject unsupported protocols
test("Should reject unsupported protocols", async () => {
    await assert.rejects(
        validateWebhookUrl("ftp://example.com/webhook"),
        /HTTP or HTTPS/
    );
});

// Test 8: Reject URL credentials
test("Should reject URLs containing credentials", async () => {
    await assert.rejects(
        validateWebhookUrl("https://user:pass@example.com/webhook"),
        /credentials/
    );
});

// Test 9: Reject invalid URLs
test("Should reject malformed URLs", async () => {
    await assert.rejects(
        validateWebhookUrl("not-a-valid-url"),
        /Invalid webhook URL/
    );
});
