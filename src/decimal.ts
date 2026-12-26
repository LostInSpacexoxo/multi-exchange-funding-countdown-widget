export const scale = 100000000n;
export function units(value: string) {
  if (
    typeof value !== "string" ||
    !/^(0|[1-9]\d{0,7})(\.\d{1,8})?$/.test(value) ||
    Number(value) <= 0
  )
    throw new Error("Invalid decimal");
  const [whole, fraction = ""] = value.split(".");
  return BigInt(whole) * scale + BigInt(fraction.padEnd(8, "0"));
}
