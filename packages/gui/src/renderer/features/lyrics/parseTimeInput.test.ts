import { expect, it } from "vitest";
import { formatTimeInput, parseTimeInput } from "./parseTimeInput.js";

it("parses mm:ss.SSS", () => {
  expect(parseTimeInput("01:23.500")).toBe(83_500);
});

it("parses mm:ss without fractions", () => {
  expect(parseTimeInput("01:23")).toBe(83_000);
});

it("parses bare seconds", () => {
  expect(parseTimeInput("12.250")).toBe(12_250);
});

it("rejects out-of-range seconds", () => {
  expect(parseTimeInput("00:75.000")).toBeNull();
});

it("rejects unparseable strings", () => {
  expect(parseTimeInput("foo")).toBeNull();
  expect(parseTimeInput("")).toBeNull();
});

it("formatTimeInput round-trips parseTimeInput", () => {
  const ms = 12_345_678;
  expect(parseTimeInput(formatTimeInput(ms))).toBe(ms);
});

it("formatTimeInput pads each component", () => {
  expect(formatTimeInput(0)).toBe("00:00.000");
  expect(formatTimeInput(5)).toBe("00:00.005");
});

it("parses h:mm:ss with and without fractions", () => {
  expect(parseTimeInput("1:02:03")).toBe(3_723_000);
  expect(parseTimeInput("01:02:03.500")).toBe(3_723_500);
  expect(parseTimeInput("0:00:15.5")).toBe(15_500);
  expect(parseTimeInput("100:00:00")).toBe(360_000_000);
});

it("rejects out-of-range minutes or seconds in h:mm:ss", () => {
  expect(parseTimeInput("1:60:00")).toBeNull();
  expect(parseTimeInput("1:00:60")).toBeNull();
});

it("still reads mm:ss:SSS, with a colon before a three-digit fraction", () => {
  expect(parseTimeInput("01:23:500")).toBe(83_500);
});

it("keeps minutes unconstrained in mm:ss", () => {
  expect(parseTimeInput("90:00")).toBe(5_400_000);
  expect(parseTimeInput("125:30.250")).toBe(7_530_250);
});

it("parses bare seconds without a fraction", () => {
  expect(parseTimeInput("90")).toBe(90_000);
});

it("ignores surrounding whitespace", () => {
  expect(parseTimeInput("  1:02:03  ")).toBe(3_723_000);
});
