import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import type { GroupView } from "@/lib/groups/service";
import type { CartSnapshot } from "@/lib/commerce/cart";

const BASE =
  process.env.EVAL_BASE_URL ||
  process.env.APP_BASE_URL ||
  "http://localhost:3000";

type Body = Record<string, unknown>;

async function request(
  path: string,
  token?: string,
  body?: Body
) {
  const headers: Record<string, string> = {};

  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  if (body !== undefined) {
    headers["Content-Type"] = "application/json";
  }

  const response = await fetch(new URL(path, BASE), {
    method: body === undefined ? "GET" : "POST",
    headers,
    body:
      body === undefined
        ? undefined
        : JSON.stringify(body),
    signal: AbortSignal.timeout(30000),
  });

  const data = await response.json();

  return {
    status: response.status,
    data,
  };
}

async function ok<T>(
  path: string,
  token?: string,
  body?: Body
): Promise<T> {
  const result = await request(path, token, body);

  assert.ok(
    result.status >= 200 && result.status < 300,
    `${path}: HTTP ${result.status} ${
      result.data?.error?.message || ""
    }`
  );

  return result.data as T;
}

async function reject(
  path: string,
  token?: string,
  body?: Body,
  expected = [400, 403, 404, 409, 422]
) {
  const result = await request(path, token, body);

  assert.ok(
    expected.includes(result.status),
    `Expected rejection from ${path}, received HTTP ${result.status}`
  );
}

async function createUser(
  diet: string,
  allergens: string[],
  city = "Bengaluru"
) {
  const result = await ok<{ token: string }>(
    "/api/eval/token",
    undefined,
    {
      diet,
      allergens,
      city,
      budget: 1000,
    }
  );

  assert.ok(result.token);

  return result.token;
}

function action<T>(token: string, body: Body) {
  return ok<T>("/api/groups", token, body);
}

function detail(token: string, id: string) {
  return ok<GroupView>(
    `/api/groups?group_id=${id}`,
    token
  );
}

