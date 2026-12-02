// Prints deterministic password/PIN hashes for the SQL seed file.
// Usage: node scripts/hash.mjs
const enc = new TextEncoder();
const toHex = (b) => Array.from(new Uint8Array(b)).map((x) => x.toString(16).padStart(2, "0")).join("");
async function hash(secret, saltHex, iterations) {
  const salt = Uint8Array.from(saltHex.match(/../g).map((x) => parseInt(x, 16)));
  const key = await crypto.subtle.importKey("raw", enc.encode(secret), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", salt, iterations, hash: "SHA-256" },
    key,
    256,
  );
  return `pbkdf2$${iterations}$${saltHex}$${toHex(bits)}`;
}
const SALT_OWNER = "0f1e2d3c4b5a69788796a5b4c3d2e1f0";
const SALT_CASHIER = "1f2e3d4c5b6a79888796a5b4c3d2e1f0";
console.log("OWNER_PASSWORD=" + (await hash("Admin@123", SALT_OWNER, 210000)));
console.log("OWNER_PIN=" + (await hash("1234", SALT_OWNER, 100000)));
console.log("CASHIER_PASSWORD=" + (await hash("Cashier@123", SALT_CASHIER, 210000)));
console.log("CASHIER_PIN=" + (await hash("1234", SALT_CASHIER, 100000)));
