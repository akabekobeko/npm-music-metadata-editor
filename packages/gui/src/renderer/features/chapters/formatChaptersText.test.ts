import { expect, it } from "vitest";
import { formatChaptersText } from "./formatChaptersText.js";

it("writes HH:MM:SS.mmm and the title, one chapter per line", () => {
  expect(
    formatChaptersText([
      { startMs: 0, title: "Intro" },
      { startMs: 15_000, title: "Creating a new production" },
      { startMs: 3_723_004, title: "Outro" },
    ]),
  ).toBe(
    ["00:00:00.000 Intro", "00:00:15.000 Creating a new production", "01:02:03.004 Outro", ""].join(
      "\n",
    ),
  );
});

it("returns an empty string for an empty list", () => {
  expect(formatChaptersText([])).toBe("");
});

it("writes only the time for a chapter without a title", () => {
  expect(formatChaptersText([{ startMs: 1000, title: "" }])).toBe("00:00:01.000\n");
  expect(formatChaptersText([{ startMs: 1000, title: "   " }])).toBe("00:00:01.000\n");
});

it("keeps a title with line breaks on one line", () => {
  expect(formatChaptersText([{ startMs: 0, title: " One \r\n Two\nThree " }])).toBe(
    "00:00:00.000 One Two Three\n",
  );
});
