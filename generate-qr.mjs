import fs from "node:fs";
import path from "node:path";
import QRCode from "qrcode";
import { VEHICLE_QR_PAYLOADS } from "./js/qr-vehicles.js";

const outDir = path.resolve("qr-codes");
const map = {};

for (const v of VEHICLE_QR_PAYLOADS) {
  const filePath = path.join(outDir, `${v.plate}.png`);
  await QRCode.toFile(filePath, v.payload, {
    errorCorrectionLevel: "M",
    margin: 4,
    width: 320,
    color: { dark: "#000000", light: "#FFFFFF" }
  });
  map[v.plate] = await QRCode.toDataURL(v.payload, {
    errorCorrectionLevel: "M",
    margin: 4,
    width: 320,
    color: { dark: "#000000", light: "#FFFFFF" }
  });
}

fs.writeFileSync(
  path.join(outDir, "vehicles-qr-map.json"),
  JSON.stringify(map, null, 2),
  "utf8"
);
console.log("QR codes gerados em qr-codes/");
