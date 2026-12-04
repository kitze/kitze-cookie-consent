import { describe, expect, it } from "vitest";

import {
  buildTaggedShareUrl,
  campaignProperties,
  referringDomain,
} from "../src/core";

describe("referringDomain", () => {
  it("keeps only the hostname of an external referrer", () => {
    expect(
      referringDomain(
        "https://www.google.com/search?q=secret&token=x",
        "example.com"
      )
    ).toBe("www.google.com");
  });

  it("treats same-site, empty and invalid referrers as $direct", () => {
    expect(referringDomain("https://example.com/app?q=cat", "example.com")).toBe(
      "$direct"
    );
    expect(
      referringDomain("https://EXAMPLE.COM/app?q=cat", "example.com")
    ).toBe("$direct");
    expect(referringDomain("", "example.com")).toBe("$direct");
    expect(referringDomain("not a url", "example.com")).toBe("$direct");
  });
});

describe("buildTaggedShareUrl", () => {
  it("appends a clean ref parameter without leaking tokens", () => {
    expect(buildTaggedShareUrl("https://gifs.so", "/g/abc%201")).toBe(
      "https://gifs.so/g/abc%201?ref=share"
    );
    expect(buildTaggedShareUrl("https://example.com", "/post/1", "x")).toBe(
      "https://example.com/post/1?ref=x"
    );
  });
});

describe("campaignProperties", () => {
  it("extracts only allowlisted UTM parameters and drops sensitive tokens", () => {
    expect(
      campaignProperties(
        "?utm_source=x&utm_medium=social&utm_campaign=launch&token=secret&fbclid=123"
      )
    ).toStrictEqual({
      utm_source: "x",
      utm_medium: "social",
      utm_campaign: "launch",
    });
  });

  it("supports extended campaign keys, length clamping, and QA test flagging", () => {
    expect(
      campaignProperties("?utm_source=gh-verify&utm_content=hero&ref=readme", {
        includeExtended: true,
      })
    ).toStrictEqual({
      utm_source: "gh-verify",
      utm_content: "hero",
      ref: "readme",
      is_test: true,
    });

    const longVal = "a".repeat(150);
    expect(campaignProperties(`?utm_source=${longVal}`)).toStrictEqual({
      utm_source: "a".repeat(100),
    });
  });
});
