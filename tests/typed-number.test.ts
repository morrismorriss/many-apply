import { describe, expect, it } from "vitest";
import { typedNumber } from "../src/lib/util";

describe("amounts typed by hand", () => {
  it.each([
    ["", null], ["  ", null], ["0", 0], ["1,234.5", 1234.5], ["$5,000", 5000], ["500 USD", 500], ["12 500", 12500],
    ["1.", 1], [".5", 0.5], ["-20", -20], ["5k", 5000], ["1.5m", 1_500_000],
  ])("reads %j", (typed, n) => expect(typedNumber(typed)).toBe(n));

  it.each(["tbd", "-", ".", "$", "5-10", "5,000 - 10,000", "1.2.3"])("doesn't guess at %j", (typed) =>
    expect(typedNumber(typed)).toBeUndefined());
});
