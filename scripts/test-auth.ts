import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

const BASE = process.env.TEST_BASE_URL || "http://localhost:3000";

type ResultBody = {
  token?: string;
  user?: {
    id: string;
    email: string;
    diet: string;
    allergens: string[];
    city: string;
    budget: number;
  };
  error?: string;
  cart_cleared?: boolean;
};

async function request(
  path: string,
  method = "GET",
  body?: object,
  headers: Record<string, string> = {}
) {
  const response = await fetch(`${BASE}${path}`, {
    method,
    headers: {
      "Content-Type": "application/json",
      ...headers,
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });

  const data = await response.json() as ResultBody;

  return {
    status: response.status,
    data,
    cookie: response.headers.get("set-cookie"),
  };
}

function bearer(token: string) {
  return { Authorization: `Bearer ${token}` };
}

async function main() {
  const profile = {
    diet: "veg",
    allergens: ["peanut"],
    city: "Bengaluru",
    budget: 500,
  };

  const first = await request("/api/eval/token", "POST", profile);
  const second = await request("/api/eval/token", "POST", profile);

  assert.equal(first.status, 200);
  assert.equal(second.status, 200);
  assert.ok(first.data.token);
  assert.ok(second.data.token);
  assert.notEqual(first.data.token, second.data.token);

  const accountA = await request(
    "/api/profile", "GET", undefined, bearer(first.data.token)
  );

  const accountB = await request(
    "/api/profile", "GET", undefined, bearer(second.data.token)
  );

  assert.equal(accountA.status, 200);
  assert.equal(accountB.status, 200);
  assert.ok(accountA.data.user);
  assert.ok(accountB.data.user);
  assert.notEqual(accountA.data.user.id, accountB.data.user.id);
  assert.equal(accountA.data.user.diet, "veg");
  assert.deepEqual(accountA.data.user.allergens, ["peanut"]);
  assert.equal(accountA.data.user.budget, 500);

  console.log("PASS: Fresh evaluation users and correct profiles");

  const unauthorized = await request("/api/profile");
  assert.equal(unauthorized.status, 401);

  const invalidToken = await request(
    "/api/profile", "GET", undefined, bearer("x".repeat(43))
  );
  assert.equal(invalidToken.status, 401);

  console.log("PASS: Missing and invalid token rejection");

  const invalidDiet = await request("/api/eval/token", "POST", {
    ...profile, diet: "invalid",
  });

  assert.equal(invalidDiet.status, 400);

  console.log("PASS: Invalid profile rejection");

  const email = `test-${randomUUID()}@example.invalid`;
  const password = `Test-${randomUUID()}`;

  const signupBody = {
    ...profile,
    email,
    password,
    display_name: "Integration Test User",
    address: "Test delivery address, Bengaluru",
  };

  const signup = await request("/api/auth/signup", "POST", signupBody);

  assert.equal(signup.status, 201);
  assert.ok(signup.data.user);
  assert.ok(signup.cookie?.includes("HttpOnly"));

  console.log("PASS: Signup and HTTP-only cookie");

  const duplicate = await request("/api/auth/signup", "POST", signupBody);
  assert.equal(duplicate.status, 409);

  console.log("PASS: Duplicate email rejection");

  const wrongPassword = await request("/api/auth/login", "POST", {
    email, password: `Incorrect-${randomUUID()}`,
  });
  assert.equal(wrongPassword.status, 401);

  const login = await request("/api/auth/login", "POST", {
    email, password,
  });

  assert.equal(login.status, 200);
  assert.ok(login.cookie);

  const cookie = login.cookie.split(";")[0];

  console.log("PASS: Correct and incorrect password handling");

  const authenticated = await request(
    "/api/profile", "GET", undefined, { Cookie: cookie }
  );

  assert.equal(authenticated.status, 200);
  assert.equal(authenticated.data.user?.email, email);

  const updated = await request(
    "/api/profile", "PATCH", { budget: 650 }, { Cookie: cookie }
  );

  assert.equal(updated.status, 200);
  assert.equal(updated.data.user?.budget, 650);

  console.log("PASS: Profile access and budget update");

  const external = await request(
    "/api/auth/token", "POST", undefined, { Cookie: cookie }
  );

  assert.equal(external.status, 200);
  assert.ok(external.data.token);

  const externalProfile = await request(
    "/api/profile", "GET", undefined, bearer(external.data.token)
  );
  assert.equal(externalProfile.data.user?.id, signup.data.user.id);

  console.log("PASS: MCP bearer token issuance");

  const revoked = await request(
    "/api/auth/logout", "POST", undefined, bearer(external.data.token)
  );
  assert.equal(revoked.status, 200);

  const revokedCheck = await request(
    "/api/profile", "GET", undefined, bearer(external.data.token)
  );
  assert.equal(revokedCheck.status, 401);

  const logout = await request(
    "/api/auth/logout", "POST", undefined, { Cookie: cookie }
  );
  assert.equal(logout.status, 200);

  const loggedOut = await request(
    "/api/profile", "GET", undefined, { Cookie: cookie }
  );
  assert.equal(loggedOut.status, 401);

  console.log("PASS: Token revocation and logout");

  console.log("All authentication integration checks passed");
}

main().catch(error => {
  console.error("Authentication tests failed:", error.message);
  process.exitCode = 1;
});
