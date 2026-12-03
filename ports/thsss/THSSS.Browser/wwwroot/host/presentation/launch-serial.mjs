export function launchStamp(serial) {
  if (serial == null) return {};
  if (!Number.isSafeInteger(serial) || serial < 1) throw new Error("launchSerial is invalid");
  return { launchSerial: serial };
}