async function main() {
  await reject(
    "/api/groups",
    undefined,
    undefined,
    [401]
  );

  console.log("PASS: Group API requires authentication");

  const host = await createUser("veg", ["peanut"]);
  const guest = await createUser("jain", []);
  const outsider = await createUser("veg", []);
  const otherCity = await createUser("veg", [], "Mumbai");

  const created = await action<{
    group: GroupView;
    invite_code: string;
  }>(host, {
    action: "create",
    title: "Integration test lunch",
    max_total: 1000,
  });

  const id = created.group.id;

  assert.equal(created.group.status, "OPEN");
  assert.equal(created.group.is_host, true);
  assert.equal(created.group.members.length, 1);
  assert.equal(created.group.total, 0);

  console.log("PASS: Host creates an isolated group");

  await reject(
    `/api/groups?group_id=${id}`,
    outsider,
    undefined,
    [403, 404]
  );

  console.log("PASS: Non-members cannot access group details");

  await reject("/api/groups", otherCity, {
    action: "join",
    invite_code: created.invite_code,
  });

  console.log("PASS: Different-city participant cannot join");

  const rotated = await action<{ invite_code: string }>(
    host,
    {
      action: "invite",
      group_id: id,
    }
  );

  assert.notEqual(
    rotated.invite_code,
    created.invite_code
  );

  await reject("/api/groups", outsider, {
    action: "join",
    invite_code: created.invite_code,
  });

  console.log("PASS: Rotating invitation invalidates old code");

  await action<GroupView>(guest, {
    action: "join",
    invite_code: rotated.invite_code,
  });

  let group = await detail(host, id);

  assert.equal(group.members.length, 2);
  assert.equal(group.constraints.diet, "jain");
  assert.ok(
    group.constraints.exclude_allergens?.includes("peanut")
  );

  console.log("PASS: Shared restrictions combine both profiles");

  type SearchDish = {
    id: string;
    name: string;
    price: number;
    veg_type: string;
    jain_friendly: boolean;
    allergens: string[];
    orderable: boolean;
  };

  const search = await action<{
    dishes: SearchDish[];
  }>(host, {
    action: "search",
    group_id: id,
    query: "",
  });

  assert.ok(search.dishes.length > 0);

  for (const dish of search.dishes) {
    assert.equal(dish.veg_type, "veg");
    assert.equal(dish.jain_friendly, true);
    assert.equal(dish.orderable, true);
    assert.ok(!dish.allergens.includes("peanut"));
    assert.ok(dish.price <= 1000);
  }

  const choice = search.dishes.find(
    dish => dish.price > 20 && dish.price * 2 <= 1000
  );

  assert.ok(choice, "Expected a suitable shared dish");

  console.log("PASS: Group search respects shared restrictions");

  const restaurants = JSON.parse(
    await readFile(
      "data/twiggy_genie_v1/restaurants.json",
      "utf8"
    )
  ) as {
    id: string;
    city: string;
    is_open: boolean;
  }[];

  const dishes = JSON.parse(
    await readFile(
      "data/twiggy_genie_v1/dishes.json",
      "utf8"
    )
  ) as {
    id: string;
    restaurant_id: string;
    veg_type: string;
    allergens: string[];
  }[];

  const openRestaurants = new Set(
    restaurants
      .filter(r => r.city === "Bengaluru" && r.is_open)
      .map(r => r.id)
  );

  const forbiddenMeat = dishes.find(
    d =>
      openRestaurants.has(d.restaurant_id) &&
      d.veg_type === "nonveg"
  );

  assert.ok(forbiddenMeat);

  await reject("/api/groups", host, {
    action: "set_item",
    group_id: id,
    dish_id: forbiddenMeat.id,
    quantity: 1,
  });

  const forbiddenPeanut = dishes.find(
    d =>
      openRestaurants.has(d.restaurant_id) &&
      d.allergens.includes("peanut")
  );

  assert.ok(forbiddenPeanut);

  await reject("/api/groups", guest, {
    action: "set_item",
    group_id: id,
    dish_id: forbiddenPeanut.id,
    quantity: 1,
  });

  assert.equal((await detail(host, id)).total, 0);

  console.log("PASS: Unsafe direct item additions are rejected");

  for (const token of [host, guest]) {
    await action<GroupView>(token, {
      action: "set_item",
      group_id: id,
      dish_id: choice.id,
      quantity: 1,
    });
  }

  group = await detail(host, id);

  assert.equal(group.items.length, 2);
  assert.equal(group.total, choice.price * 2);

  console.log("PASS: Multiple members contribute independently");

  await action<GroupView>(guest, {
    action: "set_item",
    group_id: id,
    dish_id: choice.id,
    quantity: 0,
  });

  group = await detail(host, id);

  assert.equal(group.items.length, 1);
  assert.equal(group.items[0].is_mine, true);
  assert.equal(group.total, choice.price);

  console.log("PASS: Members cannot remove another member's contribution");

  await action<GroupView>(guest, {
    action: "set_item",
    group_id: id,
    dish_id: choice.id,
    quantity: 1,
  });

  await reject("/api/groups", guest, {
    action: "set_item",
    group_id: id,
    dish_id: choice.id,
    quantity: Math.floor(1000 / choice.price) + 1,
  });

  assert.equal(
    (await detail(host, id)).total,
    choice.price * 2
  );

  console.log("PASS: Group budget is enforced atomically");

  for (const operation of ["transfer", "invite", "cancel"]) {
    await reject(
      "/api/groups",
      guest,
      {
        action: operation,
        group_id: id,
      },
      [403]
    );
  }

  console.log("PASS: Host-only actions enforce authorization");

  await ok("/api/cart", host, {
    operation: "add",
    dish_id: choice.id,
    quantity: 1,
  });

  await reject("/api/groups", host, {
    action: "transfer",
    group_id: id,
  });

  const personalCart = await ok<CartSnapshot>(
    "/api/cart",
    host
  );

  assert.equal(personalCart.total, choice.price);

  console.log("PASS: Transfer cannot overwrite a personal cart");

  await ok("/api/cart", host, {
    operation: "clear",
  });

  const transferred = await action<{
    group: GroupView;
    cart: CartSnapshot;
  }>(host, {
    action: "transfer",
    group_id: id,
  });

  assert.equal(
    transferred.group.status,
    "TRANSFERRED"
  );

  assert.equal(transferred.cart.items.length, 1);
  assert.equal(transferred.cart.items[0].quantity, 2);
  assert.equal(transferred.cart.total, choice.price * 2);
  assert.equal(transferred.cart.constraints.diet, "jain");
  assert.equal(transferred.cart.constraints.max_total, 1000);

  assert.ok(
    transferred.cart.constraints.exclude_allergens?.includes(
      "peanut"
    )
  );

  assert.equal(transferred.cart.violations.length, 0);

  console.log("PASS: Group transfers into host cart with shared restrictions");

  const guestCart = await ok<CartSnapshot>(
    "/api/cart",
    guest
  );

  assert.equal(guestCart.total, 0);

  const beforeCheckout = await ok<{ orders: unknown[] }>(
    "/api/orders",
    host
  );

  assert.equal(beforeCheckout.orders.length, 0);

  console.log("PASS: Transfer does not place an order or modify guest cart");

  await reject("/api/groups", host, {
    action: "transfer",
    group_id: id,
  });

  await reject("/api/groups", guest, {
    action: "set_item",
    group_id: id,
    dish_id: choice.id,
    quantity: 3,
  });

  console.log("PASS: Transferred group is immutable");

  const preview = await ok<{
    confirmation_id: string;
    requires_user_confirmation: boolean;
    cart: CartSnapshot;
  }>("/api/orders/preview", host, {});

  assert.equal(preview.requires_user_confirmation, true);
  assert.equal(preview.cart.total, choice.price * 2);

  await reject(
    "/api/orders/place",
    guest,
    {
      confirmation_id: preview.confirmation_id,
    },
    [403, 404, 409]
  );

  console.log("PASS: Group checkout requires host-owned confirmation");

  const order = await ok<{
    order_id: string;
    status: string;
    total: number;
  }>("/api/orders/place", host, {
    confirmation_id: preview.confirmation_id,
  });

  assert.ok(order.order_id);
  assert.equal(order.status, "PLACED");
  assert.equal(order.total, choice.price * 2);

  assert.equal(
    (await ok<CartSnapshot>("/api/cart", host)).total,
    0
  );

  assert.equal(
    (
      await ok<{ orders: unknown[] }>(
        "/api/orders",
        guest
      )
    ).orders.length,
    0
  );

  console.log("PASS: Confirmed group order placed successfully");

  console.log(
    "\nAll group ordering integration checks passed"
  );
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
