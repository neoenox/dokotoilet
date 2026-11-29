import { beforeAll, describe, expect, test } from "vitest";
import { env } from "cloudflare:workers";

import app from "./app";
import { D1CommunityRepository } from "./d1CommunityRepository";
import { TERMINAL_STATIONS_SEED } from "../src/data/terminalStationsSeed";
import schema from "./schema.sql?raw";

beforeAll(async () => {
  const executableSchema = schema
    .split("\n")
    .filter((line) => !line.trimStart().startsWith("--"))
    .join("\n");
  const statements = executableSchema
    .split(";")
    .map((statement) => statement.trim())
    .filter(Boolean);
  for (const statement of statements) {
    await env.DB.prepare(statement).run();
  }
});

describe("Workers runtime integration", () => {
  test("executes D1 queries in workerd", async () => {
    const row = await env.DB.prepare("SELECT 1 AS value").first();
    expect(row?.value).toBe(1);
  });

  test("uses the local KV binding in workerd", async () => {
    await env.OSM_CACHE.put("runtime-smoke", "ok");
    expect(await env.OSM_CACHE.get("runtime-smoke")).toBe("ok");
  });

  test("serves community data through the real D1 binding", async () => {
    const response = await app.request(
      "https://example.test/api/community/toilets",
      {},
      env
    );
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({
      toilets: [],
      externalReviews: {},
    });
  });

  test("reports malformed D1 facility rows while retaining valid rows", async () => {
    const validId = "community-integrity-valid-test";
    const malformedId = "community-integrity-malformed-test";
    const valid = {
      id: validId,
      name: "Integrity test fixture",
      facilityType: "test",
      category: "park",
      dataSource: "community",
      lat: 35.0,
      lng: 139.0,
      address: "",
      equipmentScore: null,
      equipmentGrade: null,
      reviews: [],
      reviewCount: 0,
    };
    await env.DB.prepare("DELETE FROM community_toilets WHERE facility_id IN (?, ?)")
      .bind(validId, malformedId)
      .run();
    try {
      await env.DB.prepare(
        "INSERT INTO community_toilets (facility_id, name, category, lat, lng, address, description, data_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)"
      ).bind(
        validId,
        valid.name,
        valid.category,
        valid.lat,
        valid.lng,
        valid.address,
        "",
        JSON.stringify(valid),
        "2026-11-30T00:00:00.000Z"
      ).run();
      await env.DB.prepare(
        "INSERT INTO community_toilets (facility_id, name, category, lat, lng, address, description, data_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)"
      ).bind(
        malformedId,
        "Malformed fixture",
        "park",
        35.1,
        139.1,
        "",
        "",
        "{not-json",
        "2026-11-30T00:00:01.000Z"
      ).run();

      const response = await app.request(
        "https://example.test/api/community/toilets",
        {},
        env
      );
      expect(response.status).toBe(200);
      expect(response.headers.get("x-data-integrity-warning")).toBe(
        "malformed-community-facility-records"
      );
      expect(response.headers.get("x-malformed-community-records")).toBe("1");
      const body = await response.json();
      expect(body.integrityWarnings).toEqual({
        malformedCommunityFacilityRecords: 1,
      });
      expect(body.toilets.map((item) => item.id)).toContain(validId);
      expect(body.toilets.map((item) => item.id)).not.toContain(malformedId);
    } finally {
      await env.DB.prepare("DELETE FROM community_toilets WHERE facility_id IN (?, ?)")
        .bind(validId, malformedId)
        .run();
    }
  });
});

describe("curated manual external facilities", () => {
  const review = {
    userName: "workerd-test",
    overallScore: 4,
    cleanlinessScore: 4,
    odorScore: 4,
    suppliesScore: 4,
    comment: "初回レビューの回帰試験",
  };
  test("accepts the first review for shipped static terminal IDs", async () => {
    const response = await app.request(
      "https://example.test/api/community/toilets/terminal-shinjuku-newoman/reviews",
      { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(review) },
      env
    );
    expect(response.status).toBe(201);
    const body = await response.json();
    expect(body.facilityId).toBe("terminal-shinjuku-newoman");
    expect(body.reviewCount).toBeGreaterThan(0);
  });

  test("all 14 shipped manual seeds are known without prior D1 registration", async () => {
    const repository = new D1CommunityRepository(env.DB);
    const known = await repository.listKnownExternalFacilityIds();
    expect(TERMINAL_STATIONS_SEED).toHaveLength(14);
    for (const facility of TERMINAL_STATIONS_SEED) {
      expect(await repository.isKnownExternalFacility(facility.id)).toBe(true);
      expect(known).toContain(facility.id);
    }
    expect(await repository.isKnownExternalFacility("terminal-fabricated-1")).toBe(false);
    expect(known).not.toContain("terminal-fabricated-1");
  });

  test("continues to reject fabricated terminal facility IDs", async () => {
    const response = await app.request(
      "https://example.test/api/community/toilets/terminal-made-up-zzzzz/reviews",
      { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(review) },
      env
    );
    expect(response.status).toBe(404);
  });
});
